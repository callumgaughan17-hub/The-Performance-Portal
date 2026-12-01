export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import { getUnreadCounts } from "@/lib/messages";
import { PRICING } from "@/lib/pricing";
import { isTrialActive, trialDaysLeft } from "@/lib/tiers";
import { getPlanView } from "@/app/actions-stage9";
import { fmtDay, isoDay } from "@/lib/booking";
import SectionHeading from "@/app/section-heading";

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

  const coach = profile.coach_id
    ? await supabase
        .from("profiles")
        .select("full_name, email")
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
  // week's drill progress. Reads only, no writes.
  const { data: latestCombine } = await supabase
    .from("combines")
    .select("total_score, test_date")
    .eq("pupil_id", user.id)
    .order("test_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("completed")
    .eq("pupil_id", user.id);
  const drillRows = assignments ?? [];
  const drillsDone = drillRows.filter((a) => a.completed).length;

  // "This week at a glance" — next lesson (error-tolerant: a failed
  // read just shows "no lesson booked") and this week's drills.
  const todayStr = isoDay(new Date());
  const { data: nextLessonRows } = await supabase
    .from("bookings")
    .select("lesson_date, start_time")
    .eq("pupil_id", user.id)
    .eq("status", "booked")
    .gte("lesson_date", todayStr)
    .order("lesson_date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(1);
  const nextLesson = (nextLessonRows ?? [])[0] as
    | { lesson_date: string; start_time: string }
    | undefined;
  const daysUntilLesson = nextLesson
    ? Math.round(
        (new Date(`${nextLesson.lesson_date}T00:00:00`).getTime() -
          new Date(`${todayStr}T00:00:00`).getTime()) /
          86400000,
      )
    : null;

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-masters-800">
              Hi, {profile.full_name ?? "pupil"}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{profile.email}</p>
          </div>
          <span className={`badge shrink-0 whitespace-nowrap ${isPaid ? "badge-paid" : "badge-free"}`}>
            {isPaid
              ? trial
                ? "Paid — free trial"
                : "Paid — £12/month"
              : "Free"}
          </span>
        </div>
        <form action={signOut} className="mt-4">
          <SubmitButton className="btn-secondary" pendingLabel="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </section>

      {trial ? (
        <section className="rounded-xl border border-gold-bright bg-gold-soft px-3 py-2 text-sm text-slate-700">
          <strong>Free trial of Paid</strong> — ends{" "}
          {trial.current_period_end?.slice(0, 10)}
          {trialDays <= 3
            ? ` (in ${trialDays} day${trialDays === 1 ? "" : "s"}) — upgrade to keep it`
            : ` (${trialDays} days left)`}
          .{" "}
          <Link href="/pupil/plan" className="font-semibold text-masters-700 underline">
            View your plan →
          </Link>
        </section>
      ) : null}

      <section aria-label="This week at a glance" className="grid grid-cols-2 gap-2">
        <div className="card p-3 text-center">
          <p className="font-display text-lg font-bold leading-7 text-masters-800">
            {nextLesson
              ? `${fmtDay(nextLesson.lesson_date)}, ${nextLesson.start_time}`
              : "No lesson booked"}
          </p>
          {nextLesson && daysUntilLesson !== null ? (
            <p className="text-[11px] font-semibold leading-4 text-slate-500">
              Next lesson ·{" "}
              {daysUntilLesson <= 0
                ? "today"
                : daysUntilLesson === 1
                  ? "tomorrow"
                  : `in ${daysUntilLesson} days`}
            </p>
          ) : (
            <Link href="/pupil/bookings" className="text-[11px] font-semibold leading-4 text-masters-700 underline">
              Book a lesson →
            </Link>
          )}
        </div>
        <div className="card p-3 text-center">
          <p className="font-display text-lg font-bold leading-7 text-masters-800">
            {drillRows.length > 0 ? `${drillsDone} of ${drillRows.length}` : "No drills set"}
          </p>
          <p className="text-[11px] font-semibold leading-4 text-slate-500">Drills done this week</p>
        </div>
      </section>

      <nav className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4" aria-label="Pupil sections">
        <Link href="/pupil/swings" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Swings
        </Link>
        <Link href="/pupil/drills" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Drills
        </Link>
        <Link href="/pupil/test-area" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Test Area
        </Link>
        <Link href="/pupil/performance" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Performance
        </Link>
        <Link href="/pupil/practice" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Practice
        </Link>
        <Link href="/pupil/bookings" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Bookings
        </Link>
        <Link href="/pupil/messages" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Messages
          {counts.unreadMessages > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadMessages}
            </span>
          ) : null}
        </Link>
        <Link href="/pupil/inbox" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Inbox
          {counts.unreadNotifications > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadNotifications}
            </span>
          ) : null}
        </Link>
        <Link href="/pupil/rewards" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Rewards
        </Link>
        <Link href="/pupil/leaderboard" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Leaderboard
        </Link>
        <Link href="/pupil/profile" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Profile
        </Link>
      </nav>

      <section className="card space-y-3">
        <SectionHeading>Your coach</SectionHeading>
        {coach ? (
          <p className="text-sm text-slate-600">
            <strong>{coach.full_name ?? coach.email}</strong>
            <br />
            <span className="text-slate-500">{coach.email}</span>
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              You haven&apos;t joined a coach yet. Ask your coach for their
              invite code, then join them.
            </p>
            <Link href="/join" className="btn-primary">Join my coach</Link>
          </>
        )}
      </section>

      <section className="card space-y-3">
        <SectionHeading>Your plan</SectionHeading>
        <p className="text-sm text-slate-600">
          {isPaid
            ? plan?.gifted
              ? `Paid — gifted by your coach, free to you. 3 video check-ins between each lesson (${plan.checkinsUsed} of ${plan.checkinLimit} used since your last booked lesson), full drills, full Combine history, messaging, practice and Rewards.`
              : `Paid — ${PRICING.pupil.paid.priceMonthlyPence / 100}/month. 3 video check-ins between each lesson (${plan ? `${plan.checkinsUsed} of ${plan.checkinLimit} used since your last booked lesson` : "check-ins reset after each lesson"}), full drills, full Combine history, messaging, practice and Rewards.`
            : `Free — lesson swings only, 5 basic drills, latest Combine score only. Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month) unlocks 3 video check-ins between lessons, the full drill library, full Combine history, messaging, practice streaks and rounds, video tools and full Rewards.`}
        </p>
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
        <Link href="/pupil/plan" className="btn-gold w-full">
          {isPaid ? "Manage your plan" : `See your plan — upgrade to Paid (£${PRICING.pupil.paid.priceMonthlyPence / 100}/month)`}
        </Link>
      </section>

      <section className="card">
        <SectionHeading>Stage 9 — what&apos;s here, what&apos;s next</SectionHeading>
        <p className="mt-1 text-sm text-slate-600">
          Stage 9 is live: pupil tiers go live — Paid is £12/month,
          paid by you through Stripe (test mode only, so no real money
          moves), with 3 video check-ins between lessons, the full
          drill library, full Combine history, messaging, practice
          streaks and rounds, video tools and full Rewards. Your coach
          can also gift you Paid free. Stage 8 stays: the Most
          Improved leaderboard — your coach&apos;s group ranked by who
          improved their Combine score most in a calendar month, never
          by the highest score. The monthly winner — the most improved
          pupil on the Paid plan — gets 10% off their next package,
          issued through Rewards. Free pupils can top the board but
          the voucher goes to the most improved Paid pupil. Stage 7
          stays: Rewards — earn 15% off your next package by reaching
          your goal handicap, a free coffee for ticking off every drill
          set for the week, and 10% off for every player you refer who
          joins. Your coach approves each voucher in Rewards, then you
          show the code to use it. Stage 6 stays: log practice
          sessions (reps, score, how it felt) with streaks, and log
          on-course rounds — score vs par, greens, fairways, putts and
          Strokes Gained-style putting. Stage 5 stays: video tools on
          your swings — draw on a video, slow motion and side-by-side
          comparison. Stage 4 stays: message your coach, and check
          your Inbox for lesson, feedback, drill and payment
          notifications. Stage 3 stays: book lessons, buy lesson
          packages (Stripe test mode only — no real money moves), and
          see your credits and receipts. Still to come: testing,
          fixes and polish (Stage 10).
        </p>
      </section>
    </div>
  );
}
