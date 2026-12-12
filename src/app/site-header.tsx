"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/* Site header. On the home page the hero already carries the full name,
   so the header shows just the logo there; every other page keeps the
   full title + subtitle. The whole brand block links home — and the
   home page redirects a signed-in user to their dashboard by role
   (coach → /coach, pupil → /pupil), so the logo is a "back to
   dashboard" button for anyone signed in.

   Signed-in users also get a green hamburger on the right: it opens a
   slide-in menu with the same sections the dashboards used to list
   under "Everything else". The role comes from the server layout,
   exactly like the mobile bottom nav, so the button never renders
   for signed-out visitors. */

type MenuLink = { href: string; label: string; foundersOnly?: boolean };

const COACH_LINKS: MenuLink[] = [
  { href: "/coach", label: "Dashboard" },
  { href: "/coach/diary", label: "Diary" },
  { href: "/coach/swings", label: "Swings" },
  { href: "/coach#pupils", label: "My pupils" },
  { href: "/coach/practice", label: "Practice & Drills" },
  { href: "/coach/test-area", label: "Test centre" },
  { href: "/coach/group-sessions", label: "Group sessions" },
  { href: "/coach/performance", label: "Performance & stats" },
  { href: "/coach/messages", label: "Messages" },
  { href: "/coach/inbox", label: "Inbox" },
  { href: "/coach/rewards", label: "Rewards & leaderboard" },
  { href: "/coach/settings", label: "Settings" },
  { href: "/owner", label: "Owner dashboard", foundersOnly: true },
];

const PUPIL_LINKS: MenuLink[] = [
  { href: "/pupil", label: "Dashboard" },
  { href: "/pupil/swings", label: "My swings" },
  { href: "/pupil/practice", label: "Practice & drills" },
  { href: "/pupil/test-area", label: "Test centre" },
  { href: "/pupil/performance", label: "Performance & stats" },
  { href: "/pupil/practice", label: "Log practice" },
  { href: "/pupil/practice", label: "Log a round" },
  { href: "/pupil/messages", label: "Messages" },
  { href: "/pupil/inbox", label: "Inbox" },
  { href: "/pupil/rewards", label: "Rewards" },
  { href: "/pupil/bookings", label: "Bookings" },
  { href: "/pupil/profile", label: "Profile" },
];

export default function SiteHeader({
  role,
  isFounder,
}: {
  role: "coach" | "pupil" | null;
  isFounder?: boolean;
}) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  // Darts has its own scroll menu, so inside /darts the golf hamburger
  // is hidden and the logo returns to the darts dashboard instead of
  // bouncing to the golf dashboard via "/".
  const inDarts = pathname?.startsWith("/darts") ?? false;
  const [open, setOpen] = useState(false);

  // Close the menu on navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Escape closes; lock body scroll while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open ]);

  const links = role === "coach" ? COACH_LINKS : PUPIL_LINKS;
  const visibleLinks = links.filter((l) => !l.foundersOnly || isFounder);

  const isActive = (href: string) => {
    // Anchor links (My pupils → /coach#pupils) never take the active style.
    if (href.includes("#")) return false;
    return pathname === href;
  };

  return (
    <header className="sticky top-0 z-40 flex items-center gap-3 bg-masters-50 py-5">
      <Link href={inDarts ? "/darts" : "/"} aria-label="Back to dashboard" className="flex items-center gap-3">
        <Image
          src={inDarts ? "/tpp-darts-logo.png" : "/tpp-logo-badge-sheen.png"}
          alt="The Performance Portal logo"
          width={48}
          height={48}
          className="h-12 w-12 shrink-0"
          priority
        />
        {!isHome && (
          <div>
            <p className="font-display text-xl font-bold leading-tight text-masters-800">
              The <em className="text-gold">Performance</em> Portal
            </p>
            <p className="text-xs text-slate-600">Coach &amp; Client Hub</p>
          </div>
        )}
      </Link>

      {role && !inDarts ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="ml-auto flex h-11 w-11 shrink-0 flex-col items-center justify-center gap-[5px] rounded-full border border-masters-200 bg-white/80"
        >
          <span aria-hidden className="block h-[3px] w-5 rounded bg-masters-700" />
          <span aria-hidden className="block h-[3px] w-5 rounded bg-masters-700" />
          <span aria-hidden className="block h-[3px] w-5 rounded bg-masters-700" />
        </button>
      ) : null}

      {role && !inDarts && open
        ? createPortal(
            <div className="fixed inset-0 z-50">
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
                className="absolute inset-0 h-full w-full cursor-default bg-black/60"
              />
              <aside
                role="dialog"
                aria-label="Menu"
                className="box-dark absolute right-0 top-0 flex h-full w-80 max-w-[85vw] flex-col overflow-y-auto border-l-2 border-[#d7b248] bg-[#234230] text-[#eef3ee] shadow-2xl"
              >
                <div className="flex items-center justify-between px-5 pb-2 pt-5">
                  <p className="text-sm font-bold uppercase tracking-[0.08em] text-[#d7b248]">
                    Menu
                  </p>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close menu"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-xl font-bold text-[#eef3ee] hover:bg-[#2f5d42]"
                  >
                    ×
                  </button>
                </div>
                <nav aria-label={role === "coach" ? "Coach sections" : "Pupil sections"}>
                  {visibleLinks.map((l) => (
                    <Link
                      key={l.label}
                      href={l.href}
                      onClick={() => setOpen(false)}
                      aria-current={isActive(l.href) ? "page" : undefined}
                      className={`block border-b border-[#55876a] px-5 py-3.5 text-[15px] ${
                        isActive(l.href)
                          ? "font-bold text-[#d7b248]"
                          : "font-medium text-[#eef3ee] hover:bg-[#2f5d42]"
                      }`}
                    >
                      {l.label}
                    </Link>
                  ))}
                </nav>
              </aside>
            </div>,
            document.body,
          )
        : null}
    </header>
  );
}
