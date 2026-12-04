-- Coach profile photo (2026-12-03).
--
-- profiles.photo_url: the coach's public profile photo, set from
-- Coach Settings (Public profile). Shown on the public coach page
-- and directory card, and to the coach's pupils. Null until the
-- coach uploads one.
--
-- Storage: new PUBLIC bucket "coach-photos". A photo is public by
-- design — anyone may see it (it's a profile picture) — so reads
-- are open to anon + authenticated. Writes are owner-scoped: a
-- coach may only write inside their own folder
-- coach-photos/<coach_id>/photo.<ext>, enforced by the
-- storage.foldername(name)[1] = (select auth.uid()) pattern (Supabase's
-- documented per-user-folder pattern). The app itself uploads
-- through a signed upload URL minted by a coach-only server action
-- (see getCoachPhotoUploadUrl in src/app/actions-settings.ts),
-- which validates the file (image only, max 5 MB) first; the
-- policies are the second line of defence. The bucket also carries
-- a 5 MB size limit and an image-only mime allow-list.
--
-- The public_coach_pages view gains photo_url so the public pages
-- keep reading ONLY that view — never profiles directly (see
-- src/lib/public-coaches.ts header comment for the safety rule).
-- Re-running this file is safe except for the policy statements
-- (same convention as the other schema files: create policy fails
-- if the policy already exists — drop it first if re-running).

alter table public.profiles
  add column if not exists photo_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coach-photos', 'coach-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "coach-photos: anyone can read"
  on storage.objects for select
  using (bucket_id = 'coach-photos');

create policy "coach-photos: coach uploads own photo"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'coach-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "coach-photos: coach updates own photo"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'coach-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'coach-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "coach-photos: coach deletes own photo"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'coach-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Public coach directory rows: same safe columns as before, plus
-- photo_url. No email, no pupil data, no Stripe ids.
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
  photo_url
from public.profiles
where role = 'coach'
  and public_page = true;

grant select on public.public_coach_pages to anon, authenticated;
