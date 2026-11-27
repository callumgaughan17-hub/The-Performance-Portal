import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Performance Portal — TPP",
  description:
    "Coach and pupil hub: swing video, drills, Trackman Combine, Targets & Goals, booking, messaging and Rewards.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB">
      <body>
        <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-16 sm:max-w-lg">
          <header className="flex items-center gap-3 py-5">
            <div
              aria-hidden
              className="flex h-11 w-11 items-center justify-center rounded-full bg-masters-600 text-lg font-bold text-white ring-2 ring-azalea-400"
            >
              TPP
            </div>
            <div>
              <p className="text-base font-bold leading-tight text-masters-800">
                The Performance Portal
              </p>
              <p className="text-xs text-slate-500">
                Masters green · pink azalea
              </p>
            </div>
          </header>
          <main>{children}</main>
          <footer className="mt-10 border-t border-slate-200 pt-4 text-center text-xs text-slate-400">
            TPP — Stage 1 foundation · free beta · no payments live yet
          </footer>
        </div>
      </body>
    </html>
  );
}
