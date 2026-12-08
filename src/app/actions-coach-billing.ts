"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { PRICING } from "@/lib/pricing";
import {
  getStripe,
  isStripeTestKey,
  stripeNotConfiguredError,
  stripeNotTestKeyError,
  appUrl,
} from "@/lib/stripe";
import { createNotification } from "@/lib/notify";
import { fmtDayYear } from "@/lib/booking";
import {
  coachAccess,
  coachPriceLabel,
  getCoachSubscription,
  hasActiveCoachStripeSubscription,
  type CoachAccess,
  type CoachSubscriptionRow,
} from "@/lib/coach-billing";
import { subscriptionPeriodEndIso as tiersSubscriptionPeriodEndIso } from "@/lib/tiers";

/* ------------------------------------------------------------------ */
/* Coach billing — £39.99/month flat, no tiers (2026-12-08).          */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the page — never the generic     */
/* "Application error" page (the Stage 9 pattern). The one exception */
/* is the Checkout redirect, which is not a throw:                   */
/* buyCoachSubscription returns the Checkout URL and the billing     */
/* section's client component sends the coach there.                 */
/*                                                                     */
/* Stripe is test mode only: every subscription step refuses unless  */
/* STRIPE_SECRET_KEY starts with sk_test_. No live key is ever used, */
/* no real card is ever charged. The coach price (£39.99/month) is   */
/* read from src/lib/pricing.ts — never hard-coded here. Founders    */
/* (profiles.is_founder) are free forever and never see billing.    */
/* ------------------------------------------------------------------ */

export type CoachBillingResult = {
  ok: boolean;
  error?: string;
  /** Checkout URL to send the coach to (buyCoachSubscription only). */
  checkoutUrl?: string;
  /** Human-readable outcome, shown on the page when there is one. */
  message?: string;
  /** ISO date the paid period ends (cancel only). */
  cancelsOn?: string | null;
};

export type CoachBillingView = {
  access: CoachAccess;
  subscription: CoachSubscriptionRow | null;
};

/** The signed-in coach's billing view for Settings → Billing and
 * the dashboard banner (error-tolerant: when the coach-billing SQL
 * has not been run yet there is no subscription row — the page
 * still renders, as if no trial had started). */
export async function getCoachBillingView(): Promise<CoachBillingView | null> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") return null;
  const admin = createAdminClient();
  const subscription = await getCoachSubscription(admin, session.userId);
  return {
    access: coachAccess(
      session.profile.is_founder === true,
      subscription,
    ),
    subscription,
  };
}

/* ------------------------------------------------------------------ */
/* Subscribe — Stripe subscription checkout (coach only)               */
/* ------------------------------------------------------------------ */

const COACH_LOOKUP_KEY = "tpp-coach-monthly";

/**
 * Coach subscribes to the coach plan (£39.99/month) via Stripe
 * Checkout, mode 'subscription'. The recurring Price is looked up
 * by a lookup key versioned by amount (e.g.
 * "tpp-coach-monthly-3999") and reused when it already exists at
 * the current price. Archiving a Price does NOT free its lookup
 * key in Stripe, so reusing the same key for a new amount fails —
 * the versioned key means a price change can never collide with
 * an archived price's key (the lesson from the £12 → £14.99 pupil
 * price change). The Product is reused across amounts (found from
 * any Price under the base key, including an archived one) and
 * only created when none exists, so a price change never creates
 * a duplicate product. The subscription itself is only recorded
 * by the webhook after Stripe confirms payment — buying never
 * sets access directly. A coach on trial, in grace or frozen can
 * all subscribe; the webhook replaces the row with the active
 * Stripe subscription, which restores full access instantly.
 * Returns the Checkout URL; the billing section sends the coach
 * there. Founders never reach this (they are free forever).
 */
export async function buyCoachSubscription(): Promise<CoachBillingResult> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches subscribe to the coach plan. Sign in as a coach first." };
  }
  const coach = session.profile;
  if (coach.is_founder === true) {
    return { ok: false, error: "Founders are free forever — there is nothing to pay for." };
  }
  const admin = createAdminClient();
  const sub = await getCoachSubscription(admin, coach.id);
  if (hasActiveCoachStripeSubscription(sub)) {
    return {
      ok: false,
      error: "You already have an active coach subscription. Manage or cancel it from Settings → Billing.",
    };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  if (!isStripeTestKey()) return { ok: false, error: stripeNotTestKeyError().message };

  const pricePence = PRICING.coach.subscription.priceMonthlyPence;
  try {
    // Same versioned-lookup-key pattern as the pupil tier
    // checkout (see buyTierSubscription in actions-stage9.ts).
    const currentKey = `${COACH_LOOKUP_KEY}-${pricePence}`;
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
        lookup_keys: [COACH_LOOKUP_KEY],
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
          name: "TPP Coach subscription",
          description:
            "The Performance Portal — coach subscription: run your coaching on TPP — pupils, lessons, drills, Combine, messaging and rewards.",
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
        kind: "coach-tier",
        coach_id: coach.id,
      },
      // Copy the same metadata onto the subscription itself, so the
      // customer.subscription.updated / .deleted webhook events can
      // find the coach even though they carry no Checkout session.
      subscription_data: {
        metadata: {
          kind: "coach-tier",
          coach_id: coach.id,
        },
      },
      success_url: `${base}/coach/settings?subscribe=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/coach/settings?subscribe=cancelled`,
    });
    if (!checkout.url) {
      return { ok: false, error: "Stripe did not return a checkout page. Try again — no payment was taken." };
    }
    return { ok: true, checkoutUrl: checkout.url };
  } catch (e) {
    console.error("buyCoachSubscription Stripe error:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error:
        "Stripe could not start the checkout — no payment was taken. " +
        "Check the Stripe test keys are set in Vercel and try again.",
    };
  }
}

/* ------------------------------------------------------------------ */
/* Cancel — at the end of the paid period (coach only)                 */
/* ------------------------------------------------------------------ */

/**
 * Coach cancels their subscription at period end: Stripe keeps
 * charging nothing more, and the coach stays full access until
 * current_period_end — the webhook's customer.subscription.deleted
 * event is what moves them to grace then (7 days), and the sweep
 * freezes them only when grace runs out. Founders have no
 * subscription to cancel.
 */
export async function cancelCoachSubscription(): Promise<CoachBillingResult> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches cancel the coach plan. Sign in as a coach first." };
  }
  const coach = session.profile;
  if (coach.is_founder === true) {
    return { ok: false, error: "Founders are free forever — there is no subscription to cancel." };
  }
  const admin = createAdminClient();
  const sub = await getCoachSubscription(admin, coach.id);
  if (!hasActiveCoachStripeSubscription(sub)) {
    return { ok: false, error: "You have no active coach subscription to cancel." };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  if (!isStripeTestKey()) return { ok: false, error: stripeNotTestKeyError().message };
  try {
    const updated = await stripe.subscriptions.update(sub!.stripe_subscription_id!, {
      cancel_at_period_end: true,
    });
    const cancelsOn = tiersSubscriptionPeriodEndIso(updated);
    // Mirror the cancel flag locally (best effort — the webhook's
    // customer.subscription.updated event is the authority and will
    // sync the same values when Stripe delivers it).
    await admin
      .from("coach_subscriptions")
      .update({
        cancel_at_period_end: true,
        current_period_end: cancelsOn,
      })
      .eq("id", sub!.id);
    try {
      await createNotification({
        coachId: coach.id,
        pupilId: null,
        recipientRole: "coach",
        kind: "tier_cancelled",
        title: "Coach plan cancelled — stays active until the period ends",
        body: cancelsOn
          ? `Your coach plan (${coachPriceLabel()}) is cancelled from ${fmtDayYear(cancelsOn)}. You keep full access until then, then 7 days of grace before your account turns read-only.`
          : `Your coach plan (${coachPriceLabel()}) is cancelled at the end of the current period. You keep full access until then.`,
      });
    } catch (e) {
      console.error("tier_cancelled notification failed:", e instanceof Error ? e.message : e);
    }
    revalidatePath("/coach/settings");
    revalidatePath("/coach");
    return {
      ok: true,
      cancelsOn,
      message: cancelsOn
        ? `Cancelled — you stay full access until ${fmtDayYear(cancelsOn)}, then 7 days of grace.`
        : "Cancelled — you stay full access until the end of the current period.",
    };
  } catch (e) {
    console.error("cancelCoachSubscription Stripe error:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error: "Stripe could not cancel the subscription. Nothing changed — try again.",
    };
  }
}
