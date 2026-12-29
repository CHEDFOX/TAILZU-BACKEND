-- 0151: recipes, the cinema bot's things kept to be made again (src/cinema/recipes, docs/recipes.md).
--
-- cinema_recipes   one recipe of one person's: how a picture, a film, a song, a picture brought to life, or a set of edits was made. origin
--                  says what it was saved from ('picture:<id>', 'film:<id>', 'edit:<id>:<version>'), and there is one recipe per thing.
--                  words is what was asked, blanks the few details in it that change ({key, ask, was}: was is the exact words that stand
--                  there now), settings what was chosen beside the words, keep a film's look, people and places. cover is the picture its
--                  look comes from. makes is what was made with it, newest first, used how many times. Every file it names is its own copy,
--                  in the cinema bot's folder in R2.
--
-- An account deleted takes its recipes with it (and the server removes their files). Written and read by the server with the service key
-- only: row-level security is on with no policies. Times are epoch milliseconds.
--
-- Run in your Supabase SQL editor after 0150. It can be run again.

create table if not exists public.cinema_recipes (
  id         uuid primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('picture', 'film', 'song', 'move', 'edit')),
  name       text not null check (char_length(name) between 1 and 80),
  origin     text not null check (char_length(origin) <= 160),
  words      text not null default '' check (char_length(words) <= 8000),
  blanks     jsonb not null default '[]'::jsonb check (jsonb_typeof(blanks) = 'array' and pg_column_size(blanks) <= 16384),
  settings   jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 262144),
  keep       jsonb check (keep is null or (jsonb_typeof(keep) = 'object' and pg_column_size(keep) <= 262144)),
  cover      text not null default '' check (char_length(cover) <= 400),
  makes      jsonb not null default '[]'::jsonb check (jsonb_typeof(makes) = 'array' and pg_column_size(makes) <= 65536),
  used       integer not null default 0,
  created_ms bigint not null,
  updated_ms bigint not null
);
create unique index if not exists cinema_recipes_origin_idx on public.cinema_recipes (owner_id, origin);
create index if not exists cinema_recipes_owner_idx on public.cinema_recipes (owner_id, updated_ms desc);

alter table public.cinema_recipes enable row level security;
revoke all on public.cinema_recipes from anon, authenticated;
