"use client";

import Link from "next/link";
import { WebOnly } from "@/app/web-only";
import { handicapLabel, SgBenchmarkToggle, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import { parseMakes, type PuttingTestRow } from "@/lib/putting-test";
import { puttingTestSG, type Benchmark } from "@/lib/strokes-gained";
import { formatSg } from "@/lib/practice";

/**
 * Putting test display — latest test with per-distance SG, plus
 * history. Same shape as the Combine panel: `limited` = Free-tier
 * pupil, who sees the latest test's makes only (no SG detail, no
 * history). The benchmark toggle is the shared one, so switching
 * here sticks on the Where you lose shots section and the Combine
 * panel too.
 * SG is estimated (from a 5-putt sample at each distance) and
 * labelled so wherever it appears.
 */
export function PuttingTestPanel({
  tests,
  limited,
  handicap,
  viewerId,
  planHref,
}: {
  tests: PuttingTestRow[];
  limited: boolean;
  /** The pupil's stored handicap (Targets & Goals) — null when unset. */
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
  planHref?: string;
}) {
  const { benchmark, setBenchmark } = useSgBenchmark(handicap ?? null, viewerId ?? null);
  const against =
    benchmark === "scratch"
      ? "scratch"
      : benchmark === "tour"
        ? "a PGA Tour player"
        : `${handicapLabel(handicap ?? null)} (modelled)`;
  const sorted = [...tests].sort(
    (a, b) => a.test_date.localeCompare(b.test_date) || a.id - b.id,
  );
  const latest = sorted[sorted.length - 1] ?? null;

  if (!latest) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center">
        <p className="font-display text-xl text-masters-800">No putting test yet</p>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">
          Five putts at each of 3, 5, 8, 10, 15 and 20 feet. Once
          the first test is in, this page shows strokes gained for
          every distance — so you can see exactly which lengths are
          costing shots.
        </p>
      </div>
    );
  }

  const latestSg = puttingTestSG(parseMakes(latest.makes_json), benchmark, handicap ?? null);

  return (
    <div className="space-y-4">
      <section className="card box-dark">
        <p className="text-sm font-bold text-masters-700">Latest putting test</p>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-5xl leading-none text-masters-800">
              {latestSg.makes}
              <span className="text-2xl text-slate-500">/{latestSg.attempts}</span>
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {latest.test_date} · makes out of 30 putts
            </p>
          </div>
          {!limited ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-center">
              <span className="block text-xs font-medium text-slate-500">SG PUTTING (ESTIMATED)</span>
              <span className="font-display text-xl text-slate-900">
                {formatSg(latestSg.overall)} / putt
              </span>
              <span className="block text-xs text-slate-500">against {against}</span>
            </p>
          ) : null}
        </div>
        {limited ? (
          <p className="mt-3 rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
            On the Free plan you see your latest test&apos;s makes —
            the per-distance strokes gained and the putting history
            are Paid features (£14.99/month).
            {planHref ? (
              <WebOnly>
                {" "}
                <Link href={planHref} className="font-semibold underline">
                  See your plan
                </Link>
              </WebOnly>
            ) : null}
          </p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
              <h3 className="font-display text-xl text-masters-800">Strokes gained by distance</h3>
              <SgBenchmarkToggle
                handicap={handicap ?? null}
                benchmark={benchmark}
                onChange={setBenchmark}
              />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              From the {latest.test_date} test, against {against} (estimated).
              Exp. is how many putts it should take to get the ball in
              the hole from that distance. A made putt costs 1 putt, a
              miss costs 2 (the putt + the tap-in).
            </p>
            <ul className="mt-3 space-y-2">
              {latestSg.bands.map((b) => {
                const nonNegative = Math.round(b.sgPerPutt * 10) / 10 >= 0;
                return (
                  // The row must fit a ~360px phone: card + page
                  // padding leave ~288px, and the old fixed widths
                  // summed to exactly that, so the SG value clipped
                  // off the right edge. The bar + value now wrap to
                  // a second full-width line on narrow screens
                  // (min-w on the bar group forces the wrap) and
                  // stay on one line on wider screens.
                  <li key={b.distance} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
                    <span className="w-12 shrink-0 font-medium text-slate-700">{b.distance} ft</span>
                    <span className="w-16 shrink-0 text-slate-500">
                      {b.makes}/{b.attempts} made
                    </span>
                    <span className="w-[4.5rem] shrink-0 text-slate-500">
                      exp. {b.expectedPutts.toFixed(2)}
                    </span>
                    <span className="flex min-w-[9rem] flex-1 items-center gap-2">
                      <span className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <span
                          className={`block h-full rounded-full ${nonNegative ? "bg-masters-600" : "bg-red-400"}`}
                          style={{ width: `${Math.min(100, Math.abs(b.sgPerPutt) * 40 + 8)}%` }}
                        />
                      </span>
                      <span
                        className={`w-12 shrink-0 text-right font-semibold ${nonNegative ? "text-masters-700" : "text-red-600"}`}
                      >
                        {formatSg(b.sgPerPutt)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Estimated from a 5-putt sample at each distance against
              Broadie&apos;s expected putts — the overall figure is
              the average of the six distances, not their sum.
            </p>
          </>
        )}
      </section>

      {!limited && sorted.length > 1 ? (
        <section className="card box-dark">
          <h3 className="font-display text-xl text-masters-800">Putting history</h3>
          <ul className="mt-2 divide-y divide-slate-100">
            {[...sorted].reverse().map((t) => {
              const sg = puttingTestSG(parseMakes(t.makes_json), benchmark, handicap ?? null);
              const nonNegative =
                Math.round((sg.overall ?? 0) * 10) / 10 >= 0;
              return (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <span>{t.test_date}</span>
                  <span className="text-slate-500">
                    {sg.makes}/{sg.attempts} made
                  </span>
                  <span
                    className={`font-semibold ${nonNegative ? "text-masters-700" : "text-red-600"}`}
                  >
                    {formatSg(sg.overall)} / putt
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
