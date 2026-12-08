"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { isLaunchMonitor } from "@/lib/launch-monitor";
import { slugifyName } from "@/lib/public-coaches";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/**
 * Coach settings actions (/coach/settings).
 *
 * All actions return a result object instead of throwing, so a bad
 * save shows as a plain message on the page — never the generic
 * "Application error" page (the Stage 11 pattern). All are
 * coach-only: they re-check the caller's role via getSessionProfile
 * and, for removePupil, scope the update to the coach's own pupils.
 *
 * The profile columns these actions write (club, bio,
 * email_notify_*) only exist once supabase/schema-settings.sql has
 * been run; until then the update fails and returns its error
 * instead of crashing — the Settings page itself still renders
 * (error-tolerant reads).
 */
export type SettingsResult = {
  ok: boolean;
  error?: string;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** The signed-in coach, or null when not signed in as a coach. */
async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") return null;
  return session;
}

/** Shared "not a coach" result for the coach-only actions below. */
function notCoach(): SettingsResult {
  return {
    ok: false,
    error: "Only coaches can do that. Sign in as a coach first.",
  };
}

/**
 * Coach edits their own public profile: display name, home club
 * and a short bio (max 500 characters). Shown to pupils.
 */
export async function savePublicProfile(
  _prev: SettingsResult,
  fd: FormData,
): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const fullName = str(fd, "full_name");
  const club = str(fd, "club");
  const location = str(fd, "location");
  const bio = str(fd, "bio");
  if (!fullName) {
    return { ok: false, error: "Add your display name first." };
  }
  if (location.length > 100) {
    return {
      ok: false,
      error: "Keep your location to 100 characters or fewer.",
    };
  }
  if (bio.length > 500) {
    return {
      ok: false,
      error: "Keep your bio to 500 characters or fewer.",
    };
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ full_name: fullName, club, location, bio })
    .eq("id", session.userId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/settings");
  revalidatePath("/coach");
  revalidatePath("/coaches");
  revalidatePath("/pupil");
  return { ok: true };
}

/**
 * Coach changes their tracking system (schema-launch-monitor.sql).
 * This scopes which tests the Test Area shows by default and which
 * leaderboard slice their pupils appear on. Pupils keep their own
 * system — changing the coach's does not rewrite theirs.
 */
export async function saveLaunchMonitor(
  _prev: SettingsResult,
  fd: FormData,
): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const raw = str(fd, "launch_monitor");
  if (!isLaunchMonitor(raw)) {
    return { ok: false, error: "Pick a tracking system from the list." };
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ launch_monitor: raw })
    .eq("id", session.userId);
  if (error) {
    if (/launch_monitor/.test(error.message)) {
      return {
        ok: false,
        error:
          "Tracking systems are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  revalidatePath("/coach/settings");
  revalidatePath("/coach");
  revalidatePath("/coach/test-area");
  revalidatePath("/coach/rewards");
  revalidatePath("/pupil/rewards");
  return { ok: true };
}

/**
 * Coach switches which notification emails they receive
 * (bookings, payments, reminders). In-app notifications always
 * arrive — these checkboxes only control the email copy
 * (see src/lib/notify.ts, which records a skipped email as
 * 'muted'). Unchecked boxes send nothing, so each pref is read
 * as "on" only when its checkbox was ticked.
 */
export async function saveNotificationPrefs(
  _prev: SettingsResult,
  fd: FormData,
): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({
      email_notify_bookings: fd.get("email_notify_bookings") === "on",
      email_notify_payments: fd.get("email_notify_payments") === "on",
      email_notify_reminders: fd.get("email_notify_reminders") === "on",
      email_notify_activity: fd.get("email_notify_activity") === "on",
    })
    .eq("id", session.userId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/settings");
  return { ok: true };
}

/**
 * Coach switches their public coach page on or off
 * (schema-public-coach-pages.sql). OFF by default — nobody gets a
 * public page unless they switch it on. Turning it on mints a
 * stable slug from their display name (callum-gaughan, then
 * callum-gaughan-2 if taken); the slug never changes when the name
 * does, so the public URL stays put. Turning it off hides the page
 * but keeps the slug, so switching back on restores the same URL.
 * A coach with no display name yet must add one first (Public
 * profile section above).
 */
export async function savePublicPage(
  _prev: SettingsResult,
  fd: FormData,
): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const on = fd.get("public_page") === "on";
  const admin = createAdminClient();
  const { data: profile, error: readError } = await admin
    .from("profiles")
    .select("full_name, public_page, public_slug")
    .eq("id", session.userId)
    .single();
  if (readError || !profile) {
    if (/public_page|public_slug/.test(readError?.message ?? "")) {
      return {
        ok: false,
        error: "Public coach pages are still being set up — try again shortly.",
      };
    }
    return {
      ok: false,
      error: readError?.message ?? "Could not load your profile.",
    };
  }
  const row = profile as {
    full_name: string | null;
    public_page: boolean | null;
    public_slug: string | null;
  };
  let slug = row.public_slug ?? null;
  if (on && !slug) {
    if (!row.full_name?.trim()) {
      return {
        ok: false,
        error:
          "Add your display name first (Public profile above), then switch your page on.",
      };
    }
    slug = await mintPublicSlug(admin, row.full_name);
  }
  const { error } = await admin
    .from("profiles")
    .update({ public_page: on, public_slug: slug })
    .eq("id", session.userId);
  if (error) {
    if (/public_page|public_slug/.test(error.message)) {
      return {
        ok: false,
        error: "Public coach pages are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  revalidatePath("/coach/settings");
  revalidatePath("/coaches");
  if (slug) revalidatePath(`/coaches/${slug}`);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Coach profile photo (schema-coach-photo.sql)                        */
/* ------------------------------------------------------------------ */

const COACH_PHOTO_BUCKET = "coach-photos";
const COACH_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const COACH_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
type CoachPhotoMime = (typeof COACH_PHOTO_MIMES)[number];
const COACH_PHOTO_EXT: Record<CoachPhotoMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Step 1 of a coach photo upload: validate the file (image only,
 * max 5 MB) and mint a signed upload URL. The browser uploads the
 * file straight to Supabase Storage, then calls saveCoachPhoto
 * (step 2). Same signed-upload pattern as getSwingUploadUrl
 * (actions-stage2.ts). The path is stable per coach —
 * <coach_id>/photo.<ext> — so re-uploading replaces the photo and
 * the public URL never changes.
 */
export async function getCoachPhotoUploadUrl(input: {
  fileName: string;
  mime: string;
  sizeBytes: number;
}): Promise<{ token: string; path: string }> {
  const session = await requireCoach();
  if (!session) {
    throw new Error("Only coaches can do that. Sign in as a coach first.");
  }
  if (!(COACH_PHOTO_MIMES as readonly string[]).includes(input.mime)) {
    throw new Error("Choose a JPG, PNG or WebP photo.");
  }
  if (input.sizeBytes > COACH_PHOTO_MAX_BYTES) {
    throw new Error(
      `That photo is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 5 MB. Pick a smaller one.`,
    );
  }
  const ext = COACH_PHOTO_EXT[input.mime as CoachPhotoMime];
  const path = `${session.userId}/photo.${ext}`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(COACH_PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw new Error(error?.message ?? "Could not start the upload. Try again.");
  }
  return { token: data.token, path: data.path };
}

/** Revalidate every surface that shows the coach's photo or logo. */
async function revalidateCoachPublicProfile(
  admin: ReturnType<typeof createAdminClient>,
  coachId: string,
) {
  revalidatePath("/coach/settings");
  revalidatePath("/coaches");
  revalidatePath("/pupil");
  const { data } = await admin
    .from("profiles")
    .select("public_slug")
    .eq("id", coachId)
    .single();
  const slug = (data as { public_slug: string | null } | null)?.public_slug;
  if (slug) revalidatePath(`/coaches/${slug}`);
}

/**
 * Step 2 of a coach photo upload: save the public URL of the file
 * just uploaded to profiles.photo_url. The path must be the
 * coach's own stable photo path — a path for anyone else is
 * refused. Any previous extension of the same photo is tidied
 * away best-effort, so the bucket never keeps a stale copy.
 */
export async function saveCoachPhoto(photoPath: string): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const valid = (["jpg", "png", "webp"] as const).some(
    (ext) => photoPath === `${session.userId}/photo.${ext}`,
  );
  if (!valid) {
    return {
      ok: false,
      error: "That photo path doesn't look right — try uploading again.",
    };
  }
  const admin = createAdminClient();
  const stale = (["jpg", "png", "webp"] as const)
    .filter((ext) => photoPath !== `${session.userId}/photo.${ext}`)
    .map((ext) => `${session.userId}/photo.${ext}`);
  try {
    await admin.storage.from(COACH_PHOTO_BUCKET).remove(stale);
  } catch {
    // Best effort only — a stale copy is invisible, never fatal.
  }
  const { data } = admin.storage
    .from(COACH_PHOTO_BUCKET)
    .getPublicUrl(photoPath);
  const { error } = await admin
    .from("profiles")
    .update({ photo_url: data.publicUrl })
    .eq("id", session.userId);
  if (error) {
    if (/photo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Profile photos are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  await revalidateCoachPublicProfile(admin, session.userId);
  return { ok: true };
}

/**
 * Remove the coach's profile photo: delete the file from storage
 * (best effort) and clear profiles.photo_url. The public page and
 * directory fall back to the initials avatar.
 */
export async function removeCoachPhoto(): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("photo_url")
    .eq("id", session.userId)
    .single();
  const url = (profile as { photo_url: string | null } | null)?.photo_url;
  if (url) {
    const marker = `/${COACH_PHOTO_BUCKET}/`;
    const idx = url.indexOf(marker);
    if (idx >= 0) {
      const path = url.slice(idx + marker.length).split("?")[0];
      if (path.startsWith(`${session.userId}/`)) {
        try {
          await admin.storage.from(COACH_PHOTO_BUCKET).remove([path]);
        } catch {
          // Best effort only — the column clear below is what matters.
        }
      }
    }
  }
  const { error } = await admin
    .from("profiles")
    .update({ photo_url: null })
    .eq("id", session.userId);
  if (error) {
    if (/photo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Profile photos are still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  await revalidateCoachPublicProfile(admin, session.userId);
  return { ok: true };
}

/**
 * Step 1 of a coach logo upload: validate the file (image only,
 * max 5 MB) and mint a signed upload URL. The browser uploads the
 * file straight to Supabase Storage, then calls saveCoachLogo
 * (step 2). Same signed-upload pattern as getCoachPhotoUploadUrl
 * above — same "coach-photos" bucket, stable per-coach path
 * <coach_id>/logo.<ext> — so re-uploading replaces the logo and
 * the public URL never changes.
 */
export async function getCoachLogoUploadUrl(input: {
  fileName: string;
  mime: string;
  sizeBytes: number;
}): Promise<{ token: string; path: string }> {
  const session = await requireCoach();
  if (!session) {
    throw new Error("Only coaches can do that. Sign in as a coach first.");
  }
  if (!(COACH_PHOTO_MIMES as readonly string[]).includes(input.mime)) {
    throw new Error("Choose a JPG, PNG or WebP logo.");
  }
  if (input.sizeBytes > COACH_PHOTO_MAX_BYTES) {
    throw new Error(
      `That logo is ${(input.sizeBytes / (1024 * 1024)).toFixed(1)} MB — the limit is 5 MB. Pick a smaller one.`,
    );
  }
  const ext = COACH_PHOTO_EXT[input.mime as CoachPhotoMime];
  const path = `${session.userId}/logo.${ext}`;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(COACH_PHOTO_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    throw new Error(error?.message ?? "Could not start the upload. Try again.");
  }
  return { token: data.token, path: data.path };
}

/**
 * Step 2 of a coach logo upload: save the public URL of the file
 * just uploaded to profiles.logo_url. The path must be the
 * coach's own stable logo path — a path for anyone else is
 * refused. Any previous extension of the same logo is tidied
 * away best-effort, so the bucket never keeps a stale copy.
 */
export async function saveCoachLogo(logoPath: string): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const valid = (["jpg", "png", "webp"] as const).some(
    (ext) => logoPath === `${session.userId}/logo.${ext}`,
  );
  if (!valid) {
    return {
      ok: false,
      error: "That logo path doesn't look right — try uploading again.",
    };
  }
  const admin = createAdminClient();
  const stale = (["jpg", "png", "webp"] as const)
    .filter((ext) => logoPath !== `${session.userId}/logo.${ext}`)
    .map((ext) => `${session.userId}/logo.${ext}`);
  try {
    await admin.storage.from(COACH_PHOTO_BUCKET).remove(stale);
  } catch {
    // Best effort only — a stale copy is invisible, never fatal.
  }
  const { data } = admin.storage
    .from(COACH_PHOTO_BUCKET)
    .getPublicUrl(logoPath);
  const { error } = await admin
    .from("profiles")
    .update({ logo_url: data.publicUrl })
    .eq("id", session.userId);
  if (error) {
    if (/logo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Your logo is still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  await revalidateCoachPublicProfile(admin, session.userId);
  return { ok: true };
}

/**
 * Remove the coach's brand logo: delete the file from storage
 * (best effort) and clear profiles.logo_url. The public page and
 * directory fall back to showing no lockup.
 */
export async function removeCoachLogo(): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("logo_url")
    .eq("id", session.userId)
    .single();
  const url = (profile as { logo_url: string | null } | null)?.logo_url;
  if (url) {
    const marker = `/${COACH_PHOTO_BUCKET}/`;
    const idx = url.indexOf(marker);
    if (idx >= 0) {
      const path = url.slice(idx + marker.length).split("?")[0];
      if (path.startsWith(`${session.userId}/`)) {
        try {
          await admin.storage.from(COACH_PHOTO_BUCKET).remove([path]);
        } catch {
          // Best effort only — the column clear below is what matters.
        }
      }
    }
  }
  const { error } = await admin
    .from("profiles")
    .update({ logo_url: null })
    .eq("id", session.userId);
  if (error) {
    if (/logo_url/.test(error.message)) {
      return {
        ok: false,
        error: "Your logo is still being set up — try again shortly.",
      };
    }
    return { ok: false, error: error.message };
  }
  await revalidateCoachPublicProfile(admin, session.userId);
  return { ok: true };
}

/** First free slug for a name: callum-gaughan, then
 * callum-gaughan-2, callum-gaughan-3, … */
async function mintPublicSlug(
  admin: ReturnType<typeof createAdminClient>,
  fullName: string,
): Promise<string> {
  const base = slugifyName(fullName);
  let slug = base;
  for (let n = 2; n <= 99; n++) {
    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("public_slug", slug)
      .limit(1);
    if (!data?.length) return slug;
    slug = `${base}-${n}`;
  }
  return `${base}-${Date.now()}`;
}

/**
 * Coach unlinks a pupil: their profiles.coach_id is set to null,
 * but ONLY where the pupil id matches AND coach_id is this coach.
 * Nothing is deleted — all of the pupil's history (swings,
 * bookings, payments, practice, Combine) stays in place, and the
 * pupil keeps their account (they can join another coach with a
 * new invite code). Returns an error when the pupil is not one
 * of this coach's.
 */
export async function removePupil(
  _prev: SettingsResult,
  fd: FormData,
): Promise<SettingsResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const pupilId = str(fd, "pupil_id");
  if (!pupilId) {
    return { ok: false, error: "Pick a pupil to remove first." };
  }
  // Coach billing — a frozen coach cannot remove a pupil. (The
  // other settings actions in this file — profile, diary hours,
  // prices, rewards, notifications, photo/logo — are the coach's
  // own setup, not coaching, so they stay open when frozen.)
  if (!(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .update({ coach_id: null })
    .eq("id", pupilId)
    .eq("role", "pupil")
    .eq("coach_id", session.userId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) {
    return { ok: false, error: "That pupil is not one of yours." };
  }
  revalidatePath("/coach/settings");
  revalidatePath("/coach");
  return { ok: true };
}
