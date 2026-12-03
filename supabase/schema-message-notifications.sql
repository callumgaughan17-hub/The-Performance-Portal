-- Message notifications (2026-12-03).
--
-- notifications.kind — allow 'message' so a chat message also
-- creates an inbox notification row for the recipient, which is
-- what drives the web push (see src/lib/notify.ts — the push is
-- sent from createNotification). The constraint is dropped and
-- re-added so the file is safe to re-run. All fifteen earlier
-- kinds are kept — do not drop any.
--
-- The 'message' kind NEVER emails: createNotification has a
-- structural neverEmail guard for it (kind === 'message' skips
-- the email attempt entirely), and sendMessage passes skipEmail
-- as well. A chatty thread can never spam anyone's inbox.
-- ---------------------------------------------------------------------------

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended',
    'message'
  ));
