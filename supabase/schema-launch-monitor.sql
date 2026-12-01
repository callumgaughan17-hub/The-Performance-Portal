-- Launch-monitor / tracking-system support (2026-12-01).
--
-- profiles.launch_monitor: the system a coach (or pupil) uses.
--   trackman | flightscope | skytrak | foresight | mixed | none
--   Every profile defaults to 'trackman': all data entered so far is
--   Trackman, and it is the most common system. Coaches pick theirs
--   at sign-up (stored via the sign-up metadata in handle_new_user)
--   and can change it in Coach Settings; pupils inherit their
--   coach's system when they join and can change their own on their
--   profile page.
--
-- combines.source: the system a test was taken on.
--   trackman | flightscope | skytrak | foresight | tpp
--   ('tpp' is the TPP Skills Test — the standardised 10-target
--   protocol that runs on any monitor.) Existing rows are all
--   Trackman, so they take the default.

alter table public.profiles
  add column if not exists launch_monitor text not null
  check (launch_monitor in ('trackman', 'flightscope', 'skytrak', 'foresight', 'mixed', 'none'))
  default 'trackman';

alter table public.combines
  add column if not exists source text not null
  check (source in ('trackman', 'flightscope', 'skytrak', 'foresight', 'tpp'))
  default 'trackman';

create index if not exists combines_source_idx on public.combines (source);

-- handle_new_user: store the system a coach picks at sign-up
-- (sign-up metadata launch_monitor); pupils take the default.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, launch_monitor)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', null),
    coalesce(new.raw_user_meta_data->>'role', 'pupil'),
    coalesce(nullif(new.raw_user_meta_data->>'launch_monitor', ''), 'trackman')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
