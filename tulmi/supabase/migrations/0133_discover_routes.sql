-- WHAT WAS FOUND ALONG A ROUTE, AND WHAT PEOPLE SAID ABOUT A PLACE IN A GIVEN MONTH.
--
-- A researched journey is dozens of page fetches and several model calls. Done per person it is too slow to wait
-- for and too expensive to ship. But two people going from London to the Namib in June share almost all of it, so
-- this is cached by WHERE AND WHEN rather than by who asked: the first person pays for the research and everyone
-- after gets it at once. The route library builds itself, the same way the card catalogue does.
--
-- `key` carries its own kind, so one table serves both and there is one thing to expire:
--   leg:<lat>,<lon>><lat>,<lon>:<month>   what is worth stopping for on that corridor that month
--   felt:<slug>:<month>                   what people who went in that month said
--
-- Coordinates are rounded before they reach the key (journey.ts), so "roughly London" and "roughly the Namib"
-- are one corridor and not ten thousand.
--
-- NOTHING HERE IS ABOUT A PERSON. No owner, no user id: it is a fact about a place, and two strangers asking the
-- same question get the same answer. That is what makes it safe to share and worth keeping.
create table if not exists public.discover_routes (
  key         text primary key,
  found       jsonb not null,
  made_at     timestamptz not null default now()
);

-- Forum advice ages: a road that was quiet in 2023 has a coach park now. Swept by age, oldest first.
create index if not exists discover_routes_made_at on public.discover_routes (made_at);

alter table public.discover_routes enable row level security;

-- Read by the server only (service role). There is no per-person row here to grant.
drop policy if exists discover_routes_service on public.discover_routes;
create policy discover_routes_service on public.discover_routes
  for all to service_role using (true) with check (true);
