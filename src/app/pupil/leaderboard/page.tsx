export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import LeaderboardBoard from "@/app/leaderboard-board";
import {
  boardForMonth,
  boardMonths,
  currentMonthKey,
  eligibleWinner,
  getCoachAwardsSafe,
  getCoachCombinesSafe,
  pupilsOffBoard,
  type PupilLite,
} from "@/lib/leaderboard";
import { getPupilRewardsSafe } from "@/lib/rewards";

/** Pupil Leaderboard — the Most Improved board for the pupil's own
 * coach's group, one calendar month at a time, ranked by Combine
 * improvement only. Ported from the Muse prototype's
 * LeaderboardPanel (pupil side): month picker, leader/winner hero,
 * board rows, pupils off the board, past winners. Pupils see only
 * their own coach's board and never a confirm button.
 * Error-tolerant: if schema-stage8.sql has not been run yet the
 * board is empty and a setup note shows instead of breaking. */
export default async function PupilLeaderboardPage({
  searchParams,
}: {
  searchParams?: { month?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/leaderboard");

  const pupil = session.profile;
  const supabase = createClient();

  if (!pupil.coach_id) {
    return (
      <div className="space-y-5">
        <section className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-masters-800">Most Improved leaderboard</h1>
            <p className="text-sm text-slate-500">
              Ranked purely by who improved their Combine score most in the month — never by
              the highest score.
            </p>
          </div>
          <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </section>
        <section className="card space-y-3">
          <p className="text-sm text-slate-600">
            You haven&apos;t joined a coach yet. Ask your coach for their invite code, then
            join them to see your group&apos;s Most Improved board.
          </p>
          <Link href="/join" className="btn-primary w-auto px-4 py-2">
            Join my coach
          </Link>
        </section>
      </div>
    );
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
  // The pupil only ever sees their own vouchers' status — other
  // pupils' awards show as "Voucher issued" without a status chip.
  const myRewards = await getPupilRewardsSafe(supabase, pupil.id);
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
  const board = boardForMonth(tests, list, selected);
  const offBoard = pupilsOffBoard(tests, list, selected, board);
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

  return (
    <div className="space-y-5">
      {leaderboardNotSetUp ? (
        <section className="card">
          <p className="text-sm text-slate-600">
            The leaderboard is not set up yet — ask your coach to run the Stage 8 database
            update (supabase/schema-stage8.sql). Your Combine tests still work as normal.
          </p>
        </section>
      ) : null}
      <LeaderboardBoard
        basePath="/pupil/leaderboard"
        months={months}
        selected={selected}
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
    </div>
  );
}
