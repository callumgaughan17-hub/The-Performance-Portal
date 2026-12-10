/**
 * Stage 3 — shared payment + credits issuing.
 * Used by BOTH the Stripe webhook (checkout.session.completed) and
 * the coach's manual/offline payment action, so a paid package
 * always creates exactly one payment row (with receipt code) and
 * one package_credits row, whichever way it was paid.
 *
 * TEST MODE ONLY for Stripe: method is 'Stripe (test)' for Checkout
 * payments, 'Manual (cash/bank)' for offline ones. No live money.
 */
import { newReceiptCode } from "@/lib/booking";

export type IssuedPayment = {
  paymentId: number;
  receiptCode: string;
  creditId: number;
  expiresAt: string;
};

/**
 * Record a payment and grant its lesson credits. The caller must
 * already have checked idempotency for Stripe (a session id already
 * recorded is never paid twice — see the webhook route).
 * Retries once with a fresh receipt code if the code collides.
 */
export async function issuePaymentWithCredits(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any, // Supabase admin client (service-role, untyped via require)
  input: {
    pupilId: string;
    coachId: string;
    packageName: string;
    lessonsCount: number;
    /** Lesson length of the package — the credit pool the lessons
     *  land in (30- or 60-minute). */
    durationMins: number;
    durationDays: number;
    amountPence: number;
    method: "Stripe (test)" | "Manual (cash/bank)";
    stripeCheckoutSessionId?: string | null;
    stripePaymentIntentId?: string | null;
    /** Which Stripe account took the payment: the coach's
     * connected account id for Connect payments, null for the old
     * platform payments and manual payments. Refunds use this so
     * the money goes back from the account that took it. */
    stripeAccountId?: string | null;
  },
): Promise<IssuedPayment> {
  const expiresAt = new Date(
    Date.now() + input.durationDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  // stripe_account_id only exists once supabase/schema-stripe-connect.sql
  // has been run. If the column is missing, the insert fails with
  // "column does not exist" — retry that attempt without the column
  // so a pupil who has just paid still gets their credits (the
  // refund then falls back to the coach's current account). Never
  // let a missing column turn a paid purchase into no credits.
  const row: Record<string, unknown> = {
    pupil_id: input.pupilId,
    coach_id: input.coachId,
    package_name: input.packageName,
    amount_pence: input.amountPence,
    method: input.method,
    status: "paid",
    stripe_checkout_session_id: input.stripeCheckoutSessionId ?? null,
    stripe_payment_intent_id: input.stripePaymentIntentId ?? null,
    stripe_account_id: input.stripeAccountId ?? null,
    paid_at: new Date().toISOString(),
  };
  let payment: { id: number; receiptCode: string } | null = null;
  let lastError: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const receiptCode = newReceiptCode();
    let { data, error } = await admin
      .from("payments")
      .insert({ ...row, receipt_code: receiptCode })
      .select("id")
      .single();
    if (error && /stripe_account_id/.test(error.message ?? "")) {
      delete row.stripe_account_id;
      ({ data, error } = await admin
        .from("payments")
        .insert({ ...row, receipt_code: receiptCode })
        .select("id")
        .single());
    }
    if (!error && data) {
      payment = { id: (data as { id: number }).id, receiptCode };
      break;
    }
    lastError = error?.message ?? "Could not record the payment.";
  }
  if (!payment) {
    throw new Error(lastError ?? "Could not record the payment.");
  }
  // duration_mins only exists once
  // supabase/schema-separate-30min-packages.sql has been run. If
  // the column is missing, the insert fails with "column does not
  // exist" — retry that attempt without the column so a pupil who
  // has just paid still gets their credits (in the 60-minute pool
  // by default). Never let a missing column turn a paid purchase
  // into no credits.
  const creditRow: Record<string, unknown> = {
    pupil_id: input.pupilId,
    coach_id: input.coachId,
    package_name: input.packageName,
    lessons_total: input.lessonsCount,
    lessons_used: 0,
    duration_mins: input.durationMins,
    expires_at: expiresAt,
    stripe_payment_id: payment.id,
  };
  let { data: credit, error: creditError } = await admin
    .from("package_credits")
    .insert(creditRow)
    .select("id")
    .single();
  if (creditError && /duration_mins/.test(creditError.message ?? "")) {
    delete creditRow.duration_mins;
    ({ data: credit, error: creditError } = await admin
      .from("package_credits")
      .insert(creditRow)
      .select("id")
      .single());
  }
  if (creditError || !credit) {
    throw new Error(
      creditError?.message ??
        "Payment recorded but the lesson credits could not be added. Contact your coach — do not pay again.",
    );
  }
  // Credits just landed, so any earlier "out of lesson credits"
  // warning is stale — clear its unread flag (history kept).
  // Best-effort; a failure here must never undo the payment.
  try {
    const { resolveLowCreditNotices } = await import("@/lib/notify");
    await resolveLowCreditNotices(admin, input.pupilId);
  } catch (e) {
    console.error("resolveLowCreditNotices failed:", e instanceof Error ? e.message : e);
  }
  return {
    paymentId: payment.id,
    receiptCode: payment.receiptCode,
    creditId: (credit as { id: number }).id,
    expiresAt,
  };
}
