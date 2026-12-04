-- The Performance Portal — Lesson Notes database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage3.sql
-- (Stage 3 — the bookings table is needed so a note can point at a
-- lesson). It creates the lesson_notes table and adds the
-- 'lesson_note' notification kind. It is the only SQL file for this
-- feature; no other un-run file is needed.
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    lesson_notes.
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
-- lesson_notes: one debrief row per booked lesson, written by the
-- coach after the lesson. One note per booking (UNIQUE booking_id) —
-- saving again edits the same note, it never creates a second one.
-- covered: what was worked on in the lesson.
-- practise: what the pupil should practise before the next lesson.
-- ---------------------------------------------------------------------------
create table if not exists public.lesson_notes (
  id bigint generated always as identity primary key,
  booking_id bigint not null unique references public.bookings(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  covered text not null default '',
  practise text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lesson_notes_pupil_id_idx on public.lesson_notes (pupil_id);
create index if not exists lesson_notes_coach_id_idx on public.lesson_notes (coach_id);

-- ---------------------------------------------------------------------------
-- notifications (Stage 3 table): allow the new 'lesson_note' kind.
-- The check constraint is dropped and re-added so the file is safe
-- to re-run. All twelve earlier kinds are kept — do not drop any.
--  * lesson_note — the coach saved a lesson debrief (pupil notified).
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note'
  ));

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.lesson_notes enable row level security;

grant select, insert, update, delete on public.lesson_notes to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.lesson_notes to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Lesson notes: the pupil themselves, or their coach.
-- (Policies are dropped first: Postgres has no CREATE POLICY IF NOT
-- EXISTS, so the drops are what make this file safe to re-run.)
drop policy if exists "lesson_notes: pupil reads own notes" on public.lesson_notes;
drop policy if exists "lesson_notes: coach reads own pupils' notes" on public.lesson_notes;
create policy "lesson_notes: pupil reads own notes"
  on public.lesson_notes for select
  using ((select auth.uid()) = pupil_id);
create policy "lesson_notes: coach reads own pupils' notes"
  on public.lesson_notes for select
  using (exists (
    select 1 from public.profiles p
    where p.id = lesson_notes.pupil_id and p.coach_id = (select auth.uid())
  ));
