export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import { getUnreadCounts } from "@/lib/messages";
import { ensureWelcomeNotification } from "@/lib/notify";
import { PRICING } from "@/lib/pricing";
import { isTrialActive, startTrialIfEligible, trialDaysLeft } from "@/lib/tiers";
import { getPlanView } from "@/app/actions-stage9";
import { ensureBasicDrillAssignments } from "@/app/actions-stage2";
import { fmtDay, fmtDayYear, isoDay, mondayOfIso } from "@/lib/booking";
import SettingsSection from "@/app/settings-section";
import PushEnablePrompt from "@/app/push-enable-prompt";
import { BellIcon, DashChecklist, DashCount, DashListRow, DashPin, DashTrack } from "@/app/dash-ui";
import { WebOnly } from "@/app/web-only";
import {
  firstName,
  partOfDay,
  dateLine,
  lessonSub,
} from "@/lib/dashboard";
import { fmtHcp } from "@/lib/combine";

type DrillAssignmentLite = { drill_id: number; completed: boolean; created_at: string };
type DrillLite = { id: number; title: string; description: string; reps: string; focus_area: string };
type LessonLite = {
  lesson_date: string;
  start_time: string;
  note: string;
  duration_mins: number;
  package_credit_id: number | null;
};
type CreditLite = { id: number; package_name: string; lessons_total: number; lessons_used: number; expires_at: string | null };
type GoalsLite = { current_handicap: number | null; goal_handicap: number | null; focus: string; target_date: string | null; start_handicap?: number | null; start_recorded_at?: string | null };

export default async function PupilDashboard() {
  let supabase;
  try {
    supabase = createClient();
  } catch {
    // Supabase not configured yet — send to sign-in, which explains setup.
    redirect("/sign-in");
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (!profile) redirect("/sign-in");
  if (profile.role !== "pupil") redirect("/coach");

  // Brand-new accounts get one welcome message in their Inbox
  // (first step included); existing accounts are skipped inside.
  await ensureWelcomeNotification(profile);

  // Standalone players start their 14-day free trial of Paid on
  // first sign-in — no coach needed. First sign-in only (the
  // function no-ops when a subscription row already exists or the
  // pupil is already Paid), and best effort: a failure here must
  // never break the dashboard. The trial shows from this load
  // onwards, because getPlanView below reads the row fresh.
  try {
    const admin = createAdminClient();
    await startTrialIfEligible(admin, profile.id, profile.coach_id ?? null);
  } catch (e) {
    console.error("trial start failed:", e instanceof Error ? e.message : e);
  }

  // Standalone players get the 5 shared basic drills on their
  // dashboard Drills card (created lazily, refreshed each Monday
  // inside). Same best-effort pattern as the trial above; pupils
  // with a coach return immediately inside.
  if (!profile.coach_id) {
    try {
      await ensureBasicDrillAssignments();
    } catch (e) {
      console.error("basic drills setup failed:", e instanceof Error ? e.message : e);
    }
  }

  const now = new Date();

  const coach = profile.coach_id
    ? await supabase
        .from("profiles")
        .select("full_name, email, photo_url, location")
        .eq("id", profile.coach_id)
        .single()
        .then((r) => r.data)
    : null;

  const isPaid = profile.pupil_tier === "paid";

  const counts = await getUnreadCounts(supabase, user.id, "pupil");
  const plan = await getPlanView();

  // Free trial of Paid (launch offer): the subscription row carries
  // it (status 'trial', current_period_end = the end date).
  const trial = isTrialActive(plan?.subscription ?? null)
    ? plan?.subscription
    : null;
  const trialDays = trial ? trialDaysLeft(trial) : 0;

  // Display-only status for the plan pills: latest Combine and this
  // week's drill progress. Reads only, no writes. Same-day tests
  // tie on test_date, so created_at breaks the tie — the
  // latest-entered test wins.
  const { data: latestCombine } = await supabase
    .from("combines")
    .select("total_score, test_date")
    .eq("pupil_id", user.id)
    .order("test_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("drill_id, completed, created_at")
    .eq("pupil_id", user.id);
  // Paid plan cancelled at period end: shown in the Your plan
  // section below, not just in the inbox.
  const cancelsOn =
    plan?.subscription?.cancel_at_period_end
      ? (plan.subscription.current_period_end ?? null)
      : null;

  const todayStr = isoDay(now);
  // "This week" is the real current week (Mon–Sun, by created_at) —
  // the same set the coach dashboard, practice page and Rewards read.
  // Counting every assignment ever made "this week" wrongly kept
  // last week's drills in this week's total.
  const monday = mondayOfIso(todayStr);
  const drillRows = ((assignments ?? []) as DrillAssignmentLite[]).filter(
    (a) => (a.created_at ?? "").slice(0, 10) >= monday,
  );
  const drillsDone = drillRows.filter((a) => a.completed).length;
  const drillsDue = drillRows.length - drillsDone;
  // Overdue drills — set before this week and still not done. The
  // practice page lists them as "Still to do from earlier weeks";
  // they count as due here too, so the dashboard never says "all
  // caught up" while one is still outstanding.
  const overdueDue = ((assignments ?? []) as DrillAssignmentLite[]).filter(
    (a) => (a.created_at ?? "").slice(0, 10) < monday && !a.completed,
  ).length;
  const drillsDueTotal = drillsDue + overdueDue;

  // Drill titles/descriptions for the Drills card — the assignment
  // rows only carry the drill id.
  const drillIds = [...new Set(drillRows.map((a) => a.drill_id).filter((id) => id != null))];
  const { data: drillDefs } = drillIds.length
    ? await supabase
        .from("drills")
        .select("id, title, description, reps, focus_area")
        .in("id", drillIds)
    : { data: [] as DrillLite[] };
  const drillById = new Map(((drillDefs ?? []) as DrillLite[]).map((d) => [d.id, d]));
  // Mockup order: done drills first, then the rest to do.
  const drillCardRows = [...drillRows].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? -1 : 1;
    return (a.created_at ?? "") < (b.created_at ?? "") ? -1 : 1;
  });

  // Next lesson — the hero card. A lesson still in progress counts
  // (start + duration after now).
  const { data: nextLessonRows } = await supabase
    .from("bookings")
    .select("lesson_date, start_time, note, duration_mins, package_credit_id")
    .eq("pupil_id", user.id)
    .eq("status", "booked")
    .gte("lesson_date", todayStr)
    .order("lesson_date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(3);
  const nextLesson = ((nextLessonRows ?? []) as LessonLite[]).find((b) => {
    const [y, m, d] = b.lesson_date.split("-").map(Number);
    const [hh, mm] = b.start_time.split(":").map(Number);
    const end = new Date(y, m - 1, d, hh, mm).getTime() + (b.duration_mins ?? 60) * 60000;
    return end > now.getTime();
  });

  // Credits for the hero body — the credit row behind this lesson,
  // or the latest row with lessons left when the lesson has none.
  let heroCredit: CreditLite | null = null;
  if (nextLesson?.package_credit_id != null) {
    const { data } = await supabase
      .from("package_credits")
      .select("id, package_name, lessons_total, lessons_used, expires_at")
      .eq("id", nextLesson.package_credit_id)
      .maybeSingle();
    heroCredit = (data as CreditLite | null) ?? null;
  }
  if (!heroCredit) {
    const { data } = await supabase
      .from("package_credits")
      .select("id, package_name, lessons_total, lessons_used, expires_at")
      .eq("pupil_id", user.id)
      .order("created_at", { ascending: false });
    heroCredit =
      ((data ?? []) as CreditLite[]).find(
        (c) => c.lessons_total - c.lessons_used > 0,
      ) ?? null;
  }

  // Handicap goal — the goal card. targets_goals stores the
  // current and goal handicaps (plus focus and target date) and,
  // since schema-handicap-start.sql, the starting handicap and the
  // date it was recorded. select("*") on purpose: before that SQL
  // runs the new columns do not exist, and a named list naming
  // them would fail the read. With a start recorded, the bar is a
  // true % of the journey (start → goal); without one it falls
  // back to the old goal ÷ current fill and the text says only how
  // many shots are left to find — nothing is invented.
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("*")
    .eq("pupil_id", user.id)
    .maybeSingle();
  const goalRow = (goals as GoalsLite | null) ?? null;
  const hasGoal =
    goalRow != null &&
    goalRow.current_handicap != null &&
    goalRow.goal_handicap != null;
  const currentHcp = hasGoal ? (goalRow.current_handicap as number) : null;
  const goalHcp = hasGoal ? (goalRow.goal_handicap as number) : null;
  const shotsToFind =
    currentHcp != null && goalHcp != null
      ? Math.round((currentHcp - goalHcp) * 10) / 10
      : null;
  const goalReached = shotsToFind != null && shotsToFind <= 0;
  const startHcp = goalRow?.start_handicap ?? null;
  const startMonth =
    goalRow?.start_recorded_at != null
      ? new Date(goalRow.start_recorded_at).toLocaleDateString("en-GB", {
          month: "long",
        })
      : null;
  const hasStart =
    hasGoal && startHcp != null && currentHcp != null && goalHcp != null;
  const goalPct =
    hasStart && startHcp != null && currentHcp != null && goalHcp != null
      ? startHcp === goalHcp
        ? goalReached
          ? 100
          : 0
        : Math.max(
            0,
            Math.min(
              100,
              Math.round(((startHcp - currentHcp) / (startHcp - goalHcp)) * 100),
            ),
          )
      : currentHcp != null && goalHcp != null
        ? currentHcp > 0
          ? Math.max(0, Math.min(100, Math.round((goalHcp / currentHcp) * 100)))
          : goalReached
            ? 100
            : 0
        : 0;

  // First-run checklist — has the pupil uploaded a swing yet?
  // (A head-count read; a failed read counts as none, so the
  // checklist shows rather than the page breaking.)
  const { count: swingsCount } = await supabase
    .from("swings")
    .select("id", { count: "exact", head: true })
    .eq("pupil_id", user.id);

  // New swing feedback — unread feedback_ready notifications are
  // the honest "new feedback" count (a swing row has no read
  // marker of its own).
  const { count: newFeedbackCount } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("pupil_id", user.id)
    .eq("recipient_role", "pupil")
    .eq("kind", "feedback_ready")
    .is("read_at", null);
  // Vouchers waiting to be used.
  const { count: voucherCount } = await supabase
    .from("rewards")
    .select("id", { count: "exact", head: true })
    .eq("pupil_id", user.id)
    .eq("status", "available");

  const coachFirst = coach ? firstName(coach.full_name, coach.email) : "your coach";
  const tierLabel = isPaid
    ? trial
      ? "Paid — free trial"
      : "Paid — £14.99/month"
    : "Free";

  return (
    <div className="mx-auto w-full max-w-[600px] space-y-5 lg:max-w-5xl xl:max-w-6xl">
      {trial ? (
        <section className="rounded-xl border border-gold-bright bg-gold-soft px-3 py-2 text-sm text-slate-700">
          <strong>Free trial of Paid</strong> — ends{" "}
          {trial.current_period_end ? fmtDayYear(trial.current_period_end) : ""}
          {trialDays <= 3
            ? ` (in ${trialDays} day${trialDays === 1 ? "" : "s"}) — upgrade to keep it`
            : ` (${trialDays} days left)`}
          .{" "}
          <WebOnly>
            <Link href="/pupil/plan" className="font-semibold text-masters-700 underline">
              View your plan →
            </Link>
          </WebOnly>
        </section>
      ) : null}

      <section className="dash-frame">
        <header className="dash-frame-header">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="dash-eyebrow">Pupil dashboard</p>
              <h1 className="dash-greeting">
                Good {partOfDay(now)}, {firstName(profile.full_name, profile.email)}
              </h1>
              <p className="dash-date">{dateLine(now)}</p>
              <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                {tierLabel}
              </span>
            </div>
            <Link href="/pupil/messages" className="dash-bell" aria-label="Messages">
              <BellIcon />
              {counts.unreadMessages > 0 ? (
                <span className="dash-bell-badge">{counts.unreadMessages}</span>
              ) : null}
            </Link>
          </div>
        </header>

        <div className="dash-frame-body">
          <div className="dash-needs">
            {drillRows.length > 0 || overdueDue > 0 ? (
              <>
                <DashCount n={drillsDueTotal} />
                <p>
                  <span className="dash-needs-title">
                    {drillsDueTotal === 0
                      ? "No drills due today"
                      : drillsDueTotal === 1
                        ? "1 drill due today"
                        : `${drillsDueTotal} drills due today`}
                  </span>{" "}
                  <span className="dash-needs-sub">
                    {drillsDueTotal === 0
                      ? "— all done for this week"
                      : `— about ${Math.max(5, Math.round((drillsDueTotal * 7) / 5) * 5)} minutes`}
                    {overdueDue > 0
                      ? ` · ${overdueDue} from earlier week${overdueDue === 1 ? "" : "s"}`
                      : ""}
                  </span>
                </p>
              </>
            ) : (
              <p>
                <span className="dash-needs-title">No drills set this week</span>{" "}
                <span className="dash-needs-sub">— you&apos;re all caught up</span>
              </p>
            )}
          </div>

          <div className="lg:grid lg:grid-cols-2 lg:gap-5">
            <DashChecklist
              title="Getting started"
            steps={[
              { label: "Set your handicap goal", href: "/pupil/test-area", done: hasGoal },
              {
                label: "Upload your first swing",
                href: "/pupil/swings",
                done: (swingsCount ?? 0) > 0,
              },
              {
                label: "Join your coach",
                href: "/join",
                done: profile.coach_id != null,
              },
            ]}
          />

          {nextLesson ? (
            <article className="dash-hero">
              <p className="dash-hero-tag">Next lesson</p>
              <p className="dash-hero-time">
                {nextLesson.start_time}
                <span className="dash-hero-sub">
                  {lessonSub(nextLesson.lesson_date, nextLesson.start_time, nextLesson.duration_mins ?? 60, now)}
                </span>
              </p>
              <p className="dash-hero-title">
                <DashPin n={2} />
                <span>
                  With {coachFirst}
                  {nextLesson.note ? ` — ${nextLesson.note}` : ""}
                </span>
              </p>
              {(() => {
                const parts: string[] = [];
                if (heroCredit) {
                  const left = heroCredit.lessons_total - heroCredit.lessons_used;
                  parts.push(
                    left > 0
                      ? `${left} credit${left === 1 ? "" : "s"} left in your package`
                      : "No credits left in your package",
                  );
                }
                if (nextLesson.note) parts.push(nextLesson.note);
                if (parts.length === 0) return null;
                return <p className="dash-hero-body">{parts.join(" · ")}</p>;
              })()}
              <div className="dash-hero-actions">
                <Link href="/pupil/bookings" className="dash-btn dash-btn-white">
                  View booking
                </Link>
                <Link href="/pupil/messages" className="dash-btn dash-btn-ghost">
                  Message coach
                </Link>
              </div>
            </article>
          ) : (
            <div className="dash-card box-dark">
              <p className="dash-tag">Next lesson</p>
              <p className="dash-muted mt-1">No upcoming lesson — book one when you&apos;re ready.</p>
              <Link href="/pupil/bookings" className="dash-btn dash-btn-primary mt-3">
                Book a lesson
              </Link>
            </div>
          )}

          {drillRows.length > 0 || overdueDue > 0 ? (
            <section className="dash-card box-dark" aria-label="Drills due">
              <p className="dash-tag">
                {drillRows.length > 0
                  ? `Drills due · ${drillsDone} of ${drillRows.length} done`
                  : `Drills due · ${overdueDue} from earlier week${overdueDue === 1 ? "" : "s"}`}
              </p>
              {drillRows.length > 0 ? (
                <div className="mt-2">
                  <DashTrack pct={(drillsDone / drillRows.length) * 100} />
                </div>
              ) : null}
              <div>
                {drillCardRows.map((a) => {
                  const def = drillById.get(a.drill_id);
                  const title = def?.title ?? "Drill";
                  const meta = [
                    a.completed ? "Done" : null,
                    def?.description?.trim() ||
                      def?.reps?.trim() ||
                      def?.focus_area?.trim() ||
                      null,
                  ]
                    .filter((s): s is string => s !== null && s !== "")
                    .join(" · ");
                  return (
                    <div key={`${a.drill_id}-${a.created_at}`} className="dash-row">
                      <span
                        className={a.completed ? "dash-check dash-check-done" : "dash-check dash-check-todo"}
                        aria-hidden="true"
                      >
                        {a.completed ? "✓" : ""}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold leading-5 text-[var(--ink)]">
                          {title}
                        </span>
                        {meta ? (
                          <span className="dash-muted block truncate">{meta}</span>
                        ) : (
                          <span className="dash-muted block truncate">Set by {coachFirst}</span>
                        )}
                      </span>
                      {!a.completed ? (
                        <Link
                          href="/pupil/practice#this-weeks-drills"
                          className="dash-btn dash-btn-primary shrink-0 px-4 py-2 min-h-0 text-[13.5px]"
                        >
                          Start
                        </Link>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {overdueDue > 0 ? (
                <Link href="/pupil/practice" className="dash-row">
                  <span className="dash-check dash-check-todo" aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-[var(--ink)]">
                    {overdueDue} still to do from earlier week
                    {overdueDue === 1 ? "" : "s"}
                  </span>
                  <span className="dash-list-chev" aria-hidden="true">
                    ›
                  </span>
                </Link>
              ) : null}
            </section>
          ) : null}

          <section className="dash-card box-dark" aria-label="Handicap goal">
            <p className="dash-tag">Handicap goal</p>
            {hasGoal && currentHcp != null && goalHcp != null ? (
              <>
                <div className="mt-3 flex items-end gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">Now</p>
                    <p className="dash-big-num">{fmtHcp(currentHcp)}</p>
                  </div>
                  <span className="pb-1 text-2xl font-bold text-[var(--gold)]" aria-hidden="true">
                    →
                  </span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">Goal</p>
                    <p className="text-[19px] font-bold leading-9 text-[var(--accent)]">
                      {fmtHcp(goalHcp)}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <DashTrack pct={goalPct} gold />
                </div>
                <p className="dash-muted mt-3">
                  {goalReached ? (
                    <>
                      <strong className="text-[var(--ink)]">Goal reached — well played.</strong>
                      {goalRow.focus ? ` ${goalRow.focus}` : ""}
                    </>
                  ) : (
                    <>
                      <strong className="text-[var(--ink)]">
                        {hasStart && startHcp != null && startMonth && shotsToFind != null
                          ? `${goalPct}% of the way there. Down from ${fmtHcp(startHcp)} in ${startMonth} — ${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find.`
                          : `${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find.`}
                      </strong>
                      {goalRow.focus ? ` ${goalRow.focus}` : ""}
                    </>
                  )}
                </p>
              </>
            ) : (
              <p className="dash-muted mt-2">
                Set your current handicap and a goal in Targets &amp; Goals to track your progress here.
              </p>
            )}
            <Link href="/pupil/test-area" className="dash-btn dash-btn-primary mt-3">
              {hasGoal ? "See Targets & Goals" : "Set your goal"}
            </Link>
          </section>
          </div>

          <div>
            <p className="dash-else-heading">Everything else</p>
            <nav className="dash-list" aria-label="Pupil sections">
              <DashListRow
                href="/pupil/swings"
                label="My swings"
                badge={newFeedbackCount != null && newFeedbackCount > 0 ? `${newFeedbackCount} new feedback` : undefined}
              />
              <DashListRow
                href="/pupil/test-area"
                label="Test Centre & Performance"
                badge={latestCombine ? `Last: ${latestCombine.total_score}` : undefined}
              />
              <DashListRow href="/pupil/practice" label="Log practice" />
              <DashListRow href="/pupil/practice" label="Log a round" />
              <DashListRow
                href="/pupil/messages"
                label="Messages"
                badge={counts.unreadMessages > 0 ? String(counts.unreadMessages) : undefined}
              />
              <DashListRow
                href="/pupil/inbox"
                label="Inbox"
                badge={counts.unreadNotifications > 0 ? String(counts.unreadNotifications) : undefined}
              />
              <DashListRow
                href="/pupil/rewards"
                label="Rewards"
                badge={voucherCount != null && voucherCount > 0 ? `${voucherCount} voucher${voucherCount === 1 ? "" : "s"}` : undefined}
              />
              <DashListRow href="/pupil/bookings" label="Bookings" />
              <DashListRow href="/pupil/profile" label="Profile" />
            </nav>
          </div>
        </div>
      </section>

      <PushEnablePrompt role="pupil" userId={user.id} />

      <SettingsSection
        title="Your coach"
        summary={coach ? (coach.full_name ?? coach.email) : "Not joined a coach yet"}
      >
        {coach ? (
          <div className="flex items-center gap-3">
            {coach.photo_url ? (
              <img
                src={coach.photo_url}
                alt=""
                className="h-12 w-12 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-600 text-xl font-bold text-white">
                {(coach.full_name ?? coach.email).trim().charAt(0).toUpperCase() || "C"}
              </span>
            )}
            <p className="text-sm text-slate-600">
              <strong>{coach.full_name ?? coach.email}</strong>
              <br />
              <span className="text-slate-500">{coach.email}</span>
              {coach.location?.trim() ? (
                <>
                  <br />
                  <span className="text-slate-500">{coach.location.trim()}</span>
                </>
              ) : null}
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              You haven&apos;t joined a coach yet. Ask your coach for their
              invite code, then join them.
            </p>
            <Link href="/join" className="btn-primary">Join my coach</Link>
          </>
        )}
      </SettingsSection>

      <SettingsSection
        title="Your plan"
        summary={
          isPaid ? (
            <>
              <span className="badge badge-paid">
                {trial ? "Paid — free trial" : "Paid — £14.99/month"}
              </span>
              {plan ? ` · ${plan.checkinsUsed} of ${plan.checkinLimit} check-ins` : ""}
            </>
          ) : (
            <span className="badge badge-free">Free</span>
          )
        }
      >
        <p className="text-sm text-slate-600">
          {isPaid
            ? plan?.gifted
              ? `Paid — gifted by your coach, free to you. 3 video check-ins between each lesson (${plan.checkinsUsed} of ${plan.checkinLimit} used since your last booked lesson), full drills, full Combine history, messaging, practice and Rewards.`
              : `Paid — ${PRICING.pupil.paid.priceMonthlyPence / 100}/month. 3 video check-ins between each lesson (${plan ? `${plan.checkinsUsed} of ${plan.checkinLimit} used since your last booked lesson` : "check-ins reset after each lesson"}), full drills, full Combine history, messaging, practice and Rewards.`
            : `Free — lesson swings only, 5 basic drills, latest Combine score only. Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) unlocks 3 video check-ins between lessons, the full drill library, full Combine history, messaging, practice streaks and rounds, video tools and full Rewards.`}
        </p>
        {cancelsOn ? (
          <p className="text-sm font-semibold text-amber-700">
            Paid until {fmtDayYear(cancelsOn)} — cancelled, no further payments.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {latestCombine ? (
            <span className="pill bg-green-100 text-green-800">
              Combine {latestCombine.total_score} · {fmtDay(latestCombine.test_date)}
            </span>
          ) : (
            <span className="pill bg-slate-100 text-slate-500">No Combine yet</span>
          )}
          {drillRows.length > 0 ? (
            drillsDone === drillRows.length ? (
              <span className="pill bg-green-100 text-green-800">✓ All drills done this week</span>
            ) : (
              <span className="pill bg-sky-100 text-sky-800">
                Drills {drillsDone} of {drillRows.length} this week
              </span>
            )
          ) : null}
          {isPaid && plan ? (
            <span className="pill bg-masters-50 text-slate-500">
              Video check-ins {plan.checkinsUsed} of {plan.checkinLimit} used
            </span>
          ) : null}
        </div>
        <WebOnly
          fallback={
            <Link href="/pupil/plan" className="btn-gold w-full">
              See your plan
            </Link>
          }
        >
          <Link href="/pupil/plan" className="btn-gold w-full">
            {isPaid ? "Manage your plan" : `See your plan — upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month)`}
          </Link>
        </WebOnly>
      </SettingsSection>

      <form action={signOut}>
        <SubmitButton className="btn-secondary" pendingLabel="Signing out…">
          Sign out
        </SubmitButton>
      </form>
    </div>
  );
}
