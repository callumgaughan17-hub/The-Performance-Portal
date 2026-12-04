-- The Performance Portal — Stage 6 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage2.sql
-- (Stage 2 — the drills library is needed so practice logs can point
-- at a drill). It creates the Stage 6 practice + rounds tables:
-- practice_logs and rounds.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    practice_logs/rounds.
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
-- practice_logs: one row per practice session a pupil logs.
-- drill_id: the drill practised, or null for "General practice".
-- log_date: the day practised (a date, not a timestamp — the streak
--   counts consecutive days with at least one log).
-- reps_done: reps / balls hit (0 when not counted).
-- score: free text, e.g. "7 of 9 up and down · carry 59 yds".
-- feel: Great / Good / OK / Tough (same four options as the Muse
--   prototype).
-- note: optional note for the coach.
-- ---------------------------------------------------------------------------
-- coach_id: null until the pupil joins a coach (a pupil can log
--   practice before joining — unlike swings, which need a coach).
create table if not exists public.practice_logs (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  drill_id bigint references public.drills(id) on delete set null,
  log_date date not null,
  reps_done integer not null default 0 check (reps_done >= 0),
  score text not null default '',
  feel text not null default '' check (feel in ('', 'Great', 'Good', 'OK', 'Tough')),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists practice_logs_pupil_id_idx on public.practice_logs (pupil_id);
create index if not exists practice_logs_log_date_idx on public.practice_logs (log_date);

-- ---------------------------------------------------------------------------
-- rounds: one row per on-course round a pupil logs.
-- holes: 9 or 18 — the round form handles both explicitly (par and
--   fairways-in-play default to 36/7 for 9 holes, 72/14 for 18).
-- gross_score: total strokes. par: course par for the holes played.
-- gir: greens in regulation (out of `holes`).
-- putts: total putts.
-- fairways_hit / fairways_total: fairways hit out of the fairways
--   in play (14 for 18 holes, 7 for 9 — a course may have fewer).
-- sg_putting: Strokes Gained-STYLE putting, worked out by the app
--   as benchmark putts minus actual putts — benchmark 32 for 18
--   holes, 16 for 9 holes. It is a simple benchmark comparison,
--   labelled "Strokes Gained-style" in the app, never official
--   on-course Strokes Gained. (The Muse prototype takes this number
--   by hand; the hosted app computes it from putts instead, so the
--   pupil never has to work it out.)
-- note: optional note, e.g. what decided the score.
-- ---------------------------------------------------------------------------
create table if not exists public.rounds (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  round_date date not null,
  course text not null default '',
  holes integer not null default 18 check (holes in (9, 18)),
  gross_score integer not null check (gross_score > 0 and gross_score <= 250),
  par integer not null default 72 check (par >= 27 and par <= 80),
  gir integer not null default 0 check (gir >= 0 and gir <= holes),
  putts integer not null default 0 check (putts >= 0 and putts <= 108),
  fairways_hit integer not null default 0 check (fairways_hit >= 0),
  fairways_total integer not null default 14 check (fairways_total >= 0 and fairways_total <= 14),
  sg_putting numeric,
  note text not null default '',
  created_at timestamptz not null default now(),
  check (fairways_hit <= fairways_total)
);
create index if not exists rounds_pupil_id_idx on public.rounds (pupil_id);
create index if not exists rounds_round_date_idx on public.rounds (round_date);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.practice_logs enable row level security;
alter table public.rounds enable row level security;

grant select, insert, update, delete on public.practice_logs to anon, authenticated;
grant select, insert, update, delete on public.rounds to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.practice_logs to service_role;
grant select, insert, update, delete on public.rounds to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Practice logs: the pupil themselves, or their coach.
create policy "practice_logs: pupil reads own logs"
  on public.practice_logs for select
  using ((select auth.uid()) = pupil_id);
create policy "practice_logs: coach reads own pupils' logs"
  on public.practice_logs for select
  using (exists (
    select 1 from public.profiles p
    where p.id = practice_logs.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Rounds: the pupil themselves, or their coach.
create policy "rounds: pupil reads own rounds"
  on public.rounds for select
  using ((select auth.uid()) = pupil_id);
create policy "rounds: coach reads own pupils' rounds"
  on public.rounds for select
  using (exists (
    select 1 from public.profiles p
    where p.id = rounds.pupil_id and p.coach_id = (select auth.uid())
  ));
