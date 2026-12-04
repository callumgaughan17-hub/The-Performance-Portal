-- The Performance Portal — one-off data fix (run once in Supabase > SQL Editor)
--
-- Most Improved vouchers issued before this fix stored their
-- description with the raw improvement number, e.g.
-- "… 74.4 → 81.3 (+6.8999999999999915)." The RewardCard renders
-- the stored description verbatim, so the float showed on the
-- coach and pupil Rewards pages. The code (src/app/actions-stage8.ts)
-- now formats the description at issuance; this rounds the
-- parenthesised improvement to 1 decimal place in the rows already
-- stored. Only the number inside the parentheses is touched; the
-- base and latest scores in the description are left as they were.
-- Safe to re-run: rows already at 1 decimal place are unchanged.

with parsed as (
  select
    id,
    (regexp_match(description, '\(([+-]?)([0-9]+\.[0-9]+)\)')) as parts
  from public.rewards
  where kind = 'leaderboard'
    and description ~ '\([+-]?[0-9]+\.[0-9]+\)'
)
update public.rewards r
set description = regexp_replace(
  r.description,
  '\([+-]?[0-9]+\.[0-9]+\)',
  '(' || p.parts[1] || trim(to_char(round(p.parts[2]::numeric, 1), 'FM999999990.0')) || ')'
)
from parsed p
where r.id = p.id;
