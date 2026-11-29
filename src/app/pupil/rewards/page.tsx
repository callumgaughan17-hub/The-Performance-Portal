export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { getOrCreateReferralCode } from "@/app/actions-stage7";
import RewardCard from "@/app/reward-card";
import ReferralCodeCopy from "@/app/referral-code-copy";
import RecordReferralForm from "@/app/record-referral-form";
import {
  fmtHcp,
  getPupilReferralsSafe,
  getPupilRewardsSafe,
  isRewardExpired,
} from "@/lib/rewards";
import { PRICING } from "@/lib/pricing";

/** Pupil Rewards — their vouchers, referral code, and progress
 * towards the next reward. Ported from the Muse prototype's
 * RewardsHub (pupil side): same "How you earn" cards, same
 * progress panels, same Ready to use / Used & past lists.
 * Error-tolerant: if schema-stage7.sql has not been run yet the
 * lists are empty and a setup note shows instead of breaking. */
export default async function PupilRewardsPage() {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/rewards");

  const pupil = session.profile;
  const isPaid = pupil.pupil_tier === "paid";

  const codeResult = await getOrCreateReferralCode();
  const referralCode = codeResult.ok ? codeResult.code ?? null : null;

  const supabase = createClient();
  const rewards = await getPupilRewardsSafe(supabase, pupil.id);
  const referrals = await getPupilReferralsSafe(supabase, pupil.id);
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("completed")
    .eq("pupil_id", pupil.id)
    .eq("week_label", "This week");
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("current_handicap, goal_handicap, target_date")
    .eq("pupil_id", pupil.id)
    .single();

  const available = rewards.filter((r) => r.status === "available" && !isRewardExpired(r));
  const pending = rewards.filter((r) => r.status === "pending" && !isRewardExpired(r));
  const usedOrExpired = rewards.filter((r) => r.status === "used" || isRewardExpired(r));
  const weekAssignments = assignments ?? [];
  const weekDone = weekAssignments.filter((a) => a.completed).length;
  const weekPct =
    weekAssignments.length > 0 ? Math.round((weekDone / weekAssignments.length) * 100) : 0;
  const currentHcp =
    goals?.current_handicap != null ? Number(goals.current_handicap) : null;
  const goalHcp = goals?.goal_handicap != null ? Number(goals.goal_handicap) : null;
  const shotsToFind = currentHcp != null && goalHcp != null ? currentHcp - goalHcp : null;
  const joinedCount = referrals.filter((r) => r.status === "confirmed").length;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Rewards</h1>
          <p className="text-sm text-slate-500">
            Vouchers you have earned, and how to earn the next one.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {!referralCode ? (
        <section className="card">
          <p className="text-sm text-slate-600">
            Rewards are not set up yet — ask your coach to run the Stage 7
            database update (supabase/schema-stage7.sql). Your drills,
            goals and referrals still work as normal.
          </p>
        </section>
      ) : null}

      <section className="card bg-masters-700 text-white">
        <p className="text-sm font-bold tracking-wide text-white/85">REWARDS</p>
        <p className="font-display mt-1 text-5xl leading-none">{available.length}</p>
        <p className="mt-2 text-sm leading-6 text-white/90">
          {available.length === 1 ? "reward is" : "rewards are"} ready to use.
          {pending.length > 0
            ? ` ${pending.length} more earned and waiting for your coach to approve.`
            : ""}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-masters-800">How you earn</h2>
        {!isPaid ? (
          <p className="rounded-xl border border-yellow-500 bg-white px-3.5 py-3 text-sm leading-6 text-slate-700">
            You&apos;re on the <span className="font-semibold">Free plan</span> — referrals
            still earn you 10% off. The goal discount, the weekly free coffee and the Most
            Improved voucher are Paid rewards (£{PRICING.pupil.paid.priceMonthlyPence / 100}
            /month) — see your plan on your dashboard to upgrade.
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="card">
            <p className="text-lg" aria-hidden>★</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Hit your goal{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              Reach your goal handicap in Targets &amp; Goals and get 15% off your next package.
            </p>
          </div>
          <div className="card">
            <p className="text-lg" aria-hidden>✓</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Finish the week&apos;s drills{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              Tick off every drill set for the week and a free coffee voucher is yours.
            </p>
          </div>
          <div className="card">
            <p className="text-lg" aria-hidden>⚑</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">Refer a player</p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              When someone you refer joins, you get 10% off your next package — on Free and
              Paid alike.
            </p>
          </div>
          <div className="card">
            <p className="text-lg" aria-hidden>🏆</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Top the Most Improved board{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              Post the biggest Combine improvement in your coach&apos;s group in a calendar
              month and win 10% off your next package. Free pupils can view the board but
              can&apos;t win the voucher.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-masters-800">Your progress</h2>
        <div className="card">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-800">This week&apos;s drills</p>
            <p className="text-sm font-medium text-slate-500">
              {weekAssignments.length > 0
                ? `${weekDone} of ${weekAssignments.length} done`
                : "None set yet"}
            </p>
          </div>
          <div
            className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuenow={weekDone}
            aria-valuemin={0}
            aria-valuemax={weekAssignments.length}
            aria-label="Drills completed this week"
          >
            <div
              className="h-full rounded-full bg-masters-600"
              style={{ width: `${weekPct}%` }}
            />
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {!isPaid
              ? weekAssignments.length === 0
                ? "Your coach hasn't set drills for this week yet — they'll appear in Drills."
                : "Ticking off the week's drills still counts on Free — the free coffee at the end of it is a Paid reward."
              : weekAssignments.length === 0
                ? "Your coach hasn't set drills for this week yet — they'll appear in Drills."
                : weekDone === weekAssignments.length
                  ? "All done — your free coffee has been earned. It lands below once your coach approves it."
                  : `${weekAssignments.length - weekDone} to go for a free coffee.`}
          </p>
          <Link href="/pupil/drills" className="mt-2 inline-block text-sm font-semibold text-masters-700 underline">
            Go to this week&apos;s drills →
          </Link>
        </div>

        <div className="card">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-800">Progress to your goal</p>
            <p className="text-sm font-medium text-slate-500">
              {currentHcp != null && goalHcp != null
                ? `${fmtHcp(currentHcp)} → ${fmtHcp(goalHcp)}`
                : "No goal set yet"}
            </p>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {shotsToFind == null
              ? "Set your current and goal handicap in Targets & Goals (on the Combine page) to start chasing a 15% discount."
              : !isPaid
                ? `${shotsToFind > 0 ? `${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find to reach ${fmtHcp(goalHcp!)}.` : "Goal handicap reached."} The 15% package discount for hitting it is a Paid reward — it unlocks when you're on Paid.`
                : shotsToFind > 0
                  ? `${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find. When your handicap reaches ${fmtHcp(goalHcp!)}, the 15% package discount is earned automatically.`
                  : "Goal reached — your 15% package discount has been earned. It lands below once your coach approves it."}
            {goals?.target_date ? ` Target: ${goals.target_date}.` : ""}
          </p>
        </div>

        <div className="card">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-800">Referrals</p>
            <p className="text-sm font-medium text-slate-500">
              {joinedCount} joined · 10% off per referral
            </p>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Share your code — when a new player quotes it and joins, your
            10% code appears below.
          </p>
          {referralCode ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-dashed border-yellow-500 bg-amber-50 px-3 py-1.5 font-mono text-base font-bold tracking-wide text-slate-800">
                {referralCode}
              </span>
              <ReferralCodeCopy code={referralCode} />
            </div>
          ) : null}
          <RecordReferralForm />
          {referrals.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {referrals.map((r) => (
                <li key={r.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  <span className="font-semibold">{r.referred_name || "Player"}</span>
                  {" — "}
                  {r.status === "confirmed" ? (
                    <span className="font-semibold text-green-700">Joined ✓</span>
                  ) : (
                    <span className="text-amber-700">Waiting for your coach to confirm</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold text-masters-800">Ready to use</h2>
        {available.length === 0 && pending.length === 0 ? (
          <p className="card text-sm leading-6 text-slate-500">
            Nothing waiting right now — finish this week&apos;s drills, chase your goal, or refer
            a player and your first reward will land here.
          </p>
        ) : (
          <div className="space-y-3">
            {[...available, ...pending].map((r) => (
              <RewardCard key={r.id} reward={r} role="pupil" />
            ))}
          </div>
        )}
        {available.length > 0 ? (
          <Link href="/pupil/bookings" className="inline-block text-sm font-semibold text-masters-700 underline">
            Use a discount on your next package →
          </Link>
        ) : null}
      </section>

      {usedOrExpired.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-semibold text-masters-800">Used &amp; past rewards</h2>
          <div className="space-y-3">
            {usedOrExpired.map((r) => (
              <RewardCard key={r.id} reward={r} role="pupil" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
