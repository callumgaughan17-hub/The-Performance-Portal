export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { fmtDay, isoDay } from "@/lib/booking";
import { SESSION_TEST_OPTIONS } from "@/lib/group-sessions";
import { createGroupSession } from "@/app/actions-group-sessions";
import { SubmitButton } from "@/app/submit-button";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";

/** Coach group sessions — list + create. A session runs tests
    (Combine and/or putting) as a group: the coach enters every
    score, per-test leaderboards and overall points standings
    update as results land, and finishing notifies each pupil of
    their final position. */
export default async function GroupSessionsPage({
  searchParams,
}: {
  searchParams?: { gs_error?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/test-area");

  const supabase = createClient();
  // Admin client for the session list (own sessions only, checked
  // by coach_id here) so attendee/test counts come in one pass.
  // [] when the tables do not exist yet (migration not run).
  const admin = createAdminClient();
  const [{ data: pupils }, { data: sessions }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, pupil_tier")
      .eq("coach_id", session.userId)
      .eq("role", "pupil")
      .order("created_at", { ascending: true }),
    admin
      .from("group_sessions")
      .select("*")
      .eq("coach_id", session.userId)
      .order("session_date", { ascending: false })
      .order("id", { ascending: false }),
  ]);
  const list = pupils ?? [];
  const sessionRows = sessions ?? [];
  const sessionIds = sessionRows.map((s: { id: number }) => s.id);
  const [{ data: attendees }, { data: tests }, { data: results }] =
    sessionIds.length
      ? await Promise.all([
          admin
            .from("group_session_pupils")
            .select("session_id")
            .in("session_id", sessionIds),
          admin
            .from("group_session_tests")
            .select("session_id, label")
            .in("session_id", sessionIds),
          admin
            .from("group_session_results")
            .select("session_id, combine_id, putting_test_id")
            .in("session_id", sessionIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];
  const countBy = (rows: { session_id: number }[] | null, id: number) =>
    (rows ?? []).filter((r) => r.session_id === id).length;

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
            Group sessions
          </h1>
          <p className="text-sm text-slate-500">
            Run tests as a group — you enter the scores, leaderboards
            and points standings update as you go.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {list.length < 2 ? (
        <EmptyState
          title="You need at least two pupils"
          ctaHref="/coach#invite"
          ctaLabel="Share your invite code"
        >
          Group sessions run with your existing pupils — once two or
          more have joined, you can set one up here.
        </EmptyState>
      ) : (
        <SettingsSection
          title="New group session"
          id="new-session"
          defaultOpen={sessionRows.length === 0}
          contentClassName="space-y-3 pt-3"
        >
          <form action={createGroupSession} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="session-name">Session name</label>
                <input
                  id="session-name"
                  name="name"
                  type="text"
                  className="input"
                  required
                  placeholder="e.g. Saturday Performance Group"
                />
              </div>
              <div>
                <label className="label" htmlFor="session-date">Date</label>
                <input
                  id="session-date"
                  name="session_date"
                  type="date"
                  className="input"
                  required
                  defaultValue={isoDay(new Date())}
                />
              </div>
            </div>

            <div>
              <p className="label">Pupils attending (at least two)</p>
              <div className="space-y-1">
                {list.map((p) => (
                  <label
                    key={p.id}
                    className="flex min-h-11 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="pupil_ids"
                      value={p.id}
                      className="h-5 w-5 shrink-0 accent-[#2f5d42]"
                    />
                    <span className="font-medium">{p.full_name ?? p.email}</span>
                    {p.pupil_tier !== "paid" ? (
                      <span className="text-xs text-slate-500">Free tier — can still take part</span>
                    ) : null}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="label">Tests running</p>
              <div className="space-y-1">
                {SESSION_TEST_OPTIONS.map((o, i) => (
                  <label
                    key={o.id}
                    className="flex min-h-11 items-start gap-3 rounded-xl bg-slate-50 px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="test_options"
                      value={o.id}
                      defaultChecked={i < 2}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#2f5d42]"
                    />
                    <span>
                      <span className="font-medium">{o.label}</span>
                      <span className="block text-xs text-slate-500">{o.blurb}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Points per test: 10-8-6-5-4-3-2-1 for 1st to 8th, 1 point
                each after that. Ties share the higher points.
              </p>
            </div>

            <SubmitButton className="btn-primary" pendingLabel="Creating session…">
              Create session
            </SubmitButton>
          </form>
        </SettingsSection>
      )}

      <SettingsSection
        title="Your sessions"
        id="your-sessions"
        summary={sessionRows.length ? `${sessionRows.length}` : undefined}
        defaultOpen={sessionRows.length > 0}
        contentClassName="space-y-2 pt-3"
      >
        {sessionRows.length === 0 ? (
          <p className="text-sm text-slate-500">
            No group sessions yet — create your first one above.
          </p>
        ) : (
          sessionRows.map(
            (s: {
              id: number;
              name: string;
              session_date: string;
              status: string;
            }) => {
              const pupilCount = countBy(attendees, s.id);
              const testLabels = (tests ?? [])
                .filter((t: { session_id: number }) => t.session_id === s.id)
                .map((t: { label: string }) => t.label);
              const entered = (results ?? []).filter(
                (r: {
                  session_id: number;
                  combine_id: number | null;
                  putting_test_id: number | null;
                }) =>
                  r.session_id === s.id &&
                  (r.combine_id != null || r.putting_test_id != null),
              ).length;
              const cells = pupilCount * testLabels.length;
              return (
                <Link
                  key={s.id}
                  href={`/coach/group-sessions/${s.id}`}
                  className="block rounded-xl bg-slate-50 px-3 py-2.5 text-sm"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{s.name}</span>
                    <span
                      className={
                        s.status === "finished"
                          ? "shrink-0 rounded-full bg-masters-100 px-2 py-0.5 text-xs font-semibold text-masters-800"
                          : "shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
                      }
                    >
                      {s.status === "finished" ? "Finished" : "In progress"}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    {fmtDay(s.session_date)} · {pupilCount} pupils ·{" "}
                    {testLabels.join(" + ") || "No tests"} · {entered}/{cells}{" "}
                    results entered
                  </span>
                </Link>
              );
            },
          )
        )}
      </SettingsSection>
    </div>
  );
}
