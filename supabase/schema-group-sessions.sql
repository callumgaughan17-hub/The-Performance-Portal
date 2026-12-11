-- The Performance Portal — group sessions (11 Dec 2026)
--
-- A coach runs a group performance session with existing pupils:
-- picks attendees from their roster, picks which tests are running
-- (Combine and/or putting, optionally two rounds of each), enters
-- every score themselves, and the app keeps per-test leaderboards
-- plus overall points standings (10-8-6-5-4-3-2-1 per test).
--
-- Results are NOT a new kind of test row: each entered result is a
-- normal combines / putting_tests row in the pupil's own history,
-- tagged with group_session_id and linked from
-- group_session_results (one row per pupil per session test, so
-- re-entering a result updates the same test row instead of
-- duplicating it in the pupil's history).
--
-- Additive only: new tables, two nullable tag columns, one new
-- notification kind. Account deletion needs no code change:
--   * coach deleted  -> sessions cascade away with the coach
--     profile; pupils' test rows survive (group_session_id is
--     ON DELETE SET NULL, and the existing deletion flow nulls
--     combines.coach_id first).
--   * pupil deleted  -> their participant/result rows cascade;
--     their test rows are deleted by the existing flow.
--
-- RLS select policies below are the read-side safety net; writes
-- go through the app's server actions (service-role key, role and
-- scope re-checked there). Grants are mandatory (see the Stage 2
-- header — a missing grant broke coach sign-in on 2026-11-27).

create table if not exists public.group_sessions (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  session_date date not null,
  status text not null default 'open' check (status in ('open', 'finished')),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists group_sessions_coach_id_idx
  on public.group_sessions (coach_id);
create index if not exists group_sessions_date_idx
  on public.group_sessions (session_date);

create table if not exists public.group_session_pupils (
  session_id bigint not null references public.group_sessions(id) on delete cascade,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  primary key (session_id, pupil_id)
);
create index if not exists group_session_pupils_pupil_idx
  on public.group_session_pupils (pupil_id);

-- One row per test running in the session. kind 'combine' covers
-- every Combine entry route (by hand, Trackman link import, CSV
-- import) — the route is chosen per pupil at entry time, exactly
-- as in the Test Centre. A second round is a second row with its
-- own label ("Combine — round 2").
create table if not exists public.group_session_tests (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.group_sessions(id) on delete cascade,
  kind text not null check (kind in ('combine', 'putting')),
  label text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists group_session_tests_session_idx
  on public.group_session_tests (session_id);

-- The entered result for one pupil in one session test. Exactly
-- one of combine_id / putting_test_id is set, matching the test
-- kind. ON DELETE SET NULL on the test row: if the underlying
-- test is ever deleted from the pupil's history, the session
-- keeps its shape and the cell simply reads as not entered.
create table if not exists public.group_session_results (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.group_sessions(id) on delete cascade,
  session_test_id bigint not null references public.group_session_tests(id) on delete cascade,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  combine_id bigint references public.combines(id) on delete set null,
  putting_test_id bigint references public.putting_tests(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_test_id, pupil_id)
);
create index if not exists group_session_results_session_idx
  on public.group_session_results (session_id);
create index if not exists group_session_results_pupil_idx
  on public.group_session_results (pupil_id);

-- Tag on the test rows themselves, so a pupil's history can show
-- "from a group session" and the tag survives even if the result
-- link is cleared.
alter table public.combines
  add column if not exists group_session_id bigint
  references public.group_sessions(id) on delete set null;
alter table public.putting_tests
  add column if not exists group_session_id bigint
  references public.group_sessions(id) on delete set null;

-- New notification kind: pupil told their final position when the
-- coach finishes a session. Full list — every existing kind plus
-- 'group_session_result' (26 -> 27).
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned', 'drill_completed',
    'round_added', 'practice_logged', 'swing_uploaded',
    'combine_completed',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended',
    'coach_trial_ending', 'coach_trial_ended',
    'coach_grace_ending', 'coach_readonly',
    'welcome',
    'message',
    'group_session_result'
  ));

alter table public.group_sessions enable row level security;
alter table public.group_session_pupils enable row level security;
alter table public.group_session_tests enable row level security;
alter table public.group_session_results enable row level security;

grant select, insert, update, delete on public.group_sessions to anon, authenticated;
grant select, insert, update, delete on public.group_session_pupils to anon, authenticated;
grant select, insert, update, delete on public.group_session_tests to anon, authenticated;
grant select, insert, update, delete on public.group_session_results to anon, authenticated;
grant select, insert, update, delete on public.group_sessions to service_role;
grant select, insert, update, delete on public.group_session_pupils to service_role;
grant select, insert, update, delete on public.group_session_tests to service_role;
grant select, insert, update, delete on public.group_session_results to service_role;
grant usage, select on all sequences in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- Sessions: the coach who runs them, or a pupil taking part.
create policy "group_sessions: coach reads own sessions"
  on public.group_sessions for select
  using ((select auth.uid()) = coach_id);
create policy "group_sessions: pupil reads sessions they are in"
  on public.group_sessions for select
  using (exists (
    select 1 from public.group_session_pupils gp
    where gp.session_id = group_sessions.id
      and gp.pupil_id = (select auth.uid())
  ));

-- Attendees: the session's coach, or the pupil themselves.
create policy "group_session_pupils: coach reads own sessions"
  on public.group_session_pupils for select
  using (exists (
    select 1 from public.group_sessions gs
    where gs.id = group_session_pupils.session_id
      and gs.coach_id = (select auth.uid())
  ));
create policy "group_session_pupils: pupil reads own rows"
  on public.group_session_pupils for select
  using ((select auth.uid()) = pupil_id);

-- Tests and results follow the session: coach reads all of their
-- session; a pupil reads only their own result rows (their final
-- position is worked out server-side — other pupils' scores are
-- never sent to them).
create policy "group_session_tests: coach reads own sessions"
  on public.group_session_tests for select
  using (exists (
    select 1 from public.group_sessions gs
    where gs.id = group_session_tests.session_id
      and gs.coach_id = (select auth.uid())
  ));
create policy "group_session_tests: pupil reads sessions they are in"
  on public.group_session_tests for select
  using (exists (
    select 1 from public.group_session_pupils gp
    where gp.session_id = group_session_tests.session_id
      and gp.pupil_id = (select auth.uid())
  ));
create policy "group_session_results: coach reads own sessions"
  on public.group_session_results for select
  using (exists (
    select 1 from public.group_sessions gs
    where gs.id = group_session_results.session_id
      and gs.coach_id = (select auth.uid())
  ));
create policy "group_session_results: pupil reads own results"
  on public.group_session_results for select
  using ((select auth.uid()) = pupil_id);
