import { deletePracticeSession } from "@/app/actions-practice-import";
import SetClubTargetForm from "@/app/set-club-target-form";
import { SubmitButton } from "@/app/submit-button";
import {
  formatSg,
  practiceSourceLabel,
  type PracticeSessionRow,
  type PracticeShotRow,
} from "@/lib/practice";
import { summarisePracticeShots } from "@/lib/practiceImport";

/**
 * Imported practice sessions — per-shot tables with averages,
 * consistency and dispersion, and SG per shot where the session
 * was imported against a target. Offline is shown signed with
 * L/R (left negative in storage, right positive).
 */

function fmt(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(digits);
}

function offlineLabel(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < 0.5) return "0.0";
  return `${Math.abs(v).toFixed(1)}${v < 0 ? "L" : "R"}`;
}

function SessionCard({
  session,
  shots,
  canDelete,
}: {
  session: PracticeSessionRow;
  shots: PracticeShotRow[];
  canDelete: boolean;
}) {
  const summary = summarisePracticeShots(
    shots.map((s) => ({
      carryYds: s.carry_yds,
      ballSpeedMph: s.ball_speed_mph,
      offlineYds: s.offline_yds,
      sg: s.sg,
    })),
  );
  const scored = shots.filter((s) => s.sg != null).length;
  return (
    <article className="rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-masters-800">
          {session.session_date} — {session.clubs.join(", ") || "Practice session"}
        </h3>
        <span className="text-xs text-slate-500">
          {practiceSourceLabel(session.source)} · {session.shot_count} shots
          {session.source_filename ? ` · ${session.source_filename}` : ""}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-slate-100 px-3 py-1">
          Avg carry {fmt(summary.avgCarryYds)} yds
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1">
          Consistency ±{fmt(summary.carryStddevYds)} yds
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1">
          Avg ball {fmt(summary.avgBallMph)} mph
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1">
          Avg offline {fmt(summary.meanAbsOfflineYds)} yds
          {summary.missLeft || summary.missRight
            ? ` (${summary.missLeft}L / ${summary.missRight}R)`
            : ""}
        </span>
        {scored > 0 ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">
            SG {formatSg(summary.avgSg)}/shot vs target ({scored} scored)
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-500">
            No target set — no SG
          </span>
        )}
      </div>

      {canDelete ? (
        <div className="mt-2">
          <p className="text-sm font-medium text-slate-700">Target per club</p>
          <p className="text-xs text-slate-500">
            Set a target after importing and the shots are scored
            Combine-style against it. Leave it blank and save to clear
            the target.
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {(session.clubs.length > 0
              ? session.clubs
              : [...new Set(shots.map((s) => s.club))]
            ).map((club) => {
              const clubShots = shots.filter((s) => s.club === club);
              if (clubShots.length === 0) return null;
              const currentTarget =
                clubShots.find((s) => s.target_yards != null)?.target_yards ?? null;
              const clubSummary = summarisePracticeShots(
                clubShots.map((s) => ({
                  carryYds: s.carry_yds,
                  ballSpeedMph: s.ball_speed_mph,
                  offlineYds: s.offline_yds,
                  sg: s.sg,
                })),
              );
              return (
                <SetClubTargetForm
                  key={club}
                  sessionId={session.id}
                  club={club}
                  shotCount={clubShots.length}
                  avgCarryYds={clubSummary.avgCarryYds}
                  currentTarget={currentTarget}
                />
              );
            })}
          </div>
        </div>
      ) : null}

      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-semibold text-masters-700 underline">
          Shots ({shots.length})
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase tracking-wide text-slate-400">
                <th className="py-1 pr-2">#</th>
                <th className="py-1 pr-2">Club</th>
                <th className="py-1 pr-2">Ball</th>
                <th className="py-1 pr-2">Carry</th>
                <th className="py-1 pr-2">Offline</th>
                <th className="py-1 pr-2">Spin</th>
                <th className="py-1 pr-2">Launch</th>
                <th className="py-1 pr-2">SG</th>
              </tr>
            </thead>
            <tbody>
              {shots.map((s) => (
                <tr key={s.id} className="border-b border-slate-100">
                  <td className="py-1 pr-2 text-slate-500">{s.shot_number}</td>
                  <td className="py-1 pr-2">{s.club}</td>
                  <td className="py-1 pr-2">{fmt(s.ball_speed_mph)} mph</td>
                  <td className="py-1 pr-2">{fmt(s.carry_yds)} yds</td>
                  <td className="py-1 pr-2">{offlineLabel(s.offline_yds)}</td>
                  <td className="py-1 pr-2">{s.spin_rpm != null ? s.spin_rpm.toLocaleString() : "—"}</td>
                  <td className="py-1 pr-2">{s.launch_angle != null ? `${fmt(s.launch_angle)}°` : "—"}</td>
                  <td className="py-1 pr-2">
                    {s.sg != null ? formatSg(s.sg) : "—"}
                    {s.target_yards != null ? (
                      <span className="text-xs text-slate-400"> @{s.target_yards}y</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {canDelete ? (
        <form
          action={async (fd: FormData) => {
            "use server";
            await deletePracticeSession(fd);
          }}
          className="mt-1"
        >
          <input type="hidden" name="session_id" value={session.id} />
          <SubmitButton
            className="text-xs font-semibold text-slate-400 underline"
            pendingLabel="Deleting…"
          >
            Delete session
          </SubmitButton>
        </form>
      ) : null}
    </article>
  );
}

/** Imported practice sessions for one pupil, newest first. */
export default function PracticeSessionsPanel({
  sessions,
  shotsBySession,
  canDelete,
  /** Inside a SettingsSection the box is the card and the heading,
      so the panel renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  sessions: PracticeSessionRow[];
  shotsBySession: Map<number, PracticeShotRow[]>;
  canDelete: boolean;
  bare?: boolean;
}) {
  return (
    <section className={bare ? "" : "card"}>
      {bare ? null : (
        <h2 className="font-display text-xl text-masters-800">Imported sessions</h2>
      )}
      {sessions.length === 0 ? (
        <p className="mt-1 text-sm text-slate-600">
          No sessions imported yet — paste a Trackman link or upload a
          CSV below and the shots land here, with averages,
          consistency and dispersion.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {sessions.map((s) => (
            <SessionCard
              key={s.id}
              session={s}
              shots={shotsBySession.get(s.id) ?? []}
              canDelete={canDelete}
            />
          ))}
        </div>
      )}
    </section>
  );
}
