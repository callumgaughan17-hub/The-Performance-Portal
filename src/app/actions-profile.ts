"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { isLaunchMonitor } from "@/lib/launch-monitor";

/**
 * Pupil profile save (coach settings stage).
 *
 * A pupil edits ONLY their own profiles row: display name, home
 * club, handedness, a short note for their coach, and years playing
 * golf. The columns live in supabase/schema-settings.sql (run after
 * schema-stage3.sql and schema-lesson-notes.sql) — before it has
 * been run the update fails on the missing column and comes back
 * as a plain-English "not set up yet" error, never a throw.
 *
 * Handicap is deliberately NOT here: current handicap lives in
 * targets_goals.current_handicap (see saveTargetsGoals in
 * actions-stage2.ts) and the profile page shows it read-only with
 * a link to /pupil/performance to change it.
 *
 * Tracking system IS here (schema-launch-monitor.sql): the pupil
 * picks their own system, or "Same as my coach" — which resolves
 * to the coach's system at save time, so the stored value is
 * always a concrete system.
 */

export type PupilProfileResult = {
  ok: boolean;
  error?: string;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

export async function savePupilProfile(
  _prev: PupilProfileResult,
  fd: FormData,
): Promise<PupilProfileResult> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  if (session.profile.role !== "pupil") {
    return { ok: false, error: "Only pupils have a profile page. Sign in as a pupil first." };
  }

  const fullName = str(fd, "full_name");
  if (!fullName) {
    return { ok: false, error: "Enter your display name first." };
  }
  const homeClub = str(fd, "home_club");
  if (homeClub.length > 100) {
    return { ok: false, error: "Home club should be 100 characters or fewer." };
  }
  const handednessRaw = str(fd, "handedness");
  if (handednessRaw !== "" && handednessRaw !== "left" && handednessRaw !== "right") {
    return { ok: false, error: "Handedness should be Left, Right, or left blank." };
  }
  const handedness: "left" | "right" | null =
    handednessRaw === "" ? null : handednessRaw;
  const about = str(fd, "about");
  if (about.length > 500) {
    return { ok: false, error: "Your note for your coach should be 500 characters or fewer." };
  }
  const yearsRaw = str(fd, "years_playing");
  let yearsPlaying: number | null = null;
  if (yearsRaw !== "") {
    // Whole years only — "3.5" and "ten" are not valid.
    if (!/^\d+$/.test(yearsRaw)) {
      return { ok: false, error: "Years playing golf should be a whole number of years." };
    }
    yearsPlaying = Number(yearsRaw);
    if (yearsPlaying < 0 || yearsPlaying > 80) {
      return { ok: false, error: "Years playing golf should be between 0 and 80." };
    }
  }

  // Tracking system: a concrete choice, or "inherit" (same as my
  // coach) which resolves to the coach's system now. A pupil with
  // no coach yet takes Trackman (the default everywhere).
  const monitorRaw = str(fd, "launch_monitor");
  let launchMonitor: string | null = null;
  if (monitorRaw === "inherit") {
    launchMonitor = "trackman";
    if (session.profile.coach_id) {
      const admin0 = createAdminClient();
      const { data: coachRow } = await admin0
        .from("profiles")
        .select("launch_monitor")
        .eq("id", session.profile.coach_id)
        .maybeSingle();
      const coachMonitor = (coachRow as { launch_monitor?: unknown } | null)
        ?.launch_monitor;
      if (isLaunchMonitor(coachMonitor)) launchMonitor = coachMonitor;
    }
  } else if (isLaunchMonitor(monitorRaw)) {
    launchMonitor = monitorRaw;
  } else {
    return { ok: false, error: "Pick a tracking system from the list." };
  }

  let error: { message: string } | null = null;
  try {
    const admin = createAdminClient();
    const res = await admin
      .from("profiles")
      .update({
        full_name: fullName,
        home_club: homeClub || null,
        handedness,
        about: about || null,
        years_playing: yearsPlaying,
        launch_monitor: launchMonitor,
      })
      .eq("id", session.userId)
      .eq("role", "pupil");
    error = res.error;
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not save your profile. Try again.",
    };
  }
  if (error) {
    // Before schema-settings.sql is run the profile columns do not
    // exist yet — say so plainly instead of surfacing the database
    // error ("column profiles.home_club does not exist").
    if (/home_club|handedness|about|years_playing|launch_monitor/.test(error.message)) {
      return {
        ok: false,
        error:
          "Your profile details could not be saved yet — those fields are still being set up. Try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  revalidatePath("/pupil/profile");
  revalidatePath("/pupil");
  revalidatePath("/pupil/test-area");
  revalidatePath("/pupil/performance");
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Pupil profile photo (Stage 5 reorganisation)                        */
/* ------------------------------------------------------------------ */

/**
 * Pupil profile photo — same signed-upload pattern as the coach
 * photo (actions-settings.ts) and drill videos (actions-stage2.ts),
 * but PRIVATE: the file lives in the swing-videos bucket under
 * "pupil-photos/<pupil_id>/photo.<ext>" and profiles.photo_url
 * stores that storage path (never a public URL). It is rendered
 * only through getPupilPhotoUrl (lib/stage2.ts), which mints a
 * 1-hour signed URL — so the photo is visible to the pupil and
 * their coach only, never on public pages. The 6-month swing
 * tidy-up only ever touches rows from the swings table, so
 * pupil-photos paths are never tidied away.
 *
 * The bucket has no mime allow-list or size cap of its own, so
 * the checks here (image only, max 5 MB) are the enforcement.
 */

const PUPIL_PHOTO_BUCKET = "swing-videos";
const PUPIL_PHOTO_MIMES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
type PupilPhotoMime = keyof typeof PUPIL_PHOTO_MIMES;
const PUPIL_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

function pupilPhotoPath(userId: string, mime: PupilPhotoMime): string {
  return `pupil-photos/${userId}/photo.${PUPIL_PHOTO_MIMES[mime]}`;
}

function isPupilPhotoPath(userId: string, path: string): boolean {
  return (["jpg", "png", "webp"] as const).some(
    (ext) => path === `pupil-photos/${userId}/photo.${ext}`,
  );
}

async function requirePupil(): Promise<{ userId: string } | null> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") return null;
  return { userId: session.userId };
}

/**
 * Step 1 of a pupil photo upload: validate the file (image only,
 * max 5 MB) and mint a signed upload URL. The browser uploads the
 * file straight to Supabase Storage, then calls savePupilPhoto
 * (step 2).
 */
export async function getPupilPhotoUploadUrl(input: {
  fileName: string;
  mime: string;
  sizeBytes: number;
}): Promise<{ token: string; path: string }> {
  const session = await requirePupil();
  if (!session) {
    throw new Error("Only pupils upload a profile photo. Sign in as a pupil first.");
  }
  const mime = input.mime as PupilPhotoMime;
  if (!(mime in PUPIL_PHOTO_MIMES)) {
    throw new Error("Choose a JPG, PNG or WebP photo.");
  }
  if (input.sizeBytes > PUPIL_PHOTO_MAX_BYTES) {
    throw new Error("That photo is over 5 MB — pick a smaller one.");
  }
  const path = pupilPhotoPath(session.userId, mime);
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(PUPIL_PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw new Error(error?.message ?? "Could not start the upload. Try again.");
  }
  return { token: data.token, path: data.path };
}

/**
 * Step 2 of a pupil photo upload: save the storage path of the
 * file just uploaded to profiles.photo_url. The path must be the
 * pupil's own stable photo path — a path for anyone else is
 * refused. Any previous extension of the same photo is tidied
 * away best-effort, so the bucket never keeps a stale copy.
 */
export async function savePupilPhoto(photoPath: string): Promise<PupilProfileResult> {
  const session = await requirePupil();
  if (!session) return { ok: false, error: "Sign in first." };
  if (!isPupilPhotoPath(session.userId, photoPath)) {
    return {
      ok: false,
      error: "That photo path doesn't look right — try uploading again.",
    };
  }
  const admin = createAdminClient();
  const stale = (["jpg", "png", "webp"] as const)
    .filter((ext) => photoPath !== `pupil-photos/${session.userId}/photo.${ext}`)
    .map((ext) => `pupil-photos/${session.userId}/photo.${ext}`);
  try {
    await admin.storage.from(PUPIL_PHOTO_BUCKET).remove(stale);
  } catch {
    // Best effort only — a stale copy is invisible, never fatal.
  }
  const { error } = await admin
    .from("profiles")
    .update({ photo_url: photoPath })
    .eq("id", session.userId)
    .eq("role", "pupil");
  if (error) {
    if (/photo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Profile photos are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  revalidatePath("/pupil/profile");
  revalidatePath("/coach");
  revalidatePath(`/coach/pupil/${session.userId}`);
  return { ok: true };
}

/**
 * Remove the pupil's profile photo: delete the file from storage
 * (best effort) and clear profiles.photo_url. The profile page
 * and coach views fall back to the initials avatar.
 */
export async function removePupilPhoto(): Promise<PupilProfileResult> {
  const session = await requirePupil();
  if (!session) return { ok: false, error: "Sign in first." };
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("photo_url")
    .eq("id", session.userId)
    .single();
  const stored = (profile as { photo_url: string | null } | null)?.photo_url;
  if (stored && isPupilPhotoPath(session.userId, stored)) {
    try {
      await admin.storage.from(PUPIL_PHOTO_BUCKET).remove([stored]);
    } catch {
      // Best effort only — the column clear below is what matters.
    }
  }
  const { error } = await admin
    .from("profiles")
    .update({ photo_url: null })
    .eq("id", session.userId)
    .eq("role", "pupil");
  if (error) {
    if (/photo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Profile photos are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  revalidatePath("/pupil/profile");
  revalidatePath("/coach");
  revalidatePath(`/coach/pupil/${session.userId}`);
  return { ok: true };
}
