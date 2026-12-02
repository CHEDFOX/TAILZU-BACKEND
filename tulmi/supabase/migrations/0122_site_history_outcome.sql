-- HOW THE LAST READ OF A SITE'S ORDERS PAGE WENT (src/sites/history/service.ts phoneRead): learned, same, signed_out or failed.
-- Shown on the Sites screen beside the site, so a read that keeps finding nothing is seen, and said why.
alter table public.site_history add column if not exists last_outcome text;
