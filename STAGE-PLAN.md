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

## Stage 6 — practice logging + on-course rounds

Drill log (reps, score, how it felt), streaks, score / GIR / putts /
fairways, strokes-gained putting.
- Time: half a day · Tokens: ~150,000–300,000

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
