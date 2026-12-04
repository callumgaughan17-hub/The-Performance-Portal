-- The Performance Portal — putting tests (foot-by-foot assessment)
--
-- One row per putting test: 5 putts at each of 3/5/8/10/15/20 ft,
-- makes recorded per distance in makes_json, e.g.
--   {"3": 5, "5": 4, "8": 3, "10": 2, "15": 1, "20": 0}
-- The strokes-gained figures are computed from the makes, never
-- stored — see puttingTestSG in src/lib/strokes-gained.ts (Broadie's
-- expected-putts tables, same as the rest of the engine).
--
-- Follows the combines pattern in supabase/schema-stage2.sql:
-- RLS select policies below are the read-side safety net; writes
-- go through the app's server actions (service-role key, role and
-- scope re-checked there). Grants are mandatory (see the Stage 2
-- header — a missing grant broke coach sign-in on 2026-11-27).

create table if not exists public.putting_tests (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid references public.profiles(id) on delete set null,
  test_date date not null,
  makes_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists putting_tests_pupil_id_idx on public.putting_tests (pupil_id);
create index if not exists putting_tests_test_date_idx on public.putting_tests (test_date);

alter table public.putting_tests enable row level security;

grant select, insert, update, delete on public.putting_tests to anon, authenticated;
grant select, insert, update, delete on public.putting_tests to service_role;
grant usage, select on all sequences in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- Putting tests: the pupil themselves, or their coach.
create policy "putting_tests: pupil reads own tests"
  on public.putting_tests for select
  using ((select auth.uid()) = pupil_id);
create policy "putting_tests: coach reads own pupils' tests"
  on public.putting_tests for select
  using (exists (
    select 1 from public.profiles p
    where p.id = putting_tests.pupil_id and p.coach_id = (select auth.uid())
  ));
