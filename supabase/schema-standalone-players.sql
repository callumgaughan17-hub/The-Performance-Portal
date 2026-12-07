-- Standalone players (no coach): Combine tests and swing uploads.
-- Companion to commit 5c20288 (trial + upgrade without a coach).
-- The app code already inserts coach_id null for these rows when the
-- pupil has no coach; these two columns were NOT NULL, so those
-- inserts failed until now. Run this in the Supabase SQL Editor
-- (or via the dashboard) against the LIVE project
-- The-Performance-Portal (hnspkwwzeziqbrqakwip). Both statements are
-- safe to re-run: DROP NOT NULL on an already-nullable column is a
-- no-op. Existing rows are untouched (every one has a coach today).
-- Putting tests needed no change: putting_tests.coach_id is already
-- nullable (supabase/schema-putting-tests.sql:19).

alter table public.swings
  alter column coach_id drop not null;

alter table public.combines
  alter column coach_id drop not null;
