import {
  averageCombineSGPerShot,
  combineHistorySG,
  expectedScore,
} from "@/lib/strokes-gained";
import type { CombineRow } from "@/lib/combine";
import {
  lastPracticedLabel,
  practiceStreak,
  roundAverages,
  sessionsThisWeek,
  type PracticeLogRow,
  type RoundRow,
} from "@/lib/practice";
import type { PerformanceData, PerformanceTest } from "@/app/performance-view";

/**
 * Build the Performance page data for one pupil, from the rows the
 * server pages fetch. Both benchmarks are pre-computed here so the
 * client-side benchmark toggle is instant. No new queries, no
 * schema changes.
 */
export function buildPerformanceData(args: {
  pupilName: string;
  dashboardHref: string;
  combineHref: string;
  practiceHref: string;
  planHref: string;
  handicap: number | null;
  goalHandicap: number | null;
  limited: boolean;
  tests: CombineRow[];
  rounds: RoundRow[];
  logs: PracticeLogRow[];
}): PerformanceData {
  const historyScratch = combineHistorySG(args.tests, "scratch");
  const historyTour = combineHistorySG(args.tests, "tour");
  const tourByDate = new Map(historyTour.map((t) => [t.testDate, t]));

  const tests: PerformanceTest[] = historyScratch.map((s) => {
    const t = tourByDate.get(s.testDate);
    return {
      testDate: s.testDate,
      totalScore: s.totalScore,
      sgPerShot: { scratch: s.sgPerShot, tour: t?.sgPerShot ?? null },
      bands: s.bands.map((b, i) => ({
        yardage: b.yardage,
        finishYards: b.finishYards,
        sgPerShot: { scratch: b.sgPerShot, tour: t?.bands[i]?.sgPerShot ?? null },
        estimated: b.estimated,
      })),
      driver:
        s.driver == null
          ? null
          : {
              finishYards: s.driver.finishYards ?? 0,
              sgPerShot: { scratch: s.driver.sgPerShot, tour: t?.driver?.sgPerShot ?? null },
            },
    };
  });

  const sortedRounds = [...args.rounds].sort(
    (a, b) => b.round_date.localeCompare(a.round_date) || b.id - a.id,
  );

  return {
    pupilName: args.pupilName,
    dashboardHref: args.dashboardHref,
    combineHref: args.combineHref,
    practiceHref: args.practiceHref,
    planHref: args.planHref,
    handicap: args.handicap,
    goalHandicap: args.goalHandicap,
    limited: args.limited,
    approachSgPerShot: {
      scratch: averageCombineSGPerShot(historyScratch),
      tour: averageCombineSGPerShot(historyTour),
    },
    puttingSgPer18: roundAverages(args.rounds)?.sgPuttingPer18 ?? null,
    tests,
    rounds: sortedRounds.map((r) => {
      const expected = expectedScore(r.par, r.holes, args.handicap);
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
        sgPuttingPer18: r.sg_putting != null ? r.sg_putting * (18 / r.holes) : null,
        vsExpected: expected != null ? r.gross_score - expected : null,
      };
    }),
    practice: {
      sessionsThisWeek: sessionsThisWeek(args.logs),
      streak: practiceStreak(args.logs),
      lastPractised: lastPracticedLabel(args.logs),
      totalSessions: args.logs.length,
    },
  };
}
