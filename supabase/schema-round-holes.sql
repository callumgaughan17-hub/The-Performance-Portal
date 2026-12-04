-- The Performance Portal — Hole-by-hole rounds schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage6.sql
-- (Stage 6 — the rounds table is needed so holes can point at a
-- round). It creates the round_holes table: one row per hole of a
-- logged round, so a round can be entered hole by hole instead of
-- as totals only.
--
-- IMPORTANT — run order does not matter for the app: the app code
-- degrades gracefully if this table does not exist yet (rounds
-- without hole rows simply display as totals, as they always have,
-- and saving a hole-by-hole round returns a plain message telling
-- you to run this file). Run it whenever you like, then hole-by-hole
-- entry works.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    round_holes.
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
-- round_holes: one row per hole of a logged on-course round.
-- round_id: the round this hole belongs to (deleting the round
--   deletes its holes).
-- hole_number: 1–18 (1–9 front 9, 10–18 back 9 for 9-hole rounds).
-- par: 3/4/5 for the hole. score: strokes on the hole.
-- putts: putts on the hole (0–6; never more than the score).
-- gir: green in regulation — the app derives it (green reached in
--   score − putts strokes, GIR when that is ≤ par − 2) and the
--   pupil/coach can tap to override it.
-- fairway: 'hit' / 'left' / 'right' on par 4s and 5s; null on par 3s
--   (no fairway in play) and when not recorded.
-- penalties: penalty strokes on the hole (0 by default — the score
--   already includes them; this is just the record of why).
-- ---------------------------------------------------------------------------
create table if not exists public.round_holes (
  id bigint generated always as identity primary key,
  round_id bigint not null references public.rounds(id) on delete cascade,
  hole_number integer not null check (hole_number >= 1 and hole_number <= 18),
  par integer not null check (par in (3, 4, 5)),
  score integer not null check (score >= 1 and score <= 15),
  putts integer not null default 0 check (putts >= 0 and putts <= 6),
  gir boolean not null default false,
  fairway text check (fairway is null or fairway in ('hit', 'left', 'right')),
  penalties integer not null default 0 check (penalties >= 0 and penalties <= 4),
  created_at timestamptz not null default now(),
  unique (round_id, hole_number),
  check (putts <= score)
);
create index if not exists round_holes_round_id_idx on public.round_holes (round_id);
create index if not exists round_holes_round_hole_idx on public.round_holes (round_id, hole_number);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.round_holes enable row level security;

grant select, insert, update, delete on public.round_holes to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.round_holes to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Round holes: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "round_holes: pupil reads own holes" on public.round_holes;
drop policy if exists "round_holes: coach reads own pupils' holes" on public.round_holes;
create policy "round_holes: pupil reads own holes"
  on public.round_holes for select
  using (exists (
    select 1 from public.rounds r
    where r.id = round_holes.round_id and r.pupil_id = (select auth.uid())
  ));
create policy "round_holes: coach reads own pupils' holes"
  on public.round_holes for select
  using (exists (
    select 1 from public.rounds r
    join public.profiles p on p.id = r.pupil_id
    where r.id = round_holes.round_id and p.coach_id = (select auth.uid())
  ));
