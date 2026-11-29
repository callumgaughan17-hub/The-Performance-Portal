export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { confirmLeaderboardWinner } from "@/app/actions-stage8";
import { SubmitButton } from "@/app/submit-button";
import LeaderboardBoard from "@/app/leaderboard-board";
import {
  boardForMonth,
  boardMonths,
  currentMonthKey,
  eligibleWinner,
  fmtImprovement,
  getCoachAwardsSafe,
  getCoachCombinesSafe,
  monthLabelOf,
  pupilsOffBoard,
  type PupilLite,
} from "@/lib/leaderboard";
import { getCoachRewardsSafe } from "@/lib/rewards";

/** Coach Leaderboard — the Most Improved board for the coach's own
 * pupils, one calendar month at a time, ranked by Combine
 * improvement only. Ported from the Muse prototype's
 * LeaderboardPanel (coach side): month picker, leader/winner hero,
 * board rows, pupils off the board, confirm-winner flow, past
 * winners. Error-tolerant: if schema-stage8.sql has not been run
 * yet the board is empty and a setup note shows instead of
 * breaking. */
export default async function CoachLeaderboardPage({
  searchParams,
}: {
  searchParams?: { month?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/leaderboard");

  const supabase = createClient();
  const { data: pupils } = await supabase
    .from("profiles")
    .select("id, full_name, email, pupil_tier")
    .eq("coach_id", session.userId)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });
  const list = (pupils ?? []) as PupilLite[];
  const pupilIds = list.map((p) => p.id);
  const pupilName = (id: string) =>
    list.find((p) => p.id === id)?.full_name ??
    list.find((p) => p.id === id)?.email ??
    "Pupil";

  const tests = await getCoachCombinesSafe(supabase, session.userId);
  const awards = await getCoachAwardsSafe(supabase, session.userId);
  const rewards = await getCoachRewardsSafe(supabase, pupilIds);
  // Setup probe: a real error here means schema-stage8.sql has not
  // been run yet (the leaderboard_awards table does not exist).
  const { error: awardsProbeError } = await supabase
    .from("leaderboard_awards")
    .select("id", { count: "exact", head: true });
  const leaderboardNotSetUp = awardsProbeError != null;

  const months = boardMonths(tests, list);
  const selected =
    searchParams?.month && months.includes(searchParams.month)
      ? searchParams.month
      : months[0] ?? currentMonthKey();
  const isCurrent = selected === currentMonthKey();
  const board = boardForMonth(tests, list, selected);
  const offBoard = pupilsOffBoard(tests, list, selected, board);
  const award = awards.find((a) => a.month === selected) ?? null;
  const awardReward = award?.reward_id != null
    ? rewards.find((r) => r.id === award.reward_id) ?? null
    : null;
  const eligible = eligibleWinner(board);
  const pastAwards = awards
    .filter((a) => a.month !== selected)
    .map((a) => {
      const r = a.reward_id != null ? rewards.find((x) => x.id === a.reward_id) ?? null : null;
      return {
        award: a,
        winnerName: pupilName(a.pupil_id),
        isMe: false,
        rewardStatus: r?.status ?? null,
        rewardCode: r?.code ?? null,
      };
    });

  const confirmForm =
    !award && eligible ? (
      <form
        action={async (fd: FormData) => {
          "use server";
          await confirmLeaderboardWinner(fd);
        }}
      >
        <input type="hidden" name="month" value={selected} />
        <p className="text-sm leading-6 text-slate-800">
          Confirm{" "}
          <span className="font-semibold">
            {eligible.pupil.full_name ?? eligible.pupil.email}
          </span>{" "}
          as {monthLabelOf(selected)}&rsquo;s Most Improved winner (
          {fmtImprovement(eligible.improvement)})? This records the win and issues their
          10% off next package voucher into Rewards as{" "}
          <span className="font-semibold">pending</span> — you approve it there, and both
          of you get an inbox notification. It can&rsquo;t be undone.
          {isCurrent ? " The month isn't over yet — you can confirm now, or wait until it ends." : ""}
        </p>
        <div className="mt-3">
          <SubmitButton className="btn-primary w-auto px-4 py-2" pendingLabel="Confirming…">
            Yes — confirm winner &amp; issue voucher
          </SubmitButton>
        </div>
      </form>
    ) : undefined;

  return (
    <div className="space-y-5">
      {leaderboardNotSetUp ? (
        <section className="card">
          <p className="text-sm text-slate-600">
            The leaderboard is not set up yet — run supabase/schema-stage8.sql in Supabase
            (SQL Editor, after schema-stage2.sql and schema-stage7.sql). Until then, no
            winner can be confirmed.
          </p>
        </section>
      ) : null}
      <LeaderboardBoard
        basePath="/coach/leaderboard"
        months={months}
        selected={selected}
        board={board}
        offBoard={offBoard}
        award={award}
        awardWinnerName={award ? pupilName(award.pupil_id) : null}
        awardRewardStatus={awardReward?.status ?? null}
        awardRewardCode={awardReward?.code ?? null}
        eligibleLeader={eligible}
        isCoach
        meId={null}
        pastAwards={pastAwards}
        confirmForm={confirmForm}
      />
    </div>
  );
}
