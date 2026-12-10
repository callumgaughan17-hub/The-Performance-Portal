export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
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
  // Same-day tests tie on test_date — created_at keeps them in
  // entry order, so the last test in the list is the latest-entered.
  const { data: tests } = await supabase
    .from("combines")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("test_date", { ascending: true })
    .order("created_at", { ascending: true });
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("*")
    .eq("pupil_id", session.userId)
    .single();
  // Putting tests: [] when the putting_tests table does not exist
  // yet (schema-putting-tests.sql not run) — the panel renders
  // its empty state.
  const puttingTests: PuttingTestRow[] = await fetchPuttingTests(supabase, session.userId);
  // The pupil's system (their own, else their coach's) decides
  // which test the manual form defaults to and whether the
  // Trackman import applies.
  let coachMonitor: unknown = null;
  if (session.profile.coach_id) {
    const { data: coachRow } = await supabase
      .from("profiles")
      .select("launch_monitor")
      .eq("id", session.profile.coach_id)
      .maybeSingle();
    coachMonitor = (coachRow as { launch_monitor?: unknown } | null)
      ?.launch_monitor;
  }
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
    </div>
  );
}
