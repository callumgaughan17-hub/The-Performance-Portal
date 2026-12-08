/**
 * Stripe Connect — lesson money goes to the coach.
 *
 * Each coach connects their own Stripe account with the Express
 * dashboard experience (Accounts v2 — see
 * src/app/actions-stripe-connect.ts). Lesson/package Checkout
 * sessions are created as DIRECT charges on the coach's connected
 * account (application fee 0): the connected account pays Stripe's
 * processing fee out of the charge and the money settles to the
 * coach's bank. TPP takes no cut of lessons and never holds the
 * money. The £14.99/month pupil Paid tier is separate and stays on
 * the platform account.
 *
 * TEST MODE ONLY, like the rest of Stripe in this app.
 */
import type Stripe from "stripe";

export type CoachStripeState =
  | "not_connected" // no stripe_account_id on the coach's profile
  | "incomplete" // account exists but cannot take payments yet
  | "ready" // charges_enabled and payouts_enabled
  | "uncheckable"; // Stripe could not be reached — try again, don't block the page

export type CoachStripeStatus = {
  state: CoachStripeState;
  accountId: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
};

/** Retrieve a coach's connected account from Stripe and say
 * whether it can take payments. Never throws: a Stripe failure
 * is reported as "uncheckable" so a page render never crashes
 * because Stripe is briefly unreachable. */
export async function getCoachStripeStatus(
  stripe: Stripe,
  accountId: string | null,
): Promise<CoachStripeStatus> {
  if (!accountId) {
    return {
      state: "not_connected",
      accountId: null,
      chargesEnabled: false,
      payoutsEnabled: false,
    };
  }
  try {
    // Accounts v2: the v1 retrieve has no charges_enabled /
    // payouts_enabled for these accounts, so read the v2 account
    // instead. `include` is needed — configuration and
    // requirements are not returned by default. Ready means the
    // merchant card_payments capability is active (the account can
    // take card payments) and there are no outstanding onboarding
    // requirements left (bank details collected, so payouts work).
    // An absent requirements list means nothing is outstanding.
    const account = await stripe.v2.core.accounts.retrieve(accountId, {
      include: ["configuration.merchant", "requirements"],
    });
    const chargesEnabled =
      account.configuration?.merchant?.capabilities?.card_payments
        ?.status === "active";
    const payoutsEnabled = (account.requirements?.entries?.length ?? 0) === 0;
    return {
      state:
        chargesEnabled && payoutsEnabled ? "ready" : "incomplete",
      accountId,
      chargesEnabled,
      payoutsEnabled,
    };
  } catch {
    return {
      state: "uncheckable",
      accountId,
      chargesEnabled: false,
      payoutsEnabled: false,
    };
  }
}

/** Plain-English refusal when a pupil tries to buy from a coach
 * whose card payments are not ready. No payment is taken. */
export function coachPaymentsNotReadyMessage(state: CoachStripeState): string {
  if (state === "not_connected") {
    return (
      "Your coach hasn't set up card payments yet — ask them to " +
      "connect Stripe in Coach Settings. No payment was taken."
    );
  }
  return (
    "Your coach hasn't finished setting up card payments yet — " +
    "ask them to finish Stripe setup in Coach Settings. " +
    "No payment was taken."
  );
}
