-- 0146: the cinema bot's edit desk (src/cinema/edit, docs/edit.md).
--
-- cinema_edits   one project: a picture, a film or video, a sound or a song being edited by one person. origin_kind and origin_id say what
--                it was made from (a picture or a film of theirs, a file they uploaded, 'song' for one made here from words, 'motion' for a picture brought to life) and
--                origin_key which file that was then; there is one project per thing. versions is every version made, each with the version
--                it came from, its file (the cinema bot's own folder in R2), its size and what was done; head is the one shown. state is
--                'working' while a change is being made (job is what is asked and how far it has got, so a server that stops carries on),
--                else 'ready'. reply is what the desk last said and error why the last change did not work, both sentences for the person.
--                paise is what it has spent so far.
--
-- An account deleted takes its edits with it (and the server removes their files). Written and read by the server with the service key
-- only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.cinema_edits (
  id          uuid primary key,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('image', 'video', 'sound')),
  name        text not null default '' check (char_length(name) <= 120),
  origin_kind text not null check (origin_kind in ('picture', 'film', 'upload', 'song', 'motion')),
  origin_id   text not null check (char_length(origin_id) <= 80),
  origin_key  text not null default '' check (char_length(origin_key) <= 400),
  state       text not null default 'ready' check (state in ('working', 'ready')),
  head        integer not null default 0,
  versions    jsonb not null default '[]'::jsonb check (jsonb_typeof(versions) = 'array' and pg_column_size(versions) <= 1048576),
  job         jsonb check (job is null or (jsonb_typeof(job) = 'object' and pg_column_size(job) <= 262144)),
  reply       text not null default '' check (char_length(reply) <= 800),
  error       text not null default '' check (char_length(error) <= 600),
  paise       bigint not null default 0,
  created_ms  bigint not null,
  updated_ms  bigint not null
);
create unique index if not exists cinema_edits_origin_idx on public.cinema_edits (owner_id, origin_kind, origin_id);
create index if not exists cinema_edits_owner_idx on public.cinema_edits (owner_id, updated_ms desc);
create index if not exists cinema_edits_working_idx on public.cinema_edits (state, updated_ms) where state = 'working';

alter table public.cinema_edits enable row level security;
