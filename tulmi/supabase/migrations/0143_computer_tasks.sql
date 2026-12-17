-- Tailzu — computer tasks: something the person asked from their phone to be done on their computer (src/computer).
--
-- Run in your Supabase SQL editor. It needs nothing from the other migrations, and can be run again. Without it the tasks are
-- kept in memory and a restart forgets the ones still waiting.
--
-- computer_tasks  one row per task: what to do (goal, their own words), where it came from, and how far it has got:
--   waiting   asked for; the computer has not taken it yet (off, or the person has not said Go)
--   starting  the person said Go on the computer (or its countdown ran out): the next Ask run there is this task's
--   running   that run has begun (run_id)
--   done      it ended with an answer (result: its last words, at most 1,000 characters)
--   needs     it stopped to wait for the person (a yes on the computer)
--   failed    it could not be done (why)
--   cancelled the person called it off
--
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write it. Rows go with
-- the account.

create table if not exists public.computer_tasks (
  id           uuid primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  goal         text not null check (char_length(goal) between 1 and 500),
  source       text not null default 'phone' check (source in ('phone', 'desktop', 'web')),
  state        text not null check (state in ('waiting', 'starting', 'running', 'done', 'needs', 'failed', 'cancelled')),
  run_id       text,
  result       text not null default '' check (char_length(result) <= 1000),
  why          text not null default '' check (char_length(why) <= 300),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ended_at     timestamptz,
  updated_at   timestamptz not null default now()
);

create index if not exists computer_tasks_user_idx on public.computer_tasks (user_id, state, created_at);

alter table public.computer_tasks enable row level security;
