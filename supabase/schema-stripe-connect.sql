-- The Performance Portal — Stripe Connect schema
-- Run this in Supabase > SQL Editor, once.
--
-- Lesson and package money must go to the COACH, not the platform
-- (decided 2026-12-02). Each coach connects their own Stripe Express
-- account; Checkout sessions are created as direct charges on that
-- account (application fee 0), so the money settles to the coach's
-- bank and TPP never holds it. The £12/month pupil Paid tier stays
-- on the platform Stripe account — only lesson/package money moves.
--
-- profiles.stripe_account_id: the coach's connected Stripe account
-- id (e.g. acct_...), or null when they have not connected yet.
-- A pupil never has one; only coaches connect.
--
-- payments.stripe_account_id: which account took this payment —
-- the coach's connected account id for Connect payments, NULL for
-- the old platform payments (made before Connect) and for manual
-- payments. Refunds use this to refund on the right account, even
-- if the coach later connects a different account.
--
-- Safe to re-run: both columns are added only if missing. No new
-- tables, no RLS changes (profiles is read by its owner, payments
-- are written by the service-role server actions as before).

alter table public.profiles
  add column if not exists stripe_account_id text;

alter table public.payments
  add column if not exists stripe_account_id text;
