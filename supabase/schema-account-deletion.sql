-- Account deletion: let financial records and pupil lesson notes
-- survive an account deletion in anonymised form.
--
-- Companion to src/lib/account-deletion.ts. Run this in the
-- Supabase SQL Editor against the LIVE project
-- The-Performance-Portal (hnspkwwzeziqbrqakwip). Safe to re-run:
-- every constraint is dropped before it is re-added, and
-- DROP NOT NULL on an already-nullable column is a no-op.
-- No data is changed by this file.
--
-- Why: payments.pupil_id / payments.coach_id,
-- commission_months.coach_id, commission_month_pupils.pupil_id /
-- coach_id and lesson_notes.coach_id / booking_id are NOT NULL
-- with ON DELETE CASCADE today, so deleting an account takes the
-- financial audit trail (and a pupil's lesson notes, when their
-- coach deletes) with it. After this file, the deletion code can
-- null the deleting party and keep an anonymised record (amount,
-- package, status, date, receipt code, Stripe references — no
-- name, email or user id), which the company must retain for
-- accounts and tax.
--
-- Until this file is run, account deletion still works: the
-- anonymise/retain steps fail on the NOT NULL constraint, are
-- logged and skipped, and those rows cascade-delete with the
-- account instead (Stripe keeps its own transaction records).
--
-- swings/combines coach_id is included as defence in depth: the
-- deletion code already nulls it before deleting a coach (the
-- columns are nullable since schema-standalone-players.sql), but
-- the foreign key itself is still ON DELETE CASCADE, so any future
-- code path that deletes a coach profile without nulling first
-- would take pupils' videos and tests with it.

-- payments: anonymised receipt survives either party deleting.
alter table public.payments
  alter column pupil_id drop not null;
alter table public.payments
  alter column coach_id drop not null;
alter table public.payments
  drop constraint if exists payments_pupil_id_fkey;
alter table public.payments
  add constraint payments_pupil_id_fkey
  foreign key (pupil_id) references public.profiles(id) on delete set null;
alter table public.payments
  drop constraint if exists payments_coach_id_fkey;
alter table public.payments
  add constraint payments_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;

-- commission_months: anonymised monthly total survives the coach.
alter table public.commission_months
  alter column coach_id drop not null;
alter table public.commission_months
  drop constraint if exists commission_months_coach_id_fkey;
alter table public.commission_months
  add constraint commission_months_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;

-- commission_month_pupils: anonymised detail survives the pupil.
alter table public.commission_month_pupils
  alter column pupil_id drop not null;
alter table public.commission_month_pupils
  alter column coach_id drop not null;
alter table public.commission_month_pupils
  drop constraint if exists commission_month_pupils_pupil_id_fkey;
alter table public.commission_month_pupils
  add constraint commission_month_pupils_pupil_id_fkey
  foreign key (pupil_id) references public.profiles(id) on delete set null;
alter table public.commission_month_pupils
  drop constraint if exists commission_month_pupils_coach_id_fkey;
alter table public.commission_month_pupils
  add constraint commission_month_pupils_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;

-- lesson_notes: the pupil keeps their lesson record when their
-- coach deletes (coach_id nulled), and notes survive the booking
-- row being deleted with the coach's diary.
alter table public.lesson_notes
  alter column coach_id drop not null;
alter table public.lesson_notes
  alter column booking_id drop not null;
alter table public.lesson_notes
  drop constraint if exists lesson_notes_coach_id_fkey;
alter table public.lesson_notes
  add constraint lesson_notes_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;
alter table public.lesson_notes
  drop constraint if exists lesson_notes_booking_id_fkey;
alter table public.lesson_notes
  add constraint lesson_notes_booking_id_fkey
  foreign key (booking_id) references public.bookings(id) on delete set null;

-- swings / combines: a pupil's videos and tests must never
-- cascade-delete with their coach (defence in depth — the code
-- nulls coach_id first either way).
alter table public.swings
  drop constraint if exists swings_coach_id_fkey;
alter table public.swings
  add constraint swings_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;
alter table public.combines
  drop constraint if exists combines_coach_id_fkey;
alter table public.combines
  add constraint combines_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;
