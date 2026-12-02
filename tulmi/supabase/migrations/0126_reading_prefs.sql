-- X0 Bot — the language a person reads the Wall in (src/wall/translate.ts, docs/wall.md "Translate"). The tiny translate mark under a
-- post asks which language the first time; from then on a tap translates into it at once; holding the mark asks again.
--
-- Run after 0125_token_uses.sql. Can be run again. Until it is run, translating still works but the choice is not kept: the card asks
-- every time.
--
-- reading_prefs   one row a person: translate_to, the language code (BCP 47, one of experience/languages.ts) they chose to translate
--                 into. An account deleted takes its row with it. Written and read by the server with the service key only:
--                 row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.reading_prefs (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  translate_to text not null check (char_length(translate_to) between 2 and 12),
  updated_ms   bigint not null
);

alter table public.reading_prefs enable row level security;
