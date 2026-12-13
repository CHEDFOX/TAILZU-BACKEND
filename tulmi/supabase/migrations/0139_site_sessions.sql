-- Tailzu — a site sign-in per device, synced through the account (src/sites/store.ts, docs/sites.md "The sign-in is the account's").
--
-- site_sessions  one row per person per site per DEVICE: the cookies and storage that device's site view holds for the site,
--                encrypted with CONNECTOR_TOKEN_KEY exactly as site_profiles.blob is. `device` is a hash of the sign-in the
--                device's requests carry (the Supabase session id), never the id itself and never anything about the device.
--                site_profiles.blob stays the account's newest copy, which a device with no copy of its own starts from.
--
-- A row goes when its login goes (disconnect deletes the login, so every device's copy goes with it) and when the account goes.
-- Row-level security is on with no policy, as the neighbouring tables do: the service key reaches these and nothing else does.
-- Run after 0138. It can be run again.

create table if not exists public.site_sessions (
  owner_id   uuid not null,
  site       text not null,
  device     text not null,
  blob       text not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, site, device),
  foreign key (owner_id, site) references public.site_profiles(owner_id, site) on delete cascade
);

alter table public.site_sessions enable row level security;
