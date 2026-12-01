import {
  averageCombineSGPerShot,
  averageRoundSGPer18,
  combineHistorySG,
  expectedScore,
  roundSG,
  type SgCategory,
} from "@/lib/strokes-gained";
import type { CombineRow } from "@/lib/combine";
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
  shotsBase: string;
  planHref: string;
  handicap: number | null;
  goalHandicap: number | null;
  limited: boolean;
  tests: CombineRow[];
  rounds: RoundRow[];
  shots: RoundShotRow[];
  logs: PracticeLogRow[];
}): PerformanceData {
  const historyScratch = combineHistorySG(args.tests, "scratch");
  const historyTour = combineHistorySG(args.tests, "tour");
  const tourByDate = new Map(historyTour.map((t) => [t.testDate, t]));

  const tests: PerformanceTest[] = historyScratch.map((s) => {
    const t = tourByDate.get(s.testDate);
    return {
      id: s.id,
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

  // Shot-by-shot SG, per round, under both benchmarks. A round
  // with no shots gets nulls — it still shows, just without SG.
  const shotsByRound = new Map<number, RoundShotRow[]>();
  for (const s of args.shots) {
    const list = shotsByRound.get(s.round_id) ?? [];
    list.push(s);
    shotsByRound.set(s.round_id, list);
  }
  const roundSgScratch = new Map<number, ReturnType<typeof roundSG>>();
  const roundSgTour = new Map<number, ReturnType<typeof roundSG>>();
  for (const r of sortedRounds) {
    const list = shotsByRound.get(r.id) ?? [];
    roundSgScratch.set(r.id, roundSG(list, "scratch"));
    roundSgTour.set(r.id, roundSG(list, "tour"));
  }
  // Rolling per-18 SG by category over the last 5 rounds with
  // shots (newest first) — what "Where you lose shots" reads.
  const rollingScratch = averageRoundSGPer18(
    sortedRounds.map((r) => ({ sg: roundSgScratch.get(r.id) ?? null, holes: r.holes })),
  );
  const rollingTour = averageRoundSGPer18(
    sortedRounds.map((r) => ({ sg: roundSgTour.get(r.id) ?? null, holes: r.holes })),
  );

  return {
    pupilName: args.pupilName,
    dashboardHref: args.dashboardHref,
    combineHref: args.combineHref,
    practiceHref: args.practiceHref,
    shotsBase: args.shotsBase,
    planHref: args.planHref,
    handicap: args.handicap,
    goalHandicap: args.goalHandicap,
    limited: args.limited,
    approachSgPerShot: {
      scratch: averageCombineSGPerShot(historyScratch),
      tour: averageCombineSGPerShot(historyTour),
    },
    puttingSgPer18: roundAverages(args.rounds)?.sgPuttingPer18 ?? null,
    roundSg: {
      scratch: rollingScratch,
      tour: rollingTour,
    },
    tests,
    rounds: sortedRounds.map((r) => {
      const expected = expectedScore(r.par, r.holes, args.handicap);
      const sgS = roundSgScratch.get(r.id) ?? null;
      const sgT = roundSgTour.get(r.id) ?? null;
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
        shotSg: {
          scratch: sgS?.total ?? null,
          tour: sgT?.total ?? null,
        },
        shotSgByCategory: {
          scratch: (sgS?.byCategory ?? null) as Record<SgCategory, number> | null,
          tour: (sgT?.byCategory ?? null) as Record<SgCategory, number> | null,
        },
        shots: sgS?.totalShots ?? 0,
        holesWithShots: sgS?.holesWithShots ?? 0,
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
