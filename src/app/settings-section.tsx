"use client";

import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";

/** One collapsible section — tap the heading and the section
    opens/closes like a dropdown, so a page isn't several
    fully-expanded sections long. Everything starts collapsed
    unless defaultOpen is set, and state resets on every visit
    (no persistence anywhere).
    Toggles are independent: opening one never closes another.
    The heading is a dark-green button with gold text — the
    Masters look, matching the dashboard tiles — with a chevron
    that rotates when open, and an optional small summary
    (e.g. "2 of 3 done") shown in the header so a collapsed
    section still tells you its status.
    The content stays mounted while closed (hidden, not
    unmounted) so in-progress form edits survive collapsing.
    The button is a real <button> (min 44px tall, aria-expanded)
    so it works by touch and keyboard. Server-rendered children
    (forms etc.) are passed straight through, so the page stays
    a Server Component and every form keeps working exactly as
    before.
    Pass `id` to make the section deep-linkable: loading the page
    with #<id> in the URL opens that section. */

export default function SettingsSection({
  title,
  summary,
  defaultOpen = false,
  id,
  contentClassName = "space-y-4 pt-4",
  children,
}: {
  title: string;
  /** Small live summary shown in the header next to the title,
      e.g. "2 of 3 done" or "3 ready". */
  summary?: ReactNode;
  defaultOpen?: boolean;
  /** Anchor id for deep-linking: a URL ending #<id> opens this
      section on load. */
  id?: string;
  /** Spacing inside the open panel — mirrors the section's old
      space-y value, plus matching top padding for the gap under
      the heading (e.g. "space-y-4 pt-4"). */
  contentClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  // Deep-link: open this section when the page loads with #<id>,
  // or when the hash changes to #<id> while already on the page
  // (e.g. the dashboard's "Needs your attention → #at-risk" link).
  useEffect(() => {
    if (!id) return;
    const openIfHashed = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    openIfHashed();
    window.addEventListener("hashchange", openIfHashed);
    return () => window.removeEventListener("hashchange", openIfHashed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="card box-dark" id={id}>
      <h2 className="font-display text-[22px] leading-7">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-xl btn-green px-3 py-2.5 text-left text-gold-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
        >
          <span className="flex-1">{title}</span>
          {summary ? (
            <span className="min-w-0 text-right font-sans text-sm font-normal opacity-80">
              {summary}
            </span>
          ) : null}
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
      <div id={panelId} className={`${contentClassName}${open ? "" : " hidden"}`}>
        {children}
      </div>
    </section>
  );
}
