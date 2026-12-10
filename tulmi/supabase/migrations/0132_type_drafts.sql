-- X0 Bot — what a person has typed in a chat's type box and not sent (src/drafts/store.ts, docs/drafts.md). It is kept on the account,
-- so it is still there after the app is closed and shows up on their other devices.
--
-- Run after 0131_site_research.sql. Can be run again. Until it is run, a read answers "nothing kept" and a write answers 503 not_kept:
-- the box works as it always did, it just forgets.
--
-- type_drafts   one row a person a box. `box` is the box's name ("talk", "chat.plan"). `value` is the words (a string, or a small object
--               of strings such as { text }); null means the box was emptied: the row is KEPT, with a new updated_ms, so their other
--               devices can learn it was emptied. An account deleted takes its rows with it. Written and read by the server with the
--               service key only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.type_drafts (
  user_id    uuid   not null references auth.users (id) on delete cascade,
  box        text   not null,
  value      jsonb,
  updated_ms bigint not null,
  primary key (user_id, box)
);

alter table public.type_drafts enable row level security;
