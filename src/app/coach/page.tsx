export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import InviteCodeForm from "@/app/coach/invite-code-form";
import PupilRow from "@/app/coach/pupil-row";
import { CoachBillingBanner } from "@/app/coach/billing-actions";
import {
  coachAccess,
  coachPriceLabel,
  getCoachSubscription,
  startCoachTrialIfEligible,
} from "@/lib/coach-billing";
import { getUnreadCounts } from "@/lib/messages";
import { ensureWelcomeNotification } from "@/lib/notify";
import { GiftButtons } from "@/app/coach/gift-buttons";
import { fmtDay, fmtDayYear, isoDay as bookingIsoDay, mondayOfIso, parseIsoDay } from "@/lib/booking";
import { fmtHcp } from "@/lib/combine";
import { publicAppUrl, inviteLink } from "@/lib/appUrl";
import SettingsSection from "@/app/settings-section";
import EmptyState from "@/app/empty-state";
import PushEnablePrompt from "@/app/push-enable-prompt";
import { computeAtRisk, type AtRiskPupil } from "@/lib/at-risk";
import PartnershipLockup from "@/app/coaches/partnership-lockup";
import { BellIcon, DashChecklist, DashCount, DashListRow, DashPin } from "@/app/dash-ui";
import {
  firstName,
  shortName,
  initials,
  partOfDay,
  dateLine,
  lessonSub,
  msgTime,
} from "@/lib/dashboard";

/** Slim row shapes for the dashboard's batched status reads. */
type AwaitingLite = { pupil_id: string };
type BookingLite = {
  id: number;
  pupil_id: string;
  lesson_date: string;
  start_time: string;
  note: string;
  duration_mins: number;
  package_credit_id: number | null;
};
type GoalsLite = { pupil_id: string; current_handicap: number | null; goal_handicap: number | null; focus: string };
type CreditLite = { id: number; pupil_id: string; package_name: string; lessons_total: number; lessons_used: number; expires_at: string | null };
type PracticeLite = { pupil_id: string; log_date: string };
type RoundLite = { pupil_id: string; round_date: string };
type SwingLite = { pupil_id: string; created_at: string };
type CompletedLite = { pupil_id: string; lesson_date: string };
type DrillLite = { pupil_id: string; completed: boolean; created_at: string };
type UnreadMessageLite = { id: number; pupil_id: string; body: string; created_at: string };

function initialsOf(p: { full_name: string | null; email: string }): string {
  return initials(p.full_name, p.email);
}

/** "N days quiet" for a Gone quiet row — days since the pupil's
 *  last activity of any kind (practice log, round, completed
 *  lesson or swing upload). The at-risk reasons themselves are
 *  untouched — only the number changes — so a pupil flagged only
 *  for "No completed lesson yet" reads 2 days quiet when they
 *  played a round 2 days ago, instead of the days since they
 *  joined. Days since joined is the fallback only when the pupil
 *  has no activity at all. Drills are deliberately NOT in here:
 *  drill_assignments has no completion timestamp (only
 *  created_at + a completed flag, and the tick writes no date),
 *  so there is no reliable "drill done on" date to use. */
function quietDays(
  lastActivityDate: string | null,
  joinedAt: string | null,
  now: Date,
): number {
  if (lastActivityDate) {
    const last = parseIsoDay(lastActivityDate);
    if (last) {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.max(
        0,
        Math.floor((today.getTime() - last.getTime()) / 86400000),
      );
    }
  }
  if (joinedAt) {
    return Math.max(
      0,
      Math.floor((now.getTime() - new Date(joinedAt).getTime()) / 86400000),
    );
  }
  return 0;
}

export default async function CoachDashboard() {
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
  if (profile.role !== "coach") redirect("/pupil");

  // Brand-new accounts get one welcome message in their Inbox
  // (first step included); existing accounts are skipped inside.
  await ensureWelcomeNotification(profile);

  // Coach billing — the 2-week free trial starts on first
  // dashboard load (founders never get one; the starter no-ops
  // when a row already exists). Best effort, like the welcome
  // above: a failure must never break the dashboard. The billing
  // state is read fresh below, so the banner shows from this load
  // onwards.
  const admin = createAdminClient();
  try {
    await startCoachTrialIfEligible(admin, user.id);
  } catch (e) {
    console.error("coach trial start failed:", e instanceof Error ? e.message : e);
  }
  const coachSub = await getCoachSubscription(admin, user.id);
  const billing = coachAccess(profile.is_founder === true, coachSub);

  const now = new Date();

  // select("*") so paid_gifted (Stage 9) is read when the column
  // exists, without breaking the page before schema-stage9.sql
  // has been run (a named column list would fail then).
  const { data: pupils } = await supabase
    .from("profiles")
    .select("*")
    .eq("coach_id", user.id)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });

  const counts = await getUnreadCounts(supabase, user.id, "coach");

  // Batched display-only reads for the pupil cards, the inbox callout
  // and "Needs your attention" — one round trip, no writes. Every
  // query is error-tolerant: a failed read just leaves that pill out.
  const pupilIds = (pupils ?? []).map((p) => p.id as string);
  const pupilJoined = new Map(
    (pupils ?? []).map((p) => [p.id as string, (p.created_at ?? null) as string | null]),
  );
  const todayStr = bookingIsoDay(now);
  const [awaitingData, bookingsData, goalsData, creditsData, pendingRewardsCount, practiceData, swingsData, completedData, drillsData, roundsData, unreadMessages]: [
    AwaitingLite[],
    BookingLite[],
    GoalsLite[],
    CreditLite[],
    number,
    PracticeLite[],
    SwingLite[],
    CompletedLite[],
    DrillLite[],
    RoundLite[],
    UnreadMessageLite[],
  ] = pupilIds.length
    ? await Promise.all([
        supabase.from("swings").select("pupil_id").eq("coach_id", user.id).eq("status", "awaiting"),
        supabase
          .from("bookings")
          .select("id, pupil_id, lesson_date, start_time, note, duration_mins, package_credit_id")
          .eq("coach_id", user.id)
          .eq("status", "booked")
          .gte("lesson_date", todayStr)
          .order("lesson_date", { ascending: true })
          .order("start_time", { ascending: true }),
        supabase
          .from("targets_goals")
          .select("pupil_id, current_handicap, goal_handicap, focus")
          .in("pupil_id", pupilIds),
        supabase
          .from("package_credits")
          .select("id, pupil_id, package_name, lessons_total, lessons_used, expires_at")
          .in("pupil_id", pupilIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("rewards")
          .select("id", { count: "exact", head: true })
          .eq("coach_id", user.id)
          .eq("status", "pending"),
        // At-risk reads — latest row per pupil wins (ordered newest
        // first); a pupil with no rows simply has no latest date.
        supabase
          .from("practice_logs")
          .select("pupil_id, log_date")
          .in("pupil_id", pupilIds)
          .order("log_date", { ascending: false })
          .limit(500),
        supabase
          .from("swings")
          .select("pupil_id, created_at")
          .in("pupil_id", pupilIds)
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("bookings")
          .select("pupil_id, lesson_date")
          .eq("coach_id", user.id)
          .eq("status", "completed")
          .order("lesson_date", { ascending: false })
          .limit(500),
        // Drill counts — every assignment for these pupils; the
        // "this week" filter is applied below from created_at,
        // because week_label holds the literal "This week" for
        // every row ever written and can never tell weeks apart.
        supabase
          .from("drill_assignments")
          .select("pupil_id, completed, created_at")
          .in("pupil_id", pupilIds),
        // Rounds count as practice too (a pupil who played 9 holes
        // today has practised today) — latest round per pupil feeds
        // the same "last practice" date as the practice logs.
        supabase
          .from("rounds")
          .select("pupil_id, round_date")
          .in("pupil_id", pupilIds)
          .order("round_date", { ascending: false })
          .limit(500),
        // Unread chat messages from pupils — the preview rows for
        // the Unread messages card (the messages table, not the
        // push-only notification rows).
        supabase
          .from("messages")
          .select("id, pupil_id, body, created_at")
          .eq("coach_id", user.id)
          .eq("sender_role", "pupil")
          .is("read_at", null)
          .order("created_at", { ascending: false })
          .limit(50),
      ]).then(([a, b, c, d, e, f, g, h, i, j, k]) => [
        (a.data ?? []) as AwaitingLite[],
        (b.data ?? []) as BookingLite[],
        (c.data ?? []) as GoalsLite[],
        (d.data ?? []) as CreditLite[],
        (e.count ?? 0) as number,
        (f.data ?? []) as PracticeLite[],
        (g.data ?? []) as SwingLite[],
        (h.data ?? []) as CompletedLite[],
        (i.data ?? []) as DrillLite[],
        (j.data ?? []) as RoundLite[],
        (k.data ?? []) as UnreadMessageLite[],
      ])
    : [[], [], [], [], 0, [], [], [], [], [], []];

  const waitingByPupil = new Map<string, number>();
  for (const s of awaitingData) waitingByPupil.set(s.pupil_id, (waitingByPupil.get(s.pupil_id) ?? 0) + 1);
  const totalWaiting = awaitingData.length;
  const nextLesson = new Map<string, BookingLite>();
  for (const b of bookingsData) if (!nextLesson.has(b.pupil_id)) nextLesson.set(b.pupil_id, b);
  const goalsByPupil = new Map(goalsData.map((g) => [g.pupil_id, g]));
  // Package name only — Combine, practice and credit detail moved to
  // the pupil detail page (/coach/pupil/[id]).
  const packageByPupil = new Map<string, string>();
  for (const cr of creditsData) {
    if (!packageByPupil.has(cr.pupil_id)) packageByPupil.set(cr.pupil_id, cr.package_name);
  }
  // At-risk pupils — latest date per pupil wins (the reads above
  // are ordered newest first); no rows means "never". A round
  // counts as practice, so the latest round date can win too.
  const lastPractice = new Map<string, string>();
  for (const r of practiceData) if (!lastPractice.has(r.pupil_id)) lastPractice.set(r.pupil_id, r.log_date);
  for (const r of roundsData) {
    const cur = lastPractice.get(r.pupil_id);
    if (!cur || r.round_date > cur) lastPractice.set(r.pupil_id, r.round_date);
  }
  const lastSwing = new Map<string, string>();
  for (const s of swingsData) if (!lastSwing.has(s.pupil_id)) lastSwing.set(s.pupil_id, s.created_at);
  const lastCompletedLesson = new Map<string, string>();
  for (const b of completedData) if (!lastCompletedLesson.has(b.pupil_id)) lastCompletedLesson.set(b.pupil_id, b.lesson_date);
  // Last activity of any kind, for the "N days quiet" number: the
  // latest of the practice date (logs + rounds), the latest swing
  // upload and the latest completed lesson. See quietDays — drills
  // are excluded (no completion timestamp exists).
  const lastActivity = new Map<string, string>();
  const noteActivity = (pupilId: string, isoDay: string | null) => {
    if (!isoDay) return;
    const cur = lastActivity.get(pupilId);
    if (!cur || isoDay > cur) lastActivity.set(pupilId, isoDay);
  };
  for (const [pid, d] of lastPractice) noteActivity(pid, d);
  for (const [pid, at] of lastSwing) noteActivity(pid, bookingIsoDay(new Date(at)));
  for (const [pid, d] of lastCompletedLesson) noteActivity(pid, d);
  const atRisk = computeAtRisk(
    (pupils ?? []).map((p) => ({
      pupilId: p.id as string,
      joinedAt: (p.created_at ?? null) as string | null,
      lastPracticeDate: lastPractice.get(p.id as string) ?? null,
      lastSwingAt: lastSwing.get(p.id as string) ?? null,
      lastCompletedLessonDate: lastCompletedLesson.get(p.id as string) ?? null,
      hasUpcomingLesson: nextLesson.has(p.id as string),
    })),
  );
  const atRiskByPupil = new Map(atRisk.map((a) => [a.pupilId, a]));
  // Drills this week, per pupil — counted from the same
  // drill_assignments rows the practice page and pupil page read,
  // filtered to assignments created in the real current week
  // (Mon–Sun). The dashboard used to show no drill counts at all,
  // so a stale or misread card could never be reconciled with the
  // database; now the three surfaces share one source of truth.
  const mondayStr = mondayOfIso(todayStr);
  const drillsByPupil = new Map<string, { assigned: number; done: number }>();
  for (const a of drillsData) {
    if ((a.created_at ?? "").slice(0, 10) < mondayStr) continue;
    const cur = drillsByPupil.get(a.pupil_id) ?? { assigned: 0, done: 0 };
    cur.assigned += 1;
    if (a.completed) cur.done += 1;
    drillsByPupil.set(a.pupil_id, cur);
  }

  // The single next lesson across all pupils — the hero card. A
  // lesson still in progress counts (start + duration after now).
  const nextBooking = bookingsData.find((b) => {
    const [y, m, d] = b.lesson_date.split("-").map(Number);
    const [hh, mm] = b.start_time.split(":").map(Number);
    const end = new Date(y, m - 1, d, hh, mm).getTime() + (b.duration_mins ?? 60) * 60000;
    return end > now.getTime();
  });
  const lessonsToday = bookingsData.filter((b) => b.lesson_date === todayStr).length;
  const nextPupil = nextBooking
    ? ((pupils ?? []).find((p) => p.id === nextBooking.pupil_id) ?? null)
    : null;

  // Hero extras — the credit row behind the next lesson, and the
  // last lesson note for that pupil ("Last time: …"). Both reads
  // are error-tolerant: a failed read just drops that clause.
  let nextCredit: CreditLite | null = null;
  let lastNote: string | null = null;
  if (nextBooking) {
    if (nextBooking.package_credit_id != null) {
      const { data } = await supabase
        .from("package_credits")
        .select("id, pupil_id, package_name, lessons_total, lessons_used, expires_at")
        .eq("id", nextBooking.package_credit_id)
        .maybeSingle();
      nextCredit = (data as CreditLite | null) ?? null;
    }
    const { data: recentBookings } = await supabase
      .from("bookings")
      .select("id, lesson_date")
      .eq("pupil_id", nextBooking.pupil_id)
      .eq("status", "completed")
      .order("lesson_date", { ascending: false })
      .limit(5);
    const recentIds = (recentBookings ?? []).map((r) => r.id as number);
    if (recentIds.length > 0) {
      const { data: notes } = await supabase
        .from("lesson_notes")
        .select("booking_id, covered")
        .in("booking_id", recentIds)
        .neq("covered", "");
      const dateById = new Map(
        (recentBookings ?? []).map((r) => [r.id as number, r.lesson_date as string]),
      );
      const withDates = (notes ?? [])
        .map((n) => ({
          covered: (n.covered ?? "") as string,
          date: dateById.get(n.booking_id as number) ?? "",
        }))
        .filter((n) => n.covered.trim() !== "" && n.date !== "")
        .sort((a, b) => (a.date < b.date ? 1 : -1));
      lastNote = withDates[0]?.covered ?? null;
    }
  }

  // "N things need you today" — the next lesson, each pupil with an
  // unread message, and each gone-quiet pupil. Pending rewards live
  // as a badge on the Rewards row below instead.
  const unreadSenders = new Set(unreadMessages.map((m) => m.pupil_id)).size;
  const attentionCount = (nextBooking ? 1 : 0) + unreadSenders + atRisk.length;
  const unreadPreview = unreadMessages.slice(0, 3);

  // First-run checklist — whether the coach has set up. Diary
  // hours live in coach_availability (defaults apply with no rows,
  // so only a saved row counts as "set"); packages live in
  // lesson_packages, where shared defaults (coach_id null) exist
  // for everyone — the same list the settings page shows
  // (coach_id null OR the coach's own rows), so a coach happy with
  // the defaults counts as set. Both reads are error-tolerant: a
  // failed read leaves the step unticked rather than breaking the
  // page.
  const { data: availRows } = await supabase
    .from("coach_availability")
    .select("weekday")
    .eq("coach_id", user.id)
    .limit(1);
  const { data: packageRows } = await supabase
    .from("lesson_packages")
    .select("id")
    .or(`coach_id.is.null,coach_id.eq.${user.id}`)
    .limit(1);
  const diaryHoursSet = (availRows ?? []).length > 0;
  const packagesSet = (packageRows ?? []).length > 0;
  // "Welcome your first pupil" — any lesson that happened (or is
  // booked) counts, including one that was never marked done: the
  // future-booked and completed reads above both miss a past
  // lesson still sitting at status "booked".
  const { data: anyLessonRows } = await supabase
    .from("bookings")
    .select("id")
    .eq("coach_id", user.id)
    .neq("status", "cancelled")
    .limit(1);
  const hasFirstLesson = (anyLessonRows ?? []).length > 0;

  return (
    <div className="mx-auto w-full max-w-[600px] space-y-5 lg:max-w-5xl xl:max-w-6xl">
      {billing.state === "trial" ||
      billing.state === "grace" ||
      billing.state === "frozen" ? (
        <CoachBillingBanner access={billing} />
      ) : null}
      <section className="dash-frame">
        <header className="dash-frame-header">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="dash-eyebrow">Coach dashboard</p>
              <h1 className="dash-greeting">
                Good {partOfDay(now)}, {firstName(profile.full_name, profile.email)}
              </h1>
              <p className="dash-date">{dateLine(now)}</p>
              {profile.is_founder ? (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  Founder · free forever
                </span>
              ) : billing.state === "trial" ? (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  Free trial · {billing.daysLeft} day{billing.daysLeft === 1 ? "" : "s"} left
                </span>
              ) : billing.state === "grace" ? (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  Grace · {billing.daysLeft} day{billing.daysLeft === 1 ? "" : "s"} left
                </span>
              ) : billing.state === "frozen" ? (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  Read-only — subscribe to coach again
                </span>
              ) : billing.state === "active" ? (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  {coachSub?.cancel_at_period_end && coachSub.current_period_end
                    ? `Coach plan · cancels ${fmtDayYear(coachSub.current_period_end)}`
                    : `Coach plan · ${coachPriceLabel()}`}
                </span>
              ) : (
                <span className="mt-2 inline-block rounded-full border border-white/40 px-2 py-0.5 text-[11px] font-semibold text-white/90">
                  Free trial
                </span>
              )}
              {profile.partnership_logo_url || profile.logo_url ? (
                <div className="mt-3">
                  <PartnershipLockup coach={profile} size="card" />
                </div>
              ) : null}
            </div>
            <Link href="/coach/messages" className="dash-bell" aria-label="Messages">
              <BellIcon />
              {counts.unreadMessages > 0 ? (
                <span className="dash-bell-badge">{counts.unreadMessages}</span>
              ) : null}
            </Link>
          </div>
        </header>

        <div className="dash-frame-body">
          <div className="dash-needs">
            {attentionCount > 0 ? (
              <>
                <DashCount n={attentionCount} />
                <p>
                  <span className="dash-needs-title">
                    {attentionCount === 1 ? "1 thing needs you today" : `${attentionCount} things need you today`}
                  </span>{" "}
                  <span className="dash-needs-sub">— in the order they&apos;ll bite</span>
                </p>
              </>
            ) : (
              <p>
                <span className="dash-needs-title">Nothing needs you today</span>{" "}
                <span className="dash-needs-sub">— you&apos;re all caught up</span>
              </p>
            )}
          </div>

          <div className="lg:grid lg:grid-cols-2 lg:gap-5">
            <DashChecklist
              title="Getting started"
            steps={[
              {
                label: "Set your diary hours & packages",
                href: "/coach/settings#diary-hours",
                done: diaryHoursSet && packagesSet,
              },
              {
                label: "Share your invite code",
                href: "/coach#invite",
                done: (pupils?.length ?? 0) > 0,
              },
              {
                label: "Welcome your first pupil",
                href: "/coach/diary",
                done: hasFirstLesson,
              },
            ]}
          />

          {nextBooking ? (
            <article className="dash-hero">
              <p className="dash-hero-tag">Next lesson</p>
              <p className="dash-hero-time">
                {nextBooking.start_time}
                <span className="dash-hero-sub">
                  {lessonSub(nextBooking.lesson_date, nextBooking.start_time, nextBooking.duration_mins ?? 60, now)}
                </span>
              </p>
              <p className="dash-hero-title">
                <DashPin n={1} />
                <span>
                  {shortName(nextPupil?.full_name ?? null, nextPupil?.email ?? "")}
                  {nextBooking.note ? ` — ${nextBooking.note}` : ""}
                </span>
              </p>
              <p className="dash-hero-body">
                {[
                  nextCredit
                    ? nextCredit.package_name.toLowerCase().includes("single")
                      ? "Single lesson"
                      : "Package lesson"
                    : "Lesson",
                  nextCredit
                    ? `${Math.max(0, nextCredit.lessons_total - nextCredit.lessons_used - 1)} credit${Math.max(0, nextCredit.lessons_total - nextCredit.lessons_used - 1) === 1 ? "" : "s"} left after this one`
                    : null,
                  lastNote ? `Last time: ${lastNote}` : null,
                ]
                  .filter((s): s is string => s !== null)
                  .join(" · ")}
              </p>
              <div className="dash-hero-actions">
                <Link href="/coach/diary" className="dash-btn dash-btn-white">
                  Open in Diary
                </Link>
                <Link
                  href={`/coach/messages?pupil=${nextBooking.pupil_id}`}
                  className="dash-btn dash-btn-ghost"
                >
                  Message {firstName(nextPupil?.full_name ?? null, nextPupil?.email ?? "")}
                </Link>
              </div>
            </article>
          ) : (
            <div className="dash-card box-dark">
              <p className="dash-tag">Next lesson</p>
              <p className="dash-muted mt-1">No upcoming lessons — your diary is clear.</p>
              <Link href="/coach/diary" className="btn-gold mt-3">
                Open the diary
              </Link>
            </div>
          )}

          {unreadPreview.length > 0 ? (
            <section className="dash-card box-dark" aria-label="Unread messages">
              <p className="dash-tag">Unread messages · {counts.unreadMessages}</p>
              <div>
                {unreadPreview.map((m) => {
                  const pupil = (pupils ?? []).find((p) => p.id === m.pupil_id);
                  const name = pupil ? (pupil.full_name ?? pupil.email) : "Pupil";
                  return (
                    <Link
                      key={m.id}
                      href={`/coach/messages?pupil=${m.pupil_id}`}
                      className="dash-row"
                    >
                      <span className="dash-avatar" aria-hidden="true">
                        {initials(pupil?.full_name ?? null, pupil?.email ?? "")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[15px] font-semibold leading-5 text-[var(--ink)]">
                          <span className="truncate">{name}</span>
                          <span className="dash-dot" aria-label="Unread" />
                        </span>
                        <span className="block truncate text-sm leading-5 text-[var(--ink-2)]">
                          {m.body}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-[var(--ink-3)]">
                        {msgTime(m.created_at, now)}
                      </span>
                    </Link>
                  );
                })}
              </div>
              <Link href="/coach/messages" className="dash-btn dash-btn-outline mt-2 w-full">
                Open inbox
              </Link>
            </section>
          ) : null}

          {atRisk.length > 0 ? (
            <section className="dash-card box-dark dash-amber" id="at-risk" aria-label="Gone quiet">
              <p className="dash-tag">
                Gone quiet · {atRisk.length} pupil{atRisk.length === 1 ? "" : "s"}
              </p>
              <div>
                {atRisk.map((a) => {
                  const pupil = (pupils ?? []).find((pp) => pp.id === a.pupilId);
                  const name = pupil ? (pupil.full_name ?? pupil.email) : "Pupil";
                  const days = quietDays(lastActivity.get(a.pupilId) ?? null, pupilJoined.get(a.pupilId) ?? null, now);
                  return (
                    <div key={a.pupilId} className="dash-row">
                      <span className="dash-avatar" aria-hidden="true">
                        {initials(pupil?.full_name ?? null, pupil?.email ?? "")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold leading-5 text-[var(--ink)]">
                          <span className="truncate">{name}</span>
                          <span className="dash-quiet-pill">
                            {days} day{days === 1 ? "" : "s"} quiet
                          </span>
                        </span>
                        <span className="dash-muted block">
                          {a.reasons.map((r) => r.text).join(" · ")}
                        </span>
                      </span>
                      <Link
                        href={`/coach/messages?pupil=${a.pupilId}`}
                        className="dash-btn dash-btn-outline shrink-0 px-3 py-1.5 min-h-0 text-[13px]"
                      >
                        Nudge →
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
          </div>

          <div>
            <p className="dash-else-heading">Everything else</p>
            <nav className="dash-list" aria-label="Coach sections">
              <DashListRow
                href="/coach/diary"
                label="Diary"
                badge={lessonsToday === 1 ? "1 lesson today" : `${lessonsToday} lessons today`}
              />
              <DashListRow
                href="/coach/swings"
                label="Swings"
                badge={totalWaiting > 0 ? `${totalWaiting} waiting` : undefined}
              />
              <DashListRow
                href="/coach#pupils"
                label="My pupils"
                badge={String(pupils?.length ?? 0)}
              />
              <DashListRow href="/coach/practice" label="Practice & Drills" />
              <DashListRow href="/coach/test-area" label="Test Centre & Performance" />
              <DashListRow
                href="/coach/messages"
                label="Messages"
                badge={counts.unreadMessages > 0 ? String(counts.unreadMessages) : undefined}
              />
              <DashListRow
                href="/coach/inbox"
                label="Inbox"
                badge={counts.unreadNotifications > 0 ? String(counts.unreadNotifications) : undefined}
              />
              <DashListRow
                href="/coach/rewards"
                label="Rewards & leaderboard"
                badge={pendingRewardsCount > 0 ? `${pendingRewardsCount} to approve` : undefined}
              />
              <DashListRow href="/coach/settings" label="Settings" />
              {profile.is_founder ? (
                <DashListRow
                  href="/owner"
                  label="Owner dashboard"
                  badge="Founders only"
                />
              ) : null}
            </nav>
          </div>

          <div className="dash-card box-dark" id="invite">
            <p className="dash-tag text-gold">Invite pupils</p>
            <p className="dash-muted mt-1">
              Share your invite code with a pupil. They sign up, enter the code,
              and join your group — they only ever see you as their coach.
            </p>
            {profile.invite_code ? (
              <p className="mt-2 rounded-xl bg-[var(--surface-2)] px-4 py-3 text-center text-lg font-bold tracking-widest text-[var(--gold)]">
                {profile.invite_code}
              </p>
            ) : (
              <div className="mt-2">
                <InviteCodeForm appUrl={publicAppUrl()} />
              </div>
            )}
            <p className="mt-2 break-all text-xs text-[var(--gold)]">
              Invite link:{" "}
              {profile.invite_code
                ? inviteLink(profile.invite_code)
                : "Create your invite code to see the link."}
            </p>
          </div>
        </div>
      </section>

      <PushEnablePrompt role="coach" userId={user.id} />

      <SettingsSection
        title={`Your pupils (${pupils?.length ?? 0})`}
        id="pupils"
        defaultOpen
      >
        {!pupils?.length ? (
          <EmptyState
            title="No pupils yet"
            ctaHref="/coach#invite"
            ctaLabel="Share your invite code"
          >
            Share your invite code above — they&apos;ll appear here once they join.
          </EmptyState>
        ) : (
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
            {pupils.map((p) => {
              const gifted = (p as { paid_gifted?: boolean | null }).paid_gifted === true;
              const paid = p.pupil_tier === "paid";
              const waiting = waitingByPupil.get(p.id) ?? 0;
              const next = nextLesson.get(p.id);
              const goals = goalsByPupil.get(p.id);
              const packageName = packageByPupil.get(p.id);
              const drillCount = drillsByPupil.get(p.id);
              // Sub-line: handicap range when set, then the package —
              // no stray "—" separator when there is no handicap.
              const subLine = [
                goals && goals.current_handicap != null && goals.goal_handicap != null
                  ? `${fmtHcp(goals.current_handicap)} → ${fmtHcp(goals.goal_handicap)}`
                  : null,
                packageName ?? "No package",
              ]
                .filter((s): s is string => s !== null)
                .join(" · ");
              return (
                <PupilRow
                  key={p.id}
                  header={
                    <span className="flex items-center gap-3">
                      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0d9488] text-sm font-bold text-white ring-2 ring-white shadow">
                        {initialsOf(p)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900">{p.full_name ?? p.email}</span>
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          <span className={`pill ${paid ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                            ★ {paid ? (gifted ? "Paid · gifted" : "Paid") : "Free"}
                          </span>
                          {atRiskByPupil.has(p.id) ? (
                            <span className="pill bg-amber-100 text-amber-800">⚠ At risk</span>
                          ) : null}
                          {waiting > 0 ? (
                            <span className="pill bg-amber-100 text-amber-800">
                              {waiting} swing{waiting > 1 ? "s" : ""} waiting
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </span>
                  }
                >
                  {/* Collapsed, a pupil is just the row above. The
                      detail below only shows on tap: handicap and
                      package, drills, focus, next lesson. Combine,
                      practice and credits live on the pupil detail
                      page (/coach/pupil/[id]). */}
                  <p className="text-xs text-slate-500">{subLine}</p>
                  {drillCount && drillCount.assigned > 0 ? (
                    <p className="mt-1 text-xs text-slate-500">
                      {drillCount.assigned} drill{drillCount.assigned === 1 ? "" : "s"} assigned ·{" "}
                      {drillCount.done} done · {drillCount.assigned - drillCount.done} to do
                    </p>
                  ) : null}
                  {goals?.focus ? (
                    <p className="mt-3 text-sm leading-6 text-slate-600">{goals.focus}</p>
                  ) : null}
                  {next ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="pill bg-sky-100 text-sky-800">
                        Next: {fmtDay(next.lesson_date)}, {next.start_time}
                      </span>
                    </div>
                  ) : null}
                  <Link href={`/coach/pupil/${p.id}`} className="mt-3 inline-block text-sm font-semibold text-masters-700 underline">
                    View profile →
                  </Link>
                  <div className="mt-3">
                    <GiftButtons
                      pupilId={p.id}
                      pupilName={p.full_name ?? p.email}
                      gifted={gifted}
                      isPaid={paid}
                    />
                  </div>
                </PupilRow>
              );
            })}
          </div>
        )}
      </SettingsSection>

      <form action={signOut}>
        <SubmitButton
          className="text-sm font-semibold text-slate-500 underline underline-offset-2 hover:text-masters-700"
          pendingLabel="Signing out…"
        >
          Sign out
        </SubmitButton>
      </form>
    </div>
  );
}
