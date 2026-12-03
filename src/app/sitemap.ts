import type { MetadataRoute } from "next";

/**
 * Sitemap for Google indexing — public pages only.
 *
 * Everything behind sign-in (/coach, /pupil, /sign-in, /sign-up, /api)
 * is deliberately left out: Google cannot use it and should not index it.
 * The canonical base is https://www.theperformanceportal.co.uk (the apex
 * 308-redirects to www).
 */
const BASE = "https://www.theperformanceportal.co.uk";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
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
  ];
}
