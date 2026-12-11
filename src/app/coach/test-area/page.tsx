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
import { PuttingTestPanel } from "@/app/putting-test-panel";
import PuttingTestForm from "@/app/putting-test-form";
import { fetchPuttingTests, type PuttingTestRow } from "@/lib/putting-test";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";
import CoachManualCombineForm from "@/app/coach-manual-combine-form";

/** Coach Test centre — pick a pupil, see their tests, add a
    test. Strokes gained and Targets & Goals live on the
    Performance & stats page (/coach/performance). */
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

  // Independent per-pupil reads in parallel. Putting tests: []
  // when the putting_tests table does not exist yet — the panel
  // renders its empty state, as the Combine panel does.
  const [{ data: tests }, { data: goals }, puttingTests] = pupil
    ? await Promise.all([
        supabase
          .from("combines")
          .select("*")
          .eq("pupil_id", pupil.id)
          .order("test_date", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase
          .from("targets_goals")
          .select("*")
          .eq("pupil_id", pupil.id)
          .single(),
        fetchPuttingTests(supabase, pupil.id) as Promise<PuttingTestRow[]>,
      ])
    : [
        { data: [] as CombineRow[] },
        {
          data: null as {
            current_handicap: number | null;
            goal_handicap: number | null;
            target_date: string | null;
            potential_note: string;
            focus: string;
          } | null,
        },
        [] as PuttingTestRow[],
      ];
  // Latest Combine test — tests arrive oldest first.
  const latestTest = (tests ?? [])[(tests ?? []).length - 1] ?? null;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Test centre</h1>
          <p className="text-sm text-slate-500">Skills tests — Combine, putting and imports, per pupil.</p>
          <p className="mt-1 text-sm">
            <Link href="/coach/group-sessions" className="font-semibold text-masters-700 underline">
              Group sessions →
            </Link>{" "}
            <span className="text-slate-500">run tests as a group, with leaderboards.</span>
          </p>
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
          <form className="card box-dark flex items-center gap-3">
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
              <SettingsSection
                title="Combine tests"
                id="combine-tests"
                summary={
                  latestTest && latestTest.total_score > 0
                    ? `Latest: ${latestTest.total_score}`
                    : undefined
                }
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
                id="putting-test"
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
                  figure the{" "}
                  <Link
                    href={`/coach/performance?pupil=${pupil.id}#where-you-lose-shots`}
                    className="font-semibold text-masters-700 underline"
                  >
                    Where you lose shots
                  </Link>{" "}
                  section on the Performance &amp; stats page falls
                  back to.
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
                <SettingsSection title="Import a test" id="import-a-test">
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

              <SettingsSection
                title="Add a test by hand"
                id="add-a-test"
                contentClassName="space-y-3 pt-3"
              >
                <CoachManualCombineForm
                  pupilId={pupil.id}
                  defaultSource={defaultTestSource(pupilSystem)}
                  intro={
                    showsTrackmanImport(pupilSystem)
                      ? "Or paste the Trackman link above and the numbers fill themselves in. This form is the fallback when there is no link."
                      : "Enter the numbers from their tracking system. The yardage grid is the same 10-target protocol for every system."
                  }
                />
              </SettingsSection>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
