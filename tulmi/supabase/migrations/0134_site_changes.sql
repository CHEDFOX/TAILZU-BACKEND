-- Tailzu — when a site changes its pages (src/sites/changes.ts, docs/sites.md "When a site changes").
--
-- site_changes: for one page of one site (home, addresses, payments, saved, cart, orders), how it stands for everybody who
-- reads it: steady, changed (it no longer looks as it did, or its kept address lands elsewhere) or broken (changed, and reads
-- nothing; rested until one read probes it). `usual` is the page's usual shape: eight-letter hashes of its short control labels
-- ("track order", "add address") that two reads agreed on, never a page's words, items, prices or names. `reads` are the last
-- few reads, each with a hash of the reader's id (to count distinct readers) and how it went. Nothing in it is about a person.
--
-- The server reads and writes it with the service key: row level security is on and no policy is given. Run after 0133.
-- It can be run again.

create table if not exists public.site_changes (
  site       text not null,
  page       text not null,
  state      text not null default 'steady',
  since      timestamptz,
  usual      jsonb,
  usual_at   timestamptz,
  seed       jsonb,
  reads      jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (site, page)
);

alter table public.site_changes enable row level security;
