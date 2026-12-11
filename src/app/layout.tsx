import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/react";
import { IBM_Plex_Sans, IBM_Plex_Serif } from "next/font/google";
import SiteHeader from "./site-header";
import BottomNav from "./bottom-nav";
import NavProgress from "./nav-progress";
import SessionKeeper from "./session-keeper";
import { createClient } from "@/lib/supabase/server";
import "./globals.css";

/* Dashboard Redesign Mockup typefaces — IBM Plex Sans for body,
   IBM Plex Serif for display/headings and big numbers. */
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});
const plexSerif = IBM_Plex_Serif({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-display",
});

export const viewport: Viewport = {
  themeColor: "#007e3f",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://www.theperformanceportal.co.uk"),
  title: "The Performance Portal — TPP",
  description:
    "Coach & Client Hub: swing video, drills, Trackman Combine, Targets & Goals, booking, messaging and Rewards.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "TPP",
    statusBarStyle: "default",
  },
  icons: { icon: "/tpp-logo-badge-sheen.png", apple: "/apple-touch-icon.png" },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Signed-in role, for the mobile bottom nav and the header menu.
  // Any failure (Supabase not configured, signed out) just means no
  // nav. The same profile row also decides whether Vercel Analytics is
  // rendered: coach, founder and test accounts are excluded so the
  // stats count real pupils (and signed-out prospects) only.
  let role: "coach" | "pupil" | null = null;
  let isFounder = false;
  let skipAnalytics = false;
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, is_founder, email")
        .eq("id", user.id)
        .single();
      if (profile?.role === "coach" || profile?.role === "pupil") {
        role = profile.role;
      }
      isFounder = profile?.is_founder === true;
      skipAnalytics =
        profile?.role === "coach" ||
        profile?.is_founder === true ||
        (typeof profile?.email === "string" &&
          profile.email.includes("-test@"));
    }
  } catch {
    role = null;
    skipAnalytics = false;
  }

  return (
    <html lang="en-GB" className={`${plexSans.variable} ${plexSerif.variable}`}>
      <body>
        {/* Tap-driven loading bar — shows on every internal link
          tap while the next page loads (see nav-progress.tsx).
          Suspense is required because it reads the search params. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {/* Proactive session refresh — keeps the login alive past
          the 1-hour access token (see session-keeper.tsx). */}
        {role ? <SessionKeeper /> : null}
        <div
          className={`mx-auto min-h-screen w-full max-w-md px-4 sm:max-w-lg md:max-w-3xl md:px-6 lg:max-w-5xl xl:max-w-6xl ${
            // Extra bottom room on mobile while the bottom nav is shown,
            // so it never covers the footer or content.
            role ? "pb-32 md:pb-16" : "pb-16"
          }`}
        >
          <SiteHeader role={role} isFounder={isFounder} />
          <main>{children}</main>
          <footer className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            TPP · pupil plans £14.99/month and lesson payments in Stripe test mode only — no real money moves
            <span className="mt-2 block">
              Trackman, FlightScope, SkyTrak and Foresight are trade marks of
              their respective owners. The Performance Portal is not affiliated
              with or endorsed by them.
            </span>
            <span className="mt-2 block">
              <Link href="/privacy" className="font-semibold text-masters-700 underline">Privacy</Link>
            </span>
          </footer>
        </div>
        {role ? <BottomNav role={role} /> : null}
        {/* Vercel Web Analytics — cookieless page views + unique
          visitors, free on Hobby up to 50K events/month.
          Skipped for coach, founder and test accounts so the stats
          count real pupils (and signed-out prospects) only. */}
        {skipAnalytics ? null : <Analytics />}
      </body>
    </html>
  );
}
