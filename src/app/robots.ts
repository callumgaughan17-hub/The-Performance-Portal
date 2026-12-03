import type { MetadataRoute } from "next";

/**
 * Robots — let Google crawl the public site, keep the signed-in
 * areas out of the index (they need a login and carry private data).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/coach", "/pupil", "/sign-in", "/sign-up", "/api"],
      },
    ],
    sitemap: "https://www.theperformanceportal.co.uk/sitemap.xml",
  };
}
