"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/* Mobile bottom tab bar — signed-in users only, hidden on md and up.
   The role comes from the server layout, so the bar never renders
   for signed-out visitors (landing, sign-in, sign-up). */
const TABS = {
  coach: [
    { href: "/coach", label: "Dashboard", icon: "⌂" },
    { href: "/coach/swings", label: "Swings", icon: "▶" },
    { href: "/coach/diary", label: "Lessons", icon: "▦" },
    { href: "/coach/messages", label: "Messages", icon: "✉" },
    { href: "/coach/inbox", label: "Inbox", icon: "▤" },
    { href: "/coach/rewards#board", label: "Rewards", icon: "♛" },
  ],
  pupil: [
    { href: "/pupil", label: "Dashboard", icon: "⌂" },
    { href: "/pupil/swings", label: "Swings", icon: "▶" },
    { href: "/pupil/bookings", label: "Bookings", icon: "▦" },
    { href: "/pupil/messages", label: "Messages", icon: "✉" },
    { href: "/pupil/inbox", label: "Inbox", icon: "▤" },
    { href: "/pupil/rewards#board", label: "Rewards", icon: "♛" },
  ],
} as const;

/** Bottom room so the fixed tab bar never covers content. Renders
 * nothing inside /darts, where the tab bar itself is hidden. */
export function BottomNavSpacer() {
  const pathname = usePathname();
  if (pathname.startsWith("/darts")) return null;
  return <div className="h-16 md:hidden" />;
}

export default function BottomNav({ role }: { role: "coach" | "pupil" }) {
  const pathname = usePathname();
  // The hidden darts module has its own pill nav — the golf tab bar
  // would only confuse inside /darts (Stage 2, 12 Dec 2026).
  if (pathname.startsWith("/darts")) return null;
  const tabs = TABS[role];
  const home = `/${role}`;

  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-6 sm:max-w-lg">
        {tabs.map((t) => {
          // The Dashboard tab is active only on the dashboard itself;
          // the others stay active on their sub-pages too. A tab href
          // may carry a #section hash (Rewards → #board); compare
          // against the path part so the tab still lights up.
          const hrefPath = t.href.split("#")[0];
          const active =
            pathname === hrefPath ||
            (hrefPath !== home && pathname.startsWith(`${hrefPath}/`));
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
                active ? "text-masters-700" : "text-slate-500"
              }`}
            >
              <span aria-hidden className="text-lg leading-none">
                {t.icon}
              </span>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
