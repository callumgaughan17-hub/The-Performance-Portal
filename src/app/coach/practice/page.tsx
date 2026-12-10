export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, getDrillVideoUrl } from "@/lib/stage2";
import { addDrill, removeDrillVideo } from "@/app/actions-stage2";
import { AssignDrillForm } from "@/app/assign-drill-form";
import DrillVideoPicker from "@/app/coach/drill-video-picker";
import PracticeLogForm from "@/app/practice-log-form";
import PracticeHistory, { type PracticeLogView } from "@/app/practice-history";
import PracticeImportForm from "@/app/practice-import-form";
import PracticeSessionsPanel from "@/app/practice-sessions-panel";
import RoundForm from "@/app/round-form";
import RoundsPanel from "@/app/rounds-panel";
import type { RoundRow } from "@/lib/practice";
import type { DrillRow } from "@/lib/round-drills";
import SettingsSection from "@/app/settings-section";
import { SubmitButton } from "@/app/submit-button";
import {
  fetchPracticeSessions,
  fetchPracticeShots,
  fetchRoundHoles,
  fetchRoundShots,
  holesByRound,
  lastPracticedLabel,
  practiceStreak,
  sessionsThisWeek,
  shotCountsByRound,
  shotsByRound,
  shotsBySession,
} from "@/lib/practice";
import EmptyState from "@/app/empty-state";

/** One drill card in the coach library — title, description,
    assignment state, plus the Stage 4 demo video: the player when
    the drill has one, and the attach / replace / remove controls. */
function CoachDrillCard({
  d,
  assigned,
  pupilName,
  videoUrl,
}: {
  d: {
    id: number;
    title: string;
    is_basic: boolean;
    category: string;
    description: string;
    reps: string;
    focus_area: string;
    video_path?: string | null;
  };
  assigned: { pupil_id: string; completed: boolean }[];
  pupilName: (id: string) => string;
  videoUrl?: string | null;
}) {
  return (
    <li className="card box-dark space-y-2">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-slate-900">
          {d.title} {d.is_basic ? <span title="Basic drill (Free plan)">★</span> : null}
        </h3>
        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
          {d.category}
        </span>
      </div>
      {d.description ? <p className="text-sm text-slate-600">{d.description}</p> : null}
      <p className="text-sm text-slate-500">
        {d.reps ? `${d.reps} · ` : ""}
        {d.focus_area ? `Focus: ${d.focus_area}` : ""}
      </p>
      {d.video_path ? (
        videoUrl ? (
          <video controls playsInline preload="metadata" src={videoUrl} className="w-full rounded-xl" />
        ) : (
          <p className="text-sm text-slate-500">Video unavailable right now — try again later.</p>
        )
      ) : null}
      {assigned.length ? (
        <>
          <p className="text-xs text-slate-500">
            Assigned to {assigned.length} pupil{assigned.length > 1 ? "s" : ""} this
            week · {assigned.filter((a) => a.completed).length} done
          </p>
          <ul className="space-y-0.5 text-xs text-slate-500">
            {assigned.map((a) => (
              <li key={`${a.pupil_id}-${d.id}`}>
                {pupilName(a.pupil_id)} — {a.completed ? "done" : "to do"}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {d.video_path ? (
        <div className="space-y-2 border-t border-slate-100 pt-2">
          <DrillVideoPicker mode="attach" drillId={d.id} buttonLabel="Replace video" />
          <form action={removeDrillVideo}>
            <input type="hidden" name="drill_id" value={d.id} />
            <SubmitButton
              className="text-sm font-semibold text-red-700 underline"
              pendingLabel="Removing video…"
            >
              Remove video
            </SubmitButton>
          </form>
        </div>
      ) : (
        <div className="border-t border-slate-100 pt-2">
          <DrillVideoPicker mode="attach" drillId={d.id} />
        </div>
      )}
    </li>
  );
}

/** Coach practice & drills — pick a pupil, see their logs and
    rounds, log for them, and manage their drills (assign, the
    library, add to the library). The old /coach/drills route
    redirects here. */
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
    .select("*")
    .order("id", { ascending: true });
  const { data: assignments } = pupil
    ? await supabase
        .from("drill_assignments")
        .select("drill_id, completed")
        .eq("pupil_id", pupil.id)
    : { data: [] as { drill_id: number; completed: boolean }[] };
  // Every pupil's assignments this week — drives the per-drill
  // "Assigned to N pupils · N done" lines in the library below.
  const { data: allAssignments } = list.length
    ? await supabase
        .from("drill_assignments")
        .select("drill_id, pupil_id, completed, created_at")
        .in(
          "pupil_id",
          list.map((p) => p.id),
        )
    : {
        data: [] as {
          drill_id: number;
          pupil_id: string;
          completed: boolean;
          created_at: string | null;
        }[],
      };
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

  // The real current week (Mon–Sun), computed from today's date.
  // week_label in the database holds the literal string "This
  // week" for every row ever written, so it can never tell weeks
  // apart — the "this week" counts below are filtered on
  // created_at instead, and the label shows the actual dates.
  const now = new Date();
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6,
  );
  const mondayIso = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  const fmtShort = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const weekRange =
    monday.getMonth() === sunday.getMonth()
      ? `${monday.getDate()} – ${fmtShort(sunday)} ${sunday.getFullYear()}`
      : `${fmtShort(monday)} – ${fmtShort(sunday)} ${sunday.getFullYear()}`;
  const weekAssignments = (allAssignments ?? []).filter(
    (a) => (a.created_at ?? "").slice(0, 10) >= mondayIso,
  );
  const pupilName = (id: string) => {
    const p = (list ?? []).find((pp) => pp.id === id);
    return p ? (p.full_name ?? p.email) : "Pupil";
  };

  // Header summary for the collapsed history box — the same
  // numbers the panel shows inside, so nothing hides when it
  // is closed.
  const logViews = (logs ?? []) as PracticeLogView[];
  const latestRoundDate = ((rounds ?? []) as RoundRow[])[0]?.round_date ?? null;
  const streak = practiceStreak(logViews);
  const thisWeekCount = sessionsThisWeek(logViews);
  const historySummary = [
    streak > 0 ? `🔥 ${streak}-day streak` : null,
    `${thisWeekCount} this week`,
    lastPracticedLabel(logViews, latestRoundDate),
  ]
    .filter(Boolean)
    .join(" · ");
  const basicCount = (drills ?? []).filter((d) => d.is_basic).length;

  // Stage 4 — video drills: the library splits on video_path
  // alone. Playback URLs are minted up front so each video card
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

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            Practice &amp; drills
          </h1>
          <p className="text-sm text-slate-500">
            What your pupils practised between lessons, how they scored
            on the course — and their drills.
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
                  href={`/coach/performance?pupil=${pupil.id}#where-you-lose-shots`}
                  className="text-sm font-semibold text-masters-700 underline"
                >
                  See Performance &amp; stats — strokes gained in one place →
                </Link>
              </p>

              <SettingsSection title="Log a session" defaultOpen>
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
                summary={historySummary}
              >
                <PracticeHistory
                  pupilName={pupil.full_name ?? pupil.email}
                  logs={logViews}
                  coachView
                  canDelete
                  latestRoundDate={latestRoundDate}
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
                  drillsHref="/coach/practice#drill-library"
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

      {(pupils ?? []).length > 0 && (drills ?? []).length > 0 ? (
        <SettingsSection
          title="Assign a drill"
          summary={`This week · ${weekRange}`}
        >
          <AssignDrillForm pupils={pupils ?? []} drills={drills ?? []} bare />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Text drills"
        summary={`${textDrills.length} drill${textDrills.length === 1 ? "" : "s"} · ${textDrills.filter((d) => d.is_basic).length} basic ★`}
        id="drill-library"
        contentClassName="space-y-3 pt-3"
      >
        <p className="text-sm text-slate-500">
          ★ = one of the {basicCount} basic drills (Free plan)
        </p>
        <p className="text-sm text-slate-500">This week · {weekRange}</p>
        {!(drills ?? []).length ? (
          <div className="card box-dark text-center">
            <p className="font-display text-xl text-masters-800">No drills yet</p>
            <p className="mt-2 text-sm text-slate-500">
              Run supabase/schema-stage2.sql — it seeds the 9-drill library.
              You can also add your own below.
            </p>
          </div>
        ) : textDrills.length === 0 ? (
          <p className="text-sm text-slate-500">
            No text drills — every drill has a video attached.
          </p>
        ) : (
          <ul className="space-y-3">
            {textDrills.map((d) => (
              <CoachDrillCard
                key={d.id}
                d={d}
                assigned={weekAssignments.filter((a) => a.drill_id === d.id)}
                pupilName={pupilName}
              />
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
        contentClassName="space-y-3 pt-3"
      >
        <p className="text-sm text-slate-500">
          Drills with a demo video attached — tap a drill to watch it.
          Attach a video to a text drill and it moves here.
        </p>
        {videoDrills.length === 0 ? (
          <p className="text-sm text-slate-500">
            No video drills yet — attach a video to a drill below and it will appear here.
          </p>
        ) : (
          <ul className="space-y-3">
            {videoDrills.map((d) => (
              <CoachDrillCard
                key={d.id}
                d={d}
                assigned={weekAssignments.filter((a) => a.drill_id === d.id)}
                pupilName={pupilName}
                videoUrl={videoUrls.get(d.id)}
              />
            ))}
          </ul>
        )}
      </SettingsSection>

      <SettingsSection title="Add a drill" contentClassName="space-y-3 pt-3">
        <form action={addDrill} className="space-y-3">
          <div>
            <label className="label" htmlFor="drill-title">Title</label>
            <input id="drill-title" name="title" className="input" required placeholder="e.g. Towel Under Arm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="drill-category">Category</label>
              <input id="drill-category" name="category" className="input" placeholder="e.g. Full Swing" />
            </div>
            <div>
              <label className="label" htmlFor="drill-reps">Reps</label>
              <input id="drill-reps" name="reps" className="input" placeholder="e.g. 3 sets of 10" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="drill-focus">Focus area</label>
            <input id="drill-focus" name="focus_area" className="input" placeholder="e.g. Approach 60–100y" />
          </div>
          <div>
            <label className="label" htmlFor="drill-desc">Instructions</label>
            <textarea id="drill-desc" name="description" rows={3} className="input" />
          </div>
          <DrillVideoPicker mode="field" />
          <SubmitButton className="btn-primary" pendingLabel="Adding drill…">
            Add drill
          </SubmitButton>
        </form>
      </SettingsSection>
    </div>
  );
}
