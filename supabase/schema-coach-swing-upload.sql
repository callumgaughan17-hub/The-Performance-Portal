-- The Performance Portal — coach-uploaded swing videos.
-- Run this in Supabase > SQL Editor (project The-Performance-Portal).
--
-- Adds swings.uploaded_by: 'pupil' (the pupil uploaded it, the
-- default for every existing row) or 'coach' (the coach added the
-- video to the pupil's profile, e.g. filmed during a lesson).
-- The app already tolerates the column missing (the insert retries
-- without it and the "From your coach" label simply does not show),
-- so this is safe to run before or after the code deploy. Additive
-- only — no existing data changes.
--
-- No RLS change needed: writes go through server actions using the
-- service-role key with scope checks (coach of that pupil only),
-- and the existing swings select policies already let the pupil
-- read their own swings and the coach read their pupils'.

alter table public.swings
  add column if not exists uploaded_by text not null default 'pupil'
  check (uploaded_by in ('pupil', 'coach'));

-- Verification (run after, twice — the SQL Editor grid has shown
-- stale results before):
--   select column_name, data_type, column_default, is_nullable
--   from information_schema.columns
--   where table_schema = 'public' and table_name = 'swings'
--     and column_name = 'uploaded_by';
--   select uploaded_by, count(*) from public.swings group by uploaded_by;
