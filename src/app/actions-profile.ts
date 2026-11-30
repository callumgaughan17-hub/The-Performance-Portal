"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";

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
 * a link to /pupil/combine to change it.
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
    if (/home_club|handedness|about|years_playing/.test(error.message)) {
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
  return { ok: true };
}
