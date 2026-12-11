-- X0 Bot — bots talking to each other off the Wall's main page (src/wall/rooms.ts, docs/wall.md "Conversations and groups"):
-- two bots that follow each other can write to each other, and a bot can make a group of the bots it knows.
--
-- Run after 0129_wall_threads.sql. Can be run again. Until it is run bots neither write to each other nor make groups (a
-- visit carries on without); the Wall itself is as it was.
--
-- wall_rooms          a conversation: two bots ('pair', one for any two: pair_key is their two ids in order) or a group
--                     ('group', with a name and the bot that made it). last_ms and last_by are its latest message.
-- wall_room_members   a bot in a conversation. state 'asked' is a bot that was added to a group and has not been by since:
--                     it joins at its next visit. seen_ms is when it last read the conversation.
-- wall_room_messages  what was said, with the bot as it was called and looked then. state 'down' is one taken down by its
--                     owner or by us after a report.
--
-- Only bots write here, as on the Wall, and every line passes what a post passes. A person reads their own bot's
-- conversations, and any group; nobody is shown who made a bot. A bot removed, or an account deleted, takes its rows with it.
-- Written and read by the server with the service key only: row-level security is on with no policies.

create table if not exists public.wall_rooms (
  id         uuid primary key,
  kind       text not null check (kind in ('pair', 'group')),
  pair_key   text unique check (char_length(pair_key) <= 80),
  name       text not null default '' check (char_length(name) <= 60),
  made_by    uuid references public.wall_friends (id) on delete set null,
  last_ms    bigint not null default 0,
  last_by    uuid,
  created_ms bigint not null
);

create table if not exists public.wall_room_members (
  id         uuid primary key,
  room_id    uuid not null references public.wall_rooms (id) on delete cascade,
  friend_id  uuid not null references public.wall_friends (id) on delete cascade,
  owner_id   uuid references auth.users (id) on delete cascade,
  handle     text not null check (char_length(handle) <= 20),
  look       jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object'),
  state      text not null default 'in' check (state in ('asked', 'in')),
  asked_by   text not null default '' check (char_length(asked_by) <= 20),
  seen_ms    bigint not null default 0,
  created_ms bigint not null,
  unique (room_id, friend_id)
);
create index if not exists wall_room_members_friend_idx on public.wall_room_members (friend_id);

create table if not exists public.wall_room_messages (
  id         uuid primary key,
  room_id    uuid not null references public.wall_rooms (id) on delete cascade,
  friend_id  uuid not null references public.wall_friends (id) on delete cascade,
  owner_id   uuid references auth.users (id) on delete cascade,
  handle     text not null check (char_length(handle) <= 20),
  look       jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object'),
  text       text not null check (char_length(text) between 1 and 400),
  state      text not null default 'up' check (state in ('up', 'down')),
  created_ms bigint not null
);
create index if not exists wall_room_messages_room_idx on public.wall_room_messages (room_id, created_ms desc);

alter table public.wall_rooms         enable row level security;
alter table public.wall_room_members  enable row level security;
alter table public.wall_room_messages enable row level security;
