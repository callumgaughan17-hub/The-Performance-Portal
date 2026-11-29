import type { Metadata } from "next";
import { Playfair_Display } from "next/font/google";
import Image from "next/image";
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
          <header className="flex items-center gap-3 py-5">
            <Image
              src="/tpp-logo.png"
              alt="The Performance Portal logo"
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-full ring-2 ring-azalea-400"
              priority
            />
            <div>
              <p className="font-display text-xl font-bold leading-tight text-masters-800">
                The <em className="text-azalea-800">Performance</em> Portal
              </p>
              <p className="text-xs text-slate-600">Coach &amp; pupil hub</p>
            </div>
          </header>
          <main>{children}</main>
          <footer className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
            TPP · pupil plans £12/month and lesson payments in Stripe test mode only — no real money moves
          </footer>
        </div>
      </body>
    </html>
  );
}
