/**
 * Stage 7 — Rewards helpers.
 *
 * Ported from the Muse prototype (client/src/App.tsx RewardsHub +
 * server/src/actions.ts checkGoalReward / checkWeeklyReward /
 * recordReferral / confirmReferral). The prototype's rules, kept
 * exactly:
 *
 *  * Goal reached: current handicap <= goal handicap (Targets &
 *    Goals) earns 15% off the next package. Paid-tier only.
 *  * Free coffee: every drill set for the week (week_label
 *    'This week') ticked off earns a free coffee. Paid-tier only,
 *    at most one per week.
 *  * Referral: a player who joins with your code earns you 10% off
 *    the next package. Free and Paid alike.
 *  * Every earned voucher starts 'pending' — the coach approves it
 *    (pending -> available) in Rewards, then marks it 'used' when
 *    the pupil redeems it. The prototype's coach-issued rewards
 *    land 'available' straight away; the hosted app keeps the
 *    approve step for earned rewards too, so nothing is spendable
 *    before the coach has seen it.
 *
 * Expiry (prototype values): goal 90 days, coffee 30 days,
 * referral 90 days, leaderboard 90 days.
 *
 * Tier rule (src/lib/pricing.ts): Free pupils earn referral
 * rewards only; Paid pupils earn the full set. Free pupils still
 * tick drills off and chase their goal — the reward just does not
 * land until they are on Paid.
 *
 * Dedupe: every issue carries a trigger_key ('goal:<goal hcp>',
 * 'coffee:<Monday of the week>', 'referral:<referrals row id>').
 * issueReward refuses to create a second live (pending /
 * available) voucher for the same trigger, so a double-tap or a
 * re-save can never earn the same reward twice.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createNotification } from "@/lib/notify";
import type { ProfileRow } from "@/lib/stage2";

export type RewardKind = "goal" | "coffee" | "referral" | "leaderboard";

export type RewardRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  kind: RewardKind;
  title: string;
  description: string;
  discount_percent: number | null;
  code: string;
  status: "pending" | "available" | "used";
  trigger_key: string | null;
  expires_at: string | null;
  created_at: string;
  used_at: string | null;
};

export type ReferralRow = {
  id: number;
  referrer_pupil_id: string;
  referred_pupil_id: string | null;
  coach_id: string | null;
  code: string;
  referred_name: string;
  status: "pending" | "confirmed";
  created_at: string;
  confirmed_at: string | null;
};

/** Days a voucher stays valid, by kind (prototype values). */
export const REWARD_EXPIRY_DAYS: Record<RewardKind, number> = {
  goal: 90,
  coffee: 30,
  referral: 90,
  leaderboard: 90,
};

export const REWARD_TITLES: Record<RewardKind, string> = {
  goal: "Goal reached — 15% off your next package",
  coffee: "Free coffee — all drills done this week",
  referral: "Referral reward — 10% off your next package",
  leaderboard: "Most Improved winner — 10% off your next package",
};

export const REWARD_DISCOUNTS: Record<RewardKind, number | null> = {
  goal: 15,
  coffee: null,
  referral: 10,
  leaderboard: 10,
};

export function rewardKindLabel(kind: RewardKind): string {
  switch (kind) {
    case "goal":
      return "Goal reached";
    case "coffee":
      return "Weekly practice";
    case "referral":
      return "Referral";
    case "leaderboard":
      return "Most Improved winner";
  }
}

/** A voucher is past its date when it is not used and expires_at is before today. */
export function isRewardExpired(reward: Pick<RewardRow, "status" | "expires_at">): boolean {
  return (
    reward.status !== "used" &&
    reward.expires_at != null &&
    reward.expires_at !== "" &&
    reward.expires_at < todayIso()
  );
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function plusDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday (ISO date) of the week containing `date` — the coffee dedupe key. */
export function weekMondayIso(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sunday
  d.setDate(d.getDate() - ((day + 6) % 7));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomSuffix(length = 6): string {
  return Array.from({ length }, () =>
    CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length)),
  ).join("");
}

/** Voucher code, e.g. TPP-RWD-ABC123. Unique (rewards.code). */
export function generateRewardCode(): string {
  return `TPP-RWD-${randomSuffix()}`;
}

/** Referral code, e.g. TPP-REF-ABC123. Distinct from coach invite
 * codes (TPP-XXXXXX) so the two are never confused on the join page. */
export function generateReferralCode(): string {
  return `TPP-REF-${randomSuffix()}`;
}

/** Goal / coffee / leaderboard rewards are Paid-tier only; referrals
 * are for everyone (src/lib/pricing.ts: Free = referral-only). */
export function kindAllowedForTier(
  kind: RewardKind,
  tier: ProfileRow["pupil_tier"],
): boolean {
  if (kind === "referral") return true;
  return tier === "paid";
}

/**
 * Issue a voucher (status 'pending') for a pupil, unless a live
 * voucher for the same trigger already exists. Best-effort: never
 * throws — returns { ok: false } with a reason instead, so the
 * action that triggered it (saving goals, ticking a drill, joining)
 * never breaks because a reward could not be issued. When the
 * Stage 7 SQL has not been run yet the rewards table does not
 * exist; the insert errors and the caller carries on.
 */
export async function issueReward(
  admin: SupabaseClient,
  input: {
    pupil: ProfileRow;
    kind: RewardKind;
    title?: string;
    description?: string;
    triggerKey: string;
  },
): Promise<{ ok: boolean; rewardId?: number; reason?: string }> {
  const { pupil, kind, triggerKey } = input;
  if (!pupil.coach_id) return { ok: false, reason: "no-coach" };
  if (!kindAllowedForTier(kind, pupil.pupil_tier)) {
    return { ok: false, reason: "free-tier" };
  }
  try {
    const { data: existing } = await admin
      .from("rewards")
      .select("id, status")
      .eq("pupil_id", pupil.id)
      .eq("kind", kind)
      .eq("trigger_key", triggerKey)
      .in("status", ["pending", "available"]);
    if (existing && existing.length > 0) {
      return { ok: false, reason: "already-issued" };
    }
    const code = generateRewardCode();
    const { data: row, error } = await admin
      .from("rewards")
      .insert({
        pupil_id: pupil.id,
        coach_id: pupil.coach_id,
        kind,
        title: input.title ?? REWARD_TITLES[kind],
        description: input.description ?? "",
        discount_percent: REWARD_DISCOUNTS[kind],
        code,
        status: "pending",
        trigger_key: triggerKey,
        expires_at: plusDaysIso(REWARD_EXPIRY_DAYS[kind]),
      })
      .select("id")
      .single();
    if (error || !row) {
      console.error("issueReward insert failed:", error?.message);
      return { ok: false, reason: "insert-failed" };
    }
    const rewardId = (row as { id: number }).id;
    // Tell both sides a voucher is waiting for approval. Email is
    // best-effort inside createNotification; a failure here never
    // undoes the voucher.
    try {
      const who = pupil.full_name ?? pupil.email;
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "pupil",
        kind: "reward_earned",
        title: "Reward earned",
        body: `You earned "${input.title ?? REWARD_TITLES[kind]}" — code ${code}. Your coach just needs to approve it in Rewards.`,
      });
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "reward_earned",
        title: "Reward to approve",
        body: `${who} earned "${input.title ?? REWARD_TITLES[kind]}". Approve it in Rewards.`,
      });
    } catch (e) {
      console.error(
        "reward_earned notification failed:",
        e instanceof Error ? e.message : e,
      );
    }
    return { ok: true, rewardId };
  } catch (e) {
    console.error("issueReward failed:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Goal rule (prototype checkGoalReward): the pupil's current
 * handicap has reached (is at or below) their goal handicap in
 * Targets & Goals. One voucher per goal handicap value — changing
 * the goal later and reaching the new one earns again.
 */
export async function maybeIssueGoalReward(
  admin: SupabaseClient,
  pupil: ProfileRow,
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const { data } = await admin
      .from("targets_goals")
      .select("current_handicap, goal_handicap")
      .eq("pupil_id", pupil.id)
      .single();
    const row = data as {
      current_handicap: number | null;
      goal_handicap: number | null;
    } | null;
    if (row == null) return { ok: false, reason: "no-goals" };
    if (row.current_handicap == null || row.goal_handicap == null) {
      return { ok: false, reason: "no-goals" };
    }
    if (Number(row.current_handicap) > Number(row.goal_handicap)) {
      return { ok: false, reason: "not-reached" };
    }
    return issueReward(admin, {
      pupil,
      kind: "goal",
      description: `You reached your goal handicap of ${fmtHcp(Number(row.goal_handicap))}. Show this code when you buy your next package and 15% comes off.`,
      triggerKey: `goal:${Number(row.goal_handicap)}`,
    });
  } catch (e) {
    console.error("maybeIssueGoalReward failed:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Coffee rule (prototype checkWeeklyReward): at least one drill
 * is set for this week and every one of them is ticked off.
 * At most one coffee per calendar week (Monday key).
 */
export async function maybeIssueCoffeeReward(
  admin: SupabaseClient,
  pupil: ProfileRow,
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const { data } = await admin
      .from("drill_assignments")
      .select("completed")
      .eq("pupil_id", pupil.id)
      .eq("week_label", "This week");
    const rows = (data ?? []) as { completed: boolean }[];
    if (rows.length === 0) return { ok: false, reason: "no-drills" };
    if (!rows.every((r) => r.completed)) {
      return { ok: false, reason: "not-all-done" };
    }
    return issueReward(admin, {
      pupil,
      kind: "coffee",
      description:
        "You ticked off every drill set for this week. Show this code at the clubhouse counter for a free coffee.",
      triggerKey: `coffee:${weekMondayIso()}`,
    });
  } catch (e) {
    console.error("maybeIssueCoffeeReward failed:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "failed" };
  }
}

/** Handicap display: 0 = Scratch, negatives as +figures. */
export function fmtHcp(v: number): string {
  if (v === 0) return "Scratch";
  if (v < 0) return `+${Math.abs(v)}`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/**
 * Lazily create the pupil's referral code the first time they open
 * Rewards (profiles.referral_code). Returns the existing code when
 * one is already set. Retries once on a (very unlikely) code
 * collision. Returns null when the Stage 7 SQL has not been run
 * yet (the column does not exist) — the page then hides the
 * referral section instead of breaking.
 */
export async function getOrCreateReferralCodeForPupil(
  admin: SupabaseClient,
  pupilId: string,
): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from("profiles")
      .select("referral_code")
      .eq("id", pupilId)
      .single();
    if (error || !data) return null;
    const existing = (data as { referral_code: string | null }).referral_code;
    if (existing) return existing;
    for (let attempt = 0; attempt < 2; attempt++) {
      const code = generateReferralCode();
      const { error: updateError } = await admin
        .from("profiles")
        .update({ referral_code: code })
        .eq("id", pupilId)
        .is("referral_code", null);
      if (!updateError) return code;
      // Collision or a race with another request — try a fresh code.
    }
    // Fall back to re-reading: another request may have set it.
    const { data: reread } = await admin
      .from("profiles")
      .select("referral_code")
      .eq("id", pupilId)
      .single();
    return (reread as { referral_code: string | null } | null)?.referral_code ?? null;
  } catch (e) {
    console.error(
      "getOrCreateReferralCodeForPupil failed:",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Error-tolerant reads for the Rewards pages (Stage 4 messages.ts   */
/* pattern): when schema-stage7.sql has not been run yet the tables   */
/* do not exist, and the pages show an empty list + a setup note     */
/* instead of breaking.                                                */
/* ------------------------------------------------------------------ */

/** Rewards for one pupil, newest first — [] when the table is missing. */
export async function getPupilRewardsSafe(
  supabase: SupabaseClient,
  pupilId: string,
): Promise<RewardRow[]> {
  try {
    const { data, error } = await supabase
      .from("rewards")
      .select("*")
      .eq("pupil_id", pupilId)
      .order("created_at", { ascending: false });
    if (error || !data) return [];
    return data as RewardRow[];
  } catch {
    return [];
  }
}

/** Referrals made by one pupil, newest first — [] when missing. */
export async function getPupilReferralsSafe(
  supabase: SupabaseClient,
  pupilId: string,
): Promise<ReferralRow[]> {
  try {
    const { data, error } = await supabase
      .from("referrals")
      .select("*")
      .eq("referrer_pupil_id", pupilId)
      .order("created_at", { ascending: false });
    if (error || !data) return [];
    return data as ReferralRow[];
  } catch {
    return [];
  }
}

/** Rewards for a coach's pupils, newest first — [] when missing. */
export async function getCoachRewardsSafe(
  supabase: SupabaseClient,
  pupilIds: string[],
): Promise<RewardRow[]> {
  if (pupilIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from("rewards")
      .select("*")
      .in("pupil_id", pupilIds)
      .order("created_at", { ascending: false });
    if (error || !data) return [];
    return data as RewardRow[];
  } catch {
    return [];
  }
}

/** Referrals made by a coach's pupils, newest first — [] when missing. */
export async function getCoachReferralsSafe(
  supabase: SupabaseClient,
  pupilIds: string[],
): Promise<ReferralRow[]> {
  if (pupilIds.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from("referrals")
      .select("*")
      .in("referrer_pupil_id", pupilIds)
      .order("created_at", { ascending: false });
    if (error || !data) return [];
    return data as ReferralRow[];
  } catch {
    return [];
  }
}
