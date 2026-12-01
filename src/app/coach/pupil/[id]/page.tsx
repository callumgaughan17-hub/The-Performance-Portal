export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { profileDetails, handednessLabel } from "@/lib/profile";
import { fmtHcp } from "@/lib/combine";
import { launchMonitorLabel, testSource } from "@/lib/launch-monitor";
import { creditUsable } from "@/lib/booking";
import {
  practiceStreak,
  sessionsThisWeek,
  lastPracticedLabel,
  isoDay as practiceIsoDay,
  type PracticeLogRow,
} from "@/lib/practice";
import SectionHeading from "@/app/section-heading";

/**
 * A Supabase query that never rejects — the safeQuery pattern from
 * /coach/bookings: a failed fetch degrades to empty data instead of
 * crashing the whole page. It also covers the period before
 * supabase/schema-settings.sql has been run, when the profile
 * columns do not exist yet.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

type TargetsGoalsRow = {
  current_handicap: number | null;
  goal_handicap: number | null;
  target_date: string | null;
  focus: string;
};

type CombineRow = { total_score: number; test_date: string; source?: string | null };

type CreditRow = {
  package_name: string;
  lessons_total: number;
  lessons_used: number;
  expires_at: string | null;
};

/** "2026-02-28T…" -> "28 Feb 2027" (en-GB). */
function fmtDate(s: string | null | undefined): string {
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Coach read-only view of one of their own pupils' profile. */
export default async function CoachPupilProfilePage(props: {
  params: { id: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/coach");
  // Scoped: only the pupil's own coach gets the row — anyone else
  // (another coach, or a pupil id that is not theirs) is sent back
  // to the coach dashboard.
  const pupil = await getScopedPupil(props.params.id, session);
  if (!pupil) redirect("/coach");
  const details = profileDetails(pupil);

  const admin = createAdminClient();
  const goalsRes = await safeQuery(
    admin
      .from("targets_goals")
      .select("current_handicap, goal_handicap, target_date, focus")
      .eq("pupil_id", pupil.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const goals = goalsRes.data as TargetsGoalsRow | null;
  const isPaid = pupil.pupil_tier === "paid";

  // Combine, practice and credits — the detail the dashboard cards
  // no longer carry (dashboard tidy, 30 Nov 2026). Same error-tolerant
  // reads as the goals query above: a failed fetch just shows the
  // "nothing yet" line instead of crashing the page.
  const combineRes = await safeQuery(
    admin
      .from("combines")
      .select("total_score, test_date, source")
      .eq("pupil_id", pupil.id)
      .order("test_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const latestCombine = combineRes.data as CombineRow | null;
  const logsRes = await safeQuery(
    admin
      .from("practice_logs")
      .select("id, log_date")
      .eq("pupil_id", pupil.id)
      .gte("log_date", practiceIsoDay(-30)),
  );
  const logs = (logsRes.data ?? []) as PracticeLogRow[];
  const streak = practiceStreak(logs);
  const weekSessions = sessionsThisWeek(logs);
  const creditsRes = await safeQuery(
    admin
      .from("package_credits")
      .select("package_name, lessons_total, lessons_used, expires_at")
      .eq("pupil_id", pupil.id)
      .order("created_at", { ascending: false }),
  );
  const credits = (creditsRes.data ?? []) as CreditRow[];

  const rows: { label: string; value: string }[] = [
    { label: "Home club", value: details.home_club ?? "Not set" },
    { label: "Handedness", value: handednessLabel(details.handedness) },
    {
      label: "Tracking system",
      value: launchMonitorLabel(pupil.launch_monitor),
    },
    {
      label: "Years playing golf",
      value:
        details.years_playing != null
          ? `${details.years_playing} year${details.years_playing === 1 ? "" : "s"}`
          : "Not set",
    },
    {
      label: "Plan",
      value: isPaid ? "Paid — £12/month" : "Free",
    },
  ];

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">
            {pupil.full_name ?? pupil.email}
          </h1>
          <p className="text-sm text-slate-500">{pupil.email}</p>
        </div>
        <Link href="/coach/settings" className="text-sm font-semibold text-masters-700 underline">
          ← Back to Settings
        </Link>
      </section>

      <section className="card space-y-3">
        <SectionHeading>Targets &amp; Goals</SectionHeading>
        {goals ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Current handicap:{" "}
              <span className="font-semibold text-slate-900">{fmtHcp(goals.current_handicap)}</span>
              {" → "}Goal:{" "}
              <span className="font-semibold text-slate-900">{fmtHcp(goals.goal_handicap)}</span>
              {goals.target_date ? ` by ${goals.target_date}` : ""}
            </p>
            {goals.focus ? (
              <p>
                Focus: <span className="font-semibold text-slate-900">{goals.focus}</span>
              </p>
            ) : (
              <p className="text-slate-500">No focus set yet.</p>
            )}
            <Link href={`/coach/test-area?pupil=${pupil.id}`} className="inline-block text-sm font-semibold text-masters-700 underline">
              Change it in Targets &amp; Goals →
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">No Targets &amp; Goals set yet.</p>
            <Link href={`/coach/test-area?pupil=${pupil.id}`} className="inline-block text-sm font-semibold text-masters-700 underline">
              Set them in Targets &amp; Goals →
            </Link>
          </div>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>Test Area</SectionHeading>
        {latestCombine ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Latest score:{" "}
              <span className="font-semibold text-slate-900">{latestCombine.total_score}</span>
              {" — "}tested {fmtDate(latestCombine.test_date)}
              {" · "}{testSource(latestCombine.source).label}
            </p>
            <Link href={`/coach/test-area?pupil=${pupil.id}`} className="inline-block text-sm font-semibold text-masters-700 underline">
              See the full test history →
            </Link>
          </div>
        ) : (
          <p className="text-sm text-slate-600">No skills test yet.</p>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>Practice</SectionHeading>
        {logs.length > 0 ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              {streak > 1 ? (
                <>
                  🔥 <span className="font-semibold text-slate-900">{streak}-day streak</span> ·{" "}
                </>
              ) : null}
              {weekSessions} session{weekSessions === 1 ? "" : "s"} this week
            </p>
            <p>{lastPracticedLabel(logs)}</p>
            <Link href="/coach/practice" className="inline-block text-sm font-semibold text-masters-700 underline">
              See practice and rounds →
            </Link>
          </div>
        ) : (
          <p className="text-sm text-slate-600">No practice logged yet.</p>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>Credits</SectionHeading>
        {credits.length > 0 ? (
          <dl className="space-y-2 text-sm">
            {credits.map((c, i) => {
              const left = c.lessons_total - c.lessons_used;
              const usable = creditUsable(c);
              return (
                <div key={`${c.package_name}-${i}`} className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-500">{c.package_name}</dt>
                  <dd className="text-right font-semibold text-slate-900">
                    {`${left} of ${c.lessons_total} left${c.expires_at ? ` · runs out ${fmtDate(c.expires_at)}` : ""}${usable ? "" : " · used up"}`}
                  </dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <p className="text-sm text-slate-600">No lesson credits.</p>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>About this pupil</SectionHeading>
        <dl className="space-y-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-500">{row.label}</dt>
              <dd className="text-right font-semibold text-slate-900">{row.value}</dd>
            </div>
          ))}
        </dl>
        {details.about ? (
          <p className="rounded-xl bg-masters-50 px-3 py-2 text-sm text-slate-700">
            {details.about}
          </p>
        ) : (
          <p className="text-sm text-slate-500">
            No note from this pupil yet — what they write on their
            profile page shows here.
          </p>
        )}
      </section>
    </div>
  );
}
