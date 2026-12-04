-- The Performance Portal — Stage 4 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage3.sql
-- (Stage 3). It creates the Stage 4 messaging table and extends the
-- Stage 3 notifications table so it can be read/unread and carry the
-- two new Stage 4 kinds (feedback_ready, drill_assigned).
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    messages/notifications.
--  * GRANT select/insert/update/delete on every new table to anon,
--    authenticated AND service_role, or the app gets "permission
--    denied for table ...". The server actions use the service-role
--    key — Stage 3 needed exactly this fix on 2026-11-28 (Vercel
--    logs showed "permission denied for table blocked_slots /
--    coach_availability" on every Bookings button press).
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / pupil themselves). RLS select policies
--    below are the read-side safety net.

-- ---------------------------------------------------------------------------
-- messages: one row per chat message in a coach–pupil thread.
-- A thread is (coach_id, pupil_id); there is exactly one thread per
-- coach–pupil pair — no group chats. sender_role is who wrote it.
-- read_at is null until the OTHER side has opened the thread; the
-- sender's own messages are never "unread" for them.
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('coach', 'pupil')),
  body text not null check (char_length(body) >= 1 and char_length(body) <= 2000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_thread_idx on public.messages (coach_id, pupil_id, created_at);
create index if not exists messages_unread_idx on public.messages (pupil_id, read_at) where read_at is null;
create index if not exists messages_unread_coach_idx on public.messages (coach_id, read_at) where read_at is null;

-- ---------------------------------------------------------------------------
-- notifications (Stage 3 table): two small extensions.
--  * read_at — null = unread. Stage 3 never needed it (notifications
--    were only listed); Stage 4's Inbox marks them read.
--  * kind — allow the two new Stage 4 kinds. The check constraint is
--    dropped and re-added so the file is safe to re-run.
-- ---------------------------------------------------------------------------
alter table public.notifications add column if not exists read_at timestamptz;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned'
  ));

-- Partial index so the Inbox unread counts stay cheap.
create index if not exists notifications_unread_idx
  on public.notifications (recipient_role, read_at) where read_at is null;

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.messages enable row level security;

grant select, insert, update, delete on public.messages to anon, authenticated;
grant select, insert, update, delete on public.messages to service_role;
grant usage, select on all sequences in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- messages: the coach in the thread reads it; the pupil in the thread
-- reads it. Nobody else (including other pupils of the same coach).
create policy "messages: coach reads own threads"
  on public.messages for select
  using ((select auth.uid()) = coach_id);
create policy "messages: pupil reads own thread"
  on public.messages for select
  using ((select auth.uid()) = pupil_id);
