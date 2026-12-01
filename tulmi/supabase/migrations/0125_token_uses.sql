-- X0 Bot — the token log (src/usage/tokens.ts, docs/tokens.md): every model call a person's use made, as tokens, so the Usage page can
-- show how many tokens they used today and this month, and let them open that by task and by request.
--
-- Run after 0124_watch_learning.sql. Can be run again. Until it is run, nothing is written (each batch's write fails and is dropped) and
-- the Usage page shows no tokens.
--
-- token_uses   one model call: whose (user_id), when (at_ms), the task it was for (task_key: "job:<id>" for a Xode job, "f:<part>" for
--              a part of X0 Bot; task_label its name), the request it was part of (request_id), why in a word (purpose, e.g.
--              "cinema.watch.describe"), the model, and the tokens: read (tokens_in), written (tokens_out), of those read the ones from the
--              provider's cache (tokens_cached), of those written the thinking (tokens_reasoning). NEVER a word of what was sent or answered.
--
-- Kept 90 days (the server's daily sweep). An account deleted takes its rows with it. Written and read by the server with the service key
-- only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.token_uses (
  id               uuid primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  at_ms            bigint not null,
  task_key         text not null check (char_length(task_key) <= 80),
  task_label       text not null default '' check (char_length(task_label) <= 120),
  request_id       text not null check (char_length(request_id) <= 120),
  purpose          text not null default '' check (char_length(purpose) <= 60),
  model            text not null default '' check (char_length(model) <= 80),
  tokens_in        integer not null default 0 check (tokens_in >= 0),
  tokens_out       integer not null default 0 check (tokens_out >= 0),
  tokens_cached    integer not null default 0 check (tokens_cached >= 0),
  tokens_reasoning integer not null default 0 check (tokens_reasoning >= 0)
);
create index if not exists token_uses_user_idx on public.token_uses (user_id, at_ms desc);
create index if not exists token_uses_task_idx on public.token_uses (user_id, task_key, at_ms desc);
create index if not exists token_uses_request_idx on public.token_uses (user_id, request_id);
create index if not exists token_uses_sweep_idx on public.token_uses (at_ms);

alter table public.token_uses enable row level security;
