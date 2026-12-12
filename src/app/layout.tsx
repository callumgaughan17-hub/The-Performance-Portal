import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { Analytics } from "@vercel/analytics/react";
import { IBM_Plex_Sans, IBM_Plex_Serif } from "next/font/google";
import SiteHeader from "./site-header";
import BottomNav, { BottomNavSpacer } from "./bottom-nav";
import NavProgress from "./nav-progress";
import SessionKeeper from "./session-keeper";
import NativeZoomLock from "./native-zoom-lock";
import { getSessionProfile } from "@/lib/stage2";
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
  // Website keeps normal browser zoom. Inside the native app,
  // NativeZoomLock locks page zoom so pages stay framed; the
  // swing video player's own zoom is unaffected either way.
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
  icons: { icon: "/favicon-64.png", apple: "/apple-touch-icon.png" },
};

/**
 * Signed-in chrome (header menu, bottom nav, session keeper,
 * analytics exclusion) lives in Suspense slots below so the root
 * layout itself never reads cookies or auth. That lets public
 * pages prerender/stream their shell immediately instead of every
 * route waiting on an auth validation + profile query before the
 * first byte — the layout used to force the whole site dynamic.
 *
 * Signed-out visitors (no Supabase auth cookie) resolve instantly
 * with no network call. Signed-in requests share one
 * getSessionProfile() fetch between these slots and the page
 * itself (React cache in stage2.ts). The header fallback is the
 * signed-out header, same height, so there is no layout shift —
 * the hamburger simply appears when the slot resolves.
 */
async function authChrome() {
  const hasAuthCookie = cookies()
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!hasAuthCookie) {
    return { role: null, isFounder: false, skipAnalytics: false } as const;
  }
  const session = await getSessionProfile();
  const profile = session?.profile;
  const role =
    profile?.role === "coach" || profile?.role === "pupil"
      ? profile.role
      : null;
  return {
    role,
    isFounder: profile?.is_founder === true,
    // Coach, founder and test accounts are excluded from Vercel
    // Analytics so the stats count real pupils (and signed-out
    // prospects) only.
    skipAnalytics:
      profile?.role === "coach" ||
      profile?.is_founder === true ||
      (typeof profile?.email === "string" &&
        profile.email.includes("-test@")),
  } as const;
}

async function HeaderSlot() {
  const { role, isFounder } = await authChrome();
  return (
    <>
      {/* Proactive session refresh — keeps the login alive past
        the 1-hour access token (see session-keeper.tsx). */}
      {role ? <SessionKeeper /> : null}
      <SiteHeader role={role} isFounder={isFounder} />
    </>
  );
}

/** Extra bottom room on mobile while the bottom nav is shown, so
 * it never covers the footer or content. */
async function NavSpacerSlot() {
  const { role } = await authChrome();
  return role ? <BottomNavSpacer /> : null;
}

async function BottomNavSlot() {
  const { role } = await authChrome();
  return role ? <BottomNav role={role} /> : null;
}

async function AnalyticsSlot() {
  const { skipAnalytics } = await authChrome();
  // Vercel Web Analytics — cookieless page views + unique
  // visitors, free on Hobby up to 50K events/month.
  return skipAnalytics ? null : <Analytics />;
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB" className={`${plexSans.variable} ${plexSerif.variable}`}>
      <body>
        <NativeZoomLock />
        {/* Tap-driven loading bar — shows on every internal link
          tap while the next page loads (see nav-progress.tsx).
          Suspense is required because it reads the search params. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-16 sm:max-w-lg md:max-w-3xl md:px-6 lg:max-w-5xl xl:max-w-6xl">
          <Suspense fallback={<SiteHeader role={null} />}>
            <HeaderSlot />
          </Suspense>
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
          <Suspense fallback={null}>
            <NavSpacerSlot />
          </Suspense>
        </div>
        <Suspense fallback={null}>
          <BottomNavSlot />
        </Suspense>
        <Suspense fallback={null}>
          <AnalyticsSlot />
        </Suspense>
      </body>
    </html>
  );
}
