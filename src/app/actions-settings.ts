"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { isLaunchMonitor } from "@/lib/launch-monitor";
import { slugifyName } from "@/lib/public-coaches";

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
  const bio = str(fd, "bio");
  if (!fullName) {
    return { ok: false, error: "Add your display name first." };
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
    .update({ full_name: fullName, club, bio })
    .eq("id", session.userId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/settings");
  revalidatePath("/coach");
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
  revalidatePath("/coach/leaderboard");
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
