"use client";

import {
  BULL_25,
  BULL_50,
  MISS,
  doubleDart,
  singleDart,
  trebleDart,
  type ThrownDart,
} from "@/lib/darts-scorer";

/**
 * Tap-each-dart entry grid, same layout/colours as the Stage 2
 * scorer: MISS / BULL 25 / BULL 50, then singles, doubles
 * (green tint), trebles (gold tint). Undo sits under the grid.
 */
export default function DartGrid({
  onDart,
  onUndo,
  canUndo,
  disabled = false,
}: {
  onDart: (dart: ThrownDart) => void;
  onUndo: () => void;
  canUndo: boolean;
  disabled?: boolean;
}) {
  const numbers = Array.from({ length: 20 }, (_, i) => i + 1);
  const dartButton = (dart: ThrownDart, label: string, className: string) => (
    <button
      key={label}
      type="button"
      disabled={disabled}
      onClick={() => onDart(dart)}
      className={`py-3 text-sm font-bold text-masters-900 disabled:opacity-50 ${className}`}
    >
      {label}
    </button>
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-gold/60">
      <div className="grid grid-cols-3 gap-px bg-masters-900/20">
        {dartButton(MISS, "MISS", "bg-white py-4")}
        {dartButton(BULL_25, "BULL 25", "bg-gold-soft py-4")}
        {dartButton(BULL_50, "BULL 50", "bg-gold py-4")}
      </div>
      <div className="grid grid-cols-10 gap-px bg-masters-900/20">
        {numbers.map((n) => dartButton(singleDart(n), String(n), "bg-[#f5f0e6]"))}
      </div>
      <div className="grid grid-cols-10 gap-px bg-masters-900/20">
        {numbers.map((n) => dartButton(doubleDart(n), `D${n}`, "bg-masters-100"))}
      </div>
      <div className="grid grid-cols-10 gap-px bg-masters-900/20">
        {numbers.map((n) => dartButton(trebleDart(n), `T${n}`, "bg-gold-soft"))}
      </div>
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label="Undo last dart"
        className="w-full bg-[#f5f0e6] py-3 text-base font-bold text-masters-900 disabled:opacity-50"
      >
        ↩ Undo dart
      </button>
    </section>
  );
}

/** The darts thrown in the current visit, as chips. */
export function VisitChips({
  darts,
  bust = false,
}: {
  darts: ThrownDart[];
  bust?: boolean;
}) {
  const total = bust ? 0 : darts.reduce((sum, d) => sum + d.value, 0);
  return (
    <div className="flex items-center justify-center gap-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`min-w-16 rounded-lg px-3 py-2 text-center font-display text-lg font-bold ${
            darts[i]
              ? bust
                ? "bg-red-100 text-red-800"
                : "bg-white text-masters-900"
              : "bg-masters-900/10 text-slate-400"
          }`}
        >
          {darts[i]?.label ?? "—"}
        </span>
      ))}
      <span className="text-sm font-bold text-masters-800">
        {darts.length > 0 ? `= ${total}` : ""}
      </span>
    </div>
  );
}
