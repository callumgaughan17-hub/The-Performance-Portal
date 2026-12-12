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
    blurb: "10 set finishes from 32 to 161, one visit each. Score is finishes taken out of 10.",
    scoreLabel: "finishes",
  },
  {
    kind: "doubles",
    title: "Doubles around the board",
    blurb: "Doubles 1–20 plus bull, in order. Score is total darts taken — lower is better.",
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
    blurb: "10 darts at the bull. Score is points — 25 for the outer, 50 for the bull.",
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

/* ------------------------------------------------------------------ */
/* Stage 3 — derived stats from real legs.                             */
/*                                                                     */
/* Checkout attempts are not stored as a column. Where a leg carries  */
/* dart-by-dart history (scorer / Dartsmind import) attempts are      */
/* derived honestly by replaying the leg from 501: a dart thrown      */
/* when the remaining score is exactly a double (2,4,…,40 or bull 50) */
/* is an attempt at that double; it is a hit only if the dart thrown  */
/* is that double. Bust visits revert, as they did on the board.      */
/* Legs without dart-by-dart data contribute finishes (checkout_score)*/
/* but no attempts — nothing is invented.                             */
/* ------------------------------------------------------------------ */

export type DoubleStat = {
  /** 'D1'…'D20' or 'BULL'. */
  label: string;
  /** Doubles hit anywhere in the leg (scoring or finishing). */
  hits: number;
  /** Darts thrown at this double to finish (derived, see above). */
  attempts: number;
  /** Attempts that hit. */
  attemptHits: number;
};

const DOUBLE_LABELS = [
  ...Array.from({ length: 20 }, (_, i) => `D${i + 1}`),
  "BULL",
];

/** Remaining score that makes `label` the finishing dart, or null. */
function finishRemaining(label: string): number | null {
  if (label === "BULL") return 50;
  const match = /^D(\d{1,2})$/.exec(label);
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 1 && n <= 20 ? n * 2 : null;
}

function isDoubleLabel(label: string): boolean {
  return finishRemaining(label) != null;
}

/** Replay one leg's darts, tallying double hits and derived
 * finishing attempts into `tally`. */
function replayLegDoubles(
  leg: Pick<DartsLegRow, "darts">,
  tally: Map<string, DoubleStat>,
): void {
  if (!leg.darts?.length) return;
  let remaining = 501;
  let visitStart = 501;
  let dartsInVisit = 0;
  for (const dart of leg.darts) {
    const label = (dart.label ?? "").toUpperCase();
    // Attempt: remaining is exactly a double before this dart.
    for (const stat of tally.values()) {
      if (finishRemaining(stat.label) === remaining) {
        stat.attempts += 1;
        if (label === stat.label) stat.attemptHits += 1;
        break;
      }
    }
    if (isDoubleLabel(label)) {
      const stat = tally.get(label);
      if (stat) stat.hits += 1;
    }
    const next = remaining - (dart.value ?? 0);
    dartsInVisit += 1;
    const bust =
      next < 0 || next === 1 || (next === 0 && !isDoubleLabel(label));
    if (bust) {
      remaining = visitStart;
      dartsInVisit = 0;
      continue;
    }
    remaining = next;
    if (remaining === 0 || dartsInVisit === 3) {
      visitStart = remaining;
      dartsInVisit = 0;
    }
  }
}

/** Per-double hits + derived finishing attempts, D1–D20 then BULL.
 * `legsWithDarts` says how much dart-by-dart data backed it. */
export function doublesBreakdown(
  legs: Pick<DartsLegRow, "darts">[],
): { doubles: DoubleStat[]; legsWithDarts: number } {
  const tally = new Map<string, DoubleStat>(
    DOUBLE_LABELS.map((label) => [
      label,
      { label, hits: 0, attempts: 0, attemptHits: 0 },
    ]),
  );
  let legsWithDarts = 0;
  for (const leg of legs) {
    if (leg.darts?.length) legsWithDarts += 1;
    replayLegDoubles(leg, tally);
  }
  return { doubles: [...tally.values()], legsWithDarts };
}

/** Overall checkout % from derived double attempts (hits/attempts).
 * Null when no dart-by-dart leg has produced an attempt yet. */
export function derivedCheckoutPct(
  legs: Pick<DartsLegRow, "darts">[],
): { pct: number | null; hits: number; attempts: number } {
  const { doubles } = doublesBreakdown(legs);
  const attempts = doubles.reduce((sum, d) => sum + d.attempts, 0);
  const hits = doubles.reduce((sum, d) => sum + d.attemptHits, 0);
  return { pct: checkoutPct(hits, attempts), hits, attempts };
}

/** Highest checkout taken (checkout_score on won legs). */
export function highestCheckout(
  legs: Pick<DartsLegRow, "checkout_score">[],
): number | null {
  const scores = legs
    .map((leg) => leg.checkout_score)
    .filter((score): score is number => score != null);
  return scores.length ? Math.max(...scores) : null;
}

export type CheckoutBand = {
  label: string;
  min: number;
  max: number;
  finishes: number;
  highest: number | null;
};

export const CHECKOUT_BANDS: [number, number][] = [
  [2, 40],
  [41, 80],
  [81, 100],
  [101, 130],
  [131, 170],
];

/** Finishes taken by band. Attempts per band are not stored, so
 * this is counts + highest only — labelled as finishes in the UI. */
export function checkoutBands(
  legs: Pick<DartsLegRow, "checkout_score">[],
): CheckoutBand[] {
  const scores = legs
    .map((leg) => leg.checkout_score)
    .filter((score): score is number => score != null);
  return CHECKOUT_BANDS.map(([min, max]) => {
    const inBand = scores.filter((score) => score >= min && score <= max);
    return {
      label: `${min}–${max}`,
      min,
      max,
      finishes: inBand.length,
      highest: inBand.length ? Math.max(...inBand) : null,
    };
  });
}

export type MatchAveragePoint = {
  matchId: number;
  playedAt: string;
  opponentName: string | null;
  average: number;
  legs: number;
};

/** 3-dart average per match, oldest first, for the trend chart.
 * Matches with no darts thrown are skipped. */
export function matchAverageTrend(
  matches: DartsMatchRow[],
  legs: DartsLegRow[],
): MatchAveragePoint[] {
  const legsByMatch = new Map<number, DartsLegRow[]>();
  for (const leg of legs) {
    const list = legsByMatch.get(leg.match_id) ?? [];
    list.push(leg);
    legsByMatch.set(leg.match_id, list);
  }
  return [...matches]
    .sort(
      (a, b) =>
        new Date(a.played_at).getTime() - new Date(b.played_at).getTime(),
    )
    .flatMap((match) => {
      const matchLegs = legsByMatch.get(match.id) ?? [];
      const average = threeDartAverage(matchLegs);
      if (average == null) return [];
      return [
        {
          matchId: match.id,
          playedAt: match.played_at,
          opponentName: match.opponent_name,
          average,
          legs: matchLegs.length,
        },
      ];
    });
}

/** Legs newest first by match date, then leg number descending.
 * (Leg created_at is the save time — same for a whole match — so
 * match played_at is the honest ordering.) */
export function legsNewestFirst(
  matches: DartsMatchRow[],
  legs: DartsLegRow[],
): DartsLegRow[] {
  const playedAt = new Map(
    matches.map((match) => [match.id, new Date(match.played_at).getTime()]),
  );
  return [...legs].sort((a, b) => {
    const byMatch = (playedAt.get(b.match_id) ?? 0) - (playedAt.get(a.match_id) ?? 0);
    if (byMatch !== 0) return byMatch;
    if (b.match_id !== a.match_id) return b.match_id - a.match_id;
    return b.leg_number - a.leg_number;
  });
}

export function legAverage(
  leg: Pick<DartsLegRow, "darts_thrown" | "scored">,
): number | null {
  return leg.darts_thrown > 0 ? (leg.scored / leg.darts_thrown) * 3 : null;
}

/* ------------------------------------------------------------------ */
/* Focus First + rewards milestones.                                   */
/* ------------------------------------------------------------------ */

export type DartsFocus = {
  title: string;
  line: string;
  href: string;
  cta: string;
};

/** Rough checkout-% benchmark for a given 3-dart average.
 * Estimate only — labelled as such wherever shown. */
function expectedCheckoutPct(average: number): number {
  // ~15% at a 45 average rising to ~40% at 85.
  return Math.min(45, Math.max(10, 15 + (average - 45) * 0.625));
}

/**
 * Weakest area from real data, plain English. Candidates are
 * scored by how far they sit from a sensible mark; the worst
 * wins. Little data -> build the sample first.
 */
export function dartsFocusFirst(legs: DartsLegRow[]): DartsFocus {
  if (legs.length === 0) {
    return {
      title: "Play your first leg",
      line: "Your average, first-9, checkout % and weakest area land here once legs are in. Open the scorer and throw.",
      href: "/darts/scorer",
      cta: "Open the scorer",
    };
  }
  if (legs.length < 5) {
    return {
      title: "Build your sample",
      line: `${legs.length} leg${legs.length === 1 ? "" : "s"} in — a few more and Focus First can call your weakest area properly instead of guessing.`,
      href: "/darts/scorer",
      cta: "Score more legs",
    };
  }

  const average = threeDartAverage(legs);
  const first9 = firstNineAverage(legs);
  const checkout = derivedCheckoutPct(legs);
  const { doubles } = doublesBreakdown(legs);
  const totalVisits = legs.reduce(
    (sum, leg) => sum + (leg.visits?.length ?? 0),
    0,
  );
  const tonPlusRate =
    totalVisits > 0 ? visitsAtLeast(legs, 100) / totalVisits : null;

  type Candidate = DartsFocus & { severity: number };
  const candidates: Candidate[] = [];

  if (average != null && first9 != null && first9 < average - 3) {
    candidates.push({
      severity: (average - first9) / 10,
      title: "Scoring start",
      line: `Your first-9 (${formatAverage(first9)}) is running below your overall average (${formatAverage(average)}) — the start of the leg is where the points are.`,
      href: "/darts/test-centre#scoring",
      cta: "Try the scoring test",
    });
  }

  if (average != null && checkout.pct != null && checkout.attempts >= 10) {
    const expected = expectedCheckoutPct(average);
    if (checkout.pct < expected - 5) {
      candidates.push({
        severity: (expected - checkout.pct) / 15,
        title: "Finishing",
        line: `Checkout ${formatPct(checkout.pct)} (${checkout.hits}/${checkout.attempts} darts at a double) is below the roughly ${Math.round(expected)}% mark for a ${formatAverage(average)} average (estimate) — doubles practice is the quickest win.`,
        href: "/darts/drills",
        cta: "See your drills",
      });
    }
  }

  const attempted = doubles.filter((d) => d.attempts >= 3);
  const problem = attempted
    .filter((d) => d.attemptHits / d.attempts <= 0.2)
    .sort((a, b) => b.attempts - a.attempts)[0];
  if (problem) {
    candidates.push({
      severity: 0.8,
      title: `Problem double: ${problem.label}`,
      line: `${problem.attemptHits} from ${problem.attempts} darts at ${problem.label} to finish. Groove it in doubles practice until it stops costing legs.`,
      href: "/darts/test-centre#doubles",
      cta: "Doubles around the board",
    });
  }

  if (average != null && average >= 55 && tonPlusRate != null && tonPlusRate < 0.12) {
    candidates.push({
      severity: 0.6,
      title: "Ton-plus scoring",
      line: `Only ${Math.round(tonPlusRate * 100)}% of your visits are 100+. More treble-20 visits shorten legs before finishing even matters.`,
      href: "/darts/test-centre#scoring",
      cta: "Try the scoring test",
    });
  }

  if (candidates.length === 0) {
    return {
      title: "Keep the standard",
      line: `Average ${formatAverage(average)} with no obvious leak — finishing and scoring are holding up. A Test Centre score gives your coach a benchmark to beat.`,
      href: "/darts/test-centre",
      cta: "Open the Test Centre",
    };
  }
  candidates.sort((a, b) => b.severity - a.severity);
  const { severity: _severity, ...focus } = candidates[0];
  return focus;
}

export type DartsMilestone = {
  label: string;
  achieved: boolean;
  detail: string;
};

/** Simple rewards milestones from real data — achieved ones first
 * in the UI, then the next ones to chase. */
export function dartsMilestones(legs: DartsLegRow[]): DartsMilestone[] {
  const oneEighties = visitsAtLeast(legs, 180);
  const tonPlus = visitsAtLeast(legs, 100);
  const highest = highestCheckout(legs);
  const bestLeg = bestLegDarts(legs);
  const legsWon = legs.filter((leg) => leg.won).length;
  return [
    {
      label: "First leg played",
      achieved: legs.length >= 1,
      detail: legs.length >= 1 ? "Done" : "Score a leg to start",
    },
    {
      label: "10 legs played",
      achieved: legs.length >= 10,
      detail: `${Math.min(legs.length, 10)}/10 legs`,
    },
    {
      label: "50 legs played",
      achieved: legs.length >= 50,
      detail: `${Math.min(legs.length, 50)}/50 legs`,
    },
    {
      label: "First 180",
      achieved: oneEighties >= 1,
      detail: oneEighties >= 1 ? `${oneEighties} hit` : "Maximum visit",
    },
    {
      label: "10 ton-plus visits",
      achieved: tonPlus >= 10,
      detail: `${Math.min(tonPlus, 10)}/10 visits of 100+`,
    },
    {
      label: "Ton-plus checkout",
      achieved: highest != null && highest >= 100,
      detail:
        highest != null ? `Best finish ${highest}` : "Finish 100 or more",
    },
    {
      label: "Leg in 18 darts or fewer",
      achieved: bestLeg != null && bestLeg <= 18,
      detail: bestLeg != null ? `Best leg ${bestLeg} darts` : "Win a leg fast",
    },
    {
      label: "10 legs won",
      achieved: legsWon >= 10,
      detail: `${Math.min(legsWon, 10)}/10 legs won`,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Test Centre — Stage 4 playable tests.                               */
/* ------------------------------------------------------------------ */

/** Checkout challenge finishes, low band to big finishes. */
export const CHECKOUT_CHALLENGE_TARGETS = [
  32, 40, 50, 61, 81, 100, 110, 121, 141, 161,
] as const;

/** Doubles around the board order: D1–D20, then bull. */
export const DOUBLES_TARGETS = [
  ...Array.from({ length: 20 }, (_, i) => `D${i + 1}`),
  "BULL",
] as const;

/** Doubles test is total darts, so lower wins; the rest higher. */
export function dartsTestLowerIsBetter(kind: DartsTestKind): boolean {
  return kind === "doubles";
}

export function dartsTestBest(
  tests: Pick<DartsTestRow, "kind" | "score">[],
  kind: DartsTestKind,
): number | null {
  const scores = tests.filter((t) => t.kind === kind).map((t) => t.score);
  if (scores.length === 0) return null;
  return dartsTestLowerIsBetter(kind)
    ? Math.min(...scores)
    : Math.max(...scores);
}

/* ------------------------------------------------------------------ */
/* Drills library — Stage 4 starter set, seeded in code.               */
/* Ticking one creates/reuses a darts_drills row owned by the          */
/* player (see drills/actions.ts), so completions are real rows.       */
/* ------------------------------------------------------------------ */

export type DartsLibraryDrill = {
  slug: string;
  title: string;
  category: DartsDrillCategory;
  instructions: string;
  target: string;
};

export const DARTS_DRILL_LIBRARY: DartsLibraryDrill[] = [
  {
    slug: "treble-20-ladder",
    title: "Treble 20 ladder",
    category: "scoring",
    instructions:
      "10 visits at treble 20. Count only visits of 100+. No switching to 19s — groove the one target.",
    target: "4+ ton-plus visits",
  },
  {
    slug: "first-nine-focus",
    title: "First-9 focus",
    category: "scoring",
    instructions:
      "Throw the first three visits of a leg, five times over. Write down each 9-dart total and chase your best.",
    target: "Beat your last total",
  },
  {
    slug: "switching-19s",
    title: "Switching to 19s",
    category: "scoring",
    instructions:
      "Alternate visits: one at treble 20, one at treble 19, 10 visits total. Smooth switch, same throw.",
    target: "600+ total points",
  },
  {
    slug: "doubles-around-board",
    title: "Doubles around the board",
    category: "doubles",
    instructions:
      "D1 to D20 then bull, in order, counting darts per double. Same as the Test Centre test — beat your total.",
    target: "Under 60 darts",
  },
  {
    slug: "favourite-double-groove",
    title: "Favourite double groove",
    category: "doubles",
    instructions:
      "Pick your finish double (16 or 20 for most). 30 darts at it, count the hits. Same routine every dart.",
    target: "10+ hits from 30",
  },
  {
    slug: "one-dart-doubles",
    title: "One-dart doubles",
    category: "doubles",
    instructions:
      "One dart at each double D1–D20. Score a point per hit, move on either way. Pressure of a single chance.",
    target: "6+ doubles hit",
  },
  {
    slug: "checkout-ladder-61-100",
    title: "Checkout ladder 61–100",
    category: "checkouts",
    instructions:
      "One visit each at 61, 71, 81, 91 and 100. Know the route before you throw the first dart.",
    target: "Take 3 of 5",
  },
  {
    slug: "two-dart-finishes",
    title: "Two-dart finishes",
    category: "checkouts",
    instructions:
      "Finishes 41–70 with the first dart setting up your favourite double. 10 attempts, count the takes.",
    target: "5+ finishes taken",
  },
  {
    slug: "big-finish-practice",
    title: "Big finish practice",
    category: "checkouts",
    instructions:
      "Five visits at a ton-plus finish of your choice (121 is a good start). Commit to the route, no bailing out.",
    target: "Leave a double every time",
  },
  {
    slug: "bull-grouping",
    title: "Bull grouping",
    category: "bull",
    instructions:
      "30 darts at the bull. Count 25s and bulls separately — grouping tight beats the odd lucky bull.",
    target: "15+ scoring darts",
  },
  {
    slug: "bull-25-50-ladder",
    title: "25/50 ladder",
    category: "bull",
    instructions:
      "10 darts at bull, score your points (25 or 50). Same as the bull test — chase a personal best.",
    target: "200+ points",
  },
  {
    slug: "bull-under-pressure",
    title: "Bull to win",
    category: "bull",
    instructions:
      "Pretend 50 is left to win the leg. One dart, walk away, come back — 10 times. Match routine, match pressure.",
    target: "Hit 3+ bulls",
  },
  {
    slug: "three-dart-routine",
    title: "Three-dart routine",
    category: "pressure",
    instructions:
      "Full pre-throw routine before every visit, 10 visits at 20s. Same breath, same stance, same pace — no rushing the third dart.",
    target: "No visit under 60",
  },
  {
    slug: "leg-in-24",
    title: "Leg in 24",
    category: "pressure",
    instructions:
      "Solo 501 in the scorer against the board. The leg only counts if you finish in 24 darts or fewer.",
    target: "Finish in 24 or fewer",
  },
  {
    slug: "checkout-streak",
    title: "Checkout streak",
    category: "pressure",
    instructions:
      "Start on 32. Take it out and move up 10 (42, 52, 62…). Miss and you start again. How high can you climb?",
    target: "Reach 82+",
  },
];

export const DARTS_DRILL_CATEGORIES: {
  category: DartsDrillCategory;
  title: string;
}[] = [
  { category: "scoring", title: "Scoring" },
  { category: "doubles", title: "Doubles" },
  { category: "checkouts", title: "Checkouts" },
  { category: "bull", title: "Bull" },
  { category: "pressure", title: "Pressure & routine" },
];
