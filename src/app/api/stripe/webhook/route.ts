/**
 * Stage 3 — Stripe webhook (TEST MODE ONLY).
 *
 * POST /api/stripe/webhook — Stripe calls this when a Checkout
 * payment completes. The signature is verified with
 * STRIPE_WEBHOOK_SECRET using the RAW request body; an unverified
 * request is rejected (400) and nothing is recorded.
 *
 * On checkout.session.completed:
 *   1. Idempotency: if a payment already exists with this
 *      stripe_checkout_session_id, the event is ignored (Stripe
 *      can deliver the same event more than once).
 *   2. The payment row + receipt code + package_credits row are
 *      created (see src/lib/payments.ts).
 *   3. The pupil gets a receipt notification and the coach gets
 *      a payment notification (email attempted via Resend if set).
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

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) {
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

  let event;
  try {
    const rawBody = await req.text();
    event = stripe.webhooks.constructEvent(
      Buffer.from(rawBody, "utf8"),
      sig,
      webhookSecret,
    );
  } catch (e) {
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${e instanceof Error ? e.message : "unknown error"}` },
      { status: 400 },
    );
  }

  if (event.type !== "checkout.session.completed") {
    // We only care about completed checkouts; acknowledge the rest.
    return NextResponse.json({ received: true, ignored: event.type });
  }

  const session = event.data.object;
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

  const admin = createAdminClient();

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
      durationDays: p.duration_days,
      amountPence,
      method: "Stripe (test)",
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId:
        typeof session.payment_intent === "string" ? session.payment_intent : null,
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
