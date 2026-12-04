-- The Performance Portal — Per-coach reward settings schema
-- (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage7.sql
-- (Stage 7 — rewards is what the settings configure). It creates the
-- coach_reward_settings table: one row per coach x reward trigger,
-- holding that coach's own reward for the trigger — its type
-- (% off, fixed £ off, free coffee, or a custom reward), value,
-- label, expiry, and whether the trigger is switched on at all.
--
-- Defaults (the prototype's values, seeded below for every existing
-- coach): goal 15% off, 90 days; coffee free coffee, 30 days;
-- referral 10% off, 90 days; leaderboard 10% off, 90 days.
-- A coach who never touches Settings gets exactly today's rewards.
--
-- What the app does with these rows (src/lib/rewards.ts):
--  * issueReward loads the coach's setting for (coach, trigger);
--    a disabled trigger issues nothing (reason "disabled"); the
--    title, discount and expiry all follow the setting, and the
--    claim sentence is appended to the voucher description.
--  * Until this SQL is run the table does not exist and the app
--    falls back to the defaults above, so nothing breaks.
--  * A "free lesson" is NOT a reward type: a coach who wants one
--    writes it as a custom reward (free-text label, no credit
--    mechanics in this pass).
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from THIS table's
--    policies, which is safe — profiles policies never reference
--    coach_reward_settings.
--  * GRANT select/insert/update/delete on every new table to anon,
--    authenticated AND service_role, or the app gets "permission
--    denied for table ...". (Found 2026-11-27 on profiles, and again
--    2026-11-28 on the Stage 3 tables — the server actions use the
--    service-role key and it needs explicit grants too.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / coach themselves). RLS select policies
--    below are the read-side safety net.
--
-- Safe to re-run: `create table if not exists` throughout, the
-- policies are dropped first (Postgres has no CREATE POLICY IF NOT
-- EXISTS), and the seed uses `on conflict do nothing` — it never
-- overwrites a coach's saved settings.

-- ---------------------------------------------------------------------------
-- coach_reward_settings: one row per coach x trigger.
-- coach_id: the coach who owns the setting.
-- trigger: 'goal' | 'coffee' | 'referral' | 'leaderboard' — the
--   four Stage 7 reward triggers.
-- enabled: false switches the trigger off — no voucher is issued
--   for it (issueReward returns reason "disabled"); the leaderboard
--   win itself is still recorded, just with no voucher.
-- reward_type: 'percent_off' (% off the next package),
--   'fixed_off' (a fixed £ amount off the next package),
--   'coffee' (a free coffee), 'custom' (free-text label — the
--   coach's own wording; a free lesson is done this way).
-- percent_off: 1–100 when reward_type is 'percent_off' (0% is
--   rejected by the app — the rewards.discount_percent CHECK
--   requires >= 1, so a 0% voucher could never be stored — and
--   null otherwise). The column CHECK below allows 0 so the
--   table never blocks a save the app already validated; the app
--   is the gate.
-- amount_off_pence: > 0 when reward_type is 'fixed_off'
--   (the app caps it at £500), null otherwise.
-- label: the coach's own wording, shown as the voucher title and
--   in the claim sentence when set; null means the app uses the
--   default title / value wording for the trigger.
-- expiry_days: how long the voucher stays valid, 1–365 days.
-- unique (coach_id, trigger): one setting per trigger per coach.
-- ---------------------------------------------------------------------------
create table if not exists public.coach_reward_settings (
  coach_id uuid not null references public.profiles(id) on delete cascade,
  trigger text not null check (trigger in ('goal', 'coffee', 'referral', 'leaderboard')),
  enabled boolean not null default true,
  reward_type text not null default 'percent_off' check (reward_type in ('percent_off', 'fixed_off', 'coffee', 'custom')),
  percent_off integer check (percent_off is null or (percent_off >= 0 and percent_off <= 100)),
  amount_off_pence integer check (amount_off_pence is null or amount_off_pence > 0),
  label text,
  expiry_days integer not null default 90 check (expiry_days >= 1 and expiry_days <= 365),
  unique (coach_id, trigger)
);
create index if not exists coach_reward_settings_coach_idx on public.coach_reward_settings (coach_id);

-- ---------------------------------------------------------------------------
-- Seed: one row per trigger, with the defaults above (labels NULL),
-- for every existing coach. Safe to re-run: on conflict do nothing,
-- so a coach who has already saved their own settings is never
-- overwritten. Coaches who sign up later get the defaults from the
-- app (getCoachRewardSettings falls back per trigger) until they
-- save — no seed row is needed for them.
-- ---------------------------------------------------------------------------
insert into public.coach_reward_settings
  (coach_id, trigger, enabled, reward_type, percent_off, amount_off_pence, label, expiry_days)
select p.id, t.trigger, true, t.reward_type, t.percent_off, null, null, t.expiry_days
from public.profiles p
cross join (values
  ('goal', 'percent_off', 15, 90),
  ('coffee', 'coffee', null::integer, 30),
  ('referral', 'percent_off', 10, 90),
  ('leaderboard', 'percent_off', 10, 90)
) as t(trigger, reward_type, percent_off, expiry_days)
where p.role = 'coach'
on conflict (coach_id, trigger) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.coach_reward_settings enable row level security;

grant select, insert, update, delete on public.coach_reward_settings to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.coach_reward_settings to service_role;

-- Reward settings: the coach themselves, or a pupil of that coach
-- (pupils read their own coach's settings so their Rewards page
-- can show what each trigger earns).
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "coach_reward_settings: coach reads own" on public.coach_reward_settings;
drop policy if exists "coach_reward_settings: pupil reads own coach's" on public.coach_reward_settings;
create policy "coach_reward_settings: coach reads own"
  on public.coach_reward_settings for select
  using ((select auth.uid()) = coach_id);
create policy "coach_reward_settings: pupil reads own coach's"
  on public.coach_reward_settings for select
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.coach_id = coach_reward_settings.coach_id
  ));
