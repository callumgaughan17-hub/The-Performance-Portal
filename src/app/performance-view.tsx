"use client";

import Link from "next/link";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";
import { WebOnly } from "@/app/web-only";
import { handicapLabel, SgBenchmarkToggle, useSgBenchmark } from "@/app/sg-benchmark-toggle";
import { fmtHcp } from "@/lib/combine";
import { formatSg } from "@/lib/practice";
import {
  resolveApproachSg,
  type Benchmark,
  type SgCategory,
} from "@/lib/strokes-gained";
import {
  suggestedDrillsForCategory,
  type DrillRow,
} from "@/lib/round-drills";

/** SG under each benchmark (Scratch / PGA Tour / My handicap). */
export type SgByBenchmark = Record<Benchmark, number | null>;

/** One yardage band of a Combine test, SG pre-computed under all benchmarks. */
export type PerformanceBand = {
  yardage: string;
  finishYards: number | null;
  sgPerShot: SgByBenchmark;
  estimated: boolean;
};

export type PerformanceTest = {
  /** The combines row id — links the test to its Combine page detail. */
  id: number;
  testDate: string;
  totalScore: number;
  sgPerShot: SgByBenchmark;
  bands: PerformanceBand[];
  driver: {
    finishYards: number;
    sgPerShot: SgByBenchmark;
  } | null;
};

export type PerformanceRound = {
  id: number;
  roundDate: string;
  course: string;
  holes: number;
  grossScore: number;
  par: number;
  gir: number;
  putts: number;
  /** SG putting for the round as played, or null. */
  sgPutting: number | null;
  /** SG putting scaled to 18 holes, for trend comparability. */
  sgPuttingPer18: SgByBenchmark;
  /** Gross score minus expected score vs handicap, or null. */
  vsExpected: number | null;
  /** Total shot-by-shot SG for the round, or null when no shots. */
  shotSg: SgByBenchmark;
  /** Shot-by-shot SG by category, or null when no shots. */
  shotSgByCategory: Record<Benchmark, Record<SgCategory, number> | null>;
  /** Shots logged on the round. */
  shots: number;
  /** Holes with at least one shot logged. */
  holesWithShots: number;
};

export type PerformanceData = {
  pupilName: string;
  dashboardHref: string;
  combineHref: string;
  practiceHref: string;
  /** Base path of the shot-entry page, e.g. "/coach/practice/shots". */
  shotsBase: string;
  planHref: string;
  /** The signed-in viewer — scopes the stored SG benchmark to
   *  their account (see sg-benchmark-toggle). */
  viewerId: string | null;
  handicap: number | null;
  goalHandicap: number | null;
  /** Free-tier pupil: SG detail and rounds are Paid features. */
  limited: boolean;
  /** Mean SG per shot across the pupil's Combine tests. */
  approachSgPerShot: SgByBenchmark;
  /** Rolling SG putting per 18 holes over recent rounds. */
  puttingSgPer18: SgByBenchmark;
  /** Putts (shots from the green) behind the shot-derived Putting
   *  bar — the last 5 rounds with shots. Null when no round has
   *  shots yet. */
  puttingShotCount: number | null;
  /** Latest putting test's overall SG per putt (estimated), or null
   *  when no putting test exists yet. A real measurement — it
   *  outranks the 32-putt fallback below. */
  puttingTestSg: SgByBenchmark;
  puttingTestDate: string | null;
  /** The drill library — for the suggested-drills lines under
   *  each SG category. Suggestions are display-only, never
   *  assignments. */
  drills: DrillRow[];
  /** The drill-library link for this viewer (practice page, #drill-library). */
  drillsHref: string;
  /** Rolling per-18 SG by category over the last 5 rounds with
   *  shots, or null when no round has shots yet. */
  roundSg: Record<
    Benchmark,
    (Record<SgCategory, number> & { total: number; rounds: number }) | null
  >;
  /** Oldest first. */
  tests: PerformanceTest[];
  /** The Combine test the "Combine — strokes gained" box shows:
   *  the ?test= selection, or the latest (Free pupils always
   *  see the latest). */
  shownCombineTest: PerformanceTest | null;
  /** True when shownCombineTest is an older test, not the latest. */
  viewingOlderCombine: boolean;
  /** Newest first. */
  rounds: PerformanceRound[];
  practice: {
    sessionsThisWeek: number;
    streak: number;
    lastPractised: string;
    totalSessions: number;
  };
};

/** Green/red bar for one SG value. `scale` turns strokes into width. */
function SgBar({ value, scale }: { value: number | null; scale: number }) {
  if (value == null) return <span className="text-sm text-slate-400">—</span>;
  // Colour from the rounded figure, matching formatSg: a tiny
  // negative that displays as +0.0 gets a green bar, not a red one.
  const nonNegative = Math.round(value * 10) / 10 >= 0;
  const width = Math.min(100, Math.abs(value) * scale + 6);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="sg-bar-track h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span
          className={`block h-full rounded-full ${nonNegative ? "bg-masters-600 sg-bar-gain" : "bg-red-400"}`}
          style={{ width: `${width}%` }}
        />
      </span>
      <span
        className={`w-14 shrink-0 text-right text-sm font-semibold ${
          nonNegative ? "text-masters-700" : "text-red-600"
        }`}
      >
        {formatSg(value)}
      </span>
    </span>
  );
}

/** Diverging bar for one SG category in "Where you lose shots".
 *  Losses stretch LEFT from the centre zero line in red, gains
 *  stretch RIGHT in green — direction as well as colour tells
 *  them apart, so the weakest area (longest red bar, left) is
 *  obvious at a glance. Length keeps the old SgBar meaning
 *  (|value| × scale, halved into the half-track); the labelled
 *  value is the number that counts. `weakest` tags the row losing
 *  the most strokes. */
function SgCategoryBar({
  value,
  scale,
  weakest = false,
}: {
  value: number | null;
  scale: number;
  weakest?: boolean;
}) {
  if (value == null) return <span className="text-sm text-slate-400">—</span>;
  // Colour from the rounded figure, matching formatSg: a tiny
  // negative that displays as +0.0 gets a green bar, not a red one.
  const nonNegative = Math.round(value * 10) / 10 >= 0;
  const halfWidth = Math.min(48, (Math.abs(value) * scale + 6) / 2);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="sg-bar-track relative h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span
          className="sg-bar-centre absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-slate-400"
          aria-hidden="true"
        />
        <span
          className={`absolute top-0 h-full ${
            nonNegative
              ? "left-1/2 rounded-r-full bg-masters-600 sg-bar-gain"
              : "right-1/2 rounded-l-full bg-red-400"
          }`}
          style={{ width: `${halfWidth}%` }}
        />
      </span>
      <span
        className={`w-12 shrink-0 text-right text-sm font-semibold ${
          nonNegative ? "text-masters-700" : "text-red-600"
        }`}
      >
        {formatSg(value)}
      </span>
      {weakest ? (
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
          style={{ background: "var(--gold)", color: "#231d05" }}
        >
          Weakest
        </span>
      ) : null}
    </span>
  );
}

/** "Suggested drills" line under an SG category row — up to 3
 *  drill names linking to the drill library on the practice page
 *  (there is no per-drill route). Display-only: tapping a name
 *  opens the drill library, it assigns nothing. */
function DrillSuggestion({ drills, href }: { drills: DrillRow[]; href: string }) {
  if (drills.length === 0) return null;
  return (
    <p className="text-xs text-slate-500">
      Suggested drills:{" "}
      {drills.map((d, i) => (
        <span key={d.id}>
          {i > 0 ? " · " : ""}
          <Link href={href} className="font-semibold text-masters-700 underline">
            {d.title}
          </Link>
        </span>
      ))}
    </p>
  );
}

function PaidNotice({ planHref, what }: { planHref: string; what: string }) {
  return (
    <div className="space-y-3 rounded-xl bg-azalea-100 px-4 py-3">
      <p className="text-sm text-azalea-800">
        {what} is a Paid feature (£14.99/month). Upgrade to see it here.
      </p>
      <WebOnly>
        <Link href={planHref} className="btn-gold w-full sm:w-auto">
          See your plan — upgrade to Paid
        </Link>
      </WebOnly>
    </div>
  );
}

/**
 * Performance — one tidy home for strokes gained: where the shots
 * are lost, Combine SG by yardage, rounds and practice. Shared by
 * the coach and pupil pages; the server pages fetch the data and
 * pass it in. The benchmark toggle is client-side state, persisted
 * in localStorage and shared with the shot-entry page and the
 * Combine panel — all three benchmarks are pre-computed
 * server-side, so switching is instant.
 * `bare` embeds the sections in the merged Testing & Performance
 * page (the Test Area page): no page header of its own — the page
 * supplies the title and dashboard link — just the benchmark
 * toggle row, the plain-English read and the section boxes. The
 * toggle stays visible: it changes every SG figure on the page.
 */
/** vsExpected is gross minus expected score: negative means the
 * round beat the handicap expectation, positive means it fell
 * short. Say so in words — a bare signed number reads backwards
 * (a golfer reads "+2" as two better, not two worse). */
function vsExpectedLabel(v: number): string {
  const abs = Math.abs(v).toFixed(1);
  if (v < 0) return `${abs} better than handicap expectation`;
  if (v > 0) return `${abs} worse than handicap expectation`;
  return "level with handicap expectation";
}

export default function PerformanceView({
  data,
  bare = false,
}: {
  data: PerformanceData;
  /** Embedded in the merged Testing & Performance page — see the
   *  comment above. */
  bare?: boolean;
}) {
  const { benchmark, setBenchmark } = useSgBenchmark(data.handicap, data.viewerId);
  const roundSg = data.roundSg[benchmark];
  // Approach comes from shot-by-shot rounds when they exist, and
  // falls back to the Combine estimate (labelled) until they do.
  const approach = resolveApproachSg(
    roundSg?.approach ?? null,
    data.approachSgPerShot[benchmark],
  );
  // Putting: shot-by-shot SG when rounds have shots, then the
  // putting test — a real measurement beats an assumption — then
  // the 32-putt benchmark comparison the rounds page already used
  // (handicap-adjusted when the benchmark is My handicap).
  const putting = roundSg?.putting ?? null;
  const puttingTest = putting == null ? data.puttingTestSg[benchmark] : null;
  const puttingFallback =
    putting == null && puttingTest == null ? data.puttingSgPer18[benchmark] : null;
  const puttingSource: "rounds" | "putting test" | "32-putt comparison" =
    putting != null
      ? "rounds"
      : puttingTest != null
        ? "putting test"
        : "32-putt comparison";
  // Suggested drills per category, from the real library — shown
  // under each SG row that has a value (see round-drills.ts).
  const teeDrills = suggestedDrillsForCategory("tee", data.drills);
  const approachDrills = suggestedDrillsForCategory("approach", data.drills);
  const aroundDrills = suggestedDrillsForCategory("around", data.drills);
  const puttingDrills = suggestedDrillsForCategory("putting", data.drills);
  // The heading must follow the numbers: "Where you lose shots"
  // is only honest when some category is actually losing. When
  // every category is gaining, the same list runs weakest first
  // under "Where you gain the least".
  const shownCategoryValues = [
    roundSg?.tee ?? null,
    approach.value,
    roundSg?.around ?? null,
    putting ?? puttingTest ?? puttingFallback,
  ];
  const anyLosing = shownCategoryValues.some((v) => v != null && v < 0);
  // The weakest category — the most negative shown value — gets
  // the "Weakest" tag on its bar. Ties tag every tied row.
  const weakestValue = anyLosing
    ? Math.min(...shownCategoryValues.filter((v): v is number => v != null))
    : null;
  const latest = data.tests[data.tests.length - 1] ?? null;
  // The Combine SG box follows the ?test= selection (the latest
  // when nothing is selected); "Where you lose shots" above is
  // round-based and does not follow it.
  const shown = data.shownCombineTest ?? latest;
  const viewingOlder = data.viewingOlderCombine;
  const recentRounds = data.rounds.slice(0, 5);
  const against =
    benchmark === "scratch"
      ? "a scratch golfer"
      : benchmark === "tour"
        ? "a PGA Tour player"
        : `${handicapLabel(data.handicap)} (modelled)`;

  // Plain-English read. With shot-by-shot rounds, name the single
  // worst category; without them, fall back to the Combine and
  // putting-benchmark read. Categories are different units only
  // when they come from different sources — shot-by-shot rows are
  // all per 18 holes, so they compare directly.
  const leakBits: string[] = [];
  if (roundSg) {
    const cats: Array<[string, number]> = [
      ["Off the tee", roundSg.tee],
      ["Approach", roundSg.approach],
      ["Around the green", roundSg.around],
      ["Putting", roundSg.putting],
    ];
    const worst = cats.reduce((a, b) => (b[1] < a[1] ? b : a));
    const best = cats.reduce((a, b) => (b[1] > a[1] ? b : a));
    if (worst[1] < 0) {
      leakBits.push(`${worst[0]} is costing the most strokes on the course`);
    } else {
      leakBits.push("Every category is holding its own on the course");
    }
    if (best[1] > 0 && best[0] !== worst[0]) {
      leakBits.push(`${best[0].toLowerCase()} is gaining the most`);
    }
  } else {
    if (approach.value != null) {
      leakBits.push(
        approach.value < 0
          ? "Approach is costing strokes in the Combine"
          : "Approach is holding its own in the Combine",
      );
    }
    // When rounds have shots, putting reads from them; otherwise
    // the putting test is the read (a real measurement), ahead of
    // the 32-putt assumption.
    const puttingRead = puttingTest ?? puttingFallback;
    if (puttingRead != null) {
      leakBits.push(
        puttingRead < 0
          ? puttingTest != null
            ? "putting is costing strokes in the putting test"
            : "putting is costing strokes on the course"
          : puttingTest != null
            ? "putting is holding its own in the putting test"
            : "putting is holding its own on the course",
      );
    }
  }

  const avgVsExpected =
    data.rounds.filter((r) => r.vsExpected != null).length > 0
      ? data.rounds
          .filter((r): r is PerformanceRound & { vsExpected: number } => r.vsExpected != null)
          .reduce((s, r) => s + r.vsExpected, 0) /
        data.rounds.filter((r) => r.vsExpected != null).length
      : null;

  // Shared by the standalone header and the bare (embedded)
  // header: the handicap line and the plain-English read stay
  // outside the boxes in both renderings.
  const handicapLine = (
    <p className="mt-1 text-sm text-slate-600">
      Current handicap: <span className="font-semibold">{fmtHcp(data.handicap)}</span>
      {data.goalHandicap != null ? (
        <>
          {" → "}Goal: <span className="font-semibold">{fmtHcp(data.goalHandicap)}</span>
        </>
      ) : null}
      {data.handicap == null ? " — set in Targets & Goals" : ""}
    </p>
  );
  // Plain-English read — the headline conclusion. Suppressed for
  // Free pupils: the detail behind it is Paid.
  const plainEnglish = !data.limited ? (
    <p className="text-sm text-slate-600">
      {leakBits.length > 0
        ? `${leakBits.join("; ")}.`
        : "Add a Combine test or log a round and this card fills in."}
      {roundSg ? ` (${roundSg.rounds} round${roundSg.rounds === 1 ? "" : "s"} with shots)` : ""}
      {approach.source === "combine" && approach.value != null
        ? " Approach is estimated from the Combine until shot-by-shot rounds exist."
        : ""}
    </p>
  ) : null;

  return (
    <div className="space-y-5">
      {bare ? (
        <>
          {/* Embedded in the merged Testing & Performance page:
            the page supplies the title and dashboard link, so this
            is just the handicap line and the benchmark toggle. */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {handicapLine}
            <SgBenchmarkToggle
              handicap={data.handicap}
              benchmark={benchmark}
              onChange={setBenchmark}
            />
          </div>
          {plainEnglish}
        </>
      ) : (
        <>
          <section className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-masters-800">Performance</h1>
              <p className="text-sm text-slate-500">
                Strokes gained, Combine and rounds — for {data.pupilName}.
              </p>
              {handicapLine}
            </div>
            <div className="flex items-center gap-2">
              <SgBenchmarkToggle
                handicap={data.handicap}
                benchmark={benchmark}
                onChange={setBenchmark}
              />
              <Link href={data.dashboardHref} className="text-sm font-semibold text-masters-700 underline">
                ← Dashboard
              </Link>
            </div>
          </section>
          {plainEnglish}
        </>
      )}

      {/* Where you lose shots — or gain the least, when every
        category is gaining (see anyLosing above). */}
      <SettingsSection
        title={anyLosing ? "Where you lose shots" : "Where you gain the least"}
        id="where-you-lose-shots"
        defaultOpen
        contentClassName="space-y-3 pt-3"
      >
        {data.limited ? (
          <PaidNotice planHref={data.planHref} what="Strokes gained detail" />
        ) : (
          <>
            <ul className="space-y-2.5">
              <li className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-36 shrink-0 font-medium text-slate-700">
                    Off the tee{" "}
                    <span className="font-normal text-slate-500">(rounds, per 18)</span>
                  </span>
                  {roundSg?.tee != null ? (
                    <SgCategoryBar
                      value={roundSg.tee}
                      scale={25}
                      weakest={weakestValue != null && roundSg.tee === weakestValue}
                    />
                  ) : (
                    <span className="text-sm text-slate-400">Needs shot-by-shot rounds</span>
                  )}
                </div>
                {roundSg?.tee != null ? (
                  <DrillSuggestion drills={teeDrills} href={data.drillsHref} />
                ) : null}
              </li>
              <li className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-36 shrink-0 font-medium text-slate-700">
                    Approach{" "}
                    <span className="font-normal text-slate-500">
                      {approach.source === "rounds"
                        ? "(rounds, per 18)"
                        : "(Combine, per shot)"}
                    </span>
                  </span>
                  {approach.value != null ? (
                    <SgCategoryBar
                      value={approach.value}
                      scale={approach.source === "rounds" ? 25 : 50}
                      weakest={weakestValue != null && approach.value === weakestValue}
                    />
                  ) : (
                    <span className="text-sm text-slate-400">No Combine test yet</span>
                  )}
                </div>
                {approach.value != null ? (
                  <DrillSuggestion drills={approachDrills} href={data.drillsHref} />
                ) : null}
              </li>
              <li className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-36 shrink-0 font-medium text-slate-700">
                    Around the green{" "}
                    <span className="font-normal text-slate-500">(rounds, per 18)</span>
                  </span>
                  {roundSg?.around != null ? (
                    <SgCategoryBar
                      value={roundSg.around}
                      scale={25}
                      weakest={weakestValue != null && roundSg.around === weakestValue}
                    />
                  ) : (
                    <span className="text-sm text-slate-400">Needs shot-by-shot rounds</span>
                  )}
                </div>
                {roundSg?.around != null ? (
                  <DrillSuggestion drills={aroundDrills} href={data.drillsHref} />
                ) : null}
              </li>
              <li className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-36 shrink-0 font-medium text-slate-700">
                    Putting{" "}
                    <span className="font-normal text-slate-500">
                      {puttingSource === "rounds"
                        ? "(rounds, per 18)"
                        : puttingSource === "putting test"
                          ? "(putting test, per putt)"
                          : "(rounds, per round)"}
                    </span>
                  </span>
                  {putting != null ? (
                    <SgCategoryBar
                      value={putting}
                      scale={25}
                      weakest={weakestValue != null && putting === weakestValue}
                    />
                  ) : puttingTest != null ? (
                    <SgCategoryBar
                      value={puttingTest}
                      scale={50}
                      weakest={weakestValue != null && puttingTest === weakestValue}
                    />
                  ) : puttingFallback != null ? (
                    <SgCategoryBar
                      value={puttingFallback}
                      scale={22}
                      weakest={weakestValue != null && puttingFallback === weakestValue}
                    />
                  ) : (
                    <span className="text-sm text-slate-400">No rounds logged yet</span>
                  )}
                </div>
                {puttingSource === "rounds" &&
                data.puttingShotCount != null &&
                data.puttingShotCount < 10 ? (
                  <p className="text-xs text-slate-500">
                    Based on {data.puttingShotCount} putt
                    {data.puttingShotCount === 1 ? "" : "s"} so far — log
                    more shot-by-shot rounds for a steadier read.
                  </p>
                ) : null}
                {(putting ?? puttingTest ?? puttingFallback) != null ? (
                  <DrillSuggestion drills={puttingDrills} href={data.drillsHref} />
                ) : null}
              </li>
            </ul>
            <p className="text-xs leading-5 text-slate-500">
              Against {against}. Bars run from the centre line: losses
              stretch left in red, gains stretch right in green, and the
              longest red bar — tagged Weakest — is where the most shots
              go. Bar length is relative within each row&apos;s unit (per
              18, per shot or per putt), so compare rows by their labelled
              values.
              Shot-by-shot categories are the rolling average over the last
              5 rounds with shots, scaled to 18 holes, so they compare
              directly. Approach falls back to the Combine average (per
              shot, estimated) until shot-by-shot rounds exist; putting
              falls back to the putting test (estimated) when there are
              no shot-by-shot rounds, then to the 32-putt benchmark
              comparison
              {benchmark === "handicap"
                ? ", adjusted for the handicap (a 15 handicap is expected to take about 2 more putts per round than scratch)"
                : ""}
              . Category figures are averages across their yardages, so
              individual yardages below can be negative while a
              category average is positive — the average is the number
              that counts.
            </p>
          </>
        )}
      </SettingsSection>

      {/* Combine — strokes gained by yardage */}
      <SettingsSection
        title="Combine — strokes gained"
        summary={
          shown
            ? viewingOlder
              ? `Viewing ${shown.testDate}: ${shown.totalScore > 0 ? shown.totalScore : "—"} · ${formatSg(shown.sgPerShot[benchmark])}/shot`
              : `Latest: ${shown.totalScore > 0 ? shown.totalScore : "—"} · ${formatSg(shown.sgPerShot[benchmark])}/shot`
            : undefined
        }
        contentClassName="space-y-3 pt-3"
      >
        {data.limited ? (
          <>
            {shown ? (
              <p className="text-sm text-slate-600">
                Latest Combine score:{" "}
                <span className="font-display text-xl font-bold text-masters-800">
                  {shown.totalScore > 0 ? shown.totalScore : "—"}
                </span>{" "}
                <span className="text-slate-500">({shown.testDate})</span>
              </p>
            ) : null}
            <PaidNotice planHref={data.planHref} what="Combine strokes gained by yardage" />
          </>
        ) : data.tests.length === 0 ? (
          <EmptyState
            title="No Combine test yet"
            ctaHref={bare ? "#add-a-test" : data.combineHref}
            ctaLabel="Add a Combine test"
          >
            Once the first test is in, this page shows strokes gained for
            every yardage — so you can see exactly which distances are
            costing shots.
          </EmptyState>
        ) : (
          <>
            {viewingOlder && shown ? (
              <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm text-slate-700">
                Viewing the <strong>{shown.testDate}</strong> test.{" "}
                <Link
                  href={data.combineHref}
                  scroll={false}
                  className="font-semibold text-masters-700 underline"
                >
                  Back to the latest test →
                </Link>
              </p>
            ) : null}
            <p className="text-sm text-slate-500">
              {viewingOlder ? "Viewing test:" : "Latest test:"}{" "}
              <span className="font-semibold text-slate-700">{shown?.testDate}</span>
              {" · "}Score:{" "}
              <span className="font-semibold text-slate-700">
                {shown && shown.totalScore > 0 ? shown.totalScore : "—"}
              </span>
              {" · "}SG per shot:{" "}
              <span className="font-semibold text-slate-700">
                {shown ? formatSg(shown.sgPerShot[benchmark]) : "—"}
              </span>
            </p>
            <ul className="space-y-2">
              {shown?.bands.map((b) => (
                <li key={b.yardage} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 font-medium text-slate-700">
                    {b.yardage === "Driver" ? "Driver" : `${b.yardage} yds`}
                  </span>
                  <span className="w-16 shrink-0 text-slate-500">
                    {b.finishYards != null ? `${b.finishYards} yds` : "—"}
                  </span>
                  <SgBar value={b.sgPerShot[benchmark]} scale={50} />
                </li>
              ))}
              {shown?.driver ? (
                <li className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 font-medium text-slate-700">Driver</span>
                  <span className="w-16 shrink-0 text-slate-500">
                    {shown.driver.finishYards} yds left
                  </span>
                  <SgBar value={shown.driver.sgPerShot[benchmark]} scale={50} />
                </li>
              ) : null}
            </ul>
            <p className="text-xs leading-5 text-slate-500">
              Estimated from the average finish distance at each yardage —
              the Combine stores one average per yardage, not every shot.
              SG per shot is the average of the yardage figures above,
              not their sum. Driver assumes a 400-yard par 4 and is
              estimated separately — it is not part of the per-shot
              average.
            </p>

            {data.tests.length > 1 ? (
              <>
                <h3 className="font-display text-lg text-masters-800">SG trend by test</h3>
                <ul className="divide-y divide-slate-100">
                  {[...data.tests].reverse().map((t) => {
                    // Colour from the rounded figure, matching
                    // formatSg: a tiny negative that displays as
                    // +0.0 gets green text, not red.
                    const nonNegative =
                      Math.round((t.sgPerShot[benchmark] ?? 0) * 10) / 10 >= 0;
                    const sep = data.combineHref.includes("?") ? "&" : "?";
                    return (
                      <li key={t.testDate}>
                        <Link
                          href={`${data.combineHref}${sep}test=${t.id}`}
                          scroll={false}
                          className="flex items-center justify-between gap-2 py-2 text-sm"
                        >
                          <span className="underline decoration-slate-300 underline-offset-2">
                            {t.testDate}
                            {t.id === shown?.id ? (
                              <span className="ml-2 rounded-full bg-gold-soft px-2 py-0.5 text-xs font-semibold text-slate-700 no-underline">
                                Viewing
                              </span>
                            ) : null}
                          </span>
                          <span className="text-slate-500">
                            Score {t.totalScore > 0 ? t.totalScore : "—"}
                          </span>
                          <span
                            className={`font-semibold ${
                              nonNegative ? "text-masters-700" : "text-red-600"
                            }`}
                          >
                            {formatSg(t.sgPerShot[benchmark])} / shot
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
            <p>
              {/* Merged page: the full Combine tests live in the
                box below on this same page — jump to it (the
                anchor opens the box) instead of leaving. */}
              <Link
                href={bare ? "#combine-tests" : data.combineHref}
                className="text-sm font-semibold text-masters-700 underline"
              >
                See the full Combine tests →
              </Link>
            </p>
          </>
        )}
      </SettingsSection>

      {/* Rounds */}
      <SettingsSection
        title="Rounds"
        summary={
          data.rounds.length > 0
            ? `${data.rounds.length} round${data.rounds.length === 1 ? "" : "s"} · SG putting ${formatSg(data.puttingSgPer18[benchmark])}/18${benchmark === "handicap" ? " (handicap-adjusted)" : ""}`
            : "No rounds yet"
        }
        contentClassName="space-y-3 pt-3"
      >
        {data.limited ? (
          <PaidNotice planHref={data.planHref} what="Logging rounds and SG putting trends" />
        ) : data.rounds.length === 0 ? (
          <EmptyState
            title="No rounds logged yet"
            ctaHref={data.practiceHref}
            ctaLabel="Log your first round"
          >
            Log a round and this page tracks score against your handicap
            expectation, plus the strokes-gained putting trend.
          </EmptyState>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              SG putting (rolling, per 18 holes):{" "}
              <span className="font-semibold">
                {formatSg(data.puttingSgPer18[benchmark])}
              </span>
              {benchmark === "handicap"
                ? " (includes the modelled handicap adjustment)"
                : null}
              {avgVsExpected != null && data.handicap != null ? (
                <>
                  {" · "}Average vs handicap expectation:{" "}
                  <span className="font-semibold">
                    {vsExpectedLabel(avgVsExpected)}
                  </span>
                </>
              ) : null}
            </p>
            <ul className="divide-y divide-slate-100">
              {recentRounds.map((r) => (
                <li key={r.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold text-slate-900">
                      {r.grossScore}{" "}
                      <span className="font-normal text-slate-500">
                        ({r.grossScore - r.par > 0 ? "+" : ""}
                        {r.grossScore - r.par} vs par {r.par}
                        {r.holes === 9 ? " · 9 holes" : ""})
                      </span>
                    </p>
                    <p className="shrink-0 text-sm text-slate-500">{r.roundDate}</p>
                  </div>
                  <p className="text-sm text-slate-500">
                    {r.course || "Course not noted"} · GIR {r.gir}/{r.holes} ·{" "}
                    {r.putts} putts
                    {r.sgPuttingPer18[benchmark] != null ? ` · SG putting${benchmark === "handicap" ? " (handicap-adjusted)" : ""} ${formatSg(r.sgPuttingPer18[benchmark])} / 18` : ""}
                    {r.vsExpected != null
                      ? ` · ${vsExpectedLabel(r.vsExpected)}`
                      : ""}
                  </p>
                  {r.shotSg[benchmark] != null && r.shotSgByCategory[benchmark] ? (
                    <p className="text-sm text-slate-600">
                      Shot-by-shot SG{" "}
                      <span className="font-semibold">
                        {formatSg(r.shotSg[benchmark])}
                      </span>
                      {" · "}Tee {formatSg(r.shotSgByCategory[benchmark]!.tee)}
                      {" · "}Approach {formatSg(r.shotSgByCategory[benchmark]!.approach)}
                      {" · "}Around {formatSg(r.shotSgByCategory[benchmark]!.around)}
                      {" · "}Putting {formatSg(r.shotSgByCategory[benchmark]!.putting)}
                      {` (${r.shots} shots, ${r.holesWithShots} holes)`}
                    </p>
                  ) : null}
                  <p className="mt-0.5">
                    <Link
                      href={`${data.shotsBase}?round=${r.id}`}
                      className="text-sm font-semibold text-masters-700 underline"
                    >
                      {r.shots > 0
                        ? `Shots (${r.shots}) — add or edit`
                        : "Add shots — strokes gained"}
                    </Link>
                  </p>
                </li>
              ))}
            </ul>
            <p>
              <Link href={data.practiceHref} className="text-sm font-semibold text-masters-700 underline">
                See practice &amp; rounds →
              </Link>
            </p>
          </>
        )}
      </SettingsSection>

      {/* Practice */}
      <SettingsSection
        title="Practice"
        summary={`Streak ${data.practice.streak}d · ${data.practice.sessionsThisWeek} this week`}
        contentClassName="space-y-3 pt-3"
      >
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-100 px-2 py-3">
            <p className="text-[11px] font-bold tracking-wide text-slate-500">THIS WEEK</p>
            <p className="font-display text-2xl text-slate-900">{data.practice.sessionsThisWeek}</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-2 py-3">
            <p className="text-[11px] font-bold tracking-wide text-slate-500">STREAK</p>
            <p className="font-display text-2xl text-slate-900">{data.practice.streak}d</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-2 py-3">
            <p className="text-[11px] font-bold tracking-wide text-slate-500">SESSIONS</p>
            <p className="font-display text-2xl text-slate-900">{data.practice.totalSessions}</p>
          </div>
        </div>
        <p className="text-sm text-slate-500">{data.practice.lastPractised}</p>
        <p>
          <Link href={data.practiceHref} className="text-sm font-semibold text-masters-700 underline">
            See practice &amp; rounds →
          </Link>
        </p>
      </SettingsSection>

      <SettingsSection title="How these numbers are worked out" contentClassName="pt-3">
        <p className="text-xs leading-5 text-slate-500">
        Benchmarks are Mark Broadie&apos;s expected-strokes tables — Scratch
        is the default, PGA Tour is the tougher comparison. &ldquo;My
        handicap&rdquo; is modelled, not measured: Broadie&apos;s published
        strokes lost per round by part of the game, spread over a
        round&apos;s shots and added to the scratch table (a 15 handicap
        loses about 8 strokes in the long game, 3 around the green and
        2 putting per round). It shows how a shot compares with
        golfers at your level — it is an estimate, not Broadie&apos;s
        data. Combine strokes gained is estimated from average finish
        distances (see the note above). Shot-by-shot rounds use the
        same tables: tee strokes gained is estimated from the hole
        length (the par default — 160/400/530 yards — unless a length
        was typed in), and a finish within 20 yards counts as on the
        green. Putting without shot data uses the putting test when
        there is one (estimated), otherwise the 32-putt benchmark
        (16 for 9 holes), the same as the rounds page.
        </p>
      </SettingsSection>
    </div>
  );
}
