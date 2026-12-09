import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor wrapper for The Performance Portal.
 *
 * The app is a live-site wrapper: TPP is a dynamic Next.js app (server
 * actions, Supabase auth), so it cannot be statically exported. The
 * native apps load the live site at theperformanceportal.co.uk and the
 * Capacitor bridge is injected into the WebView, which is how the app
 * knows it is running natively (see src/lib/native-app.ts).
 *
 * webDir is only used by `cap sync` to copy local assets into the
 * native projects; the live site is served from server.url at runtime.
 */
const config: CapacitorConfig = {
  appId: "uk.co.theperformanceportal.app",
  appName: "The Performance Portal",
  webDir: "public",
  server: {
    url: "https://www.theperformanceportal.co.uk",
    cleartext: false,
    // In-app links stay inside the WebView; anything else (e.g. Stripe
    // Checkout, opened from the website in a browser) opens externally.
    allowNavigation: [
      "www.theperformanceportal.co.uk",
      "theperformanceportal.co.uk",
    ],
  },
  ios: {
    // Keep web content below the status bar / notch.
    contentInset: "always",
  },
};

export default config;
