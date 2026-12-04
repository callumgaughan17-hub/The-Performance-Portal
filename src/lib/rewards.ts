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
 *  * Free coffee: every drill set for the current week (created
 *    in the real Mon–Sun week) ticked off earns a free coffee.
 *    Paid-tier only, at most one per week.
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

/* ------------------------------------------------------------------ */
/* Per-coach reward settings (supabase/schema-rewards-settings.sql).  */
/*                                                                     */
/* Each coach can set their own reward for each trigger — the type    */
/* (% off, fixed £ off, free coffee, or a custom reward of their      */
/* own wording), the value, and how long the voucher lasts — or       */
/* switch a trigger off entirely. Until the SQL is run (or a coach    */
/* has saved nothing) the defaults below apply, which are the         */
/* prototype's values exactly, so nothing changes for a coach who     */
/* never touches Settings. A "free lesson" is NOT a reward type: a    */
/* coach who wants one writes it as a custom reward (see the          */
/* `custom` type) — there are no credit mechanics in this pass.       */
/* ------------------------------------------------------------------ */

export type CoachRewardType = "percent_off" | "fixed_off" | "coffee" | "custom";

export type CoachRewardSetting = {
  coach_id: string;
  trigger: RewardKind;
  enabled: boolean;
  reward_type: CoachRewardType;
  percent_off: number | null;
  amount_off_pence: number | null;
  label: string | null;
  expiry_days: number;
};

/** The prototype's values, per trigger — the fallback everywhere. */
export const DEFAULT_REWARD_SETTINGS: Record<
  RewardKind,
  Omit<CoachRewardSetting, "coach_id">
> = {
  goal: {
    trigger: "goal",
    enabled: true,
    reward_type: "percent_off",
    percent_off: 15,
    amount_off_pence: null,
    label: null,
    expiry_days: 90,
  },
  coffee: {
    trigger: "coffee",
    enabled: true,
    reward_type: "coffee",
    percent_off: null,
    amount_off_pence: null,
    label: null,
    expiry_days: 30,
  },
  referral: {
    trigger: "referral",
    enabled: true,
    reward_type: "percent_off",
    percent_off: 10,
    amount_off_pence: null,
    label: null,
    expiry_days: 90,
  },
  leaderboard: {
    trigger: "leaderboard",
    enabled: true,
    reward_type: "percent_off",
    percent_off: 10,
    amount_off_pence: null,
    label: null,
    expiry_days: 90,
  },
};

const REWARD_KINDS: RewardKind[] = ["goal", "coffee", "referral", "leaderboard"];

function defaultSettingsFor(coachId: string): Record<RewardKind, CoachRewardSetting> {
  return {
    goal: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.goal },
    coffee: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.coffee },
    referral: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.referral },
    leaderboard: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.leaderboard },
  };
}

/** Format pence as pounds: whole pounds without decimals (£10),
 * decimals only when needed (£10.50). */
export function formatPounds(pence: number): string {
  if (pence % 100 === 0) return `£${pence / 100}`;
  return `£${(pence / 100).toFixed(2)}`;
}

/**
 * What the reward is, in words — a custom label wins, otherwise the
 * value in plain English. Used in titles and in the claim sentence.
 */
export function rewardDisplayText(s: CoachRewardSetting): string {
  const label = s.label?.trim();
  if (label) return label;
  switch (s.reward_type) {
    case "percent_off":
      return s.percent_off != null
        ? `${s.percent_off}% off your next package`
        : "Custom reward";
    case "fixed_off":
      return s.amount_off_pence != null
        ? `${formatPounds(s.amount_off_pence)} off your next package`
        : "Custom reward";
    case "coffee":
      return "Free coffee";
    case "custom":
      return "Custom reward";
  }
}

/**
 * The voucher title. A custom label wins; a setting that still
 * matches the default for its trigger (same type and same value)
 * keeps the exact title vouchers have always had; anything else
 * gets "<Kind> — <what it is>".
 */
export function rewardTitle(kind: RewardKind, s: CoachRewardSetting): string {
  const label = s.label?.trim();
  if (label) return label;
  const d = DEFAULT_REWARD_SETTINGS[kind];
  if (
    s.reward_type === d.reward_type &&
    s.percent_off === d.percent_off &&
    s.amount_off_pence === d.amount_off_pence
  ) {
    return REWARD_TITLES[kind];
  }
  return `${rewardKindLabel(kind)} — ${rewardDisplayText(s)}`;
}

/**
 * The claim instruction appended to every issued voucher's
 * description (after the trigger-specific facts the call site
 * passed in). Percent / fixed-£ rewards are claimed against the
 * next package, coffee at the clubhouse counter, a custom reward
 * from the coach — the old hardcoded "15% / 10% comes off"
 * wording lives nowhere now.
 */
export function rewardSentence(s: CoachRewardSetting): string {
  switch (s.reward_type) {
    case "percent_off":
    case "fixed_off":
      return `Show this code when you buy your next package — ${rewardDisplayText(s)}.`;
    case "coffee":
      return "Show this code at the clubhouse counter for a free coffee.";
    case "custom":
      return "Show this code to your coach to claim it.";
  }
}

/**
 * One coach's settings for all four triggers. Error-tolerant by
 * design: on ANY error, a missing table (the rewards-settings SQL
 * has not been run yet), or rows missing for some triggers, the
 * defaults fill in — issuing a reward never breaks because the
 * settings table is absent.
 */
export async function getCoachRewardSettings(
  client: SupabaseClient,
  coachId: string,
): Promise<Record<RewardKind, CoachRewardSetting>> {
  const fallback = defaultSettingsFor(coachId);
  try {
    const { data, error } = await client
      .from("coach_reward_settings")
      .select("*")
      .eq("coach_id", coachId);
    if (error || !data) return fallback;
    for (const row of data as CoachRewardSetting[]) {
      if (!REWARD_KINDS.includes(row.trigger)) continue;
      fallback[row.trigger] = {
        coach_id: coachId,
        trigger: row.trigger,
        enabled: row.enabled !== false,
        reward_type: row.reward_type,
        percent_off: row.percent_off ?? null,
        amount_off_pence: row.amount_off_pence ?? null,
        label: row.label ?? null,
        expiry_days:
          typeof row.expiry_days === "number" && row.expiry_days >= 1
            ? row.expiry_days
            : DEFAULT_REWARD_SETTINGS[row.trigger].expiry_days,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/** Single-trigger convenience over getCoachRewardSettings. */
export async function getCoachRewardSetting(
  client: SupabaseClient,
  coachId: string,
  kind: RewardKind,
): Promise<CoachRewardSetting> {
  return (await getCoachRewardSettings(client, coachId))[kind];
}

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
 *
 * The voucher itself comes from the pupil's coach's reward
 * setting for this trigger (getCoachRewardSettings — defaults
 * when the settings table has not been run yet): a disabled
 * trigger issues nothing ({ ok: false, reason: "disabled" }); the
 * title, discount and expiry all follow the setting, and the
 * description is the call site's trigger facts plus the setting's
 * claim sentence. Call sites must NOT hardcode a percentage or a
 * claim instruction in the description — issueReward appends it.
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
  const setting = await getCoachRewardSetting(admin, pupil.coach_id, kind);
  if (!setting.enabled) return { ok: false, reason: "disabled" };
  if (!kindAllowedForTier(kind, pupil.pupil_tier)) {
    return { ok: false, reason: "free-tier" };
  }
  const title = input.title ?? rewardTitle(kind, setting);
  const description = input.description
    ? `${input.description} ${rewardSentence(setting)}`
    : rewardSentence(setting);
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
        title,
        description,
        discount_percent:
          setting.reward_type === "percent_off" ? setting.percent_off : null,
        code,
        status: "pending",
        trigger_key: triggerKey,
        expires_at: plusDaysIso(setting.expiry_days),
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
        body: `You earned "${title}" — code ${code}. Your coach just needs to approve it in Rewards.`,
      });
      await createNotification({
        coachId: pupil.coach_id,
        pupilId: pupil.id,
        recipientRole: "coach",
        kind: "reward_earned",
        title: "Reward to approve",
        body: `${who} earned "${title}". Approve it in Rewards.`,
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
      description: `You reached your goal handicap of ${fmtHcp(Number(row.goal_handicap))}.`,
      triggerKey: `goal:${Number(row.goal_handicap)}`,
    });
  } catch (e) {
    console.error("maybeIssueGoalReward failed:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Coffee rule (prototype checkWeeklyReward): at least one drill
 * is set for the CURRENT week and every one of them is ticked off.
 * At most one coffee per calendar week (Monday key).
 *
 * "This week" is the real current week (Mon–Sun, by created_at) —
 * NOT the drill_assignments.week_label literal, which holds the
 * string "This week" on every row ever written and can never tell
 * weeks apart. The old week_label query let an uncompleted drill
 * from a past week block this week's coffee forever, and let a
 * coffee earned in an earlier week sit next to a "one drill left"
 * count for this week. Every surface that talks about "this week"
 * (dashboard counts, practice page, pupil drills, Rewards) now
 * reads the same created_at >= Monday set.
 */
export async function maybeIssueCoffeeReward(
  admin: SupabaseClient,
  pupil: ProfileRow,
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const { data } = await admin
      .from("drill_assignments")
      .select("completed, created_at")
      .eq("pupil_id", pupil.id);
    // Current week only (Mon–Sun, by created_at) — see the header
    // above: week_label is a literal that never rotates.
    const monday = weekMondayIso();
    const rows = ((data ?? []) as { completed: boolean; created_at: string | null }[]).filter(
      (r) => (r.created_at ?? "").slice(0, 10) >= monday,
    );
    if (rows.length === 0) return { ok: false, reason: "no-drills" };
    if (!rows.every((r) => r.completed)) {
      return { ok: false, reason: "not-all-done" };
    }
    return issueReward(admin, {
      pupil,
      kind: "coffee",
      description: "You ticked off every drill set for this week.",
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
