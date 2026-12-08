-- 0129: the cinema bot's subtitles (src/cinema/subs, docs/subtitles.md).
--
-- cinema_subtitles   one set of subtitles for one person's recording or video. media_id is the upload it was made from (the upload stays
--                    in the media store, under its owner, and goes when they delete it). language is the subtitles' language code, or ''
--                    for the language spoken; spoken is the language the person said it is in ('' to have it heard); burn whether a video
--                    also gets them drawn into the picture. state is 'working' (step says which step has it), 'done' or 'failed' (error
--                    is a sentence for the person). plan is the work as it goes: the cues with their times and, when translated, their
--                    translation, and the keys of the files they are kept in (the cinema bot's own folder in R2). A job that was working
--                    when the server stopped carries on from its step. paise is what it has spent so far.
--
-- An account deleted takes its subtitles with it (and the server removes their files). Written and read by the server with the service
-- key only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.cinema_subtitles (
  id         uuid primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  media_id   text not null check (char_length(media_id) <= 80),
  name       text not null default '' check (char_length(name) <= 120),
  language   text not null default '' check (char_length(language) <= 12),
  spoken     text not null default '' check (char_length(spoken) <= 12),
  burn       boolean not null default false,
  state      text not null default 'working' check (state in ('working', 'done', 'failed')),
  step       text not null default '' check (char_length(step) <= 40),
  plan       jsonb check (plan is null or (jsonb_typeof(plan) = 'object' and pg_column_size(plan) <= 2097152)),
  error      text not null default '' check (char_length(error) <= 300),
  paise      bigint not null default 0,
  created_ms bigint not null,
  done_ms    bigint not null default 0
);
create index if not exists cinema_subtitles_owner_idx on public.cinema_subtitles (owner_id, created_ms desc);
create index if not exists cinema_subtitles_working_idx on public.cinema_subtitles (state, created_ms) where state = 'working';

alter table public.cinema_subtitles enable row level security;
