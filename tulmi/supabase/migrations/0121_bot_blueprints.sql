-- A BOT'S BLUEPRINT AND ITS OWN DATA (src/bots/blueprint): what a bot somebody made is built from, and the rows it keeps.
--
-- bots.blueprint  its tables (typed fields), the apps and sites it works in, its jobs and what starts them, the numbers on its screen
-- bot_records     one row of one of a bot's tables: an item in an inventory, an expense. Written by the bot's tools and its screen,
--                 always for its owner; checked against the table's fields before it is kept (records.ts)

alter table public.bots add column if not exists blueprint jsonb;

create table if not exists public.bot_records (
  id         uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  bot_id     uuid not null references public.bots (id) on delete cascade,
  table_key  text not null check (char_length(table_key) between 1 and 40),
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bot_records_bot on public.bot_records (bot_id, table_key, created_at desc);
create index if not exists bot_records_user on public.bot_records (user_id);

alter table public.bot_records enable row level security;

drop policy if exists "users read own bot records" on public.bot_records;
create policy "users read own bot records"
  on public.bot_records for select
  using (auth.uid() = user_id);
