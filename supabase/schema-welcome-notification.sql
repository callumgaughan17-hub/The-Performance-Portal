-- Welcome message on sign-up (2026-12-05).
--
-- notifications.kind — allow 'welcome' so a brand-new account gets
-- one welcome message in their Inbox on first dashboard load (see
-- ensureWelcomeNotification in src/lib/notify.ts). It goes through
-- createNotification like every other kind, so it also emails (and
-- pushes, once the user has a subscription). The constraint is
-- dropped and re-added so the file is safe to re-run. All seventeen
-- earlier kinds are kept — do not drop any.
--
-- One welcome per user, even if two dashboard loads race the
-- existence check: the second insert fails on the index below and
-- createNotification logs it as best-effort (the row already
-- exists, so nothing is lost). NULLs are distinct in a Postgres
-- unique index, so a pupil's row (coach_id null) never collides
-- with a coach's row (pupil_id null) — one index per role column.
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
    'welcome',
    'message'
  ));

create unique index if not exists notifications_welcome_once_pupil
  on public.notifications (pupil_id) where kind = 'welcome';
create unique index if not exists notifications_welcome_once_coach
  on public.notifications (coach_id) where kind = 'welcome';
