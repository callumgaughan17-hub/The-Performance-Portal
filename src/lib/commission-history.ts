/**
 * Monthly commission history — the owner ledger (2026-12-09).
 *
 * The owner page (/owner) used to be a live snapshot only: what is
 * owed THIS month, read fresh on every visit, with no record kept.
 * This module is the ledger behind the new "Commission history"
 * section: one FROZEN row per coach per month (commission_months),
 * plus the pupils who counted towards it (commission_month_pupils),
 * so any month's figure can be audited and any coach can be paid
 * against it. Accounting reads the same rows: owed vs paid vs
 * outstanding, and what went out, to whom, and when.
 *
 * The commission rule is EXACTLY the owner page's live rule and
 * lives in one place only: £2 (200p) per genuinely paying pupil
 * per month, to the pupil's CURRENT coach. A pupil counts only
 * with a live Stripe subscription — hasActiveStripeSubscription
 * (stripe_subscription_id with status 'active' or 'trialing').
 * The 14-day free trial, gifted Paid and cancelled/expired rows
 * earn nothing; a pupil who cancelled at period end still counts
 * until the period runs out; past due / unpaid do not count.
 * Test accounts (email containing "-test@") never count, on
 * either side. Standalone pupils (no coach) earn no commission —
 * the £2 stays with the company. Founders ARE coaches for this:
 * Callum and Richard earn the £2 on their own paying pupils,
 * like any other coach.
 *
 * Snapshots are taken by the daily trial sweep (/api/trial-sweep)
 * on the 1st of each month, for the month just ended, and are
 * frozen afterwards — later cancellations never rewrite a
 * recorded month. The sweep only records a row for a coach who
 * had at least one paying pupil that month (nothing owed, nothing
 * to pay, nothing to record). The (month, coach_id) unique
 * constraint is the idempotency guard: a re-run skips months
 * already recorded.
 *
 * Every read/write here is error-tolerant about the tables not
 * existing yet (the migration runs separately in Supabase): the
 * history read returns `missing: true` and the owner page shows
 * the empty state; the snapshot reports `skipped: true` and the
 * sweep carries on with the trial work.
 */
import {
  hasActiveStripeSubscription,
  type AdminClient,
  type PupilSubscriptionRow,
} from "@/lib/tiers";

/** £2 per paying pupil per month — the same value as the owner
 * page's live snapshot (src/app/owner/page.tsx imports this now,
 * so the amount lives in one place). */
export const COMMISSION_PER_PAYING_PUPIL_PENCE = 200;

/** Test accounts (callumgaughan17+*-test@gmail.com) — excluded
 * from every figure, so they never inflate payouts. Same
 * "-test@" pattern as the owner page and the analytics exclusion. */
export function isTestAccount(email: string | null | undefined): boolean {
  return (email ?? "").includes("-test@");
}

export type CommissionMonthRow = {
  id: number;
  month: string;
  coach_id: string;
  paying_pupil_count: number;
  commission_pence: number;
  status: "owed" | "paid";
  paid_at: string | null;
  paid_by: string | null;
  payment_reference: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type CommissionMonthPupilRow = {
  id: number;
  month: string;
  coach_id: string;
  pupil_id: string;
  pupil_name: string | null;
};

/** One coach's slice of a month — what the snapshot computes and
 * what the dry-run reports, before anything is written. */
export type CoachCommissionSnapshot = {
  coachId: string;
  coachName: string;
  payingPupils: { id: string; name: string }[];
  commissionPence: number;
};

/** One ledger row for the owner page, with the coach name and the
 * pupil names joined in for the audit view. */
export type CommissionHistoryEntry = {
  month: string;
  coachId: string;
  coachName: string;
  payingPupilCount: number;
  commissionPence: number;
  status: "owed" | "paid";
  paidAt: string | null;
  paidBy: string | null;
  paymentReference: string | null;
  pupilNames: string[];
};

/** '2026-12' → 'December 2026'. */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
}

/** The month before `now`, as 'YYYY-MM' (UTC — the sweep runs on
 * UTC, so the month boundary is UTC too). */
export function previousMonthKey(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0-based: this month minus one
  const prev = new Date(Date.UTC(y, m - 1, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Pure computation — the rule, testable without Supabase              */
/* ------------------------------------------------------------------ */

type CoachInput = { id: string; full_name: string | null; email: string | null };
type PupilInput = {
  id: string;
  full_name: string | null;
  email: string | null;
  coach_id: string | null;
};

/**
 * The commission rule, as a pure function over plain rows: for
 * every real coach, the pupils currently paying through Stripe
 * (same hasActiveStripeSubscription rule as the owner page).
 * Test coaches and test pupils are excluded; standalone pupils
 * (coach_id null) are skipped; a coach with no paying pupils
 * still appears, with an empty list (the writer skips those).
 */
export function summariseCommission(
  coaches: CoachInput[],
  pupils: PupilInput[],
  subs: Map<string, PupilSubscriptionRow>,
): CoachCommissionSnapshot[] {
  const byCoach = new Map<string, PupilInput[]>();
  for (const pupil of pupils) {
    if (!pupil.coach_id) continue; // standalone — no coach to pay
    if (isTestAccount(pupil.email)) continue;
    const list = byCoach.get(pupil.coach_id) ?? [];
    list.push(pupil);
    byCoach.set(pupil.coach_id, list);
  }
  return coaches
    .filter((c) => !isTestAccount(c.email))
    .map((coach) => {
      const paying = (byCoach.get(coach.id) ?? []).filter((p) =>
        hasActiveStripeSubscription(subs.get(p.id) ?? null),
      );
      return {
        coachId: coach.id,
        coachName: coach.full_name ?? coach.email ?? "Coach",
        payingPupils: paying.map((p) => ({
          id: p.id,
          name: p.full_name ?? p.email ?? "Pupil",
        })),
        commissionPence:
          paying.length * COMMISSION_PER_PAYING_PUPIL_PENCE,
      };
    })
    .sort((a, b) => b.commissionPence - a.commissionPence || a.coachName.localeCompare(b.coachName));
}

/* ------------------------------------------------------------------ */
/* Snapshot — read live data, optionally write the frozen rows        */
/* ------------------------------------------------------------------ */

export type CommissionSnapshotResult = {
  ok: boolean;
  /** Tables not created yet — the migration has not been run. */
  skipped?: boolean;
  /** Dry run: computed, nothing written. */
  dryRun?: boolean;
  month: string;
  snapshots: CoachCommissionSnapshot[];
  /** Rows actually written (dry run: 0). */
  created: number;
  /** Coaches already recorded for this month. */
  alreadyRecorded: number;
  error?: string;
};

/** Compute what a snapshot for `month` would record, from live
 * data — the same reads as the owner page (coaches, pupils,
 * pupil_subscriptions). Pure computation, no writes. */
export async function computeCommissionSnapshots(
  admin: AdminClient,
  month: string,
): Promise<{ snapshots: CoachCommissionSnapshot[]; error?: string }> {
  const [{ data: coachRows, error: coachError }, { data: pupilRows, error: pupilError }, { data: subRows, error: subError }] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email")
        .eq("role", "coach")
        .order("full_name"),
      admin
        .from("profiles")
        .select("id, full_name, email, coach_id")
        .eq("role", "pupil")
        .order("created_at", { ascending: false }),
      admin
        .from("pupil_subscriptions")
        .select(
          "pupil_id, coach_id, stripe_subscription_id, status, cancel_at_period_end, current_period_end",
        ),
    ]);
  const firstError = coachError ?? pupilError ?? subError;
  if (firstError) return { snapshots: [], error: firstError.message };
  const subs = new Map<string, PupilSubscriptionRow>();
  for (const s of (subRows ?? []) as PupilSubscriptionRow[]) {
    subs.set(s.pupil_id, s);
  }
  return {
    snapshots: summariseCommission(
      (coachRows ?? []) as CoachInput[],
      (pupilRows ?? []) as PupilInput[],
      subs,
    ),
  };
}

/**
 * Snapshot a month: compute it, then — unless dryRun — write one
 * commission_months row per coach with at least one paying pupil,
 * plus one commission_month_pupils row per pupil who counted.
 * Idempotent: a (month, coach) already recorded is skipped, never
 * rewritten. A coach with no paying pupils gets no row (nothing
 * owed, nothing to pay). Returns `skipped: true` when the tables
 * do not exist yet, instead of throwing.
 */
export async function snapshotCommissionMonth(
  admin: AdminClient,
  month: string,
  opts?: { dryRun?: boolean },
): Promise<CommissionSnapshotResult> {
  const dryRun = opts?.dryRun === true;
  const { snapshots, error } = await computeCommissionSnapshots(admin, month);
  if (error) {
    // 42P01 = undefined table: the migration has not been run yet.
    if (String((error as { code?: string })?.code ?? error).includes("42P01")) {
      return { ok: true, skipped: true, dryRun, month, snapshots: [], created: 0, alreadyRecorded: 0 };
    }
    return { ok: false, dryRun, month, snapshots: [], created: 0, alreadyRecorded: 0, error };
  }
  if (dryRun) {
    return { ok: true, dryRun: true, month, snapshots, created: 0, alreadyRecorded: 0 };
  }
  const owed = snapshots.filter((s) => s.payingPupils.length > 0);
  if (!owed.length) {
    return { ok: true, month, snapshots, created: 0, alreadyRecorded: 0 };
  }
  // Idempotency: which (month, coach) pairs are already recorded.
  const { data: existing, error: existingError } = await admin
    .from("commission_months")
    .select("coach_id")
    .eq("month", month);
  if (existingError) {
    if (String((existingError as { code?: string })?.code ?? existingError.message).includes("42P01")) {
      return { ok: true, skipped: true, month, snapshots: [], created: 0, alreadyRecorded: 0 };
    }
    return { ok: false, month, snapshots, created: 0, alreadyRecorded: 0, error: existingError.message };
  }
  const recorded = new Set(((existing ?? []) as { coach_id: string }[]).map((r) => r.coach_id));
  let created = 0;
  let alreadyRecorded = 0;
  for (const snap of owed) {
    if (recorded.has(snap.coachId)) {
      alreadyRecorded++;
      continue;
    }
    const { error: insertError } = await admin.from("commission_months").insert({
      month,
      coach_id: snap.coachId,
      paying_pupil_count: snap.payingPupils.length,
      commission_pence: snap.commissionPence,
      status: "owed",
    });
    if (insertError) {
      // A concurrent run may have beaten us to it (unique
      // violation) — that month is recorded either way.
      if (String(insertError.code ?? "").includes("23505")) {
        alreadyRecorded++;
        continue;
      }
      return { ok: false, month, snapshots, created, alreadyRecorded, error: insertError.message };
    }
    created++;
    const pupilRows = snap.payingPupils.map((p) => ({
      month,
      coach_id: snap.coachId,
      pupil_id: p.id,
      pupil_name: p.name,
    }));
    const { error: pupilError } = await admin
      .from("commission_month_pupils")
      .upsert(pupilRows, { onConflict: "month,coach_id,pupil_id", ignoreDuplicates: true });
    if (pupilError) {
      // The month row is written; the audit rows are best-effort
      // from here — report it rather than failing the snapshot.
      return { ok: false, month, snapshots, created, alreadyRecorded, error: `Pupil audit rows failed: ${pupilError.message}` };
    }
  }
  return { ok: true, month, snapshots, created, alreadyRecorded };
}

/* ------------------------------------------------------------------ */
/* History read — error-tolerant when the tables do not exist yet     */
/* ------------------------------------------------------------------ */

export type CommissionHistoryResult = {
  /** True when the migration has not been run yet. */
  missing: boolean;
  rows: CommissionHistoryEntry[];
  error?: string;
};

/** Every recorded month, newest first, with coach names and the
 * pupil names who counted. Missing tables → { missing: true,
 * rows: [] } so the owner page shows its empty state. */
export async function getCommissionHistory(
  admin: AdminClient,
): Promise<CommissionHistoryResult> {
  const { data: months, error } = await admin
    .from("commission_months")
    .select("*")
    .order("month", { ascending: false })
    .order("commission_pence", { ascending: false });
  if (error) {
    if (String((error as { code?: string })?.code ?? error.message).includes("42P01")) {
      return { missing: true, rows: [] };
    }
    return { missing: false, rows: [], error: error.message };
  }
  const rows = (months ?? []) as CommissionMonthRow[];
  if (!rows.length) return { missing: false, rows: [] };
  const coachIds = [...new Set(rows.map((r) => r.coach_id))];
  const [{ data: coachRows }, { data: pupilRows }] = await Promise.all([
    admin.from("profiles").select("id, full_name, email").in("id", coachIds),
    admin
      .from("commission_month_pupils")
      .select("month, coach_id, pupil_name")
      .in("month", [...new Set(rows.map((r) => r.month))]),
  ]);
  const names = new Map<string, string>();
  for (const c of (coachRows ?? []) as { id: string; full_name: string | null; email: string | null }[]) {
    names.set(c.id, c.full_name ?? c.email ?? "Coach");
  }
  const pupilNames = new Map<string, string[]>();
  for (const p of (pupilRows ?? []) as { month: string; coach_id: string; pupil_name: string | null }[]) {
    const key = `${p.month}|${p.coach_id}`;
    const list = pupilNames.get(key) ?? [];
    if (p.pupil_name) list.push(p.pupil_name);
    pupilNames.set(key, list);
  }
  return {
    missing: false,
    rows: rows.map((r) => ({
      month: r.month,
      coachId: r.coach_id,
      coachName: names.get(r.coach_id) ?? "Coach",
      payingPupilCount: r.paying_pupil_count,
      commissionPence: r.commission_pence,
      status: r.status,
      paidAt: r.paid_at,
      paidBy: r.paid_by,
      paymentReference: r.payment_reference,
      pupilNames: (pupilNames.get(`${r.month}|${r.coach_id}`) ?? []).sort(),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Mark paid / unpaid — founders only (the action checks that)        */
/* ------------------------------------------------------------------ */

export async function markCommissionMonthPaid(
  admin: AdminClient,
  input: {
    month: string;
    coachId: string;
    paidBy: string;
    paymentReference?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await admin
    .from("commission_months")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      paid_by: input.paidBy,
      payment_reference: input.paymentReference?.trim() ? input.paymentReference.trim() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("month", input.month)
    .eq("coach_id", input.coachId)
    .eq("status", "owed")
    .select("id");
  if (error) return { ok: false, error: error.message };
  // No row matched: already paid, or the month was never recorded
  // (e.g. the coach had no paying pupils that month).
  if (!data?.length) {
    return { ok: false, error: "That month is already paid, or was never recorded." };
  }
  return { ok: true };
}

export async function markCommissionMonthUnpaid(
  admin: AdminClient,
  input: { month: string; coachId: string },
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await admin
    .from("commission_months")
    .update({
      status: "owed",
      paid_at: null,
      paid_by: null,
      payment_reference: null,
      updated_at: new Date().toISOString(),
    })
    .eq("month", input.month)
    .eq("coach_id", input.coachId)
    .eq("status", "paid")
    .select("id");
  if (error) return { ok: false, error: error.message };
  // No row matched: already unpaid, or the month was never recorded.
  if (!data?.length) {
    return { ok: false, error: "That month is already unpaid, or was never recorded." };
  }
  return { ok: true };
}
