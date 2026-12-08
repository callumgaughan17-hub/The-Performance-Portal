/**
 * Coach billing rules — THE single place coach subscription rules
 * live. Mirrors the pupil tier system in src/lib/tiers.ts:
 *  - the subscription row (coach_subscriptions) is the source of
 *    truth, exactly like pupil_subscriptions;
 *  - pure functions take plain rows so they can be unit-checked in
 *    Node without Supabase;
 *  - the DB helpers take an `admin` client (the Supabase admin
 *    client from src/lib/supabase/server) so the callers — server
 *    actions, the Stripe webhook and the trial sweep — pass the
 *    client they already have.
 *
 * Access states for a non-founder coach (founders are free forever
 * and never have a row):
 *  - no row yet → trial not started (the dashboard starts it on
 *    first load); full access, no banner.
 *  - status 'trial', end in the future → free trial, full access.
 *  - status 'trial', end passed → grace (the sweep formalises it,
 *    but the state is derived, so the coach is never wrongly
 *    frozen between expiry and the sweep running).
 *  - status 'grace', end in the future → grace, full access.
 *  - status 'grace', end passed → FROZEN (read-only).
 *  - status 'active' / 'trialing' → paying, full access
 *    (cancel_at_period_end just means it ends on current_period_end).
 *  - status 'past_due' / 'unpaid' → Stripe is retrying the payment;
 *    full access stays on, exactly like pupils.
 *  - status 'cancelled' → transitional (the webhook moves a deleted
 *    subscription straight to 'grace'); treated as grace here.
 *  - status 'expired' → FROZEN (read-only).
 *
 * Frozen (read-only) means: the coach can sign in and VIEW
 * everything — pupils, lessons, history — but CANNOT create
 * lessons, assign drills, send feedback or messages, or take on
 * new pupils. Nothing is ever deleted for non-payment, and
 * resubscribing restores full access instantly (the new Checkout
 * replaces the row with an active Stripe subscription).
 */

import { PRICING } from "@/lib/pricing";
import {
  subscriptionPeriodEndIso,
  type AdminClient,
} from "@/lib/tiers";

/** Price label for the coach subscription, from PRICING — never hard-coded. */
export function coachPriceLabel(): string {
  return `£${PRICING.coach.subscription.priceMonthlyPence / 100}/month`;
}

/** The message a frozen coach sees when a write is refused. */
export const COACH_FROZEN_MESSAGE =
  `Your coach subscription is paused — you're read-only until you subscribe (${coachPriceLabel()}). ` +
  "Subscribe from Settings → Billing to keep coaching.";

export type CoachSubscriptionRow = {
  id: number;
  coach_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: string;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  created_at: string;
};

/** The coach's subscription row, or null (including when the coach
 * billing SQL has not been run yet — the table does not exist, and
 * the app must not break on that). Error-tolerant by design. */
export async function getCoachSubscription(
  admin: AdminClient,
  coachId: string,
): Promise<CoachSubscriptionRow | null> {
  try {
    const { data, error } = await admin
      .from("coach_subscriptions")
      .select("*")
      .eq("coach_id", coachId)
      .single();
    if (error || !data) return null;
    return data as CoachSubscriptionRow;
  } catch {
    return null;
  }
}

/** True when the row is a live Stripe subscription (paying now). */
export function hasActiveCoachStripeSubscription(
  sub: CoachSubscriptionRow | null,
): boolean {
  if (!sub || !sub.stripe_subscription_id) return false;
  return sub.status === "active" || sub.status === "trialing";
}

/* ------------------------------------------------------------------ */
/* Access state                                                        */
/* ------------------------------------------------------------------ */

export type CoachAccessState =
  | "founder" // free forever, exempt from everything
  | "none" // no row yet — trial starts on first dashboard load
  | "trial" // free trial, full access
  | "grace" // trial/paid period ended, 7-day grace, full access
  | "active" // paying through Stripe, full access
  | "frozen"; // grace ran out — read-only until they resubscribe

export type CoachAccess = {
  state: CoachAccessState;
  /** Whole days left on the trial or the grace period (0 otherwise). */
  daysLeft: number;
  /** When the trial / grace / paid period ends (null when none). */
  endsAt: string | null;
};

const GRACE_MS = PRICING.coach.grace.days * 86400000;

/** Pure access-state derivation from a subscription row. */
export function coachAccess(
  isFounder: boolean,
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): CoachAccess {
  if (isFounder) return { state: "founder", daysLeft: 0, endsAt: null };
  if (!sub) return { state: "none", daysLeft: 0, endsAt: null };
  const endsAt = sub.current_period_end;
  const endMs = endsAt ? new Date(endsAt).getTime() : NaN;
  const nowMs = now.getTime();
  const daysLeft = (endMs: number) =>
    Math.max(0, Math.ceil((endMs - nowMs) / 86400000));
  switch (sub.status) {
    case "trial":
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        // Trial ended but the sweep has not run yet — the coach is
        // in grace, not frozen (grace runs from the trial end).
        return {
          state: "grace",
          daysLeft: daysLeft(endMs + GRACE_MS),
          endsAt: new Date(endMs + GRACE_MS).toISOString(),
        };
      }
      return {
        state: "trial",
        daysLeft: Number.isFinite(endMs) ? daysLeft(endMs) : 0,
        endsAt,
      };
    case "grace":
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        return { state: "frozen", daysLeft: 0, endsAt };
      }
      return {
        state: "grace",
        daysLeft: Number.isFinite(endMs) ? daysLeft(endMs) : 0,
        endsAt,
      };
    case "cancelled":
      // Transitional — the webhook moves a deleted subscription to
      // grace. Until then, treat as grace from the period end.
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        return {
          state: "grace",
          daysLeft: daysLeft(endMs + GRACE_MS),
          endsAt: new Date(endMs + GRACE_MS).toISOString(),
        };
      }
      return { state: "active", daysLeft: 0, endsAt };
    case "active":
    case "trialing":
    case "past_due":
    case "unpaid":
      return { state: "active", daysLeft: 0, endsAt };
    case "expired":
      return { state: "frozen", daysLeft: 0, endsAt };
    default:
      return { state: "active", daysLeft: 0, endsAt };
  }
}

/** True when the coach is frozen (read-only). Founders never are. */
export function isCoachFrozen(
  isFounder: boolean,
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  return coachAccess(isFounder, sub, now).state === "frozen";
}

/**
 * Async write gate for server actions: true when this coach may
 * write (founder, no row yet, trial, grace, paying). False only
 * when frozen. Error-tolerant — a failed read (SQL not run yet)
 * means "not frozen", so nothing breaks before the migration.
 */
export async function coachCanWrite(
  admin: AdminClient,
  coach: { id: string; is_founder?: boolean | null },
): Promise<boolean> {
  if (coach.is_founder) return true;
  const sub = await getCoachSubscription(admin, coach.id);
  return !isCoachFrozen(false, sub);
}

/* ------------------------------------------------------------------ */
/* Trial                                                               */
/* ------------------------------------------------------------------ */

/** Trial end = start + PRICING.coach.trial.days, as an ISO string. */
export function coachTrialEndsAt(from: Date | string): string {
  const start = from instanceof Date ? from : new Date(from);
  return new Date(
    start.getTime() + PRICING.coach.trial.days * 86400000,
  ).toISOString();
}

/** Grace end = start + PRICING.coach.grace.days, as an ISO string. */
export function coachGraceEndsAt(from: Date | string): string {
  const start = from instanceof Date ? from : new Date(from);
  return new Date(
    start.getTime() + PRICING.coach.grace.days * 86400000,
  ).toISOString();
}

/** True when the row is a trial that has not ended yet. */
export function isCoachTrialActive(
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  if (!sub || sub.status !== "trial" || !sub.current_period_end) return false;
  return new Date(sub.current_period_end).getTime() > now.getTime();
}

/** Whole days left on a trial (0 when ended, or not a trial). */
export function coachTrialDaysLeft(
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): number {
  if (!sub || sub.status !== "trial" || !sub.current_period_end) return 0;
  const ms = new Date(sub.current_period_end).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}

/** True in the last few days of a trial — time to nudge. */
export function coachTrialNudgeDue(
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  const left = coachTrialDaysLeft(sub, now);
  return left > 0 && left <= PRICING.coach.trial.nudgeDaysBeforeEnd;
}

/** Whole days left on a grace period (0 when ended, or not grace). */
export function coachGraceDaysLeft(
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): number {
  if (!sub || sub.status !== "grace" || !sub.current_period_end) return 0;
  const ms = new Date(sub.current_period_end).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}

/** True in the last few days of a grace period — time to nudge. */
export function coachGraceNudgeDue(
  sub: CoachSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  const left = coachGraceDaysLeft(sub, now);
  return left > 0 && left <= PRICING.coach.grace.nudgeDaysBeforeEnd;
}

/**
 * Start the trial for a coach on their first dashboard load.
 * First load only: a coach who already has any subscription row
 * (trialled, paying, grace, frozen) never gets another trial, and
 * a founder never gets one. No card, no Stripe: the trial is a
 * local row (status 'trial', current_period_end = start + 14
 * days). Throws on a DB failure — the caller (dashboard) catches
 * it, so a trial that cannot start never breaks the page.
 */
export async function startCoachTrialIfEligible(
  admin: AdminClient,
  coachId: string,
): Promise<{ started: boolean; endsAt: string | null }> {
  const existing = await getCoachSubscription(admin, coachId);
  if (existing) return { started: false, endsAt: null };
  const { data: profile } = await admin
    .from("profiles")
    .select("is_founder")
    .eq("id", coachId)
    .single();
  if ((profile as { is_founder?: boolean | null } | null)?.is_founder) {
    return { started: false, endsAt: null };
  }
  const endsAt = coachTrialEndsAt(new Date());
  const { error } = await admin.from("coach_subscriptions").upsert(
    {
      coach_id: coachId,
      stripe_customer_id: null,
      stripe_subscription_id: null,
      status: "trial",
      cancel_at_period_end: false,
      current_period_end: endsAt,
    },
    { onConflict: "coach_id" },
  );
  if (error) throw new Error(error.message);
  return { started: true, endsAt };
}

/**
 * Move an expired trial into grace: status 'grace',
 * current_period_end = now + 7 days. Called by the daily trial
 * sweep only — never by a Stripe event. A row that is not a trial
 * is left alone (the update is guarded on status).
 */
export async function expireCoachTrial(
  admin: AdminClient,
  coachId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await admin
    .from("coach_subscriptions")
    .update({
      status: "grace",
      current_period_end: coachGraceEndsAt(new Date()),
    })
    .eq("coach_id", coachId)
    .eq("status", "trial");
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/**
 * End an expired grace period: status 'expired' — the coach is now
 * frozen/read-only until they resubscribe. Called by the daily
 * trial sweep only. A row that is not in grace is left alone.
 */
export async function expireCoachGrace(
  admin: AdminClient,
  coachId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await admin
    .from("coach_subscriptions")
    .update({ status: "expired" })
    .eq("coach_id", coachId)
    .eq("status", "grace");
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Stripe checkout + webhook sync (mirror of the pupil functions in  */
/* src/lib/tiers.ts)                                                   */
/* ------------------------------------------------------------------ */

/**
 * Record a completed coach Checkout (webhook:
 * checkout.session.completed with metadata.kind === 'coach-tier').
 * Idempotent on stripe_subscription_id — a subscription already
 * recorded is returned as a duplicate and the row is left alone.
 * Replaces any trial/grace/frozen row — a coach never has two
 * live billing sources, and resubscribing restores full access
 * instantly.
 */
export async function recordCoachCheckout(
  admin: AdminClient,
  input: {
    coachId: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string;
    status: string;
    currentPeriodEnd: string | null;
  },
): Promise<{ ok: boolean; duplicate?: boolean; error?: string }> {
  const existing = await getCoachSubscription(admin, input.coachId);
  if (
    existing?.stripe_subscription_id === input.stripeSubscriptionId &&
    existing.status === "active"
  ) {
    return { ok: true, duplicate: true };
  }
  const { error } = await admin.from("coach_subscriptions").upsert(
    {
      coach_id: input.coachId,
      stripe_customer_id: input.stripeCustomerId,
      stripe_subscription_id: input.stripeSubscriptionId,
      status: input.status,
      cancel_at_period_end: false,
      current_period_end: input.currentPeriodEnd,
    },
    { onConflict: "coach_id" },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Shape of a Stripe subscription object as far as the sync cares —
 * plain data, so the webhook can pass the Stripe object straight in
 * without this module importing Stripe. (Same shape as the pupil
 * StripeSubscriptionLike in src/lib/tiers.ts.) */
export type CoachStripeSubscriptionLike = {
  id: string;
  customer: string | { id: string } | null;
  status: string;
  cancel_at_period_end: boolean;
  items?: { data?: Array<{ current_period_end?: number | null }> } | null;
  current_period_end?: number | null;
  metadata?: Record<string, string | undefined> | null;
};

/**
 * Sync a Stripe subscription event (customer.subscription.updated /
 * customer.subscription.deleted) into coach_subscriptions. A
 * deleted subscription does NOT freeze the coach at once — it
 * moves them to grace (7 days, full access), and the sweep freezes
 * them only when grace runs out. A live (active/trialing)
 * subscription sets the row active. past_due / unpaid leave the
 * access alone (Stripe retries payment — the coach stays full
 * access until the subscription is actually deleted).
 */
export async function applyCoachSubscriptionEvent(
  admin: AdminClient,
  sub: CoachStripeSubscriptionLike,
): Promise<{
  ok: boolean;
  coachId: string | null;
  movedToGrace: boolean;
  error?: string;
}> {
  const customerId =
    typeof sub.customer === "string"
      ? sub.customer
      : (sub.customer?.id ?? null);
  // Find the row by Stripe subscription id first; fall back to the
  // coach id in the subscription metadata (set at Checkout).
  let row: CoachSubscriptionRow | null = null;
  try {
    const { data } = await admin
      .from("coach_subscriptions")
      .select("*")
      .eq("stripe_subscription_id", sub.id)
      .single();
    row = (data as CoachSubscriptionRow | null) ?? null;
  } catch {
    row = null;
  }
  const coachId = row?.coach_id ?? sub.metadata?.coach_id ?? null;
  if (!coachId) {
    return { ok: false, coachId: null, movedToGrace: false, error: "No coach found for that subscription." };
  }
  const isDeleted = sub.status === "canceled" || sub.status === "incomplete_expired";
  // Period end from the Stripe object (item-level in this API
  // version — same helper as the pupil sync).
  const periodEndIso = subscriptionPeriodEndIso(sub);
  if (isDeleted) {
    // Paid period over (or never completed): 7-day grace, full
    // access — the sweep freezes the coach only when grace ends.
    const { error } = await admin
      .from("coach_subscriptions")
      .update({
        status: "grace",
        cancel_at_period_end: false,
        current_period_end: coachGraceEndsAt(new Date()),
        stripe_customer_id: customerId ?? row?.stripe_customer_id ?? null,
      })
      .eq("coach_id", coachId);
    if (error) {
      return { ok: false, coachId, movedToGrace: false, error: error.message };
    }
    return { ok: true, coachId, movedToGrace: true };
  }
  const nextStatus = sub.status;
  if (row) {
    const { error } = await admin
      .from("coach_subscriptions")
      .update({
        status: nextStatus,
        cancel_at_period_end: sub.cancel_at_period_end,
        current_period_end: periodEndIso,
        stripe_customer_id: customerId ?? row.stripe_customer_id,
      })
      .eq("id", row.id);
    if (error) {
      return { ok: false, coachId, movedToGrace: false, error: error.message };
    }
  } else {
    // No row yet (e.g. the Checkout event was missed) — record what
    // Stripe says, so the coach's billing still reflects reality.
    const { error } = await admin.from("coach_subscriptions").upsert(
      {
        coach_id: coachId,
        stripe_customer_id: customerId,
        stripe_subscription_id: sub.id,
        status: nextStatus,
        cancel_at_period_end: sub.cancel_at_period_end,
        current_period_end: periodEndIso,
      },
      { onConflict: "coach_id" },
    );
    if (error) {
      return { ok: false, coachId, movedToGrace: false, error: error.message };
    }
  }
  return { ok: true, coachId, movedToGrace: false };
}
