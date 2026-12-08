"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import { createNotification } from "@/lib/notify";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import {
  getOrCreateReferralCodeForPupil,
  issueReward,
  type RewardKind,
} from "@/lib/rewards";

/* ------------------------------------------------------------------ */
/* Stage 7 — Rewards                                                   */
/*                                                                     */
/* All actions return a result object instead of throwing, so a bad  */
/* save shows as a plain message on the form — never the generic     */
/* "Application error" page (the Stage 5/6 pattern).                 */
/*                                                                     */
/* Vouchers are earned automatically (goal reached in                */
/* saveTargetsGoals, free coffee when the week's drills are all      */
/* ticked off, referral when a referred player joins) and land as    */
/* 'pending'. The coach approves them (pending -> available) and     */
/* marks them 'used' when the pupil redeems the code.                */
/* ------------------------------------------------------------------ */

export type Stage7Result = {
  ok: boolean;
  error?: string;
  code?: string;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function intOrNull(fd: FormData, key: string): number | null {
  const raw = String(fd.get(key) ?? "").trim();
  if (raw === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

/** Coach approves a pending voucher — it becomes available to use. */
export async function approveReward(fd: FormData): Promise<Stage7Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches approve rewards. Sign in as a coach first." };
  }
  const rewardId = intOrNull(fd, "reward_id");
  if (rewardId == null || rewardId <= 0) {
    return { ok: false, error: "That reward was not found." };
  }
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot approve rewards.
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { data: reward } = await admin
    .from("rewards")
    .select("id, pupil_id, coach_id, status, title, code")
    .eq("id", rewardId)
    .single();
  if (!reward || reward.coach_id !== session.userId) {
    return { ok: false, error: "That reward is not one of your pupils'." };
  }
  if (reward.status !== "pending") {
    return { ok: false, error: "That reward is no longer waiting for approval." };
  }
  const { error } = await admin
    .from("rewards")
    .update({ status: "available" })
    .eq("id", rewardId)
    .eq("status", "pending");
  if (error) return { ok: false, error: error.message };
  // Tell the pupil their voucher is ready to use (best-effort).
  try {
    await createNotification({
      coachId: reward.coach_id,
      pupilId: reward.pupil_id,
      recipientRole: "pupil",
      kind: "reward_approved",
      title: "Reward approved — ready to use",
      body: `Your coach approved "${reward.title}". Your code is ${reward.code} — show it when you use it.`,
    });
  } catch (e) {
    console.error("reward_approved notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/coach/rewards");
  revalidatePath("/pupil/rewards");
  return { ok: true };
}

/** Coach marks an available voucher as used (the pupil redeemed it). */
export async function markRewardUsed(fd: FormData): Promise<Stage7Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches mark rewards as used. Sign in as a coach first." };
  }
  const rewardId = intOrNull(fd, "reward_id");
  if (rewardId == null || rewardId <= 0) {
    return { ok: false, error: "That reward was not found." };
  }
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot mark rewards used.
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { data: reward } = await admin
    .from("rewards")
    .select("id, coach_id, status")
    .eq("id", rewardId)
    .single();
  if (!reward || reward.coach_id !== session.userId) {
    return { ok: false, error: "That reward is not one of your pupils'." };
  }
  if (reward.status !== "available") {
    return { ok: false, error: "Only a reward that is ready to use can be marked as used." };
  }
  const { error } = await admin
    .from("rewards")
    .update({ status: "used", used_at: new Date().toISOString() })
    .eq("id", rewardId)
    .eq("status", "available");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/rewards");
  revalidatePath("/pupil/rewards");
  return { ok: true };
}

/**
 * Pupil's referral code — created lazily on first view (see
 * src/lib/rewards.ts). Called from the pupil Rewards page.
 */
export async function getOrCreateReferralCode(): Promise<Stage7Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    return { ok: false, error: "Sign in as a pupil first." };
  }
  const admin = createAdminClient();
  const code = await getOrCreateReferralCodeForPupil(admin, session.userId);
  if (!code) {
    return {
      ok: false,
      error:
        "Referrals are not set up yet — ask your coach to run the Stage 7 database update (supabase/schema-stage7.sql).",
    };
  }
  return { ok: true, code };
}

/**
 * Pupil records a player they have referred, by name (the Muse
 * prototype's flow): the row sits 'pending' until the coach
 * confirms the player joined (confirmReferral), which releases
 * the referrer's 10% voucher. The coach is notified so they know
 * to look out for the new player.
 */
export async function recordReferral(
  _prev: Stage7Result,
  fd: FormData,
): Promise<Stage7Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    return { ok: false, error: "Sign in as a pupil first." };
  }
  const referredName = str(fd, "referred_name");
  if (!referredName) {
    return { ok: false, error: "Add the name of the player you referred." };
  }
  if (referredName.length > 80) {
    return { ok: false, error: "That name is too long — keep it under 80 characters." };
  }
  const pupil = session.profile;
  if (!pupil.coach_id) {
    return { ok: false, error: "Join your coach first (you need an invite code) before recording a referral." };
  }
  const admin = createAdminClient();
  const { error } = await admin.from("referrals").insert({
    referrer_pupil_id: pupil.id,
    referred_pupil_id: null,
    coach_id: pupil.coach_id,
    code: "",
    referred_name: referredName,
    status: "pending",
  });
  if (error) return { ok: false, error: error.message };
  // Tell the coach (best-effort — the referral already saved).
  try {
    await createNotification({
      coachId: pupil.coach_id,
      pupilId: pupil.id,
      recipientRole: "coach",
      kind: "reward_earned",
      title: "New referral recorded",
      body: `${pupil.full_name ?? pupil.email} referred ${referredName}. Confirm in Rewards when they join to release the 10% reward.`,
    });
  } catch (e) {
    console.error("referral notification failed:", e instanceof Error ? e.message : e);
  }
  revalidatePath("/pupil/rewards");
  revalidatePath("/coach/rewards");
  return { ok: true };
}

/**
 * Coach confirms a referred player has joined: the referral
 * becomes 'confirmed' and the referrer earns their 10% voucher
 * (pending, so the coach approves it with the rest). Safe to call
 * twice — confirming an already-confirmed referral does nothing
 * and never issues a second voucher (the referral id is the
 * voucher's trigger key).
 */
export async function confirmReferral(fd: FormData): Promise<Stage7Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches confirm referrals. Sign in as a coach first." };
  }
  const referralId = intOrNull(fd, "referral_id");
  if (referralId == null || referralId <= 0) {
    return { ok: false, error: "That referral was not found." };
  }
  const admin = createAdminClient();
  // Coach billing — a frozen coach cannot confirm referrals.
  if (!(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  const { data: referral } = await admin
    .from("referrals")
    .select("id, referrer_pupil_id, coach_id, referred_name, status")
    .eq("id", referralId)
    .single();
  if (!referral || referral.coach_id !== session.userId) {
    return { ok: false, error: "That referral is not one of your pupils'." };
  }
  if (referral.status === "confirmed") return { ok: true };
  const { error } = await admin
    .from("referrals")
    .update({ status: "confirmed", confirmed_at: new Date().toISOString() })
    .eq("id", referralId)
    .eq("status", "pending");
  if (error) return { ok: false, error: error.message };
  const referrer = await getScopedPupil(referral.referrer_pupil_id, session);
  if (referrer) {
    await issueReward(admin, {
      pupil: referrer,
      kind: "referral" as RewardKind,
      description: `${referral.referred_name} joined after your referral.`,
      triggerKey: `referral:${referralId}`,
    });
  }
  revalidatePath("/coach/rewards");
  revalidatePath("/pupil/rewards");
  return { ok: true };
}
