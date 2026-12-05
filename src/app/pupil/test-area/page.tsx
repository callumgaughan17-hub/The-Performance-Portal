export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { type CombineRow, fmtHcp } from "@/lib/combine";
import type { PracticeLogRow, RoundRow } from "@/lib/practice";
import { fetchRoundShots } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import PerformanceView from "@/app/performance-view";
import { buildPerformanceData } from "@/app/performance-data";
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
import { TargetsGoalsForm } from "@/app/targets-goals-form";
import SettingsSection from "@/app/settings-section";
import { parseMakes } from "@/lib/putting-test";
import { puttingTestSG } from "@/lib/strokes-gained";
import { formatSg } from "@/lib/practice";

/** Pupil Testing & Performance — own tests, SG-style view,
    Targets & Goals. The old Performance page is merged in here
    (its sections render first, via PerformanceView `bare`);
    /pupil/performance now redirects here. */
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
  const goalsSummary = g
    ? `Current ${fmtHcp(g.current_handicap)} → Goal ${fmtHcp(g.goal_handicap)}`
    : "No goals set yet";
  // Latest Combine test — tests arrive oldest first.
  const latestTest = (tests ?? [])[(tests ?? []).length - 1] ?? null;

  // Performance sections (merged in from the old Performance
  // page): rounds, shots, practice logs and the drill library.
  const { data: rounds } = await supabase
    .from("rounds")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("round_date", { ascending: false })
    .order("id", { ascending: false });
  // Round shots: [] when the round_shots table does not exist yet
  // (schema-round-shots.sql not run) — the page still renders.
  const shots = await fetchRoundShots(
    supabase,
    (rounds ?? []).map((r) => (r as RoundRow).id),
  );
  const { data: logs } = await supabase
    .from("practice_logs")
    .select("id, log_date")
    .eq("pupil_id", session.userId);
  // Drill library for the suggested-drills lines (display-only).
  const { data: drills } = await supabase
    .from("drills")
    .select("id, title, category, focus_area, is_basic")
    .order("id", { ascending: true });
  // combineHref points at this page, so the SG-trend rows open
  // the old test here (?test=<id>).
  const performanceData = buildPerformanceData({
    pupilName: session.profile.full_name ?? session.profile.email,
    dashboardHref: "/pupil",
    combineHref: "/pupil/test-area",
    practiceHref: "/pupil/practice",
    shotsBase: "/pupil/practice/shots",
    planHref: "/pupil/plan",
    viewerId: session.userId,
    handicap: g?.current_handicap ?? null,
    goalHandicap: g?.goal_handicap ?? null,
    // Strokes gained detail and rounds are Paid features, matching
    // the Combine page and the practice page.
    limited: !isPaid,
    tests: (tests ?? []) as CombineRow[],
    selectedTestId: Number.isFinite(selectedTestId) ? selectedTestId : null,
    rounds: (rounds ?? []) as RoundRow[],
    shots,
    logs: (logs ?? []) as PracticeLogRow[],
    // Putting tests: [] when the putting_tests table does not
    // exist yet — the putting fallback then stays the 32-putt
    // comparison.
    puttingTests,
    drills: (drills ?? []) as DrillRow[],
    drillsHref: "/pupil/practice#drill-library",
  });

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Testing &amp; Performance</h1>
          <p className="text-sm text-slate-500">
            Your skills tests, your Targets &amp; Goals and your strokes gained.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {/* Performance is merged into this page now — the synthesis
        section below is the same content the old Performance page
        showed. */}
      <p>
        <Link href="#where-you-lose-shots" className="text-sm font-semibold text-masters-700 underline">
          See where you lose shots — strokes gained by yardage →
        </Link>
      </p>

      {/* "Where you lose shots" is the merged page's headline and
        the only box that starts open — the Combine test box below
        starts collapsed (its header keeps "Latest: {score}"). */}
      <PerformanceView data={performanceData} bare />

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
          putting, so this is the measured putting figure the
          Where you lose shots section above falls back to.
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

      <SettingsSection title="Targets & Goals" id="targets-goals" summary={goalsSummary}>
        <TargetsGoalsForm
          pupilId={session.userId}
          pupilLabel={session.profile.full_name ?? "you"}
          goals={g}
          showPotentialNote={false}
          bare
        />
      </SettingsSection>
    </div>
  );
}
