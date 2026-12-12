import EmptyState from "@/app/empty-state";
import { DARTS_TESTS } from "@/lib/darts";
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Darts Test Centre shell (Stage 1) — the five tests from the
 * sketch/mockup, with the player's latest score per test from
 * darts_tests and a real empty state until tests are taken.
 */
export default async function DartsTestCentrePage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { tests } = await getDartsHomeData(player);

  const latestByKind = new Map<string, number>();
  for (const test of tests) {
    if (!latestByKind.has(test.kind)) latestByKind.set(test.kind, test.score);
  }

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Test Centre
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          The darts Combine: five tests, one headline score each, history
          and personal bests your coach can see. Group sessions run the
          same tests with a leaderboard.
        </p>
      </section>

      <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        <div className="card box-dark border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">501 legs</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Practice legs against a set target. Records darts used,
            3-dart average, first-9 average and checkout attempts.
          </p>
          <p className="mt-3 text-sm font-semibold text-gold-bright">
            Played in the scorer
          </p>
        </div>
        {DARTS_TESTS.map((test) => {
          const latest = latestByKind.get(test.kind);
          return (
            <div key={test.kind} className="card box-dark border-gold/60">
              <h3 className="font-display text-xl font-bold text-white">
                {test.title}
              </h3>
              <p className="mt-1 text-sm leading-6 text-white/85">{test.blurb}</p>
              <p className="mt-3 text-sm font-semibold text-gold-bright">
                {latest == null
                  ? "No score yet"
                  : `Latest: ${latest} ${test.scoreLabel}`}
              </p>
            </div>
          );
        })}
      </section>

      {tests.length === 0 && (
        <EmptyState title="No tests taken yet" ctaHref="/darts/scorer" ctaLabel="Open the scorer">
          Your first Test Centre scores land here — checkout challenge,
          doubles around the board, scoring and bull — with your trend
          over time.
        </EmptyState>
      )}
    </div>
  );
}
