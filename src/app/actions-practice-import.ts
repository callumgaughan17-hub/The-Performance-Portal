"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import {
  fetchTrackmanActivityReport,
  parseActivityReport,
  parsePracticeCsv,
  parseTrackmanPracticeLink,
  scorePracticeShot,
  type ImportPreview,
  type ImportShot,
  type PracticeSource,
} from "@/lib/practiceImport";

/* ------------------------------------------------------------------ */
/* Practice-session import — paste a Trackman link, or upload a CSV    */
/*                                                                     */
/* Two steps on purpose, like the Combine CSV import: the parsed       */
/* session is shown for confirmation before anything is saved. The     */
/* file is read on the server and never stored — only the confirmed    */
/* session and its shots are.                                          */
/*                                                                     */
/* No notification is sent when a session is imported: none of the     */
/* existing notification kinds fits. The coach sees the sessions on    */
/* /coach/practice instead.                                            */
/* ------------------------------------------------------------------ */

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00`));
}

const SOURCES: PracticeSource[] = ["trackman", "flightscope", "skytrak", "foresight", "other"];

function parseSource(raw: string, fallback: PracticeSource): PracticeSource {
  return (SOURCES as string[]).includes(raw) ? (raw as PracticeSource) : fallback;
}

/** Resolve the pupil an import belongs to: the pupil themselves,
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

export type PracticeImportPreview = {
  ok: boolean;
  error?: string;
  pupilId?: string;
  preview?: ImportPreview;
};

/** Step 1: read a pasted Trackman link or an uploaded CSV and parse
 * it. Nothing is saved — the parsed session comes back for the user
 * to confirm (and to set a target distance per club, when wanted). */
export async function previewPracticeImport(
  _prev: PracticeImportPreview,
  fd: FormData,
): Promise<PracticeImportPreview> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { pupil } = resolved;

  const link = str(fd, "trackman_link");
  const file = fd.get("csv_file");
  const hasFile =
    file != null && typeof file === "object" && "text" in file && (file as File).size > 0;

  if (link) {
    const parsedLink = await parseTrackmanPracticeLink(link);
    if ("error" in parsedLink) return { ok: false, error: parsedLink.error };
    let raw: unknown;
    try {
      raw = await fetchTrackmanActivityReport(parsedLink);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not read that Trackman report." };
    }
    const preview = parseActivityReport(raw, link);
    if ("error" in preview) return { ok: false, error: preview.error };
    return { ok: true, pupilId: pupil.id, preview };
  }

  if (hasFile) {
    const f = file as File;
    if (f.size > 5 * 1024 * 1024) {
      return { ok: false, error: "That file is over 5 MB — a session export should be far smaller. Check you picked the right file." };
    }
    let text: string;
    try {
      text = await f.text();
    } catch {
      return { ok: false, error: "Could not read that file. Try again." };
    }
    const preview = parsePracticeCsv(text, f.name || "session.csv");
    if ("error" in preview) return { ok: false, error: preview.error };
    return { ok: true, pupilId: pupil.id, preview };
  }

  return { ok: false, error: "Paste a Trackman report link or choose a CSV file first." };
}

export type PracticeImportSave = {
  ok: boolean;
  error?: string;
  savedLabel?: string;
};

/** Step 2: save the confirmed import. The session date and source
 * come from the confirm form (defaulting to what the parse found);
 * each club may carry an optional target distance, and shots are
 * scored Combine-style against their club's target — shots without
 * a target are stored unscored. If the shot insert fails, the
 * session row is deleted again, so an import is never half-saved. */
export async function savePracticeImport(
  _prev: PracticeImportSave,
  fd: FormData,
): Promise<PracticeImportSave> {
  const resolved = await resolvePupil(fd);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  const { session, pupil } = resolved;

  const payloadRaw = str(fd, "payload");
  if (!payloadRaw) return { ok: false, error: "Nothing to save — read the session in first." };
  let preview: ImportPreview;
  try {
    preview = JSON.parse(payloadRaw) as ImportPreview;
  } catch {
    return { ok: false, error: "That import could not be read back. Read the session in again." };
  }
  if (!Array.isArray(preview.shots) || !preview.shots.length) {
    return { ok: false, error: "That import has no shots in it." };
  }
  if (preview.shots.length > 5000) {
    return { ok: false, error: "That session has too many shots to import (over 5,000)." };
  }
  const sessionDate = str(fd, "session_date");
  if (!isDate(sessionDate)) {
    return { ok: false, error: "Pick the session date first." };
  }
  if (sessionDate > new Date().toISOString().slice(0, 10)) {
    return { ok: false, error: "That date is in the future — pick today or earlier." };
  }
  const source = parseSource(str(fd, "source"), preview.source);

  // Targets, one per club group, in the preview's club order.
  const targets = new Map<string, number>();
  preview.clubs.forEach((club, i) => {
    const raw = str(fd, `target_${i}`);
    if (raw === "") return;
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 20 && v <= 400) targets.set(club, v);
  });

  const shots: Array<ImportShot & { targetYards: number | null; sg: number | null }> =
    preview.shots.map((s) => {
      const target = targets.get(s.club) ?? null;
      return { ...s, targetYards: target, sg: scorePracticeShot(s, target) };
    });

  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot import a practice session
  // for a pupil (a pupil importing their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { data: sessionRow, error: sessionError } = await admin
    .from("practice_sessions")
    .insert({
      pupil_id: pupil.id,
      coach_id: pupil.coach_id ?? null,
      source,
      source_url: preview.sourceUrl,
      source_filename: preview.sourceFilename,
      session_date: sessionDate,
      clubs: preview.clubs,
      shot_count: shots.length,
      units_source: preview.unitsSource,
    })
    .select("id")
    .single();
  if (sessionError || !sessionRow) {
    // The practice_sessions table does not exist until
    // supabase/schema-practice-import.sql has been run.
    return {
      ok: false,
      error:
        sessionError?.message?.includes("practice_sessions")
          ? "The imported-sessions table is not set up yet — run supabase/schema-practice-import.sql in Supabase, then save again."
          : (sessionError?.message ?? "Could not save that session. Try again."),
    };
  }

  const { error: shotsError } = await admin.from("practice_shots").insert(
    shots.map((s) => ({
      session_id: (sessionRow as { id: number }).id,
      shot_number: s.shotNumber,
      club: s.club,
      ball_speed_mph: s.ballSpeedMph,
      club_speed_mph: s.clubSpeedMph,
      smash: s.smash,
      carry_yds: s.carryYds,
      total_yds: s.totalYds,
      offline_yds: s.offlineYds,
      spin_rpm: s.spinRpm,
      launch_angle: s.launchAngle,
      attack_angle: s.attackAngle,
      club_path: s.clubPath,
      face_angle: s.faceAngle,
      face_to_path: s.faceToPath,
      dynamic_loft: s.dynamicLoft,
      target_yards: s.targetYards,
      sg: s.sg,
      extra: s.extra ?? {},
    })),
  );
  if (shotsError) {
    // Roll the session back: an import is never left half-saved.
    await admin.from("practice_sessions").delete().eq("id", (sessionRow as { id: number }).id);
    return { ok: false, error: shotsError.message ?? "Could not save those shots. Try again." };
  }

  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return {
    ok: true,
    savedLabel: `${sessionDate} — ${shots.length} shots (${preview.clubs.join(", ")})`,
  };
}

/** Delete an imported session (its shots go with it). The pupil
 * themselves, or their coach. */
export async function deletePracticeSession(fd: FormData): Promise<{ ok: boolean; error?: string }> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const raw = String(fd.get("session_id") ?? "").trim();
  const sessionId = Number(raw);
  if (!Number.isFinite(sessionId)) return { ok: false, error: "Pick a session first." };
  const admin = createAdminClient();
  const { data } = await admin
    .from("practice_sessions")
    .select("id, pupil_id")
    .eq("id", sessionId)
    .single();
  if (!data) return { ok: false, error: "That session is not there any more." };
  const pupil = await getScopedPupil((data as { pupil_id: string }).pupil_id, session);
  if (!pupil) return { ok: false, error: "That session is not one of yours." };
  // Coach billing — a frozen coach cannot delete a pupil's session
  // (a pupil deleting their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { error } = await admin.from("practice_sessions").delete().eq("id", sessionId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true };
}

export type SetSessionClubTarget = {
  ok: boolean;
  error?: string;
};

/** Set (or clear) the target for one club's shots in an already
 * imported session, and re-score those shots Combine-style. The
 * target can otherwise only be set on the import preview before
 * saving — this is the post-import equivalent, using the same
 * 20–400 yard rule and the same scratch-benchmark scoring, so the
 * numbers match what the preview would have shown. A blank target
 * clears the target and the SG for that club's shots. The pupil
 * themselves, or their coach. No schema change: target_yards and
 * sg already exist per shot. */
export async function setSessionClubTarget(
  _prev: SetSessionClubTarget,
  fd: FormData,
): Promise<SetSessionClubTarget> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const sessionId = Number(String(fd.get("session_id") ?? "").trim());
  if (!Number.isFinite(sessionId)) return { ok: false, error: "Pick a session first." };
  const club = str(fd, "club");
  if (!club) return { ok: false, error: "Pick a club first." };
  const rawTarget = str(fd, "target_yards");
  let target: number | null = null;
  if (rawTarget !== "") {
    const v = Number(rawTarget);
    if (!Number.isFinite(v) || v < 20 || v > 400) {
      return { ok: false, error: "Target should be between 20 and 400 yards." };
    }
    target = v;
  }
  const admin = createAdminClient();
  const { data: sessionRow } = await admin
    .from("practice_sessions")
    .select("id, pupil_id")
    .eq("id", sessionId)
    .single();
  if (!sessionRow) return { ok: false, error: "That session is not there any more." };
  const pupil = await getScopedPupil((sessionRow as { pupil_id: string }).pupil_id, session);
  if (!pupil) return { ok: false, error: "That session is not one of yours." };
  // Coach billing — a frozen coach cannot retarget a pupil's shots
  // (a pupil retargeting their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { data: shots } = await admin
    .from("practice_shots")
    .select("id, carry_yds, offline_yds")
    .eq("session_id", sessionId)
    .eq("club", club);
  if (!shots || shots.length === 0) {
    return { ok: false, error: `No ${club} shots in that session.` };
  }
  for (const s of shots as {
    id: number;
    carry_yds: number | null;
    offline_yds: number | null;
  }[]) {
    // scorePracticeShot only reads carry/offline — the cast is
    // just the rest of the ImportShot shape it does not use.
    const sg = scorePracticeShot(
      { carryYds: s.carry_yds, offlineYds: s.offline_yds } as ImportShot,
      target,
    );
    const { error } = await admin
      .from("practice_shots")
      .update({ target_yards: target, sg })
      .eq("id", s.id);
    if (error) return { ok: false, error: error.message ?? "Could not save that target. Try again." };
  }
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  return { ok: true };
}
