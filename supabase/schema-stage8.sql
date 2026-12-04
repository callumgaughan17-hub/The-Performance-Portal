-- The Performance Portal — Stage 8 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage2.sql
-- (Stage 2 — combines is what the leaderboard ranks) and AFTER
-- supabase/schema-stage7.sql (Stage 7 — rewards is what the winner's
-- voucher is issued into). It creates the Stage 8 Most Improved
-- leaderboard awards table.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from ANOTHER
--    table's policy, which is safe — profiles policies never
--    reference leaderboard_awards.
--  * GRANT select/insert/update/delete on every new table to anon,
--    authenticated AND service_role, or the app gets "permission
--    denied for table ...". (Found 2026-11-27 on profiles, and again
--    2026-11-28 on the Stage 3 tables — the server actions use the
--    service-role key and it needs explicit grants too.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil). RLS select policies below are the
--    read-side safety net.

-- ---------------------------------------------------------------------------
-- leaderboard_awards: one row per confirmed Most Improved winner.
-- coach_id: the coach whose group the board belongs to.
-- month: the calendar month, 'YYYY-MM' (e.g. '2026-11').
-- pupil_id: the winning pupil — always the most improved pupil on
--   the Paid plan with improvement > 0 (Free pupils can top the
--   board on improvement but never take the voucher — the prototype's
--   rule, enforced in src/app/actions-stage8.ts).
-- base_score / latest_score: the winner's Combine scores at the two
--   ends of the month (baseline = latest test before the month, or
--   their first test inside it when they tested twice in the month;
--   latest = latest test inside the month) — the prototype's award
--   record shape, kept so past winners show "68 → 74 · +6".
-- improvement: latest_score - base_score at confirm time, stored so
--   the award still reads correctly if a test is ever corrected.
-- reward_id: the 10% off next-package voucher issued into Rewards
--   (public.rewards, kind 'leaderboard', status 'pending' until the
--   coach approves it there). On delete set null — deleting a
--   voucher never deletes the record of the win.
-- unique (coach_id, month): a month can only be confirmed once, so
--   re-confirming the same month returns the existing award and
--   never issues a second voucher.
-- ---------------------------------------------------------------------------
create table if not exists public.leaderboard_awards (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  base_score numeric not null default 0,
  latest_score numeric not null default 0,
  improvement numeric not null default 0,
  reward_id bigint references public.rewards(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (coach_id, month)
);
create index if not exists leaderboard_awards_coach_month_idx on public.leaderboard_awards (coach_id, month);
create index if not exists leaderboard_awards_pupil_idx on public.leaderboard_awards (pupil_id);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.leaderboard_awards enable row level security;

grant select, insert, update, delete on public.leaderboard_awards to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.leaderboard_awards to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Leaderboard awards: the coach themselves, or a pupil of that coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "leaderboard_awards: coach reads own awards" on public.leaderboard_awards;
drop policy if exists "leaderboard_awards: pupil reads own coach's awards" on public.leaderboard_awards;
create policy "leaderboard_awards: coach reads own awards"
  on public.leaderboard_awards for select
  using ((select auth.uid()) = coach_id);
create policy "leaderboard_awards: pupil reads own coach's awards"
  on public.leaderboard_awards for select
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.coach_id = leaderboard_awards.coach_id
  ));
