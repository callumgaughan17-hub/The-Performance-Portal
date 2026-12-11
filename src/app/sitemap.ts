import type { MetadataRoute } from "next";
import { listPublicCoaches } from "@/lib/public-coaches";

/**
 * Sitemap for Google indexing — public pages only.
 *
 * Everything behind sign-in (/coach, /pupil, /sign-in, /sign-up, /api)
 * is deliberately left out: Google cannot use it and should not index it.
 * The canonical base is https://www.theperformanceportal.co.uk (the apex
 * 308-redirects to www).
 *
 * Force-dynamic: the coach list changes whenever a coach switches
 * their public page on or off, so this is built live on each request
 * rather than once at deploy time. The public-coaches query fails
 * gracefully (empty list) until supabase/schema-public-coach-pages.sql
 * has been run — the sitemap then just lists the static pages.
 */

export const dynamic = "force-dynamic";

const BASE = "https://www.theperformanceportal.co.uk";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    {
      url: `${BASE}/`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${BASE}/privacy`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${BASE}/delete-account`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${BASE}/coaches`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.7,
    },
  ];
  const coaches = await listPublicCoaches();
  for (const coach of coaches) {
    if (!coach.public_slug) continue;
    entries.push({
      url: `${BASE}/coaches/${coach.public_slug}`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }
  return entries;
}
