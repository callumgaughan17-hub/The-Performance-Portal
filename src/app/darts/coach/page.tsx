import EmptyState from "@/app/empty-state";
import { getAllDartsPlayers, requireDartsFounder } from "../data";

/**
 * Darts coach shell (Stage 1) — squad list from darts_players,
 * diary/inbox placeholders in mockup layout. Founder-gated like
 * every /darts route.
 */
export default async function DartsCoachPage() {
  await requireDartsFounder();
  const players = await getAllDartsPlayers();

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Coach view
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Your squad&apos;s averages, Test Centre scores and drills —
          plus the diary, packages and messaging you already use for
          golf.
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-xl font-bold text-masters-800">
          Squad
        </h3>
        {players.length === 0 ? (
          <EmptyState title="No darts players yet">
            Players appear here as they join TPP Darts — invite them
            with your coach code and their legs, tests and drills show
            up in your squad.
          </EmptyState>
        ) : (
          players.map((player) => (
            <div
              key={player.id}
              className="card box-dark flex items-center justify-between gap-3 border-gold/60"
            >
              <p className="font-semibold text-white">
                {player.display_name ?? "Darts player"}
              </p>
              <span className="badge bg-white/15 text-white">
                {player.coach_id ? "With coach" : "Standalone"}
              </span>
            </div>
          ))
        )}
      </section>

      <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        <div className="card box-dark border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">Diary</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Lesson slots, packages and bookings run on the same diary
            as golf — one calendar for both sports.
          </p>
        </div>
        <div className="card box-dark border-gold/60">
          <h3 className="font-display text-xl font-bold text-white">Inbox</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">
            Throwing-action videos waiting for feedback, drill
            completions and messages from your players.
          </p>
        </div>
      </section>
    </div>
  );
}
