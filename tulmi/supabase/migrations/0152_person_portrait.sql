-- 0152: THE PERSON'S PORTRAIT (src/portrait; docs/portrait.md) — what someone does, where their energy goes, what they use, what they talk
-- about, how they decide and what they want, in short lines they can read, change and take out.
--
-- person_portrait  one row a person, only while they turned it on:
--   rev          changes with every write, so two at once never undo each other
--   since        nothing from before this (epoch ms) is read
--   days         the last 30 days as numbers: things done by group, messages by bot, how much went on each hour, words written
--   lines        what was read from what they told their bots, and what they wrote: { id, part, text, mark, from, at, n, first, last };
--                `at` is when the evidence was, never its words
--   gone         what they took out: its part and when its evidence was, never its words
--   hidden       the counted lines they took out, by the rule's name
--   tone         how they like to be written for, from a closed list
--   counted_day, read_day   their day it was last counted and last read on
--
-- Never here: anything from an app they connected, mail, payments, health, what they dictate, or the abuse signals (trust_*).
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write it. It goes with the account.
-- Run after 0151. It can be run again. Then PERSON_PORTRAIT=true.

create table if not exists public.person_portrait (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  rev          bigint not null default 0,
  since        bigint not null default 0,
  days         jsonb not null default '[]'::jsonb check (jsonb_typeof(days) = 'array'),
  lines        jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  gone         jsonb not null default '[]'::jsonb check (jsonb_typeof(gone) = 'array'),
  hidden       jsonb not null default '[]'::jsonb check (jsonb_typeof(hidden) = 'array'),
  tone         jsonb,
  counted_day  text not null default '',
  read_day     text not null default '',
  read_at      bigint not null default 0,
  updated_at   bigint not null default 0
);

alter table public.person_portrait enable row level security;
revoke all on public.person_portrait from anon, authenticated;
