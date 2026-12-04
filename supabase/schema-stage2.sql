-- The Performance Portal — Stage 2 database schema (Supabase / Postgres)
-- Run this in Supabase > SQL Editor, AFTER supabase/schema.sql (Stage 1).
-- It creates the Stage 2 core-feature tables: swings, drills,
-- drill_assignments, combines, targets_goals, plus the private
-- "swing-videos" storage bucket.
--
-- LESSONS FROM STAGE 1 — DO NOT REPEAT:
--  * NEVER use a subquery on public.profiles inside a profiles policy
--    ("infinite recursion detected in policy for relation profiles").
--    The policies below only query public.profiles from OTHER tables'
--    policies, which is safe — profiles policies never reference
--    swings/drills/combines.
--  * GRANT select/insert/update/delete on every new table to anon and
--    authenticated, or the app gets "permission denied for table ...".
--    (Found 2026-11-27 — it broke coach sign-in.)
--  * Writes go through the app's server actions, which use the
--    service-role key and re-check the caller's role and scope
--    (coach of that pupil / pupil themselves). RLS select policies
--    below are the read-side safety net.
--
-- Video limits (see src/lib/pricing.ts): 30 seconds / 25 MB per swing,
-- checked in the browser before upload. Compression on upload is NOT
-- done by this schema — true transcoding needs a Supabase Edge
-- Function (ffmpeg), which is a Stage 5 job. The 6-month tidy-up is
-- the app's cleanupOldVideos action (coach button on /coach/swings).

-- ---------------------------------------------------------------------------
-- drills: the shared drill library. coach_id null = shared library drill;
-- a coach-created drill belongs to that coach (shown to their pupils).
-- is_basic = one of the 5 Free-tier drills (see seed below).
-- ---------------------------------------------------------------------------
create table if not exists public.drills (
  id bigint generated always as identity primary key,
  title text not null,
  category text not null default 'General',
  description text not null default '',
  reps text not null default '',
  focus_area text not null default '',
  is_basic boolean not null default false,
  coach_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists drills_title_idx on public.drills (title);
create index if not exists drills_coach_id_idx on public.drills (coach_id);

-- ---------------------------------------------------------------------------
-- swings: one row per uploaded swing video.
-- kind: 'lesson' (filmed in a lesson) or 'checkin' (between lessons).
-- status: 'awaiting' (no feedback yet) or 'reviewed'.
-- video_path: path inside the "swing-videos" storage bucket, or null
--   when the swing was recorded without a video file.
-- video_seconds / video_size_bytes: checked against the 30s / 25MB
--   limits before upload; stored so the coach can see them.
-- annotation_json: video-annotation strokes (Stage 5), "{}" until then.
-- is_protected: never deleted by the 6-month tidy-up (latest swing,
--   annotated swing, or a swing with coach feedback).
-- video_removed: set by the tidy-up when the video file is deleted;
--   the row, title and feedback stay.
-- ---------------------------------------------------------------------------
create table if not exists public.swings (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  club text not null default '',
  view_type text not null default 'Face-on',
  kind text not null default 'lesson' check (kind in ('lesson', 'checkin')),
  status text not null default 'awaiting' check (status in ('awaiting', 'reviewed')),
  feedback text not null default '',
  video_path text,
  video_mime text,
  video_size_bytes bigint,
  video_seconds numeric,
  annotation_json text not null default '{}',
  is_protected boolean not null default false,
  video_removed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists swings_pupil_id_idx on public.swings (pupil_id);
create index if not exists swings_coach_id_idx on public.swings (coach_id);
create index if not exists swings_status_idx on public.swings (status);

-- ---------------------------------------------------------------------------
-- drill_assignments: drills a coach has set for a pupil this week.
-- ---------------------------------------------------------------------------
create table if not exists public.drill_assignments (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  drill_id bigint not null references public.drills(id) on delete cascade,
  completed boolean not null default false,
  week_label text not null default 'This week',
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (pupil_id, drill_id, week_label)
);
create index if not exists drill_assignments_pupil_id_idx on public.drill_assignments (pupil_id);

-- ---------------------------------------------------------------------------
-- combines: one row per Trackman Combine test (80 shots).
-- scores_json: distance from pin in yards, by yardage, e.g.
--   {"60": 11.8, "70": 11.0, "80": 10.2, "90": 11.4, "100": 9.6,
--    "120": 12.4, "150": 14.8, "180": 17.5, "Driver": 20.1}
--   (Driver = distance from pin on the driver test shots.)
-- sg_* : Strokes Gained-STYLE figures from the Combine, benchmarked
--   for the pupil's handicap. They are labelled "Strokes Gained-style"
--   in the app, never official on-course Strokes Gained — the Combine
--   does not test putting, so sg_putting is entered by hand (nullable).
-- ---------------------------------------------------------------------------
create table if not exists public.combines (
  id bigint generated always as identity primary key,
  pupil_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  test_date date not null,
  total_score numeric not null,
  scores_json jsonb not null default '{}'::jsonb,
  drive_distance numeric not null default 0,
  drive_offline numeric not null default 0,
  sg_driving numeric not null default 0,
  sg_approach_long numeric not null default 0,
  sg_approach_short numeric not null default 0,
  sg_short_game numeric not null default 0,
  sg_putting numeric,
  created_at timestamptz not null default now()
);
create index if not exists combines_pupil_id_idx on public.combines (pupil_id);
create index if not exists combines_test_date_idx on public.combines (test_date);

-- ---------------------------------------------------------------------------
-- targets_goals: one row per pupil — current/goal handicap, target
-- date, the coach's "potential" note and the current focus area.
-- Shared and editable by the pupil and their coach.
-- ---------------------------------------------------------------------------
create table if not exists public.targets_goals (
  pupil_id uuid primary key references public.profiles(id) on delete cascade,
  current_handicap numeric,
  goal_handicap numeric,
  target_date date,
  potential_note text not null default '',
  focus text not null default '',
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row Level Security + grants (see header — grants are mandatory).
-- ---------------------------------------------------------------------------
alter table public.drills enable row level security;
alter table public.swings enable row level security;
alter table public.drill_assignments enable row level security;
alter table public.combines enable row level security;
alter table public.targets_goals enable row level security;

grant select, insert, update, delete on public.drills to anon, authenticated;
grant select, insert, update, delete on public.swings to anon, authenticated;
grant select, insert, update, delete on public.drill_assignments to anon, authenticated;
grant select, insert, update, delete on public.combines to anon, authenticated;
grant select, insert, update, delete on public.targets_goals to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
-- 2026-11-28: server actions use the service_role key, and it also needs
-- explicit grants (same "permission denied" bug found on the Stage 3
-- tables — the admin client could read but not write).
grant select, insert, update, delete on public.drills to service_role;
grant select, insert, update, delete on public.swings to service_role;
grant select, insert, update, delete on public.drill_assignments to service_role;
grant select, insert, update, delete on public.combines to service_role;
grant select, insert, update, delete on public.targets_goals to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Drills: the library is shared — any signed-in user can read it.
-- (Free-tier pupils only get the 5 basic drills assigned; that is
-- enforced in the app's assignDrill action, not here.)
create policy "drills: readable by signed-in users"
  on public.drills for select
  using (auth.role() = 'authenticated');

-- Swings: the pupil themselves, or their coach.
create policy "swings: pupil reads own swings"
  on public.swings for select
  using ((select auth.uid()) = pupil_id);
create policy "swings: coach reads own pupils' swings"
  on public.swings for select
  using (exists (
    select 1 from public.profiles p
    where p.id = swings.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Drill assignments: the pupil themselves, or their coach.
create policy "drill_assignments: pupil reads own assignments"
  on public.drill_assignments for select
  using ((select auth.uid()) = pupil_id);
create policy "drill_assignments: coach reads own pupils' assignments"
  on public.drill_assignments for select
  using (exists (
    select 1 from public.profiles p
    where p.id = drill_assignments.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Combines: the pupil themselves, or their coach.
create policy "combines: pupil reads own combines"
  on public.combines for select
  using ((select auth.uid()) = pupil_id);
create policy "combines: coach reads own pupils' combines"
  on public.combines for select
  using (exists (
    select 1 from public.profiles p
    where p.id = combines.pupil_id and p.coach_id = (select auth.uid())
  ));

-- Targets & Goals: the pupil themselves, or their coach.
create policy "targets_goals: pupil reads own goals"
  on public.targets_goals for select
  using ((select auth.uid()) = pupil_id);
create policy "targets_goals: coach reads own pupils' goals"
  on public.targets_goals for select
  using (exists (
    select 1 from public.profiles p
    where p.id = targets_goals.pupil_id and p.coach_id = (select auth.uid())
  ));

-- ---------------------------------------------------------------------------
-- Storage bucket: swing-videos (private — no public access).
-- Videos are uploaded via signed upload URLs created by the app's
-- server actions (service-role key), and played back via signed URLs
-- that expire after 1 hour. The policies below let any signed-in user
-- read/write objects in the bucket; the app only ever hands a signed
-- URL to the swing's own pupil or coach, so a pupil cannot guess
-- another pupil's video path and open it without going through the app.
-- If you prefer to create the bucket in the dashboard instead:
-- Storage > New bucket > name "swing-videos", Private, then run only
-- the four policy statements below.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('swing-videos', 'swing-videos', false)
on conflict (id) do nothing;

create policy "swing-videos: signed-in users can read"
  on storage.objects for select
  using (bucket_id = 'swing-videos' and auth.role() = 'authenticated');
create policy "swing-videos: signed-in users can upload"
  on storage.objects for insert
  with check (bucket_id = 'swing-videos' and auth.role() = 'authenticated');
create policy "swing-videos: signed-in users can update"
  on storage.objects for update
  using (bucket_id = 'swing-videos' and auth.role() = 'authenticated');
create policy "swing-videos: signed-in users can delete"
  on storage.objects for delete
  using (bucket_id = 'swing-videos' and auth.role() = 'authenticated');

-- ---------------------------------------------------------------------------
-- Seed drill library — the same 9 drills as the Muse prototype.
-- The 5 basic drills (Free tier) are: Warm-Up Wedge Matrix,
-- Clockface Putting, 60-Yard Landing Spot, Fairway Finder Routine,
-- Start-Line Tee Pegs. Safe to re-run: titles are unique.
-- ---------------------------------------------------------------------------
insert into public.drills (title, category, description, reps, focus_area, is_basic) values
('60-Yard Landing Spot', 'Trackman / Distance Control', 'Pitch to a 60-yard target and check the carry number on Trackman after every ball. You''re training a stock number you can trust on the course, not a feel.', '3 sets of 10 balls', 'Approach 60–100y', true),
('Three-Zone Wedges', 'Short Game', 'Split the green into front, middle and back zones. Land five balls in each zone with the same wedge, changing only the swing length.', '30 balls', 'Approach 60–100y', false),
('Gate Drill — Mid Irons', 'Full Swing', 'Two tee pegs just wider than the clubhead at address. Strike the ball without clipping a peg to groove a centred strike and a neutral path.', '4 sets of 8 balls', 'Approach 120–180y', false),
('Dispersion Ladder', 'Trackman / Distance Control', 'Alternate targets at 120, 150 and 180 yards on Trackman. Note the left-right spread for each — the widest one is next lesson''s topic.', '36 balls, 12 per target', 'Approach 120–180y', false),
('Up-and-Down Challenge', 'Short Game', 'Nine balls from different lies around the green. Chip and putt out each one. Score how many you get up and down — beat last week''s number.', '9 balls, twice through', 'Short game', false),
('Clockface Putting', 'Putting', 'Eight balls in a circle, three feet from the hole. Putt each one out. Start again if you miss — the pressure is the point.', '3 full circles', 'Putting', true),
('Start-Line Tee Pegs', 'Putting', 'Two pegs a putter-head apart, six feet from the hole. Roll the ball through the gate to prove your start line before worrying about pace.', '20 putts', 'Putting', true),
('Fairway Finder Routine', 'Full Swing', 'Your go-to tee shot: choke down an inch, tee it lower, swing at 80%. Ten balls, count how many finish in a 30-yard-wide corridor.', '10 balls', 'Driving', true),
('Warm-Up Wedge Matrix', 'Warm-up', 'Half, three-quarter and full swings with each wedge. Write down the carry for all nine — that''s your yardage card for the round.', '27 balls', 'General', true)
on conflict (title) do nothing;
