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
import SettingsSection from "@/app/settings-section";
import type { RoundRow } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import {
  fetchPracticeSessions,
  fetchPracticeShots,
  fetchRoundHoles,
  fetchRoundShots,
  formatSg,
  holesByRound,
  lastPracticedLabel,
  practiceStreak,
  roundAverages,
  sessionsThisWeek,
  shotCountsByRound,
  shotsByRound,
  shotsBySession,
} from "@/lib/practice";

/** Pupil practice — log sessions and rounds, see streaks and averages. */
export default async function PupilPracticePage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/practice");

  const supabase = createClient();
  const { data: drills } = await supabase
    .from("drills")
    .select("id, title, category, focus_area, is_basic")
    .order("id", { ascending: true });
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("drill_id, completed")
    .eq("pupil_id", session.userId);
  const { data: logs } = await supabase
    .from("practice_logs")
    .select("*, drills(title)")
    .eq("pupil_id", session.userId)
    .order("log_date", { ascending: false })
    .order("id", { ascending: false });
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
  // Hole-by-hole rounds: [] when the round_holes table does not
  // exist yet (schema-round-holes.sql not run) — rounds then show
  // as totals only, as they always have.
  const holes = await fetchRoundHoles(
    supabase,
    (rounds ?? []).map((r) => (r as RoundRow).id),
  );
  // The pupil's stored handicap — drives the SG benchmark on the
  // scorecard's inline shots and in the entry form.
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("current_handicap")
    .eq("pupil_id", session.userId)
    .single();
  const handicap =
    (goals as { current_handicap: number | null } | null)?.current_handicap ?? null;
  // Imported practice sessions: [] when the practice_sessions /
  // practice_shots tables do not exist yet
  // (schema-practice-import.sql not run) — the panel renders empty.
  const importedSessions = await fetchPracticeSessions(supabase, session.userId);
  const importedShots = await fetchPracticeShots(
    supabase,
    importedSessions.map((s) => s.id),
  );

  const uncompletedDrillIds = (assignments ?? [])
    .filter((a) => !a.completed)
    .map((a) => a.drill_id);
  const pupilLabel = session.profile.full_name ?? session.profile.email;
  const isPaid = session.profile.pupil_tier === "paid";
  // Header summaries for the collapsed boxes — the same numbers the
  // panels show inside, so nothing hides when a box is closed.
  const logViews = (logs ?? []) as PracticeLogView[];
  const latestRoundDate = ((rounds ?? []) as RoundRow[])[0]?.round_date ?? null;
  const streak = practiceStreak(logViews);
  const thisWeekCount = sessionsThisWeek(logViews);
  const historySummary = isPaid
    ? [
        streak > 0 ? `🔥 ${streak}-day streak` : null,
        `${thisWeekCount} this week`,
        lastPracticedLabel(logViews, latestRoundDate),
      ]
        .filter(Boolean)
        .join(" · ")
    : `${thisWeekCount} practice session${thisWeekCount === 1 ? "" : "s"} this week`;
  const avg = roundAverages((rounds ?? []) as RoundRow[]);
  const roundsSummary =
    (rounds ?? []).length === 0 || !avg
      ? "No rounds logged yet"
      : `${avg.rounds} rounds · vs Par ${avg.vsPar > 0 ? "+" : ""}${avg.vsPar.toFixed(1)} · SG putting ${formatSg(avg.sgPuttingPer18)}`;
  // Stage 9 — Free pupils log against basic drills only (the form
  // still offers "General practice"); the server refuses non-basic
  // drills too, so this list is only the early filter.
  const formDrills = (drills ?? [])
    .filter((d) => isPaid || d.is_basic)
    .map((d) => ({
      id: d.id,
      title: d.title,
      is_basic: d.is_basic,
    }));

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            Practice &amp; rounds
          </h1>
          <p className="text-sm text-slate-500">
            Log what you practised and the rounds you played — your coach sees it all.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <p>
        <Link href="/pupil/performance" className="text-sm font-semibold text-masters-700 underline">
          See the Performance page — strokes gained, rounds and practice in one place →
        </Link>
      </p>

      <SettingsSection title="Log a practice session" defaultOpen>
        <PracticeLogForm
          pupilId={session.userId}
          pupilLabel={pupilLabel}
          drills={formDrills}
          uncompletedDrillIds={uncompletedDrillIds}
          bare
        />
      </SettingsSection>

      <SettingsSection
        title="Practice history"
        summary={historySummary}
        // Free pupils only ever see the 2-line summary — it stays
        // visible by starting this box open for them.
        defaultOpen={!isPaid}
      >
        <PracticeHistory
          pupilName={pupilLabel}
          logs={logViews}
          coachView={false}
          canDelete
          limited={!isPaid}
          latestRoundDate={latestRoundDate}
          bare
        />
      </SettingsSection>

      {isPaid ? (
        <>
          <SettingsSection title="Rounds" summary={roundsSummary}>
            <RoundsPanel
              rounds={(rounds ?? []) as RoundRow[]}
              canDelete
              shotCounts={shotCountsByRound(shots)}
              shotsBase="/pupil/practice/shots"
              holesByRound={holesByRound(holes)}
              shotsByRound={shotsByRound(shots)}
              pupilId={session.userId}
              handicap={handicap}
              viewerId={session.userId}
              drills={(drills ?? []) as DrillRow[]}
              drillsHref="/pupil/drills"
              pupilLabel={pupilLabel}
            />
          </SettingsSection>
          <SettingsSection title="Add a round" summary="Quick totals / Hole by hole">
            <RoundForm pupilId={session.userId} pupilLabel={pupilLabel} handicap={handicap} viewerId={session.userId} bare />
          </SettingsSection>
        </>
      ) : (
        <>
          <SettingsSection title="Rounds" summary={roundsSummary}>
            <p className="text-sm text-slate-600">
              Logging rounds — score vs par, greens, fairways, putts and
              Strokes Gained-style putting — is a Paid feature. Your
              Combine score above still updates on Free.
            </p>
            <Link href="/pupil/plan" className="btn-primary mt-3">
              See your plan — upgrade to Paid (£12/month)
            </Link>
          </SettingsSection>
          <SettingsSection title="Add a round" summary="Quick totals / Hole by hole">
            <p className="text-sm text-slate-600">
              Adding rounds is a Paid feature — upgrade to log a round
              and track score vs par, greens, fairways, putts and
              Strokes Gained-style putting.
            </p>
            <Link href="/pupil/plan" className="btn-primary mt-3">
              See your plan — upgrade to Paid (£12/month)
            </Link>
          </SettingsSection>
        </>
      )}

      <SettingsSection
        title="Imported sessions"
        summary={`${importedSessions.length} imported sessions`}
      >
        <PracticeSessionsPanel
          sessions={importedSessions}
          shotsBySession={shotsBySession(importedShots)}
          canDelete
          bare
        />
      </SettingsSection>
      <SettingsSection title="Import a practice session">
        <PracticeImportForm pupilId={session.userId} pupilLabel={pupilLabel} bare />
      </SettingsSection>
    </div>
  );
}
