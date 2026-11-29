"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { maybeIssueCoffeeReward } from "@/lib/rewards";
import { canLogRound, drillUsableForTier } from "@/lib/tiers";
import { PRACTICE_FEELS, sgPuttingStyle, todayIso } from "@/lib/practice";

/* ------------------------------------------------------------------ */
/* Stage 6 — practice logging + on-course rounds                       */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the form — never the generic     */
/* "Application error" page (the Stage 5 pattern).                     */
/*                                                                     */
/* No notification is sent when a pupil logs a practice session or   */
/* a round: none of the existing notification kinds fits, and adding */
/* a new kind would need a schema change. The coach sees the logs    */
/* on /coach/practice instead.                                         */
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
 * the Drills page.
 */
export async function logPractice(
  _prev: Stage6Result,
  fd: FormData,
): Promise<Stage6Result> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { pupil } = resolved;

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
  if (drillId != null) {
    const { data: drill } = await admin
      .from("drills")
      .select("id, is_basic")
      .eq("id", drillId)
      .single();
    if (!drill) return { ok: false, error: "That drill was not found." };
    // Stage 9 — a Free pupil cannot log practice against a non-basic
    // drill (the full library is Paid); basic drills and general
    // practice are open to everyone.
    if (!drillUsableForTier((drill as { is_basic: boolean }).is_basic, pupil)) {
      return { ok: false, error: "That drill is part of the Paid library — on the Free plan only the 5 basic drills can be logged. Upgrade to Paid (£12/month) to unlock the full library." };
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
  if (drillId != null && fd.get("tick_off") === "on") {
    await admin
      .from("drill_assignments")
      .update({ completed: true })
      .eq("pupil_id", pupil.id)
      .eq("drill_id", drillId)
      .eq("week_label", "This week")
      .eq("completed", false);
    // Stage 7: ticking off the last drill set for the week earns
    // the free-coffee voucher (Paid pupils only, once per week).
    // Best effort — the log already saved.
    try {
      await maybeIssueCoffeeReward(admin, pupil);
    } catch (e) {
      console.error("coffee reward check failed:", e instanceof Error ? e.message : e);
    }
  }
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/drills");
  revalidatePath("/coach/drills");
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
 */
export async function logRound(
  _prev: Stage6Result,
  fd: FormData,
): Promise<Stage6Result> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { pupil } = resolved;

  // Stage 9 — on-course rounds are Paid. This applies whoever calls
  // it: a coach logging a round for a Free pupil is refused too, or
  // the tier rule could be bypassed from the coach side.
  if (!canLogRound(pupil)) {
    return { ok: false, error: "On-course rounds are a Paid feature — on the Free plan your Combine score still updates, but rounds are not tracked. Upgrade to Paid (£12/month) to log rounds." };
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
  const gross = intOrNull(fd, "gross_score");
  if (gross == null || gross <= 0 || gross > 250) {
    return { ok: false, error: "Add the gross score — total strokes for the round." };
  }
  const parRaw = intOrNull(fd, "par");
  const par = parRaw ?? (holes === 9 ? 36 : 72);
  if (par < 27 || par > 80) {
    return { ok: false, error: "Par should be between 27 and 80." };
  }
  const gir = intOrNull(fd, "gir") ?? 0;
  if (gir < 0 || gir > holes) {
    return { ok: false, error: `Greens in regulation should be between 0 and ${holes}.` };
  }
  const putts = intOrNull(fd, "putts") ?? 0;
  if (putts < 0 || putts > 108) {
    return { ok: false, error: "Putts should be between 0 and 108." };
  }
  const fairwaysTotalRaw = intOrNull(fd, "fairways_total");
  const fairwaysTotal = fairwaysTotalRaw ?? (holes === 9 ? 7 : 14);
  if (fairwaysTotal < 0 || fairwaysTotal > 14) {
    return { ok: false, error: "Fairways in play should be between 0 and 14." };
  }
  const fairwaysHit = intOrNull(fd, "fairways_hit") ?? 0;
  if (fairwaysHit < 0 || fairwaysHit > fairwaysTotal) {
    return { ok: false, error: "Fairways hit cannot be more than fairways in play." };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("rounds").insert({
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
  });
  if (error) return { ok: false, error: error.message };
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
  const { error } = await admin.from("rounds").delete().eq("id", roundId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true };
}
