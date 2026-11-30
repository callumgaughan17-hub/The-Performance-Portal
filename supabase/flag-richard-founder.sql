-- The Performance Portal — flag Richard Law as a founder (free forever)
-- Run this in Supabase > SQL Editor, AFTER Richard has signed up
-- as a coach with Richardlaw9390@gmail.com.
--
-- If he has not signed up yet this updates 0 rows — just run it again
-- once he has. Check it worked with:
--   select email, is_founder from auth.users u
--   join public.profiles p on p.id = u.id
--   where u.email = 'Richardlaw9390@gmail.com';
update public.profiles
set is_founder = true
where id in (
  select id from auth.users where email = 'Richardlaw9390@gmail.com'
);
