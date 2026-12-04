-- WHERE A PERSON'S ORDERS ARE ON A SITE THE CATALOG DOES NOT KNOW (src/sites/ordersPage.ts): found on the site itself, from its
-- own "Your orders" / "My bookings" link, once they are signed in. An address on the site's own host, not a secret, so it is
-- kept beside the encrypted slip rather than inside it. Null: not found yet, or a catalog site (src/sites/catalog.ts orders).
alter table public.site_profiles add column if not exists orders_url text;
