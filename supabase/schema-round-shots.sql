-- The Performance Portal — Shot-by-shot rounds schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage6.sql
-- (Stage 6 — the rounds table is needed so shots can point at a
-- round). It creates the round_shots table: one row per shot of a
-- logged round, so strokes gained can be worked out for all four
-- categories (off the tee, approach, around the green, putting).
--
-- IMPORTANT — run order does not matter for the app: the app code
-- degrades gracefully if this table does not exist yet (round shots
-- simply show as none, and saving a shot returns a plain message
-- telling you to run this file). Run it whenever you like, then
-- shot entry works.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    round_shots.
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
-- round_shots: one row per shot of a logged on-course round.
-- round_id: the round this shot belongs to (deleting the round
--   deletes its shots).
-- hole_number: 1–18. shot_number: 1st, 2nd, 3rd… shot of that hole.
-- club: free text from the app's club list (Driver, 3W, Hybrid, 4i…
--   9i, PW, GW, SW, LW, Putter).
-- start_distance_yards: how far from the pin the shot started (the
--   tee shot starts at the hole length — a par-based default of
--   160/400/530 yards unless the coach or pupil typed a length).
-- start_lie: tee / fairway / rough / sand / recovery / green.
-- finish_distance_yards: how far from the pin the ball finished.
--   0 = holed out.
-- hole_par: par of the hole (3/4/5), stored on every shot of the
--   hole so strokes gained can tell a par-3 tee shot (approach)
--   from a par-4/5 tee shot (off the tee).
-- hole_length_yards: the hole length used for the tee shot, when
--   typed in; null means the par default was used (tee strokes
--   gained is then labelled estimated in the app).
-- ---------------------------------------------------------------------------
create table if not exists public.round_shots (
  id bigint generated always as identity primary key,
  round_id bigint not null references public.rounds(id) on delete cascade,
  hole_number integer not null check (hole_number >= 1 and hole_number <= 18),
  shot_number integer not null check (shot_number >= 1 and shot_number <= 15),
  club text not null default '',
  start_distance_yards numeric not null default 0 check (start_distance_yards >= 0 and start_distance_yards <= 700),
  start_lie text not null default 'fairway'
    check (start_lie in ('tee', 'fairway', 'rough', 'sand', 'recovery', 'green')),
  finish_distance_yards numeric not null default 0 check (finish_distance_yards >= 0 and finish_distance_yards <= 700),
  hole_par integer not null default 4 check (hole_par in (3, 4, 5)),
  hole_length_yards integer check (hole_length_yards is null or (hole_length_yards >= 50 and hole_length_yards <= 700)),
  created_at timestamptz not null default now()
);
create index if not exists round_shots_round_id_idx on public.round_shots (round_id);
create index if not exists round_shots_round_hole_idx on public.round_shots (round_id, hole_number, shot_number);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.round_shots enable row level security;

grant select, insert, update, delete on public.round_shots to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.round_shots to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Round shots: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "round_shots: pupil reads own shots" on public.round_shots;
drop policy if exists "round_shots: coach reads own pupils' shots" on public.round_shots;
create policy "round_shots: pupil reads own shots"
  on public.round_shots for select
  using (exists (
    select 1 from public.rounds r
    where r.id = round_shots.round_id and r.pupil_id = (select auth.uid())
  ));
create policy "round_shots: coach reads own pupils' shots"
  on public.round_shots for select
  using (exists (
    select 1 from public.rounds r
    join public.profiles p on p.id = r.pupil_id
    where r.id = round_shots.round_id and p.coach_id = (select auth.uid())
  ));
