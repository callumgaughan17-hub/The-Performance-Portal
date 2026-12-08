-- The Performance Portal — coach billing (2026-12-08).
-- Run this in Supabase > SQL Editor, BEFORE the coach-billing code
-- is pushed (the code reads/writes coach_subscriptions and inserts
-- the four new notification kinds — both break until this is in).
--
-- What it creates:
--  * coach_subscriptions — one row per coach's subscription, mirroring
--    pupil_subscriptions (Stage 9) exactly. The coach's access state
--    (trial / grace / paying / frozen) is derived from this row —
--    there is no coach tier flag on profiles, so no profiles column
--    is needed. Founders (profiles.is_founder) never get a row and
--    are exempt from everything (they are free forever).
--  * status values: 'trial' (2-week free trial, no Stripe),
--    'grace' (7 days after the trial ends unpaid, or after a paid
--    period ends on a cancelled subscription — full access, with
--    email nudges), 'active' / 'trialing' (paying through Stripe),
--    'past_due' / 'unpaid' (Stripe retrying — access stays on),
--    'cancelled' (transitional — the webhook moves a deleted
--    subscription straight to 'grace'), 'expired' (grace ran out —
--    the coach is frozen/read-only until they resubscribe).
--  * notifications.kind — four new kinds for the coach billing
--    flow (all addressed to the coach, all opening Settings →
--    Billing):
--      'coach_trial_ending' — trial ends in 3 days, subscribe to
--        keep coaching
--      'coach_trial_ended'  — trial ended, 7-day grace started
--      'coach_grace_ending' — grace ends in 3 days
--      'coach_readonly'     — grace ended, account frozen/read-only
--    The existing 'tier_upgraded' / 'tier_cancelled' kinds are
--    reused for a coach subscribing / cancelling (they already
--    route to the coach dashboard).
--
-- Safe to re-run: the table uses `create table if not exists`, the
-- constraint is dropped before it is re-added, policies are
-- dropped before they are re-created. All twenty-two earlier
-- notification kinds are kept — do not drop any.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- coach_subscriptions: one row per coach's subscription.
-- coach_id: unique — a coach has at most one subscription row.
-- stripe_customer_id / stripe_subscription_id: the Stripe objects for
--   a coach who pays £39.99/month through Checkout. Both null for a
--   trial row (no Stripe involved yet).
--   stripe_subscription_id is unique: a Stripe subscription can only
--   ever be recorded once, which is the webhook's idempotency guard
--   for checkout.session.completed.
-- status: 'trial' | 'grace' | 'active' | 'trialing' | 'past_due' |
--   'unpaid' | 'cancelled' | 'expired' (see header).
-- cancel_at_period_end: true once the coach has cancelled in Stripe
--   but the paid period has not run out yet — they keep full access
--   until current_period_end, then the subscription.deleted event
--   moves them to grace.
-- current_period_end: end of the trial, the grace period, or the
--   current paid month, from Stripe (or from the trial/grace clock).
-- ---------------------------------------------------------------------------
create table if not exists public.coach_subscriptions (
  id bigint generated always as identity primary key,
  coach_id uuid not null unique references public.profiles(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  status text not null default 'trial' check (status in ('active', 'trialing', 'past_due', 'unpaid', 'cancelled', 'trial', 'expired', 'grace')),
  cancel_at_period_end boolean not null default false,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists coach_subscriptions_customer_idx on public.coach_subscriptions (stripe_customer_id);

-- ---------------------------------------------------------------------------
-- notifications: four new kinds (see header). All twenty-two earlier
-- kinds are kept — do not drop any.
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned', 'drill_completed',
    'round_added', 'practice_logged', 'swing_uploaded',
    'combine_completed',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended',
    'coach_trial_ending', 'coach_trial_ended',
    'coach_grace_ending', 'coach_readonly',
    'welcome',
    'message'
  ));

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (same pattern as pupil_subscriptions in
-- Stage 9 — grants are mandatory: server actions use the service-role
-- key and it needs explicit grants too).
-- ---------------------------------------------------------------------------
alter table public.coach_subscriptions enable row level security;

grant select, insert, update, delete on public.coach_subscriptions to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.coach_subscriptions to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Coach subscriptions: the coach themselves (read-only from the
-- client side — all writes go through the app's server actions).
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "coach_subscriptions: coach reads own" on public.coach_subscriptions;
create policy "coach_subscriptions: coach reads own"
  on public.coach_subscriptions for select
  using ((select auth.uid()) = coach_id);
