-- The Performance Portal — Stage 9 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage2.sql
-- (Stage 2 — swings is where the new kind column lands, bookings is
-- what the check-in window is counted from), AFTER
-- supabase/schema-stage7.sql (Stage 7 — rewards is unaffected, but
-- the notifications kind list extended here builds on Stage 7's)
-- and AFTER supabase/schema-stage8.sql (Stage 8 — the leaderboard
-- eligibility rule reads pupil_tier, which Stage 9 now charges for).
-- It creates the Stage 9 pupil-subscription table, adds the swing
-- kind column and the gifted flag, and extends the notifications
-- kind list with the two tier kinds.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from ANOTHER
--    table's policy, which is safe — profiles policies never
--    reference pupil_subscriptions.
--  * GRANT select/insert/update/delete on every new table to anon,
--    authenticated AND service_role, or the app gets "permission
--    denied for table ...". (Found 2026-11-27 on profiles, and again
--    2026-11-28 on the Stage 3 tables — the server actions use the
--    service-role key and it needs explicit grants too.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / pupil themselves). RLS select policies
--    below are the read-side safety net.

-- ---------------------------------------------------------------------------
-- pupil_subscriptions: one row per pupil's Paid plan source.
-- pupil_id: unique — a pupil has at most one subscription row, which
--   records whichever way they are on Paid (Stripe or gifted).
-- coach_id: the pupil's coach at the time the row was written.
-- stripe_customer_id / stripe_subscription_id: the Stripe objects for
--   a pupil who pays £12/month through Checkout. Both null for a
--   gifted pupil — the row exists so the source of Paid is visible.
--   stripe_subscription_id is unique: a Stripe subscription can only
--   ever be recorded once, which is the webhook's idempotency guard
--   for checkout.session.completed (a session already recorded is
--   never paid twice — same pattern as payments in Stage 3).
-- status: 'active' | 'trialing' | 'past_due' | 'unpaid' |
--   'cancelled' | 'gifted'. 'gifted' is set by the coach's Gift Paid
--   action, never by Stripe; a Stripe event must never overwrite a
--   gifted row's status with a Stripe status.
-- cancel_at_period_end: true once the pupil has cancelled in Stripe
--   but the paid period has not run out yet — they stay Paid until
--   current_period_end, then the subscription.deleted event drops
--   them to Free.
-- current_period_end: end of the current paid month, from Stripe.
--   Null for gifted rows (no paid period — the gift lasts until the
--   coach takes it back).
-- ---------------------------------------------------------------------------
create table if not exists public.pupil_subscriptions (
  id bigint generated always as identity primary key,
  pupil_id uuid not null unique references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'unpaid', 'cancelled', 'gifted')),
  cancel_at_period_end boolean not null default false,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pupil_subscriptions_coach_idx on public.pupil_subscriptions (coach_id);
create index if not exists pupil_subscriptions_customer_idx on public.pupil_subscriptions (stripe_customer_id);

-- ---------------------------------------------------------------------------
-- swings.kind: 'lesson' (filmed at a booked lesson) or 'checkin'
-- (sent between lessons). Stage 2's schema already created this
-- column, so this is a no-op on a Stage 2 database — it is here so
-- the column exists even if Stage 9 is run on its own. Existing
-- swings are lesson swings (the default).
-- ---------------------------------------------------------------------------
alter table public.swings
  add column if not exists kind text not null default 'lesson'
  check (kind in ('lesson', 'checkin'));

-- ---------------------------------------------------------------------------
-- profiles.paid_gifted: true when the pupil is on Paid because their
-- coach gifted it (free beta place), false when they pay through
-- Stripe or are on Free. The Stripe webhook must NEVER downgrade a
-- gifted pupil: on customer.subscription.deleted it checks this
-- flag first (see src/lib/tiers.ts).
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists paid_gifted boolean not null default false;

-- ---------------------------------------------------------------------------
-- notifications: two new kinds, same drop-and-re-add pattern as
-- Stage 4 and Stage 7 (there is no ALTER CHECK to extend a list).
-- All ten earlier kinds are kept — do not drop any.
--  * tier_upgraded — a pupil went Paid (Stripe checkout confirmed,
--    or the coach gifted Paid).
--  * tier_cancelled — a pupil's Paid plan ended (subscription
--    cancelled at period end, or the coach took a gift back).
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled'
  ));

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.pupil_subscriptions enable row level security;

grant select, insert, update, delete on public.pupil_subscriptions to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.pupil_subscriptions to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Pupil subscriptions: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "pupil_subscriptions: pupil reads own" on public.pupil_subscriptions;
drop policy if exists "pupil_subscriptions: coach reads own pupils" on public.pupil_subscriptions;
create policy "pupil_subscriptions: pupil reads own"
  on public.pupil_subscriptions for select
  using ((select auth.uid()) = pupil_id);
create policy "pupil_subscriptions: coach reads own pupils"
  on public.pupil_subscriptions for select
  using ((select auth.uid()) = coach_id);
