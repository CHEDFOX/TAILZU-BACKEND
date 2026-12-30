-- WHAT A BOT'S CHECKS SAW AND FOUND (src/bots/blueprint/looks.ts, docs/made-bots.md).
--
-- bot_looks  one row for each thing one of a bot's jobs looks at: the page's lines as they were at the last look, so the next look can say
--            what is new without asking a model, and why it could not be read when it couldn't. On a site: the pages X0 found on it for the job
-- bot_finds  what each check found worth saying, kept 60 days: the bot's next update is written from it, and its screen shows it
--
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write them. Rows go with the bot
-- and with the account. Safe to run again.

create table if not exists public.bot_looks (
  user_id    uuid not null references auth.users (id) on delete cascade,
  bot_id     uuid not null references public.bots (id) on delete cascade,
  job_key    text not null check (char_length(job_key) between 1 and 40),
  source     text not null check (char_length(source) between 1 and 500),
  lines      jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  down       text not null default '' check (char_length(down) <= 200),
  seen_at    timestamptz not null default now(),
  pages      jsonb check (pages is null or jsonb_typeof(pages) = 'object'),
  primary key (bot_id, job_key, source)
);

create index if not exists bot_looks_user on public.bot_looks (user_id);

create table if not exists public.bot_finds (
  id         uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  bot_id     uuid not null references public.bots (id) on delete cascade,
  job_key    text not null check (char_length(job_key) between 1 and 40),
  text       text not null check (char_length(text) between 1 and 1000),
  found_at   timestamptz not null default now()
);

create index if not exists bot_finds_bot on public.bot_finds (bot_id, found_at desc);
create index if not exists bot_finds_user on public.bot_finds (user_id);

alter table public.bot_looks enable row level security;
alter table public.bot_finds enable row level security;
