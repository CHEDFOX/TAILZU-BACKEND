-- Tailzu — Chamen's suggestions and reels (src/oracle/reels.ts, docs/oracle.md "Suggestions and reels").
--
-- oracle_people.suggest  { ref, items, at }: what Chamen offered to open next after its last answer, for the person it was read for (`ref`)
-- oracle_reels           one row a reel written for a person: whose chart (`who`: "me", "p:<id>", "s:<owner>:<ref>"), which item of the worker's
--                        catalog, in which language; the reel itself (`body`: title, cover, pages), what it cost (`paise`) and until when it holds
--                        (`fresh_until`: a moment, a throw or a draw an hour, any other the end of their day). Opening it again before then is free;
--                        after it, a new one is written and paid for
--
-- Written by the server with the service key only. OWNER-ONLY: a person's own token can READ their own rows and nothing else. Rows go with the
-- account (on delete cascade) and with "delete my data" (you/data.ts). Run after 0126. It can be run again.

alter table public.oracle_people add column if not exists suggest jsonb
  check (suggest is null or (jsonb_typeof(suggest) = 'object' and pg_column_size(suggest) <= 8192));

create table if not exists public.oracle_reels (
  user_id     uuid not null references auth.users (id) on delete cascade,
  who         text not null check (char_length(who) between 1 and 120),
  item        text not null check (char_length(item) between 1 and 80),
  language    text not null check (char_length(language) between 1 and 16),
  body        jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 32768),
  paise       integer not null default 0 check (paise >= 0),
  fresh_until timestamptz not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, who, item, language)
);
create index if not exists oracle_reels_recent on public.oracle_reels (user_id, created_at desc);

alter table public.oracle_reels enable row level security;

drop policy if exists "users read own oracle reels" on public.oracle_reels;
create policy "users read own oracle reels"
  on public.oracle_reels for select
  using (auth.uid() = user_id);
