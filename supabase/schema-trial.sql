-- 30-day free trial of Paid (launch offer).
--
-- No new columns: the trial rides the existing
-- pupil_subscriptions row (status 'trial', current_period_end =
-- join + 30 days) and the profiles.pupil_tier flag (see
-- src/lib/tiers.ts). Two small extensions only:
--  * pupil_subscriptions.status — allow 'trial' (live trial) and
--    'expired' (trial ended; the pupil is back on Free).
--  * notifications.kind — allow 'trial_ending' (nudge 3 days
--    before the end, sent by the daily trial sweep) and
--    'trial_ended' (the trial ran out).
-- The constraints are dropped and re-added so the file is safe to
-- re-run. All earlier values are kept — do not drop any.
-- ---------------------------------------------------------------------------

alter table public.pupil_subscriptions drop constraint if exists pupil_subscriptions_status_check;
alter table public.pupil_subscriptions add constraint pupil_subscriptions_status_check
  check (status in ('active', 'trialing', 'past_due', 'unpaid', 'cancelled', 'gifted', 'trial', 'expired'));

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'booking_made', 'booking_cancelled', 'payment_receipt',
    'credits_low', 'credits_expired', 'lesson_reminder',
    'feedback_ready', 'drill_assigned',
    'reward_earned', 'reward_approved',
    'tier_upgraded', 'tier_cancelled',
    'lesson_note',
    'trial_ending', 'trial_ended'
  ));
