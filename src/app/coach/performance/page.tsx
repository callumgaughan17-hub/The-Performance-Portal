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
import EmptyState from "@/app/empty-state";

/** Coach Performance — pick a pupil, see their strokes gained. */
export default async function CoachPerformancePage({
  searchParams,
}: {
  searchParams: { pupil?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/performance");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = pupils ?? [];
  const pupilId = searchParams.pupil ?? list[0]?.id ?? null;
  const pupil = list.find((p) => p.id === pupilId) ?? null;

  const { data: tests } = pupil
    ? await supabase
        .from("combines")
        .select("*")
        .eq("pupil_id", pupil.id)
        .order("test_date", { ascending: true })
    : { data: [] as CombineRow[] };
  const { data: rounds } = pupil
    ? await supabase
        .from("rounds")
        .select("*")
        .eq("pupil_id", pupil.id)
        .order("round_date", { ascending: false })
        .order("id", { ascending: false })
    : { data: [] as RoundRow[] };
  // Round shots: [] when the round_shots table does not exist yet
  // (schema-round-shots.sql not run) — the page still renders.
  const shots = pupil
    ? await fetchRoundShots(
        supabase,
        (rounds ?? []).map((r) => (r as RoundRow).id),
      )
    : [];
  const { data: logs } = pupil
    ? await supabase
        .from("practice_logs")
        .select("id, log_date")
        .eq("pupil_id", pupil.id)
    : { data: [] as PracticeLogRow[] };
  const { data: goals } = pupil
    ? await supabase.from("targets_goals").select("*").eq("pupil_id", pupil.id).single()
    : { data: null as { current_handicap: number | null; goal_handicap: number | null } | null };

  if (!list.length) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-2xl font-bold text-masters-800">Performance</h1>
        <EmptyState
          title="No pupils yet"
          ctaHref="/coach#invite"
          ctaLabel="Share your invite code"
        >
          Share your invite code — once a pupil joins, their strokes
          gained, Combine and rounds live here.
        </EmptyState>
      </div>
    );
  }

  if (!pupil) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-2xl font-bold text-masters-800">Performance</h1>
        <EmptyState title="Pupil not found" ctaHref="/coach" ctaLabel="Back to dashboard">
          That pupil is not in your group.
        </EmptyState>
      </div>
    );
  }

  // Drill library for the suggested-drills lines (display-only).
  const { data: drills } = await supabase
    .from("drills")
    .select("id, title, category, focus_area, is_basic")
    .order("id", { ascending: true });

  const data = buildPerformanceData({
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
    rounds: (rounds ?? []) as RoundRow[],
    shots,
    logs: (logs ?? []) as PracticeLogRow[],
    // Putting tests: [] when the putting_tests table does not exist
    // yet (schema-putting-tests.sql not run) — the putting fallback
    // then stays the 32-putt comparison.
    puttingTests: pupil ? await fetchPuttingTests(supabase, pupil.id) : [],
    // Drill library for the suggested-drills lines (display-only).
    drills: (drills ?? []) as DrillRow[],
    drillsHref: "/coach/drills",
  });

  return (
    <div className="space-y-5">
      <form className="card flex items-center gap-3">
        <label className="label mb-0 shrink-0" htmlFor="pupil-pick">Pupil</label>
        <select id="pupil-pick" name="pupil" defaultValue={pupil.id} className="input">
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
      <PerformanceView data={data} />
    </div>
  );
}
