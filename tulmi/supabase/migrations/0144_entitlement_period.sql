-- 0144: WHAT KIND OF PERIOD AN ENTITLEMENT IS IN (docs/plan-share.md section 2a).
--
-- A plan can be live without having been paid for: the store's free trial, or access that was given rather than bought.
-- Such a plan is its holder's own in every way but one: it cannot be shared (billing/planShare.ts hasPaidPlan). Free use is
-- each person's own, and a free week handed to any number of people would be free use with no ceiling.
--
-- RevenueCat says which on every event (`period_type`: TRIAL, INTRO, NORMAL, PROMOTIONAL, PREPAID); this is where it is
-- kept. Null on every row that exists today, which reads as paid: nobody already sharing is cut off by this migration.
-- The server writes the column only when it is here (it retries without it), so it runs before this is applied; until
-- then a free TRIAL cannot be told from a paid month, and only a given plan (the promotional store) is refused.

alter table public.entitlements add column if not exists period text;

comment on column public.entitlements.period is
  'RevenueCat period_type of the latest event that named one: TRIAL (not paid for: cannot be shared), INTRO, NORMAL, PROMOTIONAL, PREPAID. Null: not recorded, read as paid.';
