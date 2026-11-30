import Link from "next/link";
import { deleteRound } from "@/app/actions-stage6";
import { SubmitButton } from "@/app/submit-button";
import {
  formatSg,
  puttsVsBenchmark,
  roundAverages,
  type RoundRow,
} from "@/lib/practice";

/**
 * On-course rounds — averages tile (score vs par, GIR and putts
 * normalised per 18 holes, Strokes Gained-style putting) plus the
 * round-by-round history. Averages mix 9- and 18-hole rounds by
 * scaling per-hole rates to 18 holes, so the numbers stay
 * comparable — the footnote says so.
 */
export default function RoundsPanel({
  rounds,
  canDelete,
  shotCounts,
  shotsBase,
}: {
  rounds: RoundRow[];
  canDelete: boolean;
  /** Shots logged per round id — drives the "Shots (n)" links. */
  shotCounts?: Record<number, number>;
  /** Base path of the shot-entry page, e.g. "/coach/practice/shots". */
  shotsBase?: string;
}) {
  const sorted = rounds
    .slice()
    .sort((a, b) => b.round_date.localeCompare(a.round_date) || b.id - a.id);
  const avg = roundAverages(sorted);

  return (
    <div className="space-y-4">
      {avg ? (
        <section className="card">
          <h2 className="font-display text-xl text-masters-800">On-course averages</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-xl bg-slate-100 px-2 py-3">
              <p className="text-[11px] font-bold tracking-wide text-slate-500">VS PAR</p>
              <p className="font-display text-2xl text-slate-900">
                {avg.vsPar > 0 ? "+" : ""}
                {avg.vsPar.toFixed(1)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-100 px-2 py-3">
              <p className="text-[11px] font-bold tracking-wide text-slate-500">GIR / 18</p>
              <p className="font-display text-2xl text-slate-900">{avg.girPer18.toFixed(1)}</p>
            </div>
            <div className="rounded-xl bg-slate-100 px-2 py-3">
              <p className="text-[11px] font-bold tracking-wide text-slate-500">PUTTS / 18</p>
              <p className="font-display text-2xl text-slate-900">{avg.puttsPer18.toFixed(1)}</p>
            </div>
            <div className="rounded-xl bg-slate-100 px-2 py-3">
              <p className="text-[11px] font-bold tracking-wide text-slate-500">SG PUTTING</p>
              <p
                className={`font-display text-2xl ${
                  avg.sgPuttingPer18 != null && avg.sgPuttingPer18 >= 0
                    ? "text-emerald-700"
                    : "text-red-700"
                }`}
              >
                {formatSg(avg.sgPuttingPer18)}
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Averages across {avg.rounds} logged round{avg.rounds === 1 ? "" : "s"}
            {avg.sgRounds > 0
              ? ` (${avg.sgRounds} with putting counted)`
              : ""}
            . 9-hole rounds are scaled to 18 holes so the numbers stay
            comparable. Strokes Gained-style putting is putts against
            the 32-putt benchmark (16 for 9 holes) — a simple
            benchmark comparison, not official Strokes Gained.
          </p>
        </section>
      ) : (
        <section className="card text-center">
          <p className="font-display text-xl text-masters-800">No rounds logged yet</p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">
            The Combine covers the range — rounds cover the course. Add
            a scorecard below and this page tracks score vs par,
            greens, fairways, putts and Strokes Gained-style putting
            alongside the Combine numbers.
          </p>
        </section>
      )}

      {sorted.length > 0 ? (
        <section className="card">
          <h2 className="font-display text-xl text-masters-800">Rounds</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {sorted.map((r) => (
              <li key={r.id} className="py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-semibold text-slate-900">
                    {r.gross_score}{" "}
                    <span className="font-normal text-slate-500">
                      ({r.gross_score - r.par > 0 ? "+" : ""}
                      {r.gross_score - r.par} vs par {r.par}
                      {r.holes === 9 ? " · 9 holes" : ""})
                    </span>
                  </p>
                  <p className="shrink-0 text-sm text-slate-500">{r.round_date}</p>
                </div>
                <p className="text-sm text-slate-500">
                  {r.course || "Course not noted"} · GIR {r.gir}/{r.holes} ·{" "}
                  {puttsVsBenchmark(r.putts, r.holes)} · Fairways{" "}
                  {r.fairways_hit}/{r.fairways_total}
                  {r.sg_putting != null
                    ? ` · SG putting ${formatSg(r.sg_putting)}`
                    : ""}
                </p>
                {r.note ? <p className="mt-0.5 text-sm text-slate-700">{r.note}</p> : null}
                {shotsBase ? (
                  <p className="mt-1">
                    <Link
                      href={`${shotsBase}?round=${r.id}`}
                      className="text-sm font-semibold text-masters-700 underline"
                    >
                      {(shotCounts?.[r.id] ?? 0) > 0
                        ? `Shots (${shotCounts?.[r.id]}) — strokes gained`
                        : "Add shots — strokes gained"}
                    </Link>
                  </p>
                ) : null}
                {canDelete ? (
                  <form
                    action={async (fd: FormData) => {
                      "use server";
                      await deleteRound(fd);
                    }}
                    className="mt-1"
                  >
                    <input type="hidden" name="round_id" value={r.id} />
                    <SubmitButton
                      className="text-xs font-semibold text-slate-400 underline"
                      pendingLabel="Deleting…"
                    >
                      Delete
                    </SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
