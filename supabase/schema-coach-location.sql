-- Coach location (2026-12-03).
--
-- profiles.location: where the coach is based (e.g. "Rotherham,
-- South Yorkshire") — set by the coach in Coach Settings (Public
-- profile), next to the club they teach at. Shown on the public
-- coach page and directory card, and to the coach's pupils. Null
-- until the coach enters one. Plain free text: no map, no postcode
-- lookup, no geocoding.
--
-- The public_coach_pages view gains location so the public pages
-- keep reading ONLY that view — never profiles directly (see
-- src/lib/public-coaches.ts header comment for the safety rule).
-- Re-running this file is safe (add column is idempotent, view is
-- create or replace, grant is idempotent).

alter table public.profiles
  add column if not exists location text;

-- Public coach directory rows: same safe columns as before, plus
-- location. No email, no pupil data, no Stripe ids.
create or replace view public.public_coach_pages
with (security_invoker = false) as
select
  id,
  full_name,
  public_slug,
  club,
  bio,
  years_playing,
  launch_monitor,
  invite_code,
  photo_url,
  location
from public.profiles
where role = 'coach'
  and public_page = true;

grant select on public.public_coach_pages to anon, authenticated;
