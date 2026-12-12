-- The Performance Portal — Darts module, Stage 1 foundations
-- (12 Dec 2026)
--
-- Darts is HIDDEN from the public while it is built: only founders
-- (profiles.is_founder) can reach the /darts routes, and the
-- homepage sport picker renders for founders only. The module is
-- isolated for easy removal — every table is darts_-prefixed, no
-- existing table is altered, and removing darts later is: delete
-- src/app/darts + src/lib/darts.ts, drop the darts_ tables below.
--
-- Additive only: six new tables, nothing else. Golf flows are
-- untouched. Account deletion: darts_players cascades with the
-- profile, taking matches/legs/tests/assignments with it; a coach
-- profile deletion cascades their darts_drills and nulls
-- darts_players.coach_id.
--
-- RLS policies below are the read/write safety net (owner = the
-- player's own profile, their coach, and founders); the app also
-- re-checks the founder gate server-side on every /darts route.
-- Grants are mandatory (see the Stage 2 header — a missing grant
-- broke coach sign-in on 2026-11-27).
--
-- Idempotent: safe to re-run (create table if not exists, drop
-- policy if exists before create policy).

-- One row per person playing darts in TPP. profile_id is the
-- existing TPP account; coach_id is their darts coach's profile
-- (nullable — standalone players have no coach, same as golf).
create table if not exists public.darts_players (
  id bigint generated always as identity primary key,
  profile_id uuid not null unique references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  display_name text,
  created_at timestamptz not null default now()
);
create index if not exists darts_players_coach_id_idx
  on public.darts_players (coach_id);

-- A match: best-of legs/sets against an opponent (a person, a bot,
-- or solo practice). source says where the data came from — free
-- text on purpose, so new import routes never need a migration:
-- 'scorer' (built-in), 'dartsmind', 'dartcounter', 'orakel'
-- (Darts Orakel), 'seer' (Unicorn SEER), 'omni' (Target Omni),
-- 'scolia', 'csv', 'manual'. source_detail keeps the raw import
-- payload (parsed screenshot fields, CSV row, device export) so
-- an import can be re-checked or re-parsed later.
create table if not exists public.darts_matches (
  id bigint generated always as identity primary key,
  player_id bigint not null references public.darts_players(id) on delete cascade,
  opponent_name text,
  format text not null default 'best_of_5_legs',
  source text not null default 'scorer',
  source_detail jsonb,
  played_at timestamptz not null default now(),
  legs_won int not null default 0,
  legs_lost int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists darts_matches_player_id_idx
  on public.darts_matches (player_id);
create index if not exists darts_matches_played_at_idx
  on public.darts_matches (played_at);

-- One leg of a match. visits is the visit-by-visit scores
-- ([100, 60, 140, ...]); darts is the full dart-by-dart history
-- when known (built-in scorer / Dartsmind import), e.g.
-- [{"label":"T20","value":60},{"label":"20","value":20}, ...].
-- checkout_score / checkout_dart record the finish taken
-- (e.g. 40 with "D20"); first9_scored is points from the first
-- nine darts, for the first-9 average.
create table if not exists public.darts_legs (
  id bigint generated always as identity primary key,
  match_id bigint not null references public.darts_matches(id) on delete cascade,
  leg_number int not null default 1,
  darts_thrown int not null default 0,
  scored int not null default 0,
  checkout_score int,
  checkout_dart text,
  won boolean not null default false,
  first9_scored int,
  visits jsonb not null default '[]'::jsonb,
  darts jsonb,
  created_at timestamptz not null default now()
);
create index if not exists darts_legs_match_id_idx
  on public.darts_legs (match_id);

-- Test Centre results (the darts Combine equivalent): checkout
-- challenge, doubles around the board, scoring test, bull test.
-- score is the headline number; detail carries the breakdown
-- (per-band finishes, darts per double, visit list, ...).
create table if not exists public.darts_tests (
  id bigint generated always as identity primary key,
  player_id bigint not null references public.darts_players(id) on delete cascade,
  kind text not null check (kind in ('checkout', 'doubles', 'scoring', 'bull')),
  score numeric not null default 0,
  detail jsonb not null default '{}'::jsonb,
  taken_at timestamptz not null default now()
);
create index if not exists darts_tests_player_id_idx
  on public.darts_tests (player_id);
create index if not exists darts_tests_kind_idx
  on public.darts_tests (kind);

-- Coach-set drills. Categories mirror the sketch: scoring,
-- doubles, checkouts, bull, pressure/routine.
create table if not exists public.darts_drills (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  category text not null default 'scoring'
    check (category in ('scoring', 'doubles', 'checkouts', 'bull', 'pressure')),
  instructions text,
  created_at timestamptz not null default now()
);
create index if not exists darts_drills_coach_id_idx
  on public.darts_drills (coach_id);

create table if not exists public.darts_drill_assignments (
  id bigint generated always as identity primary key,
  drill_id bigint not null references public.darts_drills(id) on delete cascade,
  player_id bigint not null references public.darts_players(id) on delete cascade,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (drill_id, player_id)
);
create index if not exists darts_drill_assignments_player_id_idx
  on public.darts_drill_assignments (player_id);
create index if not exists darts_drill_assignments_drill_id_idx
  on public.darts_drill_assignments (drill_id);

alter table public.darts_players enable row level security;
alter table public.darts_matches enable row level security;
alter table public.darts_legs enable row level security;
alter table public.darts_tests enable row level security;
alter table public.darts_drills enable row level security;
alter table public.darts_drill_assignments enable row level security;

grant select, insert, update, delete on public.darts_players to anon, authenticated;
grant select, insert, update, delete on public.darts_matches to anon, authenticated;
grant select, insert, update, delete on public.darts_legs to anon, authenticated;
grant select, insert, update, delete on public.darts_tests to anon, authenticated;
grant select, insert, update, delete on public.darts_drills to anon, authenticated;
grant select, insert, update, delete on public.darts_drill_assignments to anon, authenticated;
grant select, insert, update, delete on public.darts_players to service_role;
grant select, insert, update, delete on public.darts_matches to service_role;
grant select, insert, update, delete on public.darts_legs to service_role;
grant select, insert, update, delete on public.darts_tests to service_role;
grant select, insert, update, delete on public.darts_drills to service_role;
grant select, insert, update, delete on public.darts_drill_assignments to service_role;
grant usage, select on all sequences in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- Founder check used across the policies below:
--   exists (select 1 from public.profiles p
--           where p.id = (select auth.uid()) and p.is_founder)
-- (Wrapped (select auth.uid()) form — see schema-rls-init-plan-fix.sql.
-- Note Supabase stores it back as ( SELECT auth.uid() AS uid).)

-- darts_players: the player themselves, their coach, or a founder
-- reads; the player or a founder writes their own row.
drop policy if exists "darts_players: owner, coach or founder reads" on public.darts_players;
create policy "darts_players: owner, coach or founder reads"
  on public.darts_players for select
  using (
    (select auth.uid()) = profile_id
    or (select auth.uid()) = coach_id
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );
drop policy if exists "darts_players: owner or founder writes" on public.darts_players;
create policy "darts_players: owner or founder writes"
  on public.darts_players for all
  using (
    (select auth.uid()) = profile_id
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  )
  with check (
    (select auth.uid()) = profile_id
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );

-- darts_matches / darts_tests: reached through the player row.
drop policy if exists "darts_matches: owner, coach or founder reads" on public.darts_matches;
create policy "darts_matches: owner, coach or founder reads"
  on public.darts_matches for select
  using (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_matches.player_id
      and (
        dp.profile_id = (select auth.uid())
        or dp.coach_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));
drop policy if exists "darts_matches: owner or founder writes" on public.darts_matches;
create policy "darts_matches: owner or founder writes"
  on public.darts_matches for all
  using (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_matches.player_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ))
  with check (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_matches.player_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));

drop policy if exists "darts_tests: owner, coach or founder reads" on public.darts_tests;
create policy "darts_tests: owner, coach or founder reads"
  on public.darts_tests for select
  using (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_tests.player_id
      and (
        dp.profile_id = (select auth.uid())
        or dp.coach_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));
drop policy if exists "darts_tests: owner or founder writes" on public.darts_tests;
create policy "darts_tests: owner or founder writes"
  on public.darts_tests for all
  using (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_tests.player_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ))
  with check (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_tests.player_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));

-- darts_legs: reached through match -> player.
drop policy if exists "darts_legs: owner, coach or founder reads" on public.darts_legs;
create policy "darts_legs: owner, coach or founder reads"
  on public.darts_legs for select
  using (exists (
    select 1 from public.darts_matches dm
    join public.darts_players dp on dp.id = dm.player_id
    where dm.id = darts_legs.match_id
      and (
        dp.profile_id = (select auth.uid())
        or dp.coach_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));
drop policy if exists "darts_legs: owner or founder writes" on public.darts_legs;
create policy "darts_legs: owner or founder writes"
  on public.darts_legs for all
  using (exists (
    select 1 from public.darts_matches dm
    join public.darts_players dp on dp.id = dm.player_id
    where dm.id = darts_legs.match_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ))
  with check (exists (
    select 1 from public.darts_matches dm
    join public.darts_players dp on dp.id = dm.player_id
    where dm.id = darts_legs.match_id
      and (
        dp.profile_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid()) and p.is_founder
        )
      )
  ));

-- darts_drills: the coach who set them, players assigned them,
-- or a founder reads; the coach or a founder writes.
drop policy if exists "darts_drills: coach, assigned player or founder reads" on public.darts_drills;
create policy "darts_drills: coach, assigned player or founder reads"
  on public.darts_drills for select
  using (
    (select auth.uid()) = coach_id
    or exists (
      select 1 from public.darts_drill_assignments da
      join public.darts_players dp on dp.id = da.player_id
      where da.drill_id = darts_drills.id
        and dp.profile_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );
drop policy if exists "darts_drills: coach or founder writes" on public.darts_drills;
create policy "darts_drills: coach or founder writes"
  on public.darts_drills for all
  using (
    (select auth.uid()) = coach_id
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  )
  with check (
    (select auth.uid()) = coach_id
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );

-- darts_drill_assignments: the player, the drill's coach, or a
-- founder reads; the coach or a founder assigns; the player can
-- update their own row (tick the drill off).
drop policy if exists "darts_drill_assignments: player, coach or founder reads" on public.darts_drill_assignments;
create policy "darts_drill_assignments: player, coach or founder reads"
  on public.darts_drill_assignments for select
  using (
    exists (
      select 1 from public.darts_players dp
      where dp.id = darts_drill_assignments.player_id
        and dp.profile_id = (select auth.uid())
    )
    or exists (
      select 1 from public.darts_drills dd
      where dd.id = darts_drill_assignments.drill_id
        and dd.coach_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );
drop policy if exists "darts_drill_assignments: coach or founder writes" on public.darts_drill_assignments;
create policy "darts_drill_assignments: coach or founder writes"
  on public.darts_drill_assignments for all
  using (
    exists (
      select 1 from public.darts_drills dd
      where dd.id = darts_drill_assignments.drill_id
        and dd.coach_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  )
  with check (
    exists (
      select 1 from public.darts_drills dd
      where dd.id = darts_drill_assignments.drill_id
        and dd.coach_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_founder
    )
  );
drop policy if exists "darts_drill_assignments: player ticks off own" on public.darts_drill_assignments;
create policy "darts_drill_assignments: player ticks off own"
  on public.darts_drill_assignments for update
  using (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_drill_assignments.player_id
      and dp.profile_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.darts_players dp
    where dp.id = darts_drill_assignments.player_id
      and dp.profile_id = (select auth.uid())
  ));
