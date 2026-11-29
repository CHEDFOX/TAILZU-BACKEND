-- What a person's bot is for and not for, written when it is made or its job changes (src/bots/brief.ts), so Talk's
-- router can tell exactly what it does (src/bots/door.ts). Null until written; the router then reads its purpose and rules.
alter table public.bots add column if not exists brief jsonb;
