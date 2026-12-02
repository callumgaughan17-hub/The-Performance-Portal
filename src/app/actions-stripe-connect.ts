"use server";

/**
 * Stripe Connect onboarding — a coach connects their own Stripe
 * Express account so lesson/package money goes to them, not the
 * platform (decided 2026-12-02). TEST MODE ONLY.
 *
 * startStripeOnboarding: creates the connected account with
 * Accounts v2 (Stripe's API rejects the legacy v1 `type` field —
 * see https://docs.stripe.com/connect/risk-management/connected-accounts-with-managed-risk),
 * stores its id on profiles.stripe_account_id, creates a fresh
 * account link and redirects the coach to Stripe to finish setup.
 * The same action serves both "Connect Stripe" and "Finish setup"
 * — account links expire, so a fresh one is made every time.
 *
 * Failures surface Stripe's actual message in plain English —
 * nothing is worked around and nothing is charged.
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
      // Accounts v2 (stripe-node 23): no legacy `type` field — the
      // old v1 `type: "express"` is rejected by Stripe's API. The
      // Express dashboard experience is `dashboard: "express"`,
      // and Stripe is both the fees collector and the losses
      // collector (Managed Risk), per the doc linked above. The
      // merchant configuration is what makes this account the
      // merchant of record for direct charges; card_payments is
      // the capability it needs. No `transfers` capability exists
      // in v2 — payouts are collected through onboarding.
      const account = await stripe.v2.core.accounts.create({
        contact_email: session.profile.email,
        dashboard: "express",
        identity: { country: "GB" },
        defaults: {
          responsibilities: {
            fees_collector: "stripe",
            losses_collector: "stripe",
          },
        },
        configuration: {
          merchant: {
            capabilities: {
              card_payments: { requested: true },
            },
          },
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
    // Accounts v2 account links carry the flow in `use_case`,
    // not a top-level `type` + bare urls.
    const link = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          refresh_url: `${base}/coach/settings?stripe=refresh`,
          return_url: `${base}/coach/settings?stripe=connected`,
        },
      },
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
    // Surface Stripe's actual message — an earlier version of
    // this catch blamed "Connect isn't switched on", which was
    // wrong for an API rejection (the real failure was the legacy
    // v1 `type` field). The coach gets what Stripe actually said.
    return {
      ok: false,
      error: `Stripe could not start the setup (${message}). Nothing was charged and nothing changed — try again.`,
    };
  }
  redirect(setupUrl);
}
