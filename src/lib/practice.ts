import type { SupabaseClient } from "@supabase/supabase-js";
import type { ShotLie } from "@/lib/strokes-gained";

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
  pupil_id: string;
  coach_id: string | null;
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

/** "Last practised …" label for the history header. A round on the
 *  course counts as practice too (a pupil who played 9 holes today
 *  has practised today), so the latest round date is folded in when
 *  the caller passes it. Streaks and sessions-this-week stay
 *  log-only — a round is not a practice session. */
export function lastPracticedLabel(logs: PracticeLogRow[], latestRoundDate?: string | null): string {
  const latestLog =
    logs.length === 0 ? "" : (logs.map((l) => l.log_date).sort().reverse()[0] ?? "");
  const latest = [latestLog, latestRoundDate ?? ""].filter(Boolean).sort().reverse()[0] ?? "";
  if (!latest) return "No practice logged yet";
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
 * which needs per-putt distances the app does not collect.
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
  // A tiny negative (e.g. -0.04) rounds to "-0.0" with toFixed —
  // reads like a bug, so anything that rounds to zero shows +0.0.
  if (Math.round(value * 10) / 10 === 0) return "+0.0";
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

/* ------------------------------------------------------------------ */
/* Phase 2 — shot-by-shot rounds (round_shots table)                   */
/* ------------------------------------------------------------------ */

/** One row of the round_shots table, as the app reads it. */
export type RoundShotRow = {
  id: number;
  round_id: number;
  hole_number: number;
  shot_number: number;
  club: string;
  start_distance_yards: number;
  start_lie: ShotLie;
  finish_distance_yards: number;
  hole_par: number;
  hole_length_yards: number | null;
};

/** Clubs offered in the shot form, in bag order. */
export const SHOT_CLUBS = [
  "Driver",
  "3 Wood",
  "Hybrid",
  "4 Iron",
  "5 Iron",
  "6 Iron",
  "7 Iron",
  "8 Iron",
  "9 Iron",
  "PW",
  "GW",
  "SW",
  "LW",
  "Putter",
] as const;

/**
 * Fetch a pupil's round shots for the given round ids, oldest hole
 * first. Returns [] when the table does not exist yet
 * (supabase/schema-round-shots.sql not run) or the query fails —
 * the pages render empty states, never crash. The code push and
 * the SQL run can happen in either order.
 */
export async function fetchRoundShots(
  supabase: SupabaseClient,
  roundIds: number[],
): Promise<RoundShotRow[]> {
  if (roundIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from("round_shots")
      .select("*")
      .in("round_id", roundIds)
      .order("hole_number", { ascending: true })
      .order("shot_number", { ascending: true });
    if (error || !data) return [];
    return data as RoundShotRow[];
  } catch {
    return [];
  }
}

/** Shots of one round, grouped by hole (hole order, then shot order). */
export function shotsByHole(shots: RoundShotRow[]): Map<number, RoundShotRow[]> {
  const map = new Map<number, RoundShotRow[]>();
  for (const s of shots) {
    const list = map.get(s.hole_number) ?? [];
    list.push(s);
    map.set(s.hole_number, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.shot_number - b.shot_number);
  }
  return new Map([...map.entries()].sort((a, b) => a[0] - b[0]));
}

/** Shots of each round, keyed by round id. */
export function shotsByRound(shots: RoundShotRow[]): Map<number, RoundShotRow[]> {
  const map = new Map<number, RoundShotRow[]>();
  for (const s of shots) {
    const list = map.get(s.round_id) ?? [];
    list.push(s);
    map.set(s.round_id, list);
  }
  return map;
}

/** How many shots a round has, keyed by round id (for the "Shots (n)" links). */
export function shotCountsByRound(shots: RoundShotRow[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const s of shots) counts[s.round_id] = (counts[s.round_id] ?? 0) + 1;
  return counts;
}

/* ------------------------------------------------------------------ */
/* Shots as the source of truth for a hole                             */
/* ------------------------------------------------------------------ */

/** A hole row derived from its shots — null when the hole has no
 *  shots, or its last shot was not holed out (unfinished): the
 *  hand-entered hole row stands until the hole is finished.
 *
 *  score = shot count. putts = shots struck from the green, or
 *  with the putter (a putt from the fringe counts). GIR: the ball
 *  was on the green in regulation — the first shot struck from
 *  the green arrived there in (shot number − 1) strokes, so GIR
 *  when that is ≤ par − 2; a one-shot hole-out is a GIR too.
 *  Fairway and penalties are NOT derivable from shots (shots
 *  record distance from the pin, not where the ball finished
 *  sideways), so they stay hand-entered on the hole row. */
export type DerivedHoleFromShots = {
  score: number;
  putts: number;
  gir: boolean;
  par: number;
};

export function deriveHoleFromShots(shots: RoundShotRow[]): DerivedHoleFromShots | null {
  if (shots.length === 0) return null;
  const ordered = [...shots].sort((a, b) => a.shot_number - b.shot_number);
  const last = ordered[ordered.length - 1];
  if (!last || last.finish_distance_yards > 0) return null;
  const par = ordered[0]?.hole_par ?? 4;
  const putts = ordered.filter(
    (s) => s.start_lie === "green" || s.club === "Putter",
  ).length;
  const firstOnGreen = ordered.find((s) => s.start_lie === "green");
  const gir =
    ordered.length === 1 ||
    (firstOnGreen != null && firstOnGreen.shot_number - 1 <= par - 2);
  return { score: ordered.length, putts, gir, par };
}

/**
 * Recompute a round's totals from its hole rows (gross, par, GIR,
 * putts, fairways, SG-style putting) and store them on the round.
 * Returns false when the round has no hole rows, or fewer than its
 * hole count — totals-only rounds are left exactly as they are.
 */
export async function recomputeRoundTotals(
  supabase: SupabaseClient,
  roundId: number,
): Promise<boolean> {
  const { data: round } = await supabase
    .from("rounds")
    .select("id, holes")
    .eq("id", roundId)
    .single();
  if (!round) return false;
  const holes = await fetchRoundHoles(supabase, [roundId]);
  if (holes.length !== round.holes) return false;
  const inPlay = holes.filter((h) => h.par !== 3);
  const { error } = await supabase
    .from("rounds")
    .update({
      gross_score: holes.reduce((s, h) => s + h.score, 0),
      par: holes.reduce((s, h) => s + h.par, 0),
      gir: holes.filter((h) => h.gir).length,
      putts: holes.reduce((s, h) => s + h.putts, 0),
      fairways_hit: inPlay.filter((h) => h.fairway === "hit").length,
      fairways_total: inPlay.length,
      sg_putting: sgPuttingStyle(
        holes.reduce((s, h) => s + h.putts, 0),
        round.holes,
      ),
    })
    .eq("id", roundId);
  return !error;
}

/**
 * Bring one hole row in line with its shots: where the hole is
 * finished (holed out), the hole's score, putts, GIR and par come
 * from the shots, and the round totals are recomputed from the
 * holes. Where the hole is unfinished or has no shots, nothing
 * changes. Returns false when nothing was updated. Best effort —
 * callers catch errors and never fail a shot save over it.
 */
export async function reconcileHoleFromShots(
  supabase: SupabaseClient,
  roundId: number,
  holeNumber: number,
): Promise<boolean> {
  const shots = await fetchRoundShots(supabase, [roundId]);
  const derived = deriveHoleFromShots(
    shots.filter((s) => s.hole_number === holeNumber),
  );
  if (!derived) return false;
  const { error } = await supabase
    .from("round_holes")
    .update({
      score: derived.score,
      putts: derived.putts,
      gir: derived.gir,
      par: derived.par,
    })
    .eq("round_id", roundId)
    .eq("hole_number", holeNumber);
  if (error) return false;
  return recomputeRoundTotals(supabase, roundId);
}

/* ------------------------------------------------------------------ */
/* Hole-by-hole rounds (round_holes table)                             */
/* ------------------------------------------------------------------ */

/** One row of the round_holes table, as the app reads it. */
export type RoundHoleRow = {
  id: number;
  round_id: number;
  hole_number: number;
  par: number;
  score: number;
  putts: number;
  gir: boolean;
  fairway: "hit" | "left" | "right" | null;
  penalties: number;
};

/**
 * GIR, derived: the green was reached in (score − putts) strokes,
 * and it counts as in regulation when that is ≤ par − 2. The form
 * shows the derived value and lets the pupil/coach tap to override
 * it (a chip-in, say, can read oddly against the formula).
 */
export function deriveGir(par: number, score: number, putts: number): boolean {
  return score - putts <= par - 2;
}

/**
 * Fetch a pupil's round holes for the given round ids, hole order.
 * Returns [] when the table does not exist yet
 * (supabase/schema-round-holes.sql not run) or the query fails —
 * the pages render totals-only, never crash. The code push and the
 * SQL run can happen in either order.
 */
export async function fetchRoundHoles(
  supabase: SupabaseClient,
  roundIds: number[],
): Promise<RoundHoleRow[]> {
  if (roundIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from("round_holes")
      .select("*")
      .in("round_id", roundIds)
      .order("hole_number", { ascending: true });
    if (error || !data) return [];
    return data as RoundHoleRow[];
  } catch {
    return [];
  }
}

/** Holes of each round, keyed by round id, hole order. */
export function holesByRound(holes: RoundHoleRow[]): Map<number, RoundHoleRow[]> {
  const map = new Map<number, RoundHoleRow[]>();
  for (const h of holes) {
    const list = map.get(h.round_id) ?? [];
    list.push(h);
    map.set(h.round_id, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.hole_number - b.hole_number);
  }
  return map;
}

export type RoundHoleSummary = {
  holes: number;
  gross: number;
  par: number;
  putts: number;
  gir: number;
  threePutts: number;
  fairwaysHit: number;
  fairwaysInPlay: number;
  missLeft: number;
  missRight: number;
  front: { gross: number; par: number; putts: number; gir: number };
  back: { gross: number; par: number; putts: number; gir: number };
  /** Scoring average, GIR % and fairways, split by par 3/4/5. */
  byPar: Record<
    3 | 4 | 5,
    { holes: number; gross: number; gir: number; fairwaysHit: number; fairwaysInPlay: number }
  >;
};

/* ------------------------------------------------------------------ */
/* Imported practice sessions (practice_sessions / practice_shots)     */
/* ------------------------------------------------------------------ */

/** One row of the practice_sessions table, as the app reads it. */
export type PracticeSessionRow = {
  id: number;
  pupil_id: string;
  coach_id: string | null;
  source: string;
  source_url: string | null;
  source_filename: string | null;
  session_date: string;
  clubs: string[];
  shot_count: number;
  units_source: string;
};

/** One row of the practice_shots table, as the app reads it. */
export type PracticeShotRow = {
  id: number;
  session_id: number;
  shot_number: number;
  club: string;
  ball_speed_mph: number | null;
  club_speed_mph: number | null;
  smash: number | null;
  carry_yds: number | null;
  total_yds: number | null;
  /** Signed offline, yards: LEFT negative, RIGHT positive. */
  offline_yds: number | null;
  spin_rpm: number | null;
  launch_angle: number | null;
  attack_angle: number | null;
  club_path: number | null;
  face_angle: number | null;
  face_to_path: number | null;
  dynamic_loft: number | null;
  target_yards: number | null;
  sg: number | null;
  extra: Record<string, number | null>;
};

/** Plain-English source label for a stored session. */
export function practiceSourceLabel(source: string): string {
  switch (source) {
    case "trackman":
      return "Trackman";
    case "flightscope":
      return "FlightScope";
    case "skytrak":
      return "SkyTrak";
    case "foresight":
      return "Foresight";
    default:
      return "Launch monitor";
  }
}

/**
 * Fetch a pupil's imported practice sessions, newest first.
 * Returns [] when the tables do not exist yet
 * (supabase/schema-practice-import.sql not run) or the query fails —
 * the pages render empty states, never crash.
 */
export async function fetchPracticeSessions(
  supabase: SupabaseClient,
  pupilId: string,
): Promise<PracticeSessionRow[]> {
  try {
    const { data, error } = await supabase
      .from("practice_sessions")
      .select("*")
      .eq("pupil_id", pupilId)
      .order("session_date", { ascending: false })
      .order("id", { ascending: false });
    if (error || !data) return [];
    return data as PracticeSessionRow[];
  } catch {
    return [];
  }
}

/** Fetch the shots of the given imported sessions, shot order. */
export async function fetchPracticeShots(
  supabase: SupabaseClient,
  sessionIds: number[],
): Promise<PracticeShotRow[]> {
  if (sessionIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from("practice_shots")
      .select("*")
      .in("session_id", sessionIds)
      .order("shot_number", { ascending: true });
    if (error || !data) return [];
    return data as PracticeShotRow[];
  } catch {
    return [];
  }
}

/** Shots of each session, keyed by session id, shot order. */
export function shotsBySession(shots: PracticeShotRow[]): Map<number, PracticeShotRow[]> {
  const map = new Map<number, PracticeShotRow[]>();
  for (const s of shots) {
    const list = map.get(s.session_id) ?? [];
    list.push(s);
    map.set(s.session_id, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.shot_number - b.shot_number);
  }
  return map;
}

/** Totals, splits and miss counts for one round's hole rows. */
export function summariseRoundHoles(holes: RoundHoleRow[]): RoundHoleSummary {
  const byPar: RoundHoleSummary["byPar"] = {
    3: { holes: 0, gross: 0, gir: 0, fairwaysHit: 0, fairwaysInPlay: 0 },
    4: { holes: 0, gross: 0, gir: 0, fairwaysHit: 0, fairwaysInPlay: 0 },
    5: { holes: 0, gross: 0, gir: 0, fairwaysHit: 0, fairwaysInPlay: 0 },
  };
  const front = { gross: 0, par: 0, putts: 0, gir: 0 };
  const back = { gross: 0, par: 0, putts: 0, gir: 0 };
  let gross = 0;
  let par = 0;
  let putts = 0;
  let gir = 0;
  let threePutts = 0;
  let fairwaysHit = 0;
  let fairwaysInPlay = 0;
  let missLeft = 0;
  let missRight = 0;
  for (const h of holes) {
    gross += h.score;
    par += h.par;
    putts += h.putts;
    if (h.gir) gir += 1;
    if (h.putts >= 3) threePutts += 1;
    if (h.par !== 3) {
      fairwaysInPlay += 1;
      if (h.fairway === "hit") fairwaysHit += 1;
      if (h.fairway === "left") missLeft += 1;
      if (h.fairway === "right") missRight += 1;
    }
    const half = h.hole_number <= 9 ? front : back;
    half.gross += h.score;
    half.par += h.par;
    half.putts += h.putts;
    if (h.gir) half.gir += 1;
    const bucket = byPar[h.par as 3 | 4 | 5];
    bucket.holes += 1;
    bucket.gross += h.score;
    if (h.gir) bucket.gir += 1;
    if (h.par !== 3) {
      bucket.fairwaysInPlay += 1;
      if (h.fairway === "hit") bucket.fairwaysHit += 1;
    }
  }
  return {
    holes: holes.length,
    gross,
    par,
    putts,
    gir,
    threePutts,
    fairwaysHit,
    fairwaysInPlay,
    missLeft,
    missRight,
    front,
    back,
    byPar,
  };
}
