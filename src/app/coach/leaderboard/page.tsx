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
import {
  TEST_SOURCES,
  defaultTestSource,
  isTestSource,
  testSource,
} from "@/lib/launch-monitor";

/** Coach Leaderboard — the Most Improved board for the coach's own
 * pupils, one calendar month at a time, ranked by Combine
 * improvement only. Ported from the Muse prototype's
 * LeaderboardPanel (coach side): month picker, leader/winner hero,
 * board rows, pupils off the board, confirm-winner flow, past
 * winners. Error-tolerant: if schema-stage8.sql has not been run
 * yet the board is empty and a setup note shows instead of
 * breaking.
 *
 * One board per test source: the page shows a tab for each system
 * the group has tests on, defaulting to the coach's own system,
 * and the board, months, off-board list and winner confirm are all
 * computed on that source's tests only — scores from different
 * monitors never share a ranking. */
export default async function CoachLeaderboardPage({
  searchParams,
}: {
  searchParams?: { month?: string; source?: string };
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
  // Source tabs: one per system the group has tests on, in the
  // standard order. Default is the coach's own system when it has
  // tests, else the first system with tests.
  const sources = TEST_SOURCES.filter((s) =>
    tests.some((t) => t.source === s.id),
  ).map((s) => s.id);
  const defaultSource = defaultTestSource(session.profile.launch_monitor);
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
  const isCurrent = selected === currentMonthKey();
  const board = boardForMonth(sourceTests, list, selected, {
    direction: source.direction,
  });
  const offBoard = pupilsOffBoard(sourceTests, list, selected, board, source.testNoun);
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
        <input type="hidden" name="source" value={source.id} />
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
        basePath={`/coach/leaderboard?source=${source.id}`}
        months={months}
        selected={selected}
        sourceTabs={sources.map((id) => ({
          id,
          label: testSource(id).shortLabel,
          href: `/coach/leaderboard?source=${id}&month=${selected}`,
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
        isCoach
        meId={null}
        pastAwards={pastAwards}
        confirmForm={confirmForm}
      />
    </div>
  );
}
