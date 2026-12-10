"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { YARDAGES, combineSource, parseScores, sgAreas, weakestAreaDetail, type CombineRow } from "@/lib/combine";
import { handicapLabel, SgBenchmarkToggle, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import { formatSg } from "@/lib/practice";

/** "Biggest leak" only when the weakest area is actually losing
 * strokes; when every area is gaining, it is the weakest area,
 * still gaining. Shared by the headline line and the history rows. */
function WeakestLabel({
  test,
  benchmark,
  handicap,
}: {
  test: CombineRow;
  benchmark: "scratch" | "tour" | "handicap";
  handicap: number | null;
}) {
  const weakest = weakestAreaDetail(test, benchmark, handicap);
  const losing = weakest.value != null && weakest.value < 0;
  return (
    <>
      {losing ? "Biggest leak: " : "Weakest area: "}
      <span className="font-semibold text-slate-900">{weakest.label}</span>
      {!losing && weakest.value != null
        ? ` — still gaining (${formatSg(weakest.value)} per shot)`
        : ""}
    </>
  );
}

/** Strokes Gained-STYLE bars, weakest area first. */
function SgBars({
  combine,
  benchmark,
  handicap,
}: {
  combine: CombineRow;
  benchmark: "scratch" | "tour" | "handicap";
  handicap: number | null;
}) {
  const areas = sgAreas(combine, benchmark, handicap);
  const ranked = areas
    .filter((a) => a.value != null)
    .sort((a, b) => (a.value as number) - (b.value as number));
  if (ranked.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        No Strokes Gained-style figures for this test yet — add them
        by hand in the form below.
      </p>
    );
  }
  // Every area shows, weakest first; ones with no figure yet —
  // short game and putting can only come from hand entry — render
  // as "—" at the bottom, so the row is visibly missing rather
  // than vanished.
  const ordered = [...ranked, ...areas.filter((a) => a.value == null)];
  return (
    <ul className="space-y-2">
      {ordered.map((a) => {
        if (a.value == null) {
          return (
            <li key={a.label} className="flex items-center gap-2 text-sm">
              <span className="w-44 shrink-0 text-slate-700">{a.label}</span>
              <span className="sg-bar-track h-3 flex-1 overflow-hidden rounded-full bg-slate-100" />
              <span className="w-12 shrink-0 text-right font-semibold text-slate-400">—</span>
            </li>
          );
        }
        // Colour from the rounded figure, matching formatSg: a tiny
        // negative that displays as +0.0 gets a green bar, not red.
        const nonNegative = Math.round(a.value * 10) / 10 >= 0;
        return (
          <li key={a.label} className="flex items-center gap-2 text-sm">
            <span className="w-44 shrink-0 text-slate-700">{a.label}</span>
            <span className="sg-bar-track h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span
                className={`block h-full rounded-full ${nonNegative ? "bg-masters-600 sg-bar-gain" : "bg-red-400"}`}
                style={{ width: `${Math.min(100, Math.abs(a.value) * 40 + 8)}%` }}
              />
            </span>
            <span className={`w-12 shrink-0 text-right font-semibold ${nonNegative ? "text-masters-700" : "text-red-600"}`}>
              {formatSg(a.value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Where the strokes go" — per-area SG bars for one Combine test,
 * weakest first. Shared by the Test centre (inside CombinePanel,
 * with its own benchmark toggle) and Performance & stats (inside
 * the "Combine — strokes gained" box, following that page's
 * benchmark toggle). `puttingTestNote` points at the putting
 * test — on the Test centre it sits below the panel; on
 * Performance it lives on the Test centre page.
 */
export function WhereStrokesGo({
  combine,
  benchmark,
  handicap,
  puttingTestNote,
  benchmarkToggle,
}: {
  combine: CombineRow;
  benchmark: "scratch" | "tour" | "handicap";
  handicap: number | null;
  puttingTestNote: ReactNode;
  benchmarkToggle?: ReactNode;
}) {
  const against =
    benchmark === "scratch"
      ? "scratch"
      : benchmark === "tour"
        ? "a PGA Tour player"
        : `${handicapLabel(handicap ?? null)} (modelled)`;
  return (
    <section className="card box-dark">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="font-display text-xl text-masters-800">Where the strokes go</h3>
        {benchmarkToggle}
      </div>
      <p className="mb-4 mt-1 text-sm text-slate-500">
        From the {combine.test_date} test ({combineSource(combine).label}). Weakest area first.
        Driving and Approach are worked out from this test&apos;s
        yardage numbers, against {against} (estimated). Each
        figure is the average per shot across its yardages, so
        one yardage can be negative while the area average is
        positive. Short game and putting are entered by hand —
        the Combine does not test putting, so {puttingTestNote}{" "}
        for a measured putting figure instead.
      </p>
      <SgBars combine={combine} benchmark={benchmark} handicap={handicap ?? null} />
    </section>
  );
}

/**
 * Test display, same design as the Muse prototype: latest score,
 * previous-test change, distance from pin by yardage, SG-style
 * breakdown, test history. `limited` = Free-tier pupil: latest score
 * only, no history / yardages / SG view. `selectedId` = an old test
 * opened from the Performance trend list or the history below
 * (?test=<id>): that test is shown in full instead of the latest,
 * with a link back. `baseHref` = this page's own URL (without the
 * test param) — the history links and the back link are built from it.
 * Each test carries its source (Trackman Combine, FlightScope Skills,
 * SkyTrak Skills, Foresight Skills, TPP Skills Test) and the panel
 * shows it, so a score is never read without knowing which system
 * produced it.
 */
export function CombinePanel({
  tests,
  limited,
  selectedId,
  baseHref,
  handicap,
  viewerId,
}: {
  tests: CombineRow[];
  limited: boolean;
  selectedId?: number | null;
  baseHref?: string;
  /** The pupil's stored handicap (Targets & Goals) — null when unset. */
  handicap?: number | null;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId?: string | null;
}) {
  const { benchmark, setBenchmark } = useSgBenchmark(handicap ?? null, viewerId ?? null);
  const sorted = [...tests].sort(
    (a, b) => a.test_date.localeCompare(b.test_date) || a.id - b.id,
  );
  const latest = sorted[sorted.length - 1] ?? null;

  if (!latest) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center">
        <p className="font-display text-xl text-masters-800">No skills test yet</p>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">
          A skills test is 60 shots across every yardage from 60 yards to the
          driver. Once the first test is in, this page shows the score trend,
          where the ball finishes at each yardage, and the Strokes
          Gained-style breakdown that sets the practice plan.
        </p>
      </div>
    );
  }

  // The test on display: the selected old test, or the latest. An
  // unknown id falls back to the latest — a stale link never shows
  // a blank page. Free pupils (limited) always see the latest
  // score only, so the selection is ignored for them. "Last test"
  // compares against the test before the one on display, not
  // always the one before the latest.
  const shown =
    limited || selectedId == null
      ? latest
      : (sorted.find((t) => t.id === selectedId) ?? latest);
  const shownIndex = sorted.findIndex((t) => t.id === shown.id);
  const previous = shownIndex > 0 ? sorted[shownIndex - 1] : null;
  const viewingOlder = shown.id !== latest.id;

  const scores = parseScores(shown.scores_json);
  // A total score of 0 means "no score in the file" (a CSV import
  // without a Score column) — show "—", not a misleading 0, and do
  // not compare against it. Hand-entered and link-imported tests
  // always carry a real score.
  const shownScore = shown.total_score > 0 ? shown.total_score : null;
  const previousScore = previous && previous.total_score > 0 ? previous.total_score : null;
  const change = shownScore != null && previousScore != null ? shownScore - previousScore : null;

  return (
    <div className="space-y-4">
      {viewingOlder && baseHref ? (
        <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm text-slate-700">
          Viewing the <strong>{shown.test_date}</strong> test.{" "}
          <Link href={baseHref} className="font-semibold text-masters-700 underline">
            Back to the latest test →
          </Link>
        </p>
      ) : null}

      <section className="card box-dark">
        <p className="text-sm font-bold text-masters-700">
          {viewingOlder ? "Test score" : "Latest test score"}
        </p>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-5xl leading-none text-masters-800">{shownScore ?? "—"}</p>
            <p className="mt-1 text-sm text-slate-500">
              {shown.test_date} · {combineSource(shown).label}
            </p>
          </div>
          {previousScore != null && !limited && change != null ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-center">
              <span className="block text-xs font-medium text-slate-500">PREVIOUS TEST</span>
              <span className="font-display text-xl text-slate-900">{previousScore}</span>
              <span className={`block text-sm font-semibold ${change >= 0 ? "text-masters-700" : "text-red-600"}`}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(1)} pts since the previous test
              </span>
            </p>
          ) : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <p className="rounded-xl bg-slate-50 px-3 py-2">
            Drive distance: <span className="font-semibold">{shown.drive_distance} yds</span>
          </p>
          <p className="rounded-xl bg-slate-50 px-3 py-2">
            Drive offline: <span className="font-semibold">{shown.drive_offline} yds</span>
          </p>
        </div>
        {/* Stage 9 — the "biggest leak" is Strokes Gained-style, so
          Free pupils (latest score only) do not see it either. */}
        {!limited ? (
          <p className="mt-3 text-sm text-slate-600">
            <WeakestLabel test={shown} benchmark={benchmark} handicap={handicap ?? null} />
          </p>
        ) : null}
      </section>

      {limited ? (
        <p className="rounded-xl bg-azalea-100 px-3 py-2 text-sm text-azalea-800">
          On the Free plan you see your latest test score — the test
          history, the yardage breakdown and the Strokes Gained-style view
          are Paid features (£14.99/month).
        </p>
      ) : (
        <>
          <section className="card box-dark">
            <h3 className="font-display text-xl text-masters-800">Distance from pin, by yardage</h3>
            <p className="mt-1 text-sm text-slate-500">
              Average finish position for each test distance, in yards. Lower is better.
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-2 md:grid-cols-5">
              {YARDAGES.map((y, idx) => {
                // The driver has no distance-from-pin: an imported
                // test never carries a "Driver" score, so show the
                // average offline distance instead (the driver's
                // finish position — lower is better, like the rest
                // of the grid). A hand-entered Driver score still
                // wins when present.
                const driverOffline =
                  y === "Driver" && scores["Driver"] == null && shown.drive_offline > 0
                    ? shown.drive_offline
                    : null;
                const val = y === "Driver" ? (scores["Driver"] ?? driverOffline) : scores[y];
                return (
                  <div
                    key={y}
                    className={`rounded-xl px-3 py-2 text-center ${idx % 3 === 0 ? "bg-emerald-50" : idx % 3 === 1 ? "bg-sky-50" : "bg-amber-50"}`}
                  >
                    <dt className="yardage-tile-label text-xs font-bold tracking-wide text-[#47604f]">
                      {y === "Driver" ? "DRIVER" : `${y} YDS`}
                    </dt>
                    <dd className="yardage-tile-value font-display text-lg text-[#12211a]">
                      {val != null ? `${val} yds` : "—"}
                    </dd>
                    {driverOffline != null ? (
                      <p className="text-[11px] leading-tight text-slate-500">offline</p>
                    ) : null}
                  </div>
                );
              })}
            </dl>
          </section>

          <WhereStrokesGo
            combine={shown}
            benchmark={benchmark}
            handicap={handicap ?? null}
            puttingTestNote={<>take the putting test below</>}
            benchmarkToggle={
              <SgBenchmarkToggle
                handicap={handicap ?? null}
                benchmark={benchmark}
                onChange={setBenchmark}
              />
            }
          />

          {sorted.length > 1 ? (
            <section className="card box-dark">
              <h3 className="font-display text-xl text-masters-800">Test history</h3>
              <ul className="mt-2 divide-y divide-slate-100">
                {[...sorted].reverse().map((t) => {
                  // Tap a test to open its full detail on this page.
                  // baseHref already carries ?pupil= on the coach
                  // page, so the test param joins with & there.
                  const href = baseHref
                    ? `${baseHref}${baseHref.includes("?") ? "&" : "?"}test=${t.id}`
                    : null;
                  const inner = (
                    <>
                      <span className="text-sm">
                        {t.test_date}
                        <span className="ml-2 text-xs text-slate-400">
                          {combineSource(t).shortLabel}
                        </span>
                        {t.id === shown.id ? (
                          <span className="ml-2 rounded-full bg-gold-soft px-2 py-0.5 text-xs font-semibold text-slate-700">
                            Viewing
                          </span>
                        ) : null}
                      </span>
                      <span className="font-display text-lg">{t.total_score > 0 ? t.total_score : "—"}</span>
                      <span className="text-sm text-slate-500">
                        <WeakestLabel test={t} benchmark={benchmark} handicap={handicap ?? null} />
                      </span>
                    </>
                  );
                  return (
                    <li key={t.id} className="py-2.5">
                      {href ? (
                        <Link
                          href={href}
                          scroll={false}
                          className="flex items-center justify-between gap-2 underline decoration-slate-300 underline-offset-2"
                        >
                          {inner}
                        </Link>
                      ) : (
                        <span className="flex items-center justify-between gap-2">{inner}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
