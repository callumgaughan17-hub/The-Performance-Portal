import Link from "next/link";
import EmptyState from "@/app/empty-state";
import {
  bestLegDarts,
  dartsFocusFirst,
  dartsMilestones,
  derivedCheckoutPct,
  firstNineAverage,
  formatAverage,
  formatPct,
  legAverage,
  legsNewestFirst,
  legsWonPct,
  threeDartAverage,
  visitsAtLeast,
} from "@/lib/darts";
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "./data";

/**
 * Darts dashboard (Stage 3) — Focus First computed from real legs,
 * headline stats, recent legs, rewards milestones from real data,
 * quick links. Founder-only while darts is built in hiding.
 */
export default async function DartsDashboardPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { matches, legs } = await getDartsHomeData(player);

  const focus = dartsFocusFirst(legs);
  const average = threeDartAverage(legs);
  const first9 = firstNineAverage(legs);
  const checkout = derivedCheckoutPct(legs);
  const wonPct = legsWonPct(legs);
  const bestLeg = bestLegDarts(legs);
  const recentLegs = legsNewestFirst(matches, legs).slice(0, 5);
  const matchById = new Map(matches.map((match) => [match.id, match]));
  const milestones = dartsMilestones(legs);
  const achieved = milestones.filter((m) => m.achieved);
  const nextUp = milestones.filter((m) => !m.achieved).slice(0, 3);

  return (
    <div className="space-y-5">
      {/* Focus First — weakest area from real data (lib/darts.ts). */}
      <section className="card box-dark border-gold/60">
        <p className="text-xs font-bold uppercase tracking-widest text-gold-bright">
          Focus first
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold text-white">
          {focus.title}
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">{focus.line}</p>
        <Link href={focus.href} className="btn-gold mt-4">
          {focus.cta}
        </Link>
      </section>

      {/* Quick links */}
      <section className="grid grid-cols-3 gap-3">
        <Link
          href="/darts/scorer"
          className="card box-dark border-gold/60 text-center"
        >
          <p className="font-display text-lg font-bold text-white">Scorer</p>
          <p className="mt-0.5 text-xs text-white/75">
            Mate, bot or solo — every leg saved
          </p>
        </Link>
        <Link
          href="/darts/test-centre"
          className="card box-dark border-gold/60 text-center"
        >
          <p className="font-display text-lg font-bold text-white">Test Centre</p>
          <p className="mt-0.5 text-xs text-white/75">
            Checkout, doubles, scoring, bull
          </p>
        </Link>
        <Link
          href="/darts/import"
          className="card box-dark border-gold/60 text-center"
        >
          <p className="font-display text-lg font-bold text-white">Import</p>
          <p className="mt-0.5 text-xs text-white/75">
            Dartsmind, DartCounter, CSV
          </p>
        </Link>
      </section>

      {/* Headline stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {[
          { label: "3-dart average", value: formatAverage(average) },
          { label: "First-9 average", value: formatAverage(first9) },
          {
            label: "Checkout %",
            value: formatPct(checkout.pct),
            sub:
              checkout.attempts > 0
                ? `${checkout.hits}/${checkout.attempts} at a double`
                : undefined,
          },
          { label: "Legs won", value: formatPct(wonPct) },
          {
            label: "Best leg",
            value: bestLeg == null ? "—" : `${bestLeg} darts`,
          },
          { label: "180s", value: String(visitsAtLeast(legs, 180)) },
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
          })
        )}
      </section>

      {/* Rewards milestones from real data */}
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-xl font-bold text-white">Rewards</h2>
        {achieved.length === 0 ? (
          <p className="mt-1 text-sm leading-6 text-white/85">
            Milestones land here as you play — first 180, ton-plus
            checkout, legs banked.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {achieved.map((milestone) => (
              <li
                key={milestone.label}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-sm font-semibold text-white">
                  ★ {milestone.label}
                </span>
                <span className="badge bg-gold-bright text-[#052e16]">
                  {milestone.detail}
                </span>
              </li>
            ))}
          </ul>
        )}
        {nextUp.length > 0 ? (
          <>
            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-gold-bright">
              Next up
            </p>
            <ul className="mt-2 space-y-2">
              {nextUp.map((milestone) => (
                <li
                  key={milestone.label}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="text-sm text-white/85">{milestone.label}</span>
                  <span className="text-sm text-white/60">{milestone.detail}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}
