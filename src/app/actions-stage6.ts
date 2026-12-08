"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { maybeIssueCoffeeReward } from "@/lib/rewards";
import { createNotification, weekDrillProgress } from "@/lib/notify";
import { fmtDay } from "@/lib/booking";
import { canLogRound, drillUsableForTier } from "@/lib/tiers";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import {
  PRACTICE_FEELS,
  deriveHoleFromShots,
  fetchRoundHoles,
  fetchRoundShots,
  recomputeRoundTotals,
  reconcileHoleFromShots,
  sgPuttingStyle,
  SHOT_CLUBS,
  todayIso,
} from "@/lib/practice";

/* ------------------------------------------------------------------ */
/* Stage 6 — practice logging + on-course rounds                       */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the form — never the generic     */
/* "Application error" page (the Stage 5 pattern).                     */
/*                                                                     */
/* A pupil logging a practice session or a round notifies their   */
/* coach (practice_logged / round_added, Dec 2026) — but only when  */
/* the pupil did it themselves; a coach logging for a pupil already */
/* knows. Best-effort, like the drill_completed notifications in    */
/* Stage 2: the save already happened, so a notification failure    */
/* must never undo it.                                               */
/* ------------------------------------------------------------------ */

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function intOrNull(fd: FormData, key: string): number | null {
  const raw = String(fd.get(key) ?? "").trim();
  if (raw === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00`));
}

export type Stage6Result = {
  ok: boolean;
  error?: string;
  savedLabel?: string;
};

/** One validated hole row, ready to insert into round_holes. */
type HoleRowInput = {
  hole_number: number;
  par: number;
  score: number;
  putts: number;
  gir: boolean;
  fairway: "hit" | "left" | "right" | null;
  penalties: number;
};

/**
 * Validate a hole-by-hole scorecard (the holes_json the form
 * posts): every hole present in order, par 3–5, score 1–15,
 * putts entered on every hole (blank is rejected, never read
 * as 0 — 0 itself is valid), penalties 0–4. Shared by logRound
 * and updateRoundHoles so a new round and an edited one are
 * checked by exactly the same rules.
 */
function validateHoleRows(
  raw: string,
  holes: number,
  holeStart: number,
): { rows: HoleRowInput[] } | { error: string } {
  if (holes === 9 && holeStart !== 1 && holeStart !== 10) {
    return { error: "Pick the front 9 or the back 9." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "The hole-by-hole scorecard did not save — try again." };
  }
  if (!Array.isArray(parsed) || parsed.length !== holes) {
    return { error: `Fill in all ${holes} holes before saving.` };
  }
  const expected = Array.from({ length: holes }, (_, i) => holeStart + i);
  const rows: HoleRowInput[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const h = parsed[i] as Record<string, unknown>;
    const holeNumber = Number(h.hole_number);
    if (holeNumber !== expected[i]) {
      return { error: "The hole-by-hole scorecard did not save — try again." };
    }
    const par = Number(h.par);
    const score = Number(h.score);
    // Putts start blank on the form and must be entered: a
    // missing value is rejected, never read as 0 (0 itself is
    // valid — holed out from off the green, say).
    if (h.putts == null || typeof h.putts !== "number" || !Number.isInteger(h.putts)) {
      return {
        error: `Hole ${holeNumber}: enter the putts — 0 counts (for example holed out from off the green).`,
      };
    }
    const putts = h.putts;
    const penalties = Number(h.penalties ?? 0);
    if (![3, 4, 5].includes(par)) {
      return { error: `Hole ${holeNumber}: par should be 3, 4 or 5.` };
    }
    if (!Number.isInteger(score) || score < 1 || score > 15) {
      return { error: `Hole ${holeNumber}: score should be between 1 and 15.` };
    }
    if (!Number.isInteger(putts) || putts < 0 || putts > 6 || putts > score) {
      return { error: `Hole ${holeNumber}: putts cannot be more than the score on the hole.` };
    }
    if (!Number.isInteger(penalties) || penalties < 0 || penalties > 4) {
      return { error: `Hole ${holeNumber}: penalties should be between 0 and 4.` };
    }
    const fairwayRaw = h.fairway;
    const fairway =
      par === 3
        ? null
        : fairwayRaw === "hit" || fairwayRaw === "left" || fairwayRaw === "right"
          ? fairwayRaw
          : null;
    rows.push({
      hole_number: holeNumber,
      par,
      score,
      putts,
      gir: h.gir === true,
      fairway,
      penalties,
    });
  }
  return { rows };
}

/** Resolve the pupil a log/round belongs to: the pupil themselves,
 * or a coach's own pupil (via the shared getScopedPupil helper). */
async function resolvePupil(fd: FormData) {
  const session = await getSessionProfile();
  if (!session) return { error: "Sign in first." as const };
  const pupilId =
    session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
  if (!pupilId) return { error: "Pick a pupil first." as const };
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) return { error: "That pupil is not one of yours." as const };
  return { session, pupil };
}

/* ------------------------------------------------------------------ */
/* Practice log                                                        */
/* ------------------------------------------------------------------ */

/**
 * Pupil logs a practice session (or their coach logs one for them).
 * drill_id is optional — blank means "General practice". When the
 * pupil ticks "also tick this drill off", an uncompleted assignment
 * for that drill this week is marked done, same as the tick box on
 * the practice page ("This week's drills" section).
 */
export async function logPractice(
  _prev: Stage6Result,
  fd: FormData,
): Promise<Stage6Result> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { session, pupil } = resolved;

  const logDate = str(fd, "log_date");
  if (!isDate(logDate)) {
    return { ok: false, error: "Pick the day you practised." };
  }
  if (logDate > todayIso()) {
    return { ok: false, error: "That date is in the future — pick today or earlier." };
  }
  const repsRaw = intOrNull(fd, "reps_done");
  const reps = repsRaw ?? 0;
  if (reps < 0 || reps > 10000) {
    return { ok: false, error: "Reps should be between 0 and 10,000." };
  }
  const feel = str(fd, "feel");
  if (feel !== "" && !(PRACTICE_FEELS as readonly string[]).includes(feel)) {
    return { ok: false, error: "How it felt should be Great, Good, OK or Tough." };
  }
  const drillRaw = intOrNull(fd, "drill_id");
  const drillId = drillRaw != null && drillRaw > 0 ? drillRaw : null;

  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot log practice for a pupil
  // (a pupil logging their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  let drillTitle: string | null = null;
  if (drillId != null) {
    const { data: drill } = await admin
      .from("drills")
      .select("id, is_basic, title")
      .eq("id", drillId)
      .single();
    if (!drill) return { ok: false, error: "That drill was not found." };
    drillTitle = (drill as { title?: string | null }).title ?? null;
    // Stage 9 — a Free pupil cannot log practice against a non-basic
    // drill (the full library is Paid); basic drills and general
    // practice are open to everyone.
    if (!drillUsableForTier((drill as { is_basic: boolean }).is_basic, pupil)) {
      return { ok: false, error: "That drill is part of the Paid library — on the Free plan only the 5 basic drills can be logged. Upgrade to Paid (£14.99/month) to unlock the full library." };
    }
  }
  const { error } = await admin.from("practice_logs").insert({
    pupil_id: pupil.id,
    coach_id: pupil.coach_id,
    drill_id: drillId,
    log_date: logDate,
    reps_done: reps,
    score: str(fd, "score"),
    feel,
    note: str(fd, "note"),
  });
  if (error) return { ok: false, error: error.message };

  // "Also tick this drill off for the week" — the prototype's form
  // does the same when the drill is an uncompleted assignment.
  // The update only flips rows that are still uncompleted, so
  // `ticked` tells us whether this log actually completed a drill.
  if (drillId != null && fd.get("tick_off") === "on") {
    const { data: ticked } = await admin
      .from("drill_assignments")
      .update({ completed: true })
      .eq("pupil_id", pupil.id)
      .eq("drill_id", drillId)
      .eq("week_label", "This week")
      .eq("completed", false)
      .select("id");
    // Stage 7: ticking off the last drill set for the week earns
    // the free-coffee voucher (Paid pupils only, once per week).
    // Best effort — the log already saved.
    try {
      await maybeIssueCoffeeReward(admin, pupil);
    } catch (e) {
      console.error("coffee reward check failed:", e instanceof Error ? e.message : e);
    }
    // Drill completed: tell the coach — but only when the pupil
    // logged it themselves (a coach logging for them already
    // knows) and only when a drill was actually ticked off.
    // Best-effort, like the reward check above.
    if ((ticked ?? []).length > 0 && session.profile.role === "pupil") {
      try {
        const pupilName = pupil.full_name ?? pupil.email;
        const title = drillTitle ?? "a drill";
        const progress = await weekDrillProgress(admin, pupil.id, drillId);
        await createNotification({
          coachId: pupil.coach_id,
          pupilId: pupil.id,
          recipientRole: "coach",
          kind: "drill_completed",
          title: `${pupilName} completed ${title}`,
          body: progress
            ? `That's ${progress.done} of ${progress.total} drills done this week.`
            : "Marked done.",
        });
      } catch (e) {
        console.error(
          "drill_completed notification failed:",
          e instanceof Error ? e.message : e,
        );
      }
    }
  }
  // Practice logged: tell the coach — but only when the pupil
  // logged it themselves (a coach logging for them already knows).
  // Best-effort, like the drill_completed notification above: the
  // log already saved, so a notification failure must never undo
  // it. Fires whether or not a drill was ticked off too — a log
  // that ticks a drill sends both this and drill_completed.
  // No coach → nobody to tell (a standalone player's log
  // notifies no one).
  if (session.profile.role === "pupil" && pupil.coach_id) {
    try {
      const pupilName = pupil.full_name ?? pupil.email;
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "practice_logged",
        title: `${pupilName} logged a practice session`,
        body: `${drillTitle ?? "General practice"} — ${reps} reps${feel ? `, felt ${feel.toLowerCase()}` : ""} on ${fmtDay(logDate)}.`,
      });
    } catch (e) {
      console.error(
        "practice_logged notification failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  revalidatePath(`/coach/pupil/${pupil.id}`);
  revalidatePath("/coach");
  return { ok: true, savedLabel: logDate };
}

/** Delete a practice log — the pupil themselves, or their coach. */
export async function deletePracticeLog(fd: FormData): Promise<Stage6Result> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const logId = intOrNull(fd, "log_id");
  if (logId == null || logId <= 0) {
    return { ok: false, error: "That log was not found." };
  }
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("practice_logs")
    .select("id, pupil_id")
    .eq("id", logId)
    .single();
  if (!row) return { ok: false, error: "That log was not found." };
  const pupil = await getScopedPupil(row.pupil_id, session);
  if (!pupil) return { ok: false, error: "That log is not yours to delete." };
  // Coach billing — a frozen coach cannot delete a pupil's log (a
  // pupil deleting their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { error } = await admin.from("practice_logs").delete().eq("id", logId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* On-course rounds                                                    */
/* ------------------------------------------------------------------ */

/**
 * Pupil logs a round (or their coach logs one for them). 9 or 18
 * holes — par and fairways-in-play default to 36/7 for 9 holes and
 * 72/14 for 18. Strokes Gained-style putting is worked out from
 * putts against the benchmark (32 for 18 holes, 16 for 9) — see
 * src/lib/practice.ts — and stored, so the averages tile can use it.
 *
 * Two entry modes, same action. "Quick totals" is the form as it
 * always was. "Hole by hole" sends `entry_mode=hole-by-hole` with
 * the holes as JSON (`holes_json`): the totals are computed from
 * the holes on the server, never trusted from the client, the
 * round row is inserted, then the hole rows — and if the hole
 * insert fails the round row is deleted again, so a round is
 * never left half-saved. The same save can carry shots
 * (`shots_json`, one per shot, grouped by hole): they are
 * validated like the standalone shot form, inserted after the
 * holes, and each finished hole is then reconciled from its
 * shots — score and putts from the shots, not the typed values.
 *
 * Putts must be entered on every hole (blank is not a save): 0
 * is a valid entry, e.g. holed out from off the green, so blank
 * and 0 are told apart — a missing putts value is rejected
 * here, never silently read as 0.
 */
export async function logRound(
  _prev: Stage6Result,
  fd: FormData,
): Promise<Stage6Result> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { session, pupil } = resolved;

  // Stage 9 — on-course rounds are Paid. This applies whoever calls
  // it: a coach logging a round for a Free pupil is refused too, or
  // the tier rule could be bypassed from the coach side.
  if (!canLogRound(pupil)) {
    return { ok: false, error: "On-course rounds are a Paid feature — on the Free plan your Combine score still updates, but rounds are not tracked. Upgrade to Paid (£14.99/month) to log rounds." };
  }
  // Coach billing — a frozen coach cannot log a round for a pupil
  // (a pupil logging their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }

  const roundDate = str(fd, "round_date");
  if (!isDate(roundDate)) {
    return { ok: false, error: "Add the round date first." };
  }
  if (roundDate > todayIso()) {
    return { ok: false, error: "That date is in the future — pick today or earlier." };
  }
  const holesRaw = intOrNull(fd, "holes");
  const holes = holesRaw === 9 ? 9 : 18;

  // Hole-by-hole mode: validate the holes, work the totals out
  // from them, and fall through to the shared insert below.
  let holeRows: HoleRowInput[] | null = null;
  if (str(fd, "entry_mode") === "hole-by-hole") {
    const holeStart = intOrNull(fd, "hole_start") ?? 1;
    const validated = validateHoleRows(str(fd, "holes_json"), holes, holeStart);
    if ("error" in validated) return { ok: false, error: validated.error };
    holeRows = validated.rows;
  }

  // Shots entered with the round (hole-by-hole mode only): same
  // validation as the standalone shot form — club, lie and
  // distances per shot, hole within the round. Shot numbers are
  // assigned server-side, per hole, in the order sent.
  const SHOT_LIES = ["tee", "fairway", "rough", "sand", "recovery", "green"] as const;
  type ShotRowInput = {
    hole_number: number;
    club: string;
    start_distance_yards: number;
    start_lie: string;
    finish_distance_yards: number;
    hole_par: number;
    hole_length_yards: number | null;
  };
  let shotRows: ShotRowInput[] | null = null;
  if (holeRows) {
    const shotsRaw = str(fd, "shots_json");
    if (shotsRaw !== "") {
      let parsedShots: unknown;
      try {
        parsedShots = JSON.parse(shotsRaw);
      } catch {
        return { ok: false, error: "The shots did not save — try again." };
      }
      if (!Array.isArray(parsedShots)) {
        return { ok: false, error: "The shots did not save — try again." };
      }
      const expectedHoles = new Set(holeRows.map((h) => h.hole_number));
      const perHoleCounts = new Map<number, number>();
      const rows: ShotRowInput[] = [];
      for (const raw of parsedShots) {
        const s = raw as Record<string, unknown>;
        const holeNumber = Number(s.hole_number);
        if (!expectedHoles.has(holeNumber)) {
          return { ok: false, error: "The shots did not save — try again." };
        }
        const club = String(s.club ?? "");
        if (!(SHOT_CLUBS as readonly string[]).includes(club)) {
          return { ok: false, error: `Hole ${holeNumber}: pick a club for every shot.` };
        }
        const startLie = String(s.start_lie ?? "");
        if (!(SHOT_LIES as readonly string[]).includes(startLie)) {
          return { ok: false, error: `Hole ${holeNumber}: pick where each shot started from.` };
        }
        const start = Number(s.start_distance_yards);
        const finish = Number(s.finish_distance_yards);
        if (
          !Number.isFinite(start) || start < 0 || start > 700 ||
          !Number.isFinite(finish) || finish < 0 || finish > 700
        ) {
          return {
            ok: false,
            error: `Hole ${holeNumber}: shot distances should be between 0 and 700 yards.`,
          };
        }
        const holePar = Number(s.hole_par);
        if (![3, 4, 5].includes(holePar)) {
          return { ok: false, error: `Hole ${holeNumber}: par should be 3, 4 or 5.` };
        }
        const lengthRaw = s.hole_length_yards;
        const holeLength =
          lengthRaw == null || lengthRaw === "" ? null : Number(lengthRaw);
        if (
          holeLength != null &&
          (!Number.isFinite(holeLength) || holeLength < 50 || holeLength > 700)
        ) {
          return {
            ok: false,
            error: `Hole ${holeNumber}: hole length should be between 50 and 700 yards.`,
          };
        }
        const count = (perHoleCounts.get(holeNumber) ?? 0) + 1;
        if (count > 15) {
          return { ok: false, error: `Hole ${holeNumber} already has 15 shots — that is the limit.` };
        }
        perHoleCounts.set(holeNumber, count);
        rows.push({
          hole_number: holeNumber,
          club,
          start_distance_yards: start,
          start_lie: startLie,
          finish_distance_yards: finish,
          hole_par: holePar,
          hole_length_yards: holeLength,
        });
      }
      shotRows = rows;
    }
  }

  const gross = holeRows
    ? holeRows.reduce((s, h) => s + h.score, 0)
    : intOrNull(fd, "gross_score");
  if (gross == null || gross <= 0 || gross > 250) {
    return { ok: false, error: "Add the gross score — total strokes for the round." };
  }
  const par = holeRows
    ? holeRows.reduce((s, h) => s + h.par, 0)
    : (intOrNull(fd, "par") ?? (holes === 9 ? 36 : 72));
  if (par < 27 || par > 80) {
    return { ok: false, error: "Par should be between 27 and 80." };
  }
  const gir = holeRows
    ? holeRows.filter((h) => h.gir).length
    : (intOrNull(fd, "gir") ?? 0);
  if (gir < 0 || gir > holes) {
    return { ok: false, error: `Greens in regulation should be between 0 and ${holes}.` };
  }
  const putts = holeRows
    ? holeRows.reduce((s, h) => s + h.putts, 0)
    : (intOrNull(fd, "putts") ?? 0);
  if (putts < 0 || putts > 108) {
    return { ok: false, error: "Putts should be between 0 and 108." };
  }
  const fairwaysTotal = holeRows
    ? holeRows.filter((h) => h.par !== 3).length
    : (intOrNull(fd, "fairways_total") ?? (holes === 9 ? 7 : 14));
  if (fairwaysTotal < 0 || fairwaysTotal > 14) {
    return { ok: false, error: "Fairways in play should be between 0 and 14." };
  }
  const fairwaysHit = holeRows
    ? holeRows.filter((h) => h.fairway === "hit").length
    : (intOrNull(fd, "fairways_hit") ?? 0);
  if (fairwaysHit < 0 || fairwaysHit > fairwaysTotal) {
    return { ok: false, error: "Fairways hit cannot be more than fairways in play." };
  }

  const admin = createAdminClient();
  const { data: round, error } = await admin
    .from("rounds")
    .insert({
      pupil_id: pupil.id,
      coach_id: pupil.coach_id,
      round_date: roundDate,
      course: str(fd, "course"),
      holes,
      gross_score: gross,
      par,
      gir,
      putts,
      fairways_hit: fairwaysHit,
      fairways_total: fairwaysTotal,
      sg_putting: sgPuttingStyle(putts, holes),
      note: str(fd, "note"),
    })
    .select("id")
    .single();
  if (error || !round) return { ok: false, error: error?.message ?? "That round did not save." };
  if (holeRows) {
    const { error: holesError } = await admin.from("round_holes").insert(
      holeRows.map((h) => ({ ...h, round_id: round.id })),
    );
    if (holesError) {
      // Never leave a round half-saved: the totals row goes too.
      await admin.from("rounds").delete().eq("id", round.id);
      return {
        ok: false,
        error:
          holesError.message.includes("does not exist") ||
          holesError.message.includes("relation")
            ? "Hole-by-hole rounds need the database update first — run supabase/schema-round-holes.sql in Supabase, then save again."
            : holesError.message,
      };
    }
  }
  if (shotRows && shotRows.length > 0) {
    const perHole = new Map<number, number>();
    const { error: shotsError } = await admin.from("round_shots").insert(
      shotRows.map((s) => {
        const n = (perHole.get(s.hole_number) ?? 0) + 1;
        perHole.set(s.hole_number, n);
        return { ...s, round_id: round.id, shot_number: n };
      }),
    );
    if (shotsError) {
      // Same rule as the holes: never leave a round half-saved.
      await admin.from("rounds").delete().eq("id", round.id);
      return {
        ok: false,
        error:
          shotsError.message.includes("does not exist") ||
          shotsError.message.includes("relation")
            ? "Shot logging needs the database update first — run supabase/schema-round-shots.sql in Supabase, then save again."
            : shotsError.message,
      };
    }
    // Shots are the source of truth for a finished hole: update
    // those hole rows from the shots, then the round totals.
    // Best effort — the round and shots already saved.
    for (const holeNumber of new Set(shotRows.map((s) => s.hole_number))) {
      try {
        await reconcileHoleFromShots(admin, round.id, holeNumber);
      } catch (e) {
        console.error("hole reconcile failed:", e instanceof Error ? e.message : e);
      }
    }
  }
  // Round added: tell the coach — but only when the pupil logged
  // it themselves (a coach logging for them already knows).
  // Best-effort: the round (and its holes/shots) already saved,
  // so a notification failure must never undo it. No coach →
  // nobody to tell (a standalone player's round notifies no one).
  if (session.profile.role === "pupil" && pupil.coach_id) {
    try {
      const pupilName = pupil.full_name ?? pupil.email;
      const vsPar = gross - par;
      const vsParText = vsPar === 0 ? "level par" : vsPar > 0 ? `+${vsPar}` : `${vsPar}`;
      const course = str(fd, "course");
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "round_added",
        title: `${pupilName} added a round`,
        body: `${fmtDay(roundDate)}: ${holes} holes${course ? ` at ${course}` : ""}, ${gross} gross (${vsParText}).`,
      });
    } catch (e) {
      console.error(
        "round_added notification failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true, savedLabel: roundDate };
}

/** Delete a round — the pupil themselves, or their coach. */
export async function deleteRound(fd: FormData): Promise<Stage6Result> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const roundId = intOrNull(fd, "round_id");
  if (roundId == null || roundId <= 0) {
    return { ok: false, error: "That round was not found." };
  }
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("rounds")
    .select("id, pupil_id")
    .eq("id", roundId)
    .single();
  if (!row) return { ok: false, error: "That round was not found." };
  const pupil = await getScopedPupil(row.pupil_id, session);
  if (!pupil) return { ok: false, error: "That round is not yours to delete." };
  // Coach billing — a frozen coach cannot delete a pupil's round
  // (a pupil deleting their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { error } = await admin.from("rounds").delete().eq("id", roundId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true };
}

/**
 * Edit a saved hole-by-hole round's holes: the holes are replaced
 * and the round totals recomputed. Same permission as deleteRound
 * (the pupil themselves, or their coach — the pupil comes from
 * the round, never the form) and the same Paid gate as logRound.
 * Quick-totals rounds have no holes to edit and are refused.
 *
 * Shots are the source of truth for a finished hole: where a
 * hole's shots are finished (holed out), its score, putts, GIR
 * and par come from the shots, whatever the form sent — the form
 * disables those fields for such holes, and the server re-checks
 * so a forged post cannot change them either. Fairway and
 * penalties stay hand-entered (shots cannot derive them — no
 * lateral position is recorded).
 *
 * The replace is delete-then-insert: if the insert fails, the
 * old rows are put back, so the round is never left hole-less.
 * Totals come from recomputeRoundTotals — the same logic logRound
 * uses — never a second totals implementation.
 */
export async function updateRoundHoles(
  _prev: Stage6Result,
  fd: FormData,
): Promise<Stage6Result> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const roundId = intOrNull(fd, "round_id");
  if (roundId == null || roundId <= 0) {
    return { ok: false, error: "That round was not found." };
  }
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("rounds")
    .select("id, pupil_id, holes")
    .eq("id", roundId)
    .single();
  if (!row) return { ok: false, error: "That round was not found." };
  const pupil = await getScopedPupil(row.pupil_id, session);
  if (!pupil) return { ok: false, error: "That round is not yours to edit." };
  // Coach billing — a frozen coach cannot edit a pupil's round
  // (a pupil editing their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  if (!canLogRound(pupil)) {
    return { ok: false, error: "On-course rounds are a Paid feature — on the Free plan your Combine score still updates, but rounds are not tracked. Upgrade to Paid (£14.99/month) to log rounds." };
  }
  // Only hole-by-hole rounds have holes to edit ([] also when the
  // round_holes table does not exist yet).
  const existingHoles = await fetchRoundHoles(admin, [roundId]);
  if (existingHoles.length === 0) {
    return { ok: false, error: "That round was saved as quick totals — it has no holes to edit. Delete it and re-enter it hole by hole." };
  }
  const holes = row.holes === 9 ? 9 : 18;
  const roundDate = str(fd, "round_date");
  if (!isDate(roundDate)) {
    return { ok: false, error: "Add the round date first." };
  }
  if (roundDate > todayIso()) {
    return { ok: false, error: "That date is in the future — pick today or earlier." };
  }
  const holeStart = intOrNull(fd, "hole_start") ?? 1;
  const validated = validateHoleRows(str(fd, "holes_json"), holes, holeStart);
  if ("error" in validated) return { ok: false, error: validated.error };
  const rows = validated.rows;
  const shots = await fetchRoundShots(admin, [roundId]);
  for (const r of rows) {
    const derived = deriveHoleFromShots(
      shots.filter((s) => s.hole_number === r.hole_number),
    );
    if (derived) {
      r.par = derived.par;
      r.score = derived.score;
      r.putts = derived.putts;
      r.gir = derived.gir;
    }
  }
  const { error: deleteError } = await admin
    .from("round_holes")
    .delete()
    .eq("round_id", roundId);
  if (deleteError) return { ok: false, error: deleteError.message };
  const { error: insertError } = await admin
    .from("round_holes")
    .insert(rows.map((h) => ({ ...h, round_id: roundId })));
  if (insertError) {
    // Put the old rows back — never leave the round hole-less.
    await admin.from("round_holes").insert(
      existingHoles.map((h) => ({
        round_id: h.round_id,
        hole_number: h.hole_number,
        par: h.par,
        score: h.score,
        putts: h.putts,
        gir: h.gir,
        fairway: h.fairway,
        penalties: h.penalties,
      })),
    );
    return {
      ok: false,
      error:
        insertError.message.includes("does not exist") ||
        insertError.message.includes("relation")
          ? "Hole-by-hole rounds need the database update first — run supabase/schema-round-holes.sql in Supabase, then save again."
          : insertError.message,
    };
  }
  // Date, course and note can change with the holes; the totals
  // are recomputed from the hole rows.
  const { error: roundError } = await admin
    .from("rounds")
    .update({
      round_date: roundDate,
      course: str(fd, "course"),
      note: str(fd, "note"),
    })
    .eq("id", roundId);
  if (roundError) return { ok: false, error: roundError.message };
  await recomputeRoundTotals(admin, roundId);
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true, savedLabel: roundDate };
}
