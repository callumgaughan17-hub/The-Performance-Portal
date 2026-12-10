import {
  averageCombineSGPerShot,
  averageRoundSGPer18,
  combineHistorySG,
  expectedScore,
  handicapLosses,
  roundSG,
  type SgCategory,
} from "@/lib/strokes-gained";
import type { CombineRow } from "@/lib/combine";
import {
  parseMakes,
  type PuttingTestRow,
} from "@/lib/putting-test";
import {
  puttingTestSG,
} from "@/lib/strokes-gained";
import {
  lastPracticedLabel,
  practiceStreak,
  roundAverages,
  sessionsThisWeek,
  type PracticeLogRow,
  type RoundRow,
  type RoundShotRow,
} from "@/lib/practice";
import type { PerformanceData, PerformanceTest } from "@/app/performance-view";
import type { DrillRow } from "@/lib/round-drills";

/**
 * Build the Performance & stats data for one pupil, from the rows
 * the server pages fetch. All three benchmarks are pre-computed here
 * so the client-side benchmark toggle is instant. No new queries,
 * no schema changes. The handicap benchmark is modelled (see
 * strokes-gained.ts) and needs the pupil's stored handicap — when
 * there is none, its numbers are null and the toggle falls back
 * to Scratch.
 */
export function buildPerformanceData(args: {
  pupilName: string;
  dashboardHref: string;
  combineHref: string;
  practiceHref: string;
  shotsBase: string;
  planHref: string;
  /** The signed-in viewer — scopes the stored SG benchmark. */
  viewerId: string | null;
  handicap: number | null;
  goalHandicap: number | null;
  limited: boolean;
  tests: CombineRow[];
  /** ?test=<id> from the Test centre page — which old test the
   *  "Combine — strokes gained" box shows. Ignored for Free
   *  pupils (latest only, like the Combine panel) and for
   *  unknown ids (falls back to the latest). */
  selectedTestId?: number | null;
  /** Putting tests, oldest first — the latest one's overall SG is
   *  the putting fallback, ahead of the 32-putt assumption. */
  puttingTests: PuttingTestRow[];
  rounds: RoundRow[];
  shots: RoundShotRow[];
  logs: PracticeLogRow[];
  /** The drill library (id, title, category, focus_area,
   *  is_basic) — for the suggested-drills lines under each SG
   *  category. Suggestions are display-only, never assignments. */
  drills: DrillRow[];
  /** The drill-library link for this viewer (practice page, #drill-library). */
  drillsHref: string;
}): PerformanceData {
  const historyScratch = combineHistorySG(args.tests, "scratch");
  const historyTour = combineHistorySG(args.tests, "tour");
  const historyHandicap = combineHistorySG(args.tests, "handicap", args.handicap);
  // Keyed by test id, NOT by test date: two tests on the same day
  // used to collide in these maps, so every same-day test silently
  // inherited the last one's Tour/handicap figures.
  const tourById = new Map(historyTour.map((t) => [t.id, t]));
  const handicapById = new Map(historyHandicap.map((t) => [t.id, t]));

  // The putting fallback (32-putt benchmark comparison, stored per
  // round) is benchmark-free today. Against a handicap it is
  // adjusted by the published putting loss: a golfer of that
  // handicap is expected to take that many more putts per 18.
  const puttingLoss = args.handicap == null ? null : handicapLosses(args.handicap).putting;

  const tests: PerformanceTest[] = historyScratch.map((s) => {
    const t = tourById.get(s.id);
    const h = handicapById.get(s.id);
    return {
      id: s.id,
      testDate: s.testDate,
      totalScore: s.totalScore,
      sgPerShot: { scratch: s.sgPerShot, tour: t?.sgPerShot ?? null, handicap: h?.sgPerShot ?? null },
      bands: s.bands.map((b, i) => ({
        yardage: b.yardage,
        finishYards: b.finishYards,
        sgPerShot: {
          scratch: b.sgPerShot,
          tour: t?.bands[i]?.sgPerShot ?? null,
          handicap: h?.bands[i]?.sgPerShot ?? null,
        },
        estimated: b.estimated,
      })),
      driver:
        s.driver == null
          ? null
          : {
              finishYards: s.driver.finishYards ?? 0,
              sgPerShot: {
                scratch: s.driver.sgPerShot,
                tour: t?.driver?.sgPerShot ?? null,
                handicap: h?.driver?.sgPerShot ?? null,
              },
            },
    };
  });

  // The test the "Combine — strokes gained" box shows: the
  // selected old test, or the latest. Same rule as the Combine
  // panel — Free pupils always see the latest, and an unknown
  // id falls back to the latest so a stale link never shows a
  // blank box. "Where you lose shots" is round-based and does
  // not follow this selection.
  const latestTest = tests[tests.length - 1] ?? null;
  const shownCombineTest =
    args.limited || args.selectedTestId == null
      ? latestTest
      : (tests.find((t) => t.id === args.selectedTestId) ?? latestTest);
  // The raw Combine row behind shownCombineTest — same selection
  // rule — feeds the "Where the strokes go" per-area bars.
  const latestRow = args.tests[args.tests.length - 1] ?? null;
  const shownCombineRow =
    args.limited || args.selectedTestId == null
      ? latestRow
      : (args.tests.find((t) => t.id === args.selectedTestId) ?? latestRow);
  const viewingOlderCombine =
    shownCombineTest != null &&
    latestTest != null &&
    shownCombineTest.id !== latestTest.id;

  const sortedRounds = [...args.rounds].sort(
    (a, b) => b.round_date.localeCompare(a.round_date) || b.id - a.id,
  );

  // Shot-by-shot SG, per round, under all three benchmarks. A round
  // with no shots gets nulls — it still shows, just without SG.
  const shotsByRound = new Map<number, RoundShotRow[]>();
  for (const s of args.shots) {
    const list = shotsByRound.get(s.round_id) ?? [];
    list.push(s);
    shotsByRound.set(s.round_id, list);
  }
  const roundSgScratch = new Map<number, ReturnType<typeof roundSG>>();
  const roundSgTour = new Map<number, ReturnType<typeof roundSG>>();
  const roundSgHandicap = new Map<number, ReturnType<typeof roundSG>>();
  for (const r of sortedRounds) {
    const list = shotsByRound.get(r.id) ?? [];
    roundSgScratch.set(r.id, roundSG(list, "scratch"));
    roundSgTour.set(r.id, roundSG(list, "tour"));
    roundSgHandicap.set(r.id, roundSG(list, "handicap", args.handicap));
  }
  // Rolling per-18 SG by category over the last 5 rounds with
  // shots (newest first) — what "Where you lose shots" reads.
  const rollingScratch = averageRoundSGPer18(
    sortedRounds.map((r) => ({ sg: roundSgScratch.get(r.id) ?? null, holes: r.holes })),
  );
  const rollingTour = averageRoundSGPer18(
    sortedRounds.map((r) => ({ sg: roundSgTour.get(r.id) ?? null, holes: r.holes })),
  );
  const rollingHandicap = averageRoundSGPer18(
    sortedRounds.map((r) => ({ sg: roundSgHandicap.get(r.id) ?? null, holes: r.holes })),
  );

  // Putt count behind the shot-derived Putting bar — the bar is a
  // rolling average over the last 5 rounds with shots, so a pupil
  // with one logged putt gets a figure from that single putt.
  // Null when no round has shots yet.
  const rollingRoundsWithShots = sortedRounds
    .filter((r) => (shotsByRound.get(r.id) ?? []).length > 0)
    .slice(0, 5);
  const puttingShotCount =
    rollingRoundsWithShots.length === 0
      ? null
      : rollingRoundsWithShots.reduce(
          (n, r) =>
            n +
            (shotsByRound.get(r.id) ?? []).filter((s) => s.start_lie === "green").length,
          0,
        );

  const puttingBase = roundAverages(args.rounds)?.sgPuttingPer18 ?? null;
  const puttingByBenchmark = {
    scratch: puttingBase,
    tour: puttingBase,
    handicap:
      puttingBase == null || puttingLoss == null ? null : puttingBase - puttingLoss,
  };

  // Putting test fallback: the LATEST putting test's overall SG
  // per putt, under each benchmark — a real measurement, so it
  // outranks the 32-putt assumption below. Null when no putting
  // test exists yet.
  const latestPutting = (args.puttingTests ?? []).slice(-1)[0] ?? null;
  const puttingTestSg = {
    scratch: latestPutting
      ? puttingTestSG(parseMakes(latestPutting.makes_json), "scratch").overall
      : null,
    tour: latestPutting
      ? puttingTestSG(parseMakes(latestPutting.makes_json), "tour").overall
      : null,
    handicap: latestPutting
      ? puttingTestSG(parseMakes(latestPutting.makes_json), "handicap", args.handicap).overall
      : null,
  };

  return {
    pupilName: args.pupilName,
    dashboardHref: args.dashboardHref,
    combineHref: args.combineHref,
    practiceHref: args.practiceHref,
    shotsBase: args.shotsBase,
    planHref: args.planHref,
    viewerId: args.viewerId,
    handicap: args.handicap,
    goalHandicap: args.goalHandicap,
    limited: args.limited,
    approachSgPerShot: {
      scratch: averageCombineSGPerShot(historyScratch),
      tour: averageCombineSGPerShot(historyTour),
      handicap: averageCombineSGPerShot(historyHandicap),
    },
    puttingSgPer18: puttingByBenchmark,
    puttingShotCount,
    puttingTestSg,
    puttingTestDate: latestPutting?.test_date ?? null,
    drills: args.drills,
    drillsHref: args.drillsHref,
    roundSg: {
      scratch: rollingScratch,
      tour: rollingTour,
      handicap: rollingHandicap,
    },
    tests,
    /** The Combine test the "Combine — strokes gained" box
     *  shows (the ?test= selection, or the latest). */
    shownCombineTest,
    /** The raw Combine row behind shownCombineTest. */
    shownCombineRow,
    /** True when shownCombineTest is an older test, not the latest. */
    viewingOlderCombine,
    rounds: sortedRounds.map((r) => {
      const expected = expectedScore(r.par, r.holes, args.handicap);
      const sgS = roundSgScratch.get(r.id) ?? null;
      const sgT = roundSgTour.get(r.id) ?? null;
      const sgH = roundSgHandicap.get(r.id) ?? null;
      const sgPuttingPer18 = r.sg_putting != null ? r.sg_putting * (18 / r.holes) : null;
      return {
        id: r.id,
        roundDate: r.round_date,
        course: r.course,
        holes: r.holes,
        grossScore: r.gross_score,
        par: r.par,
        gir: r.gir,
        putts: r.putts,
        sgPutting: r.sg_putting,
        sgPuttingPer18: {
          scratch: sgPuttingPer18,
          tour: sgPuttingPer18,
          handicap:
            sgPuttingPer18 == null || puttingLoss == null
              ? null
              : sgPuttingPer18 - puttingLoss,
        },
        vsExpected: expected != null ? r.gross_score - expected : null,
        shotSg: {
          scratch: sgS?.total ?? null,
          tour: sgT?.total ?? null,
          handicap: sgH?.total ?? null,
        },
        shotSgByCategory: {
          scratch: (sgS?.byCategory ?? null) as Record<SgCategory, number> | null,
          tour: (sgT?.byCategory ?? null) as Record<SgCategory, number> | null,
          handicap: (sgH?.byCategory ?? null) as Record<SgCategory, number> | null,
        },
        shots: sgS?.totalShots ?? 0,
        holesWithShots: sgS?.holesWithShots ?? 0,
      };
    }),
    practice: {
      sessionsThisWeek: sessionsThisWeek(args.logs),
      streak: practiceStreak(args.logs),
      // A round counts as practice — the label uses whichever is
      // newer, the latest logged session or the latest round.
      lastPractised: lastPracticedLabel(args.logs, sortedRounds[0]?.round_date ?? null),
      totalSessions: args.logs.length,
    },
  };
}
