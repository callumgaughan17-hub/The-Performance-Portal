import Link from "next/link";
import EmptyState from "@/app/empty-state";
import {
  dartsFocusFirst,
  derivedCheckoutPct,
  formatAverage,
  formatPct,
  legsNewestFirst,
  threeDartAverage,
} from "@/lib/darts";
import { getDartsSquad, requireDartsFounder } from "../data";

/**
 * Darts coach view (Stage 5) — squad list with real headline
 * numbers per player, diary/inbox links into the shared golf
 * platform. Founder-gated like every /darts route; founders see
 * every darts player, their own squad first and labelled.
 */
export default async function DartsCoachPage() {
  const session = await requireDartsFounder();
  const squad = await getDartsSquad(session);
  const mine = squad.filter((entry) => entry.mine);
  const others = squad.filter((entry) => !entry.mine);

  const renderEntry = (entry: (typeof squad)[number]) => {
    const { player, matches, legs } = entry;
    const average = threeDartAverage(legs);
    const checkout = derivedCheckoutPct(legs);
    const focus = dartsFocusFirst(legs);
    const lastLeg = legsNewestFirst(matches, legs)[0];
    const lastMatch = lastLeg
      ? matches.find((match) => match.id === lastLeg.match_id)
      : undefined;
    const lastActive = lastMatch
      ? new Date(lastMatch.played_at).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          timeZone: "Europe/London",
        })
      : null;
    return (
      <Link
        key={player.id}
        href={`/darts/coach/${player.id}`}
        className="card box-dark block border-gold/60"
      >
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-lg font-bold text-white">
            {player.display_name ?? "Darts player"}
          </p>
          <span
            className={
              entry.mine
                ? "badge bg-gold-bright text-[#052e16]"
                : "badge bg-white/15 text-white"
            }
          >
            {entry.mine
              ? "Your squad"
              : player.coach_id
                ? "With another coach"
                : "Standalone"}
          </span>
        </div>
        <p className="mt-1 text-sm text-white/85">
          Average {formatAverage(average)} · checkout{" "}
          {formatPct(checkout.pct)} · {legs.length} leg
          {legs.length === 1 ? "" : "s"} played
          {lastActive ? ` · last active ${lastActive}` : " · no legs yet"}
        </p>
        <p className="mt-1 text-sm text-white/75">
          Focus first: <span className="font-semibold text-gold-bright">{focus.title}</span>
        </p>
      </Link>
    );
  };

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Coach view
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Your squad&apos;s averages, checkout rates and focus areas —
          tap a player for their legs, Test Centre bests and drills.
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-xl font-bold text-masters-800">
          Squad
        </h3>
        {squad.length === 0 ? (
          <EmptyState title="No darts players yet">
            Players appear here as they join TPP Darts — their legs,
            tests and drills show up in your squad.
          </EmptyState>
        ) : (
          <>
            {mine.map(renderEntry)}
            {others.length > 0 ? (
              <>
                <p className="pt-2 text-xs font-bold uppercase tracking-widest text-masters-800/70">
                  All darts players (founder view)
                </p>
                {others.map(renderEntry)}
              </>
            ) : null}
          </>
        )}
      </section>

      <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        <Link href="/coach/diary" className="card box-dark block border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">Diary</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Lesson slots, packages and bookings run on the same diary
            as golf — one calendar for both sports. Open your diary.
          </p>
        </Link>
        <Link href="/coach/inbox" className="card box-dark block border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">Inbox</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Videos waiting for feedback, drill completions and
            messages — the same inbox as golf. Open your inbox.
          </p>
        </Link>
      </section>
    </div>
  );
}
