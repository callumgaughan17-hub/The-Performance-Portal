# Video compression — why there is no Edge Function here (Stage 5)

## Short version

Server-side video transcoding is **not** built in Stage 5, because a
Supabase Edge Function cannot do it: Edge Functions run on Deno
Deploy, which has no ffmpeg binary and no way to install one. There
is deliberately no `index.ts` in this folder — shipping a function
that cannot transcode would be faking the feature.

What Stage 5 does instead (and it is real, not a placeholder):

1. **Best-effort compression in the browser, before upload** —
   `compressVideoFile()` in `src/lib/video.ts` (ported from the Muse
   prototype). It re-encodes the clip at up to 854 px wide and
   1.2 Mbps (WebM/VP9, falling back to VP8 / plain WebM) using
   canvas.captureStream + MediaRecorder, and only uses the result
   when it is actually smaller than the original. If the device
   cannot compress, the original file uploads instead — never a
   broken upload. It runs in real time (a 30-second clip takes up
   to ~30 seconds to re-encode), and the upload form says so while
   it runs.
2. **Server-side size verification** — `recordSwing()` in
   `src/app/actions-stage2.ts` reads the uploaded object's real size
   from Storage metadata and refuses (and deletes) anything over
   25 MB, so the cap no longer relies on the client telling the
   truth. Duration still cannot be verified server-side without
   transcoding (Storage metadata carries no duration); a client that
   lies about seconds is bounded by the 25 MB cap.

## If true server-side transcoding is wanted later

Two realistic routes (both need accounts/setup outside this repo —
neither was done in Stage 5, and neither is free of moving parts):

### Option A — a small ffmpeg service (cheapest, most work)

- Run a tiny Docker service with ffmpeg (e.g. Fly.io free tier, or
  any VPS) that exposes one endpoint: given a Supabase Storage
  path, download the video, transcode to 720p H.264/AAC, upload the
  result back to the same bucket (replacing the original or writing
  a `-720p` copy), then update the swing row.
- Trigger it from a Supabase Storage webhook (Database Webhook on
  `storage.objects` insert for bucket `swing-videos`) or from the
  app's `recordSwing` action with a `fetch()` call.
- Needs: a host account, a shared secret so only Supabase/the app
  can call it, and the service-role key on the service (server-side
  only, never in the app).

### Option B — a hosted transcoding API (least work, costs money)

- Mux, Cloudinary, or similar: upload the original to them (or let
  them pull it from Storage), they transcode and host the playback
  URL. The app would then store their playback URL instead of a
  Supabase signed URL.
- Needs: an account with the provider, API keys in Vercel env vars,
  and a change to how videos are played back. Free tiers exist but
  video minutes are metered — check the pricing before promising
  "free".

## Deploying an Edge Function at all (for a future stage)

For reference, if a later stage ever does need a real Edge Function
(for something Deno *can* do — e.g. a webhook receiver that calls
Option A's service, or image thumbnailing with a pure-JS library):

1. Install the Supabase CLI (`brew install supabase` / `npm i -g
   supabase`) — it is **not** installed in this build environment.
2. `supabase login` — needs a Supabase **access token** (Dashboard →
   Account → Access Tokens). No token exists in this environment;
   whoever deploys must create one — never paste it in chat, and
   never commit it.
3. `supabase link --project-ref <project-ref>` (the ref for this
   project is in the Supabase dashboard URL).
4. `supabase functions deploy <name>` then set any secrets with
   `supabase secrets set KEY=value`.

None of those steps was run for Stage 5, and no Edge Function was
deployed. The 30s / 25MB cap, the in-browser compression, the
server-side size check and the 6-month tidy-up are the storage
limits as they stand.
