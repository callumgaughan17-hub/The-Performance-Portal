/**
 * Public coach pages — everything a stranger on the internet may
 * see, nothing else.
 *
 * SAFETY: these queries read ONLY the public_coach_pages /
 * public_coach_packages views (supabase/schema-public-coach-pages.sql).
 * They expose safe columns only — no email addresses, no pupil
 * data, no Stripe ids, no diary. Never point a public page at
 * profiles or lesson_packages directly: profiles RLS requires
 * sign-in, and a direct select would also risk leaking the email
 * column into public HTML.
 *
 * Every query is failure-tolerant: the views only exist once the
 * SQL has been run, so until then these return the empty result
 * and the public pages show their empty state instead of crashing.
 */

import { unstable_cache } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { effectivePackages } from "@/lib/pricing";

/**
 * Cookieless anon client for the public views. Unlike the
 * auth-aware server client it never reads cookies, so callers
 * stay cacheable (the home page shows the coach directory and
 * must not go dynamic for it). The views are anon-readable and
 * expose safe columns only.
 */
function createPublicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createSupabaseClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** One row of the public_coach_pages view. */
export type PublicCoach = {
  id: string;
  full_name: string | null;
  public_slug: string | null;
  club: string | null;
  bio: string | null;
  years_playing: number | null;
  launch_monitor: string | null;
  invite_code: string | null;
  /** Coach's public profile photo URL — null until they upload one. */
  photo_url: string | null;
  /** Where the coach is based (e.g. "Rotherham, South Yorkshire") — null until they enter one. */
  location: string | null;
  /** Coach's own brand logo URL, uploaded in Coach Settings —
   * null until they upload one. Shown as a live lockup (TPP badge
   * × their logo) unless partnership_logo_url is set. */
  logo_url: string | null;
  /** Pre-made composite lockup image (TPP badge × coach logo,
   * gold ×) — null except for coaches whose lockup was made by
   * hand (currently the two founders). Shown instead of the live
   * lockup when set. */
  partnership_logo_url: string | null;
};

/** One row of the public_coach_packages view. */
export type PublicPackage = {
  id: number;
  coach_id: string | null;
  name: string;
  price_pence: number;
  lessons_count: number;
  duration_days: number;
  /** Lesson length the package buys (30 or 60 minutes). */
  duration_mins: number;
  blurb: string;
  includes: string;
  active: boolean;
};

const COACH_COLUMNS =
  "id, full_name, public_slug, club, bio, years_playing, launch_monitor, invite_code, photo_url, location, logo_url, partnership_logo_url";

const PACKAGE_COLUMNS =
  "id, coach_id, name, price_pence, lessons_count, duration_days, duration_mins, blurb, includes, active";

/** Slug for a coach page, from their display name: lowercase,
 * non-alphanumerics become hyphens, no leading/trailing hyphens.
 * Falls back to "coach" for a name with nothing usable in it. */
export function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "coach";
}

/** Every coach whose public page is on, A–Z by name. Cached for
 * 5 minutes so the home page can show the directory without a
 * database hit on every visit; a coach switching their page on
 * appears within that window. */
export const listPublicCoaches = unstable_cache(
  async (): Promise<PublicCoach[]> => {
    try {
      const supabase = createPublicClient();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("public_coach_pages")
        .select(COACH_COLUMNS)
        .order("full_name", { ascending: true });
      if (error || !data) return [];
      return data as PublicCoach[];
    } catch {
      return [];
    }
  },
  ["public-coaches"],
  { revalidate: 300 },
);

/** One public coach by slug, or null (unknown slug, page off, or
 * the SQL not run yet). Cached 5 minutes like the list — the slug
 * page calls this in generateMetadata and again in the page, and
 * uncached it was two database round trips per visit. */
export const getPublicCoach = unstable_cache(
  async (slug: string): Promise<PublicCoach | null> => {
  try {
    const supabase = createPublicClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from("public_coach_pages")
      .select(COACH_COLUMNS)
      .eq("public_slug", slug)
      .single();
    if (error || !data) return null;
    return data as PublicCoach;
  } catch {
    return null;
  }
  },
  ["public-coach"],
  { revalidate: 300 },
);

/** Every public package row (all coaches + shared templates).
 * The caller merges shared + own rows per coach — see
 * publicPackagesForCoach. Cached like listPublicCoaches. */
export const listPublicPackages = unstable_cache(
  async (): Promise<PublicPackage[]> => {
    try {
      const supabase = createPublicClient();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("public_coach_packages")
        .select(PACKAGE_COLUMNS);
      if (error || !data) return [];
      return data as PublicPackage[];
    } catch {
      return [];
    }
  },
  ["public-packages"],
  { revalidate: 300 },
);

/** The packages a stranger may see for one coach: shared templates
 * + the coach's own rows, merged by name with the coach's row
 * winning (so a hidden package stays hidden — its inactive own row
 * shadows the shared template), then active ones only, cheapest
 * first. Same merge as the pupil buy list. */
export async function publicPackagesForCoach(
  coachId: string,
): Promise<PublicPackage[]> {
  const rows = (await listPublicPackages()).filter(
    (p) => p.coach_id === null || p.coach_id === coachId,
  );
  return effectivePackages(rows).filter((p) => p.active);
}
