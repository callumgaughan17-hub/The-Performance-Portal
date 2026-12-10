"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import { canLogRound } from "@/lib/tiers";
import { reconcileHoleFromShots, SHOT_CLUBS } from "@/lib/practice";

/* ------------------------------------------------------------------ */
/* Phase 2 — shot-by-shot rounds (round_shots table)                   */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the form — never the generic     */
/* "Application error" page (the Stage 5 pattern).                   */
/*                                                                     */
/* If the round_shots table does not exist yet (the SQL file has    */
/* not been run), the insert fails with 42P01 — that is caught and   */
/* returned as a plain instruction to run the file, so the code    */
/* push and the SQL run can happen in either order.                  */
/*                                                                     */
/* No notification is sent when shots are added: the coach sees    */
/* them on the Performance page and the practice page.               */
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

export type RoundShotResult = {
  ok: boolean;
  error?: string;
  savedLabel?: string;
};

/** Resolve the pupil a shot belongs to: the pupil themselves,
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

/** The round must exist and belong to the resolved pupil. */
async function resolveRound(
  admin: ReturnType<typeof createAdminClient>,
  roundId: number,
  pupilId: string,
) {
  const { data: round } = await admin
    .from("rounds")
    .select("id, pupil_id, holes")
    .eq("id", roundId)
    .single();
  if (!round || round.pupil_id !== pupilId) return null;
  return round as { id: number; pupil_id: string; holes: number };
}

function missingTableMessage(error: { code?: string; message: string }): string {
  if (error.code === "42P01" || /round_shots/i.test(error.message)) {
    return "Shot logging isn't set up yet — run supabase/schema-round-shots.sql in the Supabase SQL Editor, then try again.";
  }
  return error.message;
}

const START_LIES = ["tee", "fairway", "rough", "sand", "recovery", "green"] as const;

function revalidateShotPaths() {
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/test-area");
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/performance");
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/practice/shots");
  revalidatePath("/coach/practice/shots");
}

/**
 * Add a shot to a hole (or save an edit when shot_id is present).
 * The shot number is worked out server-side — the next number for
 * the hole — so the form never has to count. Hole par and the
 * optional hole length are stored on every shot of the hole, so
 * the hole stays consistent when par is corrected later.
 */
export async function saveRoundShot(
  _prev: RoundShotResult,
  fd: FormData,
): Promise<RoundShotResult> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { session, pupil } = resolved;

  // Shot entry follows the rounds rule: Paid for pupils. A coach
  // logging shots for a Free pupil is refused too, or the tier
  // rule could be bypassed from the coach side.
  if (!canLogRound(pupil)) {
    return { ok: false, error: "Shot-by-shot rounds are a Paid feature — on the Free plan your Combine score still updates, but rounds and shots are not tracked. Upgrade to Paid (£14.99/month) to log rounds." };
  }
  // Coach billing — a frozen coach cannot log a shot for a pupil
  // (a pupil logging their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }

  const roundId = intOrNull(fd, "round_id");
  if (roundId == null || roundId <= 0) {
    return { ok: false, error: "That round was not found." };
  }
  const admin = createAdminClient();
  const round = await resolveRound(admin, roundId, pupil.id);
  if (!round) {
    return { ok: false, error: "That round was not found." };
  }

  const hole = intOrNull(fd, "hole_number");
  if (hole == null || hole < 1 || hole > round.holes) {
    return { ok: false, error: `Pick a hole between 1 and ${round.holes}.` };
  }
  const holeParRaw = intOrNull(fd, "hole_par");
  const holePar = holeParRaw != null && [3, 4, 5].includes(holeParRaw) ? holeParRaw : 4;
  const holeLengthRaw = intOrNull(fd, "hole_length_yards");
  const holeLength =
    holeLengthRaw != null && holeLengthRaw >= 50 && holeLengthRaw <= 700
      ? holeLengthRaw
      : null;

  const club = str(fd, "club");
  if (!club || !(SHOT_CLUBS as readonly string[]).includes(club)) {
    return { ok: false, error: "Pick a club." };
  }
  const startDistance = intOrNull(fd, "start_distance_yards");
  if (startDistance == null || startDistance < 0 || startDistance > 700) {
    return { ok: false, error: "Start distance should be between 0 and 700 yards." };
  }
  const startLie = str(fd, "start_lie");
  if (!(START_LIES as readonly string[]).includes(startLie)) {
    return { ok: false, error: "Pick where the shot started from." };
  }
  const finishDistance = intOrNull(fd, "finish_distance_yards");
  if (finishDistance == null || finishDistance < 0 || finishDistance > 700) {
    return { ok: false, error: "Finish distance should be between 0 and 700 yards." };
  }

  const shotId = intOrNull(fd, "shot_id");

  if (shotId != null && shotId > 0) {
    // Edit: the shot must belong to this round.
    const { data: existing } = await admin
      .from("round_shots")
      .select("id, round_id")
      .eq("id", shotId)
      .single();
    if (!existing || existing.round_id !== roundId) {
      return { ok: false, error: "That shot was not found." };
    }
    const { error } = await admin
      .from("round_shots")
      .update({
        club,
        start_distance_yards: startDistance,
        start_lie: startLie,
        finish_distance_yards: finishDistance,
        hole_par: holePar,
        hole_length_yards: holeLength,
      })
      .eq("id", shotId);
    if (error) return { ok: false, error: missingTableMessage(error) };
    // Keep the hole consistent: same par/length on its other shots.
    await admin
      .from("round_shots")
      .update({ hole_par: holePar, hole_length_yards: holeLength })
      .eq("round_id", roundId)
      .eq("hole_number", hole);
    // Shots are the source of truth for a finished hole — bring
    // the hole row (and the round totals) in line. Best effort:
    // a reconcile failure never fails the shot save.
    try {
      await reconcileHoleFromShots(admin, roundId, hole);
    } catch (e) {
      console.error("hole reconcile failed:", e instanceof Error ? e.message : e);
    }
    revalidateShotPaths();
    return { ok: true, savedLabel: `Hole ${hole} updated` };
  }

  // Add: next shot number for the hole, worked out server-side.
  const { data: siblings } = await admin
    .from("round_shots")
    .select("shot_number")
    .eq("round_id", roundId)
    .eq("hole_number", hole);
  const nextNumber =
    (siblings ?? []).reduce(
      (m: number, s: { shot_number: number | null }) => Math.max(m, s.shot_number ?? 0),
      0,
    ) + 1;
  if (nextNumber > 15) {
    return { ok: false, error: `Hole ${hole} already has 15 shots — that is the limit.` };
  }
  const { error } = await admin.from("round_shots").insert({
    round_id: roundId,
    hole_number: hole,
    shot_number: nextNumber,
    club,
    start_distance_yards: startDistance,
    start_lie: startLie,
    finish_distance_yards: finishDistance,
    hole_par: holePar,
    hole_length_yards: holeLength,
  });
  if (error) return { ok: false, error: missingTableMessage(error) };
  // Keep the hole consistent: same par/length on its earlier shots.
  await admin
    .from("round_shots")
    .update({ hole_par: holePar, hole_length_yards: holeLength })
    .eq("round_id", roundId)
    .eq("hole_number", hole);
  // Shots are the source of truth for a finished hole — bring the
  // hole row (and the round totals) in line. Best effort: a
  // reconcile failure never fails the shot save.
  try {
    await reconcileHoleFromShots(admin, roundId, hole);
  } catch (e) {
    console.error("hole reconcile failed:", e instanceof Error ? e.message : e);
  }
  revalidateShotPaths();
  return { ok: true, savedLabel: `Hole ${hole}, shot ${nextNumber} saved` };
}

/** Delete one shot — the pupil themselves, or their coach. */
export async function deleteRoundShot(fd: FormData): Promise<RoundShotResult> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const shotId = intOrNull(fd, "shot_id");
  if (shotId == null || shotId <= 0) {
    return { ok: false, error: "That shot was not found." };
  }
  const admin = createAdminClient();
  const { data: shot } = await admin
    .from("round_shots")
    .select("id, round_id, hole_number")
    .eq("id", shotId)
    .single();
  if (!shot) return { ok: false, error: "That shot was not found." };
  const { data: round } = await admin
    .from("rounds")
    .select("id, pupil_id")
    .eq("id", shot.round_id)
    .single();
  if (!round) return { ok: false, error: "That shot was not found." };
  const pupil = await getScopedPupil(round.pupil_id, session);
  if (!pupil) return { ok: false, error: "That shot is not yours to delete." };
  // Coach billing — a frozen coach cannot delete a pupil's shot
  // (a pupil deleting their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { error } = await admin.from("round_shots").delete().eq("id", shotId);
  if (error) return { ok: false, error: missingTableMessage(error) };
  // The hole may now be unfinished — its row keeps the last
  // reconciled values (best available) until the shots are
  // finished again. Best effort, as above.
  try {
    await reconcileHoleFromShots(admin, shot.round_id, shot.hole_number);
  } catch (e) {
    console.error("hole reconcile failed:", e instanceof Error ? e.message : e);
  }
  revalidateShotPaths();
  return { ok: true };
}
