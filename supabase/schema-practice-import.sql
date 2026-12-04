-- The Performance Portal — Practice-session import schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor. It creates the practice_sessions
-- and practice_shots tables: one row per imported launch-monitor
-- session (pasted Trackman report link, or uploaded CSV), and one
-- row per shot in it.
--
-- IMPORTANT — run order does not matter for the app: the app code
-- degrades gracefully if these tables do not exist yet (imported
-- sessions simply show as none, and saving an import returns a
-- plain message telling you to run this file). Run it whenever you
-- like, then the import works.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    practice_sessions / practice_shots.
--  * GRANT select/insert/update/delete on every new table to anon,
--    authenticated AND service_role, or the app gets "permission
--    denied for table ...". (Found 2026-11-27 on profiles, and again
--    2026-11-28 on the Stage 3 tables — the server actions use the
--    service-role key and it needs explicit grants too.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / pupil themselves). RLS select policies
--    below are the read-side safety net.
--
-- ---------------------------------------------------------------------------
-- practice_sessions: one row per imported session.
-- source: trackman (pasted report link) / flightscope / skytrak /
--   foresight / other (CSV where the system could not be told apart).
-- source_url: the Trackman link as pasted; source_filename: the
--   uploaded CSV name. session_date: the session's date.
-- clubs: the clubs in the session, in order first seen.
-- units_source: what the source was read in ("metric" for Trackman
--   JSON, "imperial" for the FlightScope CSV) — storage itself is
--   always yards / mph.
-- ---------------------------------------------------------------------------
create table if not exists public.practice_sessions (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  source text not null check (source in ('trackman', 'flightscope', 'skytrak', 'foresight', 'other')),
  source_url text,
  source_filename text,
  session_date date not null,
  clubs text[] not null default '{}',
  shot_count integer not null default 0 check (shot_count >= 0),
  units_source text not null default 'imperial' check (units_source in ('metric', 'imperial')),
  created_at timestamptz not null default now()
);
create index if not exists practice_sessions_pupil_id_idx on public.practice_sessions (pupil_id);
create index if not exists practice_sessions_date_idx on public.practice_sessions (session_date);

-- ---------------------------------------------------------------------------
-- practice_shots: one row per shot of an imported session.
-- offline_yds: SIGNED offline, yards — LEFT negative, RIGHT
--   positive (one rule, everywhere; see src/lib/practiceImport.ts).
-- target_yards / sg: the target distance the shot was scored
--   against (set by the user on the import preview) and its
--   strokes-gained figure (Combine-style, scratch benchmark).
--   Both null when the shot was imported without a target — SG is
--   never invented for a targetless shot.
-- extra: any other numeric metrics the source carried, kept as-is
--   (key = normalised column/header name).
-- ---------------------------------------------------------------------------
create table if not exists public.practice_shots (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.practice_sessions(id) on delete cascade,
  shot_number integer not null check (shot_number >= 1),
  club text not null default '',
  ball_speed_mph numeric,
  club_speed_mph numeric,
  smash numeric,
  carry_yds numeric,
  total_yds numeric,
  offline_yds numeric,
  spin_rpm numeric,
  launch_angle numeric,
  attack_angle numeric,
  club_path numeric,
  face_angle numeric,
  face_to_path numeric,
  dynamic_loft numeric,
  target_yards numeric,
  sg numeric,
  extra jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists practice_shots_session_id_idx on public.practice_shots (session_id);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.practice_sessions enable row level security;
alter table public.practice_shots enable row level security;

grant select, insert, update, delete on public.practice_sessions to anon, authenticated;
grant select, insert, update, delete on public.practice_shots to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.practice_sessions to service_role;
grant select, insert, update, delete on public.practice_shots to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Imported sessions: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "practice_sessions: pupil reads own sessions" on public.practice_sessions;
drop policy if exists "practice_sessions: coach reads own pupils' sessions" on public.practice_sessions;
create policy "practice_sessions: pupil reads own sessions"
  on public.practice_sessions for select
  using (pupil_id = (select auth.uid()));
create policy "practice_sessions: coach reads own pupils' sessions"
  on public.practice_sessions for select
  using (exists (
    select 1 from public.profiles p
    where p.id = practice_sessions.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Imported shots: through the session they belong to.
drop policy if exists "practice_shots: pupil reads own shots" on public.practice_shots;
drop policy if exists "practice_shots: coach reads own pupils' shots" on public.practice_shots;
create policy "practice_shots: pupil reads own shots"
  on public.practice_shots for select
  using (exists (
    select 1 from public.practice_sessions s
    where s.id = practice_shots.session_id and s.pupil_id = (select auth.uid())
  ));
create policy "practice_shots: coach reads own pupils' shots"
  on public.practice_shots for select
  using (exists (
    select 1 from public.practice_sessions s
    join public.profiles p on p.id = s.pupil_id
    where s.id = practice_shots.session_id and p.coach_id = (select auth.uid())
  ));
