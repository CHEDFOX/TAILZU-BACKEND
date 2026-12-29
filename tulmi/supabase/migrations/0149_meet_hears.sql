-- X0 Bot — what is spoken in a person's calls (src/meet, docs/meet.md "How it hears"): 'en' English, 'any' any language, two in one sentence too.
-- Null: they haven't said, and the server's own default is used.
--
-- Run in your Supabase SQL editor after 0148. It can be run again.

alter table public.meet_settings add column if not exists hears text;
do $$ begin
  alter table public.meet_settings add constraint meet_settings_hears check (hears in ('en', 'any'));
exception when duplicate_object then null; end $$;
