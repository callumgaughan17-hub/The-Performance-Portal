import Link from "next/link";
import EmptyState from "@/app/empty-state";
import {
  bestLegDarts,
  firstNineAverage,
  formatAverage,
  formatPct,
  legsWonPct,
  threeDartAverage,
  visitsAtLeast,
} from "@/lib/darts";
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "./data";

/**
 * Darts dashboard shell (Stage 1) — mockup layout: Focus First,
 * headline stats, recent legs, rewards. Real data from the
 * darts_ tables for the signed-in founder's player row; graceful
 * empty states until legs are played/imported (Stage 2 scorer).
 */
export default async function DartsDashboardPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { matches, legs } = await getDartsHomeData(player);

  const average = threeDartAverage(legs);
  const first9 = firstNineAverage(legs);
  const wonPct = legsWonPct(legs);
  const bestLeg = bestLegDarts(legs);
  const tonPlus = visitsAtLeast(legs, 100);
  const oneEighties = visitsAtLeast(legs, 180);
  const recentLegs = legs.slice(0, 5);
  const matchById = new Map(matches.map((match) => [match.id, match]));

  return (
    <div className="space-y-5">
      {/* Focus First — weakest area once there is data; until then
          it points at the first leg. */}
      <section className="card box-dark border-gold/60">
        <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
          Focus first
        </p>
        {legs.length === 0 ? (
          <>
            <h2 className="mt-1 font-display text-2xl font-bold text-white">
              Play your first leg
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Your average, first-9, checkout % and weakest area land
              here once legs are in. Open the scorer and throw.
            </p>
            <Link href="/darts/scorer" className="btn-gold mt-4">
              Open the scorer
            </Link>
          </>
        ) : (
          <>
            <h2 className="mt-1 font-display text-2xl font-bold text-white">
              {first9 != null && average != null && first9 < average
                ? "Scoring start"
                : "Finishing"}
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">
              {first9 != null && average != null && first9 < average
                ? `Your first-9 (${formatAverage(first9)}) is running below your overall average (${formatAverage(average)}) — the start of the leg is where the points are.`
                : `Legs won ${formatPct(wonPct)} — doubles practice is the quickest win from here.`}
            </p>
            <Link href="/darts/drills" className="btn-gold mt-4">
              See your drills
            </Link>
          </>
        )}
      </section>

      {/* Headline stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { label: "3-dart average", value: formatAverage(average) },
          { label: "First-9 average", value: formatAverage(first9) },
          { label: "Legs won", value: formatPct(wonPct) },
          { label: "Best leg", value: bestLeg == null ? "—" : `${bestLeg} darts` },
          { label: "100+ visits", value: String(tonPlus) },
          { label: "180s", value: String(oneEighties) },
        ].map((stat) => (
          <div key={stat.label} className="card box-dark border-gold/60 text-center">
            <p className="font-display text-3xl font-bold text-gold-bright">
              {stat.value}
            </p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-white/75">
              {stat.label}
            </p>
          </div>
        ))}
      </section>

      {/* Recent legs */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-masters-800">
          Recent legs
        </h2>
        {recentLegs.length === 0 ? (
          <EmptyState
            title="No legs yet"
            ctaHref="/darts/scorer"
            ctaLabel="Score a leg"
          >
            Legs you play in the scorer — or import from Dartsmind and
            DartCounter — show up here with your average and checkout.
          </EmptyState>
        ) : (
          recentLegs.map((leg) => {
            const match = matchById.get(leg.match_id);
            const legAverage =
              leg.darts_thrown > 0
                ? formatAverage((leg.scored / leg.darts_thrown) * 3)
                : "—";
            return (
              <div
                key={leg.id}
                className="card box-dark flex items-center justify-between gap-3 border-gold/60"
              >
                <div>
                  <p className="font-semibold text-white">
                    {leg.won ? "Leg won" : "Leg lost"}
                    {match?.opponent_name ? ` vs ${match.opponent_name}` : ""}
                  </p>
                  <p className="text-sm text-white/75">
                    {leg.darts_thrown} darts · average {legAverage}
                    {leg.checkout_score != null
                      ? ` · checkout ${leg.checkout_score}${leg.checkout_dart ? ` (${leg.checkout_dart})` : ""}`
                      : ""}
                  </p>
                </div>
                <span
                  className={
                    leg.won
                      ? "badge bg-emerald-400 text-[#052e16]"
                      : "badge bg-white/15 text-white"
                  }
                >
                  {leg.won ? "Won" : "Lost"}
                </span>
              </div>
            );
          })
        )}
      </section>

      {/* Rewards placeholder — same system as golf, darts rewards
          land with the later stages. */}
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-xl font-bold text-white">Rewards</h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Hit your drill and Test Centre targets to earn rewards from
          your coach — first 180, checkout streaks and Most Improved
          on the leaderboard.
        </p>
      </section>
    </div>
  );
}
