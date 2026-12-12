import EmptyState from "@/app/empty-state";
import { getDartsHomeData, getOrCreateDartsPlayer, requireDartsFounder } from "../data";

/**
 * Darts drills shell (Stage 1) — coach-set drills assigned to the
 * player from darts_drill_assignments, tick-off state shown.
 * Categories: scoring, doubles, checkouts, bull, pressure.
 */
export default async function DartsDrillsPage() {
  const session = await requireDartsFounder();
  const player = await getOrCreateDartsPlayer(session);
  const { drills, assignments } = await getDartsHomeData(player);
  const drillById = new Map(drills.map((drill) => [drill.id, drill]));

  return (
    <div className="space-y-5">
      <section className="card box-dark border-gold/60">
        <h2 className="font-display text-2xl font-bold text-white">
          Drills &amp; practice
        </h2>
        <p className="mt-1 text-sm leading-6 text-white/85">
          Coach-set drills across scoring, doubles, checkouts, bull and
          pressure routines — tick them off as you go, same as golf.
        </p>
      </section>

      {assignments.length === 0 ? (
        <EmptyState title="No drills set yet">
          When your coach sets scoring, doubles, checkout, bull or
          pressure drills, they land here to tick off — with video
          demos of your throwing action, just like swing feedback.
        </EmptyState>
      ) : (
        <section className="space-y-3">
          {assignments.map((assignment) => {
            const drill = drillById.get(assignment.drill_id);
            if (!drill) return null;
            const done = assignment.done_at != null;
            return (
              <div
                key={assignment.id}
                className="card box-dark flex items-start justify-between gap-3 border-gold/60"
              >
                <div>
                  <p className="font-semibold text-white">{drill.title}</p>
                  <p className="text-xs font-bold uppercase tracking-wide text-gold-bright">
                    {drill.category}
                  </p>
                  {drill.instructions && (
                    <p className="mt-1 text-sm leading-6 text-white/85">
                      {drill.instructions}
                    </p>
                  )}
                </div>
                <span
                  className={
                    done
                      ? "badge bg-emerald-400 text-[#052e16]"
                      : "badge bg-white/15 text-white"
                  }
                >
                  {done ? "Done" : "To do"}
                </span>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
