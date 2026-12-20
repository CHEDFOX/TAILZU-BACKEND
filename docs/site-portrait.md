# What X0 has ready for you on a site, and what it did for you

A person connects a site once (docs/sites.md, "Signed in on the phone"): Swiggy, Amazon, Flipkart. From then on X0
learns from that site's own orders page, works out what they like and why, and keeps something ready: their usual,
what is about to run out, something new it found for them with what people who had it say. "Order my usual", "khana
mangwa do", "reorder my detergent" in Talk is answered with that, and one tap opens the site on their phone with the
cart filled in. On a phone they choose how to pay: cash on delivery, where X0 takes the order through the site's checkout
(and, if the owner has allowed it, places it), or pay online, where X0 takes them to the payment and they pay (§3b).

**What a person sees is what X0 has for them and what it did for them, never how it learned them.** The analysis is
real and deep (§2b), and all of it is used to choose; none of it is shown, because showing the workings reads as being
watched (§4).

**One pipeline for every site.** Reading, the history, the usual, the chooser, what is due again, taste, discovery and
filling a cart are the same code for a restaurant and a shop. What differs by kind is one entry in
`tulmi/src/sites/history/kinds.ts` (§1b).

Code: `tulmi/src/sites/history/` (and `taste/`), routes `tulmi/src/routes/bots/botsSiteHistory.ts`, screens
`tulmi/src/experience/bots/screens/sites/` (`forYou.ts`, `orderCard.ts`, `order.ts`, `data.ts`), the order branch in
`routes/bots/botsTalk.ts`, migrations **0114**, **0115**, **0116**, tests `tulmi/tests/site-portrait.test.ts`, render
sample `scripts/bots-render/samples/sitePortrait.ts`. The checkout is `sites/history/checkout.ts` with the switch in
`sites/gate.ts` (`mayPlaceCod`, `codMaxRupees`), `POST /sites/placed` in `botsSiteHistory.ts`, `notePlaced` in
`history/service.ts`, tests `tests/site-checkout.test.ts` and `sites-order-screens.test.ts`. What is known of the site,
shown beside this on a site's page, is docs/sites.md "Knowing the site"; what Talk does for a thing they have never
ordered is docs/site-research.md. Behind `CLOUD_BROWSER`, like everything in sites: off, nothing runs.

## 1. Learning

```
the phone, signed in  →  an unseen SiteView reads the orders page (historyRead)  →  POST /sites/history/:site/read
  →  a tiny model (role site_orders) copies out the orders  →  merged into the history (site_orders)  →  the portrait
```

* **Only the site's own orders page, only on the phone, at most every 12 hours** (`HISTORY_EVERY_MS`). The reader is
  drawn by Xobe's door, Your space and the portrait page when a read is due, so a portrait fills in after a sign-in
  with nothing else to tap.
* **The same page twice costs nothing**: its hash is kept, and an unchanged page is not sent to a model.
* **The page is data.** Fenced for the model, which is told to copy what it shows. The restaurant links the phone read
  are taken off the words before the model sees them and matched to places in code (`linkFor`): on the site's host, at
  its restaurant path (`placePath` in the catalog), never anywhere else.
* **History grows by reading.** The orders page shows the recent orders; each read adds the new ones (keyed by the
  site's order number), up to 120 a site.
* Which sites: **any site they are signed in to.** A catalog entry with an `orders` page (Swiggy, Amazon and Flipkart)
  is read there; every other site has its orders page found on the site itself, from its own "Your orders" / "My
  bookings" link, and kept with the login (`src/sites/ordersPage.ts`, docs/sites.md "Orders on any site"). A site that is
  not in the catalog is read as the shopping kind.

## 1b. One pipeline, a few words per kind

`kinds.ts` holds everything that differs between a food site and a shop, one entry a kind (food, shopping, travel,
parcels), chosen by the site's catalog category:

| | food | shopping |
| --- | --- | --- |
| an order is | dishes from a restaurant | products from a brand |
| the lexicon reads | cuisine; heat, richness, sweetness, smoke, freshness, tang; protein | category; value packs, premium, natural, fitness-minded |
| an order starts at | the restaurant (its link, else the site's search for it) | the product (its link, else the site's search for it) |
| the cart is filled | menu: open the restaurant, Add by each dish, View cart | product: open the product, Add to cart, Go to cart |
| "about time for more" | no | yes: things run out |
| somewhere new is searched as | best {dish} restaurant {area} reviews | best {product} India reviews |

Everything else — the history, the usual, repeat or explore, what each moment wants, the rebuy rhythm, the taste
profile, discovery with verified quotes, the planner, the cards — is one code path. Adding a kind is an entry here and
a category in the catalog.

**The rebuy rhythm** (`features.ts rebuysOf`, universal): anything bought on three or more different days has a rhythm
(the median gap); it is due when today is nine tenths of the way to the next one, so the nudge comes a little before
it runs out. Two buys are a coincidence and make no rhythm.

## 2. What is counted

`portrait.ts`, by rules, no model: free, and the same every time. From the orders that went through (never a
cancelled one): the usual (one place and the same items, at least twice, and when), the parts of the day, the days, the
places and their items, the usual spend. None of it is shown as it is: it decides what is ready (§4) and what Talk
offers, and Talk's bot is told a few lines of it as data (`portraitLines`, through `BotSites.snapshot` `habits`).

## 2a. Activity over time (20 Dec 2026)

What they have been doing on a site, period by period (`portrait.ts` `activityOf`, the portrait's `activity`), by rules from
their orders, on their own calendar (the page sends `?tz=`; the bot's copy reads India time):
* **The periods**, newest first: the last 7 days, then each month with orders in it ("This month", "November", "October
  2025"), six at most. Each says how many orders, what they came to, what it mostly was ("Chicken Biryani ×2, Margherita"),
  when ("mostly late at night, on weekends"; a shop's times as a shop's: "in the evening", "at night"), and against the
  month before ("up from 3 in November", "none in September").
* **What has changed lately**, four sentences at most: ordering more or fewer than the thirty days before, spending much more,
  a new time of day ("Lately it's mostly late at night, where before it was dinner."), a new favourite place already ordered
  from more than once, or a quiet spell ("Nothing here since 2 Oct 2026, 11 weeks ago.").
* **Shown** on the site's page as "Your activity on Swiggy" (`forYou.ts` `activityCard`), under what is ready and what was
  done. **The bot is told** the newest two periods and the first two sentences (`portraitLines`).
Tests: `tests/site-time.test.ts`.

## 2b. Taste: why they choose, not only what

The portrait counts what someone did. Taste is why, and it is three layers (`src/sites/history/taste/`):

1. **Signals, by rules** (`features.ts`, free). What each dish says: heat, richness, sweetness, smoke, freshness,
   tang; its cuisine; the protein; veg or not. And how they choose: the share of orders that were a first time at a
   place (explore), exact repeats, how wide their cuisines run (an entropy), and what each moment of the week wants
   (weekday lunch, weekend dinner, late night) and costs. From these, one word for the chooser: creature of habit,
   explorer or balanced.
2. **The profile, by a reasoning model** (`profile.ts`, role `site_taste`, the cheap tier, not the tiny one). It reads
   the signals and the orders and writes: their palate (the liking behind dishes that look different), their motives
   (reliability over novelty, a treat at the end of the week), what each moment wants, and 3 to 5 dishes they would
   probably love and have not had. The psychology is in the role: a stable preference shows across moments, a
   situational one belongs to one; comfort when tired and late, reward at the end of a week, speed in the middle of one;
   someone who repeats will try one new thing only if it shares a defining trait with a favourite and differs in one
   way, so hunches are mostly near and one is a stretch at most, only for an explorer.
   **Grounded or dropped:** every trait, mood and hunch names the orders it rests on, and anything naming none, or
   orders that do not exist, is thrown away; a hunch that is something they already ordered is not a discovery and is
   thrown away too. **Nothing sensitive:** no guessing religion, caste, health, weight or money; veg is a preference.
   Worked out again only when the orders change (`hash`).
3. **Discovery, from the web** (`discover.ts`, role `site_discover`). For the best near hunches, the web is searched
   near where they order (`best mutton haleem restaurant Koramangala Bengaluru reviews`), a few pages are read, and the
   model picks a restaurant and a dish for this person. **Every pick carries a reviewer's own words**, and a pick whose
   quote, or whose place, is not on the page it names is dropped: the rule `src/discover/experiences.ts` keeps. Pages
   are untrusted data. Looked for at most once a day; and live, held to 12 seconds, when someone asks for a dish they
   have never ordered.

None of the profile is shown. It decides what comes first and what is new in what is ready (§4), and Talk's bot is told
its insights in a few lines so "something I'd like" means something. What a person meets of it is the result: a new
place or product on their page and in Talk, with why it is for them and what someone who had it said.

## 3. Ordering

1. **Talk hears an ask** (`ask.ts readOrderAsk`, no model): a verb of getting and food, a food site or "the usual";
   Hinglish too ("biryani order karo", "kuch khane ko mangao"), and "I'm hungry". Never a question about an order that
   exists ("where is my order", "cancel my order") or a how-to.
2. **The planner picks** (`plan.ts planOrder`, no model): a dish or place they named narrows it; "the usual" weighs how
   often; "same as last time" is the newest; otherwise this part of the day and this day of the week, how often and how
   lately. Up to three, at different places. **What goes first is a judgement about the person:** a creature of habit
   gets their usual first and one new place beside it; an explorer, asked for nothing in particular, gets the new place
   first; "the usual" is the usual for anyone. A dish they have never ordered is a live find on the web, said through
   their taste, else the site's search. No history: no plan, and the door answers as before.
3. **Talk answers with the card** (`orderCard.ts`): the place, the dishes, about what it costs, why ("Your usual
   Saturday dinner"), and how to order. On a phone that draws a site, for a site with a cart, that is the two choices of §3b.
   Anywhere else it is one "Order this" and the line "I fill the cart on Swiggy while you watch. You check it and pay
   there." The options ride on the turn (`did.order`, `token.ts`) and are checked again whenever they are read back:
   every address https, on a site this server allows, the site the option names.
4. **The order screen** (`bots.site.order`): the plan in a card, and under it Swiggy's own page, signed in as them. The
   step (`phone.ts orderStep`) opens the restaurant from the search, presses "Add" by each dish once (the nearest block
   round the dish's name that holds exactly one "Add"), then "View cart". On this road, with no payment chosen, **it never
   presses pay**, never types, never leaves the site, and stops at the cart for them. What it pressed is kept in the tab's
   sessionStorage under the order's id (one a day), so a reload adds nothing twice. A dish it cannot find is left to the
   person. With a payment chosen it goes on from the cart (§3b); a product site adds only the first item.

**Why it needs no new app build.** Installed phones draw a SiteView in "signin" mode, which runs `shape` every two
seconds and `findLogin` once on each new page, both scripts from this server. An order is that mode with a `shape`
that always says "not a sign-in" and the step in `findLogin`. The window, or a phone without SiteView, gets the card and
a button that opens the site at the restaurant.

## 3b. The checkout

Filling the cart used to end the job. Now a person on a phone says how they will pay, and X0 takes the order as far as that
allows. The script is `sites/history/checkout.ts`, and everything below is what it does, not what it hopes to.

**The choice, on the card** (`orderCard.ts` `paid`). For an option that is a thing to order (not "open the site and search"), on a
phone that draws a SiteView, on a site that has a cart, the card has two buttons: **Cash on delivery** (the main one) and
**Pay online**, and one grey line under them. With `SITE_COD_PLACE` off: "Cash on delivery: I get it ready and you press
Place order. Pay online: I take you to the payment and you pay." With it on, cash on delivery says "I place the order for
you." Anywhere else the card keeps its one button and its old line, and the order screen fills the cart and stops at "View cart".

**The confirm step, for cash on delivery** (`order.ts` `confirm`). Before anything is pressed, the order screen shows "Before I
start": the items one to a line, "Cash on delivery", where it will deliver ("Delivers to Home · Koramangala, Bengaluru",
from what is known of the site, docs/sites.md "Knowing the site", or "To the address chosen on Swiggy" when it is not known),
and, when there is a cap, "Only if the total is ₹720 or less". One button: **Place this order** when this person may have an
order placed for them and there is a cap to hold it to, otherwise **Get it ready**, with the line "I'll choose cash on
delivery and stop. You press Place order." Tapping it starts the page. Pay online has no confirm step: X0 spends nothing on
that road, so the page starts at once and Back stops it.

**The cap** (`capFor`). The most an order may total for the last press: the quote on the card, a fifth more, and ₹120 for
delivery and the site's fees, rounded up, and never above `SITE_COD_MAX_RUPEES`. A quote of ₹500 gives ₹720. No quote, or a
quote that is itself above the most, gives no cap, and then that order is never placed for them: it is got ready.

**How it runs.** The page is the site's own, in a SiteView, signed in as them. The script is a heartbeat: the phone runs it
every two seconds and on every page load, each run is one look at the page and at most one small thing done (one press or one
scroll), and the next look sees what that did. It keeps its place in the tab's sessionStorage under the order's id, so a
reload carries on where it was and nothing is pressed twice, and every press is made once on each page. It starts only when
the cart filler has finished and added **every** item it was given; one missed, or fewer added, is a stop (`partial`). It
then waits 2.5 seconds for the page to settle.

* **At the cart** it presses the site's checkout button, by its exact words: "Proceed to checkout", "Proceed to buy", "Checkout",
  "Check out", "Continue to checkout", "Proceed", "Continue", or "Proceed to pay" (not on a page that is already speaking of
  paying). A count on the button, "(3 items)", is ignored. A button reading exactly "Place order" on a *cart* that says nothing
  of paying, before cash on delivery has been chosen, is the way into checkout on some sites. Paying online it is pressed,
  for the paying is still theirs. For cash on delivery it is pressed only when the cart shows a total and that total is
  within the cap, in case this shop's cart button is the last press; otherwise it stops with `ready`. A cart or address
  page with nothing left it knows how to press stops with `lost` after fifteen looks (about half a minute).
* **At the address** (a page that asks to select or choose a delivery address) it presses the button that delivers to the one
  saved: "Deliver to this address", "Deliver here", "Use this address", "Save and deliver here", "Continue" or "Proceed". It never
  adds an address and never edits one.
* **At the payment page** (two or more ways to pay on it, or a heading about payment, or a final button on a page that talks
  of payment). Pay online: it stops there and hands over, "Choose how to pay and finish here." Cash on delivery: it finds the
  choice by its words ("Cash on delivery", "Pay on delivery", "COD", "Cash or UPI on delivery", "Pay by cash"), scrolling the
  page a few times to find it, and chooses it by pressing its own radio, label or button. It then waits to see it chosen, presses
  "Use this payment method" or "Continue" once if the site asks for that, and only then comes to the last press.

**The last press, and when.** The site's own "Place order" ("Place your order", "Confirm order", "Order now", "Complete
order", and never a button whose words say pay, UPI or card) is pressed once, and only when **every one** of these holds on
that very look:

1. Cash on delivery **reads as chosen**: its own radio is checked, or the page marks it selected, or the page's own
   summary line says "Payment method: Cash on delivery". A page that shows no such state is never taken on trust.
2. **Nothing prepaid reads as chosen.**
3. The button is on the page, visible and enabled.
4. The page's **total is found** and is **within the cap**. The total is the amount after the strongest label the page has
   ("Order total", "Grand total", "Total payable", "Amount payable", "Total amount", "To pay", "You pay", "Bill total", "Total"),
   the largest if the page says more than one.
5. **Placing is allowed at all**: `SITE_COD_PLACE` is on for this person and the order has a cap.

The moment of the press is saved to the tab, and read back, **before** the press, so it cannot be pressed twice. A reload straight
after never presses it again.

**What it will never do.** Type anything. Choose a prepaid way to pay. Press a button whose words say pay on a page that speaks of
paying ("Pay now", "Pay ₹…", "Place order & pay", "Proceed to pay"). Press anything after the last press. Press the last one
twice.

**Why it stops, and what the person sees.** A small dark banner sits at the foot of the page, drawn again on every look, saying in
plain words what is happening. A stop leaves them on the site's own page with the order as far as it got, and the banner says
why and what is left:

| stop | when | the banner says |
| --- | --- | --- |
| `partial` | the cart filler missed an item, or added fewer than it was given | "I couldn't add everything, so I've stopped at the cart. Add the rest here." |
| `timeout` | about 150 looks (around five minutes) without getting through | "This is taking too long, so I've stopped. Finish it here." |
| `lost` | more than ten presses, fifteen looks at a cart or address page with nothing it knows how to press, or it could not save its place | "I couldn't find my way through checkout, so I've stopped. Finish it here." |
| `needsyou` | a captcha, a password box, a one-time-code box, or two or more empty address-type boxes with no saved address | "This needs you. Finish it here — I've stopped." |
| `nocod` | no cash on delivery choice after six looks, or it is greyed out or says it is not available | "Cash on Delivery isn't offered here. Pick a way to pay to finish — I've stopped." |
| `unsure` | cash on delivery would not read as chosen after two tries, or a prepaid way reads as chosen | "I couldn't be sure Cash on Delivery is chosen, so I've stopped. Check it and press Place order." |
| `nototal` | placing is allowed and no total could be read | "I couldn't read the total, so I've stopped. Check it and press Place order." |
| `over` | the total is above the cap (this stops even when placing is not allowed) | "The total is ₹800, more than the ₹720 we agreed. I've stopped; it's yours to decide." |
| `ready` | everything is chosen and placing is not allowed (the switch is off, or the order has no cap) | "Everything is chosen. Check it and press Place order." |

While it works the banner says "Filling your cart…", "Opening checkout…", "Choosing the address…", "Choosing Cash on Delivery…",
then "Total ₹700 is within ₹720. Placing your order…". If thirty seconds or so go by after the last press with no
confirmation, it says "I pressed Place order. If the site asks for anything more, finish it here." and keeps watching; that is not
a stop, since a site may ask for a code. When the confirmation arrives: "Order placed."

**The one signal back.** The SiteView fires `onComplete` when the page's shape has said "in progress" and then, twice running,
"not". The checkout says "in progress" from the last press (or, paying online, from the payment page) and "not" once the page is
the site's own order confirmation: words like "order placed", "order confirmed", "thank you for your order" or "payment
successful" with no "Place order" button left. Saying it also stops the cart filler, so it is never said before the cart is full.
Then the screen calls **`POST /v1/botsapp/bots/sites/placed { site, ref, title, line?, image?, pay }`** and, when that answers,
says "Order placed on Swiggy" and goes back. If the call fails it says "Couldn't note that order here. It's still on Swiggy."

`POST /placed` places nothing: it only hears that it happened. `notePlaced` keeps one line under "Done for you", once per
`ref` (the order's id, so telling it twice notes nothing), with the items for food and the site's name for a shop, or "Cash on
delivery" / "Paid online" when it was given none, and makes the site's orders page due, so the next read on the phone confirms
the order from the site's own words and not only from ours. A phone that lied could only add a line to its own list.

**The two switches** (`config.ts`; `gate.ts` `mayPlaceCod`, `codMaxRupees`):

* **`SITE_COD_PLACE`**, off. Off, cash on delivery goes as far as choosing it and stops with the order ready: the button says
  "Get it ready", the banner says `ready`, and **the person presses Place order**. On, X0 presses it, under the five conditions
  above. It also needs `CLOUD_BROWSER` on for that person (`CLOUD_BROWSER_USERS`), so a trial can be a handful of accounts.
* **`SITE_COD_MAX_RUPEES`**, 3000 (100 to 50,000). The most any order placed this way may total. An order quoted above it is
  never placed for them, and a cap worked out from a quote never goes past it.

Paying online has no switch and no press: X0 never does it.

**Honest limits.**

* **Pay online only completes inside the app where the site keeps payment on its own pages.** The SiteView may go only to
  the site's own host, so a bank or card page on another domain will not open in the app's page view, and the order stays on the
  payment page. Under the page there is **"Open Swiggy in your browser"**, which opens the site's cart (or its home) in their
  own browser, and that is the way through. They may need to sign in there, and the app does not see that order finish, so
  "Done for you" waits for the next read of the site's orders page to know.
* **Page shapes it will not handle.** Payment choices that carry no text label (a logo or an icon only); a checkout inside a
  scrolling panel or drawer, which a scroll of the window never reaches; buttons that are bare clickable `div`s, since it only
  presses buttons, links, `role=button` and form buttons; button wording outside the lists above; and totals with no ₹, Rs or
  INR in front of the amount. In each of those it stops and leaves them on the site's own page with the order as far as it got.
  A `div` button, or a wording it does not know, is a cart or an address step that never moves: after fifteen looks the
  banner says it could not find its way (`lost`); a missing total is `nototal`; a choice nobody can find is `nocod`.
* **A cart whose "Place order" is the real last step.** Paying online that button is pressed as the way in. For cash on
  delivery it is pressed only within the cap (see "At the cart"), so such a shop can take an order no larger than the
  person agreed, but without the check that cash on delivery is what is chosen: that check belongs to a payment page,
  and this cart says nothing of paying.
* **Phone only.** It needs the SiteView, so not the window and not a phone too old to hold a site: there the card is the
  one button, and the order screen opens the site.
* **A product site adds one item.** The cart filler adds the first item of a shop's order, as it always did.

## 3c. Done for them, unseen (15 Dec 2026)

Until now the order screen was the site's own page with X0 pressing through it while the person watched, and stopping on the
site whenever anything was unclear: the person ended up working the site themselves. Now, on a phone that can hold a site
unseen and be told "not yet" (`SiteView` and `SiteViewWait`), **the site is never on the screen while X0 works**
(`history/work.ts`, `screens/sites/order.ts` `runPage`). The tap on the card's **Cash on delivery** or **Pay online** is the
go-ahead: there is no "Before I start" step any more. The screen shows what is being ordered, where it goes and the most it
may come to, the steps with the ones done ticked (open the restaurant, add the items, checkout, the saved address, cash on
delivery, place it), the line "You don't need to do anything", and Stop.

**In stretches, with no new app.** The phone's unseen SiteView gives up 25 seconds after it opens, so the order is done in
stretches of about eight seconds' work: each opens the site where the last stopped, puts back what the scripts had kept (their
sessionStorage), runs, and reports to `POST …/order/run/:id/stretch`; the server keeps the run (`OrderRuns`, in memory, a few
hours) and the screen draws the next. A stretch fills the cart (the cart filler) or works the checkout (the checkout), never
both, because the phone takes no script over 20,000 characters (`compact` takes out comment lines and indents; a test holds
every stretch under the limit). Between stretches the marks of which buttons were pressed on which page are dropped, so a way
through a page can be pressed again on a page opened afresh; what was added, how long a dish has been looked for, and the
moment of the last press are kept.

**Tried again, then said kindly** (16 Dec 2026). A stretch that comes back with nothing (`…/failed`: the page would not load,
or the phone gave up on it), a report off the site, or a checkout that lost its way (`lost`, `timeout`) is tried again from
what the server last heard, with what it was stuck on taken off, up to `MOST_TRIES` (2) times. Past that the screen says,
with no reason and nothing asked of them: "Sorry about this. We're having a little trouble with Swiggy right now, so I
couldn't finish this order. Nothing was ordered. Please try again in a bit." with Done, and a quiet "Open Swiggy". Nothing
found at all: "Swiggy doesn't seem to have Chicken Dum Biryani right now, so nothing was ordered."

**Nothing twice.** What makes trying again safe:
* **Place order is pressed only by a stretch that starts on the payment page with the server's leave** (`armed`): the stretch
  before it chooses everything and stops at the button, and reports. The armed stretch reports a few seconds after the press,
  whatever its time. If it fails, a press may have been made that was never heard of: from then on Place order is never
  pressed (`noPlace`), and tried again it gets everything ready and leaves that press to them. Once a press is heard of,
  nothing is tried again (`late`: they check it on the site).
* **Each dish is reported a moment (1.2 s) after it is added.** A tab that dies inside that moment can take one dish the
  server never heard of, and the stretch tried again would add it again. That needs a page that took about fifteen seconds
  to load and a dish added in the last second of the phone's 25; the cap on the total for the last press stands either way.
  A page that never loaded added nothing, and is the usual failure. Runs live in this server's
memory: after the first stretch the screen is "going" (`going=1`, so it asks with `resume`), and an order the server no longer
has (it restarted) is never started again, for its cart may already hold what was added. The screen says "I lost track of
this order partway" and offers the site.

**When they are asked**, and only then, with one button:
* **A dish is gone** (`missing`): "Gulab Jamun isn't available right now", with **Order the rest** (`…/without`: the items
  become what is in the cart and the checkout goes on from it) or Stop.
* **Signed out** (`signin`: a password box, or a page that says it is a sign-in with a box to type in, twice in a row, before
  the address step): **Sign in to Swiggy**, then **Carry on** (`…/again`, from the order's own start).
* **Paying online** (`pay`): **Pay on Swiggy** opens the site's payment page, the whole screen, for them to pay.
* **The last press is theirs** (`ready`: placing is switched off, `SITE_COD_PLACE`; or the total, cash on delivery or the
  total's limit could not be confirmed): **Finish on Swiggy** opens the site where it stopped. With `SITE_COD_PLACE` off,
  every cash-on-delivery order ends here.
* **Stuck** (it could not get through, or a stretch failed): the same, with the reason in a line.

Placed, it says **Order placed** with what the site took, notes it in "Done for you" (`/placed`) and offers Done. A phone without
`SiteViewWait`, and the window, get the order as before (§3, §3b), the site now the whole screen (docs/sites.md). Tests:
`tests/site-work.test.ts` (whole orders in a real Chromium on a fixture restaurant, a fresh tab each stretch),
`sites-order-screens.test.ts`, `site-dossier-routes.test.ts`.

## 3d. A bot's steps on a site, done for them unseen (16 Dec 2026)

A made bot that may act on a site (its blueprint says `may: "act"`) gets steps ready with its `site_act` tool: open a page,
press a button by its words, type into a field by its label, pick from a list; never paying, placing an order or confirming a
purchase (`bots/blueprint/siteAct.ts`, sealed for its owner, for an hour). They used to wait for a tap on the answer's button
and then on Start, and run on the site's own page while the person watched. Now **nothing is tapped**: the chat (Talk, and a
bot's own chat page) starts them as soon as it reads the answer (`screens/sites/act.ts` `loadActs`, `POST …/act/run`), and
draws them as a card that ticks each step off, "I'm doing this on Freshbasket for you. You don't need to do anything.", with
Stop. The site works unseen in stretches, as an order does (§3c; `bots/blueprint/actRun.ts`): each stretch puts back the step
it is on, runs the steps' own runner, and reports a moment after each step, so a stretch tried again starts after the last
step heard of.

Asked of them only when the site wants a sign-in again (**Sign in**, then **Carry on**, from the page it was on). A stretch
that fails is tried again (`ACT_TRIES`, 2); a step that cannot be found is looked for over several stretches; then the card
says "Sorry about this. We're having a little trouble with Freshbasket right now, so I couldn't finish this. 1 of the 2 steps
is done. Please try again in a bit." Done: "Done on Freshbasket". The bot is told the steps start at once and that it must not
ask them to tap anything. Where the chat cannot host another unseen page (two a screen), the card offers "Watch it here",
the steps screen, which does them itself; anywhere the run is not loaded (a bot's desk, the window) the answer keeps its
button, and the steps screen starts them as it opens. An older phone (no `SiteViewWait`) gets the steps on the site's own page
at once, with no Start. Tests: `tests/site-act-run.test.ts` (a real Chromium on a fixture seller site),
`site-act-chat.test.ts`, `bots-blueprint.test.ts`, `site-dossier-routes.test.ts`.

## 4. The page: Ready for you, Done for you

`bots.site.portrait` (screens/sites/forYou.ts), one per site, the same for every kind:

* **Ready for you**: the planner Talk answers with, asked for nothing in particular (`plan.ts readyFor`), so the page
  and the chat never disagree. The lead is the one dark card ("Your usual", "About time for more", "Again?", "Picked for
  you") with "Order it now" or "Buy it now"; then what is new, each with its reason and a reviewer's words; then the rest
  as quiet rows. Up to four.
* **Done for you**: what X0 actually did there, newest first. Carts it filled (noted when the order screen opens, once
  an order: `POST /sites/did`), orders taken through checkout (noted when the page reaches the site's confirmation, once an
  order: `POST /sites/placed`, §3b), new places or things it found (noted when discovery finds them, once a day), and orders
  the watcher saw through to the door (read from the watches). Table `site_did`, migration 0116.
* **Forget all of it**, and one line on what it is made from and what is never kept.

Not shown, on purpose: the taste profile, habits, moments, charts, counts, percentages, the list of orders read.

A section per site: in Your space ("From your sites"; the Sites page is only the search since 3 Dec 2026), a card per site says what is
ready there and the last thing done, and opens its page.

## 4c. Real pictures

Every card shows the real thing: the dish or the product, not an icon.

* **What they ordered** carries the picture the site itself shows for it. The phone's read of the orders page
  (`phone.ts historyRead`) also lists each picture with what it is of (its alt text, else the words beside it), and the
  server matches pictures to dishes, products and restaurants by name (`pictures.ts imageFor`). Kept with the order
  (`items[].image`, `site_orders.image`, migration 0117), and kept when a later read does not show it.
* **Something new** gets a freely licensed photo of the dish from Wikimedia Commons (`src/discover/photos.ts`, the travel
  catalogue's source), with its credit under it. Food only: a photo of "a hair oil" is not that hair oil, and a wrong
  product picture is worse than none.
* **Only from two places.** A picture loads by itself, so every address is checked against the site's own image servers
  (`images` in `catalog.ts`: Swiggy's, Amazon's, Flipkart's, Zomato's) and Commons, https only, on the way in and again
  in the card's token and the screen's cleaner (`pictures.ts safeImage`). A card with no picture shows its kind's mark on
  grey; it never borrows one.
* **Where they show:** the lead card's photo runs edge to edge above its dark panel; "New for you" and Talk's order card
  open with the photo; rows, the per-site cards and "Done for you" carry thumbnails.

The renders use stand-in photos (free Unsplash pictures swapped in at render time), because a render must not reach the
real sites; the addresses in the sample are on the real image hosts so they pass the same checks.

## 4b. Money and manners

* One tiny model call per changed orders page, capped at `SITE_ORDERS_PAISE` (150: at 60 it was under the call's own worst case and every read was refused). The taste profile, once per change
  of orders (`SITE_TASTE_PAISE`, 140). New places, at most once a day and per live ask (`SITE_DISCOVER_PAISE`, 160). The
  portrait, the ask and the plan cost nothing.
* **X0 spends nothing of its own, and never pays online.** The cart is the site's. Paying online is the person's own act on
  the site's pages. The one thing it can press for them is the site's "Place order" on a cash on delivery order, behind
  `SITE_COD_PLACE` (off), only on a total within the cap (§3b). Without that it stops with the order ready.
* "Forget what I learned" deletes the orders and the read marks (`DELETE /sites/history/:site`).

## 5. Setting it up

The migrations:

```
ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0114 && ./deploy/migrate.sh 0115 && ./deploy/migrate.sh 0116 && ./deploy/migrate.sh 0117"
```

New places use the server's web search, which works with no setting (DuckDuckGo's page); `WEB_SEARXNG_URL` or
`BRAVE_SEARCH_KEY` make it better (`tulmi/src/config.ts`).

Then it is on wherever `CLOUD_BROWSER` is on (with `CONNECTOR_TOKEN_KEY`), for the people `CLOUD_BROWSER_USERS` names.
Placing a cash on delivery order is a separate switch and stays off until it is set (`SITE_COD_PLACE`, `SITE_COD_MAX_RUPEES`;
DEPLOY.md, "A browser that belongs to the person").

## 6. What needs a live check

The step has been run in a real Chromium against pages built like a restaurant menu and a shop's search and product
page (`tests/site-portrait.test.ts`), not yet on Swiggy or Amazon themselves with a signed-in account. The first live order should be watched: whether the restaurant is
found from the search, whether each "Add" is found, and how a "Customise" sheet or "Replace cart?" prompt is left for
the person.

The checkout has been run the same way, in a real Chromium on small pages made like a cart, an address step, a payment page and
a confirmation (`tests/site-checkout.test.ts`), and not on a real shop. Before `SITE_COD_PLACE` is turned on for anybody, watch
it on pay online and then on cash on delivery with it off, on each shop in turn: which button the cart and the address
step use, whether cash on delivery is found and reads as chosen, whether the total is read, and what the banner says when it
stops. Turn it on for one account first (`CLOUD_BROWSER_USERS`), with a low `SITE_COD_MAX_RUPEES`.
