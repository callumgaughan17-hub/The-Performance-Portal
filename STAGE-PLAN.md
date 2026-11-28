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

## Stage 4 — messaging + notifications

Coach–pupil chat, in-app Inbox, email reminders (lesson tomorrow,
feedback ready, drill due).
- Time: half a day · Tokens: ~150,000–300,000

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
