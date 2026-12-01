import withPWA from "@ducanh2912/next-pwa";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No image optimisation config needed for Stage 1.
  // Video storage / Stripe are Stage 2+ and are not wired in here.
};

// PWA: generates the service worker (public/sw.js) at build time and
// registers it. Disabled in development so local work is never served
// stale. Runtime caching is the next-pwa default: app shell and static
// assets cached, pages and API calls network-first (no stale data).
export default withPWA({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
})(nextConfig);
