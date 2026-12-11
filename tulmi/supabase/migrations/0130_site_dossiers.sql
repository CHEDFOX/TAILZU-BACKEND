-- Tailzu — what is known of a site, and of a person on it (src/sites/known.ts, src/sites/dossier, docs/sites.md "Knowing the site").
--
-- site_known: what a site is for and where its own search is, learned once from the first home page read and true for
-- everybody who connects that site. Nothing in it is about a person.
--
-- site_dossiers: for one person on one site, the little their pages taught: where it delivers to (area, city and postal code
-- only, never a street line), the ways they can pay, what they saved, what is in their cart (`facts`), and when each page
-- was last read and how it went (`marks`). Forgetting a site clears the row.
--
-- The server reads and writes both with the service key: row level security is on and no policy is given. Run after 0129.
-- It can be run again.

create table if not exists public.site_known (
  site       text primary key,
  category   text,
  search_url text,
  updated_at timestamptz not null default now()
);

alter table public.site_known enable row level security;

create table if not exists public.site_dossiers (
  owner_id   uuid not null references auth.users(id) on delete cascade,
  site       text not null,
  facts      jsonb not null default '{}'::jsonb,
  marks      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner_id, site)
);

alter table public.site_dossiers enable row level security;
