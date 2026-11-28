/**
 * Stage 6 — practice + rounds helpers (pure functions, no Supabase).
 *
 * The streak definition is the Muse prototype's, word for word:
 * consecutive days with at least one logged practice session,
 * counting back from today — or from yesterday when nothing is
 * logged today yet. If neither today nor yesterday has a log, the
 * streak is 0.
 */

/** ISO date (YYYY-MM-DD) `offset` days from today, UTC like the prototype. */
export function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

export function todayIso(): string {
  return isoDay(0);
}

export type PracticeLogRow = {
  id: number;
  log_date: string;
};

export type RoundRow = {
  id: number;
  round_date: string;
  course: string;
  holes: number;
  gross_score: number;
  par: number;
  gir: number;
  putts: number;
  fairways_hit: number;
  fairways_total: number;
  sg_putting: number | null;
  note: string;
};

/** Consecutive days with at least one practice log (prototype rule). */
export function practiceStreak(logs: PracticeLogRow[]): number {
  const days = new Set(logs.map((l) => l.log_date));
  let streak = 0;
  let cursor = days.has(todayIso()) ? 0 : days.has(isoDay(-1)) ? -1 : null;
  if (cursor == null) return 0;
  while (days.has(isoDay(cursor))) {
    streak += 1;
    cursor -= 1;
  }
  return streak;
}

/** Sessions logged in the last 7 days (today included). */
export function sessionsThisWeek(logs: PracticeLogRow[]): number {
  const from = isoDay(-6);
  return logs.filter((l) => l.log_date >= from).length;
}

/** "Last practised …" label for the history header. */
export function lastPracticedLabel(logs: PracticeLogRow[]): string {
  if (logs.length === 0) return "No practice logged yet";
  const latest = logs
    .map((l) => l.log_date)
    .sort()
    .reverse()[0] ?? "";
  if (latest === todayIso()) return "Last practised today";
  if (latest === isoDay(-1)) return "Last practised yesterday";
  return `Last practised ${latest}`;
}

/* ------------------------------------------------------------------ */
/* Strokes Gained-style putting                                        */
/* ------------------------------------------------------------------ */

/**
 * The putt benchmark the app measures against: 32 putts for 18
 * holes, 16 for 9. Strokes Gained-style putting is simply
 * benchmark minus putts — 29 putts over 18 holes is +3.0. This is
 * a plain benchmark comparison, labelled "Strokes Gained-style"
 * wherever it is shown — never official on-course Strokes Gained,
 * which needs hole-by-hole data the app does not collect.
 * (The Muse prototype takes this number by hand; the hosted app
 * works it out from putts instead, so the pupil never has to.)
 */
export function puttingBenchmark(holes: number): number {
  return holes === 9 ? 16 : 32;
}

export function sgPuttingStyle(putts: number, holes: number): number {
  return puttingBenchmark(holes) - putts;
}

export function formatSg(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;
}

/** "29 putts — 3 under the 32-putt benchmark" style line for a round. */
export function puttsVsBenchmark(putts: number, holes: number): string {
  const bench = puttingBenchmark(holes);
  const diff = bench - putts;
  if (diff > 0) return `${putts} putts — ${diff} under the ${bench}-putt benchmark`;
  if (diff < 0) return `${putts} putts — ${-diff} over the ${bench}-putt benchmark`;
  return `${putts} putts — right on the ${bench}-putt benchmark`;
}

/* ------------------------------------------------------------------ */
/* Round averages (normalised per 18 holes when 9-hole rounds are    */
/* mixed in, so the numbers stay comparable)                           */
/* ------------------------------------------------------------------ */

export type RoundAverages = {
  rounds: number;
  vsPar: number;
  girPer18: number;
  puttsPer18: number;
  sgPuttingPer18: number | null;
  sgRounds: number;
};

export function roundAverages(rounds: RoundRow[]): RoundAverages | null {
  if (rounds.length === 0) return null;
  const n = rounds.length;
  const vsPar =
    rounds.reduce((s, r) => s + (r.gross_score - r.par), 0) / n;
  // Per-hole rates, scaled to 18 holes — a 9-hole round counts half.
  const girPer18 =
    (rounds.reduce((s, r) => s + r.gir / r.holes, 0) / n) * 18;
  const puttsPer18 =
    (rounds.reduce((s, r) => s + r.putts / r.holes, 0) / n) * 18;
  const sgRounds = rounds.filter((r) => r.sg_putting != null);
  const sgPuttingPer18 =
    sgRounds.length === 0
      ? null
      : (sgRounds.reduce(
          (s, r) => s + (r.sg_putting ?? 0) * (18 / r.holes),
          0,
        ) /
          sgRounds.length);
  return { rounds: n, vsPar, girPer18, puttsPer18, sgPuttingPer18, sgRounds: sgRounds.length };
}

export const PRACTICE_FEELS = ["Great", "Good", "OK", "Tough"] as const;
export type PracticeFeel = (typeof PRACTICE_FEELS)[number];
