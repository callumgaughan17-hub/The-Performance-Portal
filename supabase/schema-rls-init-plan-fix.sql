-- RLS init-plan fix (2026-12-04).
--
-- Supabase Database Linter finding "Auth RLS Initialization Plan":
-- policies that call auth.uid() directly make Postgres re-evaluate it
-- once per row. Wrapping it in (select auth.uid()) evaluates it once
-- per query instead. The access rules are UNCHANGED — only the
-- evaluation is wrapped. Every policy below was rebuilt from the live
-- pg_policies definitions enumerated 2026-12-04 19:16 (56 policies,
-- all PERMISSIVE, roles {public}), plus a second pass for 4 more found
-- on re-check (19:28) under "threads"/"goals" names the first
-- enumeration missed — 60 in total. Run as ONE transaction so a failure
-- anywhere rolls the whole rewrite back — no table is ever left
-- without its policy.
--
-- The two "Security Definer View" findings (public_coach_pages /
-- public_coach_packages) are DELIBERATE and are NOT touched here:
-- those views must run as the owner so the anon key can read the
-- public columns (see schema-public-coach-pages.sql).

begin;

drop policy if exists "blocked_slots: coach reads own blocked slots" on public."blocked_slots";
create policy "blocked_slots: coach reads own blocked slots" on public."blocked_slots" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "blocked_slots: pupil reads own coach's blocked slots" on public."blocked_slots";
create policy "blocked_slots: pupil reads own coach's blocked slots" on public."blocked_slots" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = (select auth.uid()) AND p.coach_id = blocked_slots.coach_id));

drop policy if exists "bookings: coach reads own pupils' bookings" on public."bookings";
create policy "bookings: coach reads own pupils' bookings" on public."bookings" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = bookings.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "bookings: pupil reads own bookings" on public."bookings";
create policy "bookings: pupil reads own bookings" on public."bookings" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "coach_pricing: coach reads own pricing" on public."coach_pricing";
create policy "coach_pricing: coach reads own pricing" on public."coach_pricing" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "coach_pricing: pupil reads own coach's pricing" on public."coach_pricing";
create policy "coach_pricing: pupil reads own coach's pricing" on public."coach_pricing" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = (select auth.uid()) AND p.coach_id = coach_pricing.coach_id));

drop policy if exists "coach_reward_settings: coach reads own" on public."coach_reward_settings";
create policy "coach_reward_settings: coach reads own" on public."coach_reward_settings" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "coach_reward_settings: pupil reads own coach's" on public."coach_reward_settings";
create policy "coach_reward_settings: pupil reads own coach's" on public."coach_reward_settings" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = (select auth.uid()) AND p.coach_id = coach_reward_settings.coach_id));

drop policy if exists "combines: coach reads own pupils' combines" on public."combines";
create policy "combines: coach reads own pupils' combines" on public."combines" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = combines.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "combines: pupil reads own combines" on public."combines";
create policy "combines: pupil reads own combines" on public."combines" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "drill_assignments: coach reads own pupils' assignments" on public."drill_assignments";
create policy "drill_assignments: coach reads own pupils' assignments" on public."drill_assignments" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = drill_assignments.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "drill_assignments: pupil reads own assignments" on public."drill_assignments";
create policy "drill_assignments: pupil reads own assignments" on public."drill_assignments" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "leaderboard_awards: coach reads own awards" on public."leaderboard_awards";
create policy "leaderboard_awards: coach reads own awards" on public."leaderboard_awards" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "leaderboard_awards: pupil reads own coach's awards" on public."leaderboard_awards";
create policy "leaderboard_awards: pupil reads own coach's awards" on public."leaderboard_awards" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = (select auth.uid()) AND p.coach_id = leaderboard_awards.coach_id));

drop policy if exists "lesson_notes: coach reads own pupils' notes" on public."lesson_notes";
create policy "lesson_notes: coach reads own pupils' notes" on public."lesson_notes" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = lesson_notes.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "lesson_notes: pupil reads own notes" on public."lesson_notes";
create policy "lesson_notes: pupil reads own notes" on public."lesson_notes" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "lesson_packages: coach reads own packages" on public."lesson_packages";
create policy "lesson_packages: coach reads own packages" on public."lesson_packages" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "lesson_packages: pupil reads own coach's packages" on public."lesson_packages";
create policy "lesson_packages: pupil reads own coach's packages" on public."lesson_packages" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = (select auth.uid()) AND p.coach_id = lesson_packages.coach_id));

drop policy if exists "messages: coach reads own messages" on public."messages";
create policy "messages: coach reads own messages" on public."messages" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "messages: pupil reads own messages" on public."messages";
create policy "messages: pupil reads own messages" on public."messages" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "notifications: coach reads own notifications" on public."notifications";
create policy "notifications: coach reads own notifications" on public."notifications" for SELECT to public using (recipient_role = 'coach' AND (select auth.uid()) = coach_id);

drop policy if exists "notifications: pupil reads own notifications" on public."notifications";
create policy "notifications: pupil reads own notifications" on public."notifications" for SELECT to public using (recipient_role = 'pupil' AND (select auth.uid()) = pupil_id);

drop policy if exists "package_credits: coach reads own pupils' credits" on public."package_credits";
create policy "package_credits: coach reads own pupils' credits" on public."package_credits" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = package_credits.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "package_credits: pupil reads own credits" on public."package_credits";
create policy "package_credits: pupil reads own credits" on public."package_credits" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "payments: coach reads own pupils' payments" on public."payments";
create policy "payments: coach reads own pupils' payments" on public."payments" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = payments.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "payments: pupil reads own payments" on public."payments";
create policy "payments: pupil reads own payments" on public."payments" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "practice_logs: coach reads own pupils' logs" on public."practice_logs";
create policy "practice_logs: coach reads own pupils' logs" on public."practice_logs" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = practice_logs.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "practice_logs: pupil reads own logs" on public."practice_logs";
create policy "practice_logs: pupil reads own logs" on public."practice_logs" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "practice_sessions: coach reads own pupils' sessions" on public."practice_sessions";
create policy "practice_sessions: coach reads own pupils' sessions" on public."practice_sessions" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = practice_sessions.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "practice_sessions: pupil reads own sessions" on public."practice_sessions";
create policy "practice_sessions: pupil reads own sessions" on public."practice_sessions" for SELECT to public using (pupil_id = (select auth.uid()));

drop policy if exists "practice_shots: coach reads own pupils' shots" on public."practice_shots";
create policy "practice_shots: coach reads own pupils' shots" on public."practice_shots" for SELECT to public using (EXISTS (SELECT 1 FROM practice_sessions s JOIN profiles p ON p.id = s.pupil_id WHERE s.id = practice_shots.session_id AND p.coach_id = (select auth.uid())));

drop policy if exists "practice_shots: pupil reads own shots" on public."practice_shots";
create policy "practice_shots: pupil reads own shots" on public."practice_shots" for SELECT to public using (EXISTS (SELECT 1 FROM practice_sessions s WHERE s.id = practice_shots.session_id AND s.pupil_id = (select auth.uid())));

drop policy if exists "profiles: coach reads own pupils" on public."profiles";
create policy "profiles: coach reads own pupils" on public."profiles" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "profiles: own profile readable" on public."profiles";
create policy "profiles: own profile readable" on public."profiles" for SELECT to public using ((select auth.uid()) = id);

drop policy if exists "pupil_subscriptions: coach reads own pupils" on public."pupil_subscriptions";
create policy "pupil_subscriptions: coach reads own pupils" on public."pupil_subscriptions" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "pupil_subscriptions: pupil reads own" on public."pupil_subscriptions";
create policy "pupil_subscriptions: pupil reads own" on public."pupil_subscriptions" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "push_subscriptions: user adds own subscription" on public."push_subscriptions";
create policy "push_subscriptions: user adds own subscription" on public."push_subscriptions" for INSERT to public with check ((select auth.uid()) = user_id);

drop policy if exists "push_subscriptions: user reads own subscriptions" on public."push_subscriptions";
create policy "push_subscriptions: user reads own subscriptions" on public."push_subscriptions" for SELECT to public using ((select auth.uid()) = user_id);

drop policy if exists "push_subscriptions: user removes own subscription" on public."push_subscriptions";
create policy "push_subscriptions: user removes own subscription" on public."push_subscriptions" for DELETE to public using ((select auth.uid()) = user_id);

drop policy if exists "push_subscriptions: user updates own subscription" on public."push_subscriptions";
create policy "push_subscriptions: user updates own subscription" on public."push_subscriptions" for UPDATE to public using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "putting_tests: coach reads own pupils' tests" on public."putting_tests";
create policy "putting_tests: coach reads own pupils' tests" on public."putting_tests" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = putting_tests.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "putting_tests: pupil reads own tests" on public."putting_tests";
create policy "putting_tests: pupil reads own tests" on public."putting_tests" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "referrals: coach reads own pupils' referrals" on public."referrals";
create policy "referrals: coach reads own pupils' referrals" on public."referrals" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = referrals.referrer_pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "referrals: pupil reads own referrals" on public."referrals";
create policy "referrals: pupil reads own referrals" on public."referrals" for SELECT to public using ((select auth.uid()) = referrer_pupil_id);

drop policy if exists "rewards: coach reads own pupils' rewards" on public."rewards";
create policy "rewards: coach reads own pupils' rewards" on public."rewards" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = rewards.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "rewards: pupil reads own rewards" on public."rewards";
create policy "rewards: pupil reads own rewards" on public."rewards" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "round_holes: coach reads own pupils' holes" on public."round_holes";
create policy "round_holes: coach reads own pupils' holes" on public."round_holes" for SELECT to public using (EXISTS (SELECT 1 FROM rounds r JOIN profiles p ON p.id = r.pupil_id WHERE r.id = round_holes.round_id AND p.coach_id = (select auth.uid())));

drop policy if exists "round_holes: pupil reads own holes" on public."round_holes";
create policy "round_holes: pupil reads own holes" on public."round_holes" for SELECT to public using (EXISTS (SELECT 1 FROM rounds r WHERE r.id = round_holes.round_id AND r.pupil_id = (select auth.uid())));

drop policy if exists "round_shots: coach reads own pupils' shots" on public."round_shots";
create policy "round_shots: coach reads own pupils' shots" on public."round_shots" for SELECT to public using (EXISTS (SELECT 1 FROM rounds r JOIN profiles p ON p.id = r.pupil_id WHERE r.id = round_shots.round_id AND p.coach_id = (select auth.uid())));

drop policy if exists "round_shots: pupil reads own shots" on public."round_shots";
create policy "round_shots: pupil reads own shots" on public."round_shots" for SELECT to public using (EXISTS (SELECT 1 FROM rounds r WHERE r.id = round_shots.round_id AND r.pupil_id = (select auth.uid())));

drop policy if exists "rounds: coach reads own pupils' rounds" on public."rounds";
create policy "rounds: coach reads own pupils' rounds" on public."rounds" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = rounds.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "rounds: pupil reads own rounds" on public."rounds";
create policy "rounds: pupil reads own rounds" on public."rounds" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "swings: coach reads own pupils' swings" on public."swings";
create policy "swings: coach reads own pupils' swings" on public."swings" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = swings.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "swings: pupil reads own swings" on public."swings";
create policy "swings: pupil reads own swings" on public."swings" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "targets_goals: coach reads own pupils' targets_goals" on public."targets_goals";
create policy "targets_goals: coach reads own pupils' targets_goals" on public."targets_goals" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = targets_goals.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "targets_goals: pupil reads own targets_goals" on public."targets_goals";
create policy "targets_goals: pupil reads own targets_goals" on public."targets_goals" for SELECT to public using ((select auth.uid()) = pupil_id);

commit;

-- Second pass (2026-12-04 19:28): 4 more policies found on re-check,
-- missed by the first enumeration because they live under different
-- names ("threads"/"goals"). Same treatment, same transaction rule.

begin;

drop policy if exists "messages: coach reads own threads" on public."messages";
create policy "messages: coach reads own threads" on public."messages" for SELECT to public using ((select auth.uid()) = coach_id);

drop policy if exists "messages: pupil reads own thread" on public."messages";
create policy "messages: pupil reads own thread" on public."messages" for SELECT to public using ((select auth.uid()) = pupil_id);

drop policy if exists "targets_goals: coach reads own pupils' goals" on public."targets_goals";
create policy "targets_goals: coach reads own pupils' goals" on public."targets_goals" for SELECT to public using (EXISTS (SELECT 1 FROM profiles p WHERE p.id = targets_goals.pupil_id AND p.coach_id = (select auth.uid())));

drop policy if exists "targets_goals: pupil reads own goals" on public."targets_goals";
create policy "targets_goals: pupil reads own goals" on public."targets_goals" for SELECT to public using ((select auth.uid()) = pupil_id);

commit;

-- Verify (expect 0):
-- select count(*) from pg_policies
--  where schemaname = 'public'
--    and (qual like '%auth.uid()%' or with_check like '%auth.uid()%')
--    and qual not like '%(select auth.uid())%'
--    and (with_check is null or with_check not like '%(select auth.uid())%');