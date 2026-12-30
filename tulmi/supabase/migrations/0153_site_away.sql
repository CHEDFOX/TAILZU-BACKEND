-- A SITE THAT LETS NO SERVER IN (src/sites/open.ts, docs/sites.md "The sign-in is the account's").
--
-- away_until  a sign-in kept for the account is opened by the server for the bots a person made. A site that turned it away is left to the
--             person's own devices until then, so it is not knocked on at every check. Null: nothing has refused it.
--
-- Safe to run again.

alter table public.site_profiles add column if not exists away_until timestamptz;
