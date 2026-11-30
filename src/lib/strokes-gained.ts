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
 * There is NO "vs handicap" per-shot curve in v1: a uniform
 * per-shot allowance cancels out in SG maths, so faking one
 * would be dishonest. The pupil's current handicap is shown as
 * context on the Performance page, and score-vs-handicap-
 * expectation is shown on rounds instead.
 *
 * Combine SG is ESTIMATED, and labelled so wherever it is shown:
 * the Combine stores one average finish distance per yardage
 * (scores_json), not every shot — so SG is computed from the
 * average finish, which slightly flatters the number (expected
 * strokes is convex in distance). The driver estimate assumes a
 * 400-yard par 4, which is stated wherever it appears.
 *
 * Shot-by-shot rounds (off the tee / around the green) are Phase 2
 * and are NOT in this file.
 */

export type Benchmark = "scratch" | "tour";
export type Lie = "tee" | "fairway" | "rough" | "sand" | "recovery";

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
 */
export function combineShotSG(startYards: number, finishYards: number, benchmark: Benchmark): number {
  const start = expectedStrokes(startYards, "fairway", benchmark);
  const finish =
    finishYards <= GREEN_FINISH_YARDS
      ? expectedPutts(finishYards * 3, benchmark)
      : expectedStrokes(finishYards, "fairway", benchmark);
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
): number | null {
  if (!Number.isFinite(driveDistance) || driveDistance <= 0) return null;
  const finishYards = Math.max(5, DRIVER_ASSUMED_HOLE_YARDS - driveDistance);
  const finishLie: Lie = Math.abs(driveOffline) <= DRIVER_FAIRWAY_OFFLINE_YARDS ? "fairway" : "rough";
  const finish =
    finishYards <= GREEN_FINISH_YARDS
      ? expectedPutts(finishYards * 3, benchmark)
      : expectedStrokes(finishYards, finishLie, benchmark);
  return expectedStrokes(DRIVER_ASSUMED_HOLE_YARDS, "tee", benchmark) - finish - 1;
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
    test_date: string;
    total_score: number;
    scores_json: Record<string, number> | null;
    drive_distance: number;
    drive_offline: number;
  },
  benchmark: Benchmark,
): CombineTestSG {
  const scores = test.scores_json ?? {};
  const bands: CombineBandSG[] = [];
  const APPROACH_YARDAGES = ["60", "70", "80", "90", "100", "120", "140", "150", "160", "180"];
  for (const y of APPROACH_YARDAGES) {
    const finish = scores[y];
    if (typeof finish !== "number" || !Number.isFinite(finish)) {
      bands.push({ yardage: y, finishYards: null, sgPerShot: null, estimated: true });
      continue;
    }
    bands.push({
      yardage: y,
      finishYards: finish,
      sgPerShot: combineShotSG(Number(y), finish, benchmark),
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
  const driverValue = driverSG(test.drive_distance, test.drive_offline, benchmark);
  return {
    testDate: test.test_date,
    totalScore: test.total_score,
    sgPerShot,
    bands,
    driver:
      driverValue == null
        ? null
        : {
            yardage: "Driver",
            finishYards: Math.max(5, DRIVER_ASSUMED_HOLE_YARDS - test.drive_distance),
            sgPerShot: driverValue,
            estimated: true,
          },
  };
}

/** SG per test for a pupil's whole Combine history, oldest first. */
export function combineHistorySG(
  tests: Array<{
    test_date: string;
    total_score: number;
    scores_json: Record<string, number> | null;
    drive_distance: number;
    drive_offline: number;
  }>,
  benchmark: Benchmark,
): CombineTestSG[] {
  return [...tests]
    .sort((a, b) => a.test_date.localeCompare(b.test_date))
    .map((t) => combineTestSG(t, benchmark));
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

/**
 * Expected score for a round against the pupil's handicap:
 * par + handicap over 18 holes, par + handicap/2 over 9.
 * Null when no handicap is set.
 */
export function expectedScore(par: number, holes: number, handicap: number | null): number | null {
  if (handicap == null || !Number.isFinite(handicap)) return null;
  return holes === 9 ? par + handicap / 2 : par + handicap;
}
