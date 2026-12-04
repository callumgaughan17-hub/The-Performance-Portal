import { approveReward, markRewardUsed } from "@/app/actions-stage7";
import { SubmitButton } from "@/app/submit-button";
import {
  isRewardExpired,
  rewardKindLabel,
  type RewardRow,
} from "@/lib/rewards";

function kindGlyph(kind: RewardRow["kind"]): string {
  switch (kind) {
    case "goal":
      return "★";
    case "coffee":
      return "✓";
    case "referral":
      return "⚑";
    case "leaderboard":
      return "🏆";
  }
}

function statusChip(reward: RewardRow): { label: string; cls: string } {
  if (isRewardExpired(reward)) {
    return { label: "Expired", cls: "bg-red-100 text-red-800" };
  }
  switch (reward.status) {
    case "available":
      return { label: "Ready to use", cls: "bg-green-100 text-green-800" };
    case "pending":
      return { label: "Waiting for coach approval", cls: "bg-amber-100 text-amber-800" };
    case "used":
      return { label: "Used", cls: "bg-slate-100 text-slate-600" };
  }
}

function fmtDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** One voucher card — shared by the coach and pupil Rewards pages.
 * Ported from the Muse prototype's RewardCard (same glyphs, labels,
 * status chips and approve / mark-used buttons). */
export default function RewardCard({
  reward,
  pupilName,
  role,
}: {
  reward: RewardRow;
  pupilName?: string;
  role: "coach" | "pupil";
}) {
  const expired = isRewardExpired(reward);
  const chip = statusChip(reward);
  return (
    <article
      className={`card space-y-2 ${reward.status === "available" && !expired ? "border-2 border-yellow-500" : ""} ${reward.status === "used" ? "opacity-75" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden
          className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-base font-bold text-amber-700"
        >
          {kindGlyph(reward.kind)}
        </span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
          {rewardKindLabel(reward.kind)}
        </span>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${chip.cls}`}>
          {chip.label}
        </span>
        {reward.discount_percent ? (
          <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-800">
            {reward.discount_percent}% off
          </span>
        ) : null}
      </div>
      <h3 className="font-display text-lg leading-6 text-masters-800">{reward.title}</h3>
      {pupilName ? (
        <p className="text-sm font-medium text-slate-500">For {pupilName}</p>
      ) : null}
      {reward.description ? (
        <p className="text-sm leading-6 text-slate-600">{reward.description}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg border border-dashed border-yellow-500 bg-amber-50 px-3 py-1.5 font-mono text-sm font-bold tracking-wide text-slate-800">
          {reward.code}
        </span>
        {/* The code is shown while pending, but it is NOT redeemable
          until the coach approves it (markRewardUsed refuses
          anything not "available", and no checkout path consumes a
          code directly). Say so on the card itself. */}
        {reward.status === "pending" ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
            Not usable until approved
          </span>
        ) : null}
        {reward.expires_at ? (
          <span className="text-xs font-medium text-slate-500">
            {reward.status === "used"
              ? `Was valid until ${fmtDay(reward.expires_at)}`
              : `Use by ${fmtDay(reward.expires_at)}`}
          </span>
        ) : null}
      </div>
      {!expired && reward.status === "pending" && role === "coach" ? (
        <form
          action={async (fd: FormData) => {
            "use server";
            await approveReward(fd);
          }}
        >
          <input type="hidden" name="reward_id" value={reward.id} />
          <SubmitButton className="btn-primary w-auto px-4 py-2" pendingLabel="Approving…">
            Approve &amp; issue
          </SubmitButton>
        </form>
      ) : null}
      {!expired && reward.status === "available" && role === "coach" ? (
        <form
          action={async (fd: FormData) => {
            "use server";
            await markRewardUsed(fd);
          }}
        >
          <input type="hidden" name="reward_id" value={reward.id} />
          <SubmitButton className="btn-secondary w-auto px-4 py-2" pendingLabel="Saving…">
            Mark as used
          </SubmitButton>
        </form>
      ) : null}
      {reward.status === "pending" && role === "pupil" ? (
        <p className="text-sm text-slate-500">
          Earned — your coach just needs to approve it, then the code is yours to use.
        </p>
      ) : null}
      {reward.status === "available" && role === "pupil" ? (
        <p className="text-sm text-slate-500">
          Show this code to your coach to claim it.
        </p>
      ) : null}
    </article>
  );
}
