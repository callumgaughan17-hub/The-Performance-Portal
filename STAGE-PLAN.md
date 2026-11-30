# TPP Hosted — Stage Plan (after Stage 1)

Stage 1 (this folder) is the foundation only: real logins, roles,
invite codes, founder flags, beta-free pricing. Everything below is
**not built yet**. Order is the order the user has already discussed.

## Stage 2 — core features moved across (from the Muse prototype)

Pupils, swing video upload + feedback, drill library, Trackman Combine
upload + Targets & Goals / strokes-gained view.
- Time: about a day · Tokens: ~400,000–700,000

**DONE 2026-11-27 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage2.sql` (swings, drills,
drill_assignments, combines, targets_goals, private `swing-videos`
bucket, 9-drill seed); `/coach/swings`, `/coach/drills`,
`/coach/combine`, `/pupil/swings`, `/pupil/drills`,
`/pupil/combine`; signed-URL video upload with 30s/25MB checks;
coach feedback; 6-month tidy-up action; SG-style Combine panel;
Targets & Goals. `npm run build` passes; runtime smoke test:
unauthenticated requests to all new pages redirect to /sign-in.
To go live: run schema-stage2.sql in Supabase, push to GitHub,
trigger a Vercel Deploy Hook. NOT built in Stage 2: video
compression/transcoding (needs an Edge Function — Stage 5), CSV
import of Combine exports (manual entry only), tier gating beyond
the basic-drills rule (Stage 9).

## Stage 3 — booking + payments (Stripe test mode first)

Calendar, lesson slots, package credits, Stripe checkout in test mode,
receipts, booking/payment email notifications to the coach's email
(and confirmation to the pupil).
- Time: half a day · Tokens: ~200,000–400,000

**DONE 2026-11-28 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage3.sql` (coach_pricing, lesson_packages,
package_credits, coach_availability, blocked_slots, bookings with a
partial unique index against double-booking, payments, notifications,
3 seeded default packages); `src/lib/stripe.ts` (Stripe 23.2.0, test
mode only), `src/lib/email.ts` (Resend via fetch, optional),
`src/lib/notify.ts` (in-app + email notifications, low-credit flags),
`src/lib/payments.ts` (payment + credits issuing, shared by webhook
and manual payments), `src/lib/booking.ts` (slots, 14-day picker,
receipt codes); `src/app/actions-stage3.ts` (pricing/packages,
availability, block/unblock, book/cancel/complete, Stripe Checkout
buy, manual payment); `/coach/bookings` and `/pupil/bookings`
(day chips, slot grid, upcoming/history, credits + expiry, packages
to buy, receipts, availability + pricing settings, low-credit flags);
`src/app/api/stripe/webhook/route.ts` (signature-verified, idempotent
on checkout.session.completed) and `src/app/api/reminders/route.ts`
(lesson-tomorrow reminders, guarded by REMINDER_SECRET — daily cron
in vercel.json since Stage 11, 07:00 UTC, authenticated by Vercel's
automatic CRON_SECRET; manual calls still use ?secret=). `npm run typecheck` and
`npm run build` pass; production smoke test: `/` → 200,
`/coach/bookings` and `/pupil/bookings` unauthenticated → 307 to
/sign-in, webhook without keys → 503 (refuses cleanly), reminders
without secret → 503. To go live: run schema-stage3.sql in Supabase
(AFTER schema-stage2.sql), add Stripe test keys + webhook secret and
optional Resend keys + REMINDER_SECRET in Vercel env vars, push to
GitHub, trigger a Vercel Deploy Hook, then smoke-test with test card
4242 4242 4242 4242. NOT verified without live Supabase/Stripe keys:
the real Checkout round-trip, webhook delivery from Stripe, actual
email delivery, or the end-to-end book/pay/cancel flow against a live
database — those need the go-live steps done first. Video compression
still not built (Stage 5); tier gating beyond basic-drills is Stage 9.

## Stage 4 — messaging + notifications

Coach–pupil chat, in-app Inbox, email reminders (lesson tomorrow,
feedback ready, drill due).
- Time: half a day · Tokens: ~150,000–300,000

**DONE 2026-11-28 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage4.sql` (messages table with RLS +
grants to anon/authenticated/service_role; notifications table gains
a `read_at` column and two new kinds, `feedback_ready` and
`drill_assigned`); `src/lib/messages.ts` (unread counts for the
dashboard badges, error-tolerant if the Stage 4 SQL has not been
run yet); `src/app/actions-stage4.ts` (sendMessage, markThreadRead,
markNotificationRead, markAllNotificationsRead);
`/coach/messages` + `/pupil/messages` (one private thread per
coach–pupil pair, 2,000-char cap, opening a thread marks it read);
`/coach/inbox` + `/pupil/inbox` (all notifications, unread
highlighted, mark one/all read, email state shown); dashboard
Messages/Inbox tiles with unread badges; `giveFeedback` and
`assignDrill` now create feedback-ready / drill-due notifications
(best-effort, via the existing createNotification + Resend path);
lesson-tomorrow reminder route verified — it already sends via
Resend when configured. `npm run typecheck` and `npm run build`
pass (22 routes, 4 new ones ƒ Dynamic); SQL validated with pglast
(15 statements); production smoke test: `/` 200, all 14 protected
pages unauthenticated 307 → sign-in, reminders without secret 503,
webhook GET 405. To go live: run schema-stage4.sql in Supabase
(AFTER schema-stage3.sql), push to GitHub — Vercel auto-deploys
`main` by itself since the GitHub reconnect on 2026-11-28 — then
smoke-test messaging + Inbox with the test pupil. NOT verified
without live Supabase/Resend keys: real message/inbox flows
against a live database, actual email delivery, or the Vercel
Cron call for the reminders route — those need the go-live steps
done first. NOT built in Stage 4: message attachments, group
threads, push notifications, or a nightly "drills still undone"
digest (drill-due is a notification at assignment time).

## Stage 5 — video annotation

Drawing on video, slow-motion scrub, side-by-side comparison.
Video storage limits enforced here: 30 s / 25 MB cap, compression on
upload, 6-month tidy-up (latest swing / annotated / feedback videos kept).
- Time: half a day · Tokens: ~200,000–400,000

**DONE 2026-11-28 (built + verified locally, NOT pushed, NOT live).**
Built: `src/lib/annotation.ts` (Stroke / AnnotationData types,
defensive parsing of the annotation JSON, validation caps: 50
strokes, 500 points per stroke, 4 pen colours); `src/app/actions-
stage5.ts` (`saveAnnotation` — coach-only, validates the drawing,
stores it in the existing `swings.annotation_json`, protects the
swing from tidy-up); `src/app/swing-player.tsx` (video player with
1×/0.5×/0.25× speed, scrub slider, drawing canvas over a paused
frame with undo/clear/save, "Jump to that frame" from the saved
video time, side-by-side comparison with Play both / Pause both /
Restart both); `src/app/swing-card.tsx` now uses the player and
shows an "✎ Annotated" chip; both swings pages pass the same
pupil's other swings as comparison options. Storage limits:
`compressVideoFile()` in `src/lib/video.ts` (best-effort in-browser
re-encode at 854 px / 1.2 Mbps WebM, ported from the prototype —
used only when smaller, original uploaded otherwise) wired into the
pupil upload form; `recordSwing` now verifies the uploaded file's
real size from Storage metadata and refuses/deletes anything over
25 MB; coach Swings page has a storage indicator (videos stored,
total uploaded size vs the 1 GB Supabase free tier, how many are
due the 6-month tidy-up). The 6-month tidy-up action itself is
unchanged and already protects the latest swing, annotated swings
and feedback swings — verified by reading the code. `npm run
typecheck` and `npm run build` pass; production smoke test: `/`
200, protected pages unauthenticated 307 → sign-in. **No new SQL
file** — annotations use the `swings.annotation_json` column that
Stage 2 already created, so there is nothing to run in Supabase
for Stage 5. To go live: push to GitHub — Vercel auto-deploys
`main` by itself since the GitHub reconnect on 2026-11-28 — then
smoke-test (see README). NOT built: server-side transcoding — a
Supabase Edge Function cannot run ffmpeg (Deno Deploy has no
ffmpeg binary), so no Edge Function was shipped; the full write-up
of what true server transcoding would need lives in
`supabase/functions/compress-swing/NOTES.md`. Duration also cannot
be verified server-side (Storage metadata carries no duration) —
a client lying about seconds is bounded by the 25 MB cap. Tier
gating for video tools (Paid-only drawing/slow-mo/compare in the
prototype) is NOT enforced here — it lands with the rest of tier
gating in Stage 9, same as the other Stage 2 features.

## Stage 6 — practice logging + on-course rounds

Drill log (reps, score, how it felt), streaks, score / GIR / putts /
fairways, strokes-gained putting.
- Time: half a day · Tokens: ~150,000–300,000

**DONE 2026-11-28 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage6.sql` (practice_logs, rounds — RLS +
grants to anon/authenticated/service_role, safe to re-run; validated
with pglast, 18 statements); `src/lib/practice.ts` (streak — the
prototype's exact rule, sessions this week, SG-style putting
benchmark 32 for 18 holes / 16 for 9, round averages normalised
per 18 holes); `src/app/actions-stage6.ts` (logPractice, logRound,
deletePracticeLog, deleteRound — all return result objects, never
throw); `src/app/practice-log-form.tsx` + `src/app/round-form.tsx`
(client forms, 9/18 holes handled explicitly, par/fairways default
36/7 for 9 and 72/14 for 18); `src/app/practice-history.tsx`
(streak badge, sessions this week, last practised, stale warning
for the coach, last 10 sessions) + `src/app/rounds-panel.tsx`
(averages tile + round history); `/coach/practice` + `/pupil/practice`
(one page per side, practice + rounds together, pupil picker on
the coach side, coach can log for a pupil); Practice tiles on both
dashboards and the dashboard "Stage 5" section updated to Stage 6
on BOTH dashboards (the Stage 5 label bug is not repeated).
`npm run typecheck` and `npm run build` pass (24 routes, both new
ones ƒ Dynamic); helper checks 18/18 pass (streak, SG putting,
averages); production smoke test: `/` 200, protected pages
unauthenticated 307 → sign-in, reminders without secret 503,
webhook GET 405. To go live: run schema-stage6.sql in Supabase
(AFTER schema-stage2.sql), push to GitHub, then smoke-test (see
README). NOT built: no notification when a pupil logs practice or
a round — no existing notification kind fits, and adding one would
need a schema change; the coach sees logs on /coach/practice.
SG putting is COMPUTED from putts against the benchmark (prototype
takes it by hand — the hosted app works it out instead). Tier
gating for practice (the prototype's Free limited view) is NOT
ported — it lands with the rest of tier enforcement in Stage 9,
same as the other Stage 2/5 features. NOT verified without live
Supabase keys: real log/round flows against a live database.

## Stage 7 — Rewards

Goal discount (15% in the prototype), weekly-drills free coffee,
referral 10% off, vouchers, coach approval / mark-as-used.
- Time: half a day · Tokens: ~150,000–300,000

**DONE 2026-11-29 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage7.sql` (rewards, referrals,
profiles.referral_code, notifications kinds reward_earned +
reward_approved — RLS + grants to anon/authenticated/service_role,
safe to re-run; validated with pglast, 27 statements);
`src/lib/rewards.ts` (goal rule: current handicap ≤ goal handicap;
coffee rule: every drill set for the week ticked off, once per
week by Monday key; referral rule: 10% off; voucher codes
TPP-RWD-XXXXXX, referral codes TPP-REF-XXXXXX; expiry goal 90 /
coffee 30 / referral 90 days — the prototype's values; dedupe by
trigger_key; error-tolerant reads); `src/app/actions-stage7.ts`
(approveReward, markRewardUsed, getOrCreateReferralCode,
recordReferral, confirmReferral — all return result objects, never
throw); `/coach/rewards` + `/pupil/rewards` (vouchers with status
chips/codes/expiry, referral code with copy, progress panels,
close-to-earning list, referrals to confirm — error-tolerant if
the Stage 7 SQL has not been run yet); issuance wired into the
existing flows — `saveTargetsGoals` issues the 15% goal voucher
(pending), `toggleAssignment` / `logPractice` tick-off issues the
free-coffee voucher (pending, once per week), and the join flow
(`joinCoachWithCode` + `/join`, optional referral-code field)
creates a confirmed referral and issues the referrer a 10%
voucher (pending) when the code belongs to a pupil of the same
coach; `src/lib/notify.ts` gains the two new kinds. Tier rule
(src/lib/pricing.ts): Free pupils earn referral rewards only;
goal, coffee and leaderboard vouchers are Paid. Rewards tiles on
both dashboards and the dashboard "Stage 6" section updated to
Stage 7 on BOTH dashboards (the Stage 5 label bug is not
repeated). `npm run typecheck` and `npm run build` pass (26
routes, both new ones ƒ Dynamic); helper checks 20/20 pass
(week keys, code formats, expiry, tier gate, handicap display);
production smoke test: `/` 200, `/coach/rewards` and
`/pupil/rewards` unauthenticated 307 → sign-in. To go live: run
schema-stage7.sql in Supabase (AFTER schema-stage2.sql), push to
GitHub, then smoke-test (see README). NOT built: the Most
Improved leaderboard voucher itself (Stage 8 — the 'leaderboard'
kind is already in the table so Stage 8 only has to issue it),
coach-issued "coach's choice" rewards (the prototype's manual
IssueRewardForm — earned rewards only in this stage), or
discount redemption at Stripe checkout (vouchers are codes the
coach honours when a package is bought — Stage 9 wires them into
checkout). NOT verified without live Supabase keys: real
earn/approve/use flows against a live database, referral-code
join round-trip, or email delivery of reward notifications.

## Stage 8 — Most Improved leaderboard

Per-coach leaderboard, ranked only by Combine improvement over a
calendar month (not best overall score), monthly winner gets a 10% off
next-package voucher in Rewards.
- Time: a few hours · Tokens: ~100,000–200,000

**DONE 2026-11-29 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage8.sql` (leaderboard_awards with
unique (coach_id, month) so a month can only be confirmed once —
base_score / latest_score kept from the prototype's award record
shape so past winners show "68 → 74 · +6"; RLS + grants to anon /
authenticated / service_role, safe to re-run; validated with
pglast, 12 statements); `src/lib/leaderboard.ts` (boardForMonth
ported exactly from the prototype — baseline = latest test before
the month, or first test inside it when they tested twice in the
month; latest = latest test inside the month; improvement =
latest − baseline; ties split by higher latest score, then pupil
id; eligible winner = most improved pupil on the Paid plan with
improvement > 0; month helpers, pupils-off-board notes, board
months; error-tolerant reads); `src/app/actions-stage8.ts`
(confirmLeaderboardWinner — coach-only, recomputes the board
server-side, inserts the award idempotently and issues the 10%
'leaderboard' voucher via Stage 7's issueReward with trigger key
`leaderboard:<coach_id>:<month>`, starting 'pending' for the coach
to approve in Rewards; re-confirming returns the existing award,
never a second voucher; no action deletes or re-opens a confirmed
month); `/coach/leaderboard` + `/pupil/leaderboard` (shared
`src/app/leaderboard-board.tsx`: month picker, leader/winner hero,
board rows with "Leading the voucher race" / "Free · view only"
badges, off-board notes, coach confirm-winner flow with the
"can't be undone" wording, past winners with voucher status —
error-tolerant if the Stage 8 SQL has not been run yet);
Leaderboard tiles on both dashboards and the dashboard "Stage 7"
section updated to Stage 8 on BOTH dashboards. No new
notification kind — issueReward already notifies both sides with
reward_earned. `npm run typecheck` and `npm run build` pass (28
routes, both new ones ƒ Dynamic); helper checks 30/30 pass
(baseline/latest, two-tests-in-month baseline, tie-breaks,
improvement-only ranking, Free-tops-board / Paid-wins rule,
improvement > 0 gate, off-board notes, board months); production
smoke test: `/` 200, `/coach/leaderboard` and `/pupil/leaderboard`
(and both Rewards pages) unauthenticated 307 → sign-in. To go
live: run schema-stage8.sql in Supabase (AFTER schema-stage2.sql
and schema-stage7.sql), push to GitHub, then smoke-test (see
README). NOT built: no overall-best board anywhere (by design —
the board ranks by improvement only), no deleting or re-opening a
confirmed month, no automatic end-of-month confirm (the coach
confirms when ready, current month included). NOT verified without
live Supabase keys: real confirm/award/voucher flows against a
live database, or the approve-then-use round-trip for a
leaderboard voucher.

## Stage 9 — pupil tiers go live (Stripe)

Free vs Paid £12/month, pupil pays, upgrade checkout, coach gift of
Paid to beta pupils, tier limits enforced server-side (3 video
check-ins between lessons for Paid, 0 for Free, 5 basic drills, etc.).
- Time: half a day · Tokens: ~150,000–300,000

**DONE 2026-11-29 (built + verified locally, NOT pushed, NOT live).**
Built: `supabase/schema-stage9.sql` (pupil_subscriptions — one row
per pupil, unique stripe_subscription_id as the webhook idempotency
guard; `swings.kind` column; `profiles.paid_gifted`; notifications
kinds tier_upgraded + tier_cancelled — RLS + grants to anon /
authenticated / service_role, safe to re-run; validated with pglast,
16 statements); `src/lib/tiers.ts` (the single place tier rules
live: effectiveTier, checkinsUsedPure / checkinsUsedSinceLesson —
the prototype's rule, check-ins since the most recent booked/
completed lesson, date granularity — canSendMessage, canLogRound,
videoToolsLocked, drillUsableForTier, recordTierCheckout,
applySubscriptionEvent with the gifted guard — a Stripe event never
downgrades a gifted pupil); `src/lib/stripe.ts` gains
isStripeTestKey (subscriptions refuse unless the key starts
sk_test_); `src/app/actions-stage9.ts` (buyTierSubscription —
reuses/creates the Stripe Product + recurring £12/month Price by
lookup_key `tpp-paid-pupil-monthly`, Checkout mode 'subscription',
returns the URL — never sets Paid directly; cancelTierSubscription
— cancels at period end, pupil stays Paid until then;
giftPaid / revokeGift — coach-only, own pupils; gift refuses when
the pupil already pays through Stripe; revoke keeps Paid when an
active Stripe subscription exists; all return result objects, never
throw); `/pupil/plan` (tier, what it unlocks, check-ins used,
subscription status — active / cancels on <date> / gifted by coach —
Upgrade and Cancel buttons); the Stripe webhook now also handles
`checkout.session.completed` with metadata.kind === 'tier' plus
`customer.subscription.updated` / `.deleted` (package flow
unchanged); server-side enforcement in the actions, not just the
UI — recordSwing refuses Free check-ins and Paid check-ins past 3
since the last lesson (checked before upload too, so a refused
check-in never orphans a video), sendMessage refuses Free pupils
(coaches can still message them; Free pupils read), logRound
refuses Free pupils (whoever calls it), logPractice refuses
non-basic drills for Free pupils, toggleAssignment refuses ticking
off a non-basic drill for Free pupils (the hole assignDrill left
behind), Free practice view is sessions-this-week only with no
streak/history, Free Combine hides the SG-style view and the
"biggest leak" line as well as history, video tools are locked for
Free pupils on both sides (video + written feedback still show);
Rewards (Stage 7, referral-only for Free) and leaderboard (Stage 8,
Paid-only winner) verified gated, not rebuilt. Beta is OFF
(`PRICING.beta.enabled = false`) and the copy no longer says Paid
is "coming later" (sign-up, both dashboards, plan page, landing,
footer). Dashboard "Stage 8" section updated to Stage 9 on BOTH
dashboards; coach pupil list has Gift Paid / Take gift back
buttons. `npm run typecheck` and `npm run build` pass (29 routes,
new `/pupil/plan` ƒ Dynamic); helper checks 39/39 pass (check-in
counting, limits, gates, gifted, period-end from the subscription
item) plus 23/23 DB-logic checks against a fake admin client
(checkout idempotency, deleted downgrades a payer, never a gifted
pupil, updated syncs cancel flag + period end, past_due keeps Paid);
production smoke test: `/` 200, `/pupil`, `/coach`,
`/pupil/swings`, `/pupil/messages`, `/pupil/practice`, `/pupil/plan`
unauthenticated 307 → sign-in, webhook without keys → 503,
webhook GET 405. To go live: run schema-stage9.sql in Supabase
(AFTER schema-stage2.sql, schema-stage7.sql and schema-stage8.sql),
add `customer.subscription.deleted` and
`customer.subscription.updated` to the Stripe webhook endpoint
(the existing `checkout.session.completed` subscription stays),
push to GitHub, then smoke-test (see README). NOT verified without
live Supabase/Stripe keys: the real test-mode Checkout round-trip,
webhook delivery from Stripe, or the subscription cancel/downgrade
flows against a live database — those need the go-live steps done
first. NOT built: discount redemption of Rewards vouchers at
Stripe checkout (vouchers are still codes the coach honours when a
package is bought), or any coach billing (£19/£29/£49 — later
stage). One Stripe API note, found during the build: in this Stripe
API version (2026-11-18) `current_period_end` lives on the
subscription ITEM (`items.data[0].current_period_end`), not on the
subscription — see `subscriptionPeriodEndUnix` in src/lib/tiers.ts.

## Stage 10 — testing, fixes and polish

Real logins, pupil invite flow, video uploads, mobile check, fixing
what breaks, go-live checklist, domain (when the user buys it).
- Time: a day, spread across the build · Tokens: ~300,000–600,000

## Stage 11 — fixes batch (items 7–8)

- Item 7 (cosmetics): coach Swings storage card — "Tidy up" text
  and button stacked so they can never overlap; "Beta · free" /
  "Founder · free forever" pills (coach) and the plan pill (pupil)
  now `shrink-0 whitespace-nowrap` so they stay on one line;
  invite-code creation now returns the code via useFormState and
  shows it immediately, no reload.
- Item 8 (lesson-tomorrow reminder cron): `vercel.json` runs
  `GET /api/reminders` daily at 07:00 UTC; the route accepts
  Vercel's automatic `Authorization: Bearer $CRON_SECRET` as well
  as the existing `?secret=` / `x-reminder-secret` checks, and
  stays idempotent (one reminder per booking). Still user-side:
  Resend account + `RESEND_API_KEY` / `EMAIL_FROM` /
  `REMINDER_SECRET` in Vercel env vars (Production) — see README
  Stage 3.

## Lesson Notes

- After a lesson, the coach writes a short debrief the pupil can
  re-read: "What we worked on" + "What to practise". One note per
  booking (UNIQUE booking_id); saving again edits it.
- New table `lesson_notes` + new `lesson_note` notification kind
  for the pupil — `supabase/schema-lesson-notes.sql` (run after
  schema-stage3.sql; no other SQL, no new env vars).
- `src/app/actions-lesson-notes.ts` — coach-only, scoped to own
  pupil/booking; accepts completed or past bookings, refuses future
  or cancelled ones; `{ok, error}` results, 10 s DB timeout.
- Coach form under completed/past lessons on /coach/bookings;
  pupil sees the note read-only on /pupil/bookings.

## Totals (Stage 1 + all later stages)

- Time: roughly 4–6 focused working days, spread over 1–2 weeks
- Tokens: roughly 2–3.7 million tokens all in
  (~0.2–0.37% of the user's 1 billion additional tokens)
- Cost to start: £0/month (Supabase + Vercel free tiers, Stripe test
  mode). Domain ~£10–15/year later, only when the user wants it.
  Supabase Pro ($25/mo) + Vercel Pro ($20/mo) only once pupil/video
  volume outgrows the free tiers.
