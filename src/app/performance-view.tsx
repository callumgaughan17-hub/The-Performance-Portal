"use client";

import { useState } from "react";
import Link from "next/link";
import SectionHeading from "@/app/section-heading";
import EmptyState from "@/app/empty-state";
import { fmtHcp } from "@/lib/combine";
import { formatSg } from "@/lib/practice";
import type { Benchmark } from "@/lib/strokes-gained";

/** One yardage band of a Combine test, SG pre-computed under both benchmarks. */
export type PerformanceBand = {
  yardage: string;
  finishYards: number | null;
  sgPerShot: { scratch: number | null; tour: number | null };
  estimated: boolean;
};

export type PerformanceTest = {
  testDate: string;
  totalScore: number;
  sgPerShot: { scratch: number | null; tour: number | null };
  bands: PerformanceBand[];
  driver: {
    finishYards: number;
    sgPerShot: { scratch: number | null; tour: number | null };
  } | null;
};

export type PerformanceRound = {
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
  sgPuttingPer18: number | null;
  /** Gross score minus expected score vs handicap, or null. */
  vsExpected: number | null;
};

export type PerformanceData = {
  pupilName: string;
  dashboardHref: string;
  combineHref: string;
  practiceHref: string;
  planHref: string;
  handicap: number | null;
  goalHandicap: number | null;
  /** Free-tier pupil: SG detail and rounds are Paid features. */
  limited: boolean;
  /** Mean SG per shot across the pupil's Combine tests. */
  approachSgPerShot: { scratch: number | null; tour: number | null };
  /** Rolling SG putting per 18 holes over recent rounds. */
  puttingSgPer18: number | null;
  /** Oldest first. */
  tests: PerformanceTest[];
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
  const width = Math.min(100, Math.abs(value) * scale + 6);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span
          className={`block h-full rounded-full ${value >= 0 ? "bg-masters-600" : "bg-red-400"}`}
          style={{ width: `${width}%` }}
        />
      </span>
      <span
        className={`w-14 shrink-0 text-right text-sm font-semibold ${
          value >= 0 ? "text-masters-700" : "text-red-600"
        }`}
      >
        {formatSg(value)}
      </span>
    </span>
  );
}

function PaidNotice({ planHref, what }: { planHref: string; what: string }) {
  return (
    <div className="space-y-3 rounded-xl bg-azalea-100 px-4 py-3">
      <p className="text-sm text-azalea-800">
        {what} is a Paid feature (£12/month). Upgrade to see it here.
      </p>
      <Link href={planHref} className="btn-gold w-full sm:w-auto">
        See your plan — upgrade to Paid
      </Link>
    </div>
  );
}

/**
 * Performance — one tidy home for strokes gained: where the shots
 * are lost, Combine SG by yardage, rounds and practice. Shared by
 * the coach and pupil pages; the server pages fetch the data and
 * pass it in. The benchmark toggle is client-side state — both
 * benchmarks are pre-computed server-side, so switching is instant.
 */
export default function PerformanceView({ data }: { data: PerformanceData }) {
  const [benchmark, setBenchmark] = useState<Benchmark>("scratch");
  const approach = data.approachSgPerShot[benchmark];
  const latest = data.tests[data.tests.length - 1] ?? null;
  const recentRounds = data.rounds.slice(0, 5);

  // Plain-English read on the two categories we can measure — no
  // single "biggest leak" number, because approach is per shot and
  // putting is per round, so they are not the same unit.
  const leakBits: string[] = [];
  if (approach != null) {
    leakBits.push(
      approach < 0
        ? "Approach is costing strokes in the Combine"
        : "Approach is holding its own in the Combine",
    );
  }
  if (data.puttingSgPer18 != null) {
    leakBits.push(
      data.puttingSgPer18 < 0
        ? "putting is costing strokes on the course"
        : "putting is holding its own on the course",
    );
  }

  const avgVsExpected =
    data.rounds.filter((r) => r.vsExpected != null).length > 0
      ? data.rounds
          .filter((r): r is PerformanceRound & { vsExpected: number } => r.vsExpected != null)
          .reduce((s, r) => s + r.vsExpected, 0) /
        data.rounds.filter((r) => r.vsExpected != null).length
      : null;

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Performance</h1>
          <p className="text-sm text-slate-500">
            Strokes gained, Combine and rounds — for {data.pupilName}.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Current handicap: <span className="font-semibold">{fmtHcp(data.handicap)}</span>
            {data.goalHandicap != null ? (
              <>
                {" → "}Goal: <span className="font-semibold">{fmtHcp(data.goalHandicap)}</span>
              </>
            ) : null}
            {data.handicap == null ? " — set in Targets & Goals" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-slate-100 p-1" role="group" aria-label="Benchmark">
            {(["scratch", "tour"] as Benchmark[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBenchmark(b)}
                aria-pressed={benchmark === b}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  benchmark === b ? "bg-masters-600 text-white" : "text-slate-600"
                }`}
              >
                {b === "scratch" ? "Scratch" : "PGA Tour"}
              </button>
            ))}
          </div>
          <Link href={data.dashboardHref} className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </div>
      </section>

      {/* Where you lose shots */}
      <section className="card space-y-3">
        <SectionHeading>Where you lose shots</SectionHeading>
        {data.limited ? (
          <PaidNotice planHref={data.planHref} what="Strokes gained detail" />
        ) : (
          <>
            <ul className="space-y-2.5">
              <li className="flex items-center gap-3 text-sm">
                <span className="w-36 shrink-0 font-medium text-slate-700">
                  Approach <span className="font-normal text-slate-500">(Combine, per shot)</span>
                </span>
                {approach != null ? (
                  <SgBar value={approach} scale={50} />
                ) : (
                  <span className="text-sm text-slate-400">No Combine test yet</span>
                )}
              </li>
              <li className="flex items-center gap-3 text-sm">
                <span className="w-36 shrink-0 font-medium text-slate-700">
                  Putting <span className="font-normal text-slate-500">(rounds, per round)</span>
                </span>
                {data.puttingSgPer18 != null ? (
                  <SgBar value={data.puttingSgPer18} scale={22} />
                ) : (
                  <span className="text-sm text-slate-400">No rounds logged yet</span>
                )}
              </li>
              <li className="flex items-center gap-3 text-sm text-slate-400">
                <span className="w-36 shrink-0 font-medium">Off the tee</span>
                <span>Needs shot-by-shot rounds — coming next</span>
              </li>
              <li className="flex items-center gap-3 text-sm text-slate-400">
                <span className="w-36 shrink-0 font-medium">Around the green</span>
                <span>Needs shot-by-shot rounds — coming next</span>
              </li>
            </ul>
            <p className="text-sm text-slate-600">
              {leakBits.length > 0
                ? `${leakBits.join("; ")}.`
                : "Add a Combine test or log a round and this card fills in."}
            </p>
            <p className="text-xs leading-5 text-slate-500">
              Against {benchmark === "scratch" ? "a scratch golfer" : "a PGA Tour player"}.
              Approach is the Combine average across all tests; putting is the
              rolling average over recent rounds, scaled to 18 holes. Approach
              is per shot and putting is per round — they are different units,
              so read each on its own.
            </p>
          </>
        )}
      </section>

      {/* Combine — strokes gained by yardage */}
      <section className="card space-y-3">
        <SectionHeading>Combine — strokes gained</SectionHeading>
        {data.limited ? (
          <>
            {latest ? (
              <p className="text-sm text-slate-600">
                Latest Combine score:{" "}
                <span className="font-display text-xl font-bold text-masters-800">
                  {latest.totalScore > 0 ? latest.totalScore : "—"}
                </span>{" "}
                <span className="text-slate-500">({latest.testDate})</span>
              </p>
            ) : null}
            <PaidNotice planHref={data.planHref} what="Combine strokes gained by yardage" />
          </>
        ) : data.tests.length === 0 ? (
          <EmptyState
            title="No Combine test yet"
            ctaHref={data.combineHref}
            ctaLabel="Add a Combine test"
          >
            Once the first test is in, this page shows strokes gained for
            every yardage — so you can see exactly which distances are
            costing shots.
          </EmptyState>
        ) : (
          <>
            <p className="text-sm text-slate-500">
              Latest test: <span className="font-semibold text-slate-700">{latest?.testDate}</span>
              {" · "}Score:{" "}
              <span className="font-semibold text-slate-700">
                {latest && latest.totalScore > 0 ? latest.totalScore : "—"}
              </span>
              {" · "}SG per shot:{" "}
              <span className="font-semibold text-slate-700">
                {latest ? formatSg(latest.sgPerShot[benchmark]) : "—"}
              </span>
            </p>
            <ul className="space-y-2">
              {latest?.bands.map((b) => (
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
              {latest?.driver ? (
                <li className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 font-medium text-slate-700">Driver</span>
                  <span className="w-16 shrink-0 text-slate-500">
                    {latest.driver.finishYards} yds left
                  </span>
                  <SgBar value={latest.driver.sgPerShot[benchmark]} scale={50} />
                </li>
              ) : null}
            </ul>
            <p className="text-xs leading-5 text-slate-500">
              Estimated from the average finish distance at each yardage —
              the Combine stores one average per yardage, not every shot.
              Driver assumes a 400-yard par 4.
            </p>

            {data.tests.length > 1 ? (
              <>
                <h3 className="font-display text-lg text-masters-800">SG trend by test</h3>
                <ul className="divide-y divide-slate-100">
                  {[...data.tests].reverse().map((t) => (
                    <li key={t.testDate} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span>{t.testDate}</span>
                      <span className="text-slate-500">
                        Score {t.totalScore > 0 ? t.totalScore : "—"}
                      </span>
                      <span
                        className={`font-semibold ${
                          (t.sgPerShot[benchmark] ?? 0) >= 0 ? "text-masters-700" : "text-red-600"
                        }`}
                      >
                        {formatSg(t.sgPerShot[benchmark])} / shot
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <p>
              <Link href={data.combineHref} className="text-sm font-semibold text-masters-700 underline">
                See the full Combine page →
              </Link>
            </p>
          </>
        )}
      </section>

      {/* Rounds */}
      <section className="card space-y-3">
        <SectionHeading>Rounds</SectionHeading>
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
                {formatSg(data.puttingSgPer18)}
              </span>
              {avgVsExpected != null && data.handicap != null ? (
                <>
                  {" · "}Average vs handicap expectation:{" "}
                  <span className="font-semibold">
                    {avgVsExpected > 0 ? "+" : ""}
                    {avgVsExpected.toFixed(1)}
                  </span>
                </>
              ) : null}
            </p>
            <ul className="divide-y divide-slate-100">
              {recentRounds.map((r) => (
                <li key={`${r.roundDate}-${r.grossScore}`} className="py-2.5">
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
                    {r.sgPuttingPer18 != null ? ` · SG putting ${formatSg(r.sgPuttingPer18)} / 18` : ""}
                    {r.vsExpected != null
                      ? ` · ${r.vsExpected > 0 ? "+" : ""}${r.vsExpected.toFixed(1)} vs handicap expectation`
                      : ""}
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
      </section>

      {/* Practice */}
      <section className="card space-y-3">
        <SectionHeading>Practice</SectionHeading>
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
      </section>

      <p className="text-xs leading-5 text-slate-500">
        Benchmarks are Mark Broadie&apos;s expected-strokes tables — Scratch
        is the default, PGA Tour is the tougher comparison. Combine strokes
        gained is estimated from average finish distances (see the note
        above); putting uses the 32-putt benchmark (16 for 9 holes), the
        same as the rounds page. Off the tee and around the green need
        shot-by-shot rounds, which is the next step.
      </p>
    </div>
  );
}
