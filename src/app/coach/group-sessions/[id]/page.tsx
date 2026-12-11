export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { fmtDay } from "@/lib/booking";
import {
  loadGroupSession,
  ordinal,
  sessionStandings,
} from "@/lib/group-sessions";
import { testSource } from "@/lib/launch-monitor";
import {
  cancelGroupSession,
  clearGroupSessionResult,
  finishGroupSession,
  reopenGroupSession,
} from "@/app/actions-group-sessions";
import { SubmitButton } from "@/app/submit-button";
import SettingsSection from "@/app/settings-section";

/** One group session: entry grid (pupils × tests), per-test
    leaderboards and overall points standings. Tapping a cell
    opens that pupil's entry form for that test. */
export default async function GroupSessionPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { gs_error?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/test-area");

  const sessionId = Number(params.id);
  if (!Number.isFinite(sessionId)) notFound();
  const loaded = await loadGroupSession(createAdminClient(), sessionId);
  if (!loaded || loaded.session.coach_id !== session.userId) notFound();

  const { session: row, pupils, tests } = loaded;
  const open = row.status === "open";
  const { perTest, overall } = sessionStandings(loaded);
  const pupilName = new Map(pupils.map((p) => [p.id, p.full_name ?? p.email]));
  const entryFor = (testId: number, pupilId: string) =>
    (loaded.entriesByTest.get(testId) ?? []).find((e) => e.pupilId === pupilId);
  const totalCells = pupils.length * tests.length;
  const enteredCells = tests.reduce(
    (sum, t) =>
      sum +
      (loaded.entriesByTest.get(t.id) ?? []).filter((e) => e.raw != null)
        .length,
    0,
  );
  const pending = totalCells - enteredCells;
  // Mixed Combine sources in one test rank within each system —
  // worth a plain warning rather than silent apples-and-oranges.
  const mixedSources = perTest.some(({ test, standings }) => {
    if (test.kind !== "combine") return false;
    const sources = new Set(
      (loaded.entriesByTest.get(test.id) ?? [])
        .filter((e) => e.raw != null)
        .map((e) => testSource(e.source).id),
    );
    return sources.size > 1 && standings.length > 0;
  });

  return (
    <div className="space-y-5">
      {searchParams?.gs_error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {searchParams.gs_error}
        </p>
      ) : null}
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            {row.name}
          </h1>
          <p className="text-sm text-slate-500">
            {fmtDay(row.session_date)} · {pupils.length} pupils ·{" "}
            {open ? "In progress" : "Finished"} · {enteredCells}/{totalCells}{" "}
            results entered
          </p>
        </div>
        <Link
          href="/coach/group-sessions"
          className="shrink-0 text-sm font-semibold text-masters-700 underline"
        >
          ← Sessions
        </Link>
      </section>

      <SettingsSection
        title="Enter results"
        id="enter-results"
        summary={`${enteredCells}/${totalCells}`}
        defaultOpen
        contentClassName="space-y-3 pt-3"
      >
        <p className="text-sm text-slate-500">
          {open
            ? "Tap a pupil's test to enter or edit their result. Combine results can go in by hand, Trackman link or CSV."
            : "This session is finished — reopen it below to change any results."}
        </p>
        {mixedSources ? (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Results in this session come from more than one tracking
            system — scores are not directly comparable across systems,
            so treat that leaderboard with care.
          </p>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-sm">
            <thead>
              <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
                <th className="py-1 pr-2">Pupil</th>
                {tests.map((t) => (
                  <th key={t.id} className="py-1 pr-2">
                    {t.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pupils.map((pupil) => (
                <tr key={pupil.id} className="border-t border-slate-100">
                  <td className="py-2 pr-2 font-medium">
                    {pupilName.get(pupil.id)}
                  </td>
                  {tests.map((t) => {
                    const entry = entryFor(t.id, pupil.id);
                    const entered = entry?.raw != null;
                    return (
                      <td key={t.id} className="py-1.5 pr-2">
                        {open ? (
                          <Link
                            href={`/coach/group-sessions/${row.id}/enter?pupil=${pupil.id}&test=${t.id}`}
                            className={
                              entered
                                ? "inline-flex min-h-11 min-w-16 items-center justify-center rounded-xl bg-masters-50 px-3 py-2 font-semibold text-masters-800"
                                : "inline-flex min-h-11 min-w-16 items-center justify-center rounded-xl bg-slate-50 px-3 py-2 font-medium text-slate-500"
                            }
                          >
                            {entered ? entry!.rawLabel : "Enter"}
                          </Link>
                        ) : (
                          <span className="inline-flex min-h-11 min-w-16 items-center justify-center rounded-xl bg-slate-50 px-3 py-2 font-semibold">
                            {entered ? entry!.rawLabel : "—"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Overall standings"
        id="overall"
        summary={
          overall.length && overall[0]!.points > 0
            ? `Leading: ${pupilName.get(overall[0]!.pupilId)}`
            : undefined
        }
        defaultOpen
        contentClassName="space-y-2 pt-3"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
              <th className="py-1 pr-2">Place</th>
              <th className="py-1 pr-2">Pupil</th>
              {tests.map((t) => (
                <th key={t.id} className="py-1 pr-2 text-right">
                  {t.label}
                </th>
              ))}
              <th className="py-1 text-right">Points</th>
            </tr>
          </thead>
          <tbody>
            {overall.map((o) => (
              <tr key={o.pupilId} className="border-t border-slate-100">
                <td className="py-2 pr-2 font-semibold">{ordinal(o.place)}</td>
                <td className="py-2 pr-2 font-medium">{pupilName.get(o.pupilId)}</td>
                {tests.map((t) => (
                  <td key={t.id} className="py-2 pr-2 text-right text-slate-500">
                    {o.testPoints[t.id] ?? 0}
                  </td>
                ))}
                <td className="py-2 text-right font-display text-base font-bold text-masters-800">
                  {o.points}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">
          Points per test: 10-8-6-5-4-3-2-1 for 1st to 8th, 1 point
          each after that. Ties share the higher points; no result yet
          scores 0 for that test.
        </p>
      </SettingsSection>

      {perTest.map(({ test, standings }) => (
        <SettingsSection
          key={test.id}
          title={`${test.label} leaderboard`}
          id={`test-${test.id}`}
          summary={
            standings[0] && standings[0].raw != null
              ? `Leading: ${pupilName.get(standings[0].pupilId)} (${standings[0].rawLabel})`
              : "No results yet"
          }
          contentClassName="space-y-2 pt-3"
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold tracking-wide text-slate-500">
                <th className="py-1 pr-2">Place</th>
                <th className="py-1 pr-2">Pupil</th>
                <th className="py-1 pr-2 text-right">Result</th>
                <th className="py-1 text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((s) => (
                <tr key={s.pupilId} className="border-t border-slate-100">
                  <td className="py-2 pr-2 font-semibold">
                    {s.place != null ? ordinal(s.place) : "—"}
                  </td>
                  <td className="py-2 pr-2 font-medium">{pupilName.get(s.pupilId)}</td>
                  <td className="py-2 pr-2 text-right">
                    {s.raw != null ? s.rawLabel : "Not entered"}
                  </td>
                  <td className="py-2 text-right font-semibold">{s.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SettingsSection>
      ))}

      <SettingsSection
        title={open ? "Finish session" : "Session finished"}
        id="finish"
        contentClassName="space-y-3 pt-3"
      >
        {open ? (
          <>
            <p className="text-sm text-slate-500">
              Finishing locks the standings and notifies every pupil of
              their final position. Their results stay in their Test
              Centre history either way.
              {pending > 0
                ? ` ${pending} result${pending === 1 ? " is" : "s are"} still missing — those pupils score 0 for the tests they missed.`
                : ""}
            </p>
            {enteredCells === 0 ? (
              <p className="text-sm font-medium text-slate-600">
                Enter at least one result before finishing — or cancel
                the session below.
              </p>
            ) : (
              <form action={finishGroupSession}>
                <input type="hidden" name="session_id" value={row.id} />
                <SubmitButton className="btn-primary" pendingLabel="Finishing…">
                  {pending > 0
                    ? `Finish anyway (${pending} missing)`
                    : "Finish session and notify pupils"}
                </SubmitButton>
              </form>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-slate-500">
              Pupils have been notified of their final positions.
              Reopening lets you correct results — finishing again sends
              fresh notifications.
            </p>
            <form action={reopenGroupSession}>
              <input type="hidden" name="session_id" value={row.id} />
              <SubmitButton className="btn-secondary" pendingLabel="Reopening…">
                Reopen session
              </SubmitButton>
            </form>
          </>
        )}
      </SettingsSection>

      {open && enteredCells > 0 ? (
        <SettingsSection
          title="Clear a result"
          id="clear-result"
          contentClassName="space-y-2 pt-3"
        >
          <p className="text-sm text-slate-500">
            Clearing removes the result from the session and from the
            pupil&apos;s history. To fix a score, tap it in the grid
            above instead.
          </p>
          {tests.map((t) =>
            pupils
              .filter((p) => entryFor(t.id, p.id)?.raw != null)
              .map((p) => (
                <form
                  key={`${t.id}-${p.id}`}
                  action={clearGroupSessionResult}
                  className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm"
                >
                  <input type="hidden" name="session_id" value={row.id} />
                  <input type="hidden" name="session_test_id" value={t.id} />
                  <input type="hidden" name="pupil_id" value={p.id} />
                  <span>
                    <span className="font-medium">{pupilName.get(p.id)}</span>{" "}
                    · {t.label} · {entryFor(t.id, p.id)!.rawLabel}
                  </span>
                  <button
                    type="submit"
                    className="shrink-0 font-semibold text-red-700 underline"
                  >
                    Clear
                  </button>
                </form>
              )),
          )}
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Cancel session"
        id="cancel"
        contentClassName="space-y-3 pt-3"
      >
        <p className="text-sm text-slate-500">
          Cancelling deletes this session
          {enteredCells > 0
            ? ` and the ${enteredCells} result${enteredCells === 1 ? "" : "s"} entered in it, including from pupils' history`
            : ""}
          , as if it never ran.
          {open
            ? ""
            : " Pupils have already been notified of their positions — that cannot be unsent."}
        </p>
        <form action={cancelGroupSession}>
          <input type="hidden" name="session_id" value={row.id} />
          <SubmitButton
            className="btn-secondary text-red-700"
            pendingLabel="Cancelling…"
          >
            Cancel this session
          </SubmitButton>
        </form>
      </SettingsSection>
    </div>
  );
}
