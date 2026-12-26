-- 0147: what the public key could still reach.
--
-- The anon key is in every app and on the site, so whatever `anon` and `authenticated` may do over PostgREST, anybody may do. The server
-- uses the service role, which none of this touches. Safe to run again.

-- ---------------------------------------------------------------- functions that run as their owner
-- claim_username() takes the person as an argument and passes the row rules: anybody could rename anybody. Only the server calls it.
revoke all on function public.claim_username(uuid, text) from public, anon, authenticated;
revoke all on function public.make_username() from public, anon, authenticated;
grant execute on function public.claim_username(uuid, text) to service_role;
grant execute on function public.make_username() to service_role;

-- ---------------------------------------------------------------- views that read past the row rules
-- A view reads as its owner unless it is told not to: everybody's usage and keyboard sessions were in these two.
alter view public.usage_monthly set (security_invoker = true);
alter view public.keyboard_quality set (security_invoker = true);
revoke all on public.usage_monthly from anon, authenticated;
revoke all on public.keyboard_quality from anon, authenticated;

-- ---------------------------------------------------------------- usage only grows
-- A person may add their own usage row (0003), and a negative one gave the allowance back. NOT VALID: the rows there are stay as they are.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'usage_events_not_negative') then
    alter table public.usage_events add constraint usage_events_not_negative check (audio_seconds >= 0 and word_count >= 0) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------- a person's own profile, but for their name
-- The username is given out by claim_username() alone. Everything else a person may change about themselves stays theirs to change.
revoke insert, update on public.profiles from anon, authenticated;
grant insert (user_id, language, onboarded, onboarded_at, full_name, gender, updated_at),
      update (user_id, language, onboarded, onboarded_at, full_name, gender, updated_at, last_seen_at)
  on public.profiles to authenticated;
