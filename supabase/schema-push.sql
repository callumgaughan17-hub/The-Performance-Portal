-- Web push subscriptions (2026-12-03).
--
-- push_subscriptions: one row per device/browser a user has turned
-- push notifications on for. The browser's PushSubscription
-- (endpoint + keys) is stored here; the server sends pushes with
-- the web-push library and the VAPID keys (VAPID_PRIVATE_KEY and
-- NEXT_PUBLIC_VAPID_PUBLIC_KEY in Vercel env vars).
--
-- RLS: a signed-in user can only see, add, change or remove their
-- OWN rows (user_id = (select auth.uid())). The server send path uses the
-- service-role client, which bypasses RLS. Nothing here is ever
-- readable by another user.
--
-- Re-running this file is safe (create table if not exists, create
-- policy fails if the policy already exists — drop it first if
-- re-running).

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy "push_subscriptions: user reads own subscriptions"
  on public.push_subscriptions for select
  using ((select auth.uid()) = user_id);

create policy "push_subscriptions: user adds own subscription"
  on public.push_subscriptions for insert
  with check ((select auth.uid()) = user_id);

create policy "push_subscriptions: user updates own subscription"
  on public.push_subscriptions for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "push_subscriptions: user removes own subscription"
  on public.push_subscriptions for delete
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- The server send path reads (and prunes) subscriptions with the
-- service-role client, which bypasses RLS but still needs the
-- table GRANT: without it every send fails with "permission
-- denied for table push_subscriptions" before it ever contacts a
-- push service (found in the Vercel logs 2026-12-05 — no push had
-- ever been delivered). Grant it the same access.
grant select, insert, update, delete on public.push_subscriptions to service_role;
