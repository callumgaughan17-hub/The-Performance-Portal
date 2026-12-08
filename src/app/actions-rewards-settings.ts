"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  rewardKindLabel,
  type CoachRewardSetting,
  type CoachRewardType,
  type RewardKind,
} from "@/lib/rewards";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/**
 * Per-coach reward settings actions (/coach/settings — Rewards section,
 * built separately; this file is only the data + wiring half).
 *
 * All actions return a result object instead of throwing, so a bad
 * save shows as a plain message on the page — never the generic
 * "Application error" page (the Stage 11 pattern). Coach-only:
 * they re-check the caller's role via getSessionProfile and write
 * only rows for the coach's own id.
 *
 * The rows these actions write only exist once
 * supabase/schema-rewards-settings.sql has been run; until then the
 * upsert fails and returns its error instead of crashing — and
 * issueReward keeps issuing the default rewards in the meantime
 * (src/lib/rewards.ts falls back to DEFAULT_REWARD_SETTINGS).
 */
export type RewardSettingsResult = {
  ok: boolean;
  error?: string;
};

const TRIGGERS: RewardKind[] = ["goal", "coffee", "referral", "leaderboard"];

const REWARD_TYPES: CoachRewardType[] = ["percent_off", "fixed_off", "coffee", "custom"];

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

/** Parse one trigger's form fields into a setting row, or an error. */
function parseTrigger(
  fd: FormData,
  trigger: RewardKind,
  coachId: string,
): { setting: CoachRewardSetting } | { error: string } {
  const label = rewardKindLabel(trigger);
  const enabled = fd.get(`${trigger}_enabled`) === "on";
  const type = str(fd, `${trigger}_type`);
  if (!REWARD_TYPES.includes(type as CoachRewardType)) {
    return { error: `${label} reward: pick a reward type first.` };
  }
  const rewardType = type as CoachRewardType;

  // Percent: required, a whole number 1–100, when the type is % off.
  // NOTE: 0% is rejected here on purpose — the rewards table's
  // discount_percent CHECK requires >= 1, so a 0% voucher could
  // never be stored; a coach who wants "no discount" switches the
  // trigger off instead, or picks a custom reward.
  let percentOff: number | null = null;
  if (rewardType === "percent_off") {
    const raw = str(fd, `${trigger}_percent`);
    const v = raw === "" ? NaN : Number(raw);
    if (!Number.isInteger(v) || v < 1 || v > 100) {
      return {
        error: `${label} reward: the discount must be a whole number from 1 to 100.`,
      };
    }
    percentOff = v;
  }

  // Fixed £ amount: required, over £0 and at most £500, when the
  // type is fixed £ off. Pounds in the form, pence in the table.
  let amountOffPence: number | null = null;
  if (rewardType === "fixed_off") {
    const raw = str(fd, `${trigger}_amount`);
    const pounds = raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(pounds) || pounds <= 0 || pounds > 500) {
      return {
        error: `${label} reward: the amount must be more than £0 and no more than £500.`,
      };
    }
    amountOffPence = Math.round(pounds * 100);
  }

  // Label: required for a custom reward (it IS the reward), optional
  // otherwise — it overrides the default title / wording when set.
  // Empty trims to null, so clearing the box restores the default.
  const rawLabel = str(fd, `${trigger}_label`);
  if (rewardType === "custom" && !rawLabel) {
    return { error: `${label} reward: add a label — it is the reward itself.` };
  }
  if (rawLabel.length > 120) {
    return { error: `${label} reward: keep the label to 120 characters or fewer.` };
  }
  const rewardLabel = rawLabel === "" ? null : rawLabel;

  // Expiry: required, a whole number of days, 1–365.
  const expiryRaw = str(fd, `${trigger}_expiry`);
  const expiry = expiryRaw === "" ? NaN : Number(expiryRaw);
  if (!Number.isInteger(expiry) || expiry < 1 || expiry > 365) {
    return {
      error: `${label} reward: the expiry must be a whole number of days from 1 to 365.`,
    };
  }

  // A free coffee has no % and no £ amount, whatever was submitted.
  if (rewardType === "coffee") {
    percentOff = null;
    amountOffPence = null;
  }

  return {
    setting: {
      coach_id: coachId,
      trigger,
      enabled,
      reward_type: rewardType,
      percent_off: percentOff,
      amount_off_pence: amountOffPence,
      label: rewardLabel,
      expiry_days: expiry,
    },
  };
}

/**
 * Coach saves their own reward for every trigger (goal, coffee,
 * referral, leaderboard) in one go. All four rows are validated
 * first, then upserted together — a bad value in any one of them
 * saves none of them, so the form never half-saves.
 */
export async function saveRewardSettings(
  _prev: RewardSettingsResult,
  fd: FormData,
): Promise<RewardSettingsResult> {
  try {
    const session = await getSessionProfile();
    if (!session || session.profile.role !== "coach") {
      return { ok: false, error: "Only coaches can do that. Sign in as a coach first." };
    }
    // Coach billing — a frozen coach cannot change reward settings.
    if (!(await coachCanWrite(createAdminClient(), session.profile))) {
      return { ok: false, error: COACH_FROZEN_MESSAGE };
    }
    const coachId = session.userId;
    const rows: CoachRewardSetting[] = [];
    for (const trigger of TRIGGERS) {
      const parsed = parseTrigger(fd, trigger, coachId);
      if ("error" in parsed) return { ok: false, error: parsed.error };
      rows.push(parsed.setting);
    }
    const admin = createAdminClient();
    const { error } = await admin
      .from("coach_reward_settings")
      .upsert(rows, { onConflict: "coach_id,trigger" });
    if (error) {
      if (error.message.includes("does not exist")) {
        return {
          ok: false,
          error:
            "Rewards settings are not set up yet — run supabase/schema-rewards-settings.sql in Supabase first.",
        };
      }
      return { ok: false, error: error.message };
    }
    revalidatePath("/coach/settings");
    revalidatePath("/pupil/rewards");
    revalidatePath("/coach/rewards");
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not save your rewards — try again.",
    };
  }
}
