/** Trackman Combine helpers — same design as the Muse prototype. */

/**
 * Yardages the Combine panel and the manual form show. Trackman's
 * real Combine targets are 60/70/80/90/100/120/140/160/180 + Driver
 * — 140 and 160 are the ones a shared Trackman link actually
 * returns. "150" stays for backwards compatibility with hand-entered
 * tests; an imported test simply leaves it blank (never invented).
 */
export const YARDAGES = ["60", "70", "80", "90", "100", "120", "140", "150", "160", "180", "Driver"] as const;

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
};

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

/** Strokes Gained-STYLE areas, weakest first when sorted. Labelled
 * "Strokes Gained-style" in the UI — never official on-course
 * Strokes Gained. The Combine does not test putting, so sg_putting
 * is entered by hand and may be null. */
export function sgAreas(c: CombineRow): Array<{ label: string; value: number | null }> {
  return [
    { label: "Driving", value: c.sg_driving },
    { label: "Approach 120–180y", value: c.sg_approach_long },
    { label: "Approach 60–100y", value: c.sg_approach_short },
    { label: "Short game", value: c.sg_short_game },
    { label: "Putting (entered by hand)", value: c.sg_putting },
  ];
}

export function weakestArea(c: CombineRow): string {
  const areas = sgAreas(c).filter(
    (a): a is { label: string; value: number } => a.value != null,
  );
  areas.sort((a, b) => a.value - b.value);
  return areas[0]?.label ?? "—";
}

export function fmtHcp(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v === 0) return "Scratch";
  if (v < 0) return `+${Math.abs(v)}`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
