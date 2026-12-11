-- Tailzu — what X0 researched before ordering something for a person (src/sites/research, docs/sites.md): the words they
-- asked with, what the site's own search offered for them, and the best of it with what buyers wrote. The phone's read of
-- the search page and the model's picks are untrusted until checked, so only checked fields are kept here, and every row
-- is read back through the same checks again.
--
-- `state` is reading | reviewing | done | failed | asking; `need` is "location" while a food order waits for an area.
-- `options` are the order options the card draws. Forgetting a site's history deletes its rows too. A row nobody finishes
-- is turned to failed when it is next looked at. Run after 0130. It can be run again.

create table if not exists public.site_research (
  id          uuid primary key,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  site        text not null,
  words       text not null,
  tz          integer not null default 330,
  state       text not null,
  need        text,
  brief       jsonb not null,
  candidates  jsonb,
  options     jsonb,
  looked      text,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);

create index if not exists site_research_owner_idx on public.site_research (owner_id, created_at desc);

alter table public.site_research enable row level security;
