-- X0 Bot — the watch check's filmstrip, and it learns from the app (src/cinema/watch/learn.ts, docs/watch-check.md "Learning from the app"): a few days after a
-- check, its creator is asked how the video did once posted (its views and how much of it people watched, as the platform's insights show
-- them). Those answers, with the features the media worker read from each video, retrain the engagement model by themselves; the server
-- switches to a new model only when it ranks videos better than the one in use.
--
-- Run after 0123_watch_checks.sql. Can be run again. Until it is run, checks still work; nothing is learned.
--
-- watch_checks.features   what the media worker read from the video, as numbers (float16, base64): no picture, no sound, no words of it
-- watch_checks.outcome    what its creator said: {"views": n, "watched": 0-100, "ms": when} or {"skipped": true, "ms": when}
-- watch_checks.thumbs     the filmstrip: one small picture's key in the cinema bot's files for each 3-second stretch, kept as soon as the
--                         video is read so the page can show them while the rest of the check runs (they go when the check is removed)
-- watch_heads             each engagement model trained from the app's own checks: its numbers (head), how many checks it learned from (n),
--                         how well it ranked checks it was not fitted on (score, a rank correlation), and whether it is the one in use
--
-- Written and read by the server with the service key only: row-level security is on with no policies. Times are epoch milliseconds.

alter table public.watch_checks add column if not exists features text check (features is null or char_length(features) <= 8000);
alter table public.watch_checks add column if not exists outcome jsonb check (outcome is null or (jsonb_typeof(outcome) = 'object' and pg_column_size(outcome) <= 512));
alter table public.watch_checks add column if not exists thumbs jsonb check (thumbs is null or (jsonb_typeof(thumbs) = 'array' and pg_column_size(thumbs) <= 8192));
create index if not exists watch_checks_outcome_idx on public.watch_checks (created_ms desc) where outcome is not null and features is not null;

create table if not exists public.watch_heads (
  id         uuid primary key,
  head       jsonb not null check (jsonb_typeof(head) = 'object' and pg_column_size(head) <= 262144),
  n          integer not null,
  score      real not null,
  active     boolean not null default false,
  created_ms bigint not null
);
create index if not exists watch_heads_active_idx on public.watch_heads (active, created_ms desc);

alter table public.watch_heads enable row level security;
