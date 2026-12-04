-- The Performance Portal — Stage 7 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage2.sql
-- (Stage 2 — drill_assignments and targets_goals are what the Rewards
-- triggers read). It creates the Stage 7 Rewards tables, adds one
-- referral code per pupil, and extends the notifications kind list
-- with the two new Stage 7 kinds (reward_earned, reward_approved).
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    rewards/referrals.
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
-- rewards: one row per voucher a pupil has earned.
-- kind: 'goal' (15% off next package, goal handicap reached),
--   'coffee' (free coffee, every drill set for the week ticked off),
--   'referral' (10% off next package, a referred player joined),
--   'leaderboard' (10% off next package, Most Improved winner — the
--   voucher itself is issued in Stage 8; the kind is listed here so
--   the table is ready for it).
-- discount_percent: null for the free coffee (no percentage off).
-- code: the voucher code the pupil shows, e.g. TPP-RWD-ABC123.
-- status: 'pending' (earned, waiting for the coach to approve),
--   'available' (approved, ready to use), 'used' (marked used by
--   the coach). A reward past expires_at with status pending or
--   available is shown as Expired by the app — the status column
--   itself is never rewritten by expiry.
-- trigger_key: what earned this voucher, e.g. 'goal:18' (goal
--   handicap reached) or 'coffee:2026-11-30' (Monday of the week
--   all drills were done) or 'referral:42' (referrals row id).
--   The app checks it before issuing, so the same trigger can
--   never earn two live vouchers.
-- expires_at: a date (not a timestamp) — the last day the voucher
--   can be used. Goal 90 days, coffee 30 days, referral 90 days,
--   leaderboard 90 days (same as the Muse prototype).
-- ---------------------------------------------------------------------------
create table if not exists public.rewards (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('goal', 'coffee', 'referral', 'leaderboard')),
  title text not null default '',
  description text not null default '',
  discount_percent integer check (discount_percent is null or (discount_percent >= 1 and discount_percent <= 100)),
  code text not null unique,
  status text not null default 'pending' check (status in ('pending', 'available', 'used')),
  trigger_key text,
  expires_at date,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists rewards_pupil_id_idx on public.rewards (pupil_id);
create index if not exists rewards_coach_status_idx on public.rewards (coach_id, status);
create index if not exists rewards_trigger_idx on public.rewards (pupil_id, kind, trigger_key);

-- ---------------------------------------------------------------------------
-- referrals: one row per player a pupil has referred.
-- referrer_pupil_id: the pupil who shared their referral code.
-- referred_pupil_id: the pupil who joined with that code — null
--   when the referral was only recorded by name (the pupil types a
--   friend's name in Rewards; the coach confirms when that player
--   joins) and set when the join actually happens.
-- code: the referral code that was used, e.g. TPP-REF-ABC123.
-- referred_name: the referred player's name, as typed by the
--   referrer (recorded-by-name flow) or from their profile (join
--   flow).
-- status: 'pending' (recorded, or joined but not yet confirmed by
--   the coach — the join flow confirms immediately, so a join-flow
--   row is created 'confirmed'), 'confirmed' (the coach confirmed
--   the player joined — the referrer's 10% voucher is issued then,
--   or at join time for the join flow).
-- ---------------------------------------------------------------------------
create table if not exists public.referrals (
  id bigint generated always as identity primary key,
  referrer_pupil_id uuid not null references public.profiles(id) on delete cascade,
  referred_pupil_id uuid references public.profiles(id) on delete set null,
  coach_id uuid references public.profiles(id) on delete set null,
  code text not null default '',
  referred_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_pupil_id);
create index if not exists referrals_coach_idx on public.referrals (coach_id, status);

-- ---------------------------------------------------------------------------
-- profiles.referral_code: one code per pupil, e.g. TPP-REF-ABC123.
-- Generated lazily by the app the first time a pupil opens Rewards
-- (nothing is backfilled here — existing pupils get theirs on
-- first view). Unique, so a code always names exactly one pupil.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists referral_code text unique;
create index if not exists profiles_referral_code_idx on public.profiles (referral_code);

-- ---------------------------------------------------------------------------
-- notifications (Stage 3 table): allow the two new Stage 7 kinds.
-- The check constraint is dropped and re-added so the file is safe
-- to re-run. All eight earlier kinds are kept — do not drop any.
--  * reward_earned — a voucher was earned (pupil + coach notified).
--  * reward_approved — the coach approved a voucher (pupil notified).
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned',
    'reward_earned', 'reward_approved'
  ));

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.rewards enable row level security;
alter table public.referrals enable row level security;

grant select, insert, update, delete on public.rewards to anon, authenticated;
grant select, insert, update, delete on public.referrals to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.rewards to service_role;
grant select, insert, update, delete on public.referrals to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Rewards: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "rewards: pupil reads own rewards" on public.rewards;
drop policy if exists "rewards: coach reads own pupils' rewards" on public.rewards;
create policy "rewards: pupil reads own rewards"
  on public.rewards for select
  using ((select auth.uid()) = pupil_id);
create policy "rewards: coach reads own pupils' rewards"
  on public.rewards for select
  using (exists (
    select 1 from public.profiles p
    where p.id = rewards.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Referrals: the referring pupil themselves, or their coach.
drop policy if exists "referrals: pupil reads own referrals" on public.referrals;
drop policy if exists "referrals: coach reads own pupils' referrals" on public.referrals;
create policy "referrals: pupil reads own referrals"
  on public.referrals for select
  using ((select auth.uid()) = referrer_pupil_id);
create policy "referrals: coach reads own pupils' referrals"
  on public.referrals for select
  using (exists (
    select 1 from public.profiles p
    where p.id = referrals.referrer_pupil_id and p.coach_id = (select auth.uid())
  ));
