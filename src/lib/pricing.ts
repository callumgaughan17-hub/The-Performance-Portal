/**
 * TPP pricing — single source of truth, easy to edit.
 * Stage 9: the beta is OFF — pupils pay £14.99/month for Paid through
 * Stripe Checkout (test mode only, see src/app/actions-stage9.ts).
 * Coaches can still gift Paid free to beta pupils from the coach
 * dashboard (src/app/actions-stage9.ts giftPaid). Founders are free
 * forever. Lesson packages are separate: Single Lesson £45,
 * 5-Lesson Block £199, Monthly Coaching £99 — see the seeded
 * lesson_packages in supabase/schema-stage3.sql. No real money moves
 * anywhere while Stripe is in test mode.
 *
 * To change pricing later, edit ONLY this file (and the matching
 * lesson package in the Bookings page / database). Founders are
 * flagged in the database (`profiles.is_founder`), never by
 * hard-coding an email here — the founder emails below are only
 * the initial seed list for setup.
 */

export const PRICING = {
  currency: "GBP",
  pupil: {
    // 14-day free trial of Paid — the launch offer for every new
    // pupil, starting at sign-up. No card, no Stripe: the trial
    // rides the pupil_tier flag (see src/lib/tiers.ts), and the
    // daily sweep drops them back to Free at the end unless they
    // upgrade.
    trial: {
      days: 14,
      nudgeDaysBeforeEnd: 3, // inbox nudge this many days before it ends
    },
    free: {
      name: "Free",
      priceMonthlyPence: 0,
      videoCheckInsBetweenLessons: 0, // lesson swings only
      drills: 5, // basic drills only
      combineHistory: false, // latest score only
      messaging: "read-only",
      practiceLogging: "basic",
      leaderboardEligible: false,
      rewards: "referral-only",
    },
    paid: {
      name: "Paid",
      priceMonthlyPence: 1499, // £14.99/month
      videoCheckInsBetweenLessons: 3,
      drills: "unlimited",
      combineHistory: true,
      messaging: "full",
      practiceLogging: "full",
      leaderboardEligible: true,
      rewards: "full",
    },
  },
  coach: {
    // Coach subscription — LIVE since 2026-12-08 (test mode only,
    // like pupil Paid). £39.99/month flat, NO tiers, no plan
    // picker: one price for every coach. New coaches get a 2-week
    // free trial, no card (mirrors the pupil trial). Founders are
    // free forever (profiles.is_founder — never charged, never
    // trialled). When a trial ends unpaid: 7-day grace (full
    // access, email nudges), then read-only/frozen — the coach can
    // still sign in and view everything, but cannot create lessons,
    // assign drills, send feedback or messages, or take on new
    // pupils. Resubscribing restores full access instantly. Coach
    // subscription money goes to TPP (the platform), like pupil
    // subs — only lesson/package money goes to the coach via
    // Stripe Connect. Cancel keeps full access until the paid
    // period ends, then the same grace → read-only path.
    trial: {
      days: 14,
      nudgeDaysBeforeEnd: 3, // inbox nudge this many days before it ends
    },
    grace: {
      days: 7,
      nudgeDaysBeforeEnd: 3, // inbox nudge this many days before grace ends
    },
    subscription: {
      name: "Coach",
      priceMonthlyPence: 3999, // £39.99/month
    },
    betaFree: false,
    founderFreeForever: true,
  },
  beta: {
    // Beta is OFF (Stage 9): pupils pay £14.99/month for Paid through
    // Stripe Checkout (test mode only). Coaches can still gift Paid
    // free to individual pupils — that is the beta place now. New
    // pupils also get a 14-day free trial of Paid on first join
    // (PRICING.pupil.trial above) — the launch offer.
    enabled: false,
    note: "Beta is off since Stage 9: Paid is charged at £14.99/mo via Stripe test mode; coaches gift Paid free to beta pupils.",
  },
  videoStorage: {
    maxSeconds: 30,
    maxBytes: 25 * 1024 * 1024, // 25 MB
    compressOnUpload: true,
    deleteAfterMonths: 6, // unprotected videos only; latest swing / annotated / feedback videos are kept
  },
} as const;

/** Founder coach emails — initial seed list only. The database flag is authoritative. */
export const FOUNDER_COACH_EMAILS = [
  // Callum — Normanton Golf Club (founder, free forever)
  // Richard Law — founder coach (free forever)
  // Fill in at setup time in Supabase, via the seed SQL in supabase/schema.sql.
  // Do NOT commit real emails here.
] as const;

export type PupilTier = "free" | "paid";

export function pupilTierLabel(tier: PupilTier): string {
  return tier === "paid" ? "Paid — £14.99/month" : "Free";
}

/** One package row, as stored in lesson_packages (subset of fields
 * this helper needs). */
export type PackageRowLike = {
  coach_id: string | null;
  name: string;
  price_pence: number;
};

/** Effective package list for one coach's own pages (Settings,
 * Bookings): shared templates + the coach's own rows, one row per
 * name — the coach's own row wins even when hidden, so an inactive
 * own row shadows the shared default of the same name. Inactive rows
 * are kept (the coach needs to see hidden packages to show them
 * again); pupils never see them — the pupil buy list is
 * visiblePackages in actions-stage3, which filters to active only. */
export function effectivePackages<T extends PackageRowLike>(rows: T[]): T[] {
  const byName = new Map<string, T>();
  for (const p of rows) if (p.coach_id === null) byName.set(p.name, p);
  for (const p of rows) if (p.coach_id !== null) byName.set(p.name, p);
  return [...byName.values()].sort((a, b) => a.price_pence - b.price_pence);
}
