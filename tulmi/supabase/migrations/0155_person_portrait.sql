-- 0155: THE PERSON'S PORTRAIT (src/portrait; docs/portrait.md) — what someone does, where their energy goes, what they use, what they talk
-- about, how they decide and what they want, in short lines they can read, change and take out.
--
-- person_portrait  one row a person, only while they turned it on:
--   rev          changes with every write, so two at once never undo each other
--   since        nothing from before this (epoch ms) is read
--   days         the last 90 days as numbers, a day at a time: things done by group, messages by bot, how much went on each hour, words written
--   months       every month before them, added up the same way, back to when they joined
--   lines        what was read from what they told their bots, and what they wrote: { id, part, text, mark, from, at, n, first, last };
--                `at` is when the evidence was, never its words
--   gone         what they took out: its part, when its evidence was, and codes of its words that mean nothing without the server's key
--   hidden       the counted lines they took out, by the rule's name
--   tone         how they like to be written for, from a closed list
--   counted_day, read_day   their day it was last counted and last read on
--   read_at, read_from      what they told their bots between these two (epoch ms) has been read; it goes back until read_from is `since`
--
-- somebody who cleared what is known of them and has no portrait keeps a row with `since` alone: a later one never reads from before it
--
-- Never here: anything from an app they connected, mail, payments, health, what they dictate, or the abuse signals (trust_*).
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write it. It goes with the account.
-- Run after 0151. It can be run again. Then PERSON_PORTRAIT=true.

create table if not exists public.person_portrait (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  rev          bigint not null default 0,
  since        bigint not null default 0,
  days         jsonb not null default '[]'::jsonb check (jsonb_typeof(days) = 'array'),
  months       jsonb not null default '[]'::jsonb check (jsonb_typeof(months) = 'array'),
  lines        jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  gone         jsonb not null default '[]'::jsonb check (jsonb_typeof(gone) = 'array'),
  hidden       jsonb not null default '[]'::jsonb check (jsonb_typeof(hidden) = 'array'),
  tone         jsonb,
  counted_day  text not null default '',
  read_day     text not null default '',
  read_at      bigint not null default 0,
  read_from    bigint not null default 0,
  updated_at   bigint not null default 0
);

alter table public.person_portrait enable row level security;
revoke all on public.person_portrait from anon, authenticated;

-- Everything a person ever told their bots is read once, in order of time.
create index if not exists bot_chat_turns_said on public.bot_chat_turns (user_id, at_ms) where role = 'me';
