-- Stage 4 reorganisation: video drills.
--
-- Adds an optional demo-video path to drills. A drill WITH a
-- video_path renders in the video-drill section of the library; a
-- drill WITHOUT one stays in the text-drill section (the split is
-- dynamic, decided by this column alone).
--
-- video_path is a path inside the existing "swing-videos" storage
-- bucket, under the "drills/<coach_id>/..." prefix — the same
-- bucket and the same signed-URL upload/playback pattern as swing
-- videos. The "drills/" prefix keeps drill videos separate from
-- swing paths, so the 6-month swing tidy-up (which works from the
-- swings table) never touches them.
--
-- Run this BEFORE deploying the code that reads video_path: the
-- library queries select "*" and the split filters on this column.

alter table public.drills
  add column if not exists video_path text;

comment on column public.drills.video_path is
  'Demo video for the drill, as a path inside the swing-videos storage bucket (drills/<coach_id>/...). Null = text-only drill.';
