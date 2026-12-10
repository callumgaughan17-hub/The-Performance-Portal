import { createClient, createAdminClient } from "@/lib/supabase/server";

export { VIDEO_LIMITS, formatBytes } from "@/lib/video";

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  role: "coach" | "pupil";
  is_founder: boolean;
  coach_id: string | null;
  pupil_tier: "free" | "paid";
  /** True when Paid was gifted by the coach (Stage 9) — the Stripe
   * webhook must never downgrade a gifted pupil. Undefined until
   * schema-stage9.sql has been run; read as "not gifted" then. */
  paid_gifted?: boolean | null;
  invite_code: string | null;
  /** Tracking system the coach/pupil uses (schema-launch-monitor.sql):
   * 'trackman' | 'flightscope' | 'skytrak' | 'foresight' | 'mixed' |
   * 'none'. Undefined until that SQL has been run; read as
   * 'trackman' then (all data so far is Trackman). */
  launch_monitor?: string | null;
  /** Connected Stripe Express account id for this coach
   * (schema-stripe-connect.sql). Null until the coach connects
   * Stripe — lesson/package money goes to that account, not the
   * platform. Pupils never have one. */
  stripe_account_id?: string | null;
  /** Public profile photo URL (schema-coach-photo.sql). Null until
   * the coach uploads one in Coach Settings. Shown on the public
   * coach page and to the coach's pupils. */
  photo_url?: string | null;
};

/** The signed-in user + their profile row, or null.
 * Returns null (instead of throwing) when Supabase is not configured
 * or the session is missing — pages then redirect to /sign-in, the
 * same behaviour as the Stage 1 dashboards. */
export async function getSessionProfile(): Promise<{ userId: string; profile: ProfileRow } | null> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: profile } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    if (!profile) return null;
    return { userId: user.id, profile: profile as ProfileRow };
  } catch {
    return null;
  }
}

/** A pupil row the caller is allowed to work with: the pupil
 * themselves, or a coach whose coach_id matches. Returns the pupil
 * profile or null. */
export async function getScopedPupil(
  pupilId: string,
  caller: { userId: string; profile: ProfileRow },
): Promise<ProfileRow | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("*")
    .eq("id", pupilId)
    .eq("role", "pupil")
    .single();
  if (!data) return null;
  const pupil = data as ProfileRow;
  if (caller.profile.role === "pupil") {
    return pupil.id === caller.userId ? pupil : null;
  }
  // Coach: only their own pupils.
  return pupil.coach_id === caller.userId ? pupil : null;
}

/** Signed playback URL for a video in the private bucket (1 hour). */
async function getStorageVideoUrl(videoPath: string | null): Promise<string | null> {
  if (!videoPath) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from("swing-videos")
    .createSignedUrl(videoPath, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** Signed playback URL for a swing video (private bucket, 1 hour). */
export async function getSwingVideoUrl(videoPath: string | null): Promise<string | null> {
  return getStorageVideoUrl(videoPath);
}

/** Signed playback URL for a drill demo video (same bucket, 1 hour). */
export async function getDrillVideoUrl(videoPath: string | null): Promise<string | null> {
  return getStorageVideoUrl(videoPath);
}
