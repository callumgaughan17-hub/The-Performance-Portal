"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

/** One collapsible section of the coach Settings page — tap the
    heading and the section opens/closes like a dropdown, so the
    page isn't nine fully-expanded sections long. Diary hours is
    open by default; the rest start collapsed. Toggles are
    independent: opening one never closes another.
    The heading keeps the SectionHeading look (Playfair serif +
    emerald-to-gold bar) with a chevron that rotates when open.
    The content is rendered only while open, and the button is a
    real <button> (min 44px tall, aria-expanded) so it works by
    touch and keyboard. Server-rendered children (forms etc.) are
    passed straight through, so the page stays a Server Component
    and every form keeps working exactly as before.
    The heading is a dark-green button with gold text — the
    Masters look, matching the dashboard tiles. */

export default function SettingsSection({
  title,
  defaultOpen = false,
  contentClassName = "space-y-4 pt-4",
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  /** Spacing inside the open panel — mirrors the section's old
      space-y value, plus matching top padding for the gap under
      the heading (e.g. "space-y-4 pt-4"). */
  contentClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <section className="card">
      <h2 className="font-display text-[22px] leading-7">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-masters-800 px-3 py-2.5 text-left text-gold-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
        >
          <span className="flex-1">{title}</span>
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
      </h2>
      {open ? (
        <div id={panelId} className={contentClassName}>
          {children}
        </div>
      ) : null}
    </section>
  );
}
