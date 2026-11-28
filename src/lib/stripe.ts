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
