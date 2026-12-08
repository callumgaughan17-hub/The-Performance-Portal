-- Coach brand logo + partnership lockup (2026-12-08).
--
-- profiles.logo_url: the coach's own brand logo, uploaded from
-- Coach Settings (Public profile) — same signed-upload pattern as
-- the profile photo (schema-coach-photo.sql), stored in the
-- "coach-photos" bucket at <coach_id>/logo.<ext>. Shown on the
-- public coach page and directory card as a live lockup: TPP badge
-- × the coach's logo, in the coach's own colours (the site does
-- NOT recolour it gold — that treatment is a manual job).
-- profiles.partnership_logo_url: a pre-made composite lockup image
-- (TPP badge × coach logo, gold ×) for coaches whose lockup was
-- made by hand — currently the two founders, seeded below. The
-- public pages show this image when set, and fall back to the live
-- lockup from logo_url otherwise. Nothing in the app writes this
-- column; it is set by hand (or a later admin step).
--
-- The public_coach_pages view gains both columns so the public
-- pages keep reading ONLY that view — never profiles directly (see
-- src/lib/public-coaches.ts header comment for the safety rule).
-- Re-running this file is safe (add column is idempotent, view is
-- create or replace, grant is idempotent, seed updates are
-- idempotent).

alter table public.profiles
  add column if not exists logo_url text;

alter table public.profiles
  add column if not exists partnership_logo_url text;

-- Public coach directory rows: same safe columns as before, plus
-- logo_url and partnership_logo_url. No email, no pupil data, no
-- Stripe ids.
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
  location,
  logo_url,
  partnership_logo_url
from public.profiles
where role = 'coach'
  and public_page = true;

grant select on public.public_coach_pages to anon, authenticated;

-- Seed the founders' hand-made lockups (served from public/).
-- IDs verified against the live public_coach_pages view 2026-12-08.
update public.profiles
set partnership_logo_url = '/tpp-x-cg-partnership-black.png'
where id = '362b381b-5f0f-4b1c-90e6-351de11084d7';

update public.profiles
set partnership_logo_url = '/tpp-x-rjl-partnership-black.png'
where id = '26ea777a-407b-4a86-ba9e-50c394274601';
