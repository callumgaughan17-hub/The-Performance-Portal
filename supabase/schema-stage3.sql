-- The Performance Portal — Stage 3 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema-stage2.sql
-- (Stage 2). It creates the Stage 3 booking + payments tables:
-- coach_pricing, lesson_packages, package_credits, coach_availability,
-- blocked_slots, bookings, payments, notifications.
--
-- LESSONS FROM STAGE 1 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    bookings/payments/etc.
--  * GRANT select/insert/update/delete on every new table to anon and
--    authenticated, or the app gets "permission denied for table ...".
--    (Found 2026-11-27 — it broke coach sign-in.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / pupil themselves). RLS select policies
--    below are the read-side safety net.
--
-- MONEY: Stripe is TEST MODE ONLY in Stage 3. No live keys anywhere.
-- Payments made through Stripe Checkout are recorded with
-- method = 'Stripe (test)'. Manual/offline payments (cash / bank
-- transfer, recorded by the coach) use method = 'Manual (cash/bank)'.
-- Nothing here charges a real card.

-- ---------------------------------------------------------------------------
-- coach_pricing: one row per coach — their single-lesson price.
-- A coach with no row uses the seeded default (£45, see lesson_packages).
-- ---------------------------------------------------------------------------
create table if not exists public.coach_pricing (
  coach_id uuid primary key references public.profiles(id) on delete cascade,
  single_lesson_price_pence integer not null default 4500 check (single_lesson_price_pence >= 0),
  currency text not null default 'GBP',
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- lesson_packages: packages a pupil can buy (credits for lessons).
-- coach_id null = shared template (the 3 seeded defaults below);
-- a coach-created package belongs to that coach. A pupil sees the
-- shared templates plus their own coach's packages. A coach's own
-- package with the same name is shown instead of the shared one
-- (the app dedupes by name, coach's own wins).
-- duration_days: how long the credits last from purchase
--   (single ~30 days, blocks ~90 days, monthly 30 days).
-- ---------------------------------------------------------------------------
create table if not exists public.lesson_packages (
  id bigint generated always as identity primary key,
  coach_id uuid references public.profiles(id) on delete cascade,
  name text not null,
  price_pence integer not null check (price_pence >= 0),
  lessons_count integer not null check (lessons_count > 0),
  duration_days integer not null default 30 check (duration_days > 0),
  blurb text not null default '',
  includes text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists lesson_packages_coach_id_idx on public.lesson_packages (coach_id);

-- ---------------------------------------------------------------------------
-- package_credits: credits a pupil owns from a bought package.
-- lessons_used counts lessons booked against this credit row; a
-- cancelled booking returns the credit (lessons_used - 1, never below 0).
-- expires_at: credits past this date cannot be used for new bookings.
-- stripe_payment_id: the payments row this credit came from, if any
--   (null for manual/offline payments recorded by the coach).
-- ---------------------------------------------------------------------------
create table if not exists public.package_credits (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  package_name text not null,
  lessons_total integer not null check (lessons_total > 0),
  lessons_used integer not null default 0 check (lessons_used >= 0),
  expires_at timestamptz,
  -- NOTE: no FK here — public.payments is created later in this file,
  -- and a forward reference fails with 42P01 "relation public.payments
  -- does not exist". The FK is added below, after payments exists.
  stripe_payment_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists package_credits_pupil_id_idx on public.package_credits (pupil_id);
create index if not exists package_credits_coach_id_idx on public.package_credits (coach_id);

-- ---------------------------------------------------------------------------
-- coach_availability: weekly availability, one row per coach x weekday
-- x slot time. weekday: 0 = Sunday … 6 = Saturday (Postgres
-- EXTRACT(dow)). is_on = false means that slot is not offered that day.
-- No rows for a coach = all 7 slot times on every day (the default —
-- the app treats "no row" as on, so a new coach needs no setup).
-- Slot times (from the Muse prototype): 09:00, 10:30, 12:00, 13:30,
-- 15:00, 16:30, 18:00. All lessons are 60 minutes.
-- ---------------------------------------------------------------------------
create table if not exists public.coach_availability (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  weekday integer not null check (weekday between 0 and 6),
  slot_time text not null check (slot_time in ('09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00')),
  is_on boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (coach_id, weekday, slot_time)
);
create index if not exists coach_availability_coach_id_idx on public.coach_availability (coach_id);

-- ---------------------------------------------------------------------------
-- blocked_slots: one-off blocked slots (coach away, holiday, etc.).
-- A blocked slot cannot be booked even if the weekly availability
-- says it is on.
-- ---------------------------------------------------------------------------
create table if not exists public.blocked_slots (
  id bigint generated always as identity primary key,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  lesson_date date not null,
  start_time text not null check (start_time in ('09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00')),
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (coach_id, lesson_date, start_time)
);
create index if not exists blocked_slots_coach_id_idx on public.blocked_slots (coach_id, lesson_date);

-- ---------------------------------------------------------------------------
-- bookings: one row per booked lesson.
-- status: 'booked' | 'cancelled' | 'completed'.
-- package_credit_id: the credit row this booking used (null only if
--   the booking was made before credits existed — the app always sets
--   it now, so a cancellation can refund exactly that row).
-- The partial unique index below is the double-booking guard: a coach
-- can only have one *booked* lesson per date + start time. Cancelled
-- or completed rows do not block the slot.
-- ---------------------------------------------------------------------------
create table if not exists public.bookings (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  lesson_date date not null,
  start_time text not null check (start_time in ('09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00')),
  duration_mins integer not null default 60,
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'completed')),
  note text not null default '',
  package_credit_id bigint references public.package_credits(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists bookings_no_double_booking_idx
  on public.bookings (coach_id, lesson_date, start_time)
  where status = 'booked';
create index if not exists bookings_pupil_id_idx on public.bookings (pupil_id);
create index if not exists bookings_coach_date_idx on public.bookings (coach_id, lesson_date);

-- ---------------------------------------------------------------------------
-- payments: one row per payment for a package.
-- method: 'Stripe (test)' for Checkout payments, 'Manual (cash/bank)'
--   for offline payments recorded by the coach. Never a live method.
-- status: 'paid' | 'refunded' | 'pending'.
-- receipt_code: e.g. TPP-1234-ABCDEF — shown on the pupil's receipt
--   and the coach's receipts list. Unique.
-- stripe_checkout_session_id / stripe_payment_intent_id: set for
--   Stripe payments; the webhook uses the session id for idempotency
--   (a session already recorded is never paid twice).
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  package_name text not null,
  amount_pence integer not null check (amount_pence >= 0),
  method text not null default 'Stripe (test)' check (method in ('Stripe (test)', 'Manual (cash/bank)')),
  status text not null default 'paid' check (status in ('paid', 'refunded', 'pending')),
  receipt_code text not null,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists payments_receipt_code_idx on public.payments (receipt_code);
create unique index if not exists payments_stripe_session_idx on public.payments (stripe_checkout_session_id)
  where stripe_checkout_session_id is not null;
create index if not exists payments_pupil_id_idx on public.payments (pupil_id);
create index if not exists payments_coach_id_idx on public.payments (coach_id);

-- FK from package_credits to payments, added here because payments
-- is only created above (a forward reference in package_credits
-- failed with 42P01). Safe to re-run: drops the constraint first.
do $$
begin
  alter table public.package_credits drop constraint if exists package_credits_stripe_payment_id_fkey;
  alter table public.package_credits
    add constraint package_credits_stripe_payment_id_fkey
    foreign key (stripe_payment_id) references public.payments(id) on delete set null;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- notifications: in-app notifications + email queue.
-- recipient_role: 'coach' or 'pupil' — who the notification is for.
-- kind: 'booking_made' | 'booking_cancelled' | 'payment_receipt' |
--   'credits_low' | 'credits_expired' | 'lesson_reminder'.
-- email_to / email_status: the email side of the same event.
--   email_status: 'queued' (just created) | 'sent' | 'failed' |
--   'not_configured' (no Resend key set — the in-app notification
--   still exists; see README Stage 3 for the free Resend setup).
-- booking_id / payment_id: the event's row, when there is one —
--   used to dedupe (e.g. the lesson-tomorrow reminder only fires
--   once per booking).
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  coach_id uuid references public.profiles(id) on delete cascade,
  pupil_id uuid references public.profiles(id) on delete cascade,
  recipient_role text not null check (recipient_role in ('coach', 'pupil')),
  kind text not null check (kind in ('booking_made', 'booking_cancelled', 'payment_receipt', 'credits_low', 'credits_expired', 'lesson_reminder')),
  title text not null,
  body text not null default '',
  email_to text,
  email_status text not null default 'queued' check (email_status in ('queued', 'sent', 'failed', 'not_configured')),
  booking_id bigint references public.bookings(id) on delete set null,
  payment_id bigint references public.payments(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists notifications_pupil_id_idx on public.notifications (pupil_id);
create index if not exists notifications_coach_id_idx on public.notifications (coach_id);
create index if not exists notifications_booking_kind_idx on public.notifications (booking_id, kind);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.coach_pricing enable row level security;
alter table public.lesson_packages enable row level security;
alter table public.package_credits enable row level security;
alter table public.coach_availability enable row level security;
alter table public.blocked_slots enable row level security;
alter table public.bookings enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;

grant select, insert, update, delete on public.coach_pricing to anon, authenticated;
grant select, insert, update, delete on public.lesson_packages to anon, authenticated;
grant select, insert, update, delete on public.package_credits to anon, authenticated;
grant select, insert, update, delete on public.coach_availability to anon, authenticated;
grant select, insert, update, delete on public.blocked_slots to anon, authenticated;
grant select, insert, update, delete on public.bookings to anon, authenticated;
grant select, insert, update, delete on public.payments to anon, authenticated;
grant select, insert, update, delete on public.notifications to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- 2026-11-28: the app's server actions use the service_role key, and
-- Vercel's runtime logs showed "permission denied for table
-- blocked_slots / coach_availability" on every Bookings button press.
-- service_role also needs explicit grants on these tables (the same
-- class of bug as the Stage 1 "permission denied for table profiles"
-- fix). Grant it the same access so writes from server actions work.
grant select, insert, update, delete on public.coach_pricing to service_role;
grant select, insert, update, delete on public.lesson_packages to service_role;
grant select, insert, update, delete on public.package_credits to service_role;
grant select, insert, update, delete on public.coach_availability to service_role;
grant select, insert, update, delete on public.blocked_slots to service_role;
grant select, insert, update, delete on public.bookings to service_role;
grant select, insert, update, delete on public.payments to service_role;
grant select, insert, update, delete on public.notifications to service_role;
grant usage, select on all sequences in schema public to service_role;

-- coach_pricing: the coach reads their own row; their pupils read it
-- (so the pupil booking page can show the single-lesson price).
create policy "coach_pricing: coach reads own pricing"
  on public.coach_pricing for select
  using ((select auth.uid()) = coach_id);
create policy "coach_pricing: pupil reads own coach's pricing"
  on public.coach_pricing for select
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.coach_id = coach_pricing.coach_id
  ));

-- lesson_packages: shared templates (coach_id null) are readable by
-- any signed-in user; a coach reads their own; a pupil reads their
-- own coach's packages.
create policy "lesson_packages: shared templates readable by signed-in users"
  on public.lesson_packages for select
  using (coach_id is null and auth.role() = 'authenticated');
create policy "lesson_packages: coach reads own packages"
  on public.lesson_packages for select
  using ((select auth.uid()) = coach_id);
create policy "lesson_packages: pupil reads own coach's packages"
  on public.lesson_packages for select
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.coach_id = lesson_packages.coach_id
  ));

-- package_credits: the pupil themselves, or their coach.
create policy "package_credits: pupil reads own credits"
  on public.package_credits for select
  using ((select auth.uid()) = pupil_id);
create policy "package_credits: coach reads own pupils' credits"
  on public.package_credits for select
  using (exists (
    select 1 from public.profiles p
    where p.id = package_credits.pupil_id and p.coach_id = (select auth.uid())
  ));

-- coach_availability: any signed-in user can read it (a pupil needs
-- to see their coach's slots to book; availability is not sensitive).
create policy "coach_availability: readable by signed-in users"
  on public.coach_availability for select
  using (auth.role() = 'authenticated');

-- blocked_slots: the coach reads their own; their pupils read them
-- (so a blocked slot shows as unavailable on the booking page).
create policy "blocked_slots: coach reads own blocked slots"
  on public.blocked_slots for select
  using ((select auth.uid()) = coach_id);
create policy "blocked_slots: pupil reads own coach's blocked slots"
  on public.blocked_slots for select
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.coach_id = blocked_slots.coach_id
  ));

-- bookings: the pupil themselves, or their coach.
create policy "bookings: pupil reads own bookings"
  on public.bookings for select
  using ((select auth.uid()) = pupil_id);
create policy "bookings: coach reads own pupils' bookings"
  on public.bookings for select
  using (exists (
    select 1 from public.profiles p
    where p.id = bookings.pupil_id and p.coach_id = (select auth.uid())
  ));

-- payments: the pupil themselves, or their coach.
create policy "payments: pupil reads own payments"
  on public.payments for select
  using ((select auth.uid()) = pupil_id);
create policy "payments: coach reads own pupils' payments"
  on public.payments for select
  using (exists (
    select 1 from public.profiles p
    where p.id = payments.pupil_id and p.coach_id = (select auth.uid())
  ));

-- notifications: a notification addressed to the signed-in user —
-- coach notifications (recipient_role = 'coach', coach_id = them)
-- or pupil notifications (recipient_role = 'pupil', pupil_id = them).
create policy "notifications: coach reads own notifications"
  on public.notifications for select
  using (recipient_role = 'coach' and (select auth.uid()) = coach_id);
create policy "notifications: pupil reads own notifications"
  on public.notifications for select
  using (recipient_role = 'pupil' and (select auth.uid()) = pupil_id);

-- ---------------------------------------------------------------------------
-- Seed: the 3 default lesson packages (shared templates, coach_id null),
-- the same as the Muse prototype. A coach can add their own packages
-- or edit prices later — their own rows are shown alongside (and
-- override by name) these shared ones. Safe to re-run: the seed only
-- inserts when no shared package with that name exists yet.
-- ---------------------------------------------------------------------------
insert into public.lesson_packages (coach_id, name, price_pence, lessons_count, duration_days, blurb, includes)
select null, 'Single Lesson', 4500, 1, 30,
  'One 60-minute lesson, booked when it suits you.',
  '1 × 60-min lesson'
where not exists (select 1 from public.lesson_packages where coach_id is null and name = 'Single Lesson');

insert into public.lesson_packages (coach_id, name, price_pence, lessons_count, duration_days, blurb, includes)
select null, '5-Lesson Block', 19900, 5, 90,
  'Five 60-minute lessons — save £26 on five singles.',
  '5 × 60-min lessons'
where not exists (select 1 from public.lesson_packages where coach_id is null and name = '5-Lesson Block');

insert into public.lesson_packages (coach_id, name, price_pence, lessons_count, duration_days, blurb, includes)
select null, 'Monthly Coaching', 9900, 2, 30,
  'Rolling monthly coaching — two 60-minute lessons a month.',
  '2 × 60-min lessons a month'
where not exists (select 1 from public.lesson_packages where coach_id is null and name = 'Monthly Coaching');
