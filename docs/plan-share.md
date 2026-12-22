# Sharing a plan

> "we need a option to share the plan with the friends and people … the plan can be shared so someone with no active plan can
> also work with the shared plan of other person … also a person can request the sharing in the app from friends and people from
> anyone. if the person wo has been requested have a plan they can share directly. if they dont — they have to buy and then can
> share with the person."

Asked how the shared use should be counted and how many people may be on one plan, the owner chose **one shared pot** and
**no limit on how many people**.

Everything here is behind one switch, `PLAN_SHARE`, **off**. With it off there is no new row, no new screen and no new
behaviour anywhere: `payerFor` answers "themselves" for everyone before it reads anything, and every route answers 404.

---

## 1. The idea in one paragraph

A plan is **a month's allowance of spend on one account** (`docs/bots-app.md` §12). Sharing it means other accounts draw on
**that same allowance**. There is no per-seat price and no seat count, because the allowance itself is the ceiling: sharing with
thirty people cannot cost more than sharing with one, it only empties sooner. Someone on your plan uses your month; nothing else
of yours is shared — not your chats, not your bots, not your things.

---

## 2. The rule everything hangs off

`tulmi/src/billing/planShare.ts`:

```ts
export interface Payer {
  /** The account the spend is metered against — the person, unless they are on someone else's plan. */
  userId: string;
  /** Set only when this is not their own plan. */
  sharedFrom?: { userId: string; name: string };
}

export function payerFor(userId: string): Promise<Payer>;
```

* **Their own live entitlement always wins.** `payerFor` only looks at `plan_shares` when the person has none of their own. A
  member who buys a plan stops drawing on anybody else's at once, and the row stays, so letting their own lapse puts them back.
* **A person may be on at most one plan.** The table's key is `(owner_id, member_id)`, which only stops the same pair twice, so
  the single-plan rule is enforced in the service: sharing with someone already on a plan is refused with *"They are already on a
  plan."* — **never whose**, because that is a fact about two other people's money.
* **A lapsed owner's rows stay and simply stop resolving**, so renewing brings everyone back without anybody asking again.
* **A held account** (abuse prevention, `docs/trust.md` §actions) draws on nobody's plan and lends to nobody.
* Cached the way `getEntitlement` is — short, in process — and cleared on every share, every unshare and **every entitlement
  change**, for the account and for everyone on its plan. A cache that outlives a "Stop sharing" is somebody spending money they
  were just taken off.

`payerNow(userId)` is the same answer with no round trip, for the one caller that cannot await (`Spending.record`); it returns
null when the answer is not cached yet, and the caller falls back to `payerFor`.

### 2a. Sharing can always be done; it only works with a plan that was paid for (22 Dec)

> "when some users share plans — the free usage cannot be used in the sharing (only real plan can be used in the sharing)"
>
> "sharing can be done — but it should only work when they have a plan"

Two rules, and they are different things:

1. **Free use is each person's own.** What is shared is a plan that was paid for, never free use.
2. **Sharing is never refused for want of a plan.** Anyone may share with anyone they share a space with. Without a paid plan
   the share is **kept**, nobody is put on anything, and it starts working by itself the moment a plan is paid.

**Which plans are free.** "Has a plan" used to mean "has a live entitlement", and a plan can be live without anybody having
paid for it; shared, that is free use with no ceiling (one free week, handed to thirty). A live plan is **free**
(`Entitlement.free`, `billing/entitlements.ts freePlanOf`) when it is:

| | How it is known |
|---|---|
| `trial` — the store's free trial, or an introductory period priced at nothing | RevenueCat's `period_type` (`TRIAL`; `INTRO` with `price` 0), kept in `entitlements.period` (migration `0144_entitlement_period.sql`), and read off the subscriber when RevenueCat is asked directly |
| `trial` — a Razorpay subscription authenticated and not yet charged (a start date in the future is Razorpay's trial) | its status, `authenticated` (`billing/razorpay.ts`) |
| `gift` — access that was given rather than bought | a `PROMOTIONAL` period or the promotional store, or RevenueCat's temporary grant while a purchase cannot yet be checked with the store |

Everything else is paid, including a paid introductory price and a prepaid period. A sandbox or test-mode purchase counts
where it is let in at all (`REVENUECAT_ALLOW_SANDBOX`, Razorpay's test keys): that is the owner saying test purchases are
plans for now, and sharing could not be tried before launch otherwise.

**What sharing does, by what the sharer has** (`billing/planShare.ts shareOrKeep`):

| The sharer has | Pressing "Share my plan" | The other person |
|---|---|---|
| a plan that was paid for | they are on it now (`plan_shares`) | told at once ("You're on a shared plan") |
| no plan, a free trial, or a plan that was given | **kept**: a row in `plan_share_asks` in the state `given` (or their own ask, `promised`, when they had asked). Nothing in `plan_shares`, so nobody draws on anything | not told yet; their own page says who shared with them and that it starts when that person's plan does |
| …and then a plan is paid for | every kept share becomes a real one (`settlePromisedAsks`, on the grant) with nothing pressed again | told then, once |

* **`given` is not an ask.** Nobody asked for it, so it is not one of the open states: it does not stop the person asking
  somebody else, is never shown as their ask (`asked`), and is not held to the one-open-ask rule. If they are on another
  plan by the time the sharer pays, the kept share simply does not land, and is tried again at the next grant.
* **It can be taken back.** `DELETE /plan/share/:memberId` stops a share and takes back a kept one with the same button
  (`stopSharingWith`): closed as the sharer's own (`withdrawn`), never as a "Not now", so the person may ask again at once.
* **An ask answered "share" with no paid plan** is a yes all the same: kept as `promised`.
* **People already on a plan draw on their own while it is not paid** (`resolvePayer`: lapsed, or replaced by a free trial).
  The rows stay, and everyone is back the moment it is paid.
* **A free plan is still its holder's own** (`hasOwnPlan`): they are metered on it, nobody can put them on another plan, and
  they do not ask for one (`has_plan`).
* **The one place that still refuses** is the ask's notification (`mustHavePlanToShare`: 409 `no_plan`, or `free_plan` with
  *"A free trial can't be shared. You can share your plan once it has been paid for."*). Its Share button runs with the app
  shut and has no screen to say "not yet" on, so keeping a promise there would leave the owner believing somebody had been
  put on something. The ask stays waiting for its card, which does keep it.

**The view** (`PlanShareView`): `canShare` is "sharing works now" (a paid plan); `freePlan` (`"trial"` or `"gift"`) says why
not when the plan is live and free; `waiting` is who the person shared with before having a plan; `offered` is who shared with
them. **The screens**: "Sharing your plan" is on Plan and billing with or without a plan, with a row for each person
waiting ("Starts when your plan does", and Stop sharing), "Share with someone", and one line that says when it starts:
*"You can share now. It starts working once you have a plan."* (on a free trial and with a given plan it says why). The share
page and a person's page offer sharing the same way, and the word after is "Shared. It starts when you have a plan." An ask's
card on a free trial reads "Share when it's paid". Someone whose own plan is free is not offered "Ask someone to share
theirs", because they have one.

**The migration.** `0144_entitlement_period.sql` adds `entitlements.period`. Null on every row that exists, which reads as
paid: nobody already sharing is cut off by it. The server writes the column only when it is there (it retries without it), so
it runs before the migration is applied; **until it is, a store's free trial cannot be told from a paid month**, and only a
given plan and an uncharged Razorpay subscription are held back. The `given` state needs no migration (the column is text).

---

## 3. Where the resolution happens, and why it cannot be forgotten

`tulmi/src/you/limits.ts` keys the whole meter on the payer, at **two points and no others**:

| | |
|---|---|
| `Spending.read(userId)` | every READ of the meter. It resolves the payer first and then reads, caches and keys everything under that id: the entitlement, the plan, the billing anchor, the spend rows and the Xode jobs. Thirty people on one plan share one cached read of one month |
| `Spending.record(userId, …)` | every WRITE. The cost is written against the payer's account, with `by` naming the person it was really for |

There is no other way into the meter. `usage`, `leftToSpend`, `refusal`, `burning`, `gate`, `quota` and the job hook
`holdJobsToUsage` all go through `read`; `recordUsd` and the cost sink go through `record`. A method written next year that does
not call one of them has no meter to key wrongly, which is the point of putting it there rather than at each caller: resolution
happens **exactly once per request** and a new caller cannot forget it.

Two details follow from one pot:

* **The month's boundary** is the payer's. A member reads the owner's cycle on the owner's clock, because one allowance cannot
  turn over at two different moments. Their own month is still on their own clock, exactly as before.
* **Xode jobs** keep their spend on their own row (`code_jobs.spent_paise`), not in `you_spend`, so a shared month also reads the
  jobs of the people on it (`jobsOf`, at most 25 of them — a bound, not a seat count).

---

## 4. The data (migration `0096_plan_share.sql`)

```sql
create table public.plan_shares (
  owner_id   uuid not null references auth.users(id) on delete cascade,
  member_id  uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, member_id)
);
create index plan_shares_member_idx on public.plan_shares (member_id);

create table public.plan_share_asks (
  id          uuid primary key default gen_random_uuid(),
  asker_id    uuid not null references auth.users(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  about       text,          -- "Diwali party": the second line of the card. Never required.
  state       text not null default 'waiting',
  created_at  timestamptz not null default now(),
  answered_at timestamptz
);
create unique index plan_share_asks_open_idx
  on public.plan_share_asks (asker_id, owner_id) where state in ('waiting', 'promised');
create index plan_share_asks_owner_idx on public.plan_share_asks (owner_id, state);
```

An ask's `state` is `waiting` (they have not answered), `promised` (they said yes and have no plan yet — it becomes a share the
moment they buy one), or one of the finished three, `shared` / `declined` / `withdrawn`.

Row level security is on with **no policy** on both tables, so the server's service key is the only thing that reads or writes
them — the same pattern as `plan_busy` and `reminders_gone` (0094) and `rooms` (0091). Rows go with the account from both ends.

The migration also adds **one column to `you_spend`**: `by uuid`, the person on a shared plan a row was really for, null on every
row that is the account's own (which is every row that exists today). The spend of everyone on a plan is written against the
owner, because one pot cannot be added up from thirty places on every request; `by` is what lets the owner's own screen say
"Rahul · Used 12% this month" without the member's account being charged. Both reads and writes fall back to the old shape when
the column is not there yet, so the server runs before the migration is applied.

---

## 5. The routes

Under the app's bots prefix, `/v1/botsapp/bots` (`tulmi/src/routes/bots/botsPlanShare.ts`):

| | |
|---|---|
| `GET /plan/share` | `PlanShareView`: who is on my plan with each one's share of the month, or whose plan I am on; who I could share with; asks waiting for me; my own ask |
| `POST /plan/share` | `{ memberIds: string[] }` → share with them: on my plan now when it is paid for, kept (`waiting`) until it is otherwise (section 2a) |
| `DELETE /plan/share/:memberId` | stop sharing with one person, or take back a share still waiting for my plan |
| `DELETE /plan/share/mine` | leave the plan I am on (`mine` is never an account id, so the two never collide) |
| `POST /plan/share/ask` | `{ ownerId, about? }` → ask someone |
| `PUT /plan/share/ask/:id` | `{ decision: "share" \| "promise" \| "decline" }`, or `"withdraw"` on my own ask |

Every one of them refuses politely:

* **`PLAN_SHARE` off** (or the account is not in `PLAN_SHARE_USERS`, when that list names anyone) → 404 `plan_share_off`.
* **The two share no space** → 403 `not_connected`, *"You can only share with people you share a space with."*
* **The asker already has a plan** → 409 `has_plan`. **The target is already on one** → 409 `already_shared`, *"They are already
  on a plan."*, never whose. **A sharer with no paid plan is not refused**: the share is kept until they have one (section 2a). Only the
  ask's notification answers 409 `no_plan` / `free_plan`.
* **Either account is held by signals** (`trust/actions.ts` `heldFreeUse`) → 403 `not_now`, *"That can't be done right now. Try
  again later."* — and nothing anywhere says why.
* **"Not now" is quiet**: the asker is told only that nothing is waiting, never a reason, and the same person cannot be asked
  again for a week (`asked_recently`).

### 5.1 Answering from the notification

The ask's push (`plan_share_ask`) carries the category `x0_plan_share` — two buttons, **Share** and **Not now**, and never a
third — and the one ask it is about, as `psa:<askId>` on its `data.item` (`tulmi/src/widgets/items.ts`). Both buttons post to
`POST /v1/widgets/act`, the one door every notification's button posts to, and land back in this file through
`billing/planShareActs.ts`, so a tap does exactly what the same button on the Activity card does, with the same checks and the
same quiet "Not now". A second tap is harmless: the first answer is replayed (`repeat: true`), and the other button on an ask
that has been answered, promised or withdrawn is refused with 409 `not_waiting`. An ask that is not this person's is 404 `not_found`,
the same answer anybody gets for an ask that has gone.

**Share may only share.** On the card, someone on Free is given "See plans and share": it promises the share and opens the
plans screen. A notification's button runs with the app shut and has no screen to open, so promising there would take the ask
out of Activity and leave the owner believing they had shared when nobody had been put on anything. It refuses instead, with
the route's own 409 `no_plan`, and the ask stays waiting for the card — which does have a plans screen to open.

With `PLAN_SHARE` off: the category is not registered with the phone, no push of the kind is ever raised, and the act door is
not there either, so nothing a phone still holds can answer anything.

The payload both halves of the app are built to is `PlanShareView` in `shared/types/api.ts`.

Who may be reached is the same rule messaging and tasks use: everyone the viewer still shares a space with, nobody across a
block, each with their tiny bot as the first space they share has them (`botsBots/threads.ts` `looksKnown` /`contacts()`, drawn
by `botsBots/personLook.ts`).

---

## 6. When a plan is bought

`billing/entitlements.ts` fires `onEntitlementChange` from `forgetEntitlement`, which every grant and every revoke already passes
through — RevenueCat's webhook (`applyRevenueCatEvent`) and Razorpay's (`syncSubscription`, `cancelForUser`) alike. Two things
follow a grant:

1. the payer cache is cleared for that account **and for everyone on its plan**, because what each of them may spend has changed;
2. every `promised` ask by that account becomes a real share and the asker is told (`settlePromisedAsks`).

That is the whole of the owner's *"if they don't have a plan they have to buy and then can share"*: the person presses one
button, buys a plan, and the share they promised is waiting when the payment lands. Nobody has to come back to a screen.

---

## 7. What is deliberately not possible

* **No price anywhere but the plans screen.** Nothing in this feature shows money, and nothing about it is sold: there is no
  seat, no tier and no upgrade for sharing. The only number any screen is given is a share of the month.
* **No new way to reach a person.** Spaces only: no email field, no invite link, no code. A plan cannot be handed to a stranger.
* **Nothing is unlocked by anything the client says.** The share is read on the server, on every request.
* **Nothing about another person's money is ever shown**: not their plan's name, their spend or their renewal date. The single
  exception is `hasPlan`, a yes/no, and only so the right row can be drawn on their page.
* **Whose plan somebody is on is never told to anyone but them.** "They are already on a plan." names nobody.
* **A held account may neither share, be shared with, nor ask**, and is told nothing about why.
* **Two plans at once is impossible**, and a member's own plan always wins over a shared one.
* **Free use is never shared.** Not the free plan's month, and not a plan that is live without having been paid for.
  Sharing can still be done by anyone; it works once there is a plan that was paid for (section 2a).

---

## 8. The switch

| | |
|---|---|
| `PLAN_SHARE` | **false.** Off: `payerFor` always answers "themselves", every route answers 404, and nothing changes for anyone |
| `PLAN_SHARE_USERS` | a comma-separated list of account ids. Set, only those accounts may share, be shared with or ask, even with `PLAN_SHARE` on. Empty (the default) means the switch alone decides |

Both in `tulmi/src/config.ts` and `tulmi/.env.example`, in the shape of the other `*_USERS` settings. The tables are
migration 0096; with the switch on and the tables missing, every route answers politely and `payerFor` answers "themselves".

Tested in `tulmi/tests/plan-share.test.ts` (the notification's two buttons included), `tulmi/tests/plan-share-paid.test.ts`
(which plans are free; a share without a paid plan accepted and kept, moving nobody, starting when the plan is paid, and
taken back; people on a plan while it is free; the notification's refusal; the view and the screens' words) and `tulmi/tests/widgets.test.ts` (the item and the push that carries it).
