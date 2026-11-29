/**
 * Stage 3 — Stripe, TEST MODE ONLY.
 *
 * No live keys are ever used here. The secret key must be a Stripe
 * TEST key (sk_test_...). Real cards are never charged: Checkout in
 * test mode only accepts test cards (e.g. 4242 4242 4242 4242).
 *
 * If STRIPE_SECRET_KEY is not set, getStripe() returns null and the
 * buy-package action refuses with a plain-English error telling the
 * user to add test keys — the app never crashes and never pretends
 * a payment worked.
 */
import Stripe from "stripe";

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Lazy Stripe client, or null when no test key is configured. */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { apiVersion: "2026-11-18.endive" });
}

/** True only when the configured key is a Stripe TEST key
 * (sk_test_...). Stage 9 refuses to run any subscription step on a
 * live key — test mode only, same stance as Stage 3. */
export function isStripeTestKey(): boolean {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  return key.startsWith("sk_test_");
}

export function stripeNotTestKeyError(): Error {
  return new Error(
    "Stripe is not in test mode — the configured key is not a test key (sk_test_...). " +
      "Stage 9 subscriptions only run in Stripe test mode, so nothing was charged and nothing changed.",
  );
}

export function stripeNotConfiguredError(): Error {
  return new Error(
    "Stripe payments are not set up yet — no Stripe test key is configured. " +
      "Add STRIPE_SECRET_KEY (a test key, starting sk_test_) in Vercel > Settings > Environment Variables " +
      "(see README Stage 3), redeploy, and try again. No payment was taken.",
  );
}

export function appUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
}
