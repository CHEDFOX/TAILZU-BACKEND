-- X0 Bot — a person's notes sent to Slack (src/notes/slack.ts, docs/notes.md "Slack").
--
-- One row a person: the address their Slack takes messages at, for one channel, encrypted by the server (CONNECTOR_TOKEN_KEY) before it is
-- written; what the channel and the workspace are called; and whether every note goes there by itself when it is ready.
--
-- Written and read by the server with the service key only: row level security is on and there is no policy, so no token reads or writes it.
-- The row goes with the account.
--
-- Run in your Supabase SQL editor after 0149. It can be run again.

create table if not exists public.notes_slack (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  address    text not null,
  channel    text not null default '' check (char_length(channel) <= 120),
  team       text not null default '' check (char_length(team) <= 120),
  by_itself  boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.notes_slack enable row level security;
revoke all on public.notes_slack from anon, authenticated;
