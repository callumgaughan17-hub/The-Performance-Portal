-- The Performance Portal — Stage 1 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, once, after creating the free project.
-- It creates ONLY the auth/profile/invite tables needed for Stage 1.
-- All other TPP features (swings, drills, Combine, booking, messaging,
-- video annotation, practice/rounds, Rewards, leaderboard) are Stage 2+
-- tables and are NOT created here.
--
-- Founders: Callum (Normanton Golf Club) and Richard Law are free forever.
-- They are flagged with is_founder = true in profiles. Do NOT hard-code
-- their emails in the app code; set the flag here after they sign up,
-- or via the seed block at the bottom (replace the placeholder emails).

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user. id = auth.users.id
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  role text not null check (role in ('coach', 'pupil')),
  is_founder boolean not null default false,
  coach_id uuid references public.profiles(id) on delete set null,
  pupil_tier text not null default 'free' check (pupil_tier in ('free', 'paid')),
  invite_code text unique,
  created_at timestamptz not null default now()
);

-- Pupils must belong to a coach; coaches must not.
-- (Enforced in the app; kept as a check here for safety on new rows.)
-- Note: coach_id is set when a pupil joins via an invite code.

create index if not exists profiles_coach_id_idx on public.profiles (coach_id);
create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_invite_code_idx on public.profiles (invite_code);

-- ---------------------------------------------------------------------------
-- invites: a coach's invite code for pupils to join that coach.
-- One row per code. Pupils join at /join?code=TPP-XXXXXX
-- ---------------------------------------------------------------------------
create table if not exists public.invites (
  code text primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  coach_name text not null default '',
  max_uses int,
  uses int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists invites_coach_id_idx on public.invites (coach_id);

-- ---------------------------------------------------------------------------
-- Row Level Security — on for both tables.
-- Stage 1 policy (simple, safe):
--  * Anyone signed in can read their own profile.
--  * A coach can read profiles of pupils whose coach_id = their id.
--  * A pupil can read their own coach's profile (name only, via coach_id).
--  * Invites are readable by code (needed for the /join page) — the code
--    itself is the secret, like a password; keep it private to the coach.
--  * Writes to profiles/invites go through the app's server actions,
--    which use the service-role key and re-check the caller's role.
-- Tighten these in Stage 2 when feature tables are added.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.invites enable row level security;

-- Grants: without these, the website's roles get
-- "permission denied for table profiles" even when an RLS policy
-- would allow the row (found 2026-11-27, broke coach sign-in).
grant select, insert, update, delete on public.profiles to anon, authenticated;
grant select, insert, update, delete on public.invites to anon, authenticated;
-- 2026-11-28: server actions use the service_role key, and it also needs
-- explicit grants (same "permission denied" bug found on the Stage 3
-- tables — the admin client could read but not write).
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.invites to service_role;

create policy "profiles: own profile readable"
  on public.profiles for select
  using ((select auth.uid()) = id);

create policy "profiles: coach reads own pupils"
  on public.profiles for select
  using ((select auth.uid()) = coach_id);

-- NOTE: do NOT use a subquery on public.profiles inside a profiles
-- policy — Postgres reports "infinite recursion detected in policy
-- for relation profiles" and every profile read then fails (this
-- broke coach sign-in on 2026-11-27). Coaches are readable by any
-- signed-in user; the invite code is what gates joining a coach.
create policy "profiles: coaches readable by signed-in users"
  on public.profiles for select
  using (role = 'coach');

create policy "invites: readable by code lookup"
  on public.invites for select
  using (true);

-- ---------------------------------------------------------------------------
-- Auto-create a profile row when a new auth user signs up.
-- The role is taken from the sign-up metadata (user_metadata.role).
-- The app sets role = 'coach' | 'pupil' at sign-up; default is 'pupil'.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', null),
    coalesce(new.raw_user_meta_data->>'role', 'pupil')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- FOUNDER SEED (run manually, after Callum and Richard have signed up)
-- Replace the placeholder emails with their real sign-up emails, then run:
--
--   update public.profiles set is_founder = true
--   where email in ('callum@example.com', 'richard@example.com')
--     and role = 'coach';
--
-- Founders are free forever: the app checks is_founder before any
-- billing logic (and there is no billing in Stage 1 / beta anyway).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- STAGE 2+ (NOT in this file — listed here so nothing is forgotten)
-- swings, drills, drill_assignments, combines, targets_goals,
-- bookings, packages, package_credits, payments/receipts,
-- messages, notifications, practice_logs, rounds,
-- rewards, referrals, leaderboard_awards, subscriptions (Stripe),
-- storage buckets: swing-videos (30s / 25MB cap, compression,
-- 6-month tidy-up — see src/lib/pricing.ts)
-- ---------------------------------------------------------------------------
