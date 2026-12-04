export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import PracticeLogForm from "@/app/practice-log-form";
import PracticeHistory, { type PracticeLogView } from "@/app/practice-history";
import PracticeImportForm from "@/app/practice-import-form";
import PracticeSessionsPanel from "@/app/practice-sessions-panel";
import RoundForm from "@/app/round-form";
import RoundsPanel from "@/app/rounds-panel";
import type { RoundRow } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import SettingsSection from "@/app/settings-section";
import {
  fetchPracticeSessions,
  fetchPracticeShots,
  fetchRoundHoles,
  fetchRoundShots,
  holesByRound,
  shotCountsByRound,
  shotsByRound,
  shotsBySession,
} from "@/lib/practice";
import EmptyState from "@/app/empty-state";

/** Coach practice — pick a pupil, see their logs and rounds, log for them. */
export default async function CoachPracticePage({
  searchParams,
}: {
  searchParams: { pupil?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/practice");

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

  const { data: drills } = await supabase
    .from("drills")
    .select("id, title, category, focus_area, is_basic")
    .order("id", { ascending: true });
  const { data: assignments } = pupil
    ? await supabase
        .from("drill_assignments")
        .select("drill_id, completed")
        .eq("pupil_id", pupil.id)
    : { data: [] as { drill_id: number; completed: boolean }[] };
  const { data: logs } = pupil
    ? await supabase
        .from("practice_logs")
        .select("*, drills(title)")
        .eq("pupil_id", pupil.id)
        .order("log_date", { ascending: false })
        .order("id", { ascending: false })
    : { data: [] as PracticeLogView[] };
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
  // Hole-by-hole rounds: [] when the round_holes table does not
  // exist yet (schema-round-holes.sql not run) — rounds then show
  // as totals only, as they always have.
  const holes = pupil
    ? await fetchRoundHoles(
        supabase,
        (rounds ?? []).map((r) => (r as RoundRow).id),
      )
    : [];
  // The pupil's stored handicap — drives the SG benchmark on the
  // scorecard's inline shots and in the entry form.
  const { data: goals } = pupil
    ? await supabase
        .from("targets_goals")
        .select("current_handicap")
        .eq("pupil_id", pupil.id)
        .single()
    : { data: null };
  const handicap =
    (goals as { current_handicap: number | null } | null)?.current_handicap ?? null;
  // Imported practice sessions: [] when the practice_sessions /
  // practice_shots tables do not exist yet
  // (schema-practice-import.sql not run) — the panel renders empty.
  const importedSessions = pupil ? await fetchPracticeSessions(supabase, pupil.id) : [];
  const importedShots = await fetchPracticeShots(
    supabase,
    importedSessions.map((s) => s.id),
  );

  const uncompletedDrillIds = (assignments ?? [])
    .filter((a) => !a.completed)
    .map((a) => a.drill_id);

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            Practice &amp; rounds
          </h1>
          <p className="text-sm text-slate-500">
            What your pupils practised between lessons, and how they scored on the course.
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
          Share your invite code — once a pupil joins, their practice
          logs and rounds live here.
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
                  See the Performance page — strokes gained, rounds and practice in one place →
                </Link>
              </p>

              <SettingsSection title="Log a session">
                <PracticeLogForm
                  pupilId={pupil.id}
                  pupilLabel={pupil.full_name ?? pupil.email}
                  drills={(drills ?? []).map((d) => ({
                    id: d.id,
                    title: d.title,
                    is_basic: d.is_basic,
                  }))}
                  uncompletedDrillIds={uncompletedDrillIds}
                  bare
                />
              </SettingsSection>

              <SettingsSection
                title="Practice history"
                summary={`${(logs ?? []).length} session${(logs ?? []).length === 1 ? "" : "s"}`}
              >
                <PracticeHistory
                  pupilName={pupil.full_name ?? pupil.email}
                  logs={(logs ?? []) as PracticeLogView[]}
                  coachView
                  canDelete
                  latestRoundDate={((rounds ?? []) as RoundRow[])[0]?.round_date ?? null}
                  bare
                />
              </SettingsSection>

              <SettingsSection
                title="Rounds"
                summary={
                  (rounds ?? []).length === 0
                    ? "No rounds yet"
                    : `${(rounds ?? []).length} round${(rounds ?? []).length === 1 ? "" : "s"}`
                }
                defaultOpen
              >
                <RoundsPanel
                  rounds={(rounds ?? []) as RoundRow[]}
                  canDelete
                  shotCounts={shotCountsByRound(shots)}
                  shotsBase="/coach/practice/shots"
                  holesByRound={holesByRound(holes)}
                  shotsByRound={shotsByRound(shots)}
                  pupilId={pupil.id}
                  handicap={handicap}
                  viewerId={session.userId}
                  drills={(drills ?? []) as DrillRow[]}
                  drillsHref="/coach/drills"
                  pupilLabel={pupil.full_name ?? pupil.email}
                />
              </SettingsSection>

              <SettingsSection title="Add a round">
                <RoundForm
                  pupilId={pupil.id}
                  pupilLabel={pupil.full_name ?? pupil.email}
                  handicap={handicap}
                  viewerId={session.userId}
                  bare
                />
              </SettingsSection>

              <SettingsSection
                title="Imported sessions"
                summary={`${importedSessions.length} session${importedSessions.length === 1 ? "" : "s"}`}
              >
                <PracticeSessionsPanel
                  sessions={importedSessions}
                  shotsBySession={shotsBySession(importedShots)}
                  canDelete
                  bare
                />
              </SettingsSection>
              <SettingsSection title="Import a session">
                <PracticeImportForm
                  pupilId={pupil.id}
                  pupilLabel={pupil.full_name ?? pupil.email}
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
