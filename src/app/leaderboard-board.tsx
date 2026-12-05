import Link from "next/link";
import type { ReactNode } from "react";
import SettingsSection from "@/app/settings-section";
import {
  fmtImprovement,
  fmtScoreNum,
  monthLabelOf,
  currentMonthKey,
  type BoardRow,
  type LeaderboardAwardRow,
  type PupilLite,
} from "@/lib/leaderboard";

/**
 * Stage 8 — shared Most Improved board (coach + pupil pages).
 *
 * Ported from the Muse prototype's LeaderboardPanel: month picker,
 * leader/winner hero, board rows ranked by improvement only, pupils
 * off the board with the reason, confirm-winner box (coach only,
 * passed in as confirmForm), past winners. No overall-best board
 * anywhere — this board ranks by improvement, never by the highest
 * Combine score.
 *
 * The voucher status of an award is shown only when the caller
 * knows it (the coach page loads every reward; the pupil page only
 * loads their own) — otherwise the chip just says the voucher was
 * issued.
 */
export type PastAwardView = {
  award: LeaderboardAwardRow;
  winnerName: string;
  isMe: boolean;
  /** null when the voucher status is not visible to this viewer. */
  rewardStatus: "pending" | "available" | "used" | null;
  rewardCode: string | null;
};

export default function LeaderboardBoard({
  basePath,
  months,
  selected,
  sourceTabs,
  selectedSource,
  scoreNoun = "Combine score",
  testNoun = "Combine test",
  board,
  offBoard,
  award,
  awardWinnerName,
  awardRewardStatus,
  awardRewardCode,
  eligibleLeader,
  isCoach,
  meId,
  pastAwards,
  confirmForm,
  bare = false,
}: {
  basePath: string;
  months: string[];
  selected: string;
  /** One tab per test source with tests; hidden when only one source. */
  sourceTabs?: { id: string; label: string; href: string }[];
  selectedSource?: string;
  /** "Combine score" / "FS Skills score" / "Dynamic Handicap"… */
  scoreNoun?: string;
  /** "Combine test" / "Skills Assessment"… */
  testNoun?: string;
  board: BoardRow[];
  offBoard: Array<{ pupil: PupilLite; note: string }>;
  award: LeaderboardAwardRow | null;
  awardWinnerName: string | null;
  awardRewardStatus: "pending" | "available" | "used" | null;
  awardRewardCode: string | null;
  eligibleLeader: BoardRow | null;
  isCoach: boolean;
  meId: string | null;
  pastAwards: PastAwardView[];
  /** Coach confirm-winner form; only rendered when there is an
   * eligible winner and the month is not already confirmed. */
  confirmForm?: ReactNode;
  /** Rendered inside the merged Rewards page: skip the page
   * header (the Rewards page has its own) — the board section
   * heading is the SettingsSection title instead. */
  bare?: boolean;
}) {
  const isCurrent = selected === currentMonthKey();
  const label = monthLabelOf(selected);
  const leader = board[0] ?? null;
  const topPupil = award
    ? awardWinnerName
    : leader
      ? (leader.pupil.full_name ?? leader.pupil.email)
      : null;
  const topIsMe = award
    ? meId != null && award.pupil_id === meId
    : leader != null && leader.pupil.id === meId;
  const topBase = award ? award.base_score : (leader?.base.total_score ?? 0);
  const topLatest = award ? award.latest_score : (leader?.latest.total_score ?? 0);
  const topImprovement = award ? award.improvement : (leader?.improvement ?? 0);
  const topPupilRow = award
    ? null
    : leader;
  const topIsPaid = leader ? leader.pupil.pupil_tier === "paid" : null;

  return (
    <div className="space-y-5">
      {!bare ? (
        <section className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-masters-800">Most Improved leaderboard</h1>
            <p className="text-sm text-slate-500">
              Ranked purely by who improved their {scoreNoun} most in the month — never by
              the highest score. The winner gets 10% off their next package, issued through
              Rewards. Free pupils can top the board on improvement, but the voucher goes to
              the most improved pupil on the Paid plan.
            </p>
          </div>
          <Link href={isCoach ? "/coach" : "/pupil"} className="text-sm font-semibold text-masters-700 underline">
            ← Dashboard
          </Link>
        </section>
      ) : null}

      {sourceTabs && sourceTabs.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a tracking system for the leaderboard">
          {sourceTabs.map((tab) => (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={selectedSource === tab.id ? "true" : undefined}
              className={`rounded-full px-3 py-1 text-sm font-bold ${
                selectedSource === tab.id
                  ? "bg-masters-700 text-white shadow"
                  : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a month for the leaderboard">
        {months.map((key) => (
          <Link
            key={key}
            href={basePath.includes("?") ? `${basePath}&month=${key}` : `${basePath}?month=${key}`}
            aria-current={selected === key ? "true" : undefined}
            className={`rounded-full px-3 py-1 text-sm font-bold ${
              selected === key
                ? "bg-masters-700 text-white shadow"
                : "border border-slate-200 bg-white text-slate-700"
            }`}
          >
            {monthLabelOf(key)}
            {key === currentMonthKey() ? " · this month" : ""}
          </Link>
        ))}
      </div>

      {topPupil ? (
        <section
          aria-label={award ? `${label} winner` : `${label} leader`}
          className={`card ${award ? "border-yellow-500 bg-amber-50" : "bg-masters-700 text-white"}`}
        >
          <p className={`text-sm font-bold tracking-wide ${award ? "text-amber-800" : "text-white/85"}`}>
            {award
              ? `🏆 ${label.toUpperCase()} WINNER`
              : isCurrent
                ? `🏆 LEADING ${label.toUpperCase()} SO FAR`
                : `🏆 ${label.toUpperCase()} — WINNER TO CONFIRM`}
          </p>
          <p className={`font-display mt-1 text-3xl leading-9 ${award ? "text-slate-900" : "text-white"}`}>
            {topPupil}
            {topIsMe ? " — that's you!" : ""}
          </p>
          <p className={`mt-1 text-sm leading-6 ${award ? "text-slate-700" : "text-white/90"}`}>
            {scoreNoun} {fmtScoreNum(topBase)} → {fmtScoreNum(topLatest)} ·{" "}
            <span className="font-bold">{fmtImprovement(topImprovement)} this month</span>
          </p>
          {award ? (
            <p className="mt-3 w-fit rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-200">
              {awardRewardStatus === "used"
                ? "10% voucher used ✓"
                : awardRewardStatus === "available"
                  ? `10% voucher ready in Rewards${awardRewardCode ? ` · code ${awardRewardCode}` : ""}`
                  : awardRewardStatus === "pending"
                    ? "10% voucher issued — waiting for the coach to approve it in Rewards"
                    : "10% voucher issued in Rewards"}
            </p>
          ) : (
            <p className={`mt-3 text-sm leading-6 ${award ? "text-slate-700" : "text-white/85"}`}>
              {isCurrent
                ? "The month isn't over — the board can still change. The confirmed winner gets the 10% voucher."
                : "The month is over — the winner just needs confirming to release the 10% voucher."}
              {topIsPaid === false && topPupilRow
                ? ` ${topPupilRow.pupil.full_name?.split(" ")[0] ?? "They"} ${topPupilRow.pupil.full_name ? "is" : "are"} on the Free plan, so the voucher goes to the most improved Paid pupil${eligibleLeader ? ` — currently ${eligibleLeader.pupil.full_name ?? eligibleLeader.pupil.email} on ${fmtImprovement(eligibleLeader.improvement)}` : ""}.`
                : ""}
            </p>
          )}
          {award && awardRewardStatus === "pending" && isCoach ? (
            <Link href="#approvals" className="btn-primary mt-3 inline-block w-auto px-4 py-2">
              Approve the voucher in Rewards →
            </Link>
          ) : null}
          {award && !isCoach && topIsMe && awardRewardStatus === "available" ? (
            <Link href="#ready-to-use" className="btn-primary mt-3 inline-block w-auto px-4 py-2">
              See your voucher in Rewards →
            </Link>
          ) : null}
        </section>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm leading-6 text-slate-500">
          No improvements posted for {label} yet. A {testNoun} re-test is how you get on this
          board — your improvement is measured from your last test before the month.
        </p>
      )}

      {board.length > 0 ? (
        <ol className="space-y-2">
          {board.map((row, idx) => {
            const isWinner = award?.pupil_id === row.pupil.id;
            const isLeader = !award && eligibleLeader?.pupil.id === row.pupil.id;
            const isMe = !isCoach && meId === row.pupil.id;
            const isFree = row.pupil.pupil_tier !== "paid";
            return (
              <li
                key={row.pupil.id}
                className={`card flex items-center gap-3 p-3.5 ${isWinner || isLeader ? "border-yellow-500" : ""}`}
              >
                <span
                  aria-hidden
                  className={`font-display w-7 shrink-0 text-center text-2xl ${idx === 0 ? "text-amber-600" : "text-slate-400"}`}
                >
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800">
                    {row.pupil.full_name ?? row.pupil.email}
                    {isMe ? (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">You</span>
                    ) : null}
                    {isWinner ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">🏆 Winner</span>
                    ) : isLeader ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                        {isCurrent ? "Leading the voucher race" : "Top eligible"}
                      </span>
                    ) : null}
                    {isFree ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">
                        Free · view only
                      </span>
                    ) : null}
                  </span>
                  <span className="block truncate text-sm text-slate-500">
                    {fmtScoreNum(row.base.total_score)} ({row.base.test_date}) →{" "}
                    {fmtScoreNum(row.latest.total_score)} ({row.latest.test_date})
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span
                    className={`font-display block text-[26px] leading-7 ${
                      row.improvement > 0
                        ? "text-green-700"
                        : row.improvement < 0
                          ? "text-red-600"
                          : "text-slate-400"
                    }`}
                  >
                    {fmtImprovement(row.improvement)}
                  </span>
                  <span className="block text-xs font-medium text-slate-500">improvement</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {offBoard.length > 0 ? (
        <SettingsSection
          title={`${offBoard.length} pupil${offBoard.length === 1 ? "" : "s"} off the board`}
          contentClassName="space-y-1.5 pt-3"
        >
          <ul className="space-y-1.5">
            {offBoard.map(({ pupil, note }) => (
              <li key={pupil.id} className="flex items-center gap-3 px-1.5 text-sm text-slate-500">
                <span>
                  <span className="font-medium text-slate-800">{pupil.full_name ?? pupil.email}</span>
                  {!isCoach && meId === pupil.id ? " (you)" : ""} — {note}
                </span>
              </li>
            ))}
          </ul>
        </SettingsSection>
      ) : null}

      {isCoach && !award && confirmForm ? (
        <div className="rounded-xl border border-yellow-500 bg-white p-4">
          {leader && leader.pupil.pupil_tier !== "paid" && eligibleLeader && leader.pupil.id !== eligibleLeader.pupil.id ? (
            <p className="mb-3 text-sm leading-6 text-slate-500">
              {(leader.pupil.full_name ?? leader.pupil.email)} tops the board on{" "}
              {fmtImprovement(leader.improvement)} but is on the Free plan — view-only — so
              the voucher goes to the most improved Paid pupil.
            </p>
          ) : null}
          {confirmForm}
        </div>
      ) : null}
      {isCoach && !award && !confirmForm && board.length > 0 ? (
        <p className="card box-dark text-sm leading-6 text-slate-500">
          No Paid pupil in the group improved their {scoreNoun} in {label}, so there&rsquo;s
          no winner to confirm this month.
        </p>
      ) : null}

      {pastAwards.length > 0 ? (
        <SettingsSection
          title={`Past winners — ${monthLabelOf(pastAwards[0].award.month)}`}
          contentClassName="space-y-2 pt-3"
        >
          <ul className="space-y-2">
            {pastAwards.map((a) => (
              <li key={a.award.id} className="card box-dark flex items-center gap-3 p-3.5">
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-base">
                  🏆
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-slate-800">
                    {monthLabelOf(a.award.month)} — {a.winnerName}
                    {a.isMe ? " (you)" : ""}
                  </span>
                  <span className="block text-sm text-slate-500">
                    {fmtScoreNum(a.award.base_score)} → {fmtScoreNum(a.award.latest_score)} ·{" "}
                    {fmtImprovement(a.award.improvement)}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                    a.rewardStatus === "available"
                      ? "bg-green-100 text-green-800"
                      : a.rewardStatus === "used"
                        ? "bg-slate-100 text-slate-500"
                        : a.rewardStatus === "pending"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {a.rewardStatus === "available"
                    ? "Voucher ready"
                    : a.rewardStatus === "used"
                      ? "Voucher used"
                      : a.rewardStatus === "pending"
                        ? "Voucher pending"
                        : "Voucher issued"}
                </span>
              </li>
            ))}
          </ul>
        </SettingsSection>
      ) : null}
    </div>
  );
}
