-- The Performance Portal — Coach settings + hourly availability schema
-- (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage3.sql
-- AND AFTER supabase/schema-lesson-notes.sql (the bookings /
-- notifications tables it alters are created in Stage 3).
--
-- What it does:
--  * Widens the slot-time CHECK constraints on coach_availability,
--    blocked_slots and bookings from the old 7 times to the union of
--    the 12 new hourly times (08:00–19:00 starts) AND the old 7
--    times — 15 values total — so existing bookings on the old
--    times (e.g. a test booking at 10:30) still validate.
--  * Switches the 8 brand-new hourly slots OFF by default: an
--    is_on=false row for every existing coach x weekday x new slot.
--    The four hourly slots that were already offered (09:00, 12:00,
--    15:00, 18:00) keep their existing rows/defaults.
--  * Adds coach profile columns (club, bio, email notification
--    prefs) and pupil-profile columns (home_club, handedness,
--    about, years_playing) to public.profiles.
--  * Allows 'muted' as a notifications email_status (a coach who
--    switched an email pref off).
--
-- LESSONS FROM STAGES 1–3 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    This file adds no policies at all.
--  * No new tables are created here, so no new grants are needed.
--    (The altered tables already have their grants from Stage 3.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope.
--
-- Safe to re-run: every constraint is dropped before it is re-added,
-- every column uses `add column if not exists`, and the
-- availability seed uses `on conflict do nothing`.

-- ---------------------------------------------------------------------------
-- Slot times: 12 hourly starts, 08:00–19:00 (last lesson ends 20:00),
-- plus the 7 old times kept for existing bookings.
--   New hourly: 08:00, 09:00, 10:00, 11:00, 12:00, 13:00, 14:00,
--                15:00, 16:00, 17:00, 18:00, 19:00
--   Old (kept): 09:00, 10:30, 12:00, 13:30, 15:00, 16:30, 18:00
--   Union (15): 08:00, 09:00, 10:00, 10:30, 11:00, 12:00, 13:00,
--                13:30, 14:00, 15:00, 16:00, 16:30, 17:00, 18:00, 19:00
-- All lessons stay 60 minutes — there is deliberately no
-- lesson-length choice (see STAGE-PLAN.md).
-- ---------------------------------------------------------------------------

-- coach_availability.slot_time
alter table public.coach_availability drop constraint if exists coach_availability_slot_time_check;
alter table public.coach_availability add constraint coach_availability_slot_time_check
  check (slot_time in (
    '08:00', '09:00', '10:00', '10:30', '11:00', '12:00', '13:00',
    '13:30', '14:00', '15:00', '16:00', '16:30', '17:00', '18:00', '19:00'
  ));

-- blocked_slots.start_time
alter table public.blocked_slots drop constraint if exists blocked_slots_start_time_check;
alter table public.blocked_slots add constraint blocked_slots_start_time_check
  check (start_time in (
    '08:00', '09:00', '10:00', '10:30', '11:00', '12:00', '13:00',
    '13:30', '14:00', '15:00', '16:00', '16:30', '17:00', '18:00', '19:00'
  ));

-- bookings.start_time
alter table public.bookings drop constraint if exists bookings_start_time_check;
alter table public.bookings add constraint bookings_start_time_check
  check (start_time in (
    '08:00', '09:00', '10:00', '10:30', '11:00', '12:00', '13:00',
    '13:30', '14:00', '15:00', '16:00', '16:30', '17:00', '18:00', '19:00'
  ));

-- ---------------------------------------------------------------------------
-- New slots start OFF: is_on=false rows for the 8 brand-new hourly
-- slots (08:00, 10:00, 11:00, 13:00, 14:00, 16:00, 17:00, 19:00)
-- x 7 weekdays, for every existing coach. The four hourly slots
-- that were already in the old set (09:00, 12:00, 15:00, 18:00)
-- keep their existing rows/defaults — they are NOT inserted here.
-- A coach switches a new hour on from /coach/settings (Diary hours).
-- Safe to re-run: on conflict do nothing.
-- ---------------------------------------------------------------------------
insert into public.coach_availability (coach_id, weekday, slot_time, is_on)
select p.id, w.weekday, s.slot_time, false
from public.profiles p
cross join (values (0), (1), (2), (3), (4), (5), (6)) as w(weekday)
cross join (values ('08:00'), ('10:00'), ('11:00'), ('13:00'),
                   ('14:00'), ('16:00'), ('17:00'), ('19:00')) as s(slot_time)
where p.role = 'coach'
on conflict (coach_id, weekday, slot_time) do nothing;

-- ---------------------------------------------------------------------------
-- public.profiles: coach settings columns + pupil-profile columns.
-- All nullable (or with a default), so existing rows are unaffected.
--  * club / bio — the coach's public profile (shown to pupils).
--  * email_notify_bookings / email_notify_payments /
--    email_notify_reminders — which notification emails the coach
--    wants (in-app notifications always arrive; these only control
--    the email copy — see src/lib/notify.ts). Default true, so
--    nothing changes for a coach who never touches Settings.
--  * home_club, handedness, about, years_playing — the pupil
--    profile page (built separately) reads/writes these exact
--    column names; no SQL is needed for that page.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists club text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists email_notify_bookings boolean not null default true;
alter table public.profiles add column if not exists email_notify_payments boolean not null default true;
alter table public.profiles add column if not exists email_notify_reminders boolean not null default true;
alter table public.profiles add column if not exists home_club text;
alter table public.profiles add column if not exists handedness text check (handedness in ('left', 'right'));
alter table public.profiles add column if not exists about text;
alter table public.profiles add column if not exists years_playing integer check (years_playing between 0 and 80);

-- ---------------------------------------------------------------------------
-- notifications.email_status: allow 'muted' — a coach notification
-- whose email was skipped because the coach switched that email
-- pref off in Settings (src/lib/notify.ts). The in-app row is
-- still created; only the email copy is muted. The four earlier
-- values are kept — do not drop any.
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_email_status_check;
alter table public.notifications add constraint notifications_email_status_check
  check (email_status in ('queued', 'sent', 'failed', 'not_configured', 'muted'));
