/**
 * TPP Darts module — Stage 1 foundations (12 Dec 2026).
 *
 * Darts is HIDDEN from the public while it is built: only founders
 * (profiles.is_founder) can see the homepage sport picker or reach
 * any /darts route. Everything darts lives in this file,
 * src/app/darts/ and the darts_-prefixed tables
 * (supabase/schema-darts-stage1.sql), so removing the module is
 * deleting those — golf never knows it was there.
 *
 * This file is pure (types + maths) so client and server
 * components can both use it. Data fetching lives in
 * src/app/darts/data.ts.
 */

import type { ProfileRow } from "@/lib/stage2";

/** The one gate for the whole module. Founder-only while darts is
 * built in hiding; widening access later (darts coach, then public
 * launch) is a change here, not a hunt through pages. */
export function canSeeDarts(
  profile: Pick<ProfileRow, "is_founder"> | null | undefined,
): boolean {
  return profile?.is_founder === true;
}

/* ------------------------------------------------------------------ */
/* Row types — mirror supabase/schema-darts-stage1.sql exactly.        */
/* ------------------------------------------------------------------ */

export type DartsPlayerRow = {
  id: number;
  profile_id: string;
  coach_id: string | null;
  display_name: string | null;
  created_at: string;
};

/** Where match data came from. Free text in the database so new
 * import routes never need a migration; these are the known
 * values (Stage 5 builds the imports). */
export type DartsMatchSource =
  | "scorer"
  | "dartsmind"
  | "dartcounter"
  | "orakel"
  | "seer"
  | "omni"
  | "scolia"
  | "csv"
  | "manual"
  | (string & {});

export type DartsMatchRow = {
  id: number;
  player_id: number;
  opponent_name: string | null;
  format: string; // e.g. 'best_of_5_legs'
  source: DartsMatchSource;
  /** Raw import payload (parsed screenshot fields, CSV row,
   * device export) kept for re-checking/re-parsing. */
  source_detail: Record<string, unknown> | null;
  played_at: string;
  legs_won: number;
  legs_lost: number;
  created_at: string;
};

/** One dart as stored in darts_legs.darts (dart-by-dart history). */
export type DartsDart = {
  label: string; // 'T20', 'D16', '5', 'MISS', 'BULL'
  value: number; // points scored
};

export type DartsLegRow = {
  id: number;
  match_id: number;
  leg_number: number;
  darts_thrown: number;
  scored: number;
  checkout_score: number | null;
  checkout_dart: string | null;
  won: boolean;
  first9_scored: number | null;
  visits: number[];
  darts: DartsDart[] | null;
  created_at: string;
};

export type DartsTestKind = "checkout" | "doubles" | "scoring" | "bull";

export type DartsTestRow = {
  id: number;
  player_id: number;
  kind: DartsTestKind;
  score: number;
  detail: Record<string, unknown>;
  taken_at: string;
};

export type DartsDrillCategory =
  | "scoring"
  | "doubles"
  | "checkouts"
  | "bull"
  | "pressure";

export type DartsDrillRow = {
  id: number;
  coach_id: string;
  title: string;
  category: DartsDrillCategory;
  instructions: string | null;
  created_at: string;
};

export type DartsDrillAssignmentRow = {
  id: number;
  drill_id: number;
  player_id: number;
  done_at: string | null;
  created_at: string;
};

/** Test Centre cards, in mockup order. */
export const DARTS_TESTS: {
  kind: DartsTestKind;
  title: string;
  blurb: string;
  scoreLabel: string;
}[] = [
  {
    kind: "checkout",
    title: "Checkout challenge",
    blurb: "Set finishes from 61–100, then 101–170. Score is finishes taken out of attempts, per finish band.",
    scoreLabel: "finishes",
  },
  {
    kind: "doubles",
    title: "Doubles around the board",
    blurb: "Doubles 1–20 plus bull. Score is total darts taken and doubles hit %.",
    scoreLabel: "darts",
  },
  {
    kind: "scoring",
    title: "Scoring test",
    blurb: "10 visits at treble 20. Score is the total, with ton-plus visits and 180s counted.",
    scoreLabel: "points",
  },
  {
    kind: "bull",
    title: "Bull test",
    blurb: "10 visits at the bull. Outer 25s and bulls counted.",
    scoreLabel: "points",
  },
];

/* ------------------------------------------------------------------ */
/* Stats helpers — pure functions over leg rows.                       */
/* ------------------------------------------------------------------ */

type LegStatsInput = Pick<
  DartsLegRow,
  "darts_thrown" | "scored" | "first9_scored" | "won" | "visits"
>;

/** 3-dart average across legs (points per visit). Null when no
 * darts have been thrown yet — pages show an empty state, not 0. */
export function threeDartAverage(legs: LegStatsInput[]): number | null {
  const darts = legs.reduce((sum, leg) => sum + leg.darts_thrown, 0);
  if (darts === 0) return null;
  const scored = legs.reduce((sum, leg) => sum + leg.scored, 0);
  return (scored / darts) * 3;
}

/** First-9 average (points per visit over the first nine darts of
 * each leg). Legs without first9_scored are skipped; each counted
 * leg contributes nine darts. */
export function firstNineAverage(legs: LegStatsInput[]): number | null {
  const counted = legs.filter((leg) => leg.first9_scored != null);
  if (counted.length === 0) return null;
  const scored = counted.reduce((sum, leg) => sum + (leg.first9_scored ?? 0), 0);
  return (scored / (counted.length * 9)) * 3;
}

/** Checkout % from finishes taken / attempts. Null with no
 * attempts yet. */
export function checkoutPct(hits: number, attempts: number): number | null {
  if (attempts <= 0) return null;
  return (hits / attempts) * 100;
}

/** Legs won % across the given legs. Null with no legs. */
export function legsWonPct(legs: Pick<DartsLegRow, "won">[]): number | null {
  if (legs.length === 0) return null;
  return (legs.filter((leg) => leg.won).length / legs.length) * 100;
}

/** Count of visits scoring at least `threshold` (100+, 140+, 180). */
export function visitsAtLeast(legs: LegStatsInput[], threshold: number): number {
  return legs.reduce(
    (sum, leg) =>
      sum + (leg.visits ?? []).filter((visit) => visit >= threshold).length,
    0,
  );
}

/** Best leg = fewest darts in a won leg. Null when none won yet. */
export function bestLegDarts(
  legs: Pick<DartsLegRow, "won" | "darts_thrown">[],
): number | null {
  const won = legs.filter((leg) => leg.won && leg.darts_thrown > 0);
  if (won.length === 0) return null;
  return Math.min(...won.map((leg) => leg.darts_thrown));
}

/** One-decimal display for averages ("68.3"), dash when unknown. */
export function formatAverage(value: number | null): string {
  return value == null ? "—" : value.toFixed(1);
}

/** Whole-number % display ("40%"), dash when unknown. */
export function formatPct(value: number | null): string {
  return value == null ? "—" : `${Math.round(value)}%`;
}
