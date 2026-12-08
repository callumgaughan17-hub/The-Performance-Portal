import { deletePracticeLog } from "@/app/actions-stage6";
import { SubmitButton } from "@/app/submit-button";
import {
  isoDay,
  lastPracticedLabel,
  practiceStreak,
  sessionsThisWeek,
} from "@/lib/practice";

export type PracticeLogView = {
  id: number;
  log_date: string;
  reps_done: number;
  score: string;
  feel: string;
  note: string;
  drills: { title: string } | null;
};

/**
 * Practice history — streak, sessions this week, last practised,
 * and the session-by-session list (latest 10). The streak is the
 * prototype's rule: consecutive days with at least one log,
 * counting back from today (or yesterday when nothing is logged
 * today yet). The coach also gets a nudge warning when a pupil
 * has not practised in over a week.
 *
 * Stage 9 — `limited` is the Free pupil view (the prototype's rule):
 * how many sessions happened this week, but no streak and no
 * session-by-session history (those are Paid).
 */
export default function PracticeHistory({
  pupilName,
  logs,
  coachView,
  canDelete,
  limited = false,
  latestRoundDate = null,
  /** Inside a SettingsSection the box is the card and the heading,
      so the history renders bare (no .card wrapper, no own heading).
      Default off — every other caller keeps the card. */
  bare = false,
}: {
  pupilName: string;
  logs: PracticeLogView[];
  coachView: boolean;
  canDelete: boolean;
  limited?: boolean;
  /** Latest round date — a round counts as practice for the "Last
   *  practised" line and the stale nudge, so the latest activity is
   *  whichever is newer, session or round. */
  latestRoundDate?: string | null;
  bare?: boolean;
}) {
  const sorted = logs
    .slice()
    .sort((a, b) => b.log_date.localeCompare(a.log_date) || b.id - a.id);
  const streak = practiceStreak(sorted);
  const thisWeek = sessionsThisWeek(sorted);
  if (limited) {
    return (
      <section className={bare ? "" : "card"}>
        {bare ? null : (
          <h2 className="font-display text-xl text-masters-800">Practice history</h2>
        )}
        <p className="mt-1 text-sm text-slate-600">
          {thisWeek} practice session{thisWeek === 1 ? "" : "s"} ticked off this week.
          Streaks and your full practice history are part of the Paid
          plan (£14.99/month).
        </p>
      </section>
    );
  }
  const latestActivity = [sorted[0]?.log_date ?? "", latestRoundDate ?? ""]
    .filter(Boolean)
    .sort()
    .reverse()[0] ?? "";
  const stale = !latestActivity || latestActivity < isoDay(-6);
  const firstName = pupilName.split(" ")[0];

  return (
    <section className={bare ? "" : "card"}>
      <div className="flex flex-wrap items-center gap-2">
        {bare ? null : (
          <h2 className="font-display text-xl text-masters-800">Practice history</h2>
        )}
        {streak > 0 ? (
          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
            🔥 {streak}-day streak
          </span>
        ) : null}
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
          {thisWeek} session{thisWeek === 1 ? "" : "s"} this week
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-500">{lastPracticedLabel(sorted, latestRoundDate)}.</p>
      {coachView && stale ? (
        <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-medium text-slate-700">
          ⚠ No practice logged in over a week — worth a nudge in your next message.
        </p>
      ) : null}
      {sorted.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">
          Nothing logged yet. When {coachView ? firstName : "you"} log
          {coachView ? "s" : ""} a session it shows here — reps, score and
          how it felt.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {sorted.slice(0, 10).map((l) => (
            <li key={l.id} className="py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium text-slate-900">
                  {l.drills?.title ?? "General practice"}
                </p>
                <p className="shrink-0 text-xs font-medium text-slate-500">{l.log_date}</p>
              </div>
              <p className="text-sm text-slate-500">
                {l.reps_done > 0 ? `${l.reps_done} reps` : "No reps counted"}
                {l.score ? ` · ${l.score}` : ""} · Felt {l.feel ? l.feel.toLowerCase() : "—"}
              </p>
              {l.note ? <p className="mt-0.5 text-sm text-slate-700">“{l.note}”</p> : null}
              {canDelete ? (
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    await deletePracticeLog(fd);
                  }}
                  className="mt-1"
                >
                  <input type="hidden" name="log_id" value={l.id} />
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
      )}
    </section>
  );
}
