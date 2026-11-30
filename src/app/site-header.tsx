"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";

/* Site header. On the home page the hero already carries the full name,
   so the header shows just the logo there; every other page keeps the
   full title + subtitle. */
export default function SiteHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";

  return (
    <header className="sticky top-0 z-40 flex items-center gap-3 bg-masters-50 py-5">
      <Image
        src="/tpp-logo.png"
        alt="The Performance Portal logo"
        width={48}
        height={48}
        className="h-12 w-12 shrink-0 rounded-full ring-2 ring-azalea-400"
        priority
      />
      {!isHome && (
        <div>
          <p className="font-display text-xl font-bold leading-tight text-masters-800">
            The <em className="text-azalea-800">Performance</em> Portal
          </p>
          <p className="text-xs text-slate-600">Coach &amp; pupil hub</p>
        </div>
      )}
    </header>
  );
}
