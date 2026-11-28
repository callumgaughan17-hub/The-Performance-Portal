# The Performance Portal (TPP) — Hosted, Stage 4

**Stage 4 = messaging + notifications, still free to start (£0).**
Stage 1 (real email + password sign-up/sign-in, roles, invite codes,
founders free forever, beta pupils free) plus Stage 2 (swing video
upload + coach feedback, drill library + assignments, Trackman Combine
upload/entry + Targets & Goals with a Strokes Gained-style view) plus
Stage 3 (lesson booking, package credits, Stripe Checkout in test mode
only, receipts, booking/payment email notifications) plus:
coach–pupil chat (one private thread per pupil), an Inbox for every
notification, unread badges on the dashboards, and email reminders
(lesson tomorrow, feedback ready, drill due) via the optional free
Resend setup.

> Stage 4 code is built and verified locally (`npm run build` passes).
> Stages 1–3 are live at https://the-performance-portal.vercel.app.
> Vercel auto-deploy works again since the GitHub link was
> disconnected and reconnected on 2026-11-28 — pushing to GitHub
> deploys by itself, no Deploy Hook needed (the hook is still there
> as a fallback if auto-deploy ever stalls).

## What Stage 1 builds

- **Next.js 14 (App Router, TypeScript, Tailwind)** — Masters green
  (`#006747`) + pink azalea (`#e989a6`), mobile-first, matching the TPP
  logo and the Muse prototype.
- **Supabase Auth** — email + password sign-up and sign-in, email
  confirmation, session handling via `@supabase/ssr` + middleware.
- **Roles** — `coach` or `pupil`, stored in `public.profiles`
  (`id = auth.users.id`, created automatically on sign-up).
- **Coach dashboard** (`/coach`) — founder badge, invite-code creation,
  pupil list with Free/Paid tier chips, sign-out.
- **Pupil dashboard** (`/pupil`) — coach, plan (Free vs Paid £12/mo),
  join-coach prompt if unlinked, sign-out.
- **Invite flow** (`/join?code=TPP-XXXXXX`) — pupil enters a coach's
  code, is linked to that coach only, and only ever sees that coach.
- **Pricing config** — `src/lib/pricing.ts` is the single source of
  truth. Paid pupil tier is £12/month (pupil pays). **Stripe is NOT
  wired in Stage 1** — test mode only in Stage 3, for lesson packages
  (the £12/month tier checkout itself lands in Stage 9), so no real
  money moves.
- **Video storage limits (designed, not yet enforced)** — 30 seconds /
  25 MB cap, compression on upload, 6-month tidy-up keeping the latest
  swing / annotated swing / feedback videos. Enforcement lands with the
  video feature in Stage 2; the limits are already in `pricing.ts`.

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
  (day chips), 60-minute slots at 09:00, 10:30, 12:00, 13:30, 15:00,
  16:30, 18:00 (same as the Muse prototype). Taken slots show as
  Booked; blocked or not-offered slots are greyed out. Booking uses
  1 package credit; cancelling returns the credit; the coach can
  mark a lesson Done. Upcoming + history lists, optional lesson-focus
  note. A partial unique index on `bookings` (coach, date, time,
  status = 'booked') makes double-booking impossible even if two
  people book the same slot at the same instant.
- **Availability** (coach, on `/coach/bookings`) — weekly availability
  per weekday × slot (all 7 slots on by default — a new coach needs
  no setup), plus one-off blocked slots (away, holiday) with a reason.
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
  route (`GET /api/reminders?secret=...`, guarded by
  `REMINDER_SECRET`) finds tomorrow's booked lessons and reminds
  pupil + coach once each — run it from a free Vercel Cron (daily)
  or open the URL by hand; no cron is set up in the app.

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

## What Stage 4 does NOT build (Stage 5+)

Video annotation (drawing / slow-mo / side-by-side), practice
logging + on-course rounds, Rewards, Most Improved leaderboard,
pupil-tier upgrade checkout (£12/month — the tier itself is still not
charged; lesson packages are separate), or a custom domain. See
`STAGE-PLAN.md`. Video compression on upload is also NOT built:
the 30s / 25MB limits are enforced, but true transcoding needs a
Supabase Edge Function (ffmpeg) — a Stage 5 job. Chat has no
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
rounds, Rewards, Most Improved leaderboard, pupil-tier upgrade
checkout (£12/month — the tier itself is still not charged; lesson
packages above are separate), or a custom domain. See
`STAGE-PLAN.md`. Video compression on upload is also NOT built:
the 30s / 25MB limits are enforced, but true transcoding needs a
Supabase Edge Function (ffmpeg) — a Stage 5 job.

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
3. In **Vercel → Project → Settings → Environment Variables** add:
   `STRIPE_SECRET_KEY` = the `sk_test_...` key,
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` = the `pk_test_...` key,
   `STRIPE_WEBHOOK_SECRET` = the `whsec_...` secret.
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
  `REMINDER_SECRET` and add it in Vercel. Then in
  **Vercel → Project → Settings → Cron Jobs** add a daily cron
  (Hobby plan allows daily): schedule `0 18 * * *` (18:00 UTC),
  URL `/api/reminders?secret=YOUR_SECRET`. Or open that URL by hand
  each evening — no cron is set up by the app.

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
practice logging + on-course rounds, Rewards, Most Improved
leaderboard, pupil-tier upgrade checkout, email notifications for
bookings/payments, or a custom domain. See `STAGE-PLAN.md`.
Video compression on upload is also NOT built: the 30s / 25MB limits
are enforced, but true transcoding needs a Supabase Edge Function
(ffmpeg) — a Stage 5 job.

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
├── src/app/pupil/             # pupil dashboard + plan
├── src/app/pupil/swings/      # Stage 2: upload swings + feedback
├── src/app/pupil/drills/      # Stage 2: assigned drills + tick-off
├── src/app/pupil/combine/     # Stage 2: own Combine + goals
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
├── src/app/booking-ui.tsx     # Stage 3: day picker + booking lists
├── src/app/combine-panel.tsx  # Stage 2: Combine display (shared)
├── src/app/combine-import-form.tsx  # Stage 2: paste-a-Trackman-link import (coach + pupil)
├── src/app/combine-csv-form.tsx  # Stage 2: TPS CSV upload import (coach + pupil)
├── src/app/swing-card.tsx     # Stage 2: swing + video + feedback (shared)
├── src/lib/booking.ts         # Stage 3: slots, 14-day picker, receipts
├── src/lib/stripe.ts          # Stage 3: Stripe client (test mode only)
├── src/lib/email.ts           # Stage 3: Resend email sender (optional)
├── src/lib/notify.ts          # Stage 3: notifications + low-credit flags
├── src/lib/payments.ts        # Stage 3: payment + credits issuing (shared
│                              #   by webhook + manual payments)
├── src/lib/combine.ts         # Stage 2: yardages, SG-style helpers
├── src/lib/trackman.ts         # Stage 2: Trackman report-link feed (getreport) + parser
├── src/lib/trackmanCsv.ts      # Stage 2: TPS Shot Analysis CSV parser
├── src/lib/stage2.ts          # Stage 2: session/scope helpers
├── src/lib/video.ts           # Stage 2: 30s/25MB limits (client-safe)
├── src/lib/pricing.ts         # £12/mo, founders free, video limits
├── src/lib/supabase/          # browser + server clients
└── src/middleware.ts          # Supabase session refresh
```

<!-- redeploy trigger 20:56 -->
