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
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Darts stats shell (Stage 1) — headline numbers from real legs,
 * checkout bands and doubles breakdown as empty states until
 * dart-by-dart data arrives (scorer / Dartsmind import).
 */
export default async function DartsStatsPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { legs, matches } = await getDartsHomeData(player);

  const average = threeDartAverage(legs);
  const first9 = firstNineAverage(legs);
  const wonPct = legsWonPct(legs);
  const bestLeg = bestLegDarts(legs);
  const matchesWon = matches.filter(
    (match) => match.legs_won > match.legs_lost,
  ).length;

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { label: "3-dart average", value: formatAverage(average) },
          { label: "First-9 average", value: formatAverage(first9) },
          { label: "Legs won", value: formatPct(wonPct) },
          {
            label: "Matches won",
            value: matches.length ? `${matchesWon}/${matches.length}` : "—",
          },
          { label: "Best leg", value: bestLeg == null ? "—" : `${bestLeg} darts` },
          { label: "180s", value: String(visitsAtLeast(legs, 180)) },
          { label: "140+ visits", value: String(visitsAtLeast(legs, 140)) },
          { label: "100+ visits", value: String(visitsAtLeast(legs, 100)) },
          { label: "Legs played", value: String(legs.length) },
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

      {legs.length === 0 ? (
        <EmptyState title="No stats yet" ctaHref="/darts/scorer" ctaLabel="Score a leg">
          Play legs in the scorer or import a Dartsmind or DartCounter
          screenshot and your averages, checkout bands and doubles
          breakdown build up here.
        </EmptyState>
      ) : (
        <>
          <section className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">
              Checkout bands
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Finishes taken by band — 61–100 and 101–170 — build from
              your checkout challenge tests and legs with a recorded
              finish.
            </p>
          </section>
          <section className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">
              Doubles
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Favourite and problem doubles come from dart-by-dart legs —
              scorer legs and Dartsmind imports carry every dart.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
