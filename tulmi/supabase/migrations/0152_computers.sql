-- Tailzu — a person's computers, and which of them a task from the phone is for (src/computer/computers.ts, docs/talk-door.md).
--
-- Run in your Supabase SQL editor, after 0148. It can be run again. Until it has been, a task from the phone goes to whichever of the
-- person's computers takes it first, as before.
--
-- computers       one row per computer the desktop app is signed in on. id is that sign-in (the session a token names), so nothing is asked
--                 of the app. name is what the computer calls itself, or '' while it has not said; os is its system; machine is a mark our
--                 page keeps on it, by which it is known again after a new sign-in. seen_at is written at most every ten minutes. Written and
--                 read only by the server with the service key: row-level security is on with no policies. A person's rows go with their account.
-- signed_in()     which of a person's sign-ins are still good, so a computer they signed out of is not offered. Only the server may call it.
-- computer_tasks  computer       the one it is for; null: none was named, and the first to come on takes it (every task before this)
--                 computer_name  what that one was called when there were several, for the words about it; '' with only one
--                 state 'which'  asked for, and they have not said on which computer yet

create table if not exists public.computers (
  id          uuid primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null default '' check (char_length(name) <= 64),
  os          text not null default '' check (os in ('', 'mac', 'windows', 'linux')),
  machine     text not null default '' check (char_length(machine) <= 64),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);
create index if not exists computers_user_idx on public.computers (user_id, seen_at desc);
alter table public.computers enable row level security;

create or replace function public.signed_in(p_user uuid) returns setof uuid
  language sql stable security definer set search_path = ''
as $$ select s.id from auth.sessions s where s.user_id = p_user and (s.not_after is null or s.not_after > now()) $$;
revoke all on function public.signed_in(uuid) from public, anon, authenticated;
grant execute on function public.signed_in(uuid) to service_role;

alter table public.computer_tasks add column if not exists computer uuid;
alter table public.computer_tasks add column if not exists computer_name text not null default '';
alter table public.computer_tasks drop constraint if exists computer_tasks_state_check;
alter table public.computer_tasks add constraint computer_tasks_state_check
  check (state in ('which', 'waiting', 'starting', 'running', 'done', 'needs', 'failed', 'cancelled'));
