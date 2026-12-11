export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { type CombineRow } from "@/lib/combine";
import {
  defaultTestSource,
  effectiveMonitor,
  launchMonitorLabel,
  showsTrackmanImport,
} from "@/lib/launch-monitor";
import { CombinePanel } from "@/app/combine-panel";
import CombineImportForm from "@/app/combine-import-form";
import CombineCsvForm from "@/app/combine-csv-form";
import ManualCombineForm from "@/app/manual-combine-form";
import { PuttingTestPanel } from "@/app/putting-test-panel";
import PuttingTestForm from "@/app/putting-test-form";
import { fetchPuttingTests, type PuttingTestRow } from "@/lib/putting-test";
import SettingsSection from "@/app/settings-section";
import { parseMakes } from "@/lib/putting-test";
import { puttingTestSG } from "@/lib/strokes-gained";
import { formatSg } from "@/lib/practice";
import { fmtDay } from "@/lib/booking";
import {
  loadGroupSession,
  ordinal,
  sessionStandings,
} from "@/lib/group-sessions";

/** Pupil Test centre — own tests: Combine, putting and imports.
    Strokes gained and Targets & Goals live on the Performance &
    stats page (/pupil/performance). */
export default async function PupilCombinePage({
  searchParams,
}: {
  searchParams: { test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/test-area");

  const supabase = createClient();
  const admin = createAdminClient();
  // Independent reads in parallel. Same-day tests tie on
  // test_date — created_at keeps them in entry order, so the last
  // test in the list is the latest-entered. Putting tests: []
  // when the putting_tests table does not exist yet — the panel
  // renders its empty state. The coach's launch monitor (with the
  // pupil's own) decides which test the manual form defaults to
  // and whether the Trackman import applies. Group-session rows
  // feed the section further down.
  const [
    { data: tests },
    { data: goals },
    puttingTests,
    coachMonitor,
    { data: mySessionRows },
  ] = await Promise.all([
    supabase
      .from("combines")
      .select("*")
      .eq("pupil_id", session.userId)
      .order("test_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("targets_goals")
      .select("*")
      .eq("pupil_id", session.userId)
      .single(),
    fetchPuttingTests(supabase, session.userId) as Promise<PuttingTestRow[]>,
    session.profile.coach_id
      ? supabase
          .from("profiles")
          .select("launch_monitor")
          .eq("id", session.profile.coach_id)
          .maybeSingle()
          .then(
            (r) =>
              (r.data as { launch_monitor?: unknown } | null)
                ?.launch_monitor ?? null,
          )
      : Promise.resolve(null),
    admin
      .from("group_session_pupils")
      .select("session_id")
      .eq("pupil_id", session.userId),
  ]);
  const mySystem = effectiveMonitor(session.profile.launch_monitor, coachMonitor);
  const isPaid = session.profile.pupil_tier === "paid";
  // ?test=<id> opens an old test in full (from the Performance
  // trend list or the history below); anything else shows the latest.
  const selectedTestId = searchParams.test ? Number(searchParams.test) : null;
  const g = goals as {
    current_handicap: number | null;
    goal_handicap: number | null;
    target_date: string | null;
    potential_note: string;
    focus: string;
  } | null;
  // Header summary for the collapsed Putting test box — the latest
  // test's makes and SG per putt against scratch (the default
  // benchmark the panel opens on; the panel's own toggle can switch
  // it). Free pupils see makes only, so the SG part is Paid-only
  // inside the panel — the header keeps the makes either way.
  const latestPutting = puttingTests[puttingTests.length - 1] ?? null;
  const latestPuttingSg = latestPutting
    ? puttingTestSG(parseMakes(latestPutting.makes_json), "scratch", g?.current_handicap ?? null)
    : null;
  const puttingSummary = latestPutting
    ? isPaid
      ? `latest ${latestPuttingSg?.makes ?? 0}/30 · ${formatSg(latestPuttingSg?.overall)}/putt`
      : `latest ${latestPuttingSg?.makes ?? 0}/30`
    : "No putting test yet";
  // Latest Combine test — tests arrive oldest first.
  const latestTest = (tests ?? [])[(tests ?? []).length - 1] ?? null;

  // Group sessions this pupil took part in — own results and final
  // position only (standings worked out server-side; other pupils'
  // scores are never sent to them). [] before the migration runs.
  const mySessionIds: number[] = (mySessionRows ?? []).map(
    (r: { session_id: number }) => r.session_id,
  );
  const mySessions = (
    await Promise.all(
      mySessionIds.map((id) => loadGroupSession(admin, id)),
    )
  )
    .filter((l): l is NonNullable<typeof l> => l != null)
    .sort((a, b) =>
      b.session.session_date.localeCompare(a.session.session_date),
    )
    .slice(0, 10);

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Test centre</h1>
          <p className="text-sm text-slate-500">
            Your skills tests — Combine, putting and imports.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <SettingsSection
        title="Combine test"
        id="combine-tests"
        summary={
          latestTest && latestTest.total_score > 0
            ? `Latest: ${latestTest.total_score}`
            : undefined
        }
      >
        <CombinePanel
          tests={(tests ?? []) as CombineRow[]}
          limited={!isPaid}
          selectedId={Number.isFinite(selectedTestId) ? selectedTestId : null}
          baseHref="/pupil/test-area"
          handicap={g?.current_handicap ?? null}
          viewerId={session.userId}
        />
      </SettingsSection>

      <SettingsSection title="Putting test" id="putting-test" summary={puttingSummary}>
        <p className="text-sm text-slate-500">
          Foot by foot, 3 to 20 feet — the Combine does not test
          putting, so this is the measured putting figure the{" "}
          <Link href="/pupil/performance#where-you-lose-shots" className="font-semibold text-masters-700 underline">
            Where you lose shots
          </Link>{" "}
          section on the Performance &amp; stats page falls back to.
        </p>
        <PuttingTestPanel
          tests={puttingTests}
          limited={!isPaid}
          handicap={g?.current_handicap ?? null}
          viewerId={session.userId}
          planHref="/pupil/plan"
        />
        <PuttingTestForm
          pupilId={session.userId}
          pupilLabel={session.profile.full_name ?? "you"}
          asCoach={false}
          bare
        />
      </SettingsSection>

      <SettingsSection title="Import a test" id="import-a-test">
        {showsTrackmanImport(mySystem) ? (
          <>
            <CombineImportForm pupilId={session.userId} pupilLabel="you" bare />

            <CombineCsvForm pupilId={session.userId} pupilLabel="you" bare />
          </>
        ) : (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
            You test on{" "}
            <span className="font-semibold">{launchMonitorLabel(mySystem)}</span> — add your tests
            by hand below. The Trackman link import only applies to Trackman.
          </p>
        )}
      </SettingsSection>

      <SettingsSection title="Add a test by hand" id="add-a-test">
        <ManualCombineForm pupilId={session.userId} defaultSource={defaultTestSource(mySystem)} bare />
      </SettingsSection>

      {mySessions.length ? (
        <SettingsSection
          title="Group sessions"
          id="group-sessions"
          summary={`${mySessions.length} session${mySessions.length === 1 ? "" : "s"}`}
          contentClassName="space-y-2 pt-3"
        >
          {mySessions.map((loaded) => {
            const { overall } = sessionStandings(loaded);
            const mine = overall.find((o) => o.pupilId === session.userId);
            const finished = loaded.session.status === "finished";
            return (
              <div
                key={loaded.session.id}
                className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm"
              >
                <p className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{loaded.session.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {fmtDay(loaded.session.session_date)}
                  </span>
                </p>
                <p className="mt-0.5 text-slate-600">
                  {finished && mine
                    ? `You finished ${ordinal(mine.place)} of ${overall.length} with ${mine.points} points.`
                    : "In progress — your coach will finish the session and let you know where you placed."}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {loaded.tests
                    .map((t) => {
                      const entry = (loaded.entriesByTest.get(t.id) ?? []).find(
                        (e) => e.pupilId === session.userId,
                      );
                      return `${t.label}: ${entry?.raw != null ? entry.rawLabel : "not entered"}`;
                    })
                    .join(" · ")}
                </p>
              </div>
            );
          })}
        </SettingsSection>
      ) : null}
    </div>
  );
}
