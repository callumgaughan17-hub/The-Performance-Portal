/**
 * Stage 8 — Most Improved leaderboard helpers.
 *
 * Ported from the Muse prototype (client/src/App.tsx boardForMonth,
 * pupilsOffBoard, boardMonths, monthKeyOf / monthLabelOf). The
 * prototype's rules, kept exactly:
 *
 *  * Ranked ONLY by Combine improvement over a calendar month —
 *    never by best overall score.
 *  * A pupil's baseline is their latest test BEFORE the month (or
 *    their first test inside it when they tested twice in the
 *    month); the other end is their latest test inside the month.
 *    Improvement = latest total_score − baseline total_score.
 *  * Pupils with no test inside the month are off the board.
 *  * Ties split by the higher latest score, then pupil id, so the
 *    order is stable. (The prototype's ids are numbers; hosted ids
 *    are UUID strings, so the final tie-break is a string compare
 *    on the pupil id — same stable-order intent.)
 *  * Free pupils can top the board on improvement, but the voucher
 *    goes to the most improved pupil on the Paid plan with
 *    improvement > 0.
 *
 * Combine test dates in the hosted app are ISO dates (YYYY-MM-DD,
 * the Postgres `date` column from Stage 2), so parseTestDate reads
 * that form first; the prototype's "16 Nov 2026" display form is
 * accepted as a fallback and unparseable dates are left off the
 * board rather than guessed.
 *
 * Pure functions where possible (boardForMonth, pupilsOffBoard,
 * boardMonths, eligibleWinner) so they can be unit-checked in Node
 * without Supabase.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type PupilLite = {
  id: string;
  full_name: string | null;
  email: string;
  pupil_tier: "free" | "paid";
};

export type CombineTest = {
  id: number;
  pupil_id: string;
  /** ISO date (YYYY-MM-DD) from the Stage 2 combines table. */
  test_date: string;
  total_score: number;
  /** System the test was taken on (schema-launch-monitor.sql) —
   * 'trackman' | 'flightscope' | 'skytrak' | 'foresight' | 'tpp'.
   * Boards are computed per source, so scores from different
   * monitors never share a ranking. */
  source: string;
};

export type BoardRow = {
  pupil: PupilLite;
  base: CombineTest;
  latest: CombineTest;
  improvement: number;
};

export type LeaderboardAwardRow = {
  id: number;
  coach_id: string;
  month: string;
  pupil_id: string;
  base_score: number;
  latest_score: number;
  improvement: number;
  reward_id: number | null;
  created_at: string;
};

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Parse a Combine test date. ISO (YYYY-MM-DD) first, then the
 * prototype's "16 Nov 2026" display form. Null when unparseable. */
export function parseTestDate(raw: string): Date | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12);
  const m = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const mon = MONTH_ABBR.findIndex((a) => (m[2] ?? "").toLowerCase().startsWith(a.toLowerCase()));
    const year = Number(m[3]);
    if (mon >= 0 && day >= 1 && day <= 31) return new Date(year, mon, day, 12);
    return null;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Calendar-month key 'YYYY-MM' for a date. */
export function monthKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** '2026-11' → 'November 2026'. Unknown keys pass through. */
export function monthLabelOf(key: string): string {
  const [y = "", m = ""] = key.split("-");
  const name = MONTH_FULL[Number(m) - 1];
  return name ? `${name} ${y}` : key;
}

/** The current calendar month's key, e.g. '2026-11'. */
export function currentMonthKey(date = new Date()): string {
  return monthKeyOf(date);
}

/** 'YYYY-MM' shape check (also used to validate the confirm action's input). */
export function isMonthKey(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const m = Number(value.slice(5, 7));
  return m >= 1 && m <= 12;
}

export function fmtScoreNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function fmtImprovement(v: number): string {
  return v > 0 ? `+${fmtScoreNum(v)}` : fmtScoreNum(v);
}

// The Most Improved board for one coach's pupils in one calendar
// month, ranked by improvement only — never by highest score.
// A pupil's baseline is their latest test before the month (or
// their first test inside it when they tested twice in the month);
// the other end is their latest test inside the month.
// Callers pass tests already filtered to ONE source, so scores
// from different monitors never share a board.
// direction 'lower' is for SkyTrak: the number is a Dynamic
// Handicap, so improvement is the handicap FALLING (base − latest)
// and the tie-break favours the lower latest handicap.
export function boardForMonth(
  tests: CombineTest[],
  pupils: PupilLite[],
  monthKey: string,
  opts?: { direction?: "higher" | "lower" },
): BoardRow[] {
  const lower = opts?.direction === "lower";
  const rows: BoardRow[] = [];
  for (const pupil of pupils) {
    const pupilTests = tests
      .filter((c) => c.pupil_id === pupil.id)
      .map((c) => ({ combine: c, date: parseTestDate(c.test_date) }))
      .filter((t): t is { combine: CombineTest; date: Date } => t.date != null)
      .sort((a, b) => a.date.getTime() - b.date.getTime() || a.combine.id - b.combine.id);
    const inMonth = pupilTests.filter((t) => monthKeyOf(t.date) === monthKey);
    const latest = inMonth[inMonth.length - 1];
    if (!latest) continue;
    const before = pupilTests.filter((t) => monthKeyOf(t.date) < monthKey);
    const base = before[before.length - 1] ?? (inMonth.length > 1 ? inMonth[0] : undefined);
    // Same-day tests are different rows (sorted by date, then id), so
    // the guard is identity, not date: two tests on one day still
    // post an improvement. The old date guard dropped them.
    if (!base || base.combine.id === latest.combine.id) continue;
    const latestScore = Number(latest.combine.total_score);
    const baseScore = Number(base.combine.total_score);
    rows.push({
      pupil,
      base: base.combine,
      latest: latest.combine,
      improvement: lower ? baseScore - latestScore : latestScore - baseScore,
    });
  }
  rows.sort(
    (a, b) =>
      b.improvement - a.improvement ||
      (lower
        ? a.latest.total_score - b.latest.total_score
        : b.latest.total_score - a.latest.total_score) ||
      (a.pupil.id < b.pupil.id ? -1 : a.pupil.id > b.pupil.id ? 1 : 0),
  );
  return rows;
}

/** The pupil the voucher goes to: the most improved pupil on the
 * Paid plan with improvement > 0, or null. Free pupils may top the
 * board but never take the voucher. */
export function eligibleWinner(board: BoardRow[]): BoardRow | null {
  const row = board.find((r) => r.pupil.pupil_tier === "paid");
  if (!row || row.improvement <= 0) return null;
  return row;
}

/** Pupils of the group who aren't on the month's board, with the reason.
 * `tests` is already filtered to the board's source; `testNoun` is
 * that source's test name ("Combine test", "Skills Assessment"…). */
export function pupilsOffBoard(
  tests: CombineTest[],
  pupils: PupilLite[],
  monthKey: string,
  board: BoardRow[],
  testNoun = "Combine test",
): Array<{ pupil: PupilLite; note: string }> {
  const onBoard = new Set(board.map((r) => r.pupil.id));
  const out: Array<{ pupil: PupilLite; note: string }> = [];
  for (const pupil of pupils) {
    if (onBoard.has(pupil.id)) continue;
    const pupilTests = tests.filter((c) => c.pupil_id === pupil.id);
    const testedThisMonth = pupilTests.some((c) => {
      const d = parseTestDate(c.test_date);
      return d != null && monthKeyOf(d) === monthKey;
    });
    out.push({
      pupil,
      note: testedThisMonth
        ? `First ${testNoun} this month — one more test posts an improvement`
        : pupilTests.length > 0
          ? `No ${testNoun} in ${monthLabelOf(monthKey)} yet`
          : `No ${testNoun} yet`,
    });
  }
  return out;
}

/** Months worth offering on the board: every month this group has
 * tested in, plus the current month, newest first. */
export function boardMonths(tests: CombineTest[], pupils: PupilLite[]): string[] {
  const keys = new Set<string>([currentMonthKey()]);
  const ids = new Set(pupils.map((p) => p.id));
  for (const c of tests) {
    if (!ids.has(c.pupil_id)) continue;
    const d = parseTestDate(c.test_date);
    if (d) keys.add(monthKeyOf(d));
  }
  return Array.from(keys).sort().reverse();
}

/* ------------------------------------------------------------------ */
/* Error-tolerant reads for the Most Improved board (Stage 4         */
/* messages.ts / Stage 7 rewards.ts pattern): when                   */
/* schema-stage8.sql has not been run yet the table does not exist,  */
/* and the pages show an empty board + a setup note instead of       */
/* breaking.                                                           */
/* ------------------------------------------------------------------ */

/** Combine tests for a coach's pupils — [] when the table is missing.
 * Includes the test source (schema-launch-monitor.sql); rows read
 * before that SQL ran have no source and read as 'trackman'. */
export async function getCoachCombinesSafe(
  supabase: SupabaseClient,
  coachId: string,
): Promise<CombineTest[]> {
  try {
    const { data, error } = await supabase
      .from("combines")
      .select("id, pupil_id, test_date, total_score, source")
      .eq("coach_id", coachId)
      .order("test_date", { ascending: true })
      .order("created_at", { ascending: true });
    if (error || !data) return [];
    return (data as CombineTest[]).map((c) => ({
      ...c,
      total_score: Number(c.total_score),
      source: typeof c.source === "string" && c.source ? c.source : "trackman",
    }));
  } catch {
    return [];
  }
}

/** Leaderboard awards for one coach, newest month first — [] when missing. */
export async function getCoachAwardsSafe(
  supabase: SupabaseClient,
  coachId: string,
): Promise<LeaderboardAwardRow[]> {
  try {
    const { data, error } = await supabase
      .from("leaderboard_awards")
      .select("*")
      .eq("coach_id", coachId)
      .order("month", { ascending: false });
    if (error || !data) return [];
    return (data as LeaderboardAwardRow[]).map((a) => ({
      ...a,
      base_score: Number(a.base_score),
      latest_score: Number(a.latest_score),
      improvement: Number(a.improvement),
    }));
  } catch {
    return [];
  }
}
