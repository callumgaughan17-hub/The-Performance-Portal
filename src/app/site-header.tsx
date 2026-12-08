"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

/* Site header. On the home page the hero already carries the full name,
   so the header shows just the logo there; every other page keeps the
   full title + subtitle. The whole brand block links home — and the
   home page redirects a signed-in user to their dashboard by role
   (coach → /coach, pupil → /pupil), so the logo is a "back to
   dashboard" button for anyone signed in. */
export default function SiteHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";

  return (
    <header className="sticky top-0 z-40 flex items-center gap-3 bg-masters-50 py-5">
      <Link href="/" aria-label="Back to dashboard" className="flex items-center gap-3">
        <Image
          src="/tpp-logo-badge-sheen.png"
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
    </header>
  );
}
