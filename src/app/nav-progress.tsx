"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Top progress bar — the loading indicator you actually see.
  *
  * loading.tsx only appears once Next starts rendering the next
  * page, and on this app a tap can sit for seconds with the old
  * page just lingering (cold server, slow fetch) before that
  * happens. This bar is driven by the tap itself: any tap on an
  * internal link shows it, and it hides as soon as the new page
  * arrives. A 150ms grace stops instant navigations flashing it,
  * and a 10s safety timeout stops it ever sticking. */
export default function NavProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [show, setShow] = useState(false);
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The new page arrived — hide, whatever triggered it.
  useEffect(() => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setShow(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement).closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      if (anchor.getAttribute("target") === "_blank") return;
      // Same-page anchor jump — no navigation, no bar.
      const url = new URL(href, window.location.origin);
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      )
        return;
      if (showTimer.current) clearTimeout(showTimer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      showTimer.current = setTimeout(() => setShow(true), 150);
      hideTimer.current = setTimeout(() => setShow(false), 10000);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      if (showTimer.current) clearTimeout(showTimer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  if (!show) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-masters-100"
      aria-hidden="true"
    >
      <div className="nav-progress-bar h-full w-1/3 bg-gradient-to-r from-gold-bright via-gold to-masters-500" />
    </div>
  );
}
