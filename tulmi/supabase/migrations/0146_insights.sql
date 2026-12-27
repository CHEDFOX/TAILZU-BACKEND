-- 0146: what the server tells the team about itself (src/insights, docs/insights.md): the map of its pipelines and the models behind
-- each step, and how every call to a model ended, counted. The team's dashboard (Xooteq Mail, "App insights") reads both, read only.
--
-- Run after 0145_errands.sql. Can be run again. Until it is run, nothing is written (each write fails and is dropped, said once an hour
-- in the log) and the dashboard shows the map it was shipped with and no call counts.
--
-- insight_manifest   one row per app ('x0'): the map as the running server is configured (body, the Manifest of src/insights/types.ts)
--                    and when that server wrote it (at_ms). Written shortly after boot and every six hours, so at_ms also says the
--                    server was up then.
-- insight_calls      one row per UTC day, door (brain, ask, writer, reader, speech, media), purpose ("talk.reply", "keybot"), model,
--                    outcome (ok, failed, timeout, empty, gone, invalid, stopped, skipped) and the provider's HTTP status when it
--                    refused (0 when there is none): how many tries ended that way (calls), how many of them were not the first choice
--                    for their call (fallbacks), their tokens, what they cost in US dollars, their milliseconds added up, and when the
--                    latest ended (last_ms).
--
-- Neither holds a person: no id, no word anybody said, no error message. So an account's deletion has nothing to take from them. The
-- counts are kept 180 days (the server's daily sweep). Written by the server with the service key only: row-level security is on with
-- no policy, as token_uses and cinema_model_record do. Times are epoch milliseconds.

create table if not exists public.insight_manifest (
  app    text   primary key check (char_length(app) <= 40),
  body   jsonb  not null,
  at_ms  bigint not null
);

alter table public.insight_manifest enable row level security;

create table if not exists public.insight_calls (
  day        date          not null,
  door       text          not null check (char_length(door) <= 20),
  purpose    text          not null check (char_length(purpose) <= 60),
  model      text          not null check (char_length(model) <= 80),
  outcome    text          not null check (char_length(outcome) <= 20),
  status     integer       not null default 0,
  calls      integer       not null default 0,
  fallbacks  integer       not null default 0,
  tokens_in  bigint        not null default 0,
  tokens_out bigint        not null default 0,
  usd        numeric(14,6) not null default 0,
  ms_total   bigint        not null default 0,
  last_ms    bigint        not null default 0,
  primary key (day, door, purpose, model, outcome, status)
);

alter table public.insight_calls enable row level security;

-- Adds a batch of counts onto their rows in one statement, so two servers adding together both count. `rows` is a JSON array of
-- { day, door, purpose, model, outcome, status, calls, fallbacks, tokens_in, tokens_out, usd, ms_total, last_ms }. Rows of one batch
-- that share a key are added up first (one statement may not touch a row twice), and the rows are written in the order of their key, so
-- two batches arriving together take the same rows in the same order and neither waits on the other for ever; a row without a day,
-- door, purpose, model or outcome is left out; a count below nothing counts as nothing. Returns how many rows it wrote.
create or replace function public.insight_calls_add(rows jsonb)
returns integer
language sql
as $$
  with given as (
    select
      (r->>'day')::date                              as day,
      left(r->>'door', 20)                           as door,
      left(r->>'purpose', 60)                        as purpose,
      left(r->>'model', 80)                          as model,
      left(r->>'outcome', 20)                        as outcome,
      coalesce((r->>'status')::integer, 0)           as status,
      greatest(coalesce((r->>'calls')::integer, 0), 0)      as calls,
      greatest(coalesce((r->>'fallbacks')::integer, 0), 0)  as fallbacks,
      greatest(coalesce((r->>'tokens_in')::bigint, 0), 0)   as tokens_in,
      greatest(coalesce((r->>'tokens_out')::bigint, 0), 0)  as tokens_out,
      greatest(coalesce((r->>'usd')::numeric, 0), 0)        as usd,
      greatest(coalesce((r->>'ms_total')::bigint, 0), 0)    as ms_total,
      greatest(coalesce((r->>'last_ms')::bigint, 0), 0)     as last_ms
    from jsonb_array_elements(case when jsonb_typeof(rows) = 'array' then rows else '[]'::jsonb end) as r
  ),
  summed as (
    select day, door, purpose, model, outcome, status,
           sum(calls)::integer as calls, sum(fallbacks)::integer as fallbacks, sum(tokens_in)::bigint as tokens_in,
           sum(tokens_out)::bigint as tokens_out, sum(usd) as usd, sum(ms_total)::bigint as ms_total, max(last_ms) as last_ms
    from given
    where day is not null and door <> '' and purpose <> '' and model <> '' and outcome <> ''
    group by day, door, purpose, model, outcome, status
  ),
  written as (
    insert into public.insight_calls as c (day, door, purpose, model, outcome, status, calls, fallbacks, tokens_in, tokens_out, usd, ms_total, last_ms)
    select day, door, purpose, model, outcome, status, calls, fallbacks, tokens_in, tokens_out, usd, ms_total, last_ms from summed
    order by day, door, purpose, model, outcome, status
    on conflict (day, door, purpose, model, outcome, status) do update
      set calls      = c.calls      + excluded.calls,
          fallbacks  = c.fallbacks  + excluded.fallbacks,
          tokens_in  = c.tokens_in  + excluded.tokens_in,
          tokens_out = c.tokens_out + excluded.tokens_out,
          usd        = c.usd        + excluded.usd,
          ms_total   = c.ms_total   + excluded.ms_total,
          last_ms    = greatest(c.last_ms, excluded.last_ms)
    returning 1
  )
  select count(*)::integer from written;
$$;

-- Only the server (the service key) may add to the counts: a person's own token must not be able to call this.
revoke all on function public.insight_calls_add(jsonb) from public, anon, authenticated;
grant execute on function public.insight_calls_add(jsonb) to service_role;
