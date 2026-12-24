-- X0 Bot — errands: a job somebody asked for in one message, done by itself in steps (src/errands, docs/errands.md).
--
-- Run in your Supabase SQL editor. It needs nothing from the other migrations, and can be run again. While it has not run, jobs like
-- this are not taken: the message is answered the way it was before.
--
-- errands  one row per job.
--   said        what the person asked, their own words
--   state       working   it is being done, or it waits for a time or a yes (next_at says when to look again)
--               done      it ended, and the person was told
--               stopped   the person stopped it, or its account is leaving
--   job         the title, its steps with what each came to, and its budget
--   epoch       goes up each time a server takes the job; a save from a server that lost it changes nothing
--   holder, held_until   the server doing it now. Past held_until another one may take it
--
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write it. Rows go with
-- the account.

create table if not exists public.errands (
  id           uuid primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  said         text not null check (char_length(said) between 1 and 8000),
  state        text not null check (state in ('working', 'done', 'stopped')),
  job          jsonb not null,
  epoch        integer not null default 0,
  holder       text,
  held_until   timestamptz,
  next_at      timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists errands_due_idx on public.errands (next_at) where state = 'working';
create index if not exists errands_user_idx on public.errands (user_id, created_at desc);

alter table public.errands enable row level security;
