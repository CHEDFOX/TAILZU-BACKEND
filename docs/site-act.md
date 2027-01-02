# X0 doing a thing on a site

Behind `CLOUD_BROWSER`, like the rest of sites. Migration 0155 keeps a run through a restart, and 0156 what worked on a site before. Needs `CONNECTOR_TOKEN_KEY` (the task is sealed with it) and, on the phone, a
bundle that declares `SiteViewAct` (JavaScript only: an update brings it).

"Cancel my red cap order on Myntra." The bot puts one button under its answer. One tap opens the site on their phone, signed in as them,
and X0 works it while they watch, until the site itself says it is done.
The site has all the room under the card that says what X0 is doing, from edge to edge and to the foot of the phone (`screens/sites/act.ts`,
`EDGE_TO_EDGE` in `kit.ts`): nothing round it scrolls.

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
| The task: what is wanted, in words, sealed for its owner, six hours (a job's: thirty) | `tulmi/src/sites/act/token.ts` |
| The look: the page as text, each thing that can be used numbered where it stands | `sites/act/page.ts` |
| The hands: the steps, as scripts the phone runs | `sites/act/hands.ts` |
| Its notes, held to the page's own figures | `sites/act/notes.ts` |
| A picture or a drawing, read | `sites/act/picture.ts`, the role `site_picture` |
| What worked on a site before | `sites/act/ways.ts` (`site_ways`) |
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

## A whole site, as a person uses one

Measured on 30 Dec 2026: of Reddit's page it was told 30 characters, near the foot of four long pages out of eight it missed most of what was on
the screen, by the third page it had forgotten the first, and 8 of 20 everyday things worked. Each of those is a page in
`tests/site-act-human.test.ts` now.

- **What it sees.** Sites built of their own pieces (slots, shadow roots) and frames of the same site are read in place. A long page is told from
  where the screen is, and only what is told has a number, so there are always numbers where they are looking; what stays on the screen (a header, a
  bar) is told too, and the headings further down are named. A button is known by its tag, its role, the pointer, or the marks the usual ways of
  building a page leave on it. A banner with no words is called by where it goes.
- **What it does.** A tap is a finger down and up, then the click a phone makes of it, and none where the page took the finger itself. Words are
  typed a letter at a time with their keys, so suggestions come and a box that writes its own spaces does. A date is given as the box takes it,
  and one that could be two dates is not guessed. A menu that opens when it is pointed at is opened. `find` goes down to words on the page.
  Words that react and have no number are pressed as what they say.
- **Pictures.** A picture on its own is numbered and can be read (`picture`): a size chart, a price on a banner. A button that is only a drawing is
  called by its name in the site's code; one with none is "icon with no name", and **is never pressed before it has been looked at**: a bin is
  then a change, and waits for a yes. One that cannot be read is pressed on a yes only. The picture comes off the page as it is seen; where the
  page may not hand it over, it is fetched from its address with nothing of theirs sent along. What a button's drawing means is remembered
  for that person on that site while the server runs, never for another.
- **What it remembers.** With its step the model gives a plan (on the first look, and when it changes) and a note of what a later page needs.
  Both go with every look after. A figure in a note that is not on that page is not kept. An answer may be proved by a note, where nothing was
  changed: that something went through is only ever shown by the site.
- **When nothing works.** The first look is thought about longer, and so is one after two that came to nothing. After three a stronger model is asked,
  three times in a run at most. After five it starts once more from the site's front page, and only when that comes to nothing too is it over. A step that missed says why (the page had changed, the thing was gone, 3 of 5 done).
- **Learning a site.** When a thing was done and the page showed it, the way there is kept: which pages, and what was pressed, never what was typed,
  and no order's own number. It is told the next time as what worked before. It is one person's own, encrypted, the newest twelve a site, and goes
  when they sign out or change accounts there.

What stays theirs: choosing a photo or a file (X0 says which, and goes on by itself after), a captcha, dragging, and frames from another company.

## It does not hand the site back

The model used to end a run with one word: "theirs" or "stuck", and nobody checked. Now both need the page behind them (1 Jan 2027, `tests/site-act-effort.test.ts`).

- **"This part is theirs"** holds only where the page shows a password, a code, a sign-in, a payment, an order button, a file to choose or a check for a
  human (`guard.ts` `handover`). Anything else is sent back as X0's own work. Said three times running of one page, it is believed.
- **"It cannot be done"** ends the run only where the page says so: out of stock, not returnable, doesn't deliver there (`cannot`). Otherwise a stronger model
  looks, then it starts over from the front page, and only then does it stop.
- **Questions.** Never for leave to go on, and never one they have answered.
- **No yes for** a cookie notice (it takes the least offered), their own location, pin code or size, the cart, or the way to the checkout.
- **Led off the site,** it goes back by itself, twice, before it says so.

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
or ₹15 of model calls, in words. What came of it goes to the job it was a step of (docs/errands.md), else into the chat it was asked in, and under "Done for you" on the site's page.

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

The window: it says to open it on the phone. A captcha is the person's to solve. A frame from another site can be seen but not read. A menu that
only the site's styles open under a mouse stays shut: pages made for a phone seldom have one.
