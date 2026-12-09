"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  markCommissionMonthPaid,
  markCommissionMonthUnpaid,
} from "@/lib/commission-history";

/* ------------------------------------------------------------------ */
/* Commission history — mark a coach-month paid / unpaid (2026-12-09).
 *
 * Founders only (profiles.is_founder) — the owner page is the only
 * caller, and it is founders-only itself. Recording a payment
 * moves no money: it records that the founders paid the coach
 * (e.g. by bank transfer) so accounting can see what went out,
 * to whom, and when. The optional payment reference is the
 * transfer reference or similar, for the books.
 *
 * All actions return a result object instead of throwing, so a
 * bad save shows as a plain message on the page — never the
 * generic "Application error" page (the Stage 9 pattern).
 * ------------------------------------------------------------------ */

export type CommissionHistoryResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

async function requireFounder(): Promise<
  { ok: true; founderId: string } | { ok: false; error: string }
> {
  const session = await getSessionProfile();
  if (!session) {
    return { ok: false, error: "Sign in first." };
  }
  if (session.profile.is_founder !== true) {
    return { ok: false, error: "Only the founders can record commission payments." };
  }
  return { ok: true, founderId: session.userId };
}

function validMonth(month: string): boolean {
  return /^\d{4}-\d{2}$/.test(month);
}

/** Mark a coach's month as paid, with today's date, the founder
 * who marked it, and an optional payment reference. Only an
 * 'owed' row changes — marking a month that is already paid is
 * a no-op reported as an error, so a double-click cannot record
 * a payment twice. */
export async function markCommissionPaid(
  month: string,
  coachId: string,
  paymentReference?: string,
): Promise<CommissionHistoryResult> {
  const founder = await requireFounder();
  if (!founder.ok) return founder;
  if (!validMonth(month) || !coachId) {
    return { ok: false, error: "That month could not be marked as paid — try again." };
  }
  const admin = createAdminClient();
  const result = await markCommissionMonthPaid(admin, {
    month,
    coachId,
    paidBy: founder.founderId,
    paymentReference: paymentReference ?? null,
  });
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.error?.includes("42P01")
          ? "Commission history isn't set up yet — the migration needs running first."
          : `Could not mark that month as paid: ${result.error ?? "try again."}`,
    };
  }
  revalidatePath("/owner");
  return { ok: true, message: "Marked as paid." };
}

/** Undo a mistaken payment mark: back to 'owed', payment date,
 * founder and reference cleared. Only a 'paid' row changes. */
export async function markCommissionUnpaid(
  month: string,
  coachId: string,
): Promise<CommissionHistoryResult> {
  const founder = await requireFounder();
  if (!founder.ok) return founder;
  if (!validMonth(month) || !coachId) {
    return { ok: false, error: "That month could not be marked as unpaid — try again." };
  }
  const admin = createAdminClient();
  const result = await markCommissionMonthUnpaid(admin, { month, coachId });
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.error?.includes("42P01")
          ? "Commission history isn't set up yet — the migration needs running first."
          : `Could not mark that month as unpaid: ${result.error ?? "try again."}`,
    };
  }
  revalidatePath("/owner");
  return { ok: true, message: "Marked as unpaid." };
}
