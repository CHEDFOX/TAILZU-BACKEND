-- /safety (docs/code-safety.md): a person's check of their own project for weak spots. One row a check, one row a file looked at
-- (the ledger: what was read, what does not apply, what could not be read and why), one row a finding.
-- No code is kept: a finding is a place (path, line), a fingerprint and our own words. A secret's value is never written, nor a hash of its line.
--
-- Safe to run again: every create is `if not exists`, every policy dropped first.

create table if not exists public.code_safety_runs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  project_id    uuid not null references public.code_projects (id) on delete cascade,
  audit_job_id  uuid references public.code_jobs (id) on delete set null,
  fix_job_id    uuid references public.code_jobs (id) on delete set null,
  status        text not null default 'starting' check (status in ('starting','auditing','ready','fixing','checked','stopped')),
  stage         text not null default 'list' check (stage in ('list','sweep','history','deps','threat','hunt','chain','refute','settle')),
  -- Something in reach was not looked at, and reading the rest can close it.
  partial       boolean not null default false,
  -- Goes up when the list of findings changes, so a yes is to the list the person saw.
  version       integer not null default 1,
  branch        text not null default '' check (char_length(branch) <= 255),
  -- The one commit that is read.
  sha           text not null default '' check (sha = '' or sha ~ '^[0-9a-f]{40}$'),
  is_public     boolean not null default false,
  rules_v       integer not null default 1,
  cursor        jsonb not null default '{}'::jsonb check (pg_column_size(cursor) <= 8192),
  threat        jsonb check (threat is null or pg_column_size(threat) <= 65536),
  whole         jsonb not null default '{}'::jsonb,
  counts        jsonb,
  gaps          jsonb not null default '[]'::jsonb check (jsonb_typeof(gaps) = 'array'),
  -- Files, calls, minutes and paise. The paise never leave the server.
  estimate      jsonb,
  fix_branch    text not null default '' check (char_length(fix_branch) <= 255),
  fix_round     smallint not null default 0 check (fix_round between 0 and 20),
  reason        text not null default '' check (char_length(reason) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  ended_at      timestamptz
);
create index if not exists code_safety_runs_project_idx on public.code_safety_runs (project_id, created_at desc);
create index if not exists code_safety_runs_user_idx on public.code_safety_runs (user_id);
-- One check at work per project.
create unique index if not exists code_safety_runs_live_idx on public.code_safety_runs (project_id) where status in ('starting','auditing','fixing');

create table if not exists public.code_safety_files (
  run_id     uuid not null references public.code_safety_runs (id) on delete cascade,
  path       text not null check (char_length(path) between 1 and 1000),
  blob_sha   text not null default '',
  size       integer not null default 0,
  kind       text not null,
  heat       smallint not null default 0 check (heat between 0 and 2),
  unread     text,
  swept      boolean not null default false,
  leads      jsonb not null default '[]'::jsonb,
  -- The doors in this file (line, kind, name, guarded) and the project's own files it imports. Names and places, never code.
  entries    jsonb not null default '[]'::jsonb,
  imports    jsonb not null default '[]'::jsonb,
  na         jsonb not null default '{}'::jsonb,
  lens       jsonb not null default '{}'::jsonb,
  -- For the coverage page: something in reach was not looked at.
  has_gap    boolean not null default false,
  primary key (run_id, path)
);

create table if not exists public.code_safety_findings (
  run_id      uuid not null references public.code_safety_runs (id) on delete cascade,
  no          integer not null check (no between 1 and 1000),
  fp          text not null check (fp ~ '^[0-9a-f]{32}$'),
  class       text not null,
  severity    text not null check (severity in ('now','soon','worth','know')),
  confidence  text not null check (confidence in ('confirmed','likely')),
  reach       text not null check (reach in ('anyone','signed_in','insider','none')),
  gain        text not null check (gain in ('everything','others_data','limited','hardening')),
  path        text not null check (char_length(path) between 1 and 1000),
  line        integer not null check (line >= 0),
  line_to     integer not null check (line_to >= line),
  blob_sha    text not null default '',
  span_hash   text not null default '',
  title       text not null check (char_length(title) <= 90),
  how         text not null default '' check (char_length(how) <= 700),
  impact      text not null default '' check (char_length(impact) <= 400),
  evidence    text not null default '' check (char_length(evidence) <= 400),
  fix         text not null default '' check (char_length(fix) <= 700),
  must        text not null default '' check (char_length(must) <= 200),
  trail       jsonb not null default '[]'::jsonb,
  touches     jsonb not null default '[]'::jsonb,
  found_by    text not null check (found_by in ('rule','model')),
  rule        text,
  finder      text,
  judge       text,
  who         text not null default 'xode' check (who in ('xode','person')),
  steps       jsonb not null default '[]'::jsonb,
  -- "path:line" of further places with the same flaw.
  also        jsonb not null default '[]'::jsonb check (jsonb_typeof(also) = 'array'),
  status      text not null default 'open' check (status in ('open','refuted','dismissed','yours_done','fixing','closed','still_open')),
  why         text not null default '' check (char_length(why) <= 300),
  part        integer,
  closure     jsonb,
  primary key (run_id, no),
  unique (run_id, fp)
);

alter table public.code_safety_runs enable row level security;
alter table public.code_safety_files enable row level security;
alter table public.code_safety_findings enable row level security;

-- Only the server reads and writes these (the service key). No policy at all: the paise of an estimate and our notes on a hole are not for a client to read past the app.
