export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { fmtHcp, type CombineRow } from "@/lib/combine";
import type { PracticeLogRow, RoundRow } from "@/lib/practice";
import { fetchRoundShots } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import PerformanceView from "@/app/performance-view";
import { buildPerformanceData } from "@/app/performance-data";
import { fetchPuttingTests, type PuttingTestRow } from "@/lib/putting-test";
import { TargetsGoalsForm } from "@/app/targets-goals-form";
import SettingsSection from "@/app/settings-section";
import EmptyState from "@/app/empty-state";

/** Coach Performance & stats — pick a pupil, see their strokes
    gained, Combine SG and Targets & Goals. Tests themselves live
    on the Test centre page (/coach/test-area). */
export default async function CoachPerformancePage({
  searchParams,
}: {
  searchParams: { pupil?: string; test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/performance");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = pupils ?? [];
  const pupilId = searchParams.pupil ?? list[0]?.id ?? null;
  const pupil = list.find((p) => p.id === pupilId) ?? null;
  // ?test=<id> opens an old test's SG in the Combine box; the full
  // test detail lives on the Test centre page (trend rows link there).
  const selectedTestId = searchParams.test ? Number(searchParams.test) : null;

  // Independent per-pupil reads in parallel; round shots follow
  // once the round ids are known ([] when the round_shots table
  // does not exist yet — the page still renders).
  const [
    { data: tests },
    { data: goals },
    puttingTests,
    { data: rounds },
    { data: logs },
    { data: drills },
  ] = pupil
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
        supabase
          .from("rounds")
          .select("*")
          .eq("pupil_id", pupil.id)
          .order("round_date", { ascending: false })
          .order("id", { ascending: false }),
        supabase
          .from("practice_logs")
          .select("id, log_date")
          .eq("pupil_id", pupil.id),
        // Drill library for the suggested-drills lines (display-only).
        supabase
          .from("drills")
          .select("id, title, category, focus_area, is_basic")
          .order("id", { ascending: true }),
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
        { data: [] as RoundRow[] },
        { data: [] as PracticeLogRow[] },
        { data: [] as DrillRow[] },
      ];
  const shots = pupil
    ? await fetchRoundShots(
        supabase,
        (rounds ?? []).map((r) => (r as RoundRow).id),
      )
    : [];
  // combineHref points at the Test centre page, so the SG-trend
  // rows open the old test there (?test=<id>) and ?pupil= is preserved.
  const performanceData = pupil
    ? buildPerformanceData({
        pupilName: pupil.full_name ?? pupil.email,
        dashboardHref: "/coach",
        combineHref: `/coach/test-area?pupil=${pupil.id}`,
        practiceHref: `/coach/practice?pupil=${pupil.id}`,
        shotsBase: "/coach/practice/shots",
        planHref: "/coach/settings",
        viewerId: session.userId,
        handicap: goals?.current_handicap ?? null,
        goalHandicap: goals?.goal_handicap ?? null,
        limited: false,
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
        drillsHref: `/coach/practice?pupil=${pupil.id}#drill-library`,
      })
    : null;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Performance &amp; stats</h1>
          <p className="text-sm text-slate-500">Strokes gained, Combine and Targets &amp; Goals, per pupil.</p>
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
          Share your invite code — once a pupil joins, their performance and goals live here.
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
              <p>
                <Link
                  href="#where-you-lose-shots"
                  className="text-sm font-semibold text-masters-700 underline"
                >
                  See where you lose shots — strokes gained by yardage →
                </Link>
              </p>

              {performanceData ? (
                <PerformanceView data={performanceData} />
              ) : null}

              <SettingsSection
                title="Targets &amp; Goals"
                id="targets-goals"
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
