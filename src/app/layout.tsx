import type { Metadata } from "next";
import Link from "next/link";
import { Playfair_Display } from "next/font/google";
import SiteHeader from "./site-header";
import "./globals.css";

const display = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: "The Performance Portal — TPP",
  description:
    "Coach and pupil hub: swing video, drills, Trackman Combine, Targets & Goals, booking, messaging and Rewards.",
  icons: { icon: "/tpp-logo.png" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB">
      <body className={display.variable}>
        <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-16 sm:max-w-lg">
          <SiteHeader />
          <main>{children}</main>
          <footer className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            TPP · pupil plans £12/month and lesson payments in Stripe test mode only — no real money moves
            <span className="mt-2 block">
              <Link href="/privacy" className="font-semibold text-masters-700 underline">Privacy</Link>
            </span>
          </footer>
        </div>
      </body>
    </html>
  );
}
