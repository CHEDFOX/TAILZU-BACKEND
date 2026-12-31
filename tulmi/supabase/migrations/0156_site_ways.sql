-- X0 Bot — what worked on a site before (src/sites/act/ways.ts, docs/site-act.md "Learning a site").
--
-- site_ways   the way X0 got a thing done on a site for a person: the pages and what was pressed, so the next time starts knowing it. `body` is
--             encrypted with CONNECTOR_TOKEN_KEY, as their sessions are; `key` is a hash of the kind of thing it was, so the same one again
--             takes its place. The newest twelve a site are kept, and all of them go when the person signs out of the site.
--
-- The server reads and writes it with the service key: row level security is on and no policy is given. An account deleted takes its rows with it.
-- Run after 0155. Safe to run again. Until it is run nothing is learned, and everything works as before.

create table if not exists public.site_ways (
  owner_id   uuid not null references auth.users(id) on delete cascade,
  site       text not null check (char_length(site) <= 253),
  key        text not null check (char_length(key) <= 64),
  body       text not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, site, key)
);
create index if not exists site_ways_owner on public.site_ways (owner_id, site, updated_at desc);
alter table public.site_ways enable row level security;
