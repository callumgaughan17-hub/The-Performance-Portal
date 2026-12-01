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
    `tone` colours the section like the dashboard tiles and the
    landing pills — a soft tinted panel with the title in the
    matching dark shade. Omit it for the plain white look. */
type Tone =
  | "masters"
  | "green"
  | "amber"
  | "sky"
  | "violet"
  | "emerald"
  | "rose"
  | "teal"
  | "orange"
  | "lime"
  | "indigo"
  | "cyan"
  | "slate";

const TONE_CLASSES: Record<Tone, { card: string; title: string; chevron: string }> = {
  masters: { card: "", title: "text-masters-800", chevron: "text-masters-700" },
  green: { card: "border-green-200 bg-green-50", title: "text-green-800", chevron: "text-green-700" },
  amber: { card: "border-amber-200 bg-amber-50", title: "text-amber-800", chevron: "text-amber-700" },
  sky: { card: "border-sky-200 bg-sky-50", title: "text-sky-800", chevron: "text-sky-700" },
  violet: { card: "border-violet-200 bg-violet-50", title: "text-violet-800", chevron: "text-violet-700" },
  emerald: { card: "border-emerald-200 bg-emerald-50", title: "text-emerald-800", chevron: "text-emerald-700" },
  rose: { card: "border-rose-200 bg-rose-50", title: "text-rose-800", chevron: "text-rose-700" },
  teal: { card: "border-teal-200 bg-teal-50", title: "text-teal-800", chevron: "text-teal-700" },
  orange: { card: "border-orange-200 bg-orange-50", title: "text-orange-800", chevron: "text-orange-700" },
  lime: { card: "border-lime-200 bg-lime-50", title: "text-lime-800", chevron: "text-lime-700" },
  indigo: { card: "border-indigo-200 bg-indigo-50", title: "text-indigo-800", chevron: "text-indigo-700" },
  cyan: { card: "border-cyan-200 bg-cyan-50", title: "text-cyan-800", chevron: "text-cyan-700" },
  slate: { card: "border-slate-200 bg-slate-50", title: "text-slate-800", chevron: "text-slate-700" },
};

export default function SettingsSection({
  title,
  defaultOpen = false,
  tone = "masters",
  contentClassName = "space-y-4 pt-4",
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  tone?: Tone;
  /** Spacing inside the open panel — mirrors the section's old
      space-y value, plus matching top padding for the gap under
      the heading (e.g. "space-y-4 pt-4"). */
  contentClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const toneClasses = TONE_CLASSES[tone];
  return (
    <section className={`card ${toneClasses.card}`}>
      <h2 className={`font-display text-[22px] leading-7 ${toneClasses.title}`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-lg py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-masters-600"
        >
          <span
            aria-hidden
            className="h-6 w-1.5 shrink-0 rounded-full bg-[linear-gradient(180deg,#059669,#f2c94c)]"
          />
          <span className="flex-1">{title}</span>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className={`h-5 w-5 shrink-0 transition-transform ${toneClasses.chevron} ${open ? "rotate-180" : ""}`}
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
