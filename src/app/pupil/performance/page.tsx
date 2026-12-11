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

/** Pupil Performance & stats — own strokes gained, Combine SG
    and Targets & Goals. Tests themselves live on the Test centre
    page (/pupil/test-area). */
export default async function PupilPerformancePage({
  searchParams,
}: {
  searchParams: { test?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/performance");

  const supabase = createClient();
  // Independent reads in parallel (rounds/logs/drills join the
  // same batch below the goals summary). Same-day tests tie on
  // test_date — created_at keeps them in entry order. Putting
  // tests: [] when the putting_tests table does not exist yet.
  const [
    { data: tests },
    { data: goals },
    puttingTests,
    { data: rounds },
    { data: logs },
    { data: drills },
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
    supabase
      .from("rounds")
      .select("*")
      .eq("pupil_id", session.userId)
      .order("round_date", { ascending: false })
      .order("id", { ascending: false }),
    supabase
      .from("practice_logs")
      .select("id, log_date")
      .eq("pupil_id", session.userId),
    // Drill library for the suggested-drills lines (display-only).
    supabase
      .from("drills")
      .select("id, title, category, focus_area, is_basic")
      .order("id", { ascending: true }),
  ]);
  const isPaid = session.profile.pupil_tier === "paid";
  // ?test=<id> opens an old test's SG in the Combine box; the full
  // test detail lives on the Test centre page (trend rows link there).
  const selectedTestId = searchParams.test ? Number(searchParams.test) : null;
  const g = goals as {
    current_handicap: number | null;
    goal_handicap: number | null;
    target_date: string | null;
    potential_note: string;
    focus: string;
  } | null;
  const goalsSummary = g
    ? `Current ${fmtHcp(g.current_handicap)} → Goal ${fmtHcp(g.goal_handicap)}`
    : "No goals set yet";

  // Round shots: [] when the round_shots table does not exist yet
  // (schema-round-shots.sql not run) — the page still renders.
  const shots = await fetchRoundShots(
    supabase,
    (rounds ?? []).map((r) => (r as RoundRow).id),
  );
  // combineHref points at the Test centre page, so the SG-trend
  // rows open the old test there (?test=<id>).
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
          <h1 className="font-display text-2xl font-bold text-masters-800">Performance &amp; stats</h1>
          <p className="text-sm text-slate-500">
            Your strokes gained, Combine and Targets &amp; Goals.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <p>
        <Link href="#where-you-lose-shots" className="text-sm font-semibold text-masters-700 underline">
          See where you lose shots — strokes gained by yardage →
        </Link>
      </p>

      <PerformanceView data={performanceData} />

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
