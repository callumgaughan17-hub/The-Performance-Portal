import Link from "next/link";
import { redirect } from "next/navigation";
import EmptyState from "@/app/empty-state";
import {
  DARTS_TESTS,
  bestLegDarts,
  dartsFocusFirst,
  dartsTestBest,
  derivedCheckoutPct,
  firstNineAverage,
  formatAverage,
  formatPct,
  highestCheckout,
  legAverage,
  legsNewestFirst,
  legsWonPct,
  threeDartAverage,
  visitsAtLeast,
} from "@/lib/darts";
import {
  getDartsHomeData,
  getDartsPlayerById,
  requireDartsFounder,
} from "../../data";
import CoachPupilDrills from "./coach-pupil-drills";

/**
 * Coach pupil detail (Stage 5) — headline stats, recent legs,
 * Test Centre bests, assigned drills + assign form. Gate: founder
 * (everyone who can reach darts while hidden) or the player's own
 * coach; anyone else goes back to the coach view.
 */
export default async function DartsCoachPupilPage({
  params,
}: {
  params: { playerId: string };
}) {
  const session = await requireDartsFounder();
  const playerId = Math.round(Number(params.playerId));
  const player =
    Number.isFinite(playerId) && playerId > 0
      ? await getDartsPlayerById(playerId)
      : null;
  if (
    !player ||
    (player.coach_id !== session.userId && !session.profile.is_founder)
  ) {
    redirect("/darts/coach");
  }

  const { matches, legs, tests, drills, assignments } =
    await getDartsHomeData(player);
  const focus = dartsFocusFirst(legs);
  const checkout = derivedCheckoutPct(legs);
  const recentLegs = legsNewestFirst(matches, legs).slice(0, 8);
  const matchById = new Map(matches.map((match) => [match.id, match]));
  const bestLeg = bestLegDarts(legs);
  const highest = highestCheckout(legs);

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <Link
          href="/darts/coach"
          className="text-sm font-semibold text-gold-bright"
        >
          ← Coach view
        </Link>
        <h2 className="mt-1 font-display text-2xl font-bold text-white">
          {player.display_name ?? "Darts player"}
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Focus first:{" "}
          <span className="font-semibold text-gold-bright">{focus.title}</span>{" "}
          — {focus.line}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { label: "3-dart average", value: formatAverage(threeDartAverage(legs)) },
          { label: "First-9 average", value: formatAverage(firstNineAverage(legs)) },
          {
            label: "Checkout %",
            value: formatPct(checkout.pct),
            sub:
              checkout.attempts > 0
                ? `${checkout.hits}/${checkout.attempts} at a double`
                : undefined,
          },
          { label: "Legs won", value: formatPct(legsWonPct(legs)) },
          { label: "Legs played", value: String(legs.length) },
          {
            label: "Best leg",
            value: bestLeg == null ? "—" : `${bestLeg} darts`,
          },
          {
            label: "Highest checkout",
            value: highest == null ? "—" : String(highest),
          },
          { label: "180s", value: String(visitsAtLeast(legs, 180)) },
          { label: "100+ visits", value: String(visitsAtLeast(legs, 100)) },
        ].map((stat) => (
          <div
            key={stat.label}
            className="card box-dark border-gold/60 text-center"
          >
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

      <section className="space-y-3">
        <h3 className="font-display text-xl font-bold text-masters-800">
          Recent legs
        </h3>
        {recentLegs.length === 0 ? (
          <EmptyState title="No legs yet">
            Legs from the scorer and imports show up here with the
            average and checkout.
          </EmptyState>
        ) : (
          recentLegs.map((leg) => {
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
                    {match
                      ? `${new Date(match.played_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })} · `
                      : ""}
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
          })
        )}
      </section>

      <section className="card box-dark border-gold/60">
        <h3 className="font-display text-xl font-bold text-white">
          Test Centre bests
        </h3>
        <ul className="mt-3 space-y-2">
          {DARTS_TESTS.map((test) => {
            const best = dartsTestBest(tests, test.kind);
            const latest = tests.find((t) => t.kind === test.kind);
            return (
              <li
                key={test.kind}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-sm font-semibold text-white">
                  {test.title}
                </span>
                <span className="text-sm text-white/75">
                  {best == null
                    ? "Not taken yet"
                    : `Best ${best} ${test.scoreLabel}${latest ? ` · latest ${latest.score}` : ""}`}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card box-dark border-gold/60">
        <h3 className="font-display text-xl font-bold text-white">Drills</h3>
        <div className="mt-3">
          <CoachPupilDrills
            playerId={player.id}
            drills={drills}
            assignments={assignments}
          />
        </div>
      </section>
    </div>
  );
}
