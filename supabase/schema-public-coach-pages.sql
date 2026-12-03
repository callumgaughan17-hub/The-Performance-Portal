-- Public coach pages (2026-12-03).
--
-- profiles.public_page / public_slug: a coach opts in to a public
-- page at /coaches/<slug> from Coach Settings. OFF by default —
-- nobody gets a public page unless they switch it on. The slug is
-- minted from the coach's display name when they first switch on
-- (see savePublicPage in src/app/actions-settings.ts) and never
-- changes afterwards, so the public URL stays put.
--
-- PUBLIC READ SAFETY: profiles holds coach email addresses, which
-- must NEVER appear in public HTML. Public pages therefore read
-- ONLY the two views below — never profiles or lesson_packages
-- directly. Each view exposes only the columns a stranger may see
-- and runs as the view owner (security_invoker = false), so the
-- anon key can read it even though profiles RLS requires sign-in.
-- The invite_code IS exposed on purpose: it is a join token, not
-- a secret — coaches already share it with pupils, and the public
-- "Join this coach" button links to /join?code=<invite_code>.
--
-- LESSONS FROM EARLIER SCHEMAS — DO NOT REPEAT:
--  * GRANT select/insert/update/delete on every new table/view to
--    anon and authenticated, or the app gets "permission denied
--    for table ...".
--  * NEVER use a subquery on public.profiles inside a profiles
--    policy ("infinite recursion detected in policy for relation
--    profiles").

alter table public.profiles
  add column if not exists public_page boolean not null default false;

alter table public.profiles
  add column if not exists public_slug text;

create unique index if not exists profiles_public_slug_idx
  on public.profiles (public_slug) where public_slug is not null;

-- Public coach directory rows: coaches who opted in, safe columns
-- only. No email, no pupil data, no Stripe ids.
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
  invite_code
from public.profiles
where role = 'coach'
  and public_page = true;

grant select on public.public_coach_pages to anon, authenticated;

-- Public package rows: the active flag is included, NOT filtered
-- here — a coach hiding a shared package saves an inactive own row
-- that must shadow the shared template (see effectivePackages in
-- src/lib/pricing.ts). The app merges shared + own rows, then keeps
-- active ones only. No prices are sensitive: these are the prices
-- the coach already shows to signed-in pupils.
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
  active
from public.lesson_packages;

grant select on public.public_coach_packages to anon, authenticated;
