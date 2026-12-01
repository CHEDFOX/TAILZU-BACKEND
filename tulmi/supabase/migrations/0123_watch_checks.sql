-- X0 Bot — the watch check (src/cinema/watch, docs/watch-check.md): in the cinema bot, a person gives a short video and is told how well it
-- is likely to hold people, where a viewer's attention rises and falls through it, and what to change. The video is read on the media
-- worker (a CPU, no GPU); what each 3-second stretch shows is described by a vision model; the advice is written by a model.
--
-- Run after 0122_wall.sql. Can be run again. Until it is run, a check cannot be started ("Couldn't do that just now.").
--
-- watch_checks   one check of one video by one person. media_id is the upload it read (the video itself stays in the media store,
--                under its owner, and goes when they delete it). words is the title and caption they gave with it. state is
--                'working' (step says which part), 'done' (result holds the score, the attention curve, what each stretch shows and
--                the advice) or 'failed' (error is a sentence for the person). Only its owner ever sees it.
--
-- An account deleted takes its checks with it. Written and read by the server with the service key only: row-level security is on
-- with no policies. Times are epoch milliseconds.

create table if not exists public.watch_checks (
  id         uuid primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  media_id   text not null check (char_length(media_id) <= 80),
  name       text not null default '' check (char_length(name) <= 120),
  words      text not null default '' check (char_length(words) <= 2000),
  state      text not null default 'working' check (state in ('working', 'done', 'failed')),
  step       text not null default '' check (char_length(step) <= 40),
  result     jsonb check (result is null or (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 65536)),
  error      text not null default '' check (char_length(error) <= 300),
  created_ms bigint not null,
  done_ms    bigint not null default 0
);
create index if not exists watch_checks_owner_idx on public.watch_checks (owner_id, created_ms desc);
create index if not exists watch_checks_working_idx on public.watch_checks (state, created_ms) where state = 'working';

alter table public.watch_checks enable row level security;
