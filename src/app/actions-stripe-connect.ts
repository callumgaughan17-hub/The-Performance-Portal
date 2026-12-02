"use server";

/**
 * Stripe Connect onboarding — a coach connects their own Stripe
 * Express account so lesson/package money goes to them, not the
 * platform (decided 2026-12-02). TEST MODE ONLY.
 *
 * startStripeOnboarding: creates the Express account (GB,
 * card_payments + transfers) if the coach has none, stores its id
 * on profiles.stripe_account_id, creates a fresh account link and
 * redirects the coach to Stripe to finish setup. The same action
 * serves both "Connect Stripe" and "Finish setup" — account links
 * expire, so a fresh one is made every time.
 *
 * If Stripe Connect is not switched on for the platform Stripe
 * account, Stripe refuses the account creation and the error says
 * so in plain English, with the dashboard step — nothing is
 * worked around and nothing is charged.
 */
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  getStripe,
  isStripeTestKey,
  stripeNotConfiguredError,
  stripeNotTestKeyError,
  appUrl,
} from "@/lib/stripe";

export type StripeConnectResult = {
  ok: boolean;
  error?: string;
};

async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") return null;
  return session;
}

function notCoach(): StripeConnectResult {
  return {
    ok: false,
    error: "Only coaches can do that. Sign in as a coach first.",
  };
}

export async function startStripeOnboarding(
  _prev: StripeConnectResult,
  _fd: FormData,
): Promise<StripeConnectResult> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  if (!isStripeTestKey()) {
    return { ok: false, error: stripeNotTestKeyError().message };
  }

  const admin = createAdminClient();
  const { data: profileRow } = await admin
    .from("profiles")
    .select("stripe_account_id")
    .eq("id", session.userId)
    .single();
  let accountId =
    (profileRow as { stripe_account_id: string | null } | null)
      ?.stripe_account_id ?? null;

  // NOTE: redirect() throws (Next.js requires it), so it must run
  // OUTSIDE the try/catch below — otherwise the catch would swallow
  // the redirect and return an error instead of sending the coach
  // to Stripe.
  let setupUrl: string | null = null;
  try {
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: "express",
        country: "GB",
        email: session.profile.email,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
      });
      accountId = account.id;
      const { error: saveError } = await admin
        .from("profiles")
        .update({ stripe_account_id: accountId })
        .eq("id", session.userId);
      if (saveError) {
        return {
          ok: false,
          error:
            "Stripe created your account but it could not be saved — try again. No payment was taken.",
        };
      }
    }
    const base = appUrl();
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${base}/coach/settings?stripe=refresh`,
      return_url: `${base}/coach/settings?stripe=connected`,
      type: "account_onboarding",
    });
    if (!link.url) {
      return {
        ok: false,
        error: "Stripe did not return a setup page. Try again — nothing changed.",
      };
    }
    setupUrl = link.url;
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    // Connect not enabled on the platform account is the one
    // setup failure the coach cannot fix in the app — say exactly
    // where to switch it on.
    if (/connect/i.test(message)) {
      return {
        ok: false,
        error:
          "Stripe Connect isn't switched on for this Stripe account yet — " +
          "in the Stripe Dashboard (test mode) go to Connect and click " +
          "Get started, then try again. Nothing was charged and nothing changed. " +
          `(Stripe said: ${message})`,
      };
    }
    return {
      ok: false,
      error: `Stripe could not start the setup (${message}). Nothing was charged and nothing changed — try again.`,
    };
  }
  redirect(setupUrl);
}
