"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil, VIDEO_LIMITS } from "@/lib/stage2";
import { createNotification, weekDrillProgress } from "@/lib/notify";
import { maybeIssueCoffeeReward, maybeIssueGoalReward } from "@/lib/rewards";
import { checkinsUsedSinceLesson, drillUsableForTier } from "@/lib/tiers";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import { YARDAGES } from "@/lib/combine";
import {
  PUTTING_TEST_DISTANCES,
  PUTTING_TEST_PUTTS_PER_DISTANCE,
} from "@/lib/strokes-gained";
import { isTestSource, type TestSourceId } from "@/lib/launch-monitor";
import { PRICING } from "@/lib/pricing";
import { mondayOfIso, isoDay, fmtDay } from "@/lib/booking";
import {
  parseTrackmanLink,
  fetchTrackmanReport,
  parseCombineReport,
  scoresJsonFromParsed,
  type ParsedCombine,
} from "@/lib/trackman";
import {
  parseTrackmanCsv,
  scoresJsonFromCsv,
  type ParsedCsvCombine,
} from "@/lib/trackmanCsv";
import {
  checkSessionCell,
  linkSessionResult,
  type GroupSessionKind,
  type SessionCell,
} from "@/lib/group-sessions";

const BUCKET = "swing-videos";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function num(fd: FormData, key: string, fallback = 0): number {
  const v = Number(fd.get(key));
  return Number.isFinite(v) ? v : fallback;
}

function numOrNull(fd: FormData, key: string): number | null {
  const raw = String(fd.get(key) ?? "").trim();
  if (raw === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

/** Test source from a manual form — the form always sends its
 * select value; anything missing or unknown reads as Trackman
 * (all data so far is Trackman). */
function formSource(fd: FormData): TestSourceId {
  const raw = str(fd, "source");
  return isTestSource(raw) ? raw : "trackman";
}

/** Race a database call against a shared deadline so a hung call
 * fails fast with a plain error instead of hanging until the
 * serverless function is killed — the form then just sits on
 * "Saving…" forever with no message (the CSV Combine save in Stage
 * 10 testing: preview worked, the save never answered and nothing
 * was stored). Database work here normally takes under 2 s, so a
 * 10 s shared budget per save is generous; a call that misses it
 * was not going to answer. */
async function withDbTimeout<T>(p: PromiseLike<T>, deadline: number, what: string): Promise<T> {
  const ms = Math.max(0, deadline - Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `Timed out ${what} — the database did not answer. Check your connection and try again.`,
              ),
            ),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    throw new Error("Only coaches can do that. Sign in as a coach first.");
  }
  // Coach billing — a frozen (read-only) coach cannot write. This
  // one check gates every coach-only action in this file that goes
  // through requireCoach (feedback, drills, Combine, putting
  // tests, tidy-up). Founders and paying/trial/grace coaches pass.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) {
    throw new Error(COACH_FROZEN_MESSAGE);
  }
  return session;
}

/**
 * Group-session entry: when a test-entry form carries a
 * session_test_id, the save belongs to that session cell — the
 * coach must own the session, it must still be open, the pupil
 * must be attending, and re-entering updates the linked test row
 * instead of adding a duplicate to the pupil's history. Returns
 * { cell: null } for an ordinary Test Centre save.
 */
async function sessionCellFromForm(
  fd: FormData,
  coachId: string,
  pupilId: string,
  kind: GroupSessionKind,
): Promise<{ cell: SessionCell | null } | { error: string }> {
  const raw = str(fd, "session_test_id");
  if (!raw) return { cell: null };
  const sessionTestId = Number(raw);
  if (!Number.isFinite(sessionTestId)) {
    return { error: "That group session test was not found." };
  }
  return checkSessionCell(
    createAdminClient(),
    coachId,
    sessionTestId,
    pupilId,
    kind,
  );
}

/** Save a Combine row, honouring a group-session cell when one is
 * present: update the linked row on re-entry, otherwise insert
 * and link. The group_session_id tag is only written for session
 * saves, so ordinary saves keep working before
 * schema-group-sessions.sql has run. */
async function saveCombineRow(
  admin: ReturnType<typeof createAdminClient>,
  cell: SessionCell | null,
  pupilId: string,
  row: Record<string, unknown>,
): Promise<{ error: string } | { ok: true }> {
  if (cell?.existing?.combine_id != null) {
    const { error } = await admin
      .from("combines")
      .update({ ...row, group_session_id: cell.session.id })
      .eq("id", cell.existing.combine_id)
      .eq("pupil_id", pupilId);
    if (error) return { error: error.message };
    return linkSessionResult(admin, cell, pupilId, {
      combineId: cell.existing.combine_id,
    });
  }
  const payload = cell ? { ...row, group_session_id: cell.session.id } : row;
  const { data, error } = await admin
    .from("combines")
    .insert(payload)
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "Save failed." };
  if (cell) {
    return linkSessionResult(admin, cell, pupilId, {
      combineId: data.id as number,
    });
  }
  return { ok: true };
}

/** Putting-test twin of saveCombineRow. */
async function savePuttingRow(
  admin: ReturnType<typeof createAdminClient>,
  cell: SessionCell | null,
  pupilId: string,
  row: Record<string, unknown>,
): Promise<{ error: string } | { ok: true }> {
  if (cell?.existing?.putting_test_id != null) {
    const { error } = await admin
      .from("putting_tests")
      .update({ ...row, group_session_id: cell.session.id })
      .eq("id", cell.existing.putting_test_id)
      .eq("pupil_id", pupilId);
    if (error) return { error: error.message };
    return linkSessionResult(admin, cell, pupilId, {
      puttingTestId: cell.existing.putting_test_id,
    });
  }
  const payload = cell ? { ...row, group_session_id: cell.session.id } : row;
  const { data, error } = await admin
    .from("putting_tests")
    .insert(payload)
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "Save failed." };
  if (cell) {
    return linkSessionResult(admin, cell, pupilId, {
      puttingTestId: data.id as number,
    });
  }
  return { ok: true };
}

function revalidateTestPaths(cell: SessionCell | null) {
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/test-area");
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/performance");
  if (cell) {
    revalidatePath("/coach/group-sessions");
    revalidatePath(`/coach/group-sessions/${cell.session.id}`);
  }
}

/* ------------------------------------------------------------------ */
/* Swings / video                                                      */
/* ------------------------------------------------------------------ */

/**
 * Step 1 of pupil upload: check the 30s / 25MB limits and mint a
 * signed upload URL. The browser uploads the file straight to
 * Supabase Storage, then calls recordSwing (step 2). Compression
 * happens in the browser before this step (Stage 5, see
 * compressVideoFile in src/lib/video.ts) — the file that arrives
 * here is already the compressed one when the device allowed it.
 * Server-side transcoding would need an ffmpeg service; see
 * supabase/functions/compress-swing/NOTES.md for why there is no
 * Edge Function for it.
 */
export async function getSwingUploadUrl(input: {
  fileName: string;
  mime: string;
  sizeBytes: number;
  seconds: number | null;
  kind?: "lesson" | "checkin";
}): Promise<{ token: string; path: string; signedUrl: string }> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    throw new Error("Only pupils upload swings. Sign in as a pupil first.");
  }
  if (input.sizeBytes > VIDEO_LIMITS.maxBytes) {
    throw new Error(
      `That video is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
    );
  }
  if (input.seconds != null && input.seconds > VIDEO_LIMITS.maxSeconds) {
    throw new Error(
      `That video is ${Math.round(input.seconds)} seconds — the limit is 30 seconds. Trim it and try again.`,
    );
  }
  if (!input.mime.startsWith("video/")) {
    throw new Error("That file is not a video. Choose a video file (MP4 or MOV).");
  }
  const pupil = session.profile;
  // Stage 9 — check the tier rule BEFORE the file uploads, so a
  // refused check-in never leaves an orphan video in storage.
  // recordSwing re-checks (step 2 can be called directly).
  if (input.kind === "checkin") {
    await assertCheckinAllowed(createAdminClient(), pupil);
  }
  const safeName = input.fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "swing.mp4";
  // Standalone players have no coach id: their videos live under
  // "standalone/<pupil_id>/..." instead of "<coach_id>/<pupil_id>/...".
  const path = pupil.coach_id
    ? `${pupil.coach_id}/${pupil.id}/${Date.now()}-${safeName}`
    : `standalone/${pupil.id}/${Date.now()}-${safeName}`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not start the upload. Try again.");
  return { token: data.token, path: data.path, signedUrl: data.signedUrl };
}

/** Stage 9 — check-in gate (src/lib/tiers.ts rule, ported from the
 * Muse prototype). Free pupils get no check-ins between lessons;
 * Paid pupils get 3 since their most recent booked lesson. Lesson
 * swings are always allowed and never counted. Throws the plain
 * message the upload form shows. */
async function assertCheckinAllowed(
  admin: ReturnType<typeof createAdminClient>,
  pupil: { id: string; pupil_tier: "free" | "paid" },
): Promise<void> {
  if (pupil.pupil_tier === "free") {
    throw new Error(
      "On the Free plan, swings are added at a booked lesson only — there are no between-lesson check-ins. " +
        "Upgrade to Paid (£14.99/month) for 3 check-ins between lessons.",
    );
  }
  let used: number;
  try {
    used = await checkinsUsedSinceLesson(admin, pupil.id);
  } catch {
    throw new Error("Could not check how many check-ins you have used — try again.");
  }
  const limit = PRICING.pupil.paid.videoCheckInsBetweenLessons;
  if (used >= limit) {
    throw new Error(
      `You have used all ${limit} check-ins since your last booked lesson — the next ${limit} open up after your next lesson.`,
    );
  }
}

/** Step 2 of pupil upload: record the swing row after the file is in storage. */
export async function recordSwing(fd: FormData) {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    throw new Error("Only pupils upload swings. Sign in as a pupil first.");
  }
  const pupil = session.profile;
  // No coach needed: the swing row saves with coach_id null (the
  // column is nullable once schema-standalone-players.sql has run).
  const videoPath = str(fd, "video_path");
  const title = str(fd, "title") || "Swing";
  const club = str(fd, "club");
  const viewType = str(fd, "view_type") || "Face-on";
  const kind = str(fd, "kind") === "checkin" ? "checkin" : "lesson";
  const sizeBytes = numOrNull(fd, "video_size_bytes");
  const seconds = numOrNull(fd, "video_seconds");
  if (sizeBytes != null && sizeBytes > VIDEO_LIMITS.maxBytes) {
    throw new Error("That video is over the 25 MB limit.");
  }
  if (seconds != null && seconds > VIDEO_LIMITS.maxSeconds) {
    throw new Error("That video is over the 30 second limit.");
  }

  const admin = createAdminClient();
  // Stage 9 — re-check the check-in gate here too: step 2 can be
  // called directly, bypassing the upload form. A refused check-in
  // deletes the file that just landed, so it never orphans.
  if (kind === "checkin") {
    try {
      await assertCheckinAllowed(admin, pupil);
    } catch (e) {
      if (videoPath) {
        await admin.storage.from(BUCKET).remove([videoPath]);
      }
      throw e;
    }
  }
  // Stage 5 — server-side check on the file that actually landed in
  // storage (shared with recordCoachSwing — see assertStoredVideoOk).
  if (videoPath) await assertStoredVideoOk(admin, videoPath);

  // The new swing becomes the protected "latest" one; older swings
  // lose protection unless they have feedback, annotations or a
  // voice-over (all three keep a swing safe from the tidy-up).
  await admin
    .from("swings")
    .update({ is_protected: false })
    .eq("pupil_id", pupil.id)
    .eq("feedback", "")
    .eq("annotation_json", "{}")
    .eq("voiceover_json", "{}");
  const { error } = await admin.from("swings").insert({
    pupil_id: pupil.id,
    coach_id: pupil.coach_id,
    title,
    club,
    view_type: viewType,
    kind,
    status: "awaiting",
    feedback: "",
    video_path: videoPath || null,
    video_mime: str(fd, "video_mime") || null,
    video_size_bytes: sizeBytes,
    video_seconds: seconds,
    annotation_json: "{}",
    is_protected: true,
    video_removed: false,
  });
  if (error) throw new Error(error.message);
  // Swing uploaded: tell the coach. Only pupils can call this
  // action, so no role check is needed. Best-effort: the swing
  // already saved, so a notification failure must never undo it.
  // No coach → nobody to tell (a standalone player's upload
  // notifies no one).
  if (pupil.coach_id) {
    try {
      const pupilName = pupil.full_name ?? pupil.email;
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "swing_uploaded",
        title: `${pupilName} uploaded a swing`,
        body: `${title}${club ? ` · ${club}` : ""} · ${viewType}${kind === "checkin" ? " · video check-in" : ""}.`,
      });
    } catch (e) {
      console.error(
        "swing_uploaded notification failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }
  revalidatePath("/pupil/swings");
  revalidatePath("/coach/swings");
}

/**
 * Server-side check on a swing file that landed in storage. The
 * browser uploads straight to Storage, so the size in the form is
 * only what the client claims: here the server reads the object's
 * real size from Storage metadata and refuses anything over 25 MB
 * (deleting the file), or a record for an upload that never
 * arrived. If the Storage lookup itself fails, the upload is
 * allowed through rather than breaking every upload on a transient
 * error — the failure is logged. Duration cannot be checked this
 * way (Storage metadata carries no duration); a client that lies
 * about seconds is bounded by the 25 MB cap, and true duration
 * verification needs server-side transcoding (see
 * supabase/functions/compress-swing/NOTES.md).
 */
async function assertStoredVideoOk(
  admin: ReturnType<typeof createAdminClient>,
  videoPath: string,
): Promise<void> {
  const slash = videoPath.lastIndexOf("/");
  const folder = slash >= 0 ? videoPath.slice(0, slash) : "";
  const fileName = slash >= 0 ? videoPath.slice(slash + 1) : videoPath;
  try {
    const { data: listed, error: listError } = await admin.storage
      .from(BUCKET)
      .list(folder, { search: fileName, limit: 10 });
    if (listError) {
      console.error("swing storage check failed:", listError.message);
    } else {
      const found = (listed ?? []).find(
        (o: { name: string; metadata?: { size?: number } | null }) =>
          o.name === fileName,
      );
      if (!found) {
        throw new Error("That upload did not finish — try uploading the video again.");
      }
      const realBytes = found.metadata?.size;
      if (typeof realBytes === "number" && realBytes > VIDEO_LIMITS.maxBytes) {
        await admin.storage.from(BUCKET).remove([videoPath]);
        throw new Error("That video is over the 25 MB limit.");
      }
    }
  } catch (e) {
    if (e instanceof Error && /did not finish|over the 25 MB/.test(e.message)) throw e;
    console.error("swing storage check failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * Coach uploads a swing video to a pupil's profile (e.g. filmed
 * during a lesson, added afterwards). Step 1: scope-check the
 * pupil (own pupils only), check the 30s / 25MB limits and mint a
 * signed upload URL under the same "<coach_id>/<pupil_id>/..."
 * path convention as pupil uploads. No tier or check-in gate: a
 * coach-added lesson video never counts against the pupil's
 * between-lesson check-in allowance and works for Free pupils.
 */
export async function getCoachSwingUploadUrl(input: {
  pupilId: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  seconds: number | null;
}): Promise<{ token: string; path: string; signedUrl: string }> {
  const session = await requireCoach();
  const pupil = await getScopedPupil(input.pupilId, session);
  if (!pupil) {
    throw new Error("That pupil is not one of yours.");
  }
  if (input.sizeBytes > VIDEO_LIMITS.maxBytes) {
    throw new Error(
      `That video is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
    );
  }
  if (input.seconds != null && input.seconds > VIDEO_LIMITS.maxSeconds) {
    throw new Error(
      `That video is ${Math.round(input.seconds)} seconds — the limit is 30 seconds. Trim it and try again.`,
    );
  }
  if (!input.mime.startsWith("video/")) {
    throw new Error("That file is not a video. Choose a video file (MP4 or MOV).");
  }
  const safeName = input.fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "swing.mp4";
  const path = `${session.userId}/${pupil.id}/${Date.now()}-${safeName}`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not start the upload. Try again.");
  return { token: data.token, path: data.path, signedUrl: data.signedUrl };
}

/**
 * Step 2 of coach upload: record the swing row on the pupil's
 * profile after the file is in storage. kind is always "lesson"
 * (never a check-in, so the allowance is untouched). An optional
 * note from the coach lands in the feedback field and marks the
 * swing reviewed; without one it waits in the coach's swings list
 * like any swing awaiting feedback, ready to annotate. The video
 * is protected from the 6-month tidy-up, like a feedback video,
 * and the pupil's other swings keep whatever protection they had.
 */
export async function recordCoachSwing(fd: FormData) {
  const session = await requireCoach();
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) {
    throw new Error("That pupil is not one of yours.");
  }
  const videoPath = str(fd, "video_path");
  const title = str(fd, "title") || "Swing";
  const club = str(fd, "club");
  const viewType = str(fd, "view_type") || "Face-on";
  const note = str(fd, "note");
  const sizeBytes = numOrNull(fd, "video_size_bytes");
  const seconds = numOrNull(fd, "video_seconds");
  if (sizeBytes != null && sizeBytes > VIDEO_LIMITS.maxBytes) {
    throw new Error("That video is over the 25 MB limit.");
  }
  if (seconds != null && seconds > VIDEO_LIMITS.maxSeconds) {
    throw new Error("That video is over the 30 second limit.");
  }
  // Only paths minted for this coach + pupil are accepted, so a
  // swing can never be pointed at someone else's video.
  if (!videoPath.startsWith(`${session.userId}/${pupil.id}/`)) {
    throw new Error("That upload did not finish — try uploading the video again.");
  }
  const admin = createAdminClient();
  await assertStoredVideoOk(admin, videoPath);
  const row = {
    pupil_id: pupil.id,
    coach_id: session.userId,
    title,
    club,
    view_type: viewType,
    kind: "lesson",
    status: note ? "reviewed" : "awaiting",
    feedback: note,
    video_path: videoPath,
    video_mime: str(fd, "video_mime") || null,
    video_size_bytes: sizeBytes,
    video_seconds: seconds,
    annotation_json: "{}",
    is_protected: true,
    video_removed: false,
  };
  // uploaded_by lands with schema-coach-swing-upload.sql. Until it
  // has run, retry without the column so the upload still works —
  // the "From your coach" label appears once the column exists.
  let { error } = await admin.from("swings").insert({ ...row, uploaded_by: "coach" });
  if (error && /uploaded_by/.test(error.message)) {
    ({ error } = await admin.from("swings").insert(row));
  }
  if (error) throw new Error(error.message);
  // Tell the pupil. Reuses the feedback_ready kind: it emails,
  // pushes to /pupil/swings and reads correctly in the inbox; a
  // dedicated kind would need a notifications constraint rewrite
  // for no behavioural difference. Best-effort — the swing saved.
  try {
    const coachName = session.profile.full_name ?? "Your coach";
    await createNotification({
      coachId: session.userId,
      pupilId: pupil.id,
      recipientRole: "pupil",
      kind: "feedback_ready",
      title: "Your coach added a swing video",
      body: `${coachName} added "${title}"${club ? ` · ${club}` : ""} to your swings. Open My swings to watch it.`,
    });
  } catch (e) {
    console.error(
      "coach swing notification failed:",
      e instanceof Error ? e.message : e,
    );
  }
  revalidatePath("/pupil/swings");
  revalidatePath("/coach/swings");
  revalidatePath(`/coach/pupil/${pupil.id}`);
}

/** Coach leaves feedback on a swing — marks it reviewed and protected.
 * Returns { ok: true } on success; validation failures return
 * { ok: false, error } instead of throwing, so the form can show a
 * plain message (the Stage 6 pattern). Only missing auth /
 * not-your-pupil still throw. */
export async function giveFeedback(
  _prev: { ok: boolean; error?: string },
  fd: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const session = await requireCoach();
  const swingId = Number(fd.get("swing_id"));
  const feedback = str(fd, "feedback");
  if (!feedback) return { ok: false, error: "Write the feedback first." };
  const admin = createAdminClient();
  const { data: swing } = await admin
    .from("swings")
    .select("id, pupil_id, coach_id")
    .eq("id", swingId)
    .single();
  if (!swing || swing.coach_id !== session.userId) {
    throw new Error("That swing is not one of your pupils'.");
  }
  const { error } = await admin
    .from("swings")
    .update({ feedback, status: "reviewed", is_protected: true })
    .eq("id", swingId);
  if (error) throw new Error(error.message);
  // Stage 4: tell the pupil their feedback is ready (in-app + email
  // when Resend is configured). Best-effort — the feedback itself
  // already saved, so a notification failure must never undo it.
  // The notification is addressed to the PUPIL (recipientRole
  // "pupil"), so it lands in the pupil's Inbox and on the pupil
  // dashboard badge — never in the coach's Inbox. That is by design:
  // the coach already knows they left the feedback, so a coach
  // inbox with no feedback_ready row is not a bug.
  try {
    // Stage 11 — the body used to name the PUPIL ("<pupil> has left
    // feedback on your swing"), which read as if the pupil had left
    // feedback on their own swing. It is the coach leaving it.
    const coachName = session.profile.full_name ?? "Your coach";
    await createNotification({
      coachId: swing.coach_id,
      pupilId: swing.pupil_id,
      recipientRole: "pupil",
      kind: "feedback_ready",
      title: "Feedback on your swing is ready",
      body: `${coachName} has left feedback on your swing. Open Swings to read it and watch the video again.`,
    });
  } catch (e) {
    console.error("feedback_ready notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach/swings");
  revalidatePath("/pupil/swings");
  return { ok: true };
}

/**
 * 6-month tidy-up (coach button on /coach/swings): deletes the video
 * files of unprotected swings older than 6 months, and marks them
 * video_removed. The swing row, title and feedback are kept. The
 * latest swing, any swing with feedback, and any annotated swing are
 * protected and never touched.
 */
export async function cleanupOldVideos(): Promise<void> {
  const session = await requireCoach();
  const admin = createAdminClient();
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - PRICING.videoStorage.deleteAfterMonths);
  const { data: old } = await admin
    .from("swings")
    .select("id, video_path")
    .eq("coach_id", session.userId)
    .eq("is_protected", false)
    .eq("video_removed", false)
    .lt("created_at", cutoff.toISOString())
    .not("video_path", "is", null);
  if (!old?.length) return;
  const paths = old.map((s: { video_path: string }) => s.video_path);
  await admin.storage.from(BUCKET).remove(paths);
  await admin
    .from("swings")
    .update({ video_removed: true, video_path: null })
    .in("id", old.map((s: { id: number }) => s.id));
  revalidatePath("/coach/swings");
}

/* ------------------------------------------------------------------ */
/* Drills                                                              */
/* ------------------------------------------------------------------ */

/** Coach adds a drill to the library (shared, or their own).
 * video_path is optional — set by the demo-video picker in the
 * form, which uploads the file first and hands back the storage
 * path. Only paths minted for this coach are accepted, so a drill
 * can never be pointed at someone else's video. */
export async function addDrill(fd: FormData) {
  const session = await requireCoach();
  const title = str(fd, "title");
  if (!title) throw new Error("Give the drill a title first.");
  const videoPath = str(fd, "video_path") || null;
  if (videoPath && !videoPath.startsWith(`drills/${session.userId}/`)) {
    throw new Error("That video was not uploaded for your drills.");
  }
  const admin = createAdminClient();
  const { error } = await admin.from("drills").insert({
    title,
    category: str(fd, "category") || "General",
    description: str(fd, "description"),
    reps: str(fd, "reps"),
    focus_area: str(fd, "focus_area"),
    is_basic: false,
    coach_id: session.userId,
    video_path: videoPath,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/practice");
}

/**
 * Step 1 of a drill demo-video upload: check the same 30s / 25MB
 * limits as swings and mint a signed upload URL. The browser
 * uploads the file straight to Supabase Storage, then calls
 * setDrillVideo (step 2). Videos live under "drills/<coach_id>/..."
 * in the swing-videos bucket, away from swing paths so the
 * 6-month swing tidy-up never touches them.
 */
export async function getDrillVideoUploadUrl(input: {
  fileName: string;
  mime: string;
  sizeBytes: number;
  seconds: number | null;
}): Promise<{ token: string; path: string; signedUrl: string }> {
  const session = await requireCoach();
  if (input.sizeBytes > VIDEO_LIMITS.maxBytes) {
    throw new Error(
      `That video is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 25 MB. Trim it to 30 seconds or less and try again.`,
    );
  }
  if (input.seconds != null && input.seconds > VIDEO_LIMITS.maxSeconds) {
    throw new Error(
      `That video is ${Math.round(input.seconds)} seconds — the limit is 30 seconds. Trim it and try again.`,
    );
  }
  if (!input.mime.startsWith("video/")) {
    throw new Error("That file is not a video. Choose a video file (MP4 or MOV).");
  }
  const safeName = input.fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "drill.mp4";
  const path = `drills/${session.userId}/${Date.now()}-${safeName}`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not start the upload. Try again.");
  return { token: data.token, path: data.path, signedUrl: data.signedUrl };
}

/**
 * Step 2: attach an uploaded demo video to a drill. A coach may
 * attach to their own drills or to shared library drills
 * (coach_id null) — but never to another coach's drill. Replacing
 * a video deletes the old file from storage.
 */
export async function setDrillVideo(drillId: number, videoPath: string) {
  const session = await requireCoach();
  if (!videoPath.startsWith(`drills/${session.userId}/`)) {
    throw new Error("That video was not uploaded for your drills.");
  }
  const admin = createAdminClient();
  const { data: drill, error: loadError } = await admin
    .from("drills")
    .select("id, coach_id, video_path")
    .eq("id", drillId)
    .single();
  if (loadError || !drill) throw new Error("That drill no longer exists.");
  if (drill.coach_id && drill.coach_id !== session.userId) {
    throw new Error("Only the coach who created a drill can change its video.");
  }
  if (drill.video_path && drill.video_path !== videoPath) {
    await admin.storage.from(BUCKET).remove([drill.video_path]);
  }
  const { error } = await admin
    .from("drills")
    .update({ video_path: videoPath })
    .eq("id", drillId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/practice");
}

/** Remove a drill's demo video (same ownership rule as setDrillVideo). */
export async function removeDrillVideo(fd: FormData) {
  const session = await requireCoach();
  const drillId = Number(fd.get("drill_id"));
  if (!Number.isFinite(drillId)) throw new Error("No drill selected.");
  const admin = createAdminClient();
  const { data: drill, error: loadError } = await admin
    .from("drills")
    .select("id, coach_id, video_path")
    .eq("id", drillId)
    .single();
  if (loadError || !drill) throw new Error("That drill no longer exists.");
  if (drill.coach_id && drill.coach_id !== session.userId) {
    throw new Error("Only the coach who created a drill can change its video.");
  }
  if (drill.video_path) {
    await admin.storage.from(BUCKET).remove([drill.video_path]);
  }
  const { error } = await admin
    .from("drills")
    .update({ video_path: null })
    .eq("id", drillId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/practice");
}

/**
 * Coach assigns a drill to one of their pupils for this week.
 * Free-tier pupils can only be assigned the 5 basic drills —
 * the full library is a Paid feature (see src/lib/pricing.ts).
 * Tier gating for the rest (check-ins, Combine history) lands in
 * Stage 9; this is the same rule the Muse prototype enforces.
 */
export async function assignDrill(
  _prev: { ok: boolean; error?: string },
  fd: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const session = await requireCoach();
  const pupilId = str(fd, "pupil_id");
  const drillId = Number(fd.get("drill_id"));
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) throw new Error("That pupil is not one of yours.");
  const admin = createAdminClient();
  const { data: drill } = await admin
    .from("drills")
    .select("id, title, is_basic")
    .eq("id", drillId)
    .single();
  if (!drill) return { ok: false, error: "That drill was not found." };
  if (pupil.pupil_tier === "free" && !drill.is_basic) {
    return {
      ok: false,
      error: `${pupil.full_name ?? pupil.email} is on the Free plan — only the 5 basic drills can be assigned. Paid (£14.99/month) unlocks the full library.`,
    };
  }
  const { error } = await admin.from("drill_assignments").upsert(
    {
      pupil_id: pupil.id,
      drill_id: drill.id,
      completed: false,
      week_label: "This week",
      assigned_by: session.userId,
    },
    { onConflict: "pupil_id,drill_id,week_label" },
  );
  if (error) throw new Error(error.message);
  // Stage 4: tell the pupil a drill is due this week (in-app + email
  // when Resend is configured). Best-effort — the assignment already
  // saved, so a notification failure must never undo it. Addressed
  // to the PUPIL, so it lands in the pupil's Inbox, never the
  // coach's (see giveFeedback above).
  try {
    const coachName = session.profile.full_name ?? "Your coach";
    await createNotification({
      coachId: session.userId,
      pupilId: pupil.id,
      recipientRole: "pupil",
      kind: "drill_assigned",
      title: `New drill for this week: ${drill.title}`,
      body: `${coachName} set you "${drill.title}" for this week. Open Drills to see the instructions and tick it off when it is done.`,
    });
  } catch (e) {
    console.error("drill_assigned notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach/practice");
  revalidatePath("/pupil/practice");
  return { ok: true };
}

/** Pupil (or their coach) ticks a drill off for the week. */
export async function toggleAssignment(fd: FormData) {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const assignmentId = Number(fd.get("assignment_id"));
  const completed = fd.get("completed") === "on";
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot tick drills off for a
  // pupil (a pupil ticking their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    throw new Error(COACH_FROZEN_MESSAGE);
  }
  const { data: row } = await admin
    .from("drill_assignments")
    .select("id, pupil_id, drill_id, completed, drills(is_basic, title)")
    .eq("id", assignmentId)
    .single();
  if (!row) throw new Error("That assignment was not found.");
  const pupil = await getScopedPupil(row.pupil_id, session);
  if (!pupil) throw new Error("That assignment is not yours.");
  // Stage 9 — a Free pupil cannot tick off (or use) a non-basic
  // drill, even one assigned while they were Paid. assignDrill
  // already refuses assigning non-basic drills to Free pupils; this
  // closes the hole where the assignment already exists.
  const drill = (row as { drills: { is_basic: boolean; title: string } | null }).drills;
  if (drill && !drillUsableForTier(drill.is_basic, pupil)) {
    throw new Error(
      `"${drill.title}" is a Paid drill — on the Free plan only the 5 basic drills can be done. Upgrade to Paid (£14.99/month) to unlock the full library.`,
    );
  }
  const { error } = await admin
    .from("drill_assignments")
    .update({ completed })
    .eq("id", assignmentId);
  if (error) throw new Error(error.message);
  // Stage 7: ticking off the last drill set for the week earns the
  // free-coffee voucher (Paid pupils only, once per week). Best
  // effort — the tick already saved, so a reward failure must
  // never undo it.
  if (completed) {
    try {
      await maybeIssueCoffeeReward(admin, pupil);
    } catch (e) {
      console.error("coffee reward check failed:", e instanceof Error ? e.message : e);
    }
  }
  // Drill completed: tell the coach — but only when the pupil did
  // it themselves (a coach ticking it off for them already knows)
  // and only on a fresh tick, not a re-save of an already-done
  // drill. Best-effort, like the reward check above: the tick
  // already saved, so a notification failure must never undo it.
  const wasCompleted =
    (row as { completed?: boolean | null }).completed === true;
  // No coach → nobody to tell (a standalone player's tick-off
  // notifies no one; the reward check above already no-ops).
  if (completed && !wasCompleted && session.userId === row.pupil_id && pupil.coach_id) {
    try {
      const pupilName = pupil.full_name ?? pupil.email;
      const drillTitle =
        (drill as { title?: string } | null)?.title ?? "a drill";
      const progress = await weekDrillProgress(
        admin,
        pupil.id,
        (row as { drill_id: number }).drill_id,
      );
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "drill_completed",
        title: `${pupilName} completed ${drillTitle}`,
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
  revalidatePath("/pupil/practice");
  revalidatePath("/coach/practice");
  revalidatePath(`/coach/pupil/${pupil.id}`);
  revalidatePath("/coach");
}

/**
 * Coach-less pupils get the 5 shared basic drills to tick off each
 * week. A coach sets drills for their pupils (assignDrill); a
 * standalone player has nobody to set them, so this lazily creates
 * one assignment row per shared basic drill (coach_id null,
 * is_basic) with assigned_by null — the column is nullable. Rows
 * are refreshed each Monday (created_at + completed reset) so the
 * drills keep showing in "This week" and on the dashboard Drills
 * card, which both read assignments by created_at >= Monday.
 * Idempotent and safe to call on every dashboard / practice load;
 * pupils with a coach return immediately. Callers wrap it in
 * try/catch so a failure never breaks the page.
 */
export async function ensureBasicDrillAssignments(): Promise<void> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") return;
  const pupil = session.profile;
  if (pupil.coach_id) return;
  const admin = createAdminClient();
  const { data: basics } = await admin
    .from("drills")
    .select("id")
    .is("coach_id", null)
    .eq("is_basic", true)
    .order("id", { ascending: true });
  if (!basics || basics.length === 0) return;
  const monday = mondayOfIso(isoDay(new Date()));
  const { data: existing } = await admin
    .from("drill_assignments")
    .select("id, drill_id, created_at")
    .eq("pupil_id", pupil.id)
    .in(
      "drill_id",
      (basics as { id: number }[]).map((d) => d.id),
    );
  const nowIso = new Date().toISOString();
  for (const d of basics as { id: number }[]) {
    const row = (existing ?? []).find(
      (r: { drill_id: number }) => r.drill_id === d.id,
    ) as { id: number; created_at: string | null } | undefined;
    if (!row) {
      // ignoreDuplicates: the dashboard and the practice page both
      // call this, so two loads can race on the same insert.
      await admin.from("drill_assignments").upsert(
        {
          pupil_id: pupil.id,
          drill_id: d.id,
          completed: false,
          week_label: "This week",
          assigned_by: null,
        },
        { onConflict: "pupil_id,drill_id,week_label", ignoreDuplicates: true },
      );
    } else if ((row.created_at ?? "").slice(0, 10) < monday) {
      // New week: fresh set, unticked.
      await admin
        .from("drill_assignments")
        .update({ created_at: nowIso, completed: false })
        .eq("id", row.id);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Combine + Targets & Goals                                           */
/* ------------------------------------------------------------------ */

/** Coach records a Trackman Combine test for one of their pupils.
 * Inside a group session (session_test_id in the form) the result
 * lands in that session cell and the coach goes back to the
 * session grid; re-entering updates the same test row. */
export async function addCombine(fd: FormData) {
  const session = await requireCoach();
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) throw new Error("That pupil is not one of yours.");
  const checked = await sessionCellFromForm(
    fd,
    session.userId,
    pupil.id,
    "combine",
  );
  if ("error" in checked) throw new Error(checked.error);
  const cell = checked.cell;
  const testDate = str(fd, "test_date");
  const totalScore = num(fd, "total_score");
  if (!testDate) throw new Error("Enter the test date.");
  if (!totalScore) throw new Error("Enter the total test score.");
  const source = formSource(fd);
  const scores: Record<string, number> = {};
  for (const y of YARDAGES) {
    const v = numOrNull(fd, `yard_${y}`);
    if (v != null) scores[y] = v;
  }
  const admin = createAdminClient();
  const saved = await saveCombineRow(admin, cell, pupil.id, {
    pupil_id: pupil.id,
    coach_id: session.userId,
    test_date: testDate,
    total_score: totalScore,
    source,
    scores_json: scores,
    drive_distance: num(fd, "drive_distance"),
    drive_offline: num(fd, "drive_offline"),
    sg_driving: num(fd, "sg_driving"),
    sg_approach_long: num(fd, "sg_approach_long"),
    sg_approach_short: num(fd, "sg_approach_short"),
    sg_short_game: num(fd, "sg_short_game"),
    sg_putting: numOrNull(fd, "sg_putting"),
  });
  if ("error" in saved) throw new Error(saved.error);
  revalidateTestPaths(cell);
  if (cell) redirect(`/coach/group-sessions/${cell.session.id}`);
}

/* ------------------------------------------------------------------ */
/* Putting test — foot by foot (5 putts at 3/5/8/10/15/20 ft).       */
/* Makes are stored per distance; the SG figures are computed from   */
/* them (puttingTestSG), never stored. Coach form posts here          */
/* directly (like addCombine, above); the pupil form uses the        */
/* result-object action below (like saveManualCombineAsPupil).       */
/* ------------------------------------------------------------------ */

/** Makes per distance from a form — every distance required,
 *  whole putts 0–5. Returns the makes map or an error message. */
function puttingMakes(fd: FormData): { makes: Record<string, number> } | { error: string } {
  const makes: Record<string, number> = {};
  for (const d of PUTTING_TEST_DISTANCES) {
    const raw = str(fd, `makes_${d}`);
    if (raw === "") return { error: `Enter the makes at ${d}ft — 0 counts.` };
    const v = Number(raw);
    if (!Number.isInteger(v) || v < 0 || v > PUTTING_TEST_PUTTS_PER_DISTANCE) {
      return { error: `Makes at ${d}ft should be a whole number between 0 and 5.` };
    }
    makes[String(d)] = v;
  }
  return { makes };
}

export async function addPuttingTest(fd: FormData) {
  const session = await requireCoach();
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) throw new Error("That pupil is not one of yours.");
  const checked = await sessionCellFromForm(
    fd,
    session.userId,
    pupil.id,
    "putting",
  );
  if ("error" in checked) throw new Error(checked.error);
  const cell = checked.cell;
  const testDate = str(fd, "test_date");
  if (!testDate) throw new Error("Enter the test date.");
  const parsed = puttingMakes(fd);
  if ("error" in parsed) throw new Error(parsed.error);
  const admin = createAdminClient();
  const saved = await savePuttingRow(admin, cell, pupil.id, {
    pupil_id: pupil.id,
    coach_id: session.userId,
    test_date: testDate,
    makes_json: parsed.makes,
  });
  if ("error" in saved) throw new Error(saved.error);
  revalidateTestPaths(cell);
  if (cell) redirect(`/coach/group-sessions/${cell.session.id}`);
}

export type PuttingTestSave = {
  ok: boolean;
  error?: string;
  savedDate?: string;
};

export async function savePuttingTestAsPupil(
  _prev: PuttingTestSave,
  fd: FormData,
): Promise<PuttingTestSave> {
  // 10 s for all database work in this save — see withDbTimeout.
  const deadline = Date.now() + 10_000;
  let session: Awaited<ReturnType<typeof getSessionProfile>>;
  let pupil: Awaited<ReturnType<typeof getScopedPupil>>;
  try {
    session = await withDbTimeout(getSessionProfile(), deadline, "checking your sign-in");
    if (!session) return { ok: false, error: "Sign in first." };
    if (session.profile.role !== "pupil") {
      return { ok: false, error: "Only pupils can add a putting test by hand. Sign in as a pupil first." };
    }
    pupil = await withDbTimeout(
      getScopedPupil(session.userId, session),
      deadline,
      "finding your pupil record",
    );
    if (!pupil) return { ok: false, error: "That pupil record was not found. Sign in again." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  const testDate = str(fd, "test_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(testDate)) {
    return { ok: false, error: "Enter the test date." };
  }
  const parsed = puttingMakes(fd);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  // No coach needed: putting_tests.coach_id is nullable, so a
  // standalone player's test saves with coach_id null.
  const coachId = pupil.coach_id;
  try {
    const admin = createAdminClient();
    const insertResult = await withDbTimeout(
      Promise.resolve(admin.from("putting_tests").insert({
        pupil_id: pupil.id,
        coach_id: coachId,
        test_date: testDate,
        makes_json: parsed.makes,
      })),
      deadline,
      "saving the putting test",
    );
    if (insertResult.error) return { ok: false, error: insertResult.error.message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/test-area");
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/performance");
  return { ok: true, savedDate: testDate };
}

/* ------------------------------------------------------------------ */
/* Combine link import — paste a Trackman report link, check the      */
/* numbers, then save. See src/lib/trackman.ts for how the feed      */
/* works: the shared link's report id is POSTed to Trackman's own    */
/* report endpoint, no login needed. Manual entry (addCombine,       */
/* above) stays as the fallback.                                     */
/* ------------------------------------------------------------------ */

export type CombineImportPreview = {
  ok: boolean;
  error?: string;
  pupilId?: string;
  parsed?: ParsedCombine;
};

/** Step 1: fetch the shared Trackman report and parse it. Nothing
 * is saved — the parsed numbers come back for the user to confirm. */
export async function previewCombineLink(
  _prev: CombineImportPreview,
  fd: FormData,
): Promise<CombineImportPreview> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const pupilId =
    session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) {
    return { ok: false, error: "That pupil is not one of yours." };
  }
  const link = parseTrackmanLink(str(fd, "report_link"));
  if ("error" in link) return { ok: false, error: link.error };
  let raw: unknown;
  try {
    raw = await fetchTrackmanReport(link);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not read that Trackman report." };
  }
  const parsed = parseCombineReport(raw, link.reportId);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  return { ok: true, pupilId: pupil.id, parsed };
}

export type CombineImportSave = {
  ok: boolean;
  error?: string;
  savedDate?: string;
};

/** Step 2: save the confirmed import as a Combine test. The
 * Strokes Gained-style figures are NOT in the Trackman feed, so
 * they stay 0 (putting null) — same as a hand-entered test with
 * those fields left blank. */
export async function saveImportedCombine(
  _prev: CombineImportSave,
  fd: FormData,
): Promise<CombineImportSave> {
  // 10 s for all database work in this save — see withDbTimeout.
  const deadline = Date.now() + 10_000;
  let session: Awaited<ReturnType<typeof getSessionProfile>>;
  let pupil: Awaited<ReturnType<typeof getScopedPupil>>;
  try {
    session = await withDbTimeout(getSessionProfile(), deadline, "checking your sign-in");
    if (!session) return { ok: false, error: "Sign in first." };
    const pupilId =
      session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
    pupil = await withDbTimeout(
      getScopedPupil(pupilId, session),
      deadline,
      "finding your pupil record",
    );
    if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
    // Coach billing — a frozen coach cannot save a Combine import
    // for a pupil (a pupil saving their own is unaffected).
    if (
      session.profile.role === "coach" &&
      !(await coachCanWrite(createAdminClient(), session.profile))
    ) {
      return { ok: false, error: COACH_FROZEN_MESSAGE };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  let parsed: ParsedCombine;
  try {
    parsed = JSON.parse(str(fd, "payload")) as ParsedCombine;
  } catch {
    return { ok: false, error: "That import did not come through properly. Fetch the link again." };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(parsed.testDate ?? "") ||
    !Number.isFinite(parsed.totalScore) ||
    parsed.totalScore < 0 ||
    parsed.totalScore > 100 ||
    !Array.isArray(parsed.yardages) ||
    !parsed.yardages.length
  ) {
    return { ok: false, error: "Those imported numbers do not look right. Fetch the link again." };
  }
  // No coach needed: a standalone player's test saves with
  // coach_id null (nullable once schema-standalone-players.sql has
  // run). A coach saving for a pupil still records their own id.
  const coachId =
    session.profile.role === "coach" ? session.userId : pupil.coach_id;
  // Group-session entry is coach-only: a session_test_id in the
  // form means this import fills that session cell.
  let cell: SessionCell | null = null;
  if (str(fd, "session_test_id")) {
    if (session.profile.role !== "coach") {
      return { ok: false, error: "Only the coach can enter group session results." };
    }
    const checked = await sessionCellFromForm(
      fd,
      session.userId,
      pupil.id,
      "combine",
    );
    if ("error" in checked) return { ok: false, error: checked.error };
    cell = checked.cell;
  }
  try {
    // Inside the try so a missing service-role key (or any other
    // setup failure) comes back as a plain error, never a throw.
    const admin = createAdminClient();
    const saved = await withDbTimeout(
      saveCombineRow(admin, cell, pupil.id, {
        pupil_id: pupil.id,
        coach_id: coachId,
        test_date: parsed.testDate,
        total_score: parsed.totalScore,
        source: "trackman",
        scores_json: scoresJsonFromParsed(parsed),
        drive_distance: parsed.driveDistanceYds ?? 0,
        drive_offline: parsed.driveOfflineYds ?? 0,
        sg_driving: 0,
        sg_approach_long: 0,
        sg_approach_short: 0,
        sg_short_game: 0,
        sg_putting: null,
      }),
      deadline,
      "saving the Combine test",
    );
    if ("error" in saved) return { ok: false, error: saved.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  revalidateTestPaths(cell);
  return { ok: true, savedDate: parsed.testDate };
}

/**
 * Targets & Goals — shared by the pupil and their coach.
 * current/goal handicap, target date, coach's "potential" note, focus.
 */
/* ------------------------------------------------------------------ */
/* Combine CSV import — upload a TPS Shot Analysis CSV export, check */
/* the parsed numbers, then save. See src/lib/trackmanCsv.ts for     */
/* what a TPS export does and does not contain: no Distance from    */
/* Pin column (worked out per shot from carry + side), no Target    */
/* column (grouped to the nearest Combine target), and NO Combine   */
/* score (Trackman's own scoring is not published — left at 0       */
/* unless the file carries a Score column or the user types the     */
/* total from the Trackman report on the confirm screen). Manual    */
/* entry and the link import stay as fallbacks.                     */
/* ------------------------------------------------------------------ */

export type CombineCsvPreview = {
  ok: boolean;
  error?: string;
  pupilId?: string;
  parsed?: ParsedCsvCombine;
};

/** Step 1: read the uploaded CSV and parse it. Nothing is saved —
 * the parsed numbers come back for the user to confirm. */
export async function previewCsvCombine(
  _prev: CombineCsvPreview,
  fd: FormData,
): Promise<CombineCsvPreview> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const pupilId =
    session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) {
    return { ok: false, error: "That pupil is not one of yours." };
  }
  const file = fd.get("csv_file");
  if (!file || typeof file !== "object" || !("text" in file)) {
    return { ok: false, error: "Choose a CSV file first." };
  }
  const f = file as File;
  if (f.size > 5 * 1024 * 1024) {
    return { ok: false, error: "That file is over 5 MB — a Combine export should be far smaller. Check you picked the right file." };
  }
  if (f.size === 0) {
    return { ok: false, error: "That file looks empty." };
  }
  let text: string;
  try {
    text = await f.text();
  } catch {
    return { ok: false, error: "Could not read that file. Try again." };
  }
  const parsed = parseTrackmanCsv(text);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  return { ok: true, pupilId: pupil.id, parsed };
}

export type CombineCsvSave = {
  ok: boolean;
  error?: string;
  savedDate?: string;
};

/** Step 2: save the confirmed CSV import as a Combine test. The
 * test date and total score come from the confirm form: the date
 * defaults to the one found in the file, the total score defaults
 * to the one the file carried (usually none — 0) and can be typed
 * in from the Trackman report. SG-style figures stay 0 (putting
 * null), as with the link import. */
export async function saveCsvCombine(
  _prev: CombineCsvSave,
  fd: FormData,
): Promise<CombineCsvSave> {
  // 10 s for all database work in this save — see withDbTimeout.
  const deadline = Date.now() + 10_000;
  let session: Awaited<ReturnType<typeof getSessionProfile>>;
  let pupil: Awaited<ReturnType<typeof getScopedPupil>>;
  try {
    session = await withDbTimeout(getSessionProfile(), deadline, "checking your sign-in");
    if (!session) return { ok: false, error: "Sign in first." };
    const pupilId =
      session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
    pupil = await withDbTimeout(
      getScopedPupil(pupilId, session),
      deadline,
      "finding your pupil record",
    );
    if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
    // Coach billing — a frozen coach cannot save a CSV import
    // for a pupil (a pupil saving their own is unaffected).
    if (
      session.profile.role === "coach" &&
      !(await coachCanWrite(createAdminClient(), session.profile))
    ) {
      return { ok: false, error: COACH_FROZEN_MESSAGE };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  let parsed: ParsedCsvCombine;
  try {
    parsed = JSON.parse(str(fd, "payload")) as ParsedCsvCombine;
  } catch {
    return { ok: false, error: "That import did not come through properly. Upload the CSV again." };
  }
  const testDate = str(fd, "test_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(testDate)) {
    return { ok: false, error: "Pick the test date first." };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray(parsed.yardages) ||
    !parsed.yardages.length ||
    parsed.yardages.some(
      (y) => !y || typeof y.yardage !== "string" || !Number.isFinite(y.avgFromPinYds) || y.avgFromPinYds < 0,
    )
  ) {
    return { ok: false, error: "Those imported numbers do not look right. Upload the CSV again." };
  }
  const totalScoreRaw = str(fd, "total_score");
  const totalScore =
    totalScoreRaw === "" ? (parsed.totalScore ?? 0) : Number(totalScoreRaw);
  if (!Number.isFinite(totalScore) || totalScore < 0 || totalScore > 100) {
    return { ok: false, error: "The total Combine score should be between 0 and 100." };
  }
  // No coach needed: a standalone player's test saves with
  // coach_id null (nullable once schema-standalone-players.sql has
  // run). A coach saving for a pupil still records their own id.
  const coachId =
    session.profile.role === "coach" ? session.userId : pupil.coach_id;
  // Group-session entry is coach-only: a session_test_id in the
  // form means this import fills that session cell.
  let cell: SessionCell | null = null;
  if (str(fd, "session_test_id")) {
    if (session.profile.role !== "coach") {
      return { ok: false, error: "Only the coach can enter group session results." };
    }
    const checked = await sessionCellFromForm(
      fd,
      session.userId,
      pupil.id,
      "combine",
    );
    if ("error" in checked) return { ok: false, error: checked.error };
    cell = checked.cell;
  }
  try {
    // Inside the try so a missing service-role key (or any other
    // setup failure) comes back as a plain error, never a throw.
    const admin = createAdminClient();
    const saved = await withDbTimeout(
      saveCombineRow(admin, cell, pupil.id, {
        pupil_id: pupil.id,
        coach_id: coachId,
        test_date: testDate,
        total_score: totalScore,
        source: "trackman",
        scores_json: scoresJsonFromCsv(parsed),
        drive_distance: parsed.driveDistanceYds ?? 0,
        drive_offline: parsed.driveOfflineYds ?? 0,
        sg_driving: 0,
        sg_approach_long: 0,
        sg_approach_short: 0,
        sg_short_game: 0,
        sg_putting: null,
      }),
      deadline,
      "saving the Combine test",
    );
    if ("error" in saved) return { ok: false, error: saved.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  revalidateTestPaths(cell);
  return { ok: true, savedDate: testDate };
}

export type TargetsGoalsResult = {
  ok: boolean;
  error?: string;
};

/**
 * Coach or pupil saves Targets & Goals (Stage 11 — returns a result
 * object so the form can show a persistent SavedNote / inline error
 * via useFormState instead of crashing on a throw).
 */
export async function saveTargetsGoals(
  _prev: TargetsGoalsResult,
  fd: FormData,
): Promise<TargetsGoalsResult> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) return { ok: false, error: "Those goals are not yours to edit." };
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot edit a pupil's goals
  // (a pupil editing their own is unaffected).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  // The journey's start — read the stored row BEFORE the save, so
  // the start-recording decision below can tell a first goal, a
  // changed goal and a target-date/focus-only edit apart. select("*")
  // on purpose: before schema-handicap-start.sql runs the new
  // columns do not exist, and a named list naming them would fail
  // the read; with "*" the missing fields just come back undefined.
  const { data: existingGoals } = await admin
    .from("targets_goals")
    .select("*")
    .eq("pupil_id", pupil.id)
    .maybeSingle();
  const newCurrent = numOrNull(fd, "current_handicap");
  const newGoal = numOrNull(fd, "goal_handicap");
  const { error } = await admin.from("targets_goals").upsert({
    pupil_id: pupil.id,
    current_handicap: newCurrent,
    goal_handicap: newGoal,
    target_date: str(fd, "target_date") || null,
    potential_note: str(fd, "potential_note"),
    focus: str(fd, "focus"),
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.message };
  // Record (or re-record) the start, best effort — a missing column
  // (SQL not run yet) must never fail the save above. Rule: record
  // start_handicap = the current handicap now when (a) no start is
  // stored yet, or (b) the goal number itself changed (new goal,
  // new journey — including a goal set for the first time after the
  // row already existed with none). A target-date/focus-only edit,
  // or a current-handicap change under the same goal, keeps the
  // stored start untouched.
  const existingStart =
    (existingGoals as { start_handicap?: number | null } | null)?.start_handicap ?? null;
  const existingGoal =
    (existingGoals as { goal_handicap?: number | null } | null)?.goal_handicap ?? null;
  if (
    newCurrent != null &&
    newGoal != null &&
    (existingStart == null || existingGoal !== newGoal)
  ) {
    try {
      await admin
        .from("targets_goals")
        .update({
          start_handicap: newCurrent,
          start_recorded_at: new Date().toISOString(),
        })
        .eq("pupil_id", pupil.id);
    } catch (e) {
      console.error("handicap start record failed:", e instanceof Error ? e.message : e);
    }
  }
  // Stage 7: reaching the goal handicap earns the 15% goal voucher
  // (Paid pupils only, once per goal). Best effort — the goals
  // already saved, so a reward failure must never undo them.
  try {
    await maybeIssueGoalReward(admin, pupil);
  } catch (e) {
    console.error("goal reward check failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/performance");
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Manual Combine entry for pupils (Stage 11)                        */
/* Pupil version of addCombine (above): the pupil enters a Combine   */
/* test by hand instead of importing it from a Trackman link or      */
/* CSV. Same fields and validation as the coach manual form — test   */
/* date, total score, per-yardage distances from pin, drive numbers  */
/* and SG-style figures — scoped to the signed-in pupil and their    */
/* linked coach, exactly like saveImportedCombine / saveCsvCombine.  */
/* Returns a result object, never throws for validation. No tier     */
/* check on the save itself, same as the import actions; display     */
/* limits are handled by CombinePanel's `limited` prop.              */
/* ------------------------------------------------------------------ */

export type ManualCombineSave = {
  ok: boolean;
  error?: string;
  savedDate?: string;
};

export async function saveManualCombineAsPupil(
  _prev: ManualCombineSave,
  fd: FormData,
): Promise<ManualCombineSave> {
  // 10 s for all database work in this save — see withDbTimeout.
  const deadline = Date.now() + 10_000;
  let session: Awaited<ReturnType<typeof getSessionProfile>>;
  let pupil: Awaited<ReturnType<typeof getScopedPupil>>;
  try {
    session = await withDbTimeout(getSessionProfile(), deadline, "checking your sign-in");
    if (!session) return { ok: false, error: "Sign in first." };
    if (session.profile.role !== "pupil") {
      return { ok: false, error: "Only pupils can add a Combine test by hand. Sign in as a pupil first." };
    }
    pupil = await withDbTimeout(
      getScopedPupil(session.userId, session),
      deadline,
      "finding your pupil record",
    );
    if (!pupil) return { ok: false, error: "That pupil record was not found. Sign in again." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  // Validation mirrors addCombine (coach manual form): the test
  // date and the total score are required, the date must be ISO
  // (YYYY-MM-DD) and the total score in 0–100 (same range as the
  // link/CSV imports). Note addCombine itself rejects a total of
  // 0 via `!totalScore`; this action follows the stated 0–100
  // range instead, so a 0 passes here where the coach form would
  // refuse it — a 0 total is not a realistic Combine score, but
  // the range check is the documented rule.
  const testDate = str(fd, "test_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(testDate)) {
    return { ok: false, error: "Enter the test date." };
  }
  const totalScoreRaw = str(fd, "total_score");
  const totalScore = totalScoreRaw === "" ? NaN : Number(totalScoreRaw);
  if (!Number.isFinite(totalScore)) {
    return { ok: false, error: "Enter the total test score." };
  }
  if (totalScore < 0 || totalScore > 100) {
    return { ok: false, error: "The total test score should be between 0 and 100." };
  }
  const source = formSource(fd);
  // Per-yardage scores, drive numbers and SG-style figures: same
  // fields as addCombine — a blank or non-numeric yardage is left
  // out, the rest default to 0 (putting stays null when blank).
  const scores: Record<string, number> = {};
  for (const y of YARDAGES) {
    const v = numOrNull(fd, `yard_${y}`);
    if (v != null) scores[y] = v;
  }
  // No coach needed: combines.coach_id is nullable, so a
  // standalone player's test saves with coach_id null (once
  // schema-standalone-players.sql has run).
  const coachId = pupil.coach_id;
  try {
    // Inside the try so a missing service-role key (or any other
    // setup failure) comes back as a plain error, never a throw.
    const admin = createAdminClient();
    const insertResult = await withDbTimeout(
      // Promise.resolve turns the Supabase query builder (a
      // thenable, not a Promise) into a real Promise so the
      // result type is inferred instead of unknown.
      Promise.resolve(admin.from("combines").insert({
        pupil_id: pupil.id,
        coach_id: coachId,
        test_date: testDate,
        total_score: totalScore,
        source,
        scores_json: scores,
        drive_distance: num(fd, "drive_distance"),
        drive_offline: num(fd, "drive_offline"),
        sg_driving: num(fd, "sg_driving"),
        sg_approach_long: num(fd, "sg_approach_long"),
        sg_approach_short: num(fd, "sg_approach_short"),
        sg_short_game: num(fd, "sg_short_game"),
        sg_putting: numOrNull(fd, "sg_putting"),
      })),
      deadline,
      "saving the Combine test",
    );
    if (insertResult.error) return { ok: false, error: insertResult.error.message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The save timed out. Try again." };
  }
  // Combine completed: tell the coach. This action is pupil-only
  // already, so no role check is needed. Best-effort: the test
  // already saved, so a notification failure must never undo it.
  // No coach → nobody to tell (a standalone player's test
  // notifies no one). Trackman-link and CSV imports are NOT wired
  // here — this is the single canonical manual path.
  if (pupil.coach_id) {
    try {
      const pupilName = pupil.full_name ?? pupil.email;
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "combine_completed",
        title: `${pupilName} completed a Combine test`,
        body: `Total score ${totalScore} · ${fmtDay(testDate)}.`,
      });
    } catch (e) {
      console.error(
        "combine_completed notification failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }
  revalidatePath("/coach/test-area");
  revalidatePath("/pupil/test-area");
  revalidatePath("/coach/performance");
  revalidatePath("/pupil/performance");
  return { ok: true, savedDate: testDate };
}
