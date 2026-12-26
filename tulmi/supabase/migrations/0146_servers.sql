-- X0 Bot — a person's own servers (src/servers, docs/servers.md): the machines X0 may look at and, asked each time, change.
--
-- Run in your Supabase SQL editor. It needs 0049 and 0066 (device_links), and can be run again. While it has not run, no server can be
-- connected; nothing else changes.
--
-- servers  one row per server a person connected.
--   how          'agent'  xode runs on it and keeps a connection open to X0. token_hash is the SHA-256 of its key, never the key
--                'ssh'    X0 connects in. host, port and username say where; secret_enc is the private key, encrypted with
--                         CONNECTOR_TOKEN_KEY; public_key is the line for that account's authorized_keys; host_key is the server's own
--                         key as first seen, and a server that shows another one is not talked to
--   look_only    X0 may read there and change nothing
--   ready        it has answered at least once
--   removed_at   taken out by the person. The row stays with its secret gone, so an agent still knocking is told to stop
--
-- device_links.kind also takes 'server': `xode server connect` asks with a code, as a terminal's sign-in does.
--
-- Written by the server with the service key only. No policy: a person's own token can neither read nor write it. Rows go with
-- the account.

create table if not exists public.servers (
  id            uuid primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 48),
  how           text not null check (how in ('agent', 'ssh')),
  token_hash    text unique,
  host          text,
  port          integer check (port between 1 and 65535),
  username      text,
  secret_enc    text,
  public_key    text,
  host_key      text,
  look_only     boolean not null default false,
  os            text,
  ready         boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz,
  removed_at    timestamptz
);

-- Two servers of one person never share a name: a change is asked for by the server's name.
create unique index if not exists servers_name_idx on public.servers (user_id, lower(name)) where removed_at is null;

alter table public.servers enable row level security;

alter table public.device_links drop constraint if exists device_links_kind_check;
alter table public.device_links add constraint device_links_kind_check check (kind in ('app', 'cli', 'server'));
