import Link from "next/link";
import EmptyState from "@/app/empty-state";
import {
  bestLegDarts,
  checkoutBands,
  derivedCheckoutPct,
  doublesBreakdown,
  firstNineAverage,
  formatAverage,
  formatPct,
  highestCheckout,
  legAverage,
  legsNewestFirst,
  legsWonPct,
  matchAverageTrend,
  threeDartAverage,
  visitsAtLeast,
  type MatchAveragePoint,
} from "@/lib/darts";
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Darts stats (Stage 3) — everything from the player's real legs:
 * headline tiles, average trend, checkout bands (finishes only —
 * attempts per band are not stored), doubles heat map from
 * dart-by-dart legs, recent form. Checkout % is derived by
 * replaying dart-by-dart legs (see lib/darts.ts); legs without
 * dart data never invent attempts.
 */
export default async function DartsStatsPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { legs, matches } = await getDartsHomeData(player);

  const average = threeDartAverage(legs);
  const first9 = firstNineAverage(legs);
  const checkout = derivedCheckoutPct(legs);
  const wonPct = legsWonPct(legs);
  const bestLeg = bestLegDarts(legs);
  const highest = highestCheckout(legs);
  const trend = matchAverageTrend(matches, legs);
  const bands = checkoutBands(legs);
  const totalFinishes = bands.reduce((sum, band) => sum + band.finishes, 0);
  const { doubles, legsWithDarts } = doublesBreakdown(legs);
  const maxDoubleHits = Math.max(0, ...doubles.map((d) => d.hits));
  const favourite = [...doubles].sort((a, b) => b.hits - a.hits)[0];
  const problem = doubles
    .filter((d) => d.attempts >= 3)
    .sort(
      (a, b) =>
        a.attemptHits / a.attempts - b.attemptHits / b.attempts ||
        b.attempts - a.attempts,
    )[0];
  const recentLegs = legsNewestFirst(matches, legs).slice(0, 10);
  const matchById = new Map(matches.map((match) => [match.id, match]));

  return (
    <div className="space-y-5">
      <p className="text-sm text-masters-800/80">
        Played elsewhere?{" "}
        <Link href="/darts/import" className="font-bold underline">
          Import matches
        </Link>{" "}
        from Dartsmind, DartCounter or a CSV export.
      </p>
      {/* Headline tiles */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { label: "3-dart average", value: formatAverage(average) },
          { label: "First-9 average", value: formatAverage(first9) },
          {
            label: "Checkout %",
            value: formatPct(checkout.pct),
            sub:
              checkout.attempts > 0
                ? `${checkout.hits}/${checkout.attempts} darts at a double`
                : "from dart-by-dart legs",
          },
          { label: "Legs won", value: formatPct(wonPct) },
          {
            label: "Best leg",
            value: bestLeg == null ? "—" : `${bestLeg} darts`,
          },
          {
            label: "Highest checkout",
            value: highest == null ? "—" : String(highest),
          },
          { label: "180s", value: String(visitsAtLeast(legs, 180)) },
          { label: "140+ visits", value: String(visitsAtLeast(legs, 140)) },
          { label: "100+ visits", value: String(visitsAtLeast(legs, 100)) },
        ].map((stat) => (
          <div key={stat.label} className="card box-dark border-gold/60 text-center">
            <p className="font-display text-3xl font-bold text-gold-bright">
              {stat.value}
            </p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-white/75">
              {stat.label}
            </p>
            {stat.sub ? (
              <p className="mt-0.5 text-[11px] text-white/60">{stat.sub}</p>
            ) : null}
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
          {/* Average trend */}
          <section className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">
              Average trend
            </h2>
            <p className="mt-1 text-sm text-white/75">
              3-dart average per match, oldest to newest.
            </p>
            {trend.length === 0 ? (
              <p className="mt-3 text-sm leading-6 text-white/85">
                No match averages yet — score a leg and the line starts.
              </p>
            ) : (
              <TrendChart points={trend} overall={average} />
            )}
          </section>

          {/* Checkout bands — finishes only, honestly labelled. */}
          <section className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">
              Checkout bands
            </h2>
            <p className="mt-1 text-sm leading-6 text-white/85">
              Finishes taken by band. Attempts per band aren&apos;t
              recorded, so this is finishes — not a percentage.
            </p>
            {totalFinishes === 0 ? (
              <p className="mt-3 text-sm leading-6 text-white/85">
                No finishes recorded yet. Win a leg with a checkout and
                it lands in its band here.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {bands.map((band) => (
                  <div key={band.label} className="flex items-center gap-3">
                    <span className="w-16 shrink-0 text-sm font-semibold text-white">
                      {band.label}
                    </span>
                    <div className="h-5 flex-1 overflow-hidden rounded bg-white/10">
                      <div
                        className="h-full rounded bg-gold-bright"
                        style={{
                          width: `${Math.max(band.finishes > 0 ? 6 : 0, (band.finishes / Math.max(1, ...bands.map((b) => b.finishes))) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="w-24 shrink-0 text-right text-sm text-white/85">
                      {band.finishes} finish{band.finishes === 1 ? "" : "es"}
                      {band.highest != null ? ` · best ${band.highest}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Doubles heat map */}
          <section className="card box-dark border-gold/60">
            <h2 className="font-display text-xl font-bold text-white">Doubles</h2>
            {legsWithDarts === 0 ? (
              <p className="mt-1 text-sm leading-6 text-white/85">
                Favourite and problem doubles come from dart-by-dart legs
                — scorer legs and Dartsmind imports carry every dart.
                None of your legs have dart-by-dart data yet.
              </p>
            ) : (
              <>
                <p className="mt-1 text-sm leading-6 text-white/85">
                  {favourite && favourite.hits > 0
                    ? `Favourite: ${favourite.label} (${favourite.hits} hit${favourite.hits === 1 ? "" : "s"}). `
                    : ""}
                  {problem
                    ? `Problem: ${problem.label} — ${problem.attemptHits} from ${problem.attempts} darts at it to finish.`
                    : "No problem double yet — keep throwing."}
                </p>
                <div className="mt-4 grid grid-cols-7 gap-1.5">
                  {doubles.map((d) => {
                    const intensity =
                      maxDoubleHits > 0 ? d.hits / maxDoubleHits : 0;
                    return (
                      <div
                        key={d.label}
                        title={`${d.label}: ${d.hits} hit, ${d.attemptHits}/${d.attempts} to finish`}
                        className="rounded-lg border border-gold/40 px-1 py-2 text-center"
                        style={{
                          backgroundColor: `rgba(242, 201, 76, ${0.08 + intensity * 0.75})`,
                        }}
                      >
                        <p
                          className={`text-xs font-bold ${intensity > 0.55 ? "text-[#052e16]" : "text-white"}`}
                        >
                          {d.label}
                        </p>
                        <p
                          className={`text-[11px] ${intensity > 0.55 ? "text-[#052e16]/80" : "text-white/70"}`}
                        >
                          {d.hits}
                          {d.attempts > 0 ? ` · ${d.attemptHits}/${d.attempts}` : ""}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-white/60">
                  Gold intensity = doubles hit. Small figures are
                  hit/attempts when throwing at that double to finish,
                  from {legsWithDarts} dart-by-dart leg
                  {legsWithDarts === 1 ? "" : "s"}.
                </p>
              </>
            )}
          </section>

          {/* Recent form */}
          <section className="space-y-3">
            <h2 className="font-display text-xl font-bold text-masters-800">
              Recent form — last {recentLegs.length} leg
              {recentLegs.length === 1 ? "" : "s"}
            </h2>
            {recentLegs.map((leg) => {
              const match = matchById.get(leg.match_id);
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
                      {leg.darts_thrown} darts · average{" "}
                      {formatAverage(legAverage(leg))}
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
            })}
            <p className="text-center text-sm">
              <Link href="/darts/scorer" className="font-semibold text-masters-800 underline">
                Score another leg
              </Link>
            </p>
          </section>
        </>
      )}
    </div>
  );
}

/** Hand-drawn SVG trend: gold line + dots on the deep green card,
 * dashed line at the overall average. No chart library. */
function TrendChart({
  points,
  overall,
}: {
  points: MatchAveragePoint[];
  overall: number | null;
}) {
  const width = 640;
  const height = 220;
  const padX = 36;
  const padTop = 18;
  const padBottom = 30;
  const values = points.map((point) => point.average);
  const min = Math.floor(Math.min(...values, overall ?? Infinity) - 5);
  const max = Math.ceil(Math.max(...values, overall ?? -Infinity) + 5);
  const span = Math.max(10, max - min);
  const x = (index: number) =>
    points.length === 1
      ? width / 2
      : padX + (index / (points.length - 1)) * (width - padX * 2);
  const y = (value: number) =>
    padTop + (1 - (value - min) / span) * (height - padTop - padBottom);
  const line = points
    .map((point, index) => `${x(index)},${y(point.average)}`)
    .join(" ");
  const first = points[0];
  const last = points[points.length - 1];
  const dateLabel = (iso: string) =>
    new Date(iso).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });

  return (
    <div className="mt-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        role="img"
        aria-label={`Average trend across ${points.length} matches, latest ${formatAverage(last.average)}`}
      >
        {overall != null ? (
          <>
            <line
              x1={padX}
              x2={width - padX}
              y1={y(overall)}
              y2={y(overall)}
              stroke="rgba(255,255,255,0.45)"
              strokeDasharray="5 5"
              strokeWidth="1.5"
            />
            <text
              x={width - padX}
              y={y(overall) - 6}
              textAnchor="end"
              fill="rgba(255,255,255,0.75)"
              fontSize="13"
            >
              overall {formatAverage(overall)}
            </text>
          </>
        ) : null}
        {points.length > 1 ? (
          <polyline
            points={line}
            fill="none"
            stroke="#f2c94c"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {points.map((point, index) => (
          <g key={point.matchId}>
            <circle
              cx={x(index)}
              cy={y(point.average)}
              r="5"
              fill="#f2c94c"
              stroke="#052e16"
              strokeWidth="2"
            />
            <text
              x={x(index)}
              y={y(point.average) - 12}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="13"
              fontWeight="700"
            >
              {formatAverage(point.average)}
            </text>
          </g>
        ))}
        <text x={padX} y={height - 8} fill="rgba(255,255,255,0.7)" fontSize="12">
          {dateLabel(first.playedAt)}
        </text>
        {points.length > 1 ? (
          <text
            x={width - padX}
            y={height - 8}
            textAnchor="end"
            fill="rgba(255,255,255,0.7)"
            fontSize="12"
          >
            {dateLabel(last.playedAt)}
          </text>
        ) : null}
      </svg>
      {points.length === 1 ? (
        <p className="text-sm text-white/75">
          One match in — the line builds as you play more.
        </p>
      ) : null}
    </div>
  );
}
