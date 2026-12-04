"use client";

import { useEffect, useState } from "react";
import type { Benchmark } from "@/lib/strokes-gained";

/**
 * The strokes-gained benchmark toggle, shared by the Performance
 * page, the shot-entry page and the Combine panel — one persisted
 * choice across all three, so switching on one page sticks on the
 * others.
 *
 * Persistence is localStorage, keyed by the signed-in account
 * (tpp-sg-benchmark:<user id>) — a coach and a pupil sharing one
 * device must not inherit each other's benchmark. The old bare
 * `tpp-sg-benchmark` key is NEVER read: a user with no key of
 * their own simply gets Scratch, the default. (The bare key may
 * still sit in some browsers from before the per-account change;
 * it is ignored, not migrated.) The stored value is read on
 * mount (after hydration) so server rendering never mismatches.
 */

const STORAGE_PREFIX = "tpp-sg-benchmark";

/** This account's storage key — null when the viewer is unknown,
 *  in which case nothing is read or written and Scratch is used. */
function storageKey(userId: string | null | undefined): string | null {
  return userId ? `${STORAGE_PREFIX}:${userId}` : null;
}

/** The benchmark the user picked (default Scratch), from storage. */
export function useSgBenchmark(
  handicap: number | null,
  /** The signed-in viewer's id — scopes the stored choice to
   *  their account. When unknown, nothing is read or written and
   *  the default Scratch is used (the old bare shared key is
   *  never touched). */
  userId?: string | null,
): {
  /** The benchmark actually in force — "handicap" falls back to
   *  Scratch when no handicap is stored (never guess one). */
  benchmark: Benchmark;
  setBenchmark: (b: Benchmark) => void;
  /** True when the stored choice is Handicap but the pupil has no
   *  handicap set — the UI shows the "set it" note instead. */
  handicapMissing: boolean;
} {
  const [stored, setStored] = useState<Benchmark>("scratch");
  useEffect(() => {
    const key = storageKey(userId);
    // Per-account key only — the old bare key is never read, so
    // a pupil sharing a device with their coach cannot adopt the
    // coach's benchmark. No key of their own means Scratch.
    if (!key) return;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === "scratch" || raw === "tour" || raw === "handicap") setStored(raw);
    } catch {
      // Storage unavailable (private mode, etc.) — stay on Scratch.
    }
    // The key depends on the account; a sign-in change re-reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  const handicapMissing = stored === "handicap" && handicap == null;
  const benchmark: Benchmark = handicapMissing ? "scratch" : stored;
  const setBenchmark = (b: Benchmark) => {
    setStored(b);
    const key = storageKey(userId);
    if (!key) return;
    try {
      window.localStorage.setItem(key, b);
    } catch {
      // See above.
    }
  };
  return { benchmark, setBenchmark, handicapMissing };
}

/** Plain-English label for the handicap benchmark, with the actual
 *  handicap in it — "a 15 handicap", "a +6 handicap". */
export function handicapLabel(handicap: number | null): string {
  if (handicap == null) return "your handicap";
  if (handicap === 0) return "a scratch golfer";
  if (handicap < 0) return `a +${Math.abs(handicap)} handicap`;
  return `a ${Number.isInteger(handicap) ? handicap : handicap.toFixed(1)} handicap`;
}

/** The three-button benchmark picker. The Handicap button is
 *  disabled until a handicap is stored — the note underneath says
 *  where to set it. */
export function SgBenchmarkToggle({
  handicap,
  benchmark,
  onChange,
}: {
  handicap: number | null;
  benchmark: Benchmark;
  onChange: (b: Benchmark) => void;
}) {
  const options: Array<{ value: Benchmark; label: string; disabled: boolean }> = [
    { value: "scratch", label: "Scratch", disabled: false },
    { value: "tour", label: "PGA Tour", disabled: false },
    { value: "handicap", label: "My handicap", disabled: handicap == null },
  ];
  return (
    <div>
      <div className="flex rounded-full bg-slate-100 p-1" role="group" aria-label="Benchmark">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            disabled={o.disabled}
            aria-pressed={benchmark === o.value}
            title={o.disabled ? "Set your handicap in Targets & Goals to use this" : undefined}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
              benchmark === o.value
                ? "bg-masters-600 text-white"
                : o.disabled
                  ? "text-slate-400"
                  : "text-slate-600"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {handicap == null ? (
        <p className="mt-1 text-right text-xs text-slate-500">
          Set your handicap in Targets &amp; Goals to compare against it.
        </p>
      ) : null}
    </div>
  );
}
