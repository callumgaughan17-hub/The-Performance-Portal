export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import InviteCodeForm from "@/app/coach/invite-code-form";
import { getUnreadCounts } from "@/lib/messages";
import { PRICING } from "@/lib/pricing";
import { GiftButtons } from "@/app/coach/gift-buttons";
import { fmtDay, creditUsable, isoDay as bookingIsoDay } from "@/lib/booking";
import { practiceStreak, isoDay as practiceIsoDay } from "@/lib/practice";
import { fmtHcp } from "@/lib/combine";
import SectionHeading from "@/app/section-heading";
import EmptyState from "@/app/empty-state";

/** Slim row shapes for the dashboard's batched status reads. */
type CombineLite = { pupil_id: string; total_score: number; test_date: string };
type AwaitingLite = { pupil_id: string };
type BookingLite = { pupil_id: string; lesson_date: string; start_time: string; note: string };
type LogLite = { id: number; pupil_id: string; log_date: string };
type GoalsLite = { pupil_id: string; current_handicap: number | null; goal_handicap: number | null; focus: string };
type CreditLite = { pupil_id: string; package_name: string; lessons_total: number; lessons_used: number; expires_at: string | null };

function initialsOf(p: { full_name: string | null; email: string }): string {
  const name = (p.full_name ?? "").trim();
  const parts = name ? name.split(/\s+/) : [p.email.split("@")[0]];
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** "2026-02-28T…" -> "28 Feb 2027" (en-GB). */
function fmtExpiry(s: string | null | undefined): string {
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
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
  const pupilNames = new Map(
    (pupils ?? []).map((p) => [p.id as string, (p.full_name ?? p.email) as string]),
  );
  const todayStr = bookingIsoDay(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowStr = bookingIsoDay(tomorrowDate);
  const [combinesData, awaitingData, bookingsData, logsData, goalsData, creditsData, pendingRewardsCount]: [
    CombineLite[],
    AwaitingLite[],
    BookingLite[],
    LogLite[],
    GoalsLite[],
    CreditLite[],
    number,
  ] = pupilIds.length
    ? await Promise.all([
        supabase
          .from("combines")
          .select("pupil_id, total_score, test_date")
          .in("pupil_id", pupilIds)
          .order("test_date", { ascending: false }),
        supabase.from("swings").select("pupil_id").eq("coach_id", user.id).eq("status", "awaiting"),
        supabase
          .from("bookings")
          .select("pupil_id, lesson_date, start_time, note")
          .eq("coach_id", user.id)
          .eq("status", "booked")
          .gte("lesson_date", todayStr)
          .order("lesson_date", { ascending: true })
          .order("start_time", { ascending: true }),
        supabase
          .from("practice_logs")
          .select("id, pupil_id, log_date")
          .in("pupil_id", pupilIds)
          .gte("log_date", practiceIsoDay(-30)),
        supabase
          .from("targets_goals")
          .select("pupil_id, current_handicap, goal_handicap, focus")
          .in("pupil_id", pupilIds),
        supabase
          .from("package_credits")
          .select("pupil_id, package_name, lessons_total, lessons_used, expires_at")
          .in("pupil_id", pupilIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("rewards")
          .select("id", { count: "exact", head: true })
          .eq("coach_id", user.id)
          .eq("status", "pending"),
      ]).then(([a, b, c, d, e, f, g]) => [
        (a.data ?? []) as CombineLite[],
        (b.data ?? []) as AwaitingLite[],
        (c.data ?? []) as BookingLite[],
        (d.data ?? []) as LogLite[],
        (e.data ?? []) as GoalsLite[],
        (f.data ?? []) as CreditLite[],
        (g.count ?? 0) as number,
      ])
    : [[], [], [], [], [], [], 0];

  const latestCombine = new Map<string, CombineLite>();
  for (const c of combinesData) if (!latestCombine.has(c.pupil_id)) latestCombine.set(c.pupil_id, c);
  const waitingByPupil = new Map<string, number>();
  for (const s of awaitingData) waitingByPupil.set(s.pupil_id, (waitingByPupil.get(s.pupil_id) ?? 0) + 1);
  const totalWaiting = awaitingData.length;
  const nextLesson = new Map<string, BookingLite>();
  for (const b of bookingsData) if (!nextLesson.has(b.pupil_id)) nextLesson.set(b.pupil_id, b);
  const tomorrowLessons = bookingsData.filter((b) => b.lesson_date === tomorrowStr);
  const logsByPupil = new Map<string, LogLite[]>();
  for (const l of logsData) {
    const arr = logsByPupil.get(l.pupil_id) ?? [];
    arr.push(l);
    logsByPupil.set(l.pupil_id, arr);
  }
  const goalsByPupil = new Map(goalsData.map((g) => [g.pupil_id, g]));
  const creditByPupil = new Map<string, CreditLite>();
  const packageByPupil = new Map<string, string>();
  for (const cr of creditsData) {
    if (!packageByPupil.has(cr.pupil_id)) packageByPupil.set(cr.pupil_id, cr.package_name);
    if (!creditByPupil.has(cr.pupil_id) && creditUsable(cr)) creditByPupil.set(cr.pupil_id, cr);
  }
  const needsAttention =
    tomorrowLessons.length > 0 || pendingRewardsCount > 0 || counts.unreadNotifications > 0;

  // "This week at a glance" — all from the reads above, no new queries.
  const weekEndDate = new Date();
  weekEndDate.setDate(weekEndDate.getDate() + 7);
  const weekEndStr = bookingIsoDay(weekEndDate);
  const lessonsThisWeek = bookingsData.filter((b) => b.lesson_date <= weekEndStr).length;
  const glanceStats = [
    { label: "Pupils", value: pupils?.length ?? 0 },
    { label: "Swings waiting", value: totalWaiting },
    { label: "Lessons this week", value: lessonsThisWeek },
    { label: "Lessons tomorrow", value: tomorrowLessons.length },
  ];

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-masters-800">
              Coach — {profile.full_name ?? profile.email}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{profile.email}</p>
          </div>
          {profile.is_founder ? (
            <span className="badge badge-founder shrink-0 whitespace-nowrap">Founder · free forever</span>
          ) : (
            <span className="badge badge-free shrink-0 whitespace-nowrap">Beta · free</span>
          )}
        </div>
        <form action={signOut} className="mt-4">
          <SubmitButton className="btn-secondary" pendingLabel="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </section>

      <section aria-label="Swings waiting for feedback" className="hero-panel relative overflow-hidden rounded-2xl p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-bold tracking-wide text-gold-bright">COACH INBOX</p>
            <p className="font-display mt-1 text-6xl leading-none text-white drop-shadow">{totalWaiting}</p>
            <p className="mt-2 text-sm leading-6 text-white/85">
              {totalWaiting === 0
                ? "No swings waiting for your feedback."
                : totalWaiting === 1
                  ? "swing is waiting for your feedback."
                  : "swings are waiting for your feedback."}
            </p>
          </div>
          <Image
            src="/tpp-logo.png"
            alt="The Performance Portal logo"
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 rounded-full ring-2 ring-azalea-400"
          />
        </div>
        {totalWaiting > 0 ? (
          <Link href="/coach/swings" className="btn-gold mt-4">
            Review swings →
          </Link>
        ) : null}
      </section>

      <section aria-label="This week at a glance" className="grid grid-cols-4 gap-2">
        {glanceStats.map((s) => (
          <div key={s.label} className="card p-3 text-center">
            <p className="font-display text-2xl font-bold leading-8 text-masters-800">{s.value}</p>
            <p className="text-[11px] font-semibold leading-4 text-slate-500">{s.label}</p>
          </div>
        ))}
      </section>

      {needsAttention ? (
        <div className="space-y-3">
          <SectionHeading>Needs your attention</SectionHeading>
          <div className="space-y-2">
            {pendingRewardsCount > 0 ? (
              <Link href="/coach/rewards" className="block rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ★ <span className="font-semibold">{pendingRewardsCount} reward{pendingRewardsCount === 1 ? "" : "s"} waiting for approval</span> — a pupil has earned a goal, practice or referral reward →
              </Link>
            ) : null}
            {tomorrowLessons.map((b, i) => (
              <p key={`${b.pupil_id}-${b.lesson_date}-${b.start_time}-${i}`} className="rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ▦ <span className="font-semibold">Lesson tomorrow:</span>{" "}
                {pupilNames.get(b.pupil_id) ?? "Pupil"} at {b.start_time}
                {b.note ? ` — ${b.note}` : ""}
              </p>
            ))}
            {counts.unreadNotifications > 0 ? (
              <Link href="/coach/inbox" className="block rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ✉ <span className="font-semibold">{counts.unreadNotifications} unread</span> in your inbox — bookings, payments and pupil messages →
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <nav className="grid grid-cols-2 gap-2" aria-label="Coach sections">
        <a href="/coach/swings" className="card border-green-200 bg-green-100 p-3 text-center text-sm font-semibold text-green-800">
          Swings
        </a>
        <a href="/coach/drills" className="card border-amber-200 bg-amber-100 p-3 text-center text-sm font-semibold text-amber-800">
          Drills
        </a>
        <a href="/coach/combine" className="card border-sky-200 bg-sky-100 p-3 text-center text-sm font-semibold text-sky-800">
          Combine
        </a>
        <a href="/coach/practice" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Practice
        </a>
        <a href="/coach/bookings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Bookings
        </a>
        <a href="/coach/messages" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Messages
          {counts.unreadMessages > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadMessages}
            </span>
          ) : null}
        </a>
        <a href="/coach/inbox" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Inbox
          {counts.unreadNotifications > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadNotifications}
            </span>
          ) : null}
        </a>
        <a href="/coach/rewards" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Rewards
        </a>
        <a href="/coach/leaderboard" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Leaderboard
        </a>
        <a href="/coach/settings" className="card p-3 text-center text-sm font-semibold text-masters-700">
          Settings
        </a>
      </nav>

      <section className="card space-y-3" id="invite">
        <SectionHeading>Invite pupils</SectionHeading>
        <p className="text-sm text-slate-600">
          Share your invite code with a pupil. They sign up, enter the code,
          and join your group — they only ever see you as their coach.
        </p>
        {profile.invite_code ? (
          <p className="rounded-xl bg-masters-50 px-4 py-3 text-center text-lg font-bold tracking-widest text-masters-700">
            {profile.invite_code}
          </p>
        ) : (
          <InviteCodeForm
            appUrl={process.env.NEXT_PUBLIC_APP_URL ?? "your-app-url"}
          />
        )}
        <p className="text-xs text-slate-500">
          Invite link (once deployed): {process.env.NEXT_PUBLIC_APP_URL ?? "your-app-url"}/join
          {profile.invite_code ? `?code=${profile.invite_code}` : ""}
        </p>
      </section>

      <div className="space-y-3">
        <SectionHeading>Your pupils ({pupils?.length ?? 0})</SectionHeading>
        {!pupils?.length ? (
          <EmptyState
            title="No pupils yet"
            ctaHref="/coach#invite"
            ctaLabel="Share your invite code"
          >
            Share your invite code above — they&apos;ll appear here once they join.
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {pupils.map((p) => {
              const gifted = (p as { paid_gifted?: boolean | null }).paid_gifted === true;
              const paid = p.pupil_tier === "paid";
              const combine = latestCombine.get(p.id);
              const waiting = waitingByPupil.get(p.id) ?? 0;
              const next = nextLesson.get(p.id);
              const pLogs = logsByPupil.get(p.id) ?? [];
              const streak = practiceStreak(pLogs);
              const practisedThisWeek = pLogs.some((l) => l.log_date >= practiceIsoDay(-6));
              const goals = goalsByPupil.get(p.id);
              const credit = creditByPupil.get(p.id);
              const packageName = packageByPupil.get(p.id);
              return (
                <div key={p.id} className="card">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0d9488] text-sm font-bold text-white ring-2 ring-white shadow">
                      {initialsOf(p)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{p.full_name ?? p.email}</p>
                      <p className="text-xs text-slate-500">
                        {goals && goals.current_handicap != null && goals.goal_handicap != null
                          ? `${fmtHcp(goals.current_handicap)} → ${fmtHcp(goals.goal_handicap)}`
                          : "—"}{" "}
                        · {packageName ?? "No package"}
                      </p>
                    </div>
                  </div>
                  {goals?.focus ? (
                    <p className="mt-3 text-sm leading-6 text-slate-600">{goals.focus}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className={`pill ${paid ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                      ★ {paid ? (gifted ? "Paid · gifted" : "Paid") : "Free"}
                    </span>
                    {combine ? (
                      <span className="pill bg-green-100 text-green-800">Combine {combine.total_score}</span>
                    ) : (
                      <span className="pill bg-slate-100 text-slate-500">No Combine yet</span>
                    )}
                    {waiting > 0 ? (
                      <span className="pill bg-amber-100 text-amber-800">
                        {waiting} swing{waiting > 1 ? "s" : ""} waiting
                      </span>
                    ) : null}
                    {next ? (
                      <span className="pill bg-sky-100 text-sky-800">
                        Next: {fmtDay(next.lesson_date)}, {next.start_time}
                      </span>
                    ) : null}
                    {streak > 1 ? (
                      <span className="pill bg-amber-100 text-amber-800">🔥 {streak}-day practice streak</span>
                    ) : practisedThisWeek ? (
                      <span className="pill bg-green-100 text-green-800">Practised this week</span>
                    ) : (
                      <span className="pill bg-red-100 text-red-800">No practice this week</span>
                    )}
                    {credit?.expires_at ? (
                      <span className="pill bg-masters-50 text-slate-500">
                        Credits run out {fmtExpiry(credit.expires_at)}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-3">
                    <GiftButtons
                      pupilId={p.id}
                      pupilName={p.full_name ?? p.email}
                      gifted={gifted}
                      isPaid={paid}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <section className="card">
        <SectionHeading>Stage 9 — what&apos;s here, what&apos;s next</SectionHeading>
        <p className="mt-1 text-sm text-slate-600">
          Stage 9 is live: pupil tiers go live — Paid is £12/month,
          paid by the pupil through Stripe (test mode only, so no real
          money moves), with 3 video check-ins between lessons, the
          full drill library, full Combine history, messaging,
          practice streaks and rounds, video tools and full Rewards.
          You can also gift Paid free to a pupil from the list above
          (take it back any time). Stage 8 stays: the Most Improved
          leaderboard — one board per coach, ranked only by how much
          each pupil improved their Combine score in a calendar month,
          never by the highest score. At the end of a month you confirm
          the winner — the most improved pupil on the Paid plan — and
          they get a 10% off next-package voucher in Rewards (pending
          for you to approve). Free pupils can top the board but the
          voucher goes to the most improved Paid pupil. Stage 7 stays:
          Rewards — goal discounts (15% off when a pupil reaches
          their goal handicap), a free coffee when a pupil ticks
          off every drill set for the week, and referral rewards (10%
          off when a referred player joins). Vouchers land as pending
          for you to approve in Rewards, then you mark them used when
          the pupil redeems the code. Stage 6 stays: practice logging
          with streaks, and on-course rounds — score vs par, greens,
          fairways, putts and Strokes Gained-style putting, per pupil.
          Stage 5 stays: video tools on swings — draw on a video,
          slow motion, side-by-side comparison, and uploads
          compressed in the browser with a 25 MB server-side check.
          Stage 4 stays: coach–pupil messaging (one private thread
          per pupil), an Inbox for booking, payment, lesson, feedback
          and drill notifications, and email reminders — lesson
          tomorrow, feedback ready, drill due — sent by email when
          Resend is set up, in-app if not. Stage 3 stays: lesson
          booking, package credits, Stripe payments in test mode only,
          and receipts. Still to come: testing, fixes and polish
          (Stage 10).
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Pricing: Paid is £{PRICING.pupil.paid.priceMonthlyPence / 100}/month, paid by the pupil
          through Stripe test mode — no real money moves yet. Gift
          Paid free to beta pupils from the list above.
          Lesson packages are paid by Stripe test mode only.
        </p>
      </section>
    </div>
  );
}
