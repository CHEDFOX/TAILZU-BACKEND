-- 0138: THE BOOK (src/book; docs/book.md) — what a person tells their bots to keep, by kind, read back exactly.
--
-- book_entries  one row an entry: money between them and one other person (each row one signed movement, in minor units: paise,
--               cents), a thing lent or borrowed, a date, a promise, where something is, a line about someone, or a note.
--               `who` is the other person's key (src/book/words.ts personKey) so "Rahul" and "rahul bhai" are one person.
--
-- The person may READ their own rows; the server writes with the service key only. It goes with the account (cascade).
-- Run after 0137. It can be run again.

create table if not exists public.book_entries (
  user_id  uuid not null references auth.users (id) on delete cascade,
  id       text not null,                       -- 8 characters, a-z 0-9: what a bot names to change or forget an entry
  kind     text not null,                       -- money | thing | date | promise | where | person | note
  person   text,                                -- the other person as they said it
  who      text,                                -- that person's key: lower case, no honorifics
  what     text not null default '',
  amount   bigint,                              -- money only: minor units, signed (+ they owe the person more, - the person owes them more)
  currency text,                                -- money only: ISO 4217
  way      text,                                -- money: lent | borrowed | got_back | paid_back; thing: lent | borrowed; promise: mine | theirs
  place    text,                                -- where only
  day      text,                                -- "YYYY-MM-DD", or "--MM-DD" when it comes round every year
  yearly   boolean not null default false,
  done     boolean not null default false,
  at       timestamptz not null default now(),  -- when it was kept
  by       text not null default 'you',         -- which bot kept it, "you" (the screen) or "quick" (Talk's rules)
  primary key (user_id, id)
);
do $$ begin
  alter table public.book_entries add constraint book_entries_kind
    check (kind in ('money', 'thing', 'date', 'promise', 'where', 'person', 'note'));
exception when duplicate_object then null; end $$;
create index if not exists book_entries_at_idx on public.book_entries (user_id, at desc);
create index if not exists book_entries_kind_idx on public.book_entries (user_id, kind);
create index if not exists book_entries_who_idx on public.book_entries (user_id, who);

alter table public.book_entries enable row level security;
drop policy if exists book_entries_own on public.book_entries;
create policy book_entries_own on public.book_entries for select using (auth.uid() = user_id);
