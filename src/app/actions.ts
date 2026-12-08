"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { issueReward } from "@/lib/rewards";
import { startTrialIfEligible } from "@/lib/tiers";
import { isLaunchMonitor } from "@/lib/launch-monitor";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";
import type { ProfileRow } from "@/lib/stage2";

/** Sign the current user out. */
export async function signOut() {
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export type InviteCodeResult = {
  ok: boolean;
  /** The coach's invite code when the action succeeded. */
  code?: string;
  /** Plain-English failure reason, shown inline on the form. */
  error?: string;
};

/**
 * Coach creates (or re-uses) their invite code.
 * Code format: TPP-XXXXXX (6 random letters/digits).
 * Stage 1 only — no email is sent; the coach shares the code themselves.
 *
 * useFormState shape (prevState, formData) returning a result
 * object, like the Stage 6/7 actions: the old version returned the
 * code string directly and never revalidated, so a plain
 * <form action={createInviteCode}> in the server dashboard showed
 * the pending label, then reverted to the button with no code
 * until a manual page reload. Now the form reads the returned
 * code from state and shows it immediately, and the page is
 * revalidated so the stored code shows on the next render too.
 * Failures return { ok: false, error } instead of throwing, so a
 * bad save shows as a plain message — never the generic
 * "Application error" page.
 */
export async function createInviteCode(
  _prevState: InviteCodeResult,
  _formData: FormData,
): Promise<InviteCodeResult> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in first." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role, full_name, invite_code")
    .eq("id", user.id)
    .single();
  if (!profile || profile.role !== "coach") {
    return { ok: false, error: "Only coaches can create an invite code." };
  }
  if (profile.invite_code) {
    return { ok: true, code: profile.invite_code };
  }
  // Coach billing — a frozen coach cannot create a NEW invite code
  // (taking on new pupils is blocked when read-only). An existing
  // code above is still shown — it is a read, not a new join.
  const admin = createAdminClient();
  if (!(await coachCanWrite(admin, { id: profile.id }))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }

  const code = `TPP-${Array.from({ length: 6 }, () =>
    "ABCDEFGHJKMNPQRSTUVWXYZ23456789".charAt(
      Math.floor(Math.random() * 31)
    )
  ).join("")}`;

  const { error: inviteError } = await admin.from("invites").insert({
    code,
    coach_id: profile.id,
    coach_name: profile.full_name ?? "",
  });
  if (inviteError) return { ok: false, error: inviteError.message };

  const { error: profileError } = await admin
    .from("profiles")
    .update({ invite_code: code })
    .eq("id", profile.id);
  if (profileError) return { ok: false, error: profileError.message };
  revalidatePath("/coach");
  return { ok: true, code };
}

/**
 * Pupil joins a coach with an invite code.
 * Sets the pupil's coach_id, and (beta) leaves their tier as Free.
 * The coach's invite use count is incremented.
 *
 * Stage 7 — optional referral code: when a pupil joins quoting
 * another pupil's referral code (TPP-REF-XXXXXX), the referrer
 * must be a pupil of the SAME coach, and cannot be the joining
 * pupil themselves. A bad code stops the join with a plain message
 * (the pupil can retry without one); a good code creates a
 * 'confirmed' referrals row and issues the referrer a 10% voucher
 * (pending — the coach approves it in Rewards). With no referral
 * code the join works exactly as before.
 */
export async function joinCoachWithCode(code: string, referralCode?: string) {
  const clean = code.trim().toUpperCase();
  if (!clean) throw new Error("Enter an invite code.");
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in first.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role, full_name, email")
    .eq("id", user.id)
    .single();
  if (!profile || profile.role !== "pupil") {
    throw new Error("Only pupils join a coach with an invite code.");
  }

  const admin = createAdminClient();
  const { data: invite, error: inviteError } = await admin
    .from("invites")
    .select("code, coach_id, coach_name, max_uses, uses, expires_at")
    .eq("code", clean)
    .single();
  if (inviteError || !invite) throw new Error("That invite code was not found. Check it and try again.");
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    throw new Error("That invite code has expired. Ask your coach for a new one.");
  }
  if (invite.max_uses !== null && invite.uses >= invite.max_uses) {
    throw new Error("That invite code has already been used up.");
  }
  // Coach billing — a frozen coach cannot take on new pupils.
  if (!(await coachCanWrite(admin, { id: invite.coach_id }))) {
    throw new Error(
      "That coach isn't taking new pupils right now — their subscription is paused. Ask them to resubscribe, or join another coach.",
    );
  }

  // Validate the referral code BEFORE the join, so a bad code never
  // leaves a half-joined pupil. A missing Stage 7 column (SQL not
  // run yet) reads as "not found" — the join can still go ahead
  // without a code.
  const refClean = (referralCode ?? "").trim().toUpperCase();
  let referrer: ProfileRow | null = null;
  if (refClean) {
    const { data: found, error: refError } = await admin
      .from("profiles")
      .select("*")
      .eq("referral_code", refClean)
      .single();
    if (refError || !found || found.role !== "pupil") {
      throw new Error(
        "That referral code was not found (or referrals are not set up yet). Check it and try again — or leave it blank and join without one.",
      );
    }
    referrer = found as ProfileRow;
    if (referrer.id === profile.id) {
      throw new Error("That is your own referral code — leave it blank, or use a code from another pupil.");
    }
    if (referrer.coach_id !== invite.coach_id) {
      throw new Error(
        "That referral code belongs to a pupil of a different coach. Leave it blank, or use a code from one of this coach's pupils.",
      );
    }
  }

  // Join: link the pupil to the coach, and take the coach's
  // tracking system as the pupil's starting system (they can
  // change their own later on their profile page). A coach whose
  // system is not set yet (SQL not run) leaves the pupil's as-is.
  const { data: coachProfile } = await admin
    .from("profiles")
    .select("launch_monitor")
    .eq("id", invite.coach_id)
    .maybeSingle();
  const coachMonitor = (coachProfile as { launch_monitor?: unknown } | null)
    ?.launch_monitor;
  const { error: updateError } = await admin
    .from("profiles")
    .update({
      coach_id: invite.coach_id,
      ...(isLaunchMonitor(coachMonitor)
        ? { launch_monitor: coachMonitor }
        : {}),
    })
    .eq("id", profile.id);
  if (updateError) throw new Error(updateError.message);

  await admin
    .from("invites")
    .update({ uses: invite.uses + 1 })
    .eq("code", clean);

  // Stage 7: the referral lands. Best effort after the join itself
  // has saved — a failure here must never un-join the pupil.
  if (referrer) {
    try {
      const joinerName = profile.full_name ?? profile.email;
      const { data: refRow, error: refInsertError } = await admin
        .from("referrals")
        .insert({
          referrer_pupil_id: referrer.id,
          referred_pupil_id: profile.id,
          coach_id: invite.coach_id,
          code: refClean,
          referred_name: joinerName,
          status: "confirmed",
          confirmed_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (refInsertError || !refRow) {
        console.error("referral row insert failed:", refInsertError?.message);
      } else {
        await issueReward(admin, {
          pupil: referrer,
          kind: "referral",
          description: `${joinerName} joined with your referral code.`,
          triggerKey: `referral:${(refRow as { id: number }).id}`,
        });
      }
    } catch (e) {
      console.error("referral reward failed:", e instanceof Error ? e.message : e);
    }
  }

  // 14-day free trial of Paid — first join only. Best effort after
  // the join itself has saved: a failure here must never un-join
  // the pupil (same rule as the referral block above).
  try {
    await startTrialIfEligible(admin, profile.id, invite.coach_id);
  } catch (e) {
    console.error("trial start failed:", e instanceof Error ? e.message : e);
  }

  return invite.coach_name || "your coach";
}
