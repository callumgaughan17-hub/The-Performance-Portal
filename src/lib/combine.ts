/** Trackman Combine helpers — same design as the Muse prototype. */

import { combineTestSG, type Benchmark } from "@/lib/strokes-gained";
import { testSource, type TestSource, type TestSourceId } from "@/lib/launch-monitor";

/**
 * Yardages the Combine panel and the manual form show — exactly
 * Trackman's real Combine targets: 60/70/80/90/100/120/140/160/180
 * + Driver. There is no 150-yard target (140 and 160 are the ones
 * a shared Trackman link actually returns), so it is not listed.
 */
export const YARDAGES = ["60", "70", "80", "90", "100", "120", "140", "160", "180", "Driver"] as const;

export type CombineRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  test_date: string;
  total_score: number;
  scores_json: Record<string, number> | null;
  drive_distance: number;
  drive_offline: number;
  sg_driving: number;
  sg_approach_long: number;
  sg_approach_short: number;
  sg_short_game: number;
  sg_putting: number | null;
  /** System the test was taken on (schema-launch-monitor.sql).
   * Missing on rows read before that SQL ran — read as 'trackman'
   * (all data so far is Trackman). */
  source?: string | null;
};

/** The test source for a row, defaulting to Trackman. */
export function combineSource(c: CombineRow): TestSource {
  return testSource(c.source);
}

export type { TestSource, TestSourceId };

export function parseScores(json: unknown): Record<string, number> {
  if (json && typeof json === "object" && !Array.isArray(json)) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
      if (typeof v === "number") out[k] = v;
    }
    return out;
  }
  return {};
}

/** One SG area with its value, and whether it was worked out from
 * the test's own yardage numbers (estimated) rather than entered
 * by hand. */
export type SgArea = {
  label: string;
  value: number | null;
  estimated: boolean;
};

/** Strokes Gained-STYLE areas, weakest first when sorted. Driving
 * and Approach are worked out from the test's own yardage finish
 * distances — against the given benchmark (Scratch by default;
 * the handicap benchmark is modelled, see strokes-gained.ts),
 * estimated — the numbers the test actually contains — so an
 * imported test shows real figures instead of the 0s the import
 * leaves in the stored columns. A stored hand-entered figure is
 * used only when the test has no yardage data to work it out from
 * (a stored 0 means "not entered", never a real figure). Short
 * game and putting cannot be worked out from Combine data, so
 * they always come from the stored hand-entered figures — those
 * are entered by hand and do not change with the benchmark. The
 * Combine does not test putting, so sg_putting is entered by hand
 * and may be null. */
export function sgAreas(
  c: CombineRow,
  benchmark: Benchmark = "scratch",
  handicap: number | null = null,
): SgArea[] {
  const computed = combineTestSG(c, benchmark, handicap);
  const mean = (ys: string[]): number | null => {
    const vals = computed.bands
      .filter((b) => ys.includes(b.yardage) && b.sgPerShot != null)
      .map((b) => b.sgPerShot as number);
    return vals.length > 0
      ? vals.reduce((s, v) => s + v, 0) / vals.length
      : null;
  };
  const approachLong = mean(["120", "140", "160", "180"]);
  const approachShort = mean(["60", "70", "80", "90", "100"]);
  const driving = computed.driver?.sgPerShot ?? null;
  // A stored 0 means "not entered" (imports write 0, the manual
  // form defaults to 0) — only a non-zero stored figure counts.
  const stored = (v: number): number | null => (v !== 0 ? v : null);
  return [
    { label: "Driving", value: driving ?? stored(c.sg_driving), estimated: driving != null },
    { label: "Approach 120–180y", value: approachLong ?? stored(c.sg_approach_long), estimated: approachLong != null },
    { label: "Approach 60–100y", value: approachShort ?? stored(c.sg_approach_short), estimated: approachShort != null },
    { label: "Short game", value: stored(c.sg_short_game), estimated: false },
    // A stored 0 means "not entered" here too (see stored() above)
    // — a 0 putting figure renders as "—", never as +0.0.
    { label: "Putting (entered by hand)", value: stored(c.sg_putting ?? 0), estimated: false },
  ];
}

export function weakestArea(
  c: CombineRow,
  benchmark: Benchmark = "scratch",
  handicap: number | null = null,
): string {
  return weakestAreaDetail(c, benchmark, handicap).label;
}

/**
 * The weakest SG area AND its value, so callers can say "leak"
 * only when the area is actually losing strokes — when every
 * area is gaining, the weakest is still the weakest, but it is
 * not a leak.
 */
export function weakestAreaDetail(
  c: CombineRow,
  benchmark: Benchmark = "scratch",
  handicap: number | null = null,
): { label: string; value: number | null } {
  const areas = sgAreas(c, benchmark, handicap).filter(
    (a): a is SgArea & { value: number } => a.value != null,
  );
  areas.sort((a, b) => a.value - b.value);
  const weakest = areas[0];
  return { label: weakest?.label ?? "—", value: weakest?.value ?? null };
}

export function fmtHcp(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v === 0) return "Scratch";
  if (v < 0) return `+${Math.abs(v)}`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
