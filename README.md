# The Performance Portal (TPP) — Hosted, Stage 9

**Stage 9 = pupil tiers go live — Paid is £12/month through Stripe (test mode only), with a coach gift of Paid and every tier limit enforced server-side — still free to start (£0).**
Stage 1 (real email + password sign-up/sign-in, roles, invite codes,
founders free forever, beta pupils free) plus Stage 2 (swing video
upload + coach feedback, drill library + assignments, Trackman Combine
upload/entry + Targets & Goals with a Strokes Gained-style view) plus
Stage 3 (lesson booking, package credits, Stripe Checkout in test mode
only, receipts, booking/payment email notifications) plus Stage 4
(coach–pupil chat, Inbox, unread badges, email reminders) plus Stage 5
(drawing on swing videos, slow-motion scrub, side-by-side comparison,
in-browser video compression on upload, server-side size checks and
a storage indicator for the coach) plus Stage 6 (practice session
logging with streaks, and on-course rounds — score vs par, GIR, putts,
fairways, Strokes Gained-style putting) plus: Rewards — vouchers
earned automatically (15% off for reaching a goal handicap, a free
coffee for finishing the week's drills, 10% off for referring a
player who joins), approved by the coach, with referral codes.

> Stage 9 code is built and verified locally (`npm run build` passes).
> Stages 1–5 are live at https://the-performance-portal.vercel.app.
> Vercel auto-deploy works again since the GitHub link was
> disconnected and reconnected on 2026-11-28 — pushing to GitHub
> deploys by itself, no Deploy Hook needed (the hook is still there
> as a fallback if auto-deploy ever stalls). Note: auto-deploy has
> been flaky — a burst of many commits at once once failed to deploy
> at all (Stage 4), and single trigger commits twice failed to deploy
> (Stage 5 label fix). If a push does not appear in Deployments
> within a couple of minutes, deploy from the Vercel dashboard
> (Deployments → … → Create Deployment → main → Deploy to
> Production) — that worked every time it was needed.

## What Stage 1 builds

- **Next.js 14 (App Router, TypeScript, Tailwind)** — Masters green
  (`#006747`) + pink azalea (`#e989a6`), mobile-first, matching the TPP
  logo and the Muse prototype.
- **Supabase Auth** — email + password sign-up and sign-in, email
  confirmation, session handling via `@supabase/ssr` + middleware.
- **Roles** — `coach` or `pupil`, stored in `public.profiles`
  (`id = auth.users.id`, created automatically on sign-up).
- **Coach dashboard** (`/coach`) — founder badge, invite-code creation,
  pupil list with Free/Paid tier chips, sign-out. Tidied 30 Nov 2026:
  no Stage 9 info card, compact inbox hero when nothing is waiting,
  3-stat glance row, pupil cards show at most tier / swings waiting /
  next lesson, with Combine, practice and credits on the pupil detail
  page (`/coach/pupil/[id]`); invite links use the canonical domain
  (`src/lib/appUrl.ts`).
- **Pupil dashboard** (`/pupil`) — coach, plan (Free vs Paid £12/mo),
  join-coach prompt if unlinked, sign-out.
- **Invite flow** (`/join?code=TPP-XXXXXX`) — pupil enters a coach's
  code, is linked to that coach only, and only ever sees that coach.
- **Pricing config** — `src/lib/pricing.ts` is the single source of
  truth. Paid pupil tier is £12/month (pupil pays). **Stripe is NOT
  wired in Stage 1** — test mode only in Stage 3, for lesson packages
  (the £12/month tier checkout itself landed in Stage 9), so no real
  money moves.
- **Video storage limits (enforced from Stage 5)** — 30 seconds /
  25 MB cap, compression on upload, 6-month tidy-up keeping the latest
  swing / annotated swing / feedback videos. Enforcement lands with the
  video feature in Stage 2 (client checks) and Stage 5 (in-browser
  compression, server-side size check, storage indicator); the limits
  are already in `pricing.ts`.

## What Stage 2 builds (new in this folder)

- **Swings** (`/coach/swings`, `/pupil/swings`) — pupil uploads a swing
  video (max 30 seconds / 25 MB, checked in the browser from the file's
  own metadata), straight to the private Supabase Storage bucket
  `swing-videos` via a signed upload URL — no video file ever passes
  through the Next.js server. Coach sees an inbox (awaiting feedback
  first), plays the video (1-hour signed URL), and leaves feedback,
  which marks the swing reviewed and protects the video from tidy-up.
  A "Tidy old videos" button deletes video files of unprotected swings
  older than 6 months (latest swing, feedback swings and annotated
  swings are always kept; the swing row and feedback stay).
- **Drills** (`/coach/drills`, `/pupil/drills`) — the 9-drill library
  from the Muse prototype (5 basic drills marked ★), coach can add a
  drill and assign one to a pupil for the week, pupil ticks it off.
  Free-tier pupils can only be assigned the 5 basic drills — the full
  library is Paid (£12/month). That rule is enforced in the
  `assignDrill` server action, same as the prototype.
- **Combine + Targets & Goals** (`/coach/combine`, `/pupil/combine`) —
  coach records a Trackman Combine test per pupil (test date, total
  score, distance from pin at 60/70/80/90/100/120/140/150/160/180/
  Driver, drive distance/offline, Strokes Gained-style figures,
  putting entered by hand) — by hand, by pasting the
  shared Trackman report link, or by uploading a TPS Shot Analysis
  CSV export (see below). The link import POSTs the link's report id
  to Trackman's own report feed (`golf-player-activities.trackmangolf.
  com/api/reports/getreport`, no login needed — verified against a
  real shared link, 28 Nov 2026), shows the parsed score, yardages
  and drive numbers for confirmation, then saves them. Trackman's
  real Combine targets are 60/70/80/90/100/120/140/160/180 + Driver
  (no 150 — imported tests leave that tile blank, never invented).
  Drive offline is the mean absolute distance offline. Strokes
  Gained-style figures are NOT in the Trackman feed, so an imported
  test stores 0s (putting null) until entered by hand. The panel
  shows latest score, previous-test change,
  yardage tiles, SG-style bars (weakest first, labelled
  "Strokes Gained-style" — never official on-course Strokes Gained),
  and test history. Free-tier pupils see their latest score only.
  Targets & Goals (current/goal handicap, target date, focus, coach's
  "potential" note) is shared and editable by the pupil and their coach.

  **CSV import** (`src/lib/trackmanCsv.ts`, `combine-csv-form.tsx`) —
  upload the file TPS writes (Shot Analysis → Table View → Export →
  TrackMan CSV). One row per shot; the parser skips TPS's `sep=,`
  line and units row, reads Carry / Total / Side / Total Side / Club
  / Date, and converts feet/metres to yards. What the file does and
  does not carry, stated on the preview before anything is saved:
  no Distance from Pin column — worked out per shot as
  sqrt((target − carry)² + side²); no Target column — each shot is
  grouped to the nearest Combine target (60–180, within ~12 yards,
  10% at longer distances; driver by club or carry over 205 yards),
  and shots that sit nowhere near a target are counted as
  unassigned and left out; and NO Combine score — Trackman's 0–100
  scoring is not published, so it is never computed from the file.
  If the export happens to carry a per-shot Score column it is used
  (total = mean of the per-target scores); otherwise the test saves
  with a total of 0, the panel shows "—", and the confirm screen
  offers a box to type the total in from the Trackman report.
  The parser was verified against synthetic TPS-style CSVs (31
  checks, including a metric file, L/R side labels, a UK date and
  unassigned shots) — but NOT against a real TPS export yet: the
  first real file should be checked against its preview before
  saving, to confirm the column names and units match.

## What Stage 3 builds (new in this folder)

- **Booking** (`/coach/bookings`, `/pupil/bookings`) — 14-day picker
  (day chips), 60-minute slots on the hour from 08:00 to 19:00
  (12 slots; the last lesson ends at 20:00). Taken slots show as
  Booked; blocked or not-offered slots are greyed out. Booking uses
  1 package credit; cancelling returns the credit; the coach can
  mark a lesson Done. Upcoming + history lists, optional lesson-focus
  note. A partial unique index on `bookings` (coach, date, time,
  status = 'booked') makes double-booking impossible even if two
  people book the same slot at the same instant. (The original
  7-slot set — 09:00, 10:30, 12:00, 13:30, 15:00, 16:30, 18:00 —
  is kept only in the database CHECK constraints so existing
  bookings on those times still validate; the app only offers the
  12 hourly starts. See "Coach Settings" below.)
- **Availability** (coach, on `/coach/bookings` and
  `/coach/settings`) — weekly availability per weekday × slot.
  Only 09:00, 12:00, 15:00 and 18:00 are on by default — the other
  8 hourly slots start off until the coach switches them on — plus
  one-off blocked slots (away, holiday) with a reason.
- **Packages + pricing** — seeded defaults (shared templates): Single
  Lesson £45 (1 lesson, credits last 30 days), 5-Lesson Block £199
  (5 lessons, 90 days), Monthly Coaching £99 (2 lessons a month,
  30 days). The coach can edit their single-lesson price and add
  their own packages (their own package with the same name overrides
  the shared one); pupils see the shared templates plus their own
  coach's packages.
- **Payments — Stripe TEST MODE ONLY** — the pupil buys a package
  from `/pupil/bookings`, is sent to Stripe Checkout, and pays with a
  test card (4242 4242 4242 4242). The webhook
  (`/api/stripe/webhook`, signature verified with the raw body)
  records the payment, generates a receipt code like
  `TPP-1234-ABCDEF`, and grants the lesson credits — only after
  Stripe confirms payment. Idempotency: a Checkout session already
  recorded is never paid twice. If no Stripe test key is configured,
  buying refuses with a plain-English error and no payment is taken.
  The coach can also record a manual/offline payment (cash / bank
  transfer) — clearly labelled "Manual (cash/bank)" on the receipt —
  which adds the credits straight away.
- **Receipts** — every payment (Stripe test or manual) lists package,
  amount, method, status, date and receipt code, on both the coach
  and pupil Bookings pages.
- **Notifications + email** — in-app notifications (the
  `notifications` table) plus an email attempt via Resend (free tier,
  optional). Events: booking made (pupil confirmation + coach email),
  booking cancelled (both), payment receipt (pupil receipt + coach
  notification), low credits (≤1 left — flagged to coach and pupil).
  Without Resend keys the email is recorded as `not_configured` and
  the in-app notification still works. A lesson-tomorrow reminder
  route (`GET /api/reminders`, guarded by `REMINDER_SECRET` or
  Vercel's automatic `CRON_SECRET`) finds tomorrow's booked lessons
  and reminds pupil + coach once each — run daily by the cron in
  `vercel.json` (07:00 UTC), or open the URL by hand with
  `?secret=...`.

## What Stage 4 builds (new in this folder)

- **Messaging** (`/coach/messages`, `/pupil/messages`) — one private
  chat thread per coach–pupil pair. The coach sees a thread list (one
  per pupil, latest message + unread count); the pupil has a single
  thread with their coach. Messages are capped at 2,000 characters.
  Opening a thread marks the other side's unread messages read.
  No email is sent for chat messages — the unread badge is the alert,
  so a chatty thread never spams anyone's inbox.
- **Inbox** (`/coach/inbox`, `/pupil/inbox`) — every in-app
  notification for that person, newest first, unread rows highlighted.
  Mark one read, or mark all read. Each row also shows its email
  state (emailed / email not set up / email failed) when known.
- **Unread badges** — the Messages and Inbox tiles on both dashboards
  show a pink count badge when there is anything unread.
- **Email reminders** — three events, all through the existing
  `createNotification` + Resend path (in-app row always, email when
  Resend keys are set, never blocking the action that triggered it):
  lesson tomorrow (the existing `/api/reminders` route, one reminder
  per booking — verified it sends via Resend when configured),
  feedback ready (coach leaves swing feedback → pupil notified),
  drill due (coach assigns a drill → pupil notified the same day it
  is set for the week).
- **Schema** (`supabase/schema-stage4.sql`) — new `messages` table
  (RLS: coach reads own threads, pupil reads own thread; grants to
  anon, authenticated AND service_role), plus two extensions to the
  Stage 3 `notifications` table: a `read_at` column and two new kinds
  (`feedback_ready`, `drill_assigned`).

## What Stage 5 builds (new in this folder)

- **Video annotation** (`src/app/swing-player.tsx`, `src/lib/annotation.ts`,
  `src/app/actions-stage5.ts`) — on any swing, open **Video tools** and
  the coach can pause the video and draw straight onto the frame
  (gold / red / blue / white pens, undo line, clear), then **Save
  drawing**. The drawing is stored as overlay data — strokes in
  normalised coordinates plus the video time it was drawn at — in the
  existing `swings.annotation_json` column, so the video file is never
  re-encoded. The pupil sees the drawing on their own Swings page (a
  badge on the card, and the lines on the video when they open Video
  tools), with a **Jump to that frame** link. Saving a drawing also
  protects that swing from the 6-month tidy-up, same as feedback.
- **Slow-motion scrub** — 1× / 0.5× / 0.25× speed buttons and a scrub
  slider for frame-by-frame stepping, on every swing video, for coach
  and pupil.
- **Side-by-side comparison** — pick another swing from the same pupil
  and watch them next to each other, with **Play both / Pause both /
  Restart both** keeping the two videos together.
- **Compression on upload** (`src/lib/video.ts`, pupil upload form) —
  best-effort in-browser re-encode (up to 854 px wide, 1.2 Mbps WebM,
  ported from the Muse prototype), used only when the result is
  actually smaller; when the device cannot compress, the original
  file uploads instead. The form shows "Compressing…" then the
  before/after sizes. True server-side transcoding is NOT built: a
  Supabase Edge Function cannot run ffmpeg (Deno Deploy has no ffmpeg
  binary) — see `supabase/functions/compress-swing/NOTES.md` for the
  full write-up and the two routes if it is ever wanted (a small
  ffmpeg service, or a hosted transcoding API).
- **Storage limits enforced** — the 30-second / 25 MB cap is now
  checked server-side too: `recordSwing` reads the uploaded file's
  real size from Storage metadata and refuses (and deletes) anything
  over 25 MB, so the cap no longer relies on the client telling the
  truth. Duration still cannot be checked server-side (Storage
  metadata carries no duration) — a client lying about seconds is
  bounded by the 25 MB cap. The coach Swings page shows a **storage
  indicator** (videos stored, total uploaded size vs the 1 GB
  Supabase free tier, how many are due the 6-month tidy-up), and the
  existing tidy-up button still protects the latest swing, any
  annotated swing and any swing with feedback.
- **Schema: none.** Stage 5 needs no new table or column —
  annotations use `swings.annotation_json` from Stage 2 — so there is
  **no `supabase/schema-stage5.sql` and nothing to run in Supabase**.

## Stage 5 — what you need to do to go live (~5 min, £0)

Stages 1–4 are already live; Stage 5 only needs a push:

### 1. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). No SQL to run, no new env vars. If a push of many commits
at once ever fails to deploy (it happened once, for Stage 4), a
single empty commit on `main` kicks it off.

### 2. Smoke-test on the live site (~5 min)

1. Sign in as the pupil → **My swings** → upload a short swing video
   (the form should say "Compressing…" if the device allows it, then
   show the before/after sizes; on a device that cannot compress it
   just uploads the original).
2. Sign in as coach → **Swings** → the storage card shows the video
   count and total size. Open the swing → **Video tools** → try 0.25×
   and drag the scrub slider → **Start drawing**, draw a line, **Save
   drawing** → "Drawing saved" shows and the card gains an
   "✎ Annotated" chip.
3. Still on the coach side, pick another swing of the same pupil in
   **Side-by-side comparison** → both videos show → **Play both**.
4. Sign in as the pupil → **My swings** → open the annotated swing →
   **Video tools** → the coach's lines are on the video, with a
   "Jump to that frame" link.

## What Stage 6 builds (new in this folder)

- **Practice logging** (`/coach/practice`, `/pupil/practice`,
  `src/app/actions-stage6.ts`, `src/lib/practice.ts`) — the pupil
  logs a session against a drill (or "General practice"): date,
  reps/balls hit, how it felt (Great / Good / OK / Tough), score or
  result as free text, optional note for the coach. Logging a drill
  that is assigned but not ticked off offers "also tick this drill
  off for the week", same as the Muse prototype. History shows the
  last 10 sessions with a **streak** — consecutive days with at
  least one log, counting back from today (or yesterday when nothing
  is logged today yet), the prototype's exact rule — plus sessions
  this week and "last practised …". The coach sees the same for
  each pupil (pick a pupil at the top) and gets a warning when a
  pupil has not practised in over a week. Either side can delete a
  log. The coach can also log a session for a pupil.
- **On-course rounds** (same pages, `src/app/rounds-panel.tsx`) —
  the pupil logs a round: date, course, **9 or 18 holes** (handled
  explicitly — par defaults to 36/7 for 9 holes and 72/14 for 18,
  fairways in play to 7/14), gross score, par, greens in regulation
  (out of the holes played), putts, fairways hit / in play, optional
  note. **Strokes Gained-style putting is worked out from putts
  against the benchmark — 32 putts for 18 holes, 16 for 9** — and
  stored on the round, so the pupil never types it in. (The Muse
  prototype takes this number by hand; the hosted app computes it
  instead. It is labelled "Strokes Gained-style" everywhere —
  a simple benchmark comparison, never official Strokes Gained.)
  The averages tile shows score vs par, GIR and putts normalised
  per 18 holes, and SG putting per 18, with a footnote saying 9-hole
  rounds are scaled. Round history lists every round with its
  stats and the putts-vs-benchmark line; either side can delete a
  round.
- **Schema** (`supabase/schema-stage6.sql`) — new `practice_logs`
  and `rounds` tables (RLS: pupil reads own, coach reads own
  pupils'; grants to anon, authenticated AND service_role +
  sequences). Safe to re-run (`if not exists` throughout).
- **No notification is sent** when a practice session or a round
  is logged: none of the existing notification kinds fits, and
  adding a new kind would need a schema change. The coach sees the
  logs on `/coach/practice` instead.
- **Tier gating:** practice and rounds work for everyone in this
  stage — the prototype's Free limited practice view (sessions
  this week only, no streak or history) is NOT ported. That lands
  with the rest of tier enforcement in Stage 9, same as the other
  Stage 2/5 features.

## Stage 6 — what you need to do to go live (~5 min, £0)

Stages 1–5 are already live; Stage 6 needs its SQL, then a push:

### 1. Run the Stage 6 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage6.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage2.sql` (the drills
library). It creates the `practice_logs` and `rounds` tables
(RLS + grants to anon / authenticated / service_role). It is safe
to re-run (`if not exists` throughout).

### 2. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). If a push does not deploy (it has happened — see the note
at the top of this file), deploy from the Vercel dashboard
(Deployments → … → Create Deployment → main → Deploy to
Production).

### 3. Smoke-test on the live site (~5 min)

1. Sign in as the pupil → **Practice** is on the dashboard. Log a
   practice session (pick a drill, add reps and a score) → it
   appears in the history, and the streak shows (1 day if it is
   your first log today).
2. Still as pupil, log a round (18 holes, e.g. 88 at Normanton,
   32 putts) → the averages tile appears with VS PAR, GIR/18,
   PUTTS/18 and SG PUTTING (32 putts = +0.0; 29 putts would be
   +3.0). Log a 9-hole round too and check the averages still
   look sensible.
3. Sign in as coach → **Practice** → pick the pupil → their log
   and rounds are there, with the streak. Log a session for them
   from the coach side and check it appears.
4. Delete one log and one round (either side) and check they go.

## What Stage 7 builds (new in this folder)

- **Rewards** (`/coach/rewards`, `/pupil/rewards`,
  `src/app/actions-stage7.ts`, `src/lib/rewards.ts`) — vouchers a
  pupil earns automatically, each with a code like `TPP-RWD-ABC123`,
  a status (pending → available → used) and an expiry date. Every
  earned voucher starts **pending** — the coach approves it in
  Rewards (pending → available), then marks it **used** when the
  pupil redeems the code. Both sides get an in-app notification
  when a voucher is earned (`reward_earned`) and the pupil gets one
  when it is approved (`reward_approved`); email goes out the same
  way as other notifications when Resend is set up.
- **How vouchers are earned** (the Muse prototype's exact rules):
  **goal** — the pupil's current handicap reaches (is at or below)
  their goal handicap in Targets & Goals → 15% off the next
  package, valid 90 days, one per goal handicap value;
  **coffee** — every drill set for the week is ticked off → a free
  coffee, valid 30 days, at most one per calendar week;
  **referral** — a player joins quoting the pupil's referral code
  → 10% off the next package, valid 90 days. Goal and coffee are
  Paid-tier rewards (Free pupils earn referral rewards only — see
  `src/lib/pricing.ts`); the free coffee and goal discount simply
  do not land for a Free pupil until they are on Paid. A voucher
  can never be earned twice for the same trigger (same goal, same
  week, same referral) — each issue carries a trigger key and the
  app checks it first.
- **Referrals** — every pupil gets one referral code
  (`TPP-REF-XXXXXX`, shown on their Rewards page with a copy
  button), created lazily the first time they open Rewards. Two
  ways to earn: the new player enters the code on the **join page**
  (optional field — joining without a code works exactly as
  before), which creates a confirmed referral and issues the
  referrer's 10% voucher straight away; or the pupil records a
  referred player's name in Rewards and the coach **confirms** it
  when that player joins, which issues the voucher then. The code
  must belong to a pupil of the same coach, and cannot be the
  joining pupil's own.
- **Coach Rewards page** — vouchers waiting for approval (with
  Approve buttons), a "Close to earning" list (Paid pupils one
  drill from a free coffee, or within two shots of their goal
  handicap — the prototype's rule), referrals to confirm, active
  rewards (with Mark as used), all referrals, and used & past
  rewards.
- **Pupil Rewards page** — how many rewards are ready to use, the
  four "How you earn" cards (Paid badges on the Paid-only ones
  for Free pupils), progress panels (this week's drills with a
  progress bar, progress to the goal handicap, referrals with the
  shareable code), ready-to-use vouchers with their codes and
  expiry, and used & past rewards.
- **Schema** (`supabase/schema-stage7.sql`) — new `rewards` and
  `referrals` tables, a `referral_code` column on `profiles`, and
  two new notification kinds (`reward_earned`,
  `reward_approved`). RLS: pupil reads own, coach reads own
  pupils'; grants to anon, authenticated AND service_role +
  sequences. Safe to re-run (`if not exists` throughout; the
  policies are dropped first, since Postgres has no
  `CREATE POLICY IF NOT EXISTS`).
- **Tier gating:** the referral-only rule for Free pupils IS
  enforced here (it is the Rewards tier rule itself). The Most
  Improved winner's voucher is NOT issued yet — the
  `leaderboard` kind is already in the `rewards` table so Stage 8
  only has to issue it.
- **Per-coach reward settings** (`supabase/schema-rewards-settings.sql`,
  `src/lib/rewards.ts`, `src/app/actions-rewards-settings.ts`) — each
  coach sets their own reward per trigger (goal / coffee / referral /
  leaderboard): type (% off, fixed £ off, free coffee, or a custom
  reward of their own wording), value, label, expiry (1–365 days),
  or switches a trigger off. Defaults are the prototype's values
  (goal 15% / 90 days, coffee free / 30 days, referral 10% / 90
  days, leaderboard 10% / 90 days), seeded for every existing coach;
  until the SQL is run the app falls back to those defaults, so
  nothing changes for a coach who never touches Settings. All
  issuing goes through `issueReward`, which reads the coach's
  setting, refuses a disabled trigger (`reason: "disabled"`), and
  appends the claim sentence to the voucher description — call
  sites pass only the trigger facts, never a percentage. A disabled
  leaderboard trigger still records the win (no voucher). There is
  no "free lesson" reward type — a free lesson is a custom reward.
  The Settings page UI for this is built separately; this is the
  table + save action (`saveRewardSettings`, coach-only).
  Run order: `schema-stage7.sql` first, then
  `supabase/schema-rewards-settings.sql` (safe to re-run; the seed
  never overwrites a coach's saved settings).

## Stage 7 — what you need to do to go live (~5 min, £0)

Stages 1–5 are already live; Stage 7 needs its SQL, then a push:

### 1. Run the Stage 7 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage7.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage2.sql` (the drills
library and Targets & Goals are what the reward triggers read).
It creates the `rewards` and `referrals` tables, adds
`referral_code` to `profiles`, and extends the `notifications`
kind list. It is safe to re-run (`if not exists` throughout).

### 2. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). If a push does not deploy (it has happened — see the note
at the top of this file), deploy from the Vercel dashboard
(Deployments → … → Create Deployment → main → Deploy to
Production).

### 3. Smoke-test on the live site (~5 min)

1. Sign in as the pupil → **Rewards** is on the dashboard. Your
   referral code shows (e.g. `TPP-REF-ABC123`) with a Copy button.
   Record a referral by name → it appears under Referrals as
   waiting to confirm.
2. Sign in as coach → **Rewards** → the recorded referral is under
   "Referrals to confirm". Confirm it → the pupil's Rewards page
   shows a 10% voucher waiting for approval; approve it → it shows
   "Ready to use" with its code. Mark it used → it moves to
   "Used & past rewards".
3. As the pupil, tick off every drill set for the week (or as the
   coach, set one drill and tick it off) → if the pupil is on Paid,
   a free-coffee voucher appears as pending on both Rewards pages.
   On Free it does not — that is the tier rule working.
4. Set the pupil's current handicap to their goal handicap in
   Targets & Goals (Combine page) → if the pupil is on Paid, a
   15% goal voucher appears as pending. Change the goal to a new
   value and reach it again to check a second voucher earns.

## What Stage 8 builds (new in this folder)

- **Most Improved leaderboard** (`/coach/leaderboard`, `/pupil/leaderboard`,
  `src/app/actions-stage8.ts`, `src/lib/leaderboard.ts`, shared board in
  `src/app/leaderboard-board.tsx`) — one board per coach's group, ranked
  **only by Combine improvement over a calendar month — never by the highest
  score**. A pupil's improvement is their latest Combine test inside the
  month minus their baseline: their latest test before the month, or their
  first test inside it when they tested twice in the month. Pupils with no
  test inside the month are off the board (listed below it, with the reason:
  "First test this month — one more test posts an improvement", "No Combine
  test in [month] yet", or "No Combine test yet"). Ties split by the higher
  latest score, then pupil id, so the order is stable.
- **Month picker** — every month the group has tested in, plus the current
  month, newest first. While the month is open the board says "The month
  isn't over — the board can still change"; once it is over, "The month is
  over — the winner just needs confirming".
- **Confirming the winner (coach only)** — the coach confirms the month's
  winner from the board. The winner is the most improved pupil **on the Paid
  plan** with improvement over 0. Free pupils can top the board on
  improvement — they get a "Free · view only" badge and the board says so —
  but the voucher goes to the most improved Paid pupil, who gets a "Leading
  the voucher race" badge. Confirming records the win and issues a 10% off
  next-package voucher into Rewards as **pending** — the coach approves it
  there, same as every other voucher. A month can only be confirmed once:
  re-confirming returns the existing award and never issues a second
  voucher, and there is no way to delete or re-open a confirmed month.
  The coach can confirm the current month too, or wait until it ends.
- **Past winners** — every confirmed month for the coach's group, newest
  first, with winner, baseline → latest score and improvement, and the
  voucher's status (pending / ready / used). Pupils see only their own
  coach's board and past winners, and only their own voucher's status;
  coaches see only their own pupils' board.
- **Schema** (`supabase/schema-stage8.sql`) — new `leaderboard_awards`
  table (coach, month `YYYY-MM`, pupil, baseline / latest score,
  improvement, voucher link; unique on coach + month so a month is
  confirmed once). RLS: coach reads own awards, pupils read their own
  coach's awards; grants to anon, authenticated AND service_role +
  sequences. Safe to re-run (`if not exists` throughout; the policies
  are dropped first, since Postgres has no `CREATE POLICY IF NOT EXISTS`).
- **No new notification kind** — the winner's voucher goes through Stage 7's
  `issueReward`, which already notifies both sides (`reward_earned`).
- **No overall-best board anywhere** — by design. The board ranks by
  improvement only; there is no page, tile or list that ranks pupils by
  their best Combine score.

## Stage 8 — what you need to do to go live (~5 min, £0)

Stages 1–5 are already live; Stage 8 needs its SQL, then a push:

### 1. Run the Stage 8 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage8.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage2.sql` (the Combine
tests are what the board ranks) and AFTER `supabase/schema-stage7.sql`
(the winner's voucher is issued into the Rewards table). It creates
the `leaderboard_awards` table (RLS + grants to anon / authenticated /
service_role). It is safe to re-run (`if not exists` throughout).

### 2. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). If a push does not deploy (it has happened — see the note
at the top of this file), deploy from the Vercel dashboard
(Deployments → … → Create Deployment → main → Deploy to
Production).

### 3. Smoke-test on the live site (~5 min)

1. Sign in as the pupil → **Leaderboard** is on the dashboard. With
   no Combine tests yet the board is empty and says so; log a
   Combine test (or two, in different months) and the board starts
   to fill.
2. Sign in as coach → **Leaderboard** → pick a month where a Paid
   pupil improved → they show as "Leading the voucher race".
   **Confirm winner** → the win records, and a 10% voucher appears
   as pending in **Rewards** — approve it there and it shows "Ready
   to use" on the pupil's Rewards page.
3. Go back to the Leaderboard → the month now shows the winner, and
   confirming again does nothing (no second voucher). Check the
   past winners list shows the win.
4. Check a Free pupil topping the board: they show at the top with
   "Free · view only", and the voucher goes to the most improved
   Paid pupil instead.

## What Stage 9 builds (new in this folder)

- **Paid plan, live** (`/pupil/plan`, `src/app/actions-stage9.ts`,
  `src/lib/tiers.ts`) — the beta is off: pupils start on Free and
  upgrade to Paid at £12/month, paid by the pupil through Stripe
  Checkout in **test mode only** (test card 4242 4242 4242 4242 — no
  real money moves). The plan page shows the tier, what it unlocks,
  check-ins used since the last booked lesson, and the subscription
  status — active, cancels on a date, or gifted by the coach. The
  price is read from `src/lib/pricing.ts` (the single source of
  truth) — £12 is not hard-coded anywhere else. The Stripe Product
  + recurring Price are looked up by lookup key
  (`tpp-paid-pupil-monthly`) and reused, so upgrading never creates
  a duplicate product. Cancelling stops the next payment — the pupil
  stays Paid until the end of the month already paid for, then the
  webhook drops them to Free.
- **Coach gift of Paid** — on the coach dashboard, next to each
  pupil: **Gift Paid** (free beta access, no Stripe — sets
  `paid_gifted`, with a `pupil_subscriptions` row of status
  `gifted` so the source is visible) and **Take gift back**. A gift
  is refused when the pupil already pays through Stripe, and taking
  it back keeps the pupil on Paid when they have an active Stripe
  subscription (only the gift flag is cleared then).
- **Webhook, extended** (`src/app/api/stripe/webhook/route.ts`) —
  the Stage 3 package flow is unchanged. New: a completed Checkout
  with `metadata.kind === 'tier'` sets the pupil Paid (idempotent on
  the Stripe subscription id), `customer.subscription.updated`
  syncs status / cancel-at-period-end / period end, and
  `customer.subscription.deleted` drops the pupil to Free — **unless
  the pupil was gifted, in which case a Stripe event never
  downgrades them** (the gifted guard in `src/lib/tiers.ts`).
  Every subscription step refuses unless the Stripe key is a test
  key (`sk_test_...`).
- **Tier limits, enforced in the server actions** (a Free pupil
  cannot do these even by calling the action directly): video
  check-ins — Free gets none, Paid gets 3 since their most recent
  booked lesson (the Muse prototype's rule, date granularity);
  lesson swings are always allowed. Messaging — Free pupils read
  their thread but cannot send; coaches can still message a Free
  pupil. Practice — Free pupils log sessions and see sessions this
  week only, no streak, no history; on-course rounds are Paid.
  Combine — Free pupils see their latest score only (the
  Strokes Gained-style view, yardage breakdown, history and the
  "biggest leak" line are Paid). Video tools — drawing view,
  slow-mo and side-by-side are Paid; Free pupils still watch the
  video and read written feedback. Drills — Free pupils can only be
  assigned, tick off, or log practice against the 5 basic drills.
  Rewards (Free: referral-only) and the leaderboard (voucher to the
  most improved Paid pupil) were already gated in Stages 7/8 and
  are unchanged.
- **Schema** (`supabase/schema-stage9.sql`) — new
  `pupil_subscriptions` table (unique Stripe subscription id),
  `swings.kind`, `profiles.paid_gifted`, and two new notification
  kinds (`tier_upgraded`, `tier_cancelled`). RLS: pupil reads own,
  coach reads own pupils'; grants to anon, authenticated AND
  service_role + sequences. Safe to re-run (`if not exists`
  throughout; the policies are dropped first, since Postgres has no
  `CREATE POLICY IF NOT EXISTS`).
- **No voucher redemption at checkout yet** — Rewards vouchers are
  still codes the coach honours when a package is bought; Stage 9
  does not wire them into Stripe. Coach billing (£19/£29/£49) is
  not built either — coaches are still free, founders free forever.

## Stage 9 — what you need to do to go live (~10 min, £0)

Stages 1–5 are already live; Stage 9 needs its SQL, a webhook
change, then a push:

### 1. Run the Stage 9 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage9.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage2.sql` (the swings
table and bookings are what the new columns and the check-in count
read), AFTER `supabase/schema-stage7.sql` (the notifications kind
list extended here builds on Stage 7's) and AFTER
`supabase/schema-stage8.sql` (the leaderboard eligibility rule
reads the tier Stage 9 now charges for). It creates the
`pupil_subscriptions` table, adds `swings.kind` and
`profiles.paid_gifted`, and extends the notifications kind list
(RLS + grants to anon / authenticated / service_role). It is safe
to re-run (`if not exists` throughout).

### 2. Add the two subscription events to the Stripe webhook (~2 min)

The Stripe test keys and webhook secret are already in Vercel from
Stage 3 — nothing new to add there. In **Stripe → Developers →
Webhooks → the existing endpoint**
(`https://the-performance-portal.vercel.app/api/stripe/webhook`),
add two events alongside the existing `checkout.session.completed`:
`customer.subscription.deleted` and
`customer.subscription.updated`. Without them, cancelling a
subscription in Stripe would never reach the app (the pupil would
stay Paid). No new env vars, no new keys — test mode only, same as
Stage 3.

### 3. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). If a push does not deploy (it has happened — see the note
at the top of this file), deploy from the Vercel dashboard
(Deployments → … → Create Deployment → main → Deploy to
Production).

### 4. Smoke-test on the live site (~5 min)

1. Sign in as the pupil → **Your plan** on the dashboard → **See
   your plan** → **Upgrade to Paid — £12/month** → Stripe Checkout
   → pay with test card 4242 4242 4242 4242 (any future date, any
   CVC) → back on the plan page it should say Paid, active, with
   the next payment date. (If it still says Free straight after,
   refresh once — Stripe confirms in the background.)
2. Still as the pupil, upload a swing as a **Check-in** → it saves,
   and the plan page shows "1 of 3 used since your last booked
   lesson". Upload two more check-ins → the fourth is refused
   ("used all 3 check-ins…"). Upload a **Lesson swing** → it saves
   (lesson swings are always allowed).
3. As the pupil, send a message to the coach → it sends. Sign in
   as the coach → **Messages** → reply → the pupil sees it.
4. Sign in as coach → dashboard → pick a Free pupil → **Gift
   Paid** → they show "Paid · gifted" and their plan page says
   gifted by the coach. **Take gift back** → they are Free again.
5. As the pupil, **Cancel Paid at the end of this month** on the
   plan page → it says "Cancels on <date>" and you stay Paid until
   then. (Cancelling in the Stripe dashboard instead should do the
   same, once the webhook events in step 2 are set — that is the
   part that needs the live webhook to verify.)

## Pupil profile page (coach settings stage)

- **Pupil profile** (`/pupil/profile`, `src/app/actions-profile.ts`,
  `src/app/pupil-profile-form.tsx`, `src/lib/profile.ts`) — the pupil
  edits their own display name, home club, handedness (Left /
  Right / Not set), a short note for their coach ("About — what you
  want your coach to know", 500 characters), and years playing golf
  (whole years, 0–80). The save is pupil-only (the action checks the
  signed-in role and updates only that pupil's own `profiles` row)
  and returns `{ ok, error }` — a bad value shows inline, a success
  shows a persistent "Saved!" note. A **Profile** tile on the pupil
  dashboard links to it.
- **Handicap is read-only here on purpose** — current handicap lives
  in Targets & Goals (`targets_goals.current_handicap`, Stage 2),
  so the profile page shows it read-only ("Not set yet" when there
  is no Targets & Goals row) with a "Change it in Targets & Goals →"
  link to `/pupil/combine`. There is no second handicap field
  anywhere on the profile page. The page also shows the pupil's
  coach (name + email) and plan tier (Free / Paid) read-only.
- **Coach read-only view** (`/coach/pupil/[id]`) — the pupil's own
  coach only (scoped with `getScopedPupil`; anyone else is sent to
  `/coach`). Shows name, home club, current + goal handicap + focus
  from Targets & Goals (read-only, with a link to `/coach/combine`),
  handedness, the pupil's about note, years playing, and tier. A
  "← Back to Settings" link goes to `/coach/settings` (the settings
  page links here per pupil).
- **Schema** (`supabase/schema-settings.sql`, built in parallel —
  run AFTER `supabase/schema-stage3.sql` and
  `supabase/schema-lesson-notes.sql`) — adds `home_club`,
  `handedness` ('left' | 'right', nullable), `about` and
  `years_playing` to `public.profiles`. The pages read with
  `select("*")` and the shared `safeQuery` pattern, so before that
  SQL is run the new fields simply show empty — the pages render,
  and a save attempt says plainly the fields are still being set
  up, instead of crashing.

## What Stage 5 does NOT build (Stage 6+)

Most Improved leaderboard, pupil-tier upgrade checkout
(£12/month — the tier itself is still not charged; lesson packages
are separate), or a custom domain. See `STAGE-PLAN.md`. (Practice
logging + on-course rounds landed in Stage 6; Rewards landed in
Stage 7; the Most Improved leaderboard landed in Stage 8; the
pupil-tier upgrade checkout landed in Stage 9.) Video tools are
tier-gated since Stage 9 — drawing / slow-mo / side-by-side are
Paid features, Free pupils watch the video and read feedback.
Server-side video transcoding is not built (see above) —
compression is in-browser
only.

## What Stage 4 does NOT build (Stage 5+)

Video annotation (drawing / slow-mo / side-by-side), practice
logging + on-course rounds, Most Improved leaderboard,
pupil-tier upgrade checkout (£12/month — the tier itself is still not
charged; lesson packages are separate), or a custom domain. See
`STAGE-PLAN.md`. (Video compression on upload landed in Stage 5 as
in-browser compression — see above; true server-side transcoding
is still not built. Rewards landed in Stage 7.) Chat has no
attachments, no group threads and no push notifications — one
private thread per coach–pupil pair, in-app only.

## Stage 4 — what you need to do to go live (~5 min, £0)

Stages 1–3 are already live; Stage 4 only needs its SQL, then a
push (auto-deploy does the rest):

### 1. Run the Stage 4 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage4.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage3.sql`. It creates the
`messages` table (RLS + grants to anon / authenticated /
service_role) and adds `read_at` plus the two new kinds to the
`notifications` table. It is safe to re-run (`if not exists`
throughout; the notifications kind constraint is dropped and
re-added).

### 2. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 — check
**Deployments** for the latest commit saying **Ready** (about a
minute). No Deploy Hook needed; if a push ever fails to deploy,
the hook in **Settings → Git → Deploy Hooks** is the fallback.

### 3. Smoke-test on the live site (~3 min)

1. Sign in as coach → dashboard shows new **Messages** and
   **Inbox** tiles. Open Messages, pick the test pupil, send a
   message → it appears in the thread.
2. Sign in as the pupil → dashboard **Messages** tile shows an
   unread badge (1). Open Messages → the coach's message is there,
   the badge clears. Reply → the coach's Messages tile now shows
   the unread badge.
3. As coach, leave feedback on a swing and assign a drill → the
   pupil's **Inbox** shows "Feedback on your swing is ready" and
   "New drill for this week", both unread; mark one read, then
   mark all read.
4. If Resend keys are set in Vercel, the feedback/drill
   notifications also arrive by email; without them the rows say
   "email not set up" and everything still works in-app.

## What Stage 3 does NOT build (Stage 4+)

Coach–pupil messaging + notifications inbox, video annotation
(drawing / slow-mo / side-by-side), practice logging + on-course
rounds, Most Improved leaderboard, pupil-tier upgrade
checkout (£12/month — the tier itself is still not charged; lesson
packages above are separate), or a custom domain. See
`STAGE-PLAN.md`. (Video compression on upload landed in Stage 5 as
in-browser compression; true server-side transcoding is still not
built. Rewards landed in Stage 7.)

## Stage 3 — what you need to do to go live (~15 min, £0)

The code is built and verified locally but NOT pushed and NOT live.
Do these in order:

### 1. Run the Stage 3 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage3.sql` in this folder, and click
**Run**. Run it AFTER `supabase/schema-stage2.sql` (Stage 2 must
already be in place — Stage 3 references `public.profiles` from
Stage 1 and nothing from Stage 2, but the app expects both). It creates:

- Tables: `coach_pricing`, `lesson_packages`, `package_credits`,
  `coach_availability`, `blocked_slots`, `bookings`, `payments`,
  `notifications` — with Row Level Security and grants to `anon` /
  `authenticated` (the grants are in the file — without them the app
  gets "permission denied for table ...", as Stage 1 proved).
- The 3 default packages (Single Lesson £45, 5-Lesson Block £199,
  Monthly Coaching £99) as shared templates.

It is safe to re-run: tables use `if not exists`, the package seed
only inserts when no shared package with that name exists yet.

### 2. Add Stripe test keys in Vercel (~5 min, £0 — test mode only)

1. Go to <https://dashboard.stripe.com> → make sure **Test mode**
   is on (toggle top-right) → **Developers → API keys** → copy the
   **Secret key** (`sk_test_...`) and **Publishable key** (`pk_test_...`).
   Never use a live key (`sk_live_...`) — Stage 3 is test mode only.
2. **Developers → Webhooks → Add endpoint** → URL:
   `https://the-performance-portal.vercel.app/api/stripe/webhook` →
   **Select events** → tick `checkout.session.completed` only →
   **Add endpoint** → copy the **Signing secret** (`whsec_...`)
   (click "Reveal" on the endpoint page).
   **Stripe Connect (lesson money goes to the coach):** the same
   endpoint must also receive events from connected accounts, or a
   pupil's Connect payment completes at Stripe but the webhook
   never fires and no credits are granted. On the endpoint's page,
   enable **"Listen to events on Connected accounts"** (or, when
   creating the endpoint, tick the Connect option). Also switch on
   **Connect** itself first: Stripe Dashboard (test mode) →
   **Connect → Get started**. Until Connect is on, a coach tapping
   "Connect Stripe" in Settings gets a plain-English error saying
   so — nothing is charged.
   Run `supabase/schema-stripe-connect.sql` in the Supabase SQL
   Editor (adds `profiles.stripe_account_id` and
   `payments.stripe_account_id`). Each coach — including the
   founder — must then complete Stripe's Express onboarding once
   in Coach Settings → Card payments before pupils can pay them
   by card; until then buying shows "Your coach hasn't set up
   card payments yet" and takes no payment.
3. In **Vercel → Project → Settings → Environment Variables** add:
   `STRIPE_SECRET_KEY` = the `sk_test_...` key,
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` = the `pk_test_...` key,
   `STRIPE_WEBHOOK_SECRET` = the `whsec_...` secret of the
   Connected-accounts webhook endpoint ("Performance Portal
   webhook" — coach lesson payments), and
   `STRIPE_WEBHOOK_SECRET_PLATFORM` = the `whsec_...` secret of
   the platform-account webhook endpoint ("fascinating-inspiration"
   — tier subscriptions). The two endpoints have different secrets
   because Stripe's "Your account" and "Connected accounts" scopes
   are mutually exclusive; the handler tries both.
   (Local testing: put the same three in `.env.local` — see
   `.env.example`.)
4. Without these keys, buying a package shows a plain-English
   "Stripe is not set up yet" message and nothing is charged;
   booking with credits you already have still works, and the coach
   can still record manual payments.

### 3. Optional: free Resend email + daily reminders (~5 min, £0)

- **Email:** create a free account at <https://resend.com> →
  **API Keys → Create API Key** → add `RESEND_API_KEY` in Vercel,
  and `EMAIL_FROM` as the sender (e.g. `TPP <hello@yourdomain.com>`,
  or Resend's onboarding address while testing). Without these,
  booking/payment emails are recorded as `not_configured` and only
  the in-app notification is created.
- **Lesson-tomorrow reminders:** pick any long random string as
  `REMINDER_SECRET` and add it in Vercel (Production). The daily
  cron is already in the app — `vercel.json` calls
  `GET /api/reminders` every day at 07:00 UTC (`0 7 * * *`;
  Vercel crons run on UTC, and the Hobby plan allows daily crons,
  so this one daily cron is within the limit). Vercel sends its
  own `Authorization: Bearer $CRON_SECRET` header with each cron
  call, and the route accepts that — `CRON_SECRET` is
  auto-provisioned by Vercel when a cron exists, so there is
  nothing to set for it and no secret in the URL or in any file.
  `REMINDER_SECRET` is still used when you call the URL by hand
  (`/api/reminders?secret=YOUR_SECRET`), which is also how to
  verify it: open that URL once, check the JSON
  (`lessonsFound` / `remindersSent` / `alreadySent`), and check
  the pupil's and coach's Inbox — and email, if Resend is set
  up. One reminder per booking: re-running the URL skips any
  booking that already has a lesson-reminder notification.

### 4. Push to GitHub — auto-deploy does the rest

Push `hosted/` to GitHub as usual. Vercel auto-deploys `main` by
itself since the GitHub link was reconnected on 2026-11-28 (before
that, auto-deploy was broken and a Deploy Hook was needed — the
hook in **Settings → Git → Deploy Hooks** is now only a fallback).
Check **Deployments** for the latest commit saying **Ready**.

### 5. Smoke-test on the live site (~3 min)

1. Sign in as coach → **Bookings** is on the dashboard. The 3
   seeded packages should list under Pricing & packages.
2. Sign up a pupil (or use an existing one), join with the coach's
   invite code, buy the Single Lesson package from **Bookings** with
   test card 4242 4242 4242 4242 (any future date, any CVC) → the
   pupil's credits should show "1 of 1 left" and a receipt like
   `TPP-1234-ABCDEF` should appear on both Bookings pages.
3. Pupil books a lesson (pick a day, pick a free slot) → it appears
   in Upcoming on both sides and uses the credit (0 left, low-credit
   flag shows). Cancel it → the credit comes back.
4. Coach → **Bookings** → block a slot, check it shows Blocked on
   the pupil's booking page, then unblock it.

## What Stage 2 does NOT build (Stage 3+)

Lesson booking + Stripe payments, coach–pupil messaging +
notifications, video annotation (drawing / slow-mo / side-by-side),
practice logging + on-course rounds, Most Improved
leaderboard, pupil-tier upgrade checkout, email notifications for
bookings/payments, or a custom domain. See `STAGE-PLAN.md`.
(Video compression on upload landed in Stage 5 as in-browser
compression; true server-side transcoding is still not built.
Rewards landed in Stage 7.)

## Stage 2 — what you need to do to go live (~10 min, £0)

If Stage 2 is not live yet, do this first — then follow the Stage 3
go-live steps above (Stage 3 SQL, Stripe test keys, push + Deploy Hook).

The code is built and verified locally but NOT pushed and NOT live.
Do these in order:

### 1. Run the Stage 2 SQL in Supabase (~2 min)

In Supabase, go to **SQL Editor → New query**, paste the whole
contents of `supabase/schema-stage2.sql` in this folder, and click
**Run**. It creates:

- Tables: `swings`, `drills`, `drill_assignments`, `combines`,
  `targets_goals` — with Row Level Security and grants to `anon` /
  `authenticated` (the grants are in the file — without them the app
  gets "permission denied for table ...", as Stage 1 proved).
- The private storage bucket `swing-videos` + its storage policies.
- The 9-drill seed library (5 basic drills marked ★).

It is safe to re-run: tables use `if not exists`, the drill seed uses
`on conflict (title) do nothing`, the bucket insert uses
`on conflict (id) do nothing`. If the SQL Editor warns about
"destructive operations", that is only because the file drops no
tables — it only creates; tap **Run query**.

If you prefer to create the bucket in the dashboard instead:
**Storage → New bucket → name `swing-videos`, Private** — then run
only the four `create policy ... on storage.objects` statements from
the SQL file.

### 2. Push to GitHub, then trigger a Vercel Deploy Hook (~5 min)

Vercel auto-deploy is broken (no webhooks on the repo), so pushing
alone does nothing. After the push, open the Deploy Hook URL in
**Vercel → Project → Settings → Git → Deploy Hooks** (create a fresh
one if the old hook id returns `not_found` — that happened
2026-11-27). It returns a `PENDING` job; the deployment then appears
in **Deployments** — check the top entry is the latest commit and
says **Ready**. A fresh hook deployment builds the latest `main`,
so it will not get stuck on an intermediate commit the way the
file-by-file push deployments did.

### 3. Smoke-test on the live site (~3 min)

1. Sign in as coach → **Swings**, **Drills**, **Combine** links are on
   the dashboard. Drills should list the 9 seeded drills.
2. Sign up a pupil (or use an existing one), join with the coach's
   invite code, upload a short swing video from **My swings** — it
   should appear in the coach's **Swings** inbox as awaiting feedback.
3. Coach leaves feedback → the pupil sees it on their swing.
4. Coach → **Combine** → pick the pupil → **Add a Combine test** →
   the panel shows the score, yardages and SG-style bars.

## What you need to do next — all free, about 30 minutes

### 1. Create a free Supabase project (~10 min, £0)

1. Go to <https://supabase.com> → **Start your project** → sign in
   (GitHub or email — your choice, no card needed).
2. **New project** → name it `the-performance-portal` → pick a
   database password (save it somewhere safe — you will need it only
   for direct database access, not for the app) → choose a region
   close to the UK (e.g. **London / EU West 2**) → **Create new project**.
   Wait for it to finish provisioning.
3. **Run the schema:** in Supabase, go to **SQL Editor → New query**,
   paste the whole contents of `supabase/schema.sql` in this folder,
   and click **Run**. It creates `profiles` and `invites`, Row Level
   Security, and the auto-profile trigger. It creates **no** feature tables.
4. **Turn on email confirmation** (recommended): **Authentication →
   Providers → Email** — leave **Confirm email** on. Pupils/coaches
   get a confirmation link before they can sign in.
5. **Copy the API keys:** **Project Settings → API** → copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (secret —
     server only, never share it in chat or commit it)

   Give the keys to Muse **via the Secure Vault flow** (the parent
   agent will ask for them that way) — **do not paste them in chat**.

### 2. Run it locally to test (£0, ~5 min)

```bash
cd hosted
cp .env.example .env.local   # then fill in the three Supabase values
npm install
npm run dev                  # open http://localhost:3000
```

Test: sign up as a coach, create an invite code, sign up as a pupil
in a private/incognito window, join with the code, check the pupil
appears on the coach dashboard. If anything fails, the error on the
page is the Supabase error — check the keys first.

### 3. Deploy free on Vercel (£0, ~10 min) — only when you want it live

1. Push this `hosted/` folder to a GitHub repo (private is fine).
   Vercel needs a repo to deploy from — it does not deploy from Muse directly.
2. Go to <https://vercel.com> → sign up free → **Add New → Project** →
   import the repo → set the **Root Directory** to `hosted/` →
   **Framework: Next.js**.
3. Add the same three environment variables from step 1 in
   **Vercel → Project → Settings → Environment Variables**:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` — plus `NEXT_PUBLIC_APP_URL` set to
   your Vercel URL (e.g. `https://the-performance-portal.vercel.app`).
4. **Deploy.** You get a free live URL — no domain purchase needed.
5. In Supabase, add the Vercel URL to **Authentication → URL
   Configuration → Redirect URLs** (and Site URL), so email
   confirmation links point at the live site, not localhost.

**Domain — deferred, as requested.** Buy it later (~£10–15/year, e.g.
`theperformanceportal.co.uk` from Namecheap / GoDaddy / Cloudflare),
then in Vercel **Settings → Domains** add it and follow the DNS
instructions. Nothing in the code changes.

### 4. Flag the founders as free forever (~2 min, after they sign up)

After Callum and Richard Law have signed up as coaches on the live
site, run this in Supabase **SQL Editor** (replace with their real
sign-up emails):

```sql
update public.profiles set is_founder = true
where email in ('callum-real-email@example.com', 'richard-real-email@example.com')
  and role = 'coach';
```

Founders are then free forever — the app checks `is_founder` before
any billing logic, and there is no billing in Stage 1 / beta anyway.

## Costs — Stage 3

| Item | Cost now |
|---|---|
| Supabase free tier (500 MB DB, 1 GB storage, 50k logins/mo) | £0 |
| Vercel free tier (hosting, free `.vercel.app` URL) | £0 |
| Stripe | £0 — test mode only in Stage 3, no live keys, no real charges |
| Resend (email, optional) | £0 — free tier (3,000 emails/month) |
| Domain | £0 — deferred, ~£10–15/year later |
| **Total** | **£0/month** |

Free-tier limits to watch: Supabase free storage is 1 GB total — that
is why video is capped at 30 s / 25 MB and tidied after 6 months in
Stage 2. Supabase Pro ($25/mo, 100 GB) and Vercel Pro ($20/mo) are
only needed once you have many pupils / videos.

## Decisions still needed from the user

1. **Supabase + Vercel accounts** — create them yourself (step 1/3
   above). Muse cannot create external accounts for you.
2. **Keys via Secure Vault** — provide the three Supabase keys that
   way when you want Muse to wire up `.env.local` / Vercel for you.
3. **Go-live approval** — say the word before any public deployment.
   Nothing in Stage 1 deploys itself.
4. **Founder emails** — the real sign-up emails for Callum and
   Richard, for the `is_founder` flag in step 4.
5. **Pupil sign-up: invite-only or open?** Stage 1 is invite-only in
   practice (pupils need a coach code to be linked), but anyone can
   create a pupil account. Say if you want sign-up closed to invite
   codes only in Stage 2.
6. **Paid pupil price** — set at £12/month in `src/lib/pricing.ts`.
   Confirm it stays £12, or change it to £10 or £15 before Stage 9
   Stripe work (the £12 tier checkout — the lesson-package payments
   in Stage 3 are separate).
7. **Domain name** — deferred, but tell Muse the name when you want
   it bought (not before).

## Files

```
hosted/
├── README.md                  # this file — setup, costs, decisions
├── STAGE-PLAN.md              # Stage 2+ order, time + token estimates
├── package.json               # Next 14, React 18, Supabase, Tailwind
├── .env.example               # keys to fill in (never commit .env.local)
├── supabase/schema.sql        # Stage 1: profiles + invites + RLS + founder seed
├── supabase/schema-stage2.sql # Stage 2: swings, drills, assignments,
│                              #   combines, targets_goals, swing-videos
│                              #   bucket + seed drills (run in SQL Editor)
├── supabase/schema-stage3.sql # Stage 3: coach_pricing, lesson_packages,
│                              #   package_credits, coach_availability,
│                              #   blocked_slots, bookings, payments,
│                              #   notifications + 3 default packages
│                              #   (run in SQL Editor, AFTER Stage 2)
├── supabase/schema-stage4.sql # Stage 4: messages table + notifications
│                              #   read_at + 2 new kinds
├── supabase/schema-stage6.sql # Stage 6: practice_logs + rounds
│                              #   (run in SQL Editor, AFTER Stage 2)
├── supabase/schema-stage7.sql # Stage 7: rewards + referrals +
│                              #   profiles.referral_code + 2 new
│                              #   notification kinds
│                              #   (run in SQL Editor, AFTER Stage 2)
├── supabase/schema-stage8.sql # Stage 8: leaderboard_awards
│                              #   (run in SQL Editor, AFTER Stage 2
│                              #   and Stage 7)
├── supabase/schema-stage9.sql # Stage 9: pupil_subscriptions +
│                              #   swings.kind + profiles.paid_gifted +
│                              #   2 new notification kinds
│                              #   (run in SQL Editor, AFTER Stage 2,
│                              #   Stage 7 and Stage 8)
├── src/app/page.tsx           # landing / role redirect (force-dynamic)
├── src/app/(auth)/sign-up/    # coach/pupil sign-up (email + password)
├── src/app/(auth)/sign-in/    # sign-in
├── src/app/auth/callback/     # email-confirmation callback
├── src/app/coach/             # dashboard + invite code
├── src/app/coach/swings/      # Stage 2: coach swing inbox + feedback
├── src/app/coach/drills/      # Stage 2: drill library + assign
├── src/app/coach/combine/     # Stage 2: Combine tests + Targets & Goals
├── src/app/coach/bookings/    # Stage 3: book for pupils, availability,
│                              #   pricing, packages, receipts
├── src/app/coach/practice/    # Stage 6: pupil practice logs + rounds
├── src/app/coach/rewards/     # Stage 7: approve vouchers, confirm
│                              #   referrals, close-to-earning list
├── src/app/coach/leaderboard/ # Stage 8: Most Improved board +
│                              #   confirm winner
├── src/app/pupil/leaderboard/ # Stage 8: own coach's Most Improved board
├── src/app/pupil/rewards/     # Stage 7: vouchers, referral code,
│                              #   progress to the next reward
├── src/app/pupil/             # pupil dashboard + plan
├── src/app/pupil/plan/        # Stage 9: Your plan — upgrade (Stripe
│                              #   test), subscription status, cancel
├── src/app/pupil/swings/      # Stage 2: upload swings + feedback
├── src/app/pupil/drills/      # Stage 2: assigned drills + tick-off
├── src/app/pupil/combine/     # Stage 2: own Combine + goals
├── src/app/pupil/practice/    # Stage 6: log practice + rounds
├── src/app/pupil/rewards/     # Stage 7: vouchers, referral code,
│                              #   progress to the next reward
├── src/app/pupil/bookings/    # Stage 3: book lessons, credits, buy
│                              #   packages (Stripe test), receipts
├── src/app/api/stripe/webhook/ # Stage 3: Stripe webhook (test mode,
│                              #   signature-verified, idempotent)
├── src/app/api/reminders/     # Stage 3: lesson-tomorrow reminders
│                              #   (guarded by REMINDER_SECRET)
├── src/app/actions.ts         # sign-out, create invite, join coach
├── src/app/actions-stage2.ts  # Stage 2: swings, drills, Combine, goals
├── src/app/actions-stage3.ts  # Stage 3: booking, availability, pricing,
│                              #   Stripe Checkout, manual payments
├── src/app/actions-stage5.ts  # Stage 5: saveAnnotation (coach drawing)
├── src/app/actions-stage6.ts  # Stage 6: logPractice, logRound,
│                              #   deletePracticeLog, deleteRound
├── src/app/actions-stage7.ts  # Stage 7: approveReward,
│                              #   markRewardUsed, getOrCreateReferralCode,
│                              #   recordReferral, confirmReferral
├── src/app/actions-stage8.ts  # Stage 8: confirmLeaderboardWinner
├── src/app/actions-stage9.ts  # Stage 9: buyTierSubscription,
│                              #   cancelTierSubscription, giftPaid,
│                              #   revokeGift, getPlanView
├── src/app/reward-card.tsx    # Stage 7: voucher card (shared,
│                              #   coach + pupil)
├── src/app/leaderboard-board.tsx  # Stage 8: Most Improved board
│                              #   (shared, coach + pupil)
├── src/app/referral-code-copy.tsx  # Stage 7: copy referral code
├── src/app/record-referral-form.tsx  # Stage 7: record a referral
│                              #   by name
├── src/app/practice-log-form.tsx  # Stage 6: log-a-session form
├── src/app/round-form.tsx     # Stage 6: add-a-round form (9/18 holes)
├── src/app/practice-history.tsx  # Stage 6: streak + history
├── src/app/rounds-panel.tsx   # Stage 6: averages + round history
├── src/app/booking-ui.tsx     # Stage 3: day picker + booking lists
├── src/app/swing-player.tsx   # Stage 5: video player — slow-mo, scrub,
│                              #   drawing canvas, side-by-side comparison
├── src/app/combine-panel.tsx  # Stage 2: Combine display (shared)
├── src/app/combine-import-form.tsx  # Stage 2: paste-a-Trackman-link import (coach + pupil)
├── src/app/combine-csv-form.tsx  # Stage 2: TPS CSV upload import (coach + pupil)
├── src/app/swing-card.tsx     # Stage 2: swing + video + feedback (shared)
├── src/lib/annotation.ts      # Stage 5: annotation types, parsing, validation
├── src/lib/booking.ts         # Stage 3: slots, 14-day picker, receipts
├── src/lib/stripe.ts          # Stage 3: Stripe client (test mode only)
├── src/lib/tiers.ts           # Stage 9: tier rules — check-in count,
│                              #   per-feature gates, subscription sync
│                              #   (incl. the gifted guard)
├── src/lib/email.ts           # Stage 3: Resend email sender (optional)
├── src/lib/notify.ts          # Stage 3: notifications + low-credit flags
├── src/lib/payments.ts        # Stage 3: payment + credits issuing (shared
│                              #   by webhook + manual payments)
├── src/lib/combine.ts         # Stage 2: yardages, SG-style helpers
├── src/lib/practice.ts        # Stage 6: streak, SG putting
│                              #   benchmark, round averages
├── src/lib/leaderboard.ts     # Stage 8: boardForMonth, eligible
│                              #   winner, month helpers, safe reads
├── src/lib/rewards.ts         # Stage 7: goal/coffee/referral
│                              #   rules, voucher + referral codes,
│                              #   trigger-key dedupe, safe reads
├── src/lib/trackman.ts         # Stage 2: Trackman report-link feed (getreport) + parser
├── src/lib/trackmanCsv.ts      # Stage 2: TPS Shot Analysis CSV parser
├── src/lib/stage2.ts          # Stage 2: session/scope helpers
├── src/lib/video.ts           # Stage 2: 30s/25MB limits (client-safe);
│                              #   Stage 5: in-browser compression
├── src/lib/pricing.ts         # £12/mo, founders free, video limits
├── src/lib/pricing.ts         # £12/mo, founders free, video limits
├── src/lib/supabase/          # browser + server clients
└── src/middleware.ts          # Supabase session refresh
```

<!-- redeploy trigger 20:56 -->

## Lesson Notes (new in this folder)

After a lesson, the coach writes a short debrief the pupil can
re-read — "What we worked on" and "What to practise". One note per
booking; saving again edits the same note.

- New table `lesson_notes` (one row per booking, UNIQUE booking_id)
  + new `lesson_note` notification kind for the pupil — see
  `supabase/schema-lesson-notes.sql` (run it in Supabase > SQL
  Editor after `schema-stage3.sql`; no other SQL needed, no new
  env vars).
- `src/app/actions-lesson-notes.ts` — `saveLessonNote`, coach-only,
  scoped to the coach's own pupil and booking. Accepts a completed
  booking or a past booking that was never marked done; refuses
  future or cancelled lessons. Returns `{ok, error}` result
  objects, 10 s DB timeout (Stage 11 pattern). The pupil
  notification is best-effort and never breaks the save.
- Coach: the debrief form appears under each completed/past lesson
  on `/coach/bookings`, prefilled when a note exists, with the
  shared SavedNote confirmation. Pupil: the note shows read-only
  under the lesson on `/pupil/bookings` (pupils never edit notes).

## Coach Settings (new in this folder)

One page for everything a coach used to hunt for across Bookings
and the dashboard — `/coach/settings`, linked from the Settings
tile on the coach dashboard. Lessons are 60 minutes, starting on
the hour; there is deliberately no lesson-length choice (a
30-minute option would complicate the credit, slot-grid and
booking logic it is baked into).

- **Hourly diary, 08:00–19:00** — 12 hourly starts (last lesson
  ends 20:00), replacing the old 7-slot set (09:00, 10:30, 12:00,
  13:30, 15:00, 16:30, 18:00). Only 09:00, 12:00, 15:00 and 18:00
  are on by default; the 8 new hours start off until the coach
  switches them on (Diary hours on Settings, or Weekly
  availability on `/coach/bookings`). A slot with no availability
  row is offered only if it is one of those four — enforced in
  `bookLesson` as well as on both booking pages, so a new hour
  can never be booked before the coach turns it on.
  `src/lib/booking.ts` holds `SLOT_TIMES` (the 12 starts),
  `DEFAULT_ON_SLOTS` and `slotOnByDefault()`.
- **SQL** — `supabase/schema-settings.sql`, run in Supabase > SQL
  Editor AFTER `supabase/schema-stage3.sql` and AFTER
  `supabase/schema-lesson-notes.sql`. It widens the slot-time
  CHECK constraints on `coach_availability`, `blocked_slots` and
  `bookings` to the union of the 12 hourly times and the old 7
  (15 values — existing bookings at 10:30 etc. still validate),
  seeds `is_on=false` rows for the 8 new slots × 7 weekdays for
  every existing coach, adds `club`, `bio` and the three
  `email_notify_*` columns to `profiles` (plus `home_club`,
  `handedness`, `about`, `years_playing` for the pupil-profile
  page, which uses those exact column names), and allows
  `'muted'` as a `notifications` email_status. No new tables, so
  no new grants. Safe to re-run. The Settings page renders before
  this SQL is run (error-tolerant reads, prefs default to on);
  saving a profile or a pref before then returns the database
  error instead of crashing.
- **Diary hours + block custom slots** — per-weekday toggles for
  the 12 slots and the block/unblock forms, reusing the Stage 3
  actions (`saveAvailability`, `blockSlot`, `unblockSlot`).
- **Prices & packages** — single-lesson price, Hide/Show on the
  coach's own packages, add-package form, and an edit form for
  each own package (prefilled name, price, lessons, duration,
  blurb, what's included), all reusing the Stage 3 actions.
  Shared templates show read-only.
- **Pupils** — linked pupils with tier (Free/Paid) and usable
  lesson credits, a "View profile" link to
  `/coach/pupil/[id]`, and a Remove button that unlinks the pupil
  (`coach_id` → null) and keeps all of their history — nothing
  is deleted.
- **Invite code** — shown big, as on the dashboard; the create
  form appears when the coach has none yet.
- **Notifications** — three checkboxes (bookings, payments,
  reminders) controlling only the email copy. In-app
  notifications always arrive. When a pref is off,
  `src/lib/notify.ts` skips the email, records email_status
  `'muted'` and logs it. Pupil recipients are unaffected, and
  other coach notification kinds email as before. If the pref
  columns don't exist yet the read fails soft and email goes out
  as before.
- **Public profile** — display name, club, short bio (max 500
  characters), saved by `savePublicProfile` in
  `src/app/actions-settings.ts` (with `saveNotificationPrefs`
  and `removePupil`; all coach-only, all returning
  `{ok, error}`).
- **Platform-wide, not editable here** — the pupil Paid tier is
  £12/month for every coach (from `src/lib/pricing.ts`), and
  lesson payments go through the platform Stripe account (no
  per-coach Stripe Connect).
- **Collapsible sections** — the 9 sections (Diary hours, Block
  custom slots, Prices & packages, Rewards, Your pupils, Invite
  code, Notifications, Public profile, About this platform) are
  each a tap-to-open dropdown (`src/app/settings-section.tsx`, a
  client component; the page stays a Server Component and all
  forms keep working). Diary hours is open by default, the other
  8 start collapsed, and toggles are independent.

### Coach Settings — what you need to do to go live (~2 min, £0)

1. Run `supabase/schema-settings.sql` in Supabase (SQL Editor →
   New query, paste, Run) AFTER `schema-stage3.sql` and AFTER
   `schema-lesson-notes.sql`. It is safe to re-run.
2. Push to GitHub — Vercel auto-deploys `main` by itself.
3. Smoke-test: sign in as coach → **Settings** → switch on 8:00am
   for Monday → the pupil's booking page offers Monday 8:00am;
   switch it off again → it shows "Not offered". Switch off the
   booking emails, book a lesson as the pupil, and check the
   coach's Inbox row says the email was muted. Remove a test
   pupil and check their history is still there and they can
   join again with a code.
