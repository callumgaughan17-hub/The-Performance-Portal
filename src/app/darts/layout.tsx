import type { ReactNode } from "react";
import DartsNav from "./darts-nav";
import { requireDartsFounder } from "./data";

/**
 * Hidden darts module shell (Stage 1, 12 Dec 2026). Founder-only:
 * signed-out visitors go to /sign-in, signed-in non-founders go
 * home — the public never sees that darts exists. Every page in
 * this folder also calls requireDartsFounder() itself, so the
 * gate holds even if this layout is ever bypassed.
 */
export const dynamic = "force-dynamic";

export default async function DartsLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireDartsFounder();
  return (
    <div className="space-y-5">
      <section className="hero-panel overflow-hidden rounded-2xl px-5 py-6 text-center">
        <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
          The <em>Performance</em> Portal
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold leading-tight text-white">
          TPP <em className="text-gold-bright">Darts</em>
        </h1>
        <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-white/85">
          The Coach &amp; Client Hub — scorer, Test Centre, stats and
          drills, in one place.
        </p>
      </section>
      <DartsNav />
      {children}
    </div>
  );
}
