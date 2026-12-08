"use client";

import { useState } from "react";
import type { ReactNode } from "react";

/** One pupil on the coach dashboard — collapsed to a single row
    (avatar, name, key pills) by default, tap to expand the full
    card. Same collapsible pattern as SettingsSection: starts
    closed, toggles are independent, and the content stays mounted
    while closed (hidden, not unmounted) so nothing inside it
    resets. The header is a real <button> (min 44px tall,
    aria-expanded) so it works by touch and keyboard. */
export default function PupilRow({
  header,
  children,
}: {
  /** Compact row shown while collapsed: avatar, name, key pills. */
  header: ReactNode;
  /** Full card body shown when expanded. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="card box-dark">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-3 text-left"
      >
        <span className="min-w-0 flex-1">{header}</span>
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className={`h-5 w-5 shrink-0 text-gold-bright transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path
            d="M6 9l6 6 6-6"
            stroke="currentColor"
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <div className={open ? "mt-3 border-t border-white/10 pt-3" : "hidden"}>
        {children}
      </div>
    </div>
  );
}
