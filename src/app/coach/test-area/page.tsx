export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { YARDAGES, type CombineRow } from "@/lib/combine";
import {
  TEST_SOURCES,
  defaultTestSource,
  effectiveMonitor,
  launchMonitorLabel,
  showsTrackmanImport,
} from "@/lib/launch-monitor";
import { CombinePanel } from "@/app/combine-panel";
import CombineImportForm from "@/app/combine-import-form";
import CombineCsvForm from "@/app/combine-csv-form";
import { PuttingTestPanel } from "@/app/putting-test-panel";
import PuttingTestForm from "@/app/putting-test-form";
import { fetchPuttingTests, type PuttingTestRow } from "@/lib/putting-test";
import { addCombine } from "@/app/actions-stage2";
import { TargetsGoalsForm } from "@/app/targets-goals-form";
import { SubmitButton } from "@/app/submit-button";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";
import { fmtHcp } from "@/lib/combine";

/** Coach Test Area — pick a pupil, see their tests, add a test, edit goals. */
export default async function CoachCombinePage({
  searchParams,
}: {
  searchParams: { pupil?: string; test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/test-area");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier, launch_monitor")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = pupils ?? [];
  const pupilId = searchParams.pupil ?? list[0]?.id ?? null;
  const pupil = list.find((p) => p.id === pupilId) ?? null;
  // The system this pupil tests on: their own when set, else the
  // coach's. It decides which test the manual form defaults to and
  // whether the Trackman import applies.
  const pupilSystem = pupil
    ? effectiveMonitor(
        (pupil as { launch_monitor?: unknown }).launch_monitor,
        session.profile.launch_monitor,
      )
    : "trackman";
  // ?test=<id> opens an old test in full (from the Performance
  // trend list or the history below); anything else shows the latest.
  const selectedTestId = searchParams.test ? Number(searchParams.test) : null;

  const { data: tests } = pupil
    ? await supabase
        .from("combines")
        .select("*")
        .eq("pupil_id", pupil.id)
        .order("test_date", { ascending: true })
    : { data: [] as CombineRow[] };
  const { data: goals } = pupil
    ? await supabase.from("targets_goals").select("*").eq("pupil_id", pupil.id).single()
    : { data: null as {
        current_handicap: number | null;
        goal_handicap: number | null;
        target_date: string | null;
        potential_note: string;
        focus: string;
      } | null };
  // Putting tests: [] when the putting_tests table does not exist
  // yet (schema-putting-tests.sql not run) — the panel renders
  // its empty state, as the Combine panel does for combines.
  const puttingTests: PuttingTestRow[] = pupil
    ? await fetchPuttingTests(supabase, pupil.id)
    : [];
  // Latest Combine test — tests arrive oldest first.
  const latestTest = (tests ?? [])[(tests ?? []).length - 1] ?? null;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Test Area</h1>
          <p className="text-sm text-slate-500">Skills tests and Targets &amp; Goals, per pupil.</p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {!list.length ? (
        <EmptyState
          title="No pupils yet"
          ctaHref="/coach#invite"
          ctaLabel="Share your invite code"
        >
          Share your invite code — once a pupil joins, their skills tests
          and goals live here.
        </EmptyState>
      ) : (
        <>
          <form className="card flex items-center gap-3">
            <label className="label mb-0 shrink-0" htmlFor="pupil-pick">Pupil</label>
            <select id="pupil-pick" name="pupil" defaultValue={pupil?.id ?? ""} className="input">
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name ?? p.email}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-secondary w-auto shrink-0 px-4 py-2">
              View
            </button>
          </form>

          {pupil ? (
            <>
              <p>
                <Link
                  href={`/coach/performance?pupil=${pupil.id}`}
                  className="text-sm font-semibold text-masters-700 underline"
                >
                  See the Performance page — strokes gained by yardage →
                </Link>
              </p>

              <SettingsSection
                title="Combine tests"
                summary={
                  latestTest && latestTest.total_score > 0
                    ? `Latest: ${latestTest.total_score}`
                    : undefined
                }
                defaultOpen
              >
                <CombinePanel
                  tests={(tests ?? []) as CombineRow[]}
                  limited={false}
                  selectedId={Number.isFinite(selectedTestId) ? selectedTestId : null}
                  baseHref={`/coach/test-area?pupil=${pupil.id}`}
                  handicap={goals?.current_handicap ?? null}
                  viewerId={session.userId}
                />
              </SettingsSection>

              <SettingsSection
                title="Putting test"
                summary={
                  puttingTests.length > 0
                    ? `${puttingTests.length} test${puttingTests.length === 1 ? "" : "s"}`
                    : undefined
                }
                contentClassName="space-y-3 pt-3"
              >
                <p className="text-sm text-slate-500">
                  Foot by foot, 3 to 20 feet — the Combine does not
                  test putting, so this is the measured putting
                  figure the Performance page falls back to.
                </p>
                <PuttingTestPanel
                  tests={puttingTests}
                  limited={false}
                  handicap={goals?.current_handicap ?? null}
                  viewerId={session.userId}
                />
                <PuttingTestForm
                  pupilId={pupil.id}
                  pupilLabel={pupil.full_name ?? pupil.email}
                  asCoach
                  bare
                />
              </SettingsSection>

              {/* The Trackman link import and TPS CSV only apply to
                Trackman (and mixed/unset, where Trackman may be one
                of the systems in use). Other systems enter tests by
                hand below, on their own system's test. */}
              {showsTrackmanImport(pupilSystem) ? (
                <SettingsSection title="Import a test">
                  <CombineImportForm pupilId={pupil.id} pupilLabel={pupil.full_name ?? pupil.email} bare />

                  <CombineCsvForm pupilId={pupil.id} pupilLabel={pupil.full_name ?? pupil.email} bare />
                </SettingsSection>
              ) : (
                <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
                  {pupil.full_name ?? pupil.email} tests on{" "}
                  <span className="font-semibold">{launchMonitorLabel(pupilSystem)}</span> — add
                  their tests by hand below. The Trackman link import only applies to Trackman.
                </p>
              )}

              <SettingsSection title="Add a test by hand" contentClassName="space-y-3 pt-3">
                <form action={addCombine} className="space-y-3">
                  <p className="text-sm text-slate-500">
                  {showsTrackmanImport(pupilSystem)
                    ? "Or paste the Trackman link above and the numbers fill themselves in. This form is the fallback when there is no link."
                    : "Enter the numbers from their tracking system. The yardage grid is the same 10-target protocol for every system."}
                </p>
                <input type="hidden" name="pupil_id" value={pupil.id} />
                <div>
                  <label className="label" htmlFor="test-source">Test system</label>
                  <select
                    id="test-source"
                    name="source"
                    className="input"
                    defaultValue={defaultTestSource(pupilSystem)}
                  >
                    {TEST_SOURCES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">
                    Trackman Combine and FlightScope score 0–100; SkyTrak uses Dynamic Handicap
                    (lower is better); Foresight and mixed systems use the TPP Skills Test score.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="test-date">Test date</label>
                    <input id="test-date" name="test_date" type="date" className="input" required />
                  </div>
                  <div>
                    <label className="label" htmlFor="total-score">Total score</label>
                    <input id="total-score" name="total_score" type="number" step="0.1" className="input" required placeholder="e.g. 63" />
                  </div>
                </div>
                <div>
                  <p className="label">Distance from pin, by yardage (yards — leave blank if unknown)</p>
                  <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
                    {YARDAGES.map((y) => (
                      <label key={y} className="block text-xs font-medium text-slate-600">
                        {y === "Driver" ? "Driver" : `${y} yds`}
                        <input name={`yard_${y}`} type="number" step="0.1" className="input mt-1" placeholder="—" />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="drive-distance">Drive distance (yds)</label>
                    <input id="drive-distance" name="drive_distance" type="number" step="0.1" className="input" />
                  </div>
                  <div>
                    <label className="label" htmlFor="drive-offline">Drive offline (yds)</label>
                    <input id="drive-offline" name="drive_offline" type="number" step="0.1" className="input" />
                  </div>
                </div>
                <div>
                  <p className="label">Strokes Gained-style (from your tracking system — leave 0 if unknown)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Driving
                      <input name="sg_driving" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Approach 120–180y
                      <input name="sg_approach_long" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Approach 60–100y
                      <input name="sg_approach_short" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Short game
                      <input name="sg_short_game" type="number" step="0.1" className="input mt-1" placeholder="0" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Putting (by hand — or take the putting test below)
                      <input name="sg_putting" type="number" step="0.1" className="input mt-1" placeholder="—" />
                    </label>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Labelled “Strokes Gained-style” in the app — these are
                    from test data, not official on-course Strokes Gained.
                  </p>
                </div>
                <SubmitButton className="btn-primary" pendingLabel="Saving test…">
                  Save test
                </SubmitButton>
                </form>
              </SettingsSection>

              <SettingsSection
                title="Targets &amp; Goals"
                summary={
                  goals
                    ? `Current ${fmtHcp(goals.current_handicap)} → Goal ${fmtHcp(goals.goal_handicap)}`
                    : "Not set yet"
                }
              >
                <TargetsGoalsForm
                  pupilId={pupil.id}
                  pupilLabel={pupil.full_name ?? pupil.email}
                  goals={goals}
                  bare
                />
              </SettingsSection>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
