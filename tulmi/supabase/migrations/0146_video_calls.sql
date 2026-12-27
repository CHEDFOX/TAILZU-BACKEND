-- Tailzu — what is kept of a video call with X0 (botsBots/callKeep.ts, docs/talk-door.md "After the call"), for its row on Activities and its page.
--
-- video_calls   one call a row: how long it was; the pictures X0 looked at (where each is kept, when, what it asked to see); what was said and
--               the steps put on the screen, in order; and a short write-up. The pictures themselves are in the private file store. A call goes
--               30 days on, pictures and all, or when the person deletes it.
--
-- Run in your Supabase SQL editor. It can be run again. Without it these rows cannot be kept, and a call leaves nothing on Activities.
-- Written by the server with the service key only; a person's own token can read their own rows. Times are epoch milliseconds.

create table if not exists public.video_calls (
  id         uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  state      text not null check (state in ('writing', 'ready')),
  seconds    integer not null default 0,
  pics       jsonb not null default '[]'::jsonb check (jsonb_typeof(pics) = 'array'),
  beats      jsonb not null default '[]'::jsonb check (jsonb_typeof(beats) = 'array'),
  notes      jsonb,
  created_ms bigint not null,
  updated_ms bigint not null
);
create index if not exists video_calls_user_idx on public.video_calls (user_id, created_ms desc);
create index if not exists video_calls_old_idx on public.video_calls (created_ms);

alter table public.video_calls enable row level security;
drop policy if exists video_calls_read_own on public.video_calls;
create policy video_calls_read_own on public.video_calls for select using (auth.uid() = user_id);
