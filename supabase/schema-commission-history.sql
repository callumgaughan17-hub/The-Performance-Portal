-- The Performance Portal — monthly commission history (2026-12-09).
-- Run this in Supabase > SQL Editor, BEFORE the commission-history
-- code is pushed (the owner page reads commission_months and the
-- sweep writes it — both break until this is in). The code is
-- written to tolerate the tables not existing yet (empty history,
-- snapshot skipped), so pushing first is safe too — but the
-- history stays empty until this runs.
--
-- What it creates:
--  * commission_months — one FROZEN row per coach per month:
--    month ('YYYY-MM'), coach_id, paying_pupil_count, and
--    commission_pence (£2 = 200p per paying pupil, the same rule
--    as the owner page's live snapshot). A row is written once,
--    on the 1st of the following month, by the daily trial sweep
--    (/api/trial-sweep) — later cancellations never rewrite it.
--    status is 'owed' until a founder marks the month paid:
--    paid_at / paid_by (the founder who marked it) and an
--    optional payment_reference (e.g. bank transfer ref) are
--    recorded then, so accounting can see what went out, to
--    whom, and when. 'Mark as unpaid' clears them again for
--    mistakes. notes is a free-text field for the founder.
--  * commission_month_pupils — one row per pupil who counted
--    towards a month's figure (month, coach_id, pupil_id, and
--    the pupil's name as it was at snapshot time), so any
--    month's figure can be audited back to the pupils in it.
--    Standalone pupils (no coach) are never recorded — the £2
--    stays with the company. Test accounts are never recorded.
--
-- Safe to re-run: both tables use `create table if not exists`,
-- unique constraints and indexes use `if not exists`, policies
-- are dropped before they are re-created.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- commission_months: one row per coach per month.
-- month: 'YYYY-MM' (check constraint keeps the format honest).
-- paying_pupil_count / commission_pence: the frozen snapshot —
--   commission_pence is always paying_pupil_count * 200.
-- status: 'owed' | 'paid'. paid_at / paid_by / payment_reference
--   are set by the founder-only "Mark as paid" action on /owner.
-- unique (month, coach_id): a month is snapshotted once — the
--   sweep's idempotency guard.
-- ---------------------------------------------------------------------------
create table if not exists public.commission_months (
  id bigint generated always as identity primary key,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  paying_pupil_count integer not null default 0 check (paying_pupil_count >= 0),
  commission_pence integer not null default 0 check (commission_pence >= 0),
  status text not null default 'owed' check (status in ('owed', 'paid')),
  paid_at timestamptz,
  paid_by uuid references public.profiles(id) on delete set null,
  payment_reference text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (month, coach_id)
);
create index if not exists commission_months_month_idx on public.commission_months (month);
create index if not exists commission_months_coach_idx on public.commission_months (coach_id);

-- ---------------------------------------------------------------------------
-- commission_month_pupils: the audit trail for a month's figure.
-- unique (month, coach_id, pupil_id): a pupil counts once per
-- month per coach.
-- ---------------------------------------------------------------------------
create table if not exists public.commission_month_pupils (
  id bigint generated always as identity primary key,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  pupil_name text,
  created_at timestamptz not null default now(),
  unique (month, coach_id, pupil_id)
);
create index if not exists commission_month_pupils_month_idx on public.commission_month_pupils (month, coach_id);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (same pattern as coach_subscriptions —
-- grants are mandatory: server actions use the service-role key
-- and it needs explicit grants too). All reads/writes go through
-- the app's server actions with the admin client; the only
-- client-side policy is a founders-only read, so a founder could
-- read their own ledger from the client if a view ever needed it.
-- No insert/update/delete policy for anon/authenticated — only the
-- service role writes, via the founder-only server actions.
-- ---------------------------------------------------------------------------
alter table public.commission_months enable row level security;
alter table public.commission_month_pupils enable row level security;

grant select, insert, update, delete on public.commission_months to anon, authenticated;
grant select, insert, update, delete on public.commission_month_pupils to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- Server actions use the service-role key — it needs explicit grants too.
grant select, insert, update, delete on public.commission_months to service_role;
grant select, insert, update, delete on public.commission_month_pupils to service_role;
grant usage, select on all sequences in schema public to service_role;

drop policy if exists "commission_months: founders read" on public.commission_months;
create policy "commission_months: founders read"
  on public.commission_months for select
  using (exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and is_founder = true
  ));

drop policy if exists "commission_month_pupils: founders read" on public.commission_month_pupils;
create policy "commission_month_pupils: founders read"
  on public.commission_month_pupils for select
  using (exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and is_founder = true
  ));
