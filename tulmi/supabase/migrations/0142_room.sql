-- Tailzu — a meeting in the room (src/room, routes/bots/room.ts, docs/room.md): the person says what it is about, the phone records it
-- in parts, and once it ends X0 hears who said what and says what it makes of it.
--
-- room_meetings   one meeting a row: what the person said it was about; its state (recording, reading, read, failed); the parts recorded
--                 (where each is kept until it has been read, then deleted: the sound itself is not kept); the speakers (a label, how long
--                 they spoke, how their voice sounds: a guess); the transcript; and the reading
--
-- Run in your Supabase SQL editor. It can be run again. Without it these rows live in memory and a restart forgets them.
-- Written by the server with the service key only; a person's own token can read their own rows. Times are epoch milliseconds.

create table if not exists public.room_meetings (
  id         uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  situation  text not null default '' check (char_length(situation) <= 2000),
  state      text not null check (state in ('recording', 'reading', 'read', 'failed')),
  parts      jsonb not null default '[]'::jsonb check (jsonb_typeof(parts) = 'array'),
  seconds    integer not null default 0,
  speakers   jsonb not null default '[]'::jsonb check (jsonb_typeof(speakers) = 'array'),
  turns      jsonb not null default '[]'::jsonb check (jsonb_typeof(turns) = 'array'),
  reading    jsonb,
  reason     text not null default '',
  created_ms bigint not null,
  updated_ms bigint not null
);
create index if not exists room_meetings_user_idx on public.room_meetings (user_id, created_ms desc);

alter table public.room_meetings enable row level security;
drop policy if exists room_meetings_read_own on public.room_meetings;
create policy room_meetings_read_own on public.room_meetings for select using (auth.uid() = user_id);
