-- The Performance Portal — Stage 6: 30-minute lessons (half a credit)
-- Run this in Supabase > SQL Editor, BEFORE pushing the Stage 6 code
-- (the code reads/writes the new slot times and fractional credits).
--
-- What it does:
--  * Widens the slot-time CHECK constraints on coach_availability,
--    blocked_slots and bookings from the 15 hourly/old times to all
--    24 half-hour starts, 08:00–19:30 (last lesson ends 20:00).
--    Existing bookings on the old times (e.g. 10:30) still validate.
--  * package_credits.lessons_total / lessons_used: integer -> numeric,
--    so a 30-minute lesson can spend half a credit (0.5). Existing
--    integer values cast losslessly — 1 credit stays 1, nobody's
--    balance changes. The app only ever writes whole or half values
--    (enforced by the lessons_used half-step check below).
--  * bookings.duration_mins: only 30 or 60 (existing rows are 60).
--  * blocked_slots gains duration_mins (30 or 60, default 30): a
--    block covers one 30-minute slot. Existing rows are backfilled
--    to 60 — under the old hourly regime a block meant the whole
--    hour, so this preserves exactly what those coaches blocked.
--
-- Safe to re-run: every constraint is dropped before it is re-added,
-- every column uses `add column if not exists`, and the backfill is
-- idempotent.

-- ---------------------------------------------------------------------------
-- Slot times: 24 half-hour starts, 08:00–19:30 (last lesson ends 20:00).
-- ---------------------------------------------------------------------------

-- coach_availability.slot_time
alter table public.coach_availability drop constraint if exists coach_availability_slot_time_check;
alter table public.coach_availability add constraint coach_availability_slot_time_check
  check (slot_time in (
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
    '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '17:30', '18:00', '18:30', '19:00', '19:30'
  ));

-- blocked_slots.start_time
alter table public.blocked_slots drop constraint if exists blocked_slots_start_time_check;
alter table public.blocked_slots add constraint blocked_slots_start_time_check
  check (start_time in (
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
    '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '17:30', '18:00', '18:30', '19:00', '19:30'
  ));

-- bookings.start_time
alter table public.bookings drop constraint if exists bookings_start_time_check;
alter table public.bookings add constraint bookings_start_time_check
  check (start_time in (
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
    '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '17:30', '18:00', '18:30', '19:00', '19:30'
  ));

-- ---------------------------------------------------------------------------
-- Credits in half-credit steps: integer -> numeric. No data changes —
-- every existing value is a whole number and casts to itself.
-- ---------------------------------------------------------------------------
alter table public.package_credits
  alter column lessons_total type numeric;
alter table public.package_credits
  alter column lessons_used type numeric;

-- The app only ever writes whole or half credits; reject anything
-- else at the database so a bug can never silently corrupt a balance.
alter table public.package_credits drop constraint if exists package_credits_lessons_used_half_check;
alter table public.package_credits add constraint package_credits_lessons_used_half_check
  check (lessons_used * 2 = floor(lessons_used * 2));

-- ---------------------------------------------------------------------------
-- Lesson length: 30 or 60 minutes only.
-- ---------------------------------------------------------------------------
alter table public.bookings drop constraint if exists bookings_duration_mins_check;
alter table public.bookings add constraint bookings_duration_mins_check
  check (duration_mins in (30, 60));

-- ---------------------------------------------------------------------------
-- Blocked slots gain a length. New blocks cover one 30-minute slot;
-- existing rows were hour-long blocks under the old regime, so they
-- are backfilled to 60 to preserve what those coaches blocked.
-- ---------------------------------------------------------------------------
alter table public.blocked_slots
  add column if not exists duration_mins integer;
-- Existing rows (hour-long blocks under the old regime) get 60.
-- The update only touches NULL rows, so re-running never changes
-- a 30-minute block created after this migration.
update public.blocked_slots set duration_mins = 60 where duration_mins is null;
alter table public.blocked_slots alter column duration_mins set not null;
alter table public.blocked_slots alter column duration_mins set default 30;
alter table public.blocked_slots drop constraint if exists blocked_slots_duration_mins_check;
alter table public.blocked_slots add constraint blocked_slots_duration_mins_check
  check (duration_mins in (30, 60));
