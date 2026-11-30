import type { ReactNode } from "react";

/** Prototype section heading — serif title with the emerald-to-gold
    bar. One shared definition so every dashboard section looks the
    same; previously this lived only in the coach dashboard. */
export default function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="font-display flex items-center gap-2.5 text-[22px] leading-7 text-masters-800">
      <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-[linear-gradient(180deg,#059669,#f2c94c)]" />
      {children}
    </h2>
  );
}
