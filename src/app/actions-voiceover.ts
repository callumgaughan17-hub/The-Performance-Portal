"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  parseVoiceover,
  validateVoiceover,
  voiceoverExt,
  VOICEOVER_LIMITS,
} from "@/lib/voiceover";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/* ------------------------------------------------------------------ */
/* Synced voice-over on swing videos                                   */
/* ------------------------------------------------------------------ */

/**
 * Coach records a voice-over while a swing video plays; the audio
 * is stored in the private "swing-videos" bucket and the
 * audio-time -> video-time map in swings.voiceover_json. Same shape
 * as the Stage 5 drawing (saveAnnotation): coach-only, own-pupil
 * swings only, result object instead of throwing.
 *
 * No notifications: a voice-over is coach feedback, and
 * annotations do not notify either.
 */

const BUCKET = "swing-videos";

type OwnSwing =
  | {
      ok: true;
      userId: string;
      swing: { id: number; coach_id: string; voiceover_json: string | null };
    }
  | { ok: false; error: string };

async function requireOwnSwing(swingId: number): Promise<OwnSwing> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches can do that. Sign in as a coach first." };
  }
  // Coach billing — a frozen coach cannot record, save or delete
  // voice-overs. One check here gates all three voice-over actions.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  if (!Number.isFinite(swingId) || swingId <= 0) {
    return { ok: false, error: "That swing was not found." };
  }
  const admin = createAdminClient();
  const { data: swing } = await admin
    .from("swings")
    .select("id, coach_id, voiceover_json")
    .eq("id", swingId)
    .single();
  if (!swing || swing.coach_id !== session.userId) {
    return { ok: false, error: "That swing is not one of your pupils'." };
  }
  return { ok: true, userId: session.userId, swing };
}

/**
 * Step 1 of a voice-over save: mint a signed upload URL for the
 * recorded audio. The browser uploads the file straight to
 * Supabase Storage, then calls saveVoiceover (step 2). Mirrors
 * getSwingUploadUrl (actions-stage2.ts): audio is small, but the
 * 10 MB cap is enforced here and the file type must be audio.
 */
export async function getVoiceoverUploadUrl(input: {
  swingId: number;
  mime: string;
  sizeBytes: number;
}): Promise<{ token: string; path: string; signedUrl: string }> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    throw new Error("Only coaches can record a voice-over. Sign in as a coach first.");
  }
  if (!Number.isFinite(input.swingId) || input.swingId <= 0) {
    throw new Error("That swing was not found.");
  }
  if (input.sizeBytes > VOICEOVER_LIMITS.maxBytes) {
    throw new Error(
      `That recording is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 10 MB. Record a shorter voice-over and try again.`,
    );
  }
  if (!input.mime.startsWith("audio/")) {
    throw new Error("That file is not audio. Record the voice-over again.");
  }
  const admin = createAdminClient();
  const { data: swing } = await admin
    .from("swings")
    .select("id, coach_id")
    .eq("id", input.swingId)
    .single();
  if (!swing || swing.coach_id !== session.userId) {
    throw new Error("That swing is not one of your pupils'.");
  }
  const path = `voiceovers/${input.swingId}/${Date.now()}.${voiceoverExt(input.mime)}`;
  const { data, error } = await admin.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not start the upload. Try again.");
  return { token: data.token, path: data.path, signedUrl: data.signedUrl };
}

/** Step 2: save the voice-over map (and replace any previous one).
 * The old audio file is removed best-effort so a re-record never
 * orphans a file. Saving also protects the swing from the 6-month
 * tidy-up, same as an annotation. */
export async function saveVoiceover(
  swingId: number,
  voiceoverJson: string,
): Promise<{ ok: boolean; error?: string }> {
  const owned = await requireOwnSwing(swingId);
  if (!owned.ok) return owned;
  const { swing } = owned;
  let raw: unknown;
  try {
    raw = JSON.parse(voiceoverJson);
  } catch {
    return { ok: false, error: "That voice-over did not come through properly. Record it again." };
  }
  const checked = validateVoiceover(raw);
  if (!checked.ok) return { ok: false, error: checked.error };

  const admin = createAdminClient();
  const { error } = await admin
    .from("swings")
    .update({
      voiceover_json: JSON.stringify(checked.data),
      // A swing with a voice-over is protected from the 6-month
      // tidy-up, same as an annotated swing.
      is_protected: true,
    })
    .eq("id", swingId);
  if (error) return { ok: false, error: error.message };
  // Best-effort: remove the previous take's audio file when a
  // re-record replaced it. Never fails the save.
  const old = parseVoiceover(swing.voiceover_json ?? "{}");
  if (old && old.audioPath !== checked.data.audioPath) {
    try {
      await admin.storage.from(BUCKET).remove([old.audioPath]);
    } catch {
      /* orphan file — the tidy-up never deletes audio, and the
         voice-over itself already saved. */
    }
  }
  revalidatePath("/coach/swings");
  revalidatePath("/pupil/swings");
  return { ok: true };
}

/** Coach removes a voice-over. Clears the JSON and deletes the
 * audio file best-effort. The swing's protection flag is left as
 * it is — removing a voice-over never un-protects a video. */
export async function deleteVoiceover(
  swingId: number,
): Promise<{ ok: boolean; error?: string }> {
  const owned = await requireOwnSwing(swingId);
  if (!owned.ok) return owned;
  const { swing } = owned;
  const admin = createAdminClient();
  const { error } = await admin
    .from("swings")
    .update({ voiceover_json: "{}" })
    .eq("id", swingId);
  if (error) return { ok: false, error: error.message };
  const old = parseVoiceover(swing.voiceover_json ?? "{}");
  if (old) {
    try {
      await admin.storage.from(BUCKET).remove([old.audioPath]);
    } catch {
      /* best-effort only */
    }
  }
  revalidatePath("/coach/swings");
  revalidatePath("/pupil/swings");
  return { ok: true };
}
