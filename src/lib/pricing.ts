/**
 * TPP pricing — single source of truth, easy to edit.
 * Stage 1: founders are free forever, beta pupils are free.
 * Paid pupil tier is £12/month (pupil pays). Stripe IS wired in
 * Stage 3, test mode only, for lesson packages (Single Lesson £45,
 * 5-Lesson Block £199, Monthly Coaching £99 — see the seeded
 * lesson_packages in supabase/schema-stage3.sql). The £12/month
 * pupil tier itself is NOT charged yet — its Stripe checkout lands
 * in Stage 9. No real money moves anywhere in Stage 3.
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
      priceMonthlyPence: 1200, // £12.00/month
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
    // Coaches are not charged in the beta. Founders are free forever.
    // Other coaches' pricing (£19 / £29 / £49 in the business plan)
    // is a later-stage decision — no coach billing is wired in Stage 3.
    betaFree: true,
    founderFreeForever: true,
  },
  beta: {
    // While beta is on, every pupil is treated as free-to-use:
    // Paid-tier features are gifted by the coach, no card is taken.
    enabled: true,
    note: "Beta: all pupils free. Turn off in Stage 9 when ready to charge £12/mo.",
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
  return tier === "paid" ? "Paid — £12/month" : "Free";
}
