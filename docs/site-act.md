# X0 doing a thing on a site

Behind `CLOUD_BROWSER`, like the rest of sites. No migration. Needs `CONNECTOR_TOKEN_KEY` (the task is sealed with it) and, on the phone, a
bundle that declares `SiteViewAct` (JavaScript only: an update brings it).

"Cancel my red cap order on Myntra." The bot puts one button under its answer. One tap opens the site on their phone, signed in as them,
and X0 works it while they watch, until the site itself says it is done.

## The loop

```
the phone looks at the page  →  the server decides the ONE next step  →  the phone does it  →  the phone looks again
```

| Part | Where |
|---|---|
| The task: what is wanted, in words, sealed for its owner, six hours | `tulmi/src/sites/act/token.ts` |
| The look (the page as text, each thing that can be used numbered where it stands) and the steps, as scripts the phone runs | `sites/act/page.ts` |
| One model call a step, the role `site_act`, the page as fenced data | `sites/act/decide.ts`, `principles/roles.ts` |
| What a step may do | `sites/act/guard.ts` |
| The run: settling, noticing, waiting, ending | `sites/act/service.ts` |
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

A run lives in memory. After a restart it starts again from the page as it stands, and a yes given before is asked for again.

## Not here

The window: it says to open it on the phone. A captcha is the person's to solve. A frame from another site can be seen but not read.
