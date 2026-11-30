/**
 * Canonical public URL of the site, for links shown to users
 * (invite links). The Vercel env var NEXT_PUBLIC_APP_URL still
 * holds the .vercel.app address, so map that host to the custom
 * domain — and strip any trailing slash. A trailing slash plus
 * "/join" is what produced the double-slash invite links
 * (https://the-performance-portal.vercel.app//join?code=…).
 * Localhost is left alone for local dev; anything unparseable
 * falls back to the canonical domain.
 */
export const CANONICAL_APP_URL = "https://www.theperformanceportal.co.uk";

export function publicAppUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  if (!raw) return CANONICAL_APP_URL;
  try {
    const u = new URL(raw);
    if (u.hostname === "the-performance-portal.vercel.app") {
      return CANONICAL_APP_URL;
    }
    return u.origin;
  } catch {
    return CANONICAL_APP_URL;
  }
}

/** Full invite link for a code — single slash, canonical domain. */
export function inviteLink(code: string): string {
  return `${publicAppUrl()}/join?code=${encodeURIComponent(code)}`;
}
