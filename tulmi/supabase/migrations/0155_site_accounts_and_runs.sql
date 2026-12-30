-- X0 Bot — sites, the way in and the work (src/sites, docs/sites.md, docs/site-act.md).
--
-- site_known.sign_in   where a site's own sign-in was the last time somebody signed in to it: an address on the site, never a person's.
--
-- site_accounts        a person's OTHER accounts on a site. The one in use is the row in site_profiles, as ever; one put away waits here, kept the
--                      same way (`blob` is encrypted with CONNECTOR_TOKEN_KEY), and the two change places when they switch.
--
-- site_runs            a thing X0 is in the middle of doing on a site (sites/act), so a restart of the server does not lose its place. `body` is
--                      encrypted the same way. A row lasts a day.
--
-- The server reads and writes both with the service key: row level security is on and no policy is given. An account deleted takes its rows with it.
-- Run after 0154. Safe to run again. Until it is run there is one account a site, and a restart starts a task over.

alter table public.site_known add column if not exists sign_in text;

create table if not exists public.site_accounts (
  id         uuid primary key,
  owner_id   uuid not null references auth.users(id) on delete cascade,
  site       text not null check (char_length(site) <= 253),
  blob       text not null,
  who        text not null default '' check (char_length(who) <= 80),
  fails      int not null default 0,
  orders_url text,
  places     jsonb,
  used_at    timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists site_accounts_owner on public.site_accounts (owner_id, site);
alter table public.site_accounts enable row level security;

create table if not exists public.site_runs (
  id         text primary key check (char_length(id) <= 120),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  body       text not null,
  updated_at timestamptz not null default now()
);
create index if not exists site_runs_updated on public.site_runs (updated_at);
alter table public.site_runs enable row level security;
