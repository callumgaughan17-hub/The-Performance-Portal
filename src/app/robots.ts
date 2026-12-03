import type { MetadataRoute } from "next";

/**
 * Robots — let Google crawl the public site, keep the signed-in
 * areas out of the index (they need a login and carry private data).
 *
 * NOTE: robots.txt matches by prefix, so "Disallow: /coach" would
 * also block "/coaches" — the public coach pages. The explicit
 * "Allow: /coaches" below is longer and therefore wins for the
 * coach pages, while /coach itself stays blocked.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/coaches"],
        disallow: ["/coach", "/pupil", "/sign-in", "/sign-up", "/api"],
      },
    ],
    sitemap: "https://www.theperformanceportal.co.uk/sitemap.xml",
  };
}
