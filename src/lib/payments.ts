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
    durationDays: number;
    amountPence: number;
    method: "Stripe (test)" | "Manual (cash/bank)";
    stripeCheckoutSessionId?: string | null;
    stripePaymentIntentId?: string | null;
  },
): Promise<IssuedPayment> {
  const expiresAt = new Date(
    Date.now() + input.durationDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  let payment: { id: number; receiptCode: string } | null = null;
  let lastError: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const receiptCode = newReceiptCode();
    const { data, error } = await admin
      .from("payments")
      .insert({
        pupil_id: input.pupilId,
        coach_id: input.coachId,
        package_name: input.packageName,
        amount_pence: input.amountPence,
        method: input.method,
        status: "paid",
        receipt_code: receiptCode,
        stripe_checkout_session_id: input.stripeCheckoutSessionId ?? null,
        stripe_payment_intent_id: input.stripePaymentIntentId ?? null,
        paid_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (!error && data) {
      payment = { id: (data as { id: number }).id, receiptCode };
      break;
    }
    lastError = error?.message ?? "Could not record the payment.";
  }
  if (!payment) {
    throw new Error(lastError ?? "Could not record the payment.");
  }
  const { data: credit, error: creditError } = await admin
    .from("package_credits")
    .insert({
      pupil_id: input.pupilId,
      coach_id: input.coachId,
      package_name: input.packageName,
      lessons_total: input.lessonsCount,
      lessons_used: 0,
      expires_at: expiresAt,
      stripe_payment_id: payment.id,
    })
    .select("id")
    .single();
  if (creditError || !credit) {
    throw new Error(
      creditError?.message ??
        "Payment recorded but the lesson credits could not be added. Contact your coach — do not pay again.",
    );
  }
  return {
    paymentId: payment.id,
    receiptCode: payment.receiptCode,
    creditId: (credit as { id: number }).id,
    expiresAt,
  };
}
