/**
 * Stage 9 — pupil tier helpers. THE single place tier rules live.
 *
 * Every server action that enforces a tier limit calls these helpers
 * — no scattered `pupil_tier === "free"` checks in the actions.
 * The limits themselves live in src/lib/pricing.ts (Paid £14.99/month,
 * 3 check-ins between lessons, 5 basic drills, etc.) and are read
 * from there, never hard-coded here.
 *
 * Pure functions (checkinsUsedPure, canSendMessage, canLogRound,
 * ...) take plain rows so they can be unit-checked in Node without
 * Supabase. The DB helpers take an `admin` client (the Supabase
 * admin client from src/lib/supabase/server) so the callers — server
 * actions and the Stripe webhook — pass the client they already have.
 *
 * The check-in rule, ported from the Muse prototype (checkinsUsed):
 * check-ins used since the pupil's most recent booked/completed
 * lesson. The window opens at the lesson's DATE (date granularity,
 * same as the prototype — a check-in filmed on the lesson day
 * counts against that lesson's block). With no booked/completed
 * lesson yet, every check-in counts. Lesson swings are always
 * allowed and never count against the limit.
 */

import { PRICING, type PupilTier } from "@/lib/pricing";

/** Minimal shape of the Supabase admin client these helpers need.
 * Typed loosely on purpose: the helpers only call `.from().select()`
 * / `.update()` / `.upsert()`, and a loose type keeps this module
 * importable in plain Node for the pure-function checks. */
export type AdminClient = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** A profile row as far as tier rules care: pupil_tier + gifted flag.
 * `paid_gifted` is optional — it does not exist until
 * schema-stage9.sql has been run, and the app must not break before
 * then (it just reads as "not gifted"). */
export type TierProfile = {
  pupil_tier: PupilTier;
  paid_gifted?: boolean | null;
  coach_id?: string | null;
};

/** The pupil's effective tier — read straight from the profile. */
export function effectiveTier(profile: TierProfile): PupilTier {
  return profile.pupil_tier === "paid" ? "paid" : "free";
}

export function isPaidTier(profile: TierProfile): boolean {
  return effectiveTier(profile) === "paid";
}

export function isGiftedPaid(profile: TierProfile): boolean {
  return profile.pupil_tier === "paid" && profile.paid_gifted === true;
}

/** How many check-ins a tier gets between lessons (3 Paid, 0 Free). */
export function checkinLimitFor(profile: TierProfile): number {
  return isPaidTier(profile)
    ? PRICING.pupil.paid.videoCheckInsBetweenLessons
    : PRICING.pupil.free.videoCheckInsBetweenLessons;
}

/** Price label for the Paid tier, from PRICING — never hard-coded. */
export function paidPriceLabel(): string {
  return `£${PRICING.pupil.paid.priceMonthlyPence / 100}/month`;
}

/* ------------------------------------------------------------------ */
/* Check-ins                                                           */
/* ------------------------------------------------------------------ */

export type LessonBookingRow = {
  lesson_date: string;
  status: string;
};

export type SwingKindRow = {
  kind: string;
  created_at: string;
};

/**
 * Pure check-in count: how many `kind = 'checkin'` swings fall on
 * or after the pupil's most recent booked/completed lesson date.
 * No booked/completed lesson yet → every check-in counts.
 * (Prototype: checkinsUsed in the Muse prototype — same rule, same
 * date granularity; the hosted app reads created_at where the
 * prototype read swing_date.)
 */
export function checkinsUsedPure(
  bookings: LessonBookingRow[],
  swings: SwingKindRow[],
): number {
  const bookedDates = bookings
    .filter((b) => b.status === "booked" || b.status === "completed")
    .map((b) => b.lesson_date)
    .sort();
  const lastLesson = bookedDates[bookedDates.length - 1] ?? null;
  return swings.filter((s) => {
    if (s.kind !== "checkin") return false;
    if (!lastLesson) return true;
    // Date part of created_at (YYYY-MM-DD) vs the lesson date.
    return s.created_at.slice(0, 10) >= lastLesson;
  }).length;
}

/** Used / limit / remaining for a pupil, for the plan page + forms. */
export function checkinStatus(
  profile: TierProfile,
  used: number,
): { used: number; limit: number; remaining: number; full: boolean } {
  const limit = checkinLimitFor(profile);
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    full: used >= limit,
  };
}

/** DB version of checkinsUsedPure — reads bookings + swings. */
export async function checkinsUsedSinceLesson(
  admin: AdminClient,
  pupilId: string,
): Promise<number> {
  const { data: bookings, error: bookingsError } = await admin
    .from("bookings")
    .select("lesson_date, status")
    .eq("pupil_id", pupilId);
  if (bookingsError) throw new Error(bookingsError.message);
  const { data: swings, error: swingsError } = await admin
    .from("swings")
    .select("kind, created_at")
    .eq("pupil_id", pupilId)
    .eq("kind", "checkin");
  if (swingsError) throw new Error(swingsError.message);
  return checkinsUsedPure(
    (bookings ?? []) as LessonBookingRow[],
    (swings ?? []) as SwingKindRow[],
  );
}

/* ------------------------------------------------------------------ */
/* Per-feature gates (pupil side)                                      */
/* ------------------------------------------------------------------ */

/** Messaging: coaches can always send; pupils only on Paid.
 * Free pupils can still READ their thread (read-only). */
export function canSendMessage(
  profile: TierProfile,
  role: "coach" | "pupil",
): boolean {
  if (role === "coach") return true;
  return isPaidTier(profile);
}

/** On-course rounds are Paid (prototype: round tracking is a Paid
 * feature — Free pupils still see their Combine score update). */
export function canLogRound(profile: TierProfile): boolean {
  return isPaidTier(profile);
}

/** Practice logging itself is for everyone (basic on Free: log a
 * session, see sessions this week only — no streak, no history);
 * full practice (streaks, history, rounds) is Paid. */
export function canSeeFullPractice(profile: TierProfile): boolean {
  return isPaidTier(profile);
}

/** Video tools (drawing view, slow-mo, side-by-side) are Paid —
 * the prototype locks them for a Free pupil on both sides. Free
 * pupils can still watch the video and read written feedback. */
export function videoToolsLocked(profile: TierProfile): boolean {
  return !isPaidTier(profile);
}

/** A drill is usable by a Free pupil only when it is basic. */
export function drillUsableForTier(
  isBasic: boolean,
  profile: TierProfile,
): boolean {
  if (isBasic) return true;
  return isPaidTier(profile);
}

/* ------------------------------------------------------------------ */
/* Pupil subscriptions (Stripe / gifted)                               */
/* ------------------------------------------------------------------ */

export type PupilSubscriptionRow = {
  id: number;
  pupil_id: string;
  coach_id: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: string;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  created_at: string;
};

/** The pupil's subscription row, or null (including when the Stage 9
 * SQL has not been run yet — the table does not exist, and the app
 * must not break on that). Error-tolerant by design. */
export async function getPupilSubscription(
  admin: AdminClient,
  pupilId: string,
): Promise<PupilSubscriptionRow | null> {
  try {
    const { data, error } = await admin
      .from("pupil_subscriptions")
      .select("*")
      .eq("pupil_id", pupilId)
      .single();
    if (error || !data) return null;
    return data as PupilSubscriptionRow;
  } catch {
    return null;
  }
}

/** True when the row is a live Stripe subscription (paying now). */
export function hasActiveStripeSubscription(
  sub: PupilSubscriptionRow | null,
): boolean {
  if (!sub || !sub.stripe_subscription_id) return false;
  return sub.status === "active" || sub.status === "trialing";
}

/** Unix-seconds period end from Stripe → ISO string, or null. */
export function stripePeriodEndIso(
  currentPeriodEnd: number | null | undefined,
): string | null {
  if (!currentPeriodEnd || !Number.isFinite(currentPeriodEnd)) return null;
  return new Date(currentPeriodEnd * 1000).toISOString();
}

/**
 * Period end of a Stripe subscription object. In this Stripe API
 * version (2026-11-18) the period lives on the subscription ITEM
 * (items.data[0].current_period_end), not on the subscription
 * itself — the legacy top-level field is read as a fallback for
 * older payloads.
 */
export function subscriptionPeriodEndUnix(
  sub: {
    items?: { data?: Array<{ current_period_end?: number | null }> } | null;
    current_period_end?: number | null;
  },
): number | null {
  const fromItem = sub.items?.data?.[0]?.current_period_end ?? null;
  if (typeof fromItem === "number" && Number.isFinite(fromItem)) return fromItem;
  if (typeof sub.current_period_end === "number" && Number.isFinite(sub.current_period_end)) {
    return sub.current_period_end;
  }
  return null;
}

/** Period end of a Stripe subscription object, as an ISO string. */
export function subscriptionPeriodEndIso(
  sub: {
    items?: { data?: Array<{ current_period_end?: number | null }> } | null;
    current_period_end?: number | null;
  },
): string | null {
  return stripePeriodEndIso(subscriptionPeriodEndUnix(sub));
}

/**
 * Record a completed tier Checkout (webhook: checkout.session.completed
 * with metadata.kind === 'tier'). Idempotent on
 * stripe_subscription_id — a subscription already recorded is
 * returned as a duplicate and the profile is left alone. Sets the
 * pupil Paid (paid_gifted = false — they are paying now) and upserts
 * the subscription row.
 */
export async function recordTierCheckout(
  admin: AdminClient,
  input: {
    pupilId: string;
    coachId: string | null;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string;
    status: string;
    currentPeriodEnd: string | null;
  },
): Promise<{ ok: boolean; duplicate?: boolean; error?: string }> {
  const existing = await getPupilSubscription(admin, input.pupilId);
  if (
    existing?.stripe_subscription_id === input.stripeSubscriptionId &&
    existing.status === "active"
  ) {
    return { ok: true, duplicate: true };
  }
  const { error: subError } = await admin
    .from("pupil_subscriptions")
    .upsert(
      {
        pupil_id: input.pupilId,
        coach_id: input.coachId,
        stripe_customer_id: input.stripeCustomerId,
        stripe_subscription_id: input.stripeSubscriptionId,
        status: input.status,
        cancel_at_period_end: false,
        current_period_end: input.currentPeriodEnd,
      },
      { onConflict: "pupil_id" },
    );
  if (subError) return { ok: false, error: subError.message };
  const { error: profileError } = await admin
    .from("profiles")
    .update({ pupil_tier: "paid", paid_gifted: false })
    .eq("id", input.pupilId);
  if (profileError) return { ok: false, error: profileError.message };
  return { ok: true };
}

/** Shape of a Stripe subscription object as far as the sync cares —
 * plain data, so the webhook can pass the Stripe object straight in
 * without this module importing Stripe. */
export type StripeSubscriptionLike = {
  id: string;
  customer: string | { id: string } | null;
  status: string;
  cancel_at_period_end: boolean;
  /** Period end lives on the item in this API version (see
   * subscriptionPeriodEndUnix); the legacy top-level field is a
   * fallback. */
  items?: { data?: Array<{ current_period_end?: number | null }> } | null;
  current_period_end?: number | null;
  metadata?: Record<string, string | undefined> | null;
};

/**
 * Sync a Stripe subscription event (customer.subscription.updated /
 * customer.subscription.deleted) into pupil_subscriptions + the
 * profile tier. The gifted guard: a pupil with paid_gifted = true
 * is NEVER downgraded by a Stripe event — only the subscription
 * row is marked cancelled. A live (active/trialing) subscription
 * sets the pupil Paid; a cancelled/expired one drops them to Free
 * unless gifted. past_due / unpaid leave the tier alone (Stripe
 * retries payment — the pupil stays Paid until the subscription is
 * actually deleted).
 */
export async function applySubscriptionEvent(
  admin: AdminClient,
  sub: StripeSubscriptionLike,
): Promise<{
  ok: boolean;
  pupilId: string | null;
  downgraded: boolean;
  giftedKept: boolean;
  error?: string;
}> {
  const customerId =
    typeof sub.customer === "string"
      ? sub.customer
      : (sub.customer?.id ?? null);
  // Find the row by Stripe subscription id first; fall back to the
  // pupil id in the subscription metadata (set at Checkout).
  let row: PupilSubscriptionRow | null = null;
  try {
    const { data } = await admin
      .from("pupil_subscriptions")
      .select("*")
      .eq("stripe_subscription_id", sub.id)
      .single();
    row = (data as PupilSubscriptionRow | null) ?? null;
  } catch {
    row = null;
  }
  const pupilId = row?.pupil_id ?? sub.metadata?.pupil_id ?? null;
  if (!pupilId) {
    return { ok: false, pupilId: null, downgraded: false, giftedKept: false, error: "No pupil found for that subscription." };
  }
  const isDeleted = sub.status === "canceled" || sub.status === "incomplete_expired";
  const nextStatus = isDeleted ? "cancelled" : sub.status;
  const periodEndIso = subscriptionPeriodEndIso(sub);
  if (row) {
    const { error } = await admin
      .from("pupil_subscriptions")
      .update({
        status: nextStatus,
        cancel_at_period_end: sub.cancel_at_period_end,
        current_period_end: periodEndIso,
        stripe_customer_id: customerId ?? row.stripe_customer_id,
      })
      .eq("id", row.id);
    if (error) {
      return { ok: false, pupilId, downgraded: false, giftedKept: false, error: error.message };
    }
  } else {
    // No row yet (e.g. the Checkout event was missed) — record what
    // Stripe says, so the pupil's plan still reflects reality.
    // A standalone player's subscription metadata carries "" for
    // coach_id — normalise it to null, never "" into the uuid column.
    const { error } = await admin.from("pupil_subscriptions").upsert(
      {
        pupil_id: pupilId,
        coach_id: sub.metadata?.coach_id || null,
        stripe_customer_id: customerId,
        stripe_subscription_id: sub.id,
        status: nextStatus,
        cancel_at_period_end: sub.cancel_at_period_end,
        current_period_end: periodEndIso,
      },
      { onConflict: "pupil_id" },
    );
    if (error) {
      return { ok: false, pupilId, downgraded: false, giftedKept: false, error: error.message };
    }
  }
  // The gifted guard — read the profile fresh, never trust a stale copy.
  const { data: profile } = await admin
    .from("profiles")
    .select("pupil_tier, paid_gifted")
    .eq("id", pupilId)
    .single();
  const gifted = (profile as { paid_gifted?: boolean | null } | null)?.paid_gifted === true;
  if (isDeleted) {
    if (gifted) {
      return { ok: true, pupilId, downgraded: false, giftedKept: true };
    }
    const { error } = await admin
      .from("profiles")
      .update({ pupil_tier: "free" })
      .eq("id", pupilId);
    if (error) {
      return { ok: false, pupilId, downgraded: false, giftedKept: false, error: error.message };
    }
    return { ok: true, pupilId, downgraded: true, giftedKept: false };
  }
  if (sub.status === "active" || sub.status === "trialing") {
    const { error } = await admin
      .from("profiles")
      .update({ pupil_tier: "paid", paid_gifted: false })
      .eq("id", pupilId);
    if (error) {
      return { ok: false, pupilId, downgraded: false, giftedKept: false, error: error.message };
    }
  }
  return { ok: true, pupilId, downgraded: false, giftedKept: false };
}

/* ------------------------------------------------------------------ */
/* 30-day free trial of Paid (launch offer)                            */
/* ------------------------------------------------------------------ */

/**
 * 30-day free trial of Paid — the launch offer for every new pupil.
 * No card, no Stripe: on their FIRST sign-in as a pupil (coach or
 * not) the pupil is set Paid with a `pupil_subscriptions` row
 * (status 'trial', current_period_end = start + 30 days). The
 * trial rides the existing `pupil_tier` flag, so every tier gate
 * above works unchanged — the only things that know about trials
 * are this section, the pupil dashboard hook, the join hook
 * (src/app/actions.ts), the daily sweep
 * (src/app/api/trial-sweep/route.ts) and the plan page. At the end
 * the sweep drops them back to Free (status 'expired'). Paying
 * through Stripe or a coach gift replaces the trial row — a pupil
 * never has two live Paid sources.
 */

/** Trial end = start + PRICING.pupil.trial.days, as an ISO string. */
export function trialEndsAt(from: Date | string): string {
  const start = from instanceof Date ? from : new Date(from);
  return new Date(
    start.getTime() + PRICING.pupil.trial.days * 86400000,
  ).toISOString();
}

/** True when the row is a trial that has not ended yet. */
export function isTrialActive(
  sub: PupilSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  if (!sub || sub.status !== "trial" || !sub.current_period_end) return false;
  return new Date(sub.current_period_end).getTime() > now.getTime();
}

/** Whole days left on a trial (0 when ended, or not a trial). */
export function trialDaysLeft(
  sub: PupilSubscriptionRow | null,
  now: Date = new Date(),
): number {
  if (!sub || sub.status !== "trial" || !sub.current_period_end) return 0;
  const ms = new Date(sub.current_period_end).getTime() - now.getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}

/** True in the last few days of a trial — time to nudge. */
export function trialNudgeDue(
  sub: PupilSubscriptionRow | null,
  now: Date = new Date(),
): boolean {
  const left = trialDaysLeft(sub, now);
  return left > 0 && left <= PRICING.pupil.trial.nudgeDaysBeforeEnd;
}

/**
 * Start the trial for a pupil on their first sign-in as a pupil —
 * with or without a coach (coachId is null for a standalone
 * player). First sign-in only: a pupil who already has any
 * subscription row (paid, gifted, trialled, expired) never gets
 * another trial, and a pupil who is already Paid is left alone.
 * Throws on a DB failure — the caller (dashboard, join) catches
 * it, so a trial that cannot start never breaks the page or the
 * join itself.
 */
export async function startTrialIfEligible(
  admin: AdminClient,
  pupilId: string,
  coachId: string | null,
): Promise<{ started: boolean; endsAt: string | null }> {
  const existing = await getPupilSubscription(admin, pupilId);
  if (existing) return { started: false, endsAt: null };
  const { data: profile } = await admin
    .from("profiles")
    .select("pupil_tier, paid_gifted")
    .eq("id", pupilId)
    .single();
  const tier = (profile as TierProfile | null)?.pupil_tier ?? "free";
  if (tier === "paid") return { started: false, endsAt: null };
  const endsAt = trialEndsAt(new Date());
  const { error: subError } = await admin.from("pupil_subscriptions").upsert(
    {
      pupil_id: pupilId,
      coach_id: coachId,
      stripe_customer_id: null,
      stripe_subscription_id: null,
      status: "trial",
      cancel_at_period_end: false,
      current_period_end: endsAt,
    },
    { onConflict: "pupil_id" },
  );
  if (subError) throw new Error(subError.message);
  const { error: profileError } = await admin
    .from("profiles")
    .update({ pupil_tier: "paid", paid_gifted: false })
    .eq("id", pupilId);
  if (profileError) throw new Error(profileError.message);
  return { started: true, endsAt };
}

/**
 * End an expired trial: pupil back to Free, row marked 'expired'
 * (kept, so the plan page can say when the trial ended). Called by
 * the daily trial sweep only — never by a Stripe event.
 */
export async function expireTrial(
  admin: AdminClient,
  pupilId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { error: profileError } = await admin
    .from("profiles")
    .update({ pupil_tier: "free", paid_gifted: false })
    .eq("id", pupilId);
  if (profileError) return { ok: false, error: profileError.message };
  const { error: subError } = await admin
    .from("pupil_subscriptions")
    .update({ status: "expired" })
    .eq("pupil_id", pupilId)
    .eq("status", "trial");
  if (subError) return { ok: false, error: subError.message };
  return { ok: true };
}
