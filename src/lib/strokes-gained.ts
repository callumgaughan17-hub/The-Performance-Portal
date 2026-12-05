/**
 * Strokes Gained engine — Phase 1 of the strokes-gained upgrade.
 *
 * The maths is Mark Broadie's: every shot is priced against a
 * benchmark's expected strokes to hole out from the same spot, and
 * strokes gained on a shot is
 *   SG = E(start) - E(finish) - 1
 * (the "-1" is the stroke you actually took — without it, even a
 * poor shot scores positive, because E(finish) is always smaller
 * than E(start)). A benchmark-average shot scores ~0 by
 * construction, which is what makes the number meaningful.
 *
 * Benchmark tables — verified against published sources, not
 * remembered:
 *  - PGA Tour: https://whygolf.com/pages/strokes-gained-calculator
 *    "PGA Tour averages from ShotLink data, 2004 to 2012, as
 *    published by Mark Broadie in Every Shot Counts."
 *  - Scratch: https://www.certusgolf.com/what-is-strokes-gained
 *    "The Tour baselines and the scratch putting table are the
 *    values Mark Broadie published in Every Shot Counts and his
 *    research papers. The other scratch tables are built from his
 *    Tour values..."
 * Values between table rows are interpolated in a straight line
 * (the same rule both sources state); outside the table, the
 * nearest end value is used (clamped), never extrapolated.
 *
 * Handicap benchmark ("My handicap") — MODELLED from the scratch
 * table plus Broadie's published strokes-lost-per-round by part of
 * the game (see the handicap section below). The allowance is
 * added to each shot's START expectation only, so per-round totals
 * come out at the published losses. Labelled "modelled" wherever
 * it is shown — never presented as Broadie's data.
 *
 * Combine SG is ESTIMATED, and labelled so wherever it is shown:
 * the Combine stores one average finish distance per yardage
 * (scores_json), not every shot — so SG is computed from the
 * average finish, which slightly flatters the number (expected
 * strokes is convex in distance). The driver estimate assumes a
 * 400-yard par 4, which is stated wherever it appears.
 *
 * Shot-by-shot rounds (off the tee / around the green) are Phase 2
 * and live at the bottom of this file. Tee strokes gained is
 * estimated from a par-based default hole length (par 3 = 160,
 * par 4 = 400, par 5 = 530 yards) unless a length was typed in.
 */

export type Benchmark = "scratch" | "tour" | "handicap";
export type Lie = "tee" | "fairway" | "rough" | "sand" | "recovery";

/* ------------------------------------------------------------------ */
/* Handicap benchmark — MODELLED, not a published per-shot table.     */
/*                                                                     */
/* Broadie never published expected strokes by distance for a         */
/* handicap golfer; what he did publish (via his GolfMetrics          */
/* amateur data) is the strokes a typical golfer at each handicap     */
/* loses to scratch per round, by part of the game. That table is     */
/* reproduced below (Shotto's strokes-gained tables page,             */
/* https://odel.app/modules/shottogolf/strokes-gained — "Strokes     */
/* lost to a scratch golfer, by handicap", per 18 holes; the rows     */
/* come from Broadie's amateur data, placed at handicaps of about     */
/* 5, 17 and 30 and interpolated between them). The same page         */
/* documents the method used here: the level's strokes per round,     */
/* in each part of the game, are spread over a round's shots and      */
/* added to each shot's base number — a typical round is taken as     */
/* 14 drives, 24 approaches, 8 shots around the green and 18         */
/* putted holes.                                                       */
/*                                                                     */
/* The allowance is added to the START expectation of each shot       */
/* only, never to the finish: the deficit is charged to the shot      */
/* just played, by its type, which is what makes the per-round        */
/* totals come out at the published losses. (Adding it to the         */
/* finish as well would cancel out in SG maths — the finish of one    */
/* shot is the start of the next — and the totals would not match.)   */
/* The base table underneath is the scratch table above, so a shot    */
/* against a handicap is always scratch + that shot type's share of   */
/* the published loss.                                                 */
/*                                                                     */
/* Consequences worth knowing:                                         */
/*  - The numbers are a MODEL. The UI labels them "modelled" and      */
/*    never presents them as Broadie's data.                           */
/*  - The table rows are interpolated linearly between handicaps;     */
/*    above 30 it clamps to the 30 row. Plus handicaps interpolate    */
/*    between the Tour's edge on scratch (Every Shot Counts: about    */
/*    5.4 strokes a round; the split between parts of the game is     */
/*    Shotto's estimate) anchored at a +5 handicap, and scratch.      */
/*  - Sand's loss is folded into "around the green" with the short    */
/*    game loss (the app's SG categories have no separate sand        */
/*    bucket; sand shots are rare and the amounts are small).          */
/* ------------------------------------------------------------------ */

/** Strokes lost per 18 holes vs scratch, by part of the game. */
export type HandicapLosses = {
  long: number;
  short: number;
  sand: number;
  putting: number;
};

/** [handicap, long game, short game, sand, putting] — Broadie's
 *  GolfMetrics amateur data (see header). Values are negative:
 *  strokes LOST to scratch. */
const HANDICAP_LOSS_ROWS: Array<readonly [number, number, number, number, number]> = [
  [5, -2.2, -0.8, -0.2, -0.8],
  [10, -5.2, -1.9, -0.4, -1.4],
  [15, -8.1, -3.0, -0.5, -2.0],
  [20, -11.2, -4.3, -0.7, -2.9],
  [25, -14.3, -5.8, -0.9, -4.0],
  [30, -17.5, -7.3, -1.1, -5.1],
];

/** The Tour's edge on scratch, per 18 holes (Every Shot Counts,
 *  2014: about 5.4 strokes a round; the split is Shotto's
 *  estimate, see header). */
const TOUR_EDGE: HandicapLosses = { long: 3.7, short: 0.9, sand: 0.15, putting: 0.65 };

/** Handicap a Tour-average player is anchored at (see header). */
const TOUR_ANCHOR_HANDICAP = -5;

const ZERO_LOSSES: HandicapLosses = { long: 0, short: 0, sand: 0, putting: 0 };

function lerpLoss(a: HandicapLosses, b: HandicapLosses, t: number): HandicapLosses {
  return {
    long: a.long + t * (b.long - a.long),
    short: a.short + t * (b.short - a.short),
    sand: a.sand + t * (b.sand - a.sand),
    putting: a.putting + t * (b.putting - a.putting),
  };
}

/** Strokes a golfer of this handicap loses to scratch per 18
 *  holes, by part of the game — interpolated between the table
 *  rows, clamped above 30, Tour-anchored below scratch. */
export function handicapLosses(handicap: number): HandicapLosses {
  const h = Number.isFinite(handicap) ? handicap : 0;
  if (h <= TOUR_ANCHOR_HANDICAP) return { ...TOUR_EDGE };
  if (h < 0) {
    return lerpLoss(TOUR_EDGE, ZERO_LOSSES, (h - TOUR_ANCHOR_HANDICAP) / -TOUR_ANCHOR_HANDICAP);
  }
  const points: Array<[number, HandicapLosses]> = [
    [0, ZERO_LOSSES],
    ...HANDICAP_LOSS_ROWS.map(
      ([hcp, long, short, sand, putting]): [number, HandicapLosses] => [
        hcp,
        { long, short, sand, putting },
      ],
    ),
  ];
  const last = points[points.length - 1];
  if (h >= last[0]) return { ...last[1] };
  for (let i = 1; i < points.length; i++) {
    const [h1, l1] = points[i - 1];
    const [h2, l2] = points[i];
    if (h <= h2) return lerpLoss(l1, l2, (h - h1) / (h2 - h1));
  }
  return { ...last[1] };
}

/** Shots per round in each part of the game, from Shotto's
 *  documented spread (see header): 14 drives, 24 approaches,
 *  8 around the green, 18 putted holes. */
export const HANDICAP_SPREAD = { drives: 14, approaches: 24, around: 8, puttedHoles: 18 } as const;

/** Per-shot strokes added to a shot's start expectation against a
 *  handicap (0 when no handicap is given — never guess one).
 *  Putting is per putted HOLE: split it across the hole's putts
 *  at the call site. */
export type HandicapAllowances = {
  tee: number;
  approach: number;
  around: number;
  puttingPerHole: number;
};

export function handicapAllowances(handicap: number | null): HandicapAllowances {
  const none = { tee: 0, approach: 0, around: 0, puttingPerHole: 0 };
  if (handicap == null || !Number.isFinite(handicap)) return none;
  const l = handicapLosses(handicap);
  const longPerShot = -l.long / (HANDICAP_SPREAD.drives + HANDICAP_SPREAD.approaches);
  return {
    tee: longPerShot,
    approach: longPerShot,
    around: -(l.short + l.sand) / HANDICAP_SPREAD.around,
    puttingPerHole: -l.putting / HANDICAP_SPREAD.puttedHoles,
  };
}

/** One table row: [distance, expected strokes]. */
type Table = Array<readonly [number, number]>;

function interp(table: Table, x: number): number {
  if (table.length === 0) return 0;
  if (x <= table[0][0]) return table[0][1];
  const last = table[table.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i - 1];
    const [x2, y2] = table[i];
    if (x <= x2) {
      const t = (x - x1) / (x2 - x1);
      return y1 + t * (y2 - y1);
    }
  }
  return last[1];
}

/* ------------------------------------------------------------------ */
/* PGA Tour baseline — ShotLink 2004–2012, as published by Broadie    */
/* in Every Shot Counts (via whygolf.com, see header).                */
/* ------------------------------------------------------------------ */

const TOUR: Record<Exclude<Lie, "tee" | "recovery"> | "tee" | "recovery", Table> = {
  fairway: [
    [20, 2.40], [40, 2.60], [60, 2.70], [80, 2.75], [100, 2.80],
    [120, 2.85], [140, 2.91], [160, 2.98], [180, 3.08], [200, 3.19],
    [220, 3.32], [240, 3.45], [260, 3.58], [280, 3.69], [300, 3.78],
    [320, 3.84], [340, 3.88], [360, 3.95], [380, 4.03], [400, 4.11],
    [420, 4.15], [440, 4.20], [460, 4.29], [480, 4.40], [500, 4.53],
    [520, 4.66], [540, 4.78], [560, 4.86], [580, 4.91], [600, 4.94],
  ],
  rough: [
    [20, 2.59], [40, 2.78], [60, 2.91], [80, 2.96], [100, 3.02],
    [120, 3.08], [140, 3.15], [160, 3.23], [180, 3.31], [200, 3.42],
    [220, 3.53], [240, 3.64], [260, 3.74], [280, 3.83], [300, 3.90],
    [320, 3.95], [340, 4.02], [360, 4.11], [380, 4.21], [400, 4.30],
    [420, 4.34], [440, 4.39], [460, 4.48], [480, 4.59], [500, 4.72],
    [520, 4.85], [540, 4.97], [560, 5.05], [580, 5.10], [600, 5.13],
  ],
  sand: [
    [20, 2.53], [40, 2.82], [60, 3.15], [80, 3.24], [100, 3.23],
    [120, 3.21], [140, 3.22], [160, 3.28], [180, 3.40], [200, 3.55],
    [220, 3.70], [240, 3.84], [260, 3.93], [280, 4.00], [300, 4.04],
    [320, 4.12], [340, 4.26], [360, 4.41], [380, 4.55], [400, 4.69],
    [420, 4.73], [440, 4.78], [460, 4.87], [480, 4.98], [500, 5.11],
    [520, 5.24], [540, 5.36], [560, 5.44], [580, 5.49], [600, 5.52],
  ],
  tee: [
    [100, 2.92], [120, 2.99], [140, 2.97], [160, 2.99], [180, 3.05],
    [200, 3.12], [220, 3.17], [240, 3.25], [260, 3.45], [280, 3.65],
    [300, 3.71], [320, 3.79], [340, 3.86], [360, 3.92], [380, 3.96],
    [400, 3.99], [420, 4.02], [440, 4.08], [460, 4.17], [480, 4.28],
    [500, 4.41], [520, 4.54], [540, 4.65], [560, 4.74], [580, 4.79],
    [600, 4.82],
  ],
  recovery: [
    [100, 3.80], [120, 3.78], [140, 3.80], [160, 3.81], [180, 3.82],
    [200, 3.87], [220, 3.92], [240, 3.97], [260, 4.03], [280, 4.10],
    [300, 4.20], [320, 4.31], [340, 4.44], [360, 4.56], [380, 4.66],
    [400, 4.75], [420, 4.79], [440, 4.84], [460, 4.93], [480, 5.04],
    [500, 5.17], [520, 5.30], [540, 5.42], [560, 5.50], [580, 5.55],
    [600, 5.58],
  ],
};

/** Expected putts on the green, Tour baseline (feet → putts). */
const TOUR_PUTTS: Table = [
  [1, 1.00], [2, 1.01], [3, 1.05], [4, 1.13], [5, 1.23], [6, 1.34],
  [7, 1.42], [8, 1.50], [10, 1.61], [15, 1.78], [20, 1.87], [25, 1.94],
  [30, 2.00], [40, 2.12], [50, 2.21], [60, 2.28], [90, 2.40], [100, 2.45],
];

/* ------------------------------------------------------------------ */
/* Scratch baseline — Broadie's published scratch tables (via          */
/* certusgolf.com, see header). The tee column is his "expected      */
/* score from the tee" by hole length.                                */
/* ------------------------------------------------------------------ */

const SCRATCH: Record<Lie, Table> = {
  fairway: [
    [30, 2.67], [50, 2.82], [100, 2.97], [150, 3.13], [200, 3.40], [250, 3.76],
  ],
  rough: [
    [30, 2.86], [50, 3.05], [100, 3.22], [150, 3.41], [200, 3.65], [250, 3.96],
  ],
  sand: [
    [30, 2.82], [50, 3.11], [100, 3.45], [150, 3.47], [200, 3.80], [250, 4.17],
  ],
  tee: [
    [150, 3.17], [200, 3.33], [350, 4.17], [400, 4.32], [450, 4.58],
    [500, 4.90], [550, 5.16],
  ],
  recovery: [
    [30, 3.82], [50, 4.06], [100, 4.07], [150, 4.08], [200, 4.15], [250, 4.29],
  ],
};

/** Expected putts on the green, scratch baseline (feet → putts). */
const SCRATCH_PUTTS: Table = [
  [2, 1.01], [3, 1.07], [6, 1.45], [8, 1.60], [10, 1.68], [20, 1.89], [60, 2.30],
];

/** A shot finishing within this many yards of the hole is treated
 *  as on the green (expected putts from finish × 3 feet). */
export const GREEN_FINISH_YARDS = 20;

/**
 * Expected strokes to hole out from `yards` out, in the given lie.
 * Documented fallbacks (from the Tour source, applied to both
 * benchmarks): a tee shot under the table's first tee distance
 * uses the fairway column; a recovery shot under the first
 * recovery distance uses rough + 0.5.
 */
export function expectedStrokes(yards: number, lie: Lie, benchmark: Benchmark): number {
  const table = benchmark === "tour" ? TOUR : SCRATCH;
  const d = Math.max(0, yards);
  if (lie === "tee") {
    const firstTee = table.tee[0][0];
    if (d < firstTee) return interp(table.fairway, d);
    return interp(table.tee, d);
  }
  if (lie === "recovery") {
    const firstRec = table.recovery[0][0];
    if (d < firstRec) return interp(table.rough, d) + 0.5;
    return interp(table.recovery, d);
  }
  return interp(table[lie], d);
}

/** Expected putts from `feet` out on the green. */
export function expectedPutts(feet: number, benchmark: Benchmark): number {
  return interp(benchmark === "tour" ? TOUR_PUTTS : SCRATCH_PUTTS, Math.max(0, feet));
}

/**
 * Strokes gained on one Combine approach shot: played from
 * `startYards` in the fairway, finishing `finishYards` from the
 * pin. Finish within 20 yards is treated as on the green.
 * Against a handicap, the approach allowance is added to the
 * start only (see the handicap section above); the finish is
 * priced at the scratch table.
 */
export function combineShotSG(
  startYards: number,
  finishYards: number,
  benchmark: Benchmark,
  handicap: number | null = null,
): number {
  const base: Benchmark = benchmark === "handicap" ? "scratch" : benchmark;
  const start =
    expectedStrokes(startYards, "fairway", base) +
    (benchmark === "handicap" ? handicapAllowances(handicap).approach : 0);
  const finish =
    finishYards <= GREEN_FINISH_YARDS
      ? expectedPutts(finishYards * 3, base)
      : expectedStrokes(finishYards, "fairway", base);
  return start - finish - 1;
}

export type CombineBandSG = {
  /** "60".."180" or "Driver". */
  yardage: string;
  /** Average finish distance from pin, yards — null when unknown. */
  finishYards: number | null;
  /** SG per shot for this band, or null when it cannot be worked out. */
  sgPerShot: number | null;
  /** True when this band is an estimate (driver: assumed hole length). */
  estimated: boolean;
};

export type CombineTestSG = {
  /** The combines row id — links the test to its Combine page detail. */
  id: number;
  testDate: string;
  totalScore: number;
  /** Mean SG per shot across the approach bands (60–180y). */
  sgPerShot: number | null;
  bands: CombineBandSG[];
  /** Driver estimate, or null when drive data is missing. */
  driver: CombineBandSG | null;
};

/** Assumed hole length for the driver SG estimate (see header). */
export const DRIVER_ASSUMED_HOLE_YARDS = 400;
/** Offline within this many yards counts as a fairway finish. */
export const DRIVER_FAIRWAY_OFFLINE_YARDS = 15;

export function driverSG(
  driveDistance: number,
  driveOffline: number,
  benchmark: Benchmark,
  handicap: number | null = null,
): number | null {
  if (!Number.isFinite(driveDistance) || driveDistance <= 0) return null;
  const base: Benchmark = benchmark === "handicap" ? "scratch" : benchmark;
  const finishYards = Math.max(5, DRIVER_ASSUMED_HOLE_YARDS - driveDistance);
  const finishLie: Lie = Math.abs(driveOffline) <= DRIVER_FAIRWAY_OFFLINE_YARDS ? "fairway" : "rough";
  const finish =
    finishYards <= GREEN_FINISH_YARDS
      ? expectedPutts(finishYards * 3, base)
      : expectedStrokes(finishYards, finishLie, base);
  return (
    expectedStrokes(DRIVER_ASSUMED_HOLE_YARDS, "tee", base) +
    (benchmark === "handicap" ? handicapAllowances(handicap).tee : 0) -
    finish -
    1
  );
}

/**
 * SG for one Combine test, from the stored per-yardage average
 * finish distances (scores_json) — estimated, see header. The
 * total is the mean SG per shot across the approach bands with
 * data; the driver estimate is reported separately and is NOT
 * part of the total (it rests on an assumed hole length).
 */
export function combineTestSG(
  test: {
    id: number;
    test_date: string;
    total_score: number;
    scores_json: Record<string, number> | null;
    drive_distance: number;
    drive_offline: number;
  },
  benchmark: Benchmark,
  handicap: number | null = null,
): CombineTestSG {
  const scores = test.scores_json ?? {};
  const bands: CombineBandSG[] = [];
  const APPROACH_YARDAGES = ["60", "70", "80", "90", "100", "120", "140", "160", "180"];
  for (const y of APPROACH_YARDAGES) {
    const finish = scores[y];
    if (typeof finish !== "number" || !Number.isFinite(finish)) {
      bands.push({ yardage: y, finishYards: null, sgPerShot: null, estimated: true });
      continue;
    }
    bands.push({
      yardage: y,
      finishYards: finish,
      sgPerShot: combineShotSG(Number(y), finish, benchmark, handicap),
      estimated: true,
    });
  }
  const known = bands.filter(
    (b): b is CombineBandSG & { sgPerShot: number } => b.sgPerShot != null,
  );
  const sgPerShot =
    known.length > 0
      ? known.reduce((s, b) => s + b.sgPerShot, 0) / known.length
      : null;
  const driverValue = driverSG(test.drive_distance, test.drive_offline, benchmark, handicap);
  return {
    id: test.id,
    testDate: test.test_date,
    totalScore: test.total_score,
    sgPerShot,
    bands,
    driver:
      driverValue == null
        ? null
        : {
            yardage: "Driver",
            // Display-only: driverSG computes its own finish
            // distance from drive_distance for the SG maths, so
            // rounding here cannot move any SG figure. Rounded to
            // 1dp so it renders like the stored yardage finishes
            // ("128.6 yds left", not "128.60000000000002").
            finishYards: Math.round(Math.max(5, DRIVER_ASSUMED_HOLE_YARDS - test.drive_distance) * 10) / 10,
            sgPerShot: driverValue,
            estimated: true,
          },
  };
}

/** SG per test for a pupil's whole Combine history, oldest first.
 * Sorted by test date, then by id — two tests on the same day
 * keep a deterministic order instead of whatever the database
 * happened to return. */
export function combineHistorySG(
  tests: Array<{
    id: number;
    test_date: string;
    total_score: number;
    scores_json: Record<string, number> | null;
    drive_distance: number;
    drive_offline: number;
  }>,
  benchmark: Benchmark,
  handicap: number | null = null,
): CombineTestSG[] {
  return [...tests]
    .sort((a, b) => a.test_date.localeCompare(b.test_date) || a.id - b.id)
    .map((t) => combineTestSG(t, benchmark, handicap));
}

/**
 * Mean SG per shot across a pupil's tests (all tests with a
 * computable total). Null when there is nothing to average.
 */
export function averageCombineSGPerShot(history: CombineTestSG[]): number | null {
  const known = history.filter(
    (h): h is CombineTestSG & { sgPerShot: number } => h.sgPerShot != null,
  );
  if (known.length === 0) return null;
  return known.reduce((s, h) => s + h.sgPerShot, 0) / known.length;
}

/* ------------------------------------------------------------------ */
/* Putting test — foot by foot, 5 putts per distance                  */
/*                                                                     */
/* Broadie's expected-putts tables, already in this file and          */
/* verified against his published figures (see header): Tour          */
/* 3ft 1.05, 5ft 1.23, 8ft 1.50, 10ft 1.61, 15ft 1.78, 20ft 1.87      */
/* (whygolf.com, "PGA Tour averages from ShotLink data, 2004 to      */
/* 2012, as published by Mark Broadie in Every Shot Counts");         */
/* scratch 3ft 1.07, 5ft 1.34, 8ft 1.60, 10ft 1.68, 15ft 1.81,        */
/* 20ft 1.89 (certusgolf.com, "the values Mark Broadie published     */
/* in Every Shot Counts"). The scratch values here come from the      */
/* same SCRATCH_PUTTS table above, interpolated between its rows     */
/* per the stated rule — so 5ft reads 1.32 and 15ft reads 1.79       */
/* here, a touch under Certus's published 1.34 / 1.81 rows (the      */
/* table has no 5ft or 15ft row). That ≤0.03 gap is the price of     */
/* sharing one table with the rest of the engine; it is not worth    */
/* a second table that would move every other putting figure.        */
/*                                                                     */
/* A made putt costs 1 putt, a miss costs 2 (the putt + the          */
/* tap-in), so SG per attempt is E(d) − actual. The overall figure    */
/* is the mean across the six bands — the same mean-of-bands          */
/* convention as the Combine's SG per shot. Against a handicap,      */
/* the putting allowance is added to the expectation and split        */
/* across the hole's putts, exactly as roundShotSG does for           */
/* on-course putts (a made putt takes the whole allowance, a         */
/* missed putt half of it). The figure is an ESTIMATE: it comes      */
/* from a 5-putt sample at each distance, not a full round — the     */
/* UI labels it so wherever it appears.                               */
/* ------------------------------------------------------------------ */

/** Putting-test distances (feet), in test order. */
export const PUTTING_TEST_DISTANCES = [3, 5, 8, 10, 15, 20] as const;
/** Putts taken at each distance. */
export const PUTTING_TEST_PUTTS_PER_DISTANCE = 5;

export type PuttingTestBand = {
  distance: number;
  makes: number;
  attempts: number;
  /** Broadie's expected putts from this distance (benchmark table). */
  expectedPutts: number;
  /** SG per putt in this band (mean over the attempts). */
  sgPerPutt: number;
};

export type PuttingTestSG = {
  bands: PuttingTestBand[];
  /** Mean SG per putt across the bands. Null when no band has data. */
  overall: number | null;
  makes: number;
  attempts: number;
};

export function puttingTestSG(
  makes: Record<number, number>,
  benchmark: Benchmark,
  handicap: number | null = null,
): PuttingTestSG {
  const base: Benchmark = benchmark === "handicap" ? "scratch" : benchmark;
  const allowance =
    benchmark === "handicap" ? handicapAllowances(handicap).puttingPerHole : 0;
  const bands: PuttingTestBand[] = [];
  let totalMakes = 0;
  for (const d of PUTTING_TEST_DISTANCES) {
    const m = Math.max(
      0,
      Math.min(
        PUTTING_TEST_PUTTS_PER_DISTANCE,
        Math.floor(makes[d] ?? 0),
      ),
    );
    const expected = expectedPutts(d, base);
    const attempts = PUTTING_TEST_PUTTS_PER_DISTANCE;
    // Per attempt: made → E + allowance − 1; missed → E + allowance/2 − 2.
    const madeSg = expected + allowance - 1;
    const missedSg = expected + allowance / 2 - 2;
    const sgPerPutt = (m * madeSg + (attempts - m) * missedSg) / attempts;
    bands.push({ distance: d, makes: m, attempts, expectedPutts: expected, sgPerPutt });
    totalMakes += m;
  }
  const overall =
    bands.length > 0
      ? bands.reduce((s, b) => s + b.sgPerPutt, 0) / bands.length
      : null;
  return {
    bands,
    overall,
    makes: totalMakes,
    attempts: bands.length * PUTTING_TEST_PUTTS_PER_DISTANCE,
  };
}

/**
 * Expected score for a round against the pupil's handicap:
 * par + handicap over 18 holes, par + handicap/2 over 9.
 * Null when no handicap is set.
 */
export function expectedScore(par: number, holes: number, handicap: number | null): number | null {
  if (handicap == null || !Number.isFinite(handicap)) return null;
  return holes === 9 ? par + handicap / 2 : par + handicap;
}

/* ------------------------------------------------------------------ */
/* Phase 2 — shot-by-shot rounds                                       */
/*                                                                     */
/* Every shot is priced the same way as a Combine shot, with one     */
/* difference that matters: the finish of one shot is the start of  */
/* the next, so SG chains through a hole — shot n is priced from    */
/* its own start to the NEXT shot's start (which carries the real   */
/* lie), and only the hole's last shot is priced from its recorded  */
/* finish distance (fairway assumption, like the Combine). A       */
/* holed shot finishes at 0. Distances are in yards; putts are    */
/* priced from yards × 3 feet, the same convention as the Combine. */
/* ------------------------------------------------------------------ */

/** A shot can also start on the green (a putt). */
export type ShotLie = Lie | "green";

/** One logged shot of a round (round_shots row, as the app reads it). */
export type RoundShotInput = {
  hole_number: number;
  shot_number: number;
  club: string;
  start_distance_yards: number;
  start_lie: ShotLie;
  finish_distance_yards: number;
  hole_par: number;
  hole_length_yards: number | null;
};

export type SgCategory = "tee" | "approach" | "around" | "putting";

/** Default hole length (yards) when none was typed in — tee SG
 *  computed from this is an estimate, and is labelled so. */
export function defaultHoleLength(par: number): number {
  if (par <= 3) return 160;
  if (par >= 5) return 530;
  return 400;
}

/**
 * Which SG category a shot belongs to, from where it started:
 * on the green → putting; tee on a par 3 → approach, tee on a
 * par 4/5 → off the tee; within 30 yards but not on the green →
 * around the green; everything else → approach.
 */
export function shotCategory(shot: RoundShotInput): SgCategory {
  if (shot.start_lie === "green") return "putting";
  if (shot.start_lie === "tee") return shot.hole_par === 3 ? "approach" : "tee";
  if (shot.start_distance_yards <= 30) return "around";
  return "approach";
}

/** Expected strokes to hole out from where this shot starts. */
export function shotStartExpected(shot: RoundShotInput, benchmark: Benchmark): number {
  if (shot.start_lie === "green") {
    return expectedPutts(shot.start_distance_yards * 3, benchmark);
  }
  return expectedStrokes(shot.start_distance_yards, shot.start_lie, benchmark);
}

/** Expected strokes to hole out from where this shot finished —
 *  only used for a hole's last shot (earlier shots chain into the
 *  next shot's start). Holed = 0; finish within 20 yards is on
 *  the green; anything further is a fairway assumption. */
function shotFinishExpected(shot: RoundShotInput, benchmark: Benchmark): number {
  if (shot.finish_distance_yards <= 0) return 0;
  if (shot.finish_distance_yards <= GREEN_FINISH_YARDS) {
    return expectedPutts(shot.finish_distance_yards * 3, benchmark);
  }
  return expectedStrokes(shot.finish_distance_yards, "fairway", benchmark);
}

/**
 * SG on one shot. `nextShot` is the following shot of the same
 * hole, or null for the hole's last shot — its start is the true
 * finish of this shot (real lie included), so chaining is exact.
 * Against a handicap, the shot's own category allowance is added
 * to its START only (see the handicap section above); the finish
 * is priced at the base table. `puttsInHole` splits the putting
 * allowance across the hole's putts (2 when unknown).
 */
export function roundShotSG(
  shot: RoundShotInput,
  nextShot: RoundShotInput | null,
  benchmark: Benchmark,
  handicap: number | null = null,
  puttsInHole: number = 2,
): number {
  const base: Benchmark = benchmark === "handicap" ? "scratch" : benchmark;
  let start = shotStartExpected(shot, base);
  if (benchmark === "handicap") {
    const a = handicapAllowances(handicap);
    const cat = shotCategory(shot);
    start +=
      cat === "putting"
        ? a.puttingPerHole / Math.max(1, puttsInHole)
        : cat === "tee"
          ? a.tee
          : cat === "approach"
            ? a.approach
            : a.around;
  }
  const finish = nextShot != null ? shotStartExpected(nextShot, base) : shotFinishExpected(shot, base);
  return start - finish - 1;
}

export type HoleSG = {
  hole: number;
  par: number;
  /** SG for the hole (sum of its shots). */
  sg: number;
  shots: number;
  /** True when the hole's last shot was holed out. */
  holed: boolean;
  byCategory: Record<SgCategory, number>;
};

export type RoundSG = {
  /** Total SG for the round as played. */
  total: number;
  byCategory: Record<SgCategory, number>;
  holes: HoleSG[];
  totalShots: number;
  holesWithShots: number;
  holesHoled: number;
};

const EMPTY_CATEGORIES: Record<SgCategory, number> = {
  tee: 0,
  approach: 0,
  around: 0,
  putting: 0,
};

/**
 * SG for a whole round, from its shots. Shots are grouped by hole
 * and chained within each hole (see roundShotSG). A hole whose
 * last shot was not holed out still counts — its SG runs to the
 * recorded finish — but it is not "holed". Returns null when the
 * round has no shots at all.
 */
export function roundSG(
  shots: RoundShotInput[],
  benchmark: Benchmark,
  handicap: number | null = null,
): RoundSG | null {
  if (shots.length === 0) return null;
  const byHole = new Map<number, RoundShotInput[]>();
  for (const s of shots) {
    const list = byHole.get(s.hole_number) ?? [];
    list.push(s);
    byHole.set(s.hole_number, list);
  }
  const holes: HoleSG[] = [];
  const total: Record<SgCategory, number> = { ...EMPTY_CATEGORIES };
  let totalShots = 0;
  let holesHoled = 0;
  for (const [hole, list] of [...byHole.entries()].sort((a, b) => a[0] - b[0])) {
    const ordered = [...list].sort((a, b) => a.shot_number - b.shot_number);
    // The putting allowance is split across the hole's putts
    // (see the handicap section above).
    const puttsInHole = Math.max(
      1,
      ordered.filter((s) => s.start_lie === "green").length,
    );
    const byCategory: Record<SgCategory, number> = { ...EMPTY_CATEGORIES };
    let sg = 0;
    for (let i = 0; i < ordered.length; i++) {
      const s = ordered[i];
      const value = roundShotSG(s, ordered[i + 1] ?? null, benchmark, handicap, puttsInHole);
      sg += value;
      const cat = shotCategory(s);
      byCategory[cat] += value;
      total[cat] += value;
    }
    const holed = ordered[ordered.length - 1]?.finish_distance_yards <= 0;
    if (holed) holesHoled += 1;
    totalShots += ordered.length;
    holes.push({
      hole,
      par: ordered[0]?.hole_par ?? 4,
      sg,
      shots: ordered.length,
      holed,
      byCategory,
    });
  }
  return {
    total: holes.reduce((s, h) => s + h.sg, 0),
    byCategory: total,
    holes,
    totalShots,
    holesWithShots: holes.length,
    holesHoled,
  };
}

/** Scale one round's SG to 18 holes (a 9-hole round counts half). */
export function scaleRoundSGPer18(sg: RoundSG, holes: number): Record<SgCategory, number> & { total: number } {
  const f = 18 / holes;
  return {
    total: sg.total * f,
    tee: sg.byCategory.tee * f,
    approach: sg.byCategory.approach * f,
    around: sg.byCategory.around * f,
    putting: sg.byCategory.putting * f,
  };
}

/**
 * Rolling per-18 SG by category across rounds with shots (newest
 * first, up to `take` rounds — the Test Area & Performance page
 * uses the last 5). Null when no round has shots.
 */
export function averageRoundSGPer18(
  rounds: Array<{ sg: RoundSG | null; holes: number }>,
  take = 5,
): (Record<SgCategory, number> & { total: number; rounds: number }) | null {
  const withShots = rounds.filter(
    (r): r is { sg: RoundSG; holes: number } => r.sg != null,
  ).slice(0, take);
  if (withShots.length === 0) return null;
  const sum: Record<SgCategory, number> & { total: number } = {
    total: 0,
    tee: 0,
    approach: 0,
    around: 0,
    putting: 0,
  };
  for (const r of withShots) {
    const scaled = scaleRoundSGPer18(r.sg, r.holes);
    sum.total += scaled.total;
    sum.tee += scaled.tee;
    sum.approach += scaled.approach;
    sum.around += scaled.around;
    sum.putting += scaled.putting;
  }
  const n = withShots.length;
  return {
    total: sum.total / n,
    tee: sum.tee / n,
    approach: sum.approach / n,
    around: sum.around / n,
    putting: sum.putting / n,
    rounds: n,
  };
}

/**
 * Where the Approach number on the Test Area & Performance page comes from:
 * shot-by-shot rounds when they exist, otherwise the Combine
 * estimate (labelled "estimated from Combine" in the UI).
 */
export function resolveApproachSg(
  roundApproach: number | null,
  combineApproach: number | null,
): { value: number | null; source: "rounds" | "combine" | null } {
  if (roundApproach != null) return { value: roundApproach, source: "rounds" };
  if (combineApproach != null) return { value: combineApproach, source: "combine" };
  return { value: null, source: null };
}
