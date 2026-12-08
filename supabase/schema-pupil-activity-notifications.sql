-- Pupil-activity notifications for coaches (2026-12-08).
--
-- notifications.kind — allow four new kinds so a pupil's activity
-- notifies their coach (in-app + push + email via src/lib/notify.ts),
-- following the drill_completed pattern exactly:
--   'round_added'       — pupil adds a round (logRound)
--   'practice_logged'   — pupil logs a practice session (logPractice)
--   'swing_uploaded'    — pupil uploads a swing (recordSwing)
--   'combine_completed' — pupil saves a Combine test by hand
--                         (saveManualCombineAsPupil)
-- All four fire only when the pupil did it themselves and only
-- when they have a coach (standalone players notify no one), and
-- all four open the coach's view of that pupil
-- (/coach/pupil/<pupil id>). drill_completed is NOT re-wired.
--
-- Email prefs: the four new kinds share one switch,
-- profiles.email_notify_activity (default on), added below and
-- surfaced in Coach Settings → Notifications alongside the three
-- existing switches. The other activity kind, drill_completed,
-- deliberately has no pref switch (same as drill_assigned and
-- reward_earned) and is untouched by this file.
--
-- Trackman-link and CSV Combine imports are NOT wired to
-- combine_completed — the manual pupil save is the single
-- canonical path.
--
-- RUN THIS BEFORE the code that inserts the new kinds is pushed:
-- until the constraint below is in place, the inserts fail the
-- check and createNotification logs the failure as best-effort.
-- Safe to re-run: the column uses `add column if not exists` and
-- the constraint is dropped before it is re-added. All eighteen
-- earlier kinds are kept — do not drop any.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists email_notify_activity boolean not null default true;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned', 'drill_completed',
    'round_added', 'practice_logged', 'swing_uploaded',
    'combine_completed',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended',
    'welcome',
    'message'
  ));
