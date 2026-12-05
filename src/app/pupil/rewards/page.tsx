export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { getOrCreateReferralCode } from "@/app/actions-stage7";
import RewardCard from "@/app/reward-card";
import LeaderboardBoard from "@/app/leaderboard-board";
import ReferralCodeCopy from "@/app/referral-code-copy";
import RecordReferralForm from "@/app/record-referral-form";
import {
  boardForMonth,
  boardMonths,
  currentMonthKey,
  eligibleWinner,
  getCoachAwardsSafe,
  getCoachCombinesSafe,
  monthLabelOf,
  pupilsOffBoard,
  type PupilLite,
} from "@/lib/leaderboard";
import {
  TEST_SOURCES,
  defaultTestSource,
  effectiveMonitor,
  isTestSource,
  testSource,
} from "@/lib/launch-monitor";
import {
  fmtHcp,
  getPupilReferralsSafe,
  getPupilRewardsSafe,
  getCoachRewardSettings,
  rewardDisplayText,
  DEFAULT_REWARD_SETTINGS,
  isRewardExpired,
  weekMondayIso,
  type CoachRewardSetting,
  type RewardKind,
  type RewardRow,
} from "@/lib/rewards";
import { PRICING } from "@/lib/pricing";
import SettingsSection from "@/app/settings-section";

/** Lowercase the first letter so a display text reads naturally
 * mid-sentence ("and get 15% off…" / "and get free coffee…").
 * Digits and £ are unaffected. */
function lcFirst(s: string): string {
  return s.length > 0 ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** Defaults shaped as full settings (DEFAULT_REWARD_SETTINGS has
 * no coach_id) — used when the pupil has no coach yet, or the
 * reader fails. */
function defaultRewardSettings(
  coachId: string,
): Record<RewardKind, CoachRewardSetting> {
  return {
    goal: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.goal },
    coffee: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.coffee },
    referral: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.referral },
    leaderboard: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.leaderboard },
  };
}

/** Most Improved board for the merged Rewards page (moved from
 * /pupil/leaderboard — same queries, same ranking by monthly
 * improvement only, one board per test source, and the pupil only
 * ever sees their own vouchers' status). Returns the
 * collapsed-header summary and the board section's content; with
 * no coach yet the content is a join note instead of a board. */
async function loadPupilBoard(
  supabase: ReturnType<typeof createClient>,
  pupil: { id: string; coach_id: string | null; launch_monitor?: unknown },
  myRewards: RewardRow[],
  searchParams?: { month?: string; source?: string },
): Promise<{ summary: string; content: ReactNode }> {
  if (!pupil.coach_id) {
    return {
      summary: "Join a coach to see the board",
      content: (
        <section className="card box-dark space-y-3">
          <p className="text-sm text-slate-600">
            You haven&apos;t joined a coach yet. Ask your coach for their invite code, then
            join them to see your group&apos;s Most Improved board.
          </p>
          <Link href="/join" className="btn-primary w-auto px-4 py-2">
            Join my coach
          </Link>
        </section>
      ),
    };
  }

  const coachId = pupil.coach_id;
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", coachId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = (pupils ?? []) as PupilLite[];
  const pupilName = (id: string) =>
    list.find((p) => p.id === id)?.full_name ??
    list.find((p) => p.id === id)?.email ??
    "Pupil";

  const tests = await getCoachCombinesSafe(supabase, coachId);
  const awards = await getCoachAwardsSafe(supabase, coachId);
  // Source tabs: one per system the group has tests on. Default is
  // the pupil's own system (else their coach's) when it has tests.
  const { data: coachRow } = await supabase
    .from("profiles")
    .select("launch_monitor")
    .eq("id", coachId)
    .maybeSingle();
  const myMonitor = effectiveMonitor(
    pupil.launch_monitor,
    (coachRow as { launch_monitor?: unknown } | null)?.launch_monitor,
  );
  const sources = TEST_SOURCES.filter((s) =>
    tests.some((t) => t.source === s.id),
  ).map((s) => s.id);
  const defaultSource = defaultTestSource(myMonitor);
  const requestedSource = searchParams?.source;
  const selectedSource =
    requestedSource && isTestSource(requestedSource) && sources.includes(requestedSource)
      ? requestedSource
      : sources.includes(defaultSource)
        ? defaultSource
        : (sources[0] ?? "trackman");
  const source = testSource(selectedSource);
  const sourceTests = tests.filter((t) => t.source === source.id);
  const scoreNoun = source.scoreLabel.replace(/^Total /, "");
  // Setup probe: a real error here means schema-stage8.sql has not
  // been run yet (the leaderboard_awards table does not exist).
  const { error: awardsProbeError } = await supabase
    .from("leaderboard_awards")
    .select("id", { count: "exact", head: true });
  const leaderboardNotSetUp = awardsProbeError != null;

  const months = boardMonths(sourceTests, list);
  const selected =
    searchParams?.month && months.includes(searchParams.month)
      ? searchParams.month
      : months[0] ?? currentMonthKey();
  const board = boardForMonth(sourceTests, list, selected, {
    direction: source.direction,
  });
  const offBoard = pupilsOffBoard(sourceTests, list, selected, board, source.testNoun);
  const award = awards.find((a) => a.month === selected) ?? null;
  const awardReward =
    award?.reward_id != null && award.pupil_id === pupil.id
      ? myRewards.find((r) => r.id === award.reward_id) ?? null
      : null;
  const eligible = eligibleWinner(board);
  const pastAwards = awards
    .filter((a) => a.month !== selected)
    .map((a) => {
      const r =
        a.reward_id != null && a.pupil_id === pupil.id
          ? myRewards.find((x) => x.id === a.reward_id) ?? null
          : null;
      return {
        award: a,
        winnerName: pupilName(a.pupil_id),
        isMe: a.pupil_id === pupil.id,
        rewardStatus: r?.status ?? null,
        rewardCode: r?.code ?? null,
      };
    });
  // Collapsed-header summary for the board box: month + who is on
  // top of it (winner once confirmed, leader otherwise).
  const leader = board[0] ?? null;
  const summary = award
    ? `${monthLabelOf(selected)} winner: ${pupilName(award.pupil_id)}`
    : leader
      ? `${monthLabelOf(selected)} · ${(leader.pupil.full_name ?? leader.pupil.email)} leading`
      : monthLabelOf(selected);

  return {
    summary,
    content: (
      <>
        {leaderboardNotSetUp ? (
          <section className="card box-dark">
            <p className="text-sm text-slate-600">
              The leaderboard is not set up yet — ask your coach to run the Stage 8 database
              update (supabase/schema-stage8.sql). Your Combine tests still work as normal.
            </p>
          </section>
        ) : null}
        <LeaderboardBoard
          bare
          basePath={`/pupil/rewards?source=${source.id}`}
          months={months}
          selected={selected}
          sourceTabs={sources.map((id) => ({
            id,
            label: testSource(id).shortLabel,
            href: `/pupil/rewards?source=${id}&month=${selected}`,
          }))}
          selectedSource={source.id}
          scoreNoun={scoreNoun}
          testNoun={source.testNoun}
          board={board}
          offBoard={offBoard}
          award={award}
          awardWinnerName={award ? pupilName(award.pupil_id) : null}
          awardRewardStatus={awardReward?.status ?? null}
          awardRewardCode={awardReward?.code ?? null}
          eligibleLeader={eligible}
          isCoach={false}
          meId={pupil.id}
          pastAwards={pastAwards}
        />
      </>
    ),
  };
}

/** Pupil Rewards — their vouchers, referral code, and progress
 * towards the next reward. Ported from the Muse prototype's
 * RewardsHub (pupil side): same "How you earn" cards, same
 * progress panels, same Ready to use / Used & past lists.
 * Error-tolerant: if schema-stage7.sql has not been run yet the
 * lists are empty and a setup note shows instead of breaking.
 *
 * The Most Improved leaderboard lives here too (merged 4 Dec
 * 2026): the board is the first section, open by default — the
 * old /pupil/leaderboard route redirects here. */
export default async function PupilRewardsPage({
  searchParams,
}: {
  searchParams?: { month?: string; source?: string };
}) {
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

  // The coach's reward settings — what each trigger actually
  // earns. getCoachRewardSettings falls back to the prototype
  // defaults when the coach has saved nothing (or the settings
  // SQL has not been run); a pupil with no coach yet sees the
  // defaults too. Belt-and-braces catch: a reader failure must
  // never break the Rewards page.
  let rewardSettings: Record<RewardKind, CoachRewardSetting>;
  if (pupil.coach_id) {
    try {
      rewardSettings = await getCoachRewardSettings(supabase, pupil.coach_id);
    } catch {
      rewardSettings = defaultRewardSettings(pupil.coach_id);
    }
  } else {
    rewardSettings = defaultRewardSettings("");
  }
  const goalRewardText = rewardDisplayText(rewardSettings.goal);
  const coffeeRewardText = rewardDisplayText(rewardSettings.coffee);
  const referralRewardText = rewardDisplayText(rewardSettings.referral);
  const leaderboardRewardText = rewardDisplayText(rewardSettings.leaderboard);
  // Plain names for the Paid-only triggers, used in the Free-plan
  // banner — only the ones the coach has switched on are listed.
  const PAID_REWARD_NAMES: Record<"goal" | "coffee" | "leaderboard", string> = {
    goal: "goal reward",
    coffee: "weekly-drills reward",
    leaderboard: "Most Improved reward",
  };
  const paidRewardNames = (["goal", "coffee", "leaderboard"] as const)
    .filter((k) => rewardSettings[k].enabled)
    .map((k) => PAID_REWARD_NAMES[k]);
  const paidRewardList =
    paidRewardNames.length === 0
      ? ""
      : paidRewardNames.length === 1
        ? paidRewardNames[0]
        : `${paidRewardNames.slice(0, -1).join(", ")} and ${paidRewardNames[paidRewardNames.length - 1]}`;
  const { data: assignments } = await supabase
    .from("drill_assignments")
    .select("completed, created_at")
    .eq("pupil_id", pupil.id);
  const { data: goals } = await supabase
    .from("targets_goals")
    .select("current_handicap, goal_handicap, target_date")
    .eq("pupil_id", pupil.id)
    .single();

  const available = rewards.filter((r) => r.status === "available" && !isRewardExpired(r));
  const pending = rewards.filter((r) => r.status === "pending" && !isRewardExpired(r));
  const usedOrExpired = rewards.filter((r) => r.status === "used" || isRewardExpired(r));
  // "This week" is the real current week (Mon–Sun, by created_at) —
  // the same set the dashboard, practice page and coach Rewards read.
  // The old query read week_label = "This week" (a literal that
  // never rotates), so last week's drills still counted — which is
  // how the page could say "one drill left" while a coffee voucher
  // was already active.
  const monday = weekMondayIso();
  const weekAssignments = (assignments ?? []).filter(
    (a) => ((a as { created_at?: string | null }).created_at ?? "").slice(0, 10) >= monday,
  );
  const weekDone = weekAssignments.filter((a) => a.completed).length;
  const weekPct =
    weekAssignments.length > 0 ? Math.round((weekDone / weekAssignments.length) * 100) : 0;
  const currentHcp =
    goals?.current_handicap != null ? Number(goals.current_handicap) : null;
  const goalHcp = goals?.goal_handicap != null ? Number(goals.goal_handicap) : null;
  const shotsToFind = currentHcp != null && goalHcp != null ? currentHcp - goalHcp : null;
  const joinedCount = referrals.filter((r) => r.status === "confirmed").length;
  // One-line summary for the collapsed "Your progress" header — the
  // same three numbers the cards inside work out in full.
  const progressSummary = [
    weekAssignments.length > 0
      ? `Drills ${weekDone} of ${weekAssignments.length}`
      : "Drills — none set",
    shotsToFind == null
      ? "No goal set"
      : shotsToFind > 0
        ? `Goal ${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} away`
        : "Goal reached",
    `${joinedCount} referral${joinedCount === 1 ? "" : "s"} joined`,
  ].join(" · ");
  const readySummary = `${available.length} ready${pending.length > 0 ? ` · ${pending.length} awaiting approval` : ""}`;

  // Most Improved board (merged from /pupil/leaderboard).
  const boardData = await loadPupilBoard(supabase, pupil, rewards, searchParams);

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
        <section className="card box-dark">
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

      {!isPaid ? (
        <p className="rounded-xl border border-yellow-500 bg-white px-3.5 py-3 text-sm leading-6 text-slate-700">
          You&apos;re on the <span className="font-semibold">Free plan</span> —{" "}
          {rewardSettings.referral.enabled ? (
            <>referrals still earn you {lcFirst(referralRewardText)}.</>
          ) : (
            <>referrals don&apos;t earn a reward at the moment.</>
          )}{" "}
          {paidRewardNames.length > 0 ? (
            <>The {paidRewardList} {paidRewardNames.length === 1 ? "is a Paid reward" : "are Paid rewards"} (£{PRICING.pupil.paid.priceMonthlyPence / 100}
            /month) — see your plan on your dashboard to upgrade.</>
          ) : (
            <>There are no Paid rewards switched on at the moment.</>
          )}
        </p>
      ) : null}

      <SettingsSection
        title="Most Improved leaderboard"
        summary={boardData.summary}
        defaultOpen
        id="board"
        contentClassName="space-y-5 pt-3"
      >
        {boardData.content}
      </SettingsSection>

      <SettingsSection title="How you earn" summary="4 ways">
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="card box-dark">
            <p className="text-lg" aria-hidden>★</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Hit your goal{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              {rewardSettings.goal.enabled ? (
                <>Reach your goal handicap in Targets &amp; Goals and get {lcFirst(goalRewardText)}.</>
              ) : (
                "Your coach has switched this reward off for now."
              )}
            </p>
          </div>
          <div className="card box-dark">
            <p className="text-lg" aria-hidden>✓</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Finish the week&apos;s drills{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              {rewardSettings.coffee.enabled ? (
                <>Tick off every drill set for the week and {lcFirst(coffeeRewardText)} is yours.</>
              ) : (
                "Your coach has switched this reward off for now."
              )}
            </p>
          </div>
          <div className="card box-dark">
            <p className="text-lg" aria-hidden>⚑</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">Refer a player</p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              {rewardSettings.referral.enabled ? (
                <>When someone you refer joins, you get {lcFirst(referralRewardText)} — on Free and
                Paid alike.</>
              ) : (
                "Your coach has switched this reward off for now."
              )}
            </p>
          </div>
          <div className="card box-dark">
            <p className="text-lg" aria-hidden>🏆</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              Top the Most Improved board{" "}
              {!isPaid ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Paid</span>
              ) : null}
            </p>
            <p className="mt-0.5 text-sm leading-6 text-slate-500">
              {rewardSettings.leaderboard.enabled ? (
                <>Post the biggest Combine improvement in your coach&apos;s group in a calendar
                month and win {lcFirst(leaderboardRewardText)}. Free pupils can view the board but
                can&apos;t win the voucher.</>
              ) : (
                "Your coach has switched this reward off for now."
              )}
            </p>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="Your progress" summary={progressSummary}>
        <div className="card box-dark">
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
            {!rewardSettings.coffee.enabled
              ? "Your coach has switched the weekly-drills reward off for now."
              : !isPaid
                ? weekAssignments.length === 0
                  ? "Your coach hasn't set drills for this week yet — they'll appear in Drills."
                  : `Ticking off the week's drills still counts on Free — the ${lcFirst(coffeeRewardText)} at the end of it is a Paid reward.`
                : weekAssignments.length === 0
                  ? "Your coach hasn't set drills for this week yet — they'll appear in Drills."
                  : weekDone === weekAssignments.length
                    ? `All done — your ${lcFirst(coffeeRewardText)} has been earned. It lands below once your coach approves it.`
                    : `${weekAssignments.length - weekDone} to go for ${lcFirst(coffeeRewardText)}.`}
          </p>
          <Link href="/pupil/practice#this-weeks-drills" className="mt-2 inline-block text-sm font-semibold text-masters-700 underline">
            Go to this week&apos;s drills →
          </Link>
        </div>

        <div className="card box-dark">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-800">Progress to your goal</p>
            <p className="text-sm font-medium text-slate-500">
              {currentHcp != null && goalHcp != null
                ? `${fmtHcp(currentHcp)} → ${fmtHcp(goalHcp)}`
                : "No goal set yet"}
            </p>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {!rewardSettings.goal.enabled
              ? "Your coach has switched the goal reward off for now."
              : shotsToFind == null
                ? `Set your current and goal handicap in Targets & Goals (on the Combine page) to start chasing ${lcFirst(goalRewardText)}.`
                : !isPaid
                  ? `${shotsToFind > 0 ? `${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find to reach ${fmtHcp(goalHcp!)}.` : "Goal handicap reached."} The ${lcFirst(goalRewardText)} for hitting it is a Paid reward — it unlocks when you're on Paid.`
                  : shotsToFind > 0
                    ? `${shotsToFind} shot${shotsToFind === 1 ? "" : "s"} to find. When your handicap reaches ${fmtHcp(goalHcp!)}, the ${lcFirst(goalRewardText)} is earned automatically.`
                    : `Goal reached — your ${lcFirst(goalRewardText)} has been earned. It lands below once your coach approves it.`}
            {goals?.target_date ? ` Target: ${goals.target_date}.` : ""}
          </p>
        </div>

        <div className="card box-dark">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-slate-800">Referrals</p>
            <p className="text-sm font-medium text-slate-500">
              {joinedCount} joined
              {rewardSettings.referral.enabled ? ` · ${referralRewardText} per referral` : ""}
            </p>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {!rewardSettings.referral.enabled
              ? "Your coach has switched the referral reward off for now — you can still share your code, but no voucher is earned for referrals."
              : (<>Share your code — when a new player quotes it and joins, your{" "}
            {lcFirst(referralRewardText)} voucher appears below.</>)}
          </p>
          {referralCode ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-dashed border-yellow-500 bg-amber-50 px-3 py-1.5 font-mono text-base font-bold tracking-wide text-slate-800">
                {referralCode}
              </span>
              <ReferralCodeCopy code={referralCode} />
            </div>
          ) : null}
          {rewardSettings.referral.enabled ? <RecordReferralForm /> : null}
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
      </SettingsSection>

      <SettingsSection title="Ready to use" summary={readySummary} id="ready-to-use">
        {available.length === 0 && pending.length === 0 ? (
          <p className="card box-dark text-sm leading-6 text-slate-500">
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
      </SettingsSection>

      {usedOrExpired.length > 0 ? (
        <SettingsSection
          title="Used & past rewards"
          summary={`${usedOrExpired.length} used & past`}
        >
          <div className="space-y-3">
            {usedOrExpired.map((r) => (
              <RewardCard key={r.id} reward={r} role="pupil" />
            ))}
          </div>
        </SettingsSection>
      ) : null}
    </div>
  );
}
