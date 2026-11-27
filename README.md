# The Performance Portal (TPP) — Hosted, Stage 1

**Stage 1 = foundation only, free to start (£0).**
Real email + password sign-up/sign-in for coaches and pupils, roles,
invite codes, founders free forever, beta pupils free.

> Nothing here has been deployed, no external account has been created,
> and no keys are in this repo. The user must do the three steps in
> **“What you need to do next”** below — each one is free.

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
  wired in Stage 1** — test mode only in Stage 2+, so no real money moves.
- **Video storage limits (designed, not yet enforced)** — 30 seconds /
  25 MB cap, compression on upload, 6-month tidy-up keeping the latest
  swing / annotated swing / feedback videos. Enforcement lands with the
  video feature in Stage 2; the limits are already in `pricing.ts`.

## What Stage 1 does NOT build (Stage 2+)

Swings / video upload and annotation, drill library, Trackman Combine
upload + Targets & Goals / strokes-gained, lesson booking + Stripe
payments, coach–pupil messaging + notifications, practice logging +
on-course rounds, Rewards, Most Improved leaderboard, pupil-tier
upgrade checkout, email notifications for bookings/payments, or a
custom domain. See `STAGE-PLAN.md` for the Stage 2 order and estimates.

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

## Costs — Stage 1

| Item | Cost now |
|---|---|
| Supabase free tier (500 MB DB, 1 GB storage, 50k logins/mo) | £0 |
| Vercel free tier (hosting, free `.vercel.app` URL) | £0 |
| Stripe | not used in Stage 1 — test mode only in Stage 2 |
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
   Confirm it stays £12, or change it to £10 or £15 before Stage 2
   Stripe work.
7. **Domain name** — deferred, but tell Muse the name when you want
   it bought (not before).

## Files

```
hosted/
├── README.md                  # this file — setup, costs, decisions
├── STAGE-PLAN.md              # Stage 2+ order, time + token estimates
├── package.json               # Next 14, React 18, Supabase, Tailwind
├── .env.example               # keys to fill in (never commit .env.local)
├── supabase/schema.sql        # profiles + invites + RLS + founder seed
├── src/app/page.tsx           # landing / role redirect
├── src/app/(auth)/sign-up/    # coach/pupil sign-up (email + password)
├── src/app/(auth)/sign-in/    # sign-in
├── src/app/auth/callback/     # email-confirmation callback
├── src/app/coach/             # coach dashboard + invite code
├── src/app/pupil/             # pupil dashboard + plan
├── src/app/join/              # pupil joins a coach with a code
├── src/app/actions.ts         # sign-out, create invite, join coach
├── src/lib/pricing.ts         # £12/mo, founders free, video limits
├── src/lib/supabase/          # browser + server clients
└── src/middleware.ts          # Supabase session refresh
```

<!-- redeploy trigger 20:56 -->
