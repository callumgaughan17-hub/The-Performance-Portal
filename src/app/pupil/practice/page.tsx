export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, getDrillVideoUrl } from "@/lib/stage2";
import { toggleAssignment, ensureBasicDrillAssignments } from "@/app/actions-stage2";
import { SubmitButton } from "@/app/submit-button";
import EmptyState from "@/app/empty-state";
import PracticeLogForm from "@/app/practice-log-form";
import PracticeHistory, { type PracticeLogView } from "@/app/practice-history";
import PracticeImportForm from "@/app/practice-import-form";
import PracticeSessionsPanel from "@/app/practice-sessions-panel";
import RoundForm from "@/app/round-form";
import RoundsPanel from "@/app/rounds-panel";
import SettingsSection from "@/app/settings-section";
import { WebOnly } from "@/app/web-only";
import type { RoundRow } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import { mondayOfIso, isoDay } from "@/lib/booking";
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

/** One assignment row — tick off, same in the this-week list and
 * the earlier-drills list below. */
function PupilDrillRow({ a }: { a: {
  id: number;
  completed: boolean;
  drills: { title: string; category: string; description: string; reps: string; focus_area: string } | null;
} }) {
  const d = a.drills;
  if (!d) return null;
  return (
    <li className="card box-dark">
      <form action={toggleAssignment} className="flex items-start gap-3">
        <input type="hidden" name="assignment_id" value={a.id} />
        <input
          type="checkbox"
          name="completed"
          defaultChecked={a.completed}
          aria-label={`Mark ${d.title} done`}
          className="mt-1 h-5 w-5 shrink-0 accent-emerald-700"
        />
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${a.completed ? "text-slate-400 line-through" : "text-slate-900"}`}>
            {d.title}
          </p>
          <p className="text-sm text-slate-500">
            {d.category} · {d.reps}
          </p>
          {d.description ? <p className="mt-1 text-sm text-slate-600">{d.description}</p> : null}
        </div>
        <SubmitButton
          className="shrink-0 text-sm font-semibold text-masters-700 underline"
          pendingLabel="Saving…"
        >
          Save
        </SubmitButton>
      </form>
    </li>
  );
}

/** One drill row in the pupil library — title, category, full
 * description, Paid badge, and the demo video when the drill has
 * one (Stage 4). */
function PupilLibraryDrillRow({
  d,
  isPaid,
  videoUrl,
}: {
  d: {
    id: number;
    title: string;
    is_basic: boolean;
    category: string;
    reps: string;
    description: string;
    video_path?: string | null;
  };
  isPaid: boolean;
  videoUrl?: string | null;
}) {
  return (
    <li className="border-t border-slate-100 pt-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span>
          <span className="font-semibold text-slate-900">
            {d.title} {d.is_basic ? "★" : ""}
          </span>
          <span className="block text-slate-500">
            {d.category} · {d.reps}
          </span>
          {d.description ? (
            <span className="mt-1 block text-sm text-slate-600">{d.description}</span>
          ) : null}
        </span>
        {isPaid || d.is_basic ? null : (
          <span className="shrink-0 rounded-full bg-azalea-100 px-2 py-0.5 text-xs font-semibold text-azalea-800">
            Paid
          </span>
        )}
      </div>
      {d.video_path ? (
        videoUrl ? (
          <video controls playsInline preload="metadata" src={videoUrl} className="mt-2 w-full rounded-xl" />
        ) : (
          <p className="mt-2 text-sm text-slate-500">Video unavailable right now — try again later.</p>
        )
      ) : null}
    </li>
  );
}

/** Pupil practice & drills — log sessions and rounds, see
    streaks and averages, and tick off this week's drills. The
    old /pupil/drills route redirects here. */
export default async function PupilPracticePage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/practice");

  // Standalone players get the 5 shared basic drills to tick off
  // (created lazily, refreshed each Monday inside). Best effort —
  // a failure here must never break the page.
  if (!session.profile.coach_id) {
    try {
      await ensureBasicDrillAssignments();
    } catch (e) {
      console.error("basic drills setup failed:", e instanceof Error ? e.message : e);
    }
  }

  const supabase = createClient();
  const { data: drills } = await supabase
    .from("drills")
    .select("*")
    .order("id", { ascending: true });
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("*, drills(*)")
    .eq("pupil_id", session.userId)
    .order("created_at", { ascending: true });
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

  // Stage 4 — video drills: the library splits on video_path
  // alone. Playback URLs are minted up front so each video drill
  // can play its demo inline.
  const textDrills = (drills ?? []).filter((d) => !d.video_path);
  const videoDrills = (drills ?? []).filter((d) => d.video_path);
  const videoUrls = new Map<number, string>();
  await Promise.all(
    videoDrills.map(async (d) => {
      const url = await getDrillVideoUrl(d.video_path);
      if (url) videoUrls.set(d.id, url);
    }),
  );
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
      : `${avg.rounds} rounds · vs Par ${avg.vsPar > 0 ? "+" : ""}${avg.vsPar.toFixed(1)} · SG putting vs 32-putt benchmark ${formatSg(avg.sgPuttingPer18)}`;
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

  // "This week" is the real current week (Mon–Sun, by created_at) —
  // the same set the coach dashboard, practice page and Rewards read.
  // The old page counted every assignment ever as "this week"
  // (week_label is a literal that never rotates), so a drill set
  // last Sunday still counted as this week's. Earlier assignments
  // stay visible below so a drill set last week can still be
  // ticked off — it just does not count towards this week's total.
  const monday = mondayOfIso(isoDay(new Date()));
  const mondayDate = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    new Date().getDate() - ((new Date().getDay() + 6) % 7),
  );
  const sundayDate = new Date(
    mondayDate.getFullYear(),
    mondayDate.getMonth(),
    mondayDate.getDate() + 6,
  );
  const fmtShort = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const weekRange =
    mondayDate.getMonth() === sundayDate.getMonth()
      ? `${mondayDate.getDate()} – ${fmtShort(sundayDate)} ${sundayDate.getFullYear()}`
      : `${fmtShort(mondayDate)} – ${fmtShort(sundayDate)} ${sundayDate.getFullYear()}`;
  const allRows = assignments ?? [];
  const weekRows = allRows.filter((a) => (a.created_at ?? "").slice(0, 10) >= monday);
  const earlierRows = allRows.filter((a) => (a.created_at ?? "").slice(0, 10) < monday && !a.completed);
  const rows = weekRows;
  const done = rows.filter((a) => a.completed).length;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            Practice &amp; drills
          </h1>
          <p className="text-sm text-slate-500">
            Log what you practised and the rounds you played — and tick
            off this week&apos;s drills.
            {session.profile.coach_id ? " Your coach sees it all." : ""}
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      <p>
        <Link href="/pupil/performance#where-you-lose-shots" className="text-sm font-semibold text-masters-700 underline">
          See Performance &amp; stats — strokes gained in one place →
        </Link>
      </p>

      <SettingsSection
        title="This week's drills"
        summary={`${done} of ${rows.length} done · ${weekRange}`}
        id="this-weeks-drills"
        defaultOpen
      >
        {!rows.length ? (
          session.profile.coach_id ? (
            <EmptyState
              title="No drills assigned yet"
              ctaHref="/pupil/bookings"
              ctaLabel="Book a lesson"
            >
              Your coach sets drills here after a lesson — usually the ones
              that fix whatever your last Combine said was leaking.
            </EmptyState>
          ) : (
            <EmptyState
              title="No drills this week"
              ctaHref="#drill-library"
              ctaLabel="See the drill library"
            >
              The 5 basic drills show here each week — tick them off as
              you do them.
            </EmptyState>
          )
        ) : (
          <ul className="space-y-3">
            {rows.map((a) => (
              <PupilDrillRow key={a.id} a={a} />
            ))}
          </ul>
        )}
      </SettingsSection>

      <SettingsSection title="Log a practice session">
        <PracticeLogForm
          pupilId={session.userId}
          pupilLabel={pupilLabel}
          drills={formDrills}
          uncompletedDrillIds={uncompletedDrillIds}
          bare
        />
      </SettingsSection>

      {isPaid ? (
        <SettingsSection title="Add a round" summary="Quick totals / Hole by hole">
          <RoundForm pupilId={session.userId} pupilLabel={pupilLabel} handicap={handicap} viewerId={session.userId} bare />
        </SettingsSection>
      ) : (
        <SettingsSection title="Add a round" summary="Quick totals / Hole by hole">
          <p className="text-sm text-slate-600">
            Adding rounds is a Paid feature — upgrade to log a round
            and track score vs par, greens, fairways, putts and
            Strokes Gained-style putting.
          </p>
          <WebOnly>
            <Link href="/pupil/plan" className="btn-primary mt-3">
              See your plan — upgrade to Paid (£14.99/month)
            </Link>
          </WebOnly>
        </SettingsSection>
      )}

      {earlierRows.length > 0 ? (
        <SettingsSection
          title="Still to do from earlier weeks"
          summary={`${earlierRows.length} still to do`}
        >
          <p className="text-sm text-slate-500">
            Set before this week — ticking one off here does not count
            towards this week&apos;s total.
          </p>
          <ul className="space-y-3">
            {earlierRows.map((a) => (
              <PupilDrillRow key={a.id} a={a} />
            ))}
          </ul>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Text drills"
        summary={`${textDrills.length} drills · ${textDrills.filter((d) => d.is_basic).length} basic ★`}
        id="drill-library"
      >
        <p className="text-sm text-slate-500">
          {isPaid
            ? "Paid — the full library is yours."
            : session.profile.coach_id
              ? "Free — you can see the full library, but only the 5 basic drills (★) can be assigned to you. Paid (£14.99/month) unlocks the rest."
              : "Free — the 5 basic drills (★) are yours to tick off above. Paid (£14.99/month) unlocks the rest."}
        </p>
        <p className="text-sm text-slate-500">★ = one of the 5 basic drills (Free plan).</p>
        {textDrills.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No text drills — every drill has a video attached.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {textDrills.map((d) => (
              <PupilLibraryDrillRow key={d.id} d={d} isPaid={isPaid} />
            ))}
          </ul>
        )}
      </SettingsSection>

      <SettingsSection
        title="Video drills"
        summary={
          videoDrills.length === 0
            ? "No video drills yet"
            : `${videoDrills.length} video drill${videoDrills.length === 1 ? "" : "s"}`
        }
        id="drill-library-video"
      >
        <p className="text-sm text-slate-500">
          Drills with a demo video from your coach — tap play to watch.
        </p>
        {videoDrills.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No video drills yet — when your coach attaches a video to a drill, it appears here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {videoDrills.map((d) => (
              <PupilLibraryDrillRow
                key={d.id}
                d={d}
                isPaid={isPaid}
                videoUrl={videoUrls.get(d.id)}
              />
            ))}
          </ul>
        )}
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
            drillsHref="/pupil/practice#drill-library"
            pupilLabel={pupilLabel}
          />
        </SettingsSection>
      ) : (
        <SettingsSection title="Rounds" summary={roundsSummary}>
          <p className="text-sm text-slate-600">
            Logging rounds — score vs par, greens, fairways, putts and
            Strokes Gained-style putting — is a Paid feature. Your
            Combine score above still updates on Free.
          </p>
          <WebOnly>
            <Link href="/pupil/plan" className="btn-primary mt-3">
              See your plan — upgrade to Paid (£14.99/month)
            </Link>
          </WebOnly>
        </SettingsSection>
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
