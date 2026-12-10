-- Separate 30-minute lesson packages: a 30-minute lesson draws
-- from its own credit pool, bought through its own packages,
-- instead of costing half a 60-minute credit (Stage 6). A 60-minute
-- lesson costs 1 sixty-minute credit; a 30-minute lesson costs 1
-- thirty-minute credit; neither pool spends on the other. Pricing is
-- then exact — the coach prices each package, and the lesson length
-- is part of the package.
--
-- Safe to re-run: columns use `add column if not exists`, the view
-- is created or replaced, the seed inserts only when no shared
-- package with that name exists yet.

-- Packages gain a lesson length (30 or 60 minutes). Every existing
-- package is a 60-minute package.
alter table public.lesson_packages
  add column if not exists duration_mins integer not null default 60;
alter table public.lesson_packages drop constraint if exists lesson_packages_duration_mins_check;
alter table public.lesson_packages add constraint lesson_packages_duration_mins_check
  check (duration_mins in (30, 60));

-- Credit rows gain the pool they belong to. Every existing row is a
-- 60-minute credit (bought as a 60-minute package).
alter table public.package_credits
  add column if not exists duration_mins integer not null default 60;
alter table public.package_credits drop constraint if exists package_credits_duration_mins_check;
alter table public.package_credits add constraint package_credits_duration_mins_check
  check (duration_mins in (30, 60));

-- The public package view lists explicit columns — add the length
-- so public coach pages can show it. NOTE: CREATE OR REPLACE VIEW
-- cannot rename or reorder columns, so duration_mins goes LAST,
-- after the existing columns in their original order (inserting it
-- in the middle failed with 42P16 on 2026-12-10 and rolled the
-- whole migration back).
create or replace view public.public_coach_packages
with (security_invoker = false) as
select
  id,
  coach_id,
  name,
  price_pence,
  lessons_count,
  duration_days,
  blurb,
  includes,
  active,
  duration_mins
from public.lesson_packages;

-- Seed: shared 30-minute single (the user's own 30-min price, £30).
-- Coaches can edit their own version, as they do for the £45 single.
insert into public.lesson_packages (coach_id, name, price_pence, lessons_count, duration_days, duration_mins, blurb, includes)
select null, '30-min Single Lesson', 3000, 1, 30, 30,
  'One 30-minute lesson, booked when it suits you.',
  '1 × 30-min lesson'
where not exists (select 1 from public.lesson_packages where coach_id is null and name = '30-min Single Lesson');

-- NOTE: the Stage 6 half-step check on package_credits.lessons_used
-- stays in place. New bookings spend whole credits only, but a
-- 30-minute lesson booked in the short window Stage 6 was live
-- spent half a 60-minute credit — that fractional balance is still
-- valid under the check and is left exactly as it is.
