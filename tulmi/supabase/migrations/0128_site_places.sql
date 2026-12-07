-- WHERE THINGS ARE ON A SITE A PERSON CONNECTED (src/sites/map.ts): their cart, their saved addresses, returns, help and the
-- rest, as the site's own links said while they were signed in. A list of { kind, label, url }, each an address on the
-- site's own host, not a secret, so it is kept beside the encrypted slip rather than inside it. Null: nothing read yet.
alter table public.site_profiles add column if not exists places jsonb;
