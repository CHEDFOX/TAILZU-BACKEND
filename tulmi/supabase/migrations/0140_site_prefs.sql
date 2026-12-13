-- Tailzu — the country a person chose for their App-environment (src/sites/store.ts country, docs/sites.md "The directory").
--
-- site_prefs  one row per person: the country whose sites the directory offers first and whose addresses a site opens on
--             (an ISO 3166 code, "IN"). Set only by the person, from the sites page's country; null means "work it out" (the
--             phone number's country, then the device). Nothing else about where they are.
--
-- Row-level security is on with no policy, as the neighbouring tables do: the service key reaches it and nothing else does.
-- Run after 0139. It can be run again.

create table if not exists public.site_prefs (
  owner_id   uuid primary key references auth.users(id) on delete cascade,
  country    text check (country ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);

alter table public.site_prefs enable row level security;
