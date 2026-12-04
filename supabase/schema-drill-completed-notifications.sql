-- Drill-completed notifications (2026-12-04).
--
-- notifications.kind — allow 'drill_completed' so a pupil ticking
-- a drill off also creates an inbox notification row for their
-- coach (in-app + push + email via src/lib/notify.ts), which is
-- what drives the web push. Until now the only completion-related
-- kind was 'reward_earned', which fires only when a NEW voucher
-- is issued — a single drill tick-off was completely silent to
-- the coach. The constraint is dropped and re-added so the file
-- is safe to re-run. All sixteen earlier kinds are kept — do not
-- drop any.
--
-- 'drill_completed' emails the coach like other coach kinds
-- (no pref switch gates it, same as drill_assigned and
-- reward_earned); its push opens the coach's view of that pupil
-- (/coach/pupil/<pupil id>, see pushUrlFor in src/lib/notify.ts).
-- ---------------------------------------------------------------------------

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned', 'drill_completed',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended',
    'message'
  ));
