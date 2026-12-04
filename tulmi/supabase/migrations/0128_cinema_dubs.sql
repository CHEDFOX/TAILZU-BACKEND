-- 0128: the cinema bot's dubs (src/cinema/dub, docs/dubbing.md).
--
-- cinema_dubs   one dub of one person's video or recording into one language. media_id is the upload it was made from (the upload stays
--               in the media store, under its owner, and goes when they delete it). language is the dub's language code; lip_sync whether
--               the mouths are re-synced where they are seen speaking. state is 'working' (step says which of the crew has it), 'done'
--               or 'failed' (error is a sentence for the person). plan is the crew's work as it goes: the voices, the lines in both
--               languages, the shots, every take, and the keys of the files they are kept in (the cinema bot's own folder in R2). A dub
--               that was working when the server stopped carries on from its step. paise is what it has spent so far.
--
-- An account deleted takes its dubs with it (and the server removes their files). Written and read by the server with the service key
-- only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.cinema_dubs (
  id         uuid primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  media_id   text not null check (char_length(media_id) <= 80),
  name       text not null default '' check (char_length(name) <= 120),
  language   text not null check (char_length(language) <= 12),
  lip_sync   boolean not null default false,
  state      text not null default 'working' check (state in ('working', 'done', 'failed')),
  step       text not null default '' check (char_length(step) <= 40),
  plan       jsonb check (plan is null or (jsonb_typeof(plan) = 'object' and pg_column_size(plan) <= 1048576)),
  error      text not null default '' check (char_length(error) <= 300),
  paise      bigint not null default 0,
  created_ms bigint not null,
  done_ms    bigint not null default 0
);
create index if not exists cinema_dubs_owner_idx on public.cinema_dubs (owner_id, created_ms desc);
create index if not exists cinema_dubs_working_idx on public.cinema_dubs (state, created_ms) where state = 'working';

alter table public.cinema_dubs enable row level security;
