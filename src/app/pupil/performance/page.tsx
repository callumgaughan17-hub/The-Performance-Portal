export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import type { CombineRow } from "@/lib/combine";
import type { PracticeLogRow, RoundRow } from "@/lib/practice";
import { fetchRoundShots } from "@/lib/practice";
import { fetchPuttingTests } from "@/lib/putting-test";
import type { DrillRow } from "@/lib/round-drills";
import PerformanceView from "@/app/performance-view";
import { buildPerformanceData } from "@/app/performance-data";

/** Pupil Performance — your own strokes gained. */
export default async function PupilPerformancePage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/performance");

  const supabase = createClient();
  const { data: tests } = await supabase
    .from("combines")
    .select("*")
    .eq("pupil_id", session.userId)
    .order("test_date", { ascending: true });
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
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("*")
    .eq("pupil_id", session.userId)
    .single();

  const isPaid = session.profile.pupil_tier === "paid";
  const g = goals as {
    current_handicap: number | null;
    goal_handicap: number | null;
  } | null;

  // Drill library for the suggested-drills lines (display-only).
  const { data: drills } = await supabase
    .from("drills")
    .select("id, title, category, focus_area, is_basic")
    .order("id", { ascending: true });

  const data = buildPerformanceData({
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
    rounds: (rounds ?? []) as RoundRow[],
    shots,
    logs: (logs ?? []) as PracticeLogRow[],
    // Putting tests: [] when the putting_tests table does not exist
    // yet (schema-putting-tests.sql not run) — the putting fallback
    // then stays the 32-putt comparison.
    puttingTests: await fetchPuttingTests(supabase, session.userId),
    // Drill library for the suggested-drills lines (display-only).
    drills: (drills ?? []) as DrillRow[],
    drillsHref: "/pupil/drills",
  });

  return <PerformanceView data={data} />;
}
