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
(lesson-tomorrow reminders, guarded by REMINDER_SECRET — no cron set
up, Vercel Cron or manual call). `npm run typecheck` and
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

## Stage 8 — Most Improved leaderboard

Per-coach leaderboard, ranked only by Combine improvement over a
calendar month (not best overall score), monthly winner gets a 10% off
next-package voucher in Rewards.
- Time: a few hours · Tokens: ~100,000–200,000

## Stage 9 — pupil tiers go live (Stripe)

Free vs Paid £12/month, pupil pays, upgrade checkout, coach gift of
Paid to beta pupils, tier limits enforced server-side (3 video
check-ins between lessons for Paid, 0 for Free, 5 basic drills, etc.).
- Time: half a day · Tokens: ~150,000–300,000

## Stage 10 — testing, fixes and polish

Real logins, pupil invite flow, video uploads, mobile check, fixing
what breaks, go-live checklist, domain (when the user buys it).
- Time: a day, spread across the build · Tokens: ~300,000–600,000

## Totals (Stage 1 + all later stages)

- Time: roughly 4–6 focused working days, spread over 1–2 weeks
- Tokens: roughly 2–3.7 million tokens all in
  (~0.2–0.37% of the user's 1 billion additional tokens)
- Cost to start: £0/month (Supabase + Vercel free tiers, Stripe test
  mode). Domain ~£10–15/year later, only when the user wants it.
  Supabase Pro ($25/mo) + Vercel Pro ($20/mo) only once pupil/video
  volume outgrows the free tiers.
