/**
 * Stage 3 + Stage 9 — Stripe webhook (TEST MODE ONLY).
 *
 * POST /api/stripe/webhook — Stripe calls this when a Checkout
 * payment completes or a subscription changes. The signature is
 * verified using the RAW request body against TWO signing secrets:
 * Stripe's "Your account" and "Connected accounts" endpoint scopes
 * are mutually exclusive, so each endpoint has its own secret.
 * STRIPE_WEBHOOK_SECRET is the Connected-accounts endpoint
 * ("Performance Portal webhook" — coach lesson payments, Connect
 * direct charges); STRIPE_WEBHOOK_SECRET_PLATFORM is the
 * platform-account endpoint ("fascinating-inspiration" — tier
 * subscriptions and platform checkouts). Verification tries the
 * first secret, then the second; an unverified request is rejected
 * (400) only after both fail, and nothing is recorded.
 *
 * checkout.session.completed:
 *   - metadata.kind === 'tier' (Stage 9): a pupil paid for the Paid
 *     plan (£14.99/month). Idempotent on the Stripe subscription id —
 *     a subscription already recorded is never applied twice. Sets
 *     profiles.pupil_tier = 'paid', paid_gifted = false, and upserts
 *     the pupil_subscriptions row (see src/lib/tiers.ts).
 *   - metadata.kind === 'coach-tier' (coach billing, 2026-12-08): a
 *     coach paid for the coach plan (£39.99/month). Idempotent the
 *     same way; upserts the coach_subscriptions row (see
 *     src/lib/coach-billing.ts). A trial/grace/frozen row is replaced
 *     by the active Stripe subscription, restoring full access.
 *   - otherwise (Stage 3): a lesson-package payment. Idempotent on
 *     stripe_checkout_session_id. Records the payment, generates a
 *     receipt code and grants the lesson credits (see
 *     src/lib/payments.ts). For Connect payments the event arrives
 *     with event.account set (the coach's connected account — the
 *     endpoint must be configured to receive Connect events, see
 *     README Stage 3); that id is stored on the payment row so a
 *     later refund goes back from the account that took the money.
 *     Platform payments (event.account unset) store null.
 * customer.subscription.updated (Stage 9): syncs status /
 *   cancel_at_period_end / current_period_end into
 *   pupil_subscriptions, and the profile tier (active → Paid).
 * customer.subscription.deleted (Stage 9): drops the pupil to Free
 *   — UNLESS paid_gifted is true, in which case only the
 *   subscription row is marked cancelled and the gifted pupil stays
 *   Paid (the gifted guard in src/lib/tiers.ts).
 * Coach subscriptions (metadata.kind === 'coach-tier') sync into
 * coach_subscriptions instead (see src/lib/coach-billing.ts): a
 * deleted coach subscription moves the coach to grace (7 days,
 * full access) — the sweep freezes them only when grace runs out.
 *
 * No live keys: this only ever sees test-mode events while
 * STRIPE_SECRET_KEY is a test key. Live mode is not wired in.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/stripe";
import { issuePaymentWithCredits } from "@/lib/payments";
import { createNotification } from "@/lib/notify";
import { fmtDay, fmtPence, isoDay } from "@/lib/booking";
import {
  applySubscriptionEvent,
  recordTierCheckout,
  subscriptionPeriodEndIso,
  paidPriceLabel,
} from "@/lib/tiers";
import {
  applyCoachSubscriptionEvent,
  coachPriceLabel,
  recordCoachCheckout,
} from "@/lib/coach-billing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const platformWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET_PLATFORM;
  if (!stripe || (!webhookSecret && !platformWebhookSecret)) {
    // Stripe is not configured — nothing to verify against. Tell
    // Stripe to retry later rather than silently dropping the event.
    return NextResponse.json(
      { error: "Stripe webhook is not configured on this server." },
      { status: 503 },
    );
  }

  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  // Two endpoints, two signing secrets — try each in turn on the
  // same raw body, one constructEvent attempt per secret. Only
  // reject (400) once both have failed.
  let event;
  const rawBody = await req.text();
  const secrets = [webhookSecret, platformWebhookSecret].filter(
    (s): s is string => Boolean(s),
  );
  let lastError: unknown = null;
  for (const secret of secrets) {
    try {
      event = stripe.webhooks.constructEvent(
        Buffer.from(rawBody, "utf8"),
        sig,
        secret,
      );
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!event) {
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${lastError instanceof Error ? lastError.message : "unknown error"}` },
      { status: 400 },
    );
  }

  const admin = createAdminClient();

  // -- Stage 9: subscription lifecycle events ----------------------
  // A coach subscription (metadata.kind === 'coach-tier', set at
  // Checkout) syncs into coach_subscriptions instead — a deleted
  // coach subscription moves the coach to grace (7 days, full
  // access), never straight to frozen; the sweep freezes them only
  // when grace runs out. Pupil subscriptions sync as before.
  if (
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const sub = event.data.object;
    if (sub.metadata?.kind === "coach-tier") {
      const applied = await applyCoachSubscriptionEvent(admin, {
        id: sub.id,
        customer: sub.customer,
        status: sub.status,
        cancel_at_period_end: sub.cancel_at_period_end,
        items: sub.items,
        metadata: sub.metadata,
      });
      if (!applied.ok) {
        console.error("Stripe webhook: coach subscription sync failed:", applied.error);
        return NextResponse.json(
          { error: applied.error ?? "Could not sync the coach subscription." },
          { status: 500 },
        );
      }
      // Paid period over: tell the coach they are in grace (the
      // sweep sends the ending nudge and the frozen notice later).
      if (event.type === "customer.subscription.deleted" && applied.movedToGrace && applied.coachId) {
        await createNotification({
          coachId: applied.coachId,
          pupilId: null,
          recipientRole: "coach",
          kind: "tier_cancelled",
          title: "Your coach plan has ended — 7 days of grace",
          body: `Your coach plan (${coachPriceLabel()}) has ended — you have 7 days of grace with full access. Subscribe again before grace runs out, or your account turns read-only. Nothing is deleted either way.`,
        });
      }
      return NextResponse.json({
        received: true,
        coachId: applied.coachId,
        movedToGrace: applied.movedToGrace,
      });
    }
    const applied = await applySubscriptionEvent(admin, {
      id: sub.id,
      customer: sub.customer,
      status: sub.status,
      cancel_at_period_end: sub.cancel_at_period_end,
      items: sub.items,
      metadata: sub.metadata,
    });
    if (!applied.ok) {
      console.error("Stripe webhook: subscription sync failed:", applied.error);
      return NextResponse.json(
        { error: applied.error ?? "Could not sync the subscription." },
        { status: 500 },
      );
    }
    // Tell the pupil their plan ended (deleted only, and only when
    // they were actually downgraded — a gifted pupil keeps Paid).
    if (event.type === "customer.subscription.deleted" && applied.downgraded && applied.pupilId) {
      const { data: profile } = await admin
        .from("profiles")
        .select("coach_id")
        .eq("id", applied.pupilId)
        .single();
      await createNotification({
        coachId: (profile as { coach_id: string | null } | null)?.coach_id ?? null,
        pupilId: applied.pupilId,
        recipientRole: "pupil",
        kind: "tier_cancelled",
        title: "Your Paid plan has ended",
        body: `Your Paid plan (${paidPriceLabel()}) has ended — you are on the Free plan now. You can upgrade again from your plan page.`,
      });
    }
    return NextResponse.json({
      received: true,
      pupilId: applied.pupilId,
      downgraded: applied.downgraded,
    });
  }

  if (event.type !== "checkout.session.completed") {
    // We only care about completed checkouts and subscription
    // changes; acknowledge the rest.
    return NextResponse.json({ received: true, ignored: event.type });
  }

  const session = event.data.object;

  // -- Stage 9: tier subscription checkout -------------------------
  if (session.metadata?.kind === "tier") {
    const pupilId = session.metadata?.pupil_id;
    // A standalone player checks out with no coach: the metadata
    // carries "" for coach_id (Stripe metadata is strings only),
    // so normalise it back to null — "" would break the uuid
    // column in recordTierCheckout.
    const coachId = session.metadata?.coach_id || null;
    const subscriptionId =
      typeof session.subscription === "string" ? session.subscription : null;
    if (!pupilId || !subscriptionId) {
      return NextResponse.json(
        { error: "Tier checkout session is missing pupil/subscription metadata." },
        { status: 400 },
      );
    }
    // The subscription itself carries the status + period end.
    let status = "active";
    let currentPeriodEnd: string | null = null;
    try {
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      status = sub.status;
      currentPeriodEnd = subscriptionPeriodEndIso(sub);
    } catch (e) {
      console.error("Stripe webhook: could not retrieve subscription:", e instanceof Error ? e.message : e);
    }
    const recorded = await recordTierCheckout(admin, {
      pupilId,
      coachId,
      stripeCustomerId:
        typeof session.customer === "string" ? session.customer : null,
      stripeSubscriptionId: subscriptionId,
      status,
      currentPeriodEnd,
    });
    if (!recorded.ok) {
      console.error("Stripe webhook: could not record tier subscription:", recorded.error);
      return NextResponse.json(
        { error: recorded.error ?? "Could not record the tier subscription." },
        { status: 500 },
      );
    }
    if (recorded.duplicate) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    const { data: pupil } = await admin
      .from("profiles")
      .select("full_name, email")
      .eq("id", pupilId)
      .single();
    const who = (pupil as { full_name: string | null; email: string } | null)
      ?.full_name ??
      (pupil as { email: string } | null)?.email ??
      "A pupil";
    await createNotification({
      coachId,
      pupilId,
      recipientRole: "pupil",
      kind: "tier_upgraded",
      title: `You are on Paid — ${paidPriceLabel()}`,
      body:
        `Your Paid subscription (${paidPriceLabel()}) is confirmed. You now get 3 video check-ins between lessons, ` +
        `the full drill library, full Combine history, messaging, full practice and Rewards.`,
    });
    // The coach hears about the upgrade only when there is one —
    // a standalone player's checkout has no coach to tell.
    if (coachId) {
      await createNotification({
        coachId,
        pupilId,
        recipientRole: "coach",
        kind: "tier_upgraded",
        title: `${who} upgraded to Paid`,
        body: `${who} upgraded to the Paid plan (${paidPriceLabel()}).`,
      });
    }
    return NextResponse.json({ received: true, pupilId, tier: "paid" });
  }

  // -- Coach billing: coach subscription checkout ------------------
  if (session.metadata?.kind === "coach-tier") {
    const coachId = session.metadata?.coach_id;
    const subscriptionId =
      typeof session.subscription === "string" ? session.subscription : null;
    if (!coachId || !subscriptionId) {
      return NextResponse.json(
        { error: "Coach checkout session is missing coach/subscription metadata." },
        { status: 400 },
      );
    }
    // The subscription itself carries the status + period end.
    let status = "active";
    let currentPeriodEnd: string | null = null;
    try {
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      status = sub.status;
      currentPeriodEnd = subscriptionPeriodEndIso(sub);
    } catch (e) {
      console.error("Stripe webhook: could not retrieve coach subscription:", e instanceof Error ? e.message : e);
    }
    const recorded = await recordCoachCheckout(admin, {
      coachId,
      stripeCustomerId:
        typeof session.customer === "string" ? session.customer : null,
      stripeSubscriptionId: subscriptionId,
      status,
      currentPeriodEnd,
    });
    if (!recorded.ok) {
      console.error("Stripe webhook: could not record coach subscription:", recorded.error);
      return NextResponse.json(
        { error: recorded.error ?? "Could not record the coach subscription." },
        { status: 500 },
      );
    }
    if (recorded.duplicate) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    await createNotification({
      coachId,
      pupilId: null,
      recipientRole: "coach",
      kind: "tier_upgraded",
      title: `You are on the coach plan — ${coachPriceLabel()}`,
      body:
        `Your coach subscription (${coachPriceLabel()}) is confirmed. ` +
        `You have full access to coach on TPP — pupils, lessons, drills, Combine, messaging and rewards.`,
    });
    return NextResponse.json({ received: true, coachId, coachPlan: "active" });
  }

  // -- Stage 3: lesson-package checkout (unchanged) ----------------
  const sessionId = session.id;
  const pupilId = session.metadata?.pupil_id;
  const coachId = session.metadata?.coach_id;
  const packageId = Number(session.metadata?.package_id ?? 0);
  if (!pupilId || !coachId || !packageId) {
    return NextResponse.json(
      { error: "Checkout session is missing pupil/coach/package metadata." },
      { status: 400 },
    );
  }

  // Idempotency — never record (or pay credits for) the same
  // Checkout session twice.
  const { data: existing } = await admin
    .from("payments")
    .select("id")
    .eq("stripe_checkout_session_id", sessionId)
    .limit(1);
  if (existing?.length) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const { data: pkg } = await admin
    .from("lesson_packages")
    .select("*")
    .eq("id", packageId)
    .single();
  if (!pkg) {
    return NextResponse.json(
      { error: "Package from the Checkout session was not found." },
      { status: 400 },
    );
  }
  const p = pkg as {
    name: string;
    lessons_count: number;
    duration_days: number;
    price_pence: number;
    duration_mins: number | null;
  };
  const amountPence =
    typeof session.amount_total === "number" && session.amount_total > 0
      ? session.amount_total
      : p.price_pence;

  let issued;
  try {
    issued = await issuePaymentWithCredits(admin, {
      pupilId,
      coachId,
      packageName: p.name,
      lessonsCount: p.lessons_count,
      durationMins: p.duration_mins ?? 60,
      durationDays: p.duration_days,
      amountPence,
      method: "Stripe (test)",
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId:
        typeof session.payment_intent === "string" ? session.payment_intent : null,
      // Connected account that took the money (null for the old
      // platform payments) — refunds use this to refund on the
      // right account.
      stripeAccountId:
        typeof event.account === "string" ? event.account : null,
    });
  } catch (e) {
    // A duplicate racing this handler hits the unique session index
    // and fails here — check again before reporting an error.
    const { data: raced } = await admin
      .from("payments")
      .select("id")
      .eq("stripe_checkout_session_id", sessionId)
      .limit(1);
    if (raced?.length) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error("Stripe webhook: could not record payment:", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not record the payment." },
      { status: 500 },
    );
  }

  const { data: pupil } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", pupilId)
    .single();
  const who = (pupil as { full_name: string | null; email: string } | null)
    ?.full_name ??
    (pupil as { email: string } | null)?.email ??
    "A pupil";

  await createNotification({
    coachId,
    pupilId,
    recipientRole: "pupil",
    kind: "payment_receipt",
    title: `Payment received — ${p.name} (${fmtPence(amountPence)})`,
    body:
      `Your Stripe (test) payment of ${fmtPence(amountPence)} for ${p.name} is confirmed. ` +
      `Receipt ${issued.receiptCode}. ${p.lessons_count} lesson credit(s) added, valid until ${fmtDay(isoDay(new Date(issued.expiresAt)))}.`,
    paymentId: issued.paymentId,
  });
  await createNotification({
    coachId,
    pupilId,
    recipientRole: "coach",
    kind: "payment_receipt",
    title: `Payment received — ${who}, ${p.name} (${fmtPence(amountPence)})`,
    body: `${who} paid ${fmtPence(amountPence)} via Stripe (test) for ${p.name}. Receipt ${issued.receiptCode}.`,
    paymentId: issued.paymentId,
  });

  return NextResponse.json({ received: true, paymentId: issued.paymentId });
}
