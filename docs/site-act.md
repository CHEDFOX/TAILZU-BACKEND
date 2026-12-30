# X0 doing a thing on a site

Behind `CLOUD_BROWSER`, like the rest of sites. Migration 0155 keeps a run through a restart. Needs `CONNECTOR_TOKEN_KEY` (the task is sealed with it) and, on the phone, a
bundle that declares `SiteViewAct` (JavaScript only: an update brings it).

"Cancel my red cap order on Myntra." The bot puts one button under its answer. One tap opens the site on their phone, signed in as them,
and X0 works it while they watch, until the site itself says it is done.

## The loop

```
the phone looks at the page  →  the server decides what to do on it  →  the phone does it  →  the phone looks again
```

**As few looks and calls as it takes** (30 Dec 2026). What is plain from one look is one answer: every box of a form, a choice, and the
press that sends it (`then`), done one after another on that look. Each is held to the rules below on its own: the first that needs a yes, or
is theirs, ends it there, and a press is always last, since what comes after it is another page. A page says how long it has stood still
(`page.ts` `still`), so one that has is read at the first look; one still drawing, or that has not moved since the step, is looked at
again.

| Part | Where |
|---|---|
| The task: what is wanted, in words, sealed for its owner, six hours | `tulmi/src/sites/act/token.ts` |
| The look (the page as text, each thing that can be used numbered where it stands) and the steps, as scripts the phone runs | `sites/act/page.ts` |
| One model call a look, the role `site_act`, the page as fenced data | `sites/act/decide.ts`, `principles/roles.ts` |
| What a step may do | `sites/act/guard.ts` |
| The run: settling, noticing, waiting, ending | `sites/act/service.ts` |
| Where a run had got to, kept | `sites/act/keep.ts` (`site_runs`) |
| Which sites and which account a bot's ask is about | `bots/siteLegs.ts` |
| What it knows before it starts, and who hears how it went | `sites/act/wire.ts` |
| The routes | `routes/bots/botsSiteAct.ts` |
| The screen, and the panel the order screen shares | `experience/bots/screens/sites/act.ts` |
| The bots' tools: `site_do` (every bot but a made one), `site_act` (a made bot, on sites its owner let it act on) | `bots/tools.ts`, `bots/blueprint/tools.ts` |
| The phone | `TAILZU-FRONTEND/app/src/sdui/components/SiteView.tsx`, `siteViewCore.ts` (mode `act`) |

Steps are never written in advance. The button is called something else, a drawer opens, the thing is out of stock: only a look at the page
knows. An earlier version sealed up to twelve steps nobody had checked against a page, and stopped without a word at the first that did not match.

## What is theirs, always

The rules are code (`guard.ts`), and the stricter of two readings holds: what the model says a press is, and what the words on the button say.
The model can only make a step more careful.

- **Never X0's:** paying, the button that places an order or a booking, a password, a code, a card box, closing an account. X0 stops, says what
  to press, and keeps watching: after a sign-in it goes on by itself, and when the site says the order was placed it says so.
- **One yes first:** cancelling, returning, deleting, sending, saving, anything that changes something of theirs. The yes covers that one
  change, and the site's own form or "are you sure" after it. The same button a second time is asked about again.
- **Free:** looking, searching, filters, the cart, a wishlist, a coupon, choosing how to pay (not paying).
- A phone number, an address or an email nobody gave is not typed; it is asked for. Only pages of that site are opened.

The one order X0 may place itself is cash on delivery with `SITE_COD_PLACE` on, and that keeps its own fixed script
(`sites/history/checkout.ts`), where each word on the page is checked before the last press.

## Honest about how it went

"Done" needs words copied from the page, checked against it here. Without them it looks again, twice, and then says it could not see the site
confirm it. A step that changed nothing is known to have changed nothing; the same one is not tried a third time. A run ends after 45 steps
or ₹15 of model calls, in words. What came of it goes into the chat it was asked in, and under "Done for you" on the site's page.

## Across sites

"Find when my flight lands and book a cab for then." One ask, one button: `site_do` takes what comes after in `then`, up to three, each a site
they are signed in to (a made bot: each one its owner lets it act on). All are checked before the button is offered. When the first is done
**and the page showed it**, the next opens by itself in its place, sealed with what the one before found (`token.ts` `sealNext`; told to the
model as data). One that stopped, or that the site was not seen to confirm, starts nothing after it, and says what was not started. Every
site keeps its own rules: a yes on one is not a yes on the next, and paying is theirs on each.

A thing can be done as another of their accounts on a site (docs/sites.md "More than one account"): that account is the one in use from then on.

## When the server restarts

A run is in memory and kept after each step, encrypted, for a day (`site_runs`). After a restart it goes on from where it was, with what
was done and said, on the page as it stands. A yes that was given and not seen through is asked for again: nobody knows whether the press
went. Without the table a restart starts it over, as it did before.

## Not here

The window: it says to open it on the phone. A captcha is the person's to solve. A frame from another site can be seen but not read.
