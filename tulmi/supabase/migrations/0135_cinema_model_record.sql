-- 0135: the cinema bot's record of its models (src/cinema/record.ts, docs/cinema.md "The record").
--
-- cinema_model_record   one row per model and kind of work ('still', 'take' or 'picture'): how many of that model's work the eye checked,
--                       how many passed, the sum of their means (0 to 10), how many named each of the faults that are the model's own
--                       doing (identity, anatomy, morph, physics, artifact), and how many times the maker refused outright. The router
--                       reads it to settle close calls and to let a newer model earn its part (bounded; record.ts says how).
--
-- It holds no person: a model's id, a kind of work and counts, nothing else, so an account's deletion has nothing to take from it. Written
-- and read by the server with the service key only: row-level security is on with no policy, as the neighbouring tables do.

create table if not exists public.cinema_model_record (
  model       text        not null check (char_length(model) <= 200),
  work        text        not null check (work in ('still', 'take', 'picture')),
  checks      integer     not null default 0,
  passes      integer     not null default 0,
  score_sum   numeric     not null default 0,
  f_identity  integer     not null default 0,
  f_anatomy   integer     not null default 0,
  f_morph     integer     not null default 0,
  f_physics   integer     not null default 0,
  f_artifact  integer     not null default 0,
  refused     integer     not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (model, work)
);

alter table public.cinema_model_record enable row level security;

-- Adds to a model's row in one statement, so two servers adding together both count.
create or replace function public.cinema_model_seen(
  p_model text, p_work text, p_checks integer, p_passes integer, p_score numeric,
  p_identity integer, p_anatomy integer, p_morph integer, p_physics integer, p_artifact integer, p_refused integer
)
returns void
language sql
as $$
  insert into public.cinema_model_record as r (model, work, checks, passes, score_sum, f_identity, f_anatomy, f_morph, f_physics, f_artifact, refused, updated_at)
  values (p_model, p_work, greatest(p_checks, 0), greatest(p_passes, 0), greatest(p_score, 0),
          greatest(p_identity, 0), greatest(p_anatomy, 0), greatest(p_morph, 0), greatest(p_physics, 0), greatest(p_artifact, 0), greatest(p_refused, 0), now())
  on conflict (model, work) do update
    set checks     = r.checks     + excluded.checks,
        passes     = r.passes     + excluded.passes,
        score_sum  = r.score_sum  + excluded.score_sum,
        f_identity = r.f_identity + excluded.f_identity,
        f_anatomy  = r.f_anatomy  + excluded.f_anatomy,
        f_morph    = r.f_morph    + excluded.f_morph,
        f_physics  = r.f_physics  + excluded.f_physics,
        f_artifact = r.f_artifact + excluded.f_artifact,
        refused    = r.refused    + excluded.refused,
        updated_at = now();
$$;

-- Only the server (the service key) may add to the record: a person's own token must not be able to call this.
revoke all on function public.cinema_model_seen(text, text, integer, integer, numeric, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.cinema_model_seen(text, text, integer, integer, numeric, integer, integer, integer, integer, integer, integer) to service_role;
