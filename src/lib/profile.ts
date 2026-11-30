import type { ProfileRow } from "@/lib/stage2";

/**
 * Pupil profile fields (coach settings stage).
 *
 * Added by `supabase/schema-settings.sql` (run after
 * schema-stage3.sql and schema-lesson-notes.sql) on
 * public.profiles — exact column names:
 *   home_club text, handedness text ('left' | 'right', nullable),
 *   about text, years_playing integer.
 * full_name already exists on profiles; current handicap does NOT
 * live here — it lives in targets_goals.current_handicap and is
 * shown read-only on the profile page, never edited there.
 */
export type PupilProfileFields = {
  home_club: string | null;
  handedness: "left" | "right" | null;
  about: string | null;
  years_playing: number | null;
};

/** A profile row, with the settings columns when they exist. */
export type ProfileWithDetails = ProfileRow & Partial<PupilProfileFields>;

/**
 * Read the profile-detail fields off a row defensively: before
 * schema-settings.sql has been run the columns do not exist, so a
 * `select("*")` row simply has no such keys — that degrades to
 * empty fields, never a crash. A value of the wrong shape (e.g. a
 * stray string in years_playing) is treated as unset too.
 */
export function profileDetails(row: ProfileRow): PupilProfileFields {
  const r = row as unknown as Record<string, unknown>;
  const homeClub = typeof r.home_club === "string" ? r.home_club : null;
  const handedness =
    r.handedness === "left" || r.handedness === "right" ? r.handedness : null;
  const about = typeof r.about === "string" ? r.about : null;
  const yearsPlaying =
    typeof r.years_playing === "number" &&
    Number.isInteger(r.years_playing) &&
    r.years_playing >= 0 &&
    r.years_playing <= 80
      ? r.years_playing
      : null;
  return {
    home_club: homeClub,
    handedness,
    about,
    years_playing: yearsPlaying,
  };
}

/** "Left" / "Right" / "Not set" label for a handedness value. */
export function handednessLabel(h: "left" | "right" | null): string {
  if (h === "left") return "Left-handed";
  if (h === "right") return "Right-handed";
  return "Not set";
}
