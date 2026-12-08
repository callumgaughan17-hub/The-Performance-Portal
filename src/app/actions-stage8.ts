"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getScopedPupil, getSessionProfile } from "@/lib/stage2";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import { issueReward } from "@/lib/rewards";
import { testSource } from "@/lib/launch-monitor";
import {
  boardForMonth,
  currentMonthKey,
  eligibleWinner,
  fmtImprovement,
  fmtScoreNum,
  isMonthKey,
  monthLabelOf,
  type CombineTest,
  type LeaderboardAwardRow,
  type PupilLite,
} from "@/lib/leaderboard";

/* ------------------------------------------------------------------ */
/* Stage 8 — Most Improved leaderboard                                 */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* confirm shows as a plain message on the page — never the generic  */
/* "Application error" page (the Stage 5/6/7 pattern).               */
/*                                                                     */
/* Confirming a month's winner recomputes the board server-side,     */
/* takes the most improved pupil on the Paid plan with improvement    */
/* > 0, records the win in leaderboard_awards (unique on coach +     */
/* month, so a month can only be confirmed once) and issues the      */
/* winner's 10% off next-package voucher through Stage 7's           */
/* issueReward (trigger key leaderboard:<coach_id>:<month>) — it     */
/* starts 'pending' and the coach approves it in Rewards, same as    */
/* every other voucher. There is no action that deletes or re-opens  */
/* a confirmed month.                                                 */
/* ------------------------------------------------------------------ */

export type Stage8Result = {
  ok: boolean;
  error?: string;
  /** The award row id (existing one when re-confirming). */
  awardId?: number;
  /** The voucher id issued for the win. */
  rewardId?: number | null;
  /** True when the month was already confirmed before this call. */
  alreadyConfirmed?: boolean;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

async function getAward(
  admin: ReturnType<typeof createAdminClient>,
  coachId: string,
  month: string,
): Promise<LeaderboardAwardRow | null> {
  const { data } = await admin
    .from("leaderboard_awards")
    .select("*")
    .eq("coach_id", coachId)
    .eq("month", month)
    .maybeSingle();
  return (data as LeaderboardAwardRow | null) ?? null;
}

/** Coach confirms a month's Most Improved winner and issues the
 * 10% voucher. Idempotent: re-confirming a month that already has
 * an award returns the existing award and never issues a second
 * voucher (the unique (coach_id, month) row and the
 * leaderboard:<coach_id>:<month> trigger key both guard it). */
export async function confirmLeaderboardWinner(fd: FormData): Promise<Stage8Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches confirm leaderboard winners. Sign in as a coach first." };
  }
  const month = str(fd, "month");
  if (!isMonthKey(month)) {
    return { ok: false, error: "That month was not recognised — pick a month from the board." };
  }
  if (month > currentMonthKey()) {
    return { ok: false, error: "That month hasn't happened yet — the board can only be confirmed for this month or a past month." };
  }
  // The board being confirmed is one source's board (the tab the
  // coach was looking at) — recompute that source only, so a
  // Trackman score can never crown a FlightScope winner. The award
  // stays unique on (coach, month): a month can only be confirmed
  // once, whichever source's board it was confirmed from.
  const source = testSource(str(fd, "source"));
  const coachId = session.userId;
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot confirm a winner.
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }

  // Already confirmed? Return the existing award — never a second voucher.
  const existing = await getAward(admin, coachId, month);
  if (existing) {
    return { ok: true, awardId: existing.id, rewardId: existing.reward_id, alreadyConfirmed: true };
  }

  // Recompute the board server-side from the coach's own pupils' tests.
  const { data: pupilRows, error: pupilsError } = await admin
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", coachId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  if (pupilsError || !pupilRows) {
    return { ok: false, error: "Could not load your pupils — try again." };
  }
  const pupils = pupilRows as PupilLite[];
  if (pupils.length === 0) {
    return { ok: false, error: "You have no pupils yet, so there is no winner to confirm." };
  }
  const pupilIds = pupils.map((p) => p.id);
  const { data: testRows } = await admin
    .from("combines")
    .select("id, pupil_id, test_date, total_score, source")
    .in("pupil_id", pupilIds)
    .eq("source", source.id)
    .order("test_date", { ascending: true })
    .order("created_at", { ascending: true });
  const tests = ((testRows ?? []) as CombineTest[]).map((c) => ({
    ...c,
    total_score: Number(c.total_score),
    source: typeof c.source === "string" && c.source ? c.source : "trackman",
  }));
  const board = boardForMonth(tests, pupils, month, { direction: source.direction });
  const winner = eligibleWinner(board);
  if (!winner) {
    return {
      ok: false,
      error: `No Paid pupil in your group improved their ${source.label} score in ${monthLabelOf(month)} yet — there's no winner to confirm. (Free pupils can top the board but aren't eligible for the voucher.)`,
    };
  }

  // Issue the winner's voucher through Stage 7 (starts 'pending').
  // When the coach has switched the leaderboard reward off,
  // issueReward returns reason "disabled" and the win is still
  // recorded below with reward_id null — no voucher, no error.
  // issueReward takes a full ProfileRow, so re-read the winner
  // scoped to this coach (getScopedPupil re-checks coach_id).
  const winnerProfile = await getScopedPupil(winner.pupil.id, session);
  if (!winnerProfile) {
    return { ok: false, error: "That pupil is no longer one of yours — try again." };
  }
  const triggerKey = `leaderboard:${coachId}:${month}`;
  const issued = await issueReward(admin, {
    pupil: winnerProfile,
    kind: "leaderboard",
    description: `Biggest ${source.label} improvement in your coach's group in ${monthLabelOf(month)}: ${fmtScoreNum(winner.base.total_score)} → ${fmtScoreNum(winner.latest.total_score)} (${fmtImprovement(winner.improvement)}).`,
    triggerKey,
  });
  let rewardId: number | null = issued.rewardId ?? null;
  if (!issued.ok && issued.reason === "disabled") {
    // The coach switched the leaderboard reward off: the win
    // still stands and is recorded, just with no voucher.
    // leaderboard_awards.reward_id is nullable (schema-stage8.sql),
    // so rewardId stays null through the insert below.
    rewardId = null;
  } else if (!issued.ok && issued.reason === "already-issued") {
    const { data: prior } = await admin
      .from("rewards")
      .select("id")
      .eq("pupil_id", winner.pupil.id)
      .eq("kind", "leaderboard")
      .eq("trigger_key", triggerKey)
      .in("status", ["pending", "available"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    rewardId = (prior as { id: number } | null)?.id ?? null;
  }
  if (!issued.ok && issued.reason !== "already-issued" && issued.reason !== "disabled") {
    return {
      ok: false,
      error:
        issued.reason === "free-tier"
          ? "That pupil is on the Free plan — the voucher goes to the most improved Paid pupil."
          : "The voucher could not be issued — check Rewards is set up (supabase/schema-stage7.sql) and try again.",
    };
  }

  // Record the win. A race with a second confirm hits the unique
  // (coach_id, month) constraint — re-read and return the award
  // that won the race instead of failing.
  const { data: award, error: awardError } = await admin
    .from("leaderboard_awards")
    .insert({
      coach_id: coachId,
      month,
      pupil_id: winner.pupil.id,
      base_score: winner.base.total_score,
      latest_score: winner.latest.total_score,
      improvement: winner.improvement,
      reward_id: rewardId,
    })
    .select("id")
    .single();
  if (awardError || !award) {
    const raced = await getAward(admin, coachId, month);
    if (raced) {
      return { ok: true, awardId: raced.id, rewardId: raced.reward_id, alreadyConfirmed: true };
    }
    return { ok: false, error: "The win could not be recorded — try again." };
  }
  revalidatePath("/coach/rewards");
  revalidatePath("/pupil/rewards");
  return { ok: true, awardId: (award as { id: number }).id, rewardId };
}
