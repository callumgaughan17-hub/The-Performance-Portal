"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/* In-section navigation for the hidden darts module. A pill bar at
   the top of every /darts page rather than a second bottom bar —
   the golf bottom nav already owns the bottom of the screen.
   TPP colours only: deep green bar, gold active pill. */
const TABS = [
  { href: "/darts", label: "Dashboard" },
  { href: "/darts/scorer", label: "Scorer" },
  { href: "/darts/test-centre", label: "Test Centre" },
  { href: "/darts/stats", label: "Stats" },
  { href: "/darts/drills", label: "Drills" },
  { href: "/darts/import", label: "Import" },
  { href: "/darts/coach", label: "Coach" },
] as const;

export default function DartsNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Darts sections"
      className="flex gap-1.5 overflow-x-auto rounded-2xl border border-gold/60 bg-masters-900 p-1.5"
    >
      {TABS.map((tab) => {
        const active =
          tab.href === "/darts"
            ? pathname === "/darts"
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "whitespace-nowrap rounded-xl bg-gold-bright px-3 py-2 text-sm font-bold text-[#1c1917]"
                : "whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold text-white/85 hover:bg-white/10"
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
