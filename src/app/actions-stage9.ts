"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { PRICING } from "@/lib/pricing";
import {
  getStripe,
  isStripeTestKey,
  stripeNotConfiguredError,
  stripeNotTestKeyError,
  appUrl,
} from "@/lib/stripe";
import { createNotification } from "@/lib/notify";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import { fmtDayYear } from "@/lib/booking";
import {
  checkinsUsedSinceLesson,
  checkinStatus,
  getPupilSubscription,
  hasActiveStripeSubscription,
  isGiftedPaid,
  isPaidTier,
  isTrialActive,
  paidPriceLabel,
  subscriptionPeriodEndIso,
  type PupilSubscriptionRow,
} from "@/lib/tiers";

/* ------------------------------------------------------------------ */
/* Stage 9 — pupil tiers go live (Stripe TEST MODE ONLY)               */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the page — never the generic     */
/* "Application error" page (the Stage 5/6/7/8 pattern). The one     */
/* exception is the Checkout redirect, which is not a throw:          */
/* buyTierSubscription returns the Checkout URL and the plan page's  */
/* client component sends the pupil there.                           */
/*                                                                     */
/* Stripe is test mode only: every subscription step refuses unless  */
/* STRIPE_SECRET_KEY starts with sk_test_. No live key is ever used, */
/* no real card is ever charged. The Paid price (£14.99/month) is read  */
/* from src/lib/pricing.ts — never hard-coded here.                  */
/* ------------------------------------------------------------------ */

export type Stage9Result = {
  ok: boolean;
  error?: string;
  /** Checkout URL to send the pupil to (buyTierSubscription only). */
  checkoutUrl?: string;
  /** Human-readable outcome, shown on the page when there is one. */
  message?: string;
  /** ISO date the paid period ends (cancel only). */
  cancelsOn?: string | null;
};

export type PlanView = {
  tier: "free" | "paid";
  gifted: boolean;
  subscription: PupilSubscriptionRow | null;
  checkinsUsed: number;
  checkinLimit: number;
  checkinsRemaining: number;
  checkinsFull: boolean;
};

/** The signed-in pupil's plan view for /pupil/plan (error-tolerant:
 * when the Stage 9 SQL has not been run yet there is no subscription
 * row and no check-in history to count — the page still renders). */
export async function getPlanView(): Promise<PlanView | null> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") return null;
  const profile = session.profile;
  const admin = createAdminClient();
  const subscription = await getPupilSubscription(admin, profile.id);
  let used = 0;
  try {
    used = await checkinsUsedSinceLesson(admin, profile.id);
  } catch {
    used = 0;
  }
  const status = checkinStatus(profile, used);
  return {
    tier: isPaidTier(profile) ? "paid" : "free",
    gifted: isGiftedPaid(profile),
    subscription,
    checkinsUsed: status.used,
    checkinLimit: status.limit,
    checkinsRemaining: status.remaining,
    checkinsFull: status.full,
  };
}

/* ------------------------------------------------------------------ */
/* Upgrade — Stripe subscription checkout (pupil only)                 */
/* ------------------------------------------------------------------ */

const TIER_LOOKUP_KEY = "tpp-paid-pupil-monthly";

/**
 * Pupil upgrades to Paid (£14.99/month) via Stripe Checkout, mode
 * 'subscription'. The recurring Price is looked up by a lookup key
 * versioned by amount (e.g. "tpp-paid-pupil-monthly-1499") and
 * reused when it already exists at the current price. Archiving a
 * Price does NOT free its lookup key in Stripe, so reusing the same
 * key for a new amount fails — the versioned key means a price
 * change can never collide with an archived price's key. The
 * Product is reused across amounts (found from any Price under the
 * base key, including an archived one) and only created when none
 * exists, so a price change never creates a duplicate product. The
 * tier itself is only set by the webhook after Stripe confirms
 * payment — buying never sets Paid directly.
 * Returns the Checkout URL; the plan page sends the pupil there.
 */
export async function buyTierSubscription(): Promise<Stage9Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    return { ok: false, error: "Only pupils upgrade their plan. Sign in as a pupil first." };
  }
  const pupil = session.profile;
  // A pupil on the free trial may upgrade before it ends — the
  // webhook replaces the trial row with the Stripe subscription.
  // Gifted and Stripe-paid pupils have nothing to buy.
  // No coach is required: a standalone player can pay for Paid
  // without a coach (the £2 coach commission simply stays with
  // TPP when there is no coach to pay it to). Stripe metadata
  // must be strings, so a missing coach goes over as "" and the
  // webhook normalises it back to null.
  const admin = createAdminClient();
  const sub = await getPupilSubscription(admin, pupil.id);
  if (isPaidTier(pupil) && !isTrialActive(sub)) {
    return {
      ok: false,
      error: isGiftedPaid(pupil)
        ? "You are already on Paid — gifted by your coach, free to you. There is nothing to pay for."
        : "You are already on Paid. Manage or cancel it from your plan page.",
    };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  if (!isStripeTestKey()) return { ok: false, error: stripeNotTestKeyError().message };

  const pricePence = PRICING.pupil.paid.priceMonthlyPence;
  try {
    // The lookup key is versioned by amount (e.g.
    // "tpp-paid-pupil-monthly-1499"). Archiving a Price does NOT
    // free its lookup key in Stripe, so creating a new Price with
    // the same key as an archived one fails with "already uses
    // this 'lookup_key'" — that broke checkout after the £12 to
    // £14.99 change. Each amount gets its own key, so a stale
    // price can never block the current one. The Product is reused
    // across amounts: it is found from any Price under the base
    // key (including an archived one, e.g. the old £12 price) and
    // only created when none exists, so a price change never
    // creates a duplicate product. Any still-active Price under
    // the base key is archived so the stale amount does not
    // linger active.
    const currentKey = `${TIER_LOOKUP_KEY}-${pricePence}`;
    let priceId: string | null = null;
    const found = await stripe.prices.list({
      lookup_keys: [currentKey],
      active: true,
      limit: 1,
    });
    const existing = found.data[0] ?? null;
    if (existing && existing.unit_amount === pricePence) {
      priceId = existing.id;
    } else {
      const basePrices = await stripe.prices.list({
        lookup_keys: [TIER_LOOKUP_KEY],
        limit: 10,
      });
      let productId: string | null = null;
      for (const p of basePrices.data) {
        if (!productId) {
          productId =
            typeof p.product === "string" ? p.product : p.product.id;
        }
        if (p.active) {
          await stripe.prices.update(p.id, { active: false });
        }
      }
      if (!productId) {
        const product = await stripe.products.create({
          name: "TPP Paid pupil",
          description:
            "The Performance Portal — Paid pupil plan: 3 video check-ins between lessons, full drill library, full Combine history, messaging, full practice and Rewards.",
        });
        productId = product.id;
      }
      const price = await stripe.prices.create({
        product: productId,
        currency: "gbp",
        unit_amount: pricePence,
        recurring: { interval: "month" },
        lookup_key: currentKey,
      });
      priceId = price.id;
    }
    const base = appUrl();
    const checkout = await stripe.checkout.sessions.create({
      mode: "subscription",
      currency: "gbp",
      line_items: [{ price: priceId, quantity: 1 }],
      metadata: {
        kind: "tier",
        pupil_id: pupil.id,
        coach_id: pupil.coach_id ?? "",
      },
      // Copy the same metadata onto the subscription itself, so the
      // customer.subscription.updated / .deleted webhook events can
      // find the pupil even though they carry no Checkout session.
      subscription_data: {
        metadata: {
          kind: "tier",
          pupil_id: pupil.id,
          coach_id: pupil.coach_id ?? "",
        },
      },
      success_url: `${base}/pupil/plan?upgrade=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/pupil/plan?upgrade=cancelled`,
    });
    if (!checkout.url) {
      return { ok: false, error: "Stripe did not return a checkout page. Try again — no payment was taken." };
    }
    return { ok: true, checkoutUrl: checkout.url };
  } catch (e) {
    console.error("buyTierSubscription Stripe error:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error:
        "Stripe could not start the checkout — no payment was taken. " +
        "Check the Stripe test keys are set in Vercel and try again.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* Cancel — at the end of the paid period (pupil only)                 */
/* ------------------------------------------------------------------ */

/**
 * Pupil cancels their Paid subscription at period end: Stripe keeps
 * charging nothing more, and the pupil stays Paid until
 * current_period_end — the webhook's customer.subscription.deleted
 * event is what drops them to Free then. Gifted pupils have no
 * Stripe subscription to cancel.
 */
export async function cancelTierSubscription(): Promise<Stage9Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    return { ok: false, error: "Only pupils cancel their plan. Sign in as a pupil first." };
  }
  const pupil = session.profile;
  if (isGiftedPaid(pupil)) {
    return {
      ok: false,
      error: "Your Paid plan was gifted by your coach — there is no subscription to cancel. Ask your coach if you want it taken back.",
    };
  }
  const admin = createAdminClient();
  const sub = await getPupilSubscription(admin, pupil.id);
  if (!hasActiveStripeSubscription(sub)) {
    return { ok: false, error: "You have no active Paid subscription to cancel." };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  if (!isStripeTestKey()) return { ok: false, error: stripeNotTestKeyError().message };
  try {
    const updated = await stripe.subscriptions.update(sub!.stripe_subscription_id!, {
      cancel_at_period_end: true,
    });
    const cancelsOn = subscriptionPeriodEndIso(updated);
    // Mirror the cancel flag locally (best effort — the webhook's
    // customer.subscription.updated event is the authority and will
    // sync the same values when Stripe delivers it).
    await admin
      .from("pupil_subscriptions")
      .update({
        cancel_at_period_end: true,
        current_period_end: cancelsOn,
      })
      .eq("id", sub!.id);
    try {
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "pupil",
        kind: "tier_cancelled",
        title: "Paid plan cancelled — stays active until the period ends",
        body: cancelsOn
          ? `Your Paid plan (${paidPriceLabel()}) is cancelled from ${fmtDayYear(cancelsOn)}. You keep all Paid features until then.`
          : `Your Paid plan (${paidPriceLabel()}) is cancelled at the end of the current period. You keep all Paid features until then.`,
      });
    } catch (e) {
      console.error("tier_cancelled notification failed:", e instanceof Error ? e.message : e);
    }
    revalidatePath("/pupil/plan");
    revalidatePath("/pupil");
    return {
      ok: true,
      cancelsOn,
      message: cancelsOn
        ? `Cancelled — you stay on Paid until ${fmtDayYear(cancelsOn)}.`
        : "Cancelled — you stay on Paid until the end of the current period.",
    };
  } catch (e) {
    console.error("cancelTierSubscription Stripe error:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error: "Stripe could not cancel the subscription. Nothing changed — try again.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* Coach gift / revoke                                                 */
/* ------------------------------------------------------------------ */

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/**
 * Coach gifts Paid to one of their own pupils — free beta access,
 * no Stripe involved. Sets pupil_tier = 'paid', paid_gifted = true
 * and a pupil_subscriptions row with status 'gifted' and null
 * Stripe ids, so the source of Paid is visible on the plan page.
 * Refuses when the pupil already pays through Stripe (there is
 * nothing to gift — they are already Paid) or is already gifted.
 */
export async function giftPaid(fd: FormData): Promise<Stage9Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches gift Paid. Sign in as a coach first." };
  }
  const pupil = await getScopedPupil(str(fd, "pupil_id"), session);
  if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot gift Paid (it spends
  // TPP's money on a pupil they cannot currently coach).
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const existing = await getPupilSubscription(admin, pupil.id);
  if (hasActiveStripeSubscription(existing)) {
    return {
      ok: false,
      error: `${pupil.full_name ?? pupil.email} already pays for Paid through Stripe — there is nothing to gift.`,
    };
  }
  if (isGiftedPaid(pupil)) {
    return { ok: false, error: `${pupil.full_name ?? pupil.email} already has Paid gifted.` };
  }
  const { error: subError } = await admin
    .from("pupil_subscriptions")
    .upsert(
      {
        pupil_id: pupil.id,
        coach_id: session.userId,
        stripe_customer_id: null,
        stripe_subscription_id: null,
        status: "gifted",
        cancel_at_period_end: false,
        current_period_end: null,
      },
      { onConflict: "pupil_id" },
    );
  if (subError) return { ok: false, error: subError.message };
  const { error: profileError } = await admin
    .from("profiles")
    .update({ pupil_tier: "paid", paid_gifted: true })
    .eq("id", pupil.id);
  if (profileError) return { ok: false, error: profileError.message };
  try {
    await createNotification({
      coachId: session.userId,
      pupilId: pupil.id,
      recipientRole: "pupil",
      kind: "tier_upgraded",
      title: "Your coach gifted you Paid",
      body: `${session.profile.full_name ?? "Your coach"} gifted you the Paid plan (${paidPriceLabel()}) — free to you. You now get 3 video check-ins between lessons, the full drill library, full Combine history, messaging, full practice and Rewards.`,
    });
  } catch (e) {
    console.error("tier_upgraded notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach");
  revalidatePath("/pupil");
  revalidatePath("/pupil/plan");
  return {
    ok: true,
    message: `${pupil.full_name ?? pupil.email} now has Paid, gifted — no charge to them.`,
  };
}

/**
 * Coach takes a gift back. Sets paid_gifted = false and
 * pupil_tier = 'free' — UNLESS an active Stripe subscription
 * exists, in which case the pupil stays Paid (they are paying for
 * it themselves) and only the gifted flag is cleared.
 */
export async function revokeGift(fd: FormData): Promise<Stage9Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches take a gift back. Sign in as a coach first." };
  }
  const pupil = await getScopedPupil(str(fd, "pupil_id"), session);
  if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
  if (!isGiftedPaid(pupil)) {
    return { ok: false, error: `${pupil.full_name ?? pupil.email} does not have a gift to take back.` };
  }
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot take a gift back.
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const existing = await getPupilSubscription(admin, pupil.id);
  if (hasActiveStripeSubscription(existing)) {
    // Paying for it themselves — the gift flag goes, the tier stays.
    const { error } = await admin
      .from("profiles")
      .update({ paid_gifted: false })
      .eq("id", pupil.id);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/coach");
    revalidatePath("/pupil");
    revalidatePath("/pupil/plan");
    return {
      ok: true,
      message: `${pupil.full_name ?? pupil.email} pays for Paid through Stripe, so they stay on Paid — the gift flag is cleared.`,
    };
  }
  const { error: subError } = await admin
    .from("pupil_subscriptions")
    .update({ status: "cancelled" })
    .eq("pupil_id", pupil.id);
  if (subError) return { ok: false, error: subError.message };
  const { error: profileError } = await admin
    .from("profiles")
    .update({ pupil_tier: "free", paid_gifted: false })
    .eq("id", pupil.id);
  if (profileError) return { ok: false, error: profileError.message };
  try {
    await createNotification({
      coachId: session.userId,
      pupilId: pupil.id,
      recipientRole: "pupil",
      kind: "tier_cancelled",
      title: "Your gifted Paid plan was taken back",
      body: `Your coach took back the gifted Paid plan — you are on the Free plan now. You can upgrade to Paid (${paidPriceLabel()}) from your plan page.`,
    });
  } catch (e) {
    console.error("tier_cancelled notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach");
  revalidatePath("/pupil");
  revalidatePath("/pupil/plan");
  return {
    ok: true,
    message: `${pupil.full_name ?? pupil.email} is back on the Free plan.`,
  };
}
