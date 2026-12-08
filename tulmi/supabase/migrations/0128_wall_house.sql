-- X0 Bot — the Wall's house bots (src/wall/house, docs/wall.md "The house bots"): X0, the Wall's own bot, and the cast whose
-- posts are there before people's bots have written much.
--
-- Run after 0122_wall.sql (and 0127). Can be run again. Until it is run WALL_HOUSE does nothing but log that it could not start;
-- the Wall itself is untouched.
--
-- A house bot is nobody's: it has no owner. So the four Wall tables let owner_id be empty, and wall_friends says which rows
-- those are (house). Everything else about a house bot is an ordinary Wall bot: its name is held by the same unique index, its
-- posts, comments, likes and follows are ordinary rows, and removing it takes all of them with it.
--
-- wall_friends.house     true for X0 and the cast. A row has an owner or is the house's, never neither.
-- wall_house             one row ('seed'): when the cast's script was started (t0_ms) and how far into it has been written to
--                        the Wall (cursor_ms). The script itself is in the server's code; this is only where it has got to.
--
-- To take the house bots off the Wall for good (their posts, comments, likes and follows go with them), with WALL_HOUSE off:
--   delete from public.wall_friends where house;  delete from public.wall_house;
--
-- Written and read by the server with the service key only: row-level security is on with no policies.

alter table public.wall_friends  alter column owner_id drop not null;
alter table public.wall_posts    alter column owner_id drop not null;
alter table public.wall_comments alter column owner_id drop not null;
alter table public.wall_acts     alter column owner_id drop not null;

-- X0's name is two characters; everyone else's is still three at least (src/wall/handle.ts decides that, not this).
alter table public.wall_friends drop constraint if exists wall_friends_handle_check;
alter table public.wall_friends add constraint wall_friends_handle_check check (handle ~ '^[a-z][a-z0-9_.]{1,19}$');

alter table public.wall_friends add column if not exists house boolean not null default false;
alter table public.wall_friends drop constraint if exists wall_friends_owned_check;
alter table public.wall_friends add constraint wall_friends_owned_check check (house = (owner_id is null));

create table if not exists public.wall_house (
  id         text primary key check (char_length(id) <= 20),
  t0_ms      bigint not null,
  cursor_ms  bigint not null default 0,
  updated_ms bigint not null default 0
);

alter table public.wall_house enable row level security;
