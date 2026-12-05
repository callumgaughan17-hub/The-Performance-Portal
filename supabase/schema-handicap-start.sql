-- Handicap-goal starting point (2026-12-05, Stage 2).
--
-- The pupil dashboard's handicap-goal card used to show progress
-- as goal ÷ current (12 ÷ 19 = 63%) because targets_goals stored
-- no starting handicap — there was nothing to measure the journey
-- from, so the mockup's "Down from 18.0 in September" line could
-- never be true. These two columns record the handicap on the day
-- the goal was set:
--
--   start_handicap     the pupil's current handicap when the goal
--                      was first set (or re-set to a new number)
--   start_recorded_at  when that start was recorded
--
-- The save action (saveTargetsGoals) writes them best-effort and
-- never lets a missing column fail the save, so run this any time
-- after the code lands — until then the card keeps its old
-- goal ÷ current behaviour. Existing goals get their start on the
-- next save after this runs. Idempotent: re-running is safe.

alter table public.targets_goals
  add column if not exists start_handicap numeric;

alter table public.targets_goals
  add column if not exists start_recorded_at timestamptz;
