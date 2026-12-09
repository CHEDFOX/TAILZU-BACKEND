# A browser that belongs to the person

`CLOUD_BROWSER`, off. Nothing here runs, and nothing is kept, until it is on.

Most of what people want checked lives behind a login on a site with no API, and never will have one: where the
parcel is, whether the passport moved, what the bill is. Nobody is going to write a connector for a state
electricity board. So instead of an integration per site, there is a browser per person, signed in once, read
when there is a reason.

## Read only, on purpose

Acting on a strange site works perhaps two times in three. **Reading one works nearly always**, and that is the
whole bet of this first half: there is no button to misclick, no order to place, nothing to spend. The worst a
strange page can do is be misread, and a misread card is wrong rather than expensive.

Nothing in `src/sites/` can type or pay. The one thing that presses is an order a person tapped in Talk: on their phone,
while they watch, it presses "Add" by each dish and "View cart", and stops there (`src/sites/history/phone.ts`,
docs/site-portrait.md). The watching and reading below press nothing.

## The loop

```
their phone  →  the browser opens the page AS THEM  →  the page becomes words and elements
             →  a small model turns it into a card  →  Activity draws it  →  the session is saved back
```

`engine.visit()` (`src/web/browser/engine.ts`) is the new part of the browser, and it is deliberately small: a
fresh context, filled from the saved session, navigated, read, thrown away. **The browser keeps nothing between
visits.** There is no live session to leak, nothing to expire on a timer, and a crash costs a visit rather than a
login. The state lives in the database; the browser is scenery.

Carrying the session back out is not optional. A site refreshes its own cookies as it is used, so writing back
only what you sent in makes the slip go stale and signs them out within days.

## What is kept, and what is never kept

**Never:** a password, a one-time code, a card number. Those go from the person to the site and are held by
nobody. The page reader does not even read the value of a password box.

**Kept:** the cookies and local storage of one site, encrypted with `CONNECTOR_TOKEN_KEY` exactly as a
connector's token is (`src/connectors/crypto.ts`). With no key nothing is written at all — `encrypt` throws and
the sign-in fails loudly rather than quietly keeping a secret in a table.

**One profile per site, not per person.** Somebody signed in to four shops has four rows and four separate
cookie jars, so one shop's session being read tells you nothing about the other three.

## The manners, which are the real design

A shop that shuts a real person's account has cost them more than this feature is worth. So:

1. **Only while something is open.** A delivery arrives and the looking stops the same minute. A site that sees
   one look while a parcel is out reads as a person; the same site seeing a heartbeat all day reads as a scraper.
2. **Never sooner than `CLOUD_BROWSER_EVERY_MIN`** (20), whoever asks.
3. **At most `CLOUD_BROWSER_WATCHES`** (6) things open per person.
4. **Any public site, and nothing that is not one.** A person connects whatever site they want (December: it used
   to be the catalog's six and `CLOUD_BROWSER_SITES`). What is refused is anything that is not a public name
   (`sites/gate.ts` `publicHost`): an IP address in any spelling, `localhost`, the names that only mean something on
   a private network (`.local`, `.internal`, `.lan`, `.corp`…) and the ones set aside for tests and examples. What a
   public name *resolves to* is checked where the server's own browser dials it (`web/browser/guard.ts`), so a name
   that answers a private address is refused there too. On the phone the page is the person's own, as in any
   browser. The catalog and `CLOUD_BROWSER_SITES` still decide what a host is kept under (`siteOf`: "www.swiggy.com"
   is "swiggy.com", never "swiggy.com.evil.net") and which sites are found by name alone; a site on neither is kept
   under its own name without a leading "www." or "m.".

## Being signed out

Judged on what came back, not on a status code, because a site that has signed you out usually answers 200 with
its sign-in page on it (`looksSignedOut`: the address, the title, or a password box on the page).

When it happens, **nothing is saved**. This matters more than it looks, and the test
`three refusals in a row and it stops` exists because the first version got it wrong: saving the session before
checking wrote a *signed-out* session over the good slip — logging them out for real — and reset the refusal
count, so three strikes could never add up and nobody was ever asked to sign in again.

Three refusals in a row and the watch stops and the screen asks them to sign in again.

## A failed read is not a blank card

Whatever goes wrong — the site is down, the page will not open, the model gives nothing usable — the watch keeps
the card it had and tries later. An empty card reads as "nothing is happening", which is a lie about a parcel
that is merely on a page we could not open.

## The page as the model sees it

`READ_PAGE` (in `engine.ts`) walks the DOM into the same element list the planner reads everywhere else, so a web
page and a Mac window arrive at the model looking the same. Judged on **computed** style, so a node hidden by a
stylesheet is gone — which an HTML scrape cannot tell.

Four things it was got wrong on first and now gets right, each found by running it against a real page rather
than by reading it:

* A parent's `opacity` and `visibility` do not appear in a child's computed style, so a whole faded-out subtree
  came through. `checkVisibility()` walks the ancestors.
* A password box was `field`, indistinguishable from any other box. It is `secret`, and never carries a value.
* A tickbox's value is the string `"on"`, which is noise; `checked` already says it.
* A hidden input is not an element.

**The page's text is untrusted.** It is fenced before the model sees it, like every other outside text here,
because a page can carry words meant for the reader rather than the person — including words nobody can see,
since text faded to nothing is still text in `innerText`. The model is told to report what the page shows, and
is given nothing it could act on even if it were talked into wanting to.

## Finding a site

**The page is the search and nothing else** (`bots.sites`, 3 Dec 2026). No cards, no checking, no list of what is
signed in: the sites a person connected are listed **with their connected apps** (`bots.apps`, and the window's
settings card), each with its name, how it is held, and Disconnect — or Sign in, when its slip stopped working
(`screens/sites.ts` `connectedSite`). "Any site" under Connect more is the way in to the search.

"Connect a site" takes a name or an address, and answers as it is typed (`src/sites/find.ts`):

1. **The sites we have checked, by name** (`src/sites/catalog.ts`). Typing "Swiggy" picks the host, and Connect opens
   that site's own sign-in page, so for these nobody has to read a domain and judge it. A site that moves its sign-in
   is an edit to that file, which is a pull request somebody reads. The catalog also knows each site's orders page,
   which is what the order history needs.
2. **Any site, by its address.** "myntra.com" or "https://www.zeptonow.com/login" is its own row at once, opened over
   https exactly as typed. A catalog site typed as its address is the catalog's own row.
3. **A name we do not know, on Find.** Find (or the return key) looks it up with our web search
   (`web/search/engine.ts`, "<name> official website"). A result is kept only where its address carries the name
   ("zepto" finds zeptonow.com), never a site about other sites (an encyclopaedia, a review site, an app store), one
   row a site, at most three. Held to 30 lookups a person a day; typing never asks the web.

**The address is always shown.** Every row shows its host under its name, so what they are about to sign in to is
there to read. The screen says nothing else about a site: no warning line under a row off the catalog.

## Logos

Every site in Connected apps, on the window's settings card and on the search's rows wears a face of its own: its
company's logo, from one of three places, or else its own mark, drawn (`src/sites/icon.ts`), in this order:

1. **A file in this image**, for the well-known sites (`src/sites/logos.ts`: Swiggy, Zomato, BigBasket, Paytm,
   PhonePe, BookMyShow, airlines, hotels, big shops…). Drawn from Simple Icons by `scripts/make-app-icons.ts` like the
   apps' logos (`experience/appIcons.ts`), and served from `/icons/`. A site matches on its name or a name under it,
   never a look-alike ("swiggy.com.evil.net" is not Swiggy).
2. **The site's own**, for any other site: its apple-touch-icon, the icon its page names, or its favicon.ico, asked
   for by the server **from the site itself** first, through the same guard as every outbound read (public addresses
   only), with the honest bot name. An .ico becomes a PNG (a phone's Image does not draw .ico); an SVG is skipped.
   Held in memory, served at `/v1/site-icon/<site>.png?sig=…`, signed per site with a secret made at start, so the
   route answers only links this server made and never fetches anything itself.
3. **Google's favicon service**, only when the site refused us or gave only a tab's speck (under 64 px): most big
   Indian shops refuse a server outright (Myntra, Meesho, Ajio, Nykaa, Zepto, Blinkit, Swiggy all answered 403 or a
   holding page from here), and Simple Icons has no file for them, but the service keeps their real logos (Myntra 180,
   Nykaa 230, Zepto and Blinkit 256, Meesho 32, Ajio 24). Asked by this server for the site's **bare name and nothing
   else** (`/s2/favicons?domain=myntra.com&sz=256`): no person, no account, no cookie, and at most once a week a site
   for everybody together, since what comes back is held like the site's own. So Google can learn that somebody here
   connected Myntra, never who. Its grey globe for a site it does not know (a 404) and anything under 24 px are never
   taken; the bigger of the site's own and the service's wins. `SITE_ICON_SERVICE=off` never asks it.
4. **Its own mark, drawn**, for every other site (`src/sites/mark.ts`): its letter on its colour, as a rounded tile like
   the logos beside it. The letter is the site's name's (the catalog's name, else the first letter of its own name:
   "shop.example.co.in" is E). The colour is the site's own when its page declares one (`<meta name="theme-color">`,
   read on the same look as its icons; a white page's white or a grey does not count), else one of twelve, picked by
   its name so it is the same on every screen. No font engine and no browser at run time: the letters were drawn once
   in the app's own face (Geist SemiBold) by `scripts/make-letter-marks.ts` into `icons/letters.bin`, and a tile is
   that coverage over the colour, written as a PNG and kept. A letter on a colour is nobody's logo.

**Never a broken picture.** A screen is handed a link only for a logo already held and checked by its bytes, or for a
mark this server draws. Many big shops refuse a server their favicon (Myntra, Swiggy and Zepto did, from this
container): the well-known ones are why the files exist, the service covers most of the rest, and a site neither has
(redBus has only a 16 px favicon anywhere) wears its mark — when a logo does arrive, its link is a new one, so no app
keeps the mark in its cache. When a site is connected its
logo is looked for at once; Connected apps waits up to a second and a half for any not yet held, and on Find the
search does the same.

## Orders on any site

The catalog names the orders page of the sites it knows (`catalog.ts` `orders`). **Every other site** somebody connects
has its orders page found on the site itself (`src/sites/ordersPage.ts`), the way a person finds theirs: from the site's
own links — "Your orders", "My bookings", "Order history", "Purchases", "Trips" — on the site's own host, https only,
never "Order now", help or the rules. No guessed addresses, no search engine, no model.

- **Held here** (signed in through the panel): at sign-in the server's browser, as them, opens the home page and, if it
  shows no orders link, the account page it links to — two looks at most (`findOrdersPage`). The page found is kept with
  the login (`site_profiles.orders_url`, migration 0126; an address, not a secret, so beside the slip and not in it),
  watched as "Your orders", and what each read of it says goes to their history exactly as a catalog site's does. Not
  found: looked for again in six hours.
- **Held on the phone**: the phone's unseen read opens the site's home and follows the same link, chosen by the same
  rules (`FIND_ORDERS`, the server's lists word for word), once a read, on a build that can wait
  (`history/phone.ts` `hop`). The page that read ended on, once it held orders, is kept as the orders page, so the next
  read opens it straight away.

**Xobe answers from them.** In Xobe the bot is told, for each signed-in site, how many orders are kept, when they were
last read, and the latest five (`bots/run.ts` reachOf), and it has `site_orders` (read only) to search them by site,
words or month. A site with nothing read yet is read now when asked about (`Sites.readOrdersNow`: held here, its orders
page is watched and read if its turn has come; on the phone, Xobe's thread reads due orders pages unseen), and the bot
says so — never "I can't see your history".

## The map of a site

The orders page was the one page of a site X0 knew. So "how do I return this on Myntra", "open my wishlist", "where do I
change my address" were answered from what a model remembers of the site, which is how somebody gets sent to a page
that moved two redesigns ago. Now each connected site has a **map** (`src/sites/map.ts`): the address of their orders,
account, cart, wishlist, saved addresses, payment methods, returns and refunds, order tracking, offers, membership,
settings and help.

- **Read off the site itself, as them.** A link is a place only by the site's own words and path ("Saved Addresses",
  `/account/addresses`), on the site's own host, https only; never the small print, never a line of prose, never a
  guessed address, no search engine, no model. One place a kind: the surest link, then the shortest address.
- **Every page read while they are signed in adds to it.** The phone's read gathers the page's links with the server's
  own lists (`MAP_PLACES`) and writes them as a block above the words; the server takes the block off, so the model that
  reads the orders never sees an address, and judges each line again (`splitNav`), so a page cannot name its own links.
  The server's own browser gives its links on the page's elements.
- **The first read passes through their account page** (`history/phone.ts`, `FIND_ACCOUNT`; the server's two looks do the
  same, `findOrdersPage`): home, then account, then orders. A phone-sized home page keeps most links behind a menu, and
  the account page is where the rest are. Tried in a real phone-sized browser on a three-page shop: nine places from
  three pages, an off-site "Cart" ignored.
- **Kept with the login** (`site_profiles.places`, migration **0128**; addresses, not secrets, so beside the slip). It
  grows page by page; a place found again takes the newer address. Until the migration is run, sites work as before and
  the map is simply not kept.
- **The bot is told it in the least room** (`bots/run.ts` reachOf, `placesTold`): a site the message names gets its
  places with their addresses, every other site only the names of what is known, and `site_places` (read only) gives any
  site's full list. It is told to give the page from the map, and to say so when a page is not on it, never to make up
  an address.

**What it does not do yet.** It maps where pages are, not what is on each one (the steps of a return form, say). A site
whose menus are buttons rather than links shows little on its home page, so its map fills in from the account and
orders pages. Shops that refuse a data-centre address could not be tried from a dev box (seven of eighteen opened);
they are read on the person's own phone, where they do open.

## The panel

The one place a person touches their cloud browser, and it exists for a reason that cannot be designed around:
**the cookie lands where the handshake finishes.** Sign in on your phone's own browser and the shop sets its cookie
*there*; this server is still signed out, and no browser hands another site's cookies to an app. So the sign-in has
to happen in the browser that will keep it — which means seeing that browser, once, for half a minute.

It is not a browser. No address to type, pinned to the hosts it opened for, closed the moment the sign-in is done.

**Nothing runs on a clock.** Chrome's screencast fires only when the page changes, so a still page costs nothing.
On top of that `FrameGate`: 4 frames a second while a page merely fidgets (a spinner firing 62 times a second is
held to 4), 12 for the second after a touch because that is when a person is watching, and when frames outrun the
cap the newest is kept and the rest dropped — an old frame is not worth sending late.

**It ends on a signal**, never a countdown: the page stopped looking like a sign-in page, or they left. The idle cut (90s) and the ceiling (5 min) are backstops for somebody who walked away. A quick
sign-in is over in seconds; a slow one gets as long as it needs.

**Nobody says they are in; the panel notices.** There was a button whose whole job was to make the server look at
the page, and the server can look by itself — every few seconds, not every poll, because a DOM read is not free.
Two things keep it honest. It will not close a panel that has never looked like a sign-in page: a page part way
through opening looks like nothing either, and shutting on that would write a signed-out session over a good slip
and call it success — the exact mistake the watcher made once. And the idle and total cuts stay as they were, for
somebody who walked away.

### On the phone, and why it is not an app component

**The panel is a PAGE this server writes** (`src/sites/panelHost.ts`), shown in the `LiveView` node the apps already
have. It was going to be a component of their own; it is not, and the reason is worth keeping: a component ships in
a store build, and a store build is weeks. As a page, the frame clock, the tap arithmetic and the keyboard all ship
when this server deploys — so how signing in works can change the same afternoon, and **a phone that has never
heard of sites can draw one today**, with no update at all.

What the page may do, and nothing else: talk to this API (`connect-src`), draw frames as `data:` images, and run its
own one script, named by its hash. No other script, no font, no stylesheet, no frame, no form, no base to be moved
to. LiveView runs it in a WebView whose storage is its own and empty, and a page the server wrote never navigates.

**It has a ticket, not a token.** A LiveView cannot see the app's bearer token — that is in SecureStore, behind the
Keystore, in a process the page is not in — and it must not be handed one. So the panel mints a secret of its own,
and it is deliberately the smallest one that can exist: it is THIS panel, there is no other call it opens and
nothing it can read; it dies with the panel, which is five minutes at the outside; it is written into the HTML and
nowhere else — no state path, no cache, no log. The four ticket routes answer `Access-Control-Allow-Origin: *` and
take no cookie, which is safe precisely BECAUSE the ticket is the whole of the authority: there is no ambient
credential for another origin to ride on. (It is needed because Android gives a page loaded from HTML-with-a-base-URL
an origin that is sometimes opaque, and without it the panel would work on one phone and not the other.)

**Nothing typed is kept.** The box is a keyboard, not a field: each character is sent as it is typed and the box is
emptied *before the call goes out*, so a password is in the page for one keystroke and never in anything that
outlives the keypress. The characters appear where the real page draws them — as dots, because the site masks its
own password box. Which is also why nothing here has to know which box on the page is a secret: it never holds the
secret. Autocorrect, autofill, capitals and spellcheck are all off, because a suggestion would type something into
a field nothing on this side can see the name of.

**And nothing else is on the screen.** No box to type in, no buttons: the page fills the card, a tap on it raises
the keyboard, and the way out is the screen's own back. What is left is the site, which is the point.

**There is no card of our own.** A panel once drew the page's boxes again underneath it, named and typed
(docs/sign-in.md). It went: the person is already looking at the real form and can touch it, so our copy was a
second form over the first, and the reason the whole sign-in happens in this browser is that it happens on the
site's own page. What is left is the page, a keyboard, and the two buttons.

**The card is the page itself**, on a card: the sign-in sits on one elongated sheet with the page behind it
blurred, to the app's own numbers (`app/src/sdui/components/blur.tsx`, `kit.ts` `sheetPage`).

**A tap is sent in the page's own pixels.** The frame is drawn at whatever size fits the phone; the browser is
412 x 915. Send the drawn numbers and every tap lands short and up-left, which on a sign-in page is the wrong field
or the wrong button. One handler does both jobs: a finger that moved under 10px is a tap, a dragged one is a scroll.

**The screen is never kept on the device.** A page with a cache time is written to AsyncStorage, and this one
carries the ticket. `keep: false` makes its `cacheTtlSeconds` 0, so the ticket exists in memory while the screen is
up and nowhere else. The list behind it is cached as it always was; this is about the one page with the secret in it.

**Opening the screen opens the browser.** `POST /panel` is the screen's own load, so a build with no LiveView is
never sent a panel and never opens one either — a real Chrome page held in the cloud for a phone that would show a
blank box is worse than a line saying so. The page's "Not now" closes it, ahead of the idle clock.

## Signed in on the phone

The panel streamed a desktop browser in the cloud to the phone. On real sites it lost twice over: the pages drew at
a desktop size nobody could touch, and a datacenter address is what shops' bot checks are built to stop. So for a
build that declares **`SiteView`**, the sign-in and the reading both happen **on the phone**, in a real WebView, and
the panel is only what an older build gets.

**The sign-in is the site's own page, on their phone.** `bots.site.signin` draws a `SiteView` (shared/types/sdui.ts
3e) at the catalog's `signIn` address: full size, their own keyboard, the SMS code filling itself in. Unlike
LiveView this WebView *keeps* what the site sets, so they stay signed in there the way any browser does. It may go
only to the site and the sign-ins it hands off to (`SIGN_IN_HANDOFFS`: Google, Apple), and the host is always shown.

**It always lands on the sign-in.** The catalog's address is only a start. The phone looks at the page every two
seconds (`phone.ts` `PAGE_SHAPE`); if it is not a sign-in, it presses the site's own "Sign in" (`FIND_LOGIN`), and
failing that tries the site's home once. Checked on real sites in a phone-sized Chromium (21 Nov 2026): Swiggy and
Flipkart open straight to the form; Blue Dart's home, then its own "Sign in", opens its drawer.

**Nobody says they are in; the phone notices** — with the panel's guard: never "signed in" until a sign-in has been
on screen, then two quiet looks in a row with no "Sign in" left on the page (`siteViewCore.ts` `signInStep`). Then
it calls `POST /sites/connected { site }`: **a host name, never a session.** The server keeps the fact
(`onPhone: true`: the app reads this site, the server's own browser never does), under the site's one name (`gate.ts`
`siteOf`: www.swiggy.com is swiggy.com). The session itself travels separately, by the account's session below.

**Reading is the phone's too.** The app no longer offers a watch (3 Dec 2026: the sites page is only the search, and
"Watch orders" went with its list); the routes remain. A watch whose turn it is was read by an unseen `SiteView` in
read mode: it opens the page with the session already on the phone, reads it by the server's own walk (`READ_PAGE`,
the same code), and posts the words to `POST /sites/watch/:id/read`. The order history's own unseen readers are drawn
by Xobe's door and Your space (`screens/sites/forYou.ts` `historyReaders`), not by this page. From there it is the server's read exactly: signed out
or not, three strikes, the model's card. **The manners stay here:** a read before the watch is due is answered from
what the server already has, with no model call, and the screen only draws readers for watches that are due.

**The scripts live on the server**, passed in the node's props, so how a page is looked at and read changes when
this server deploys. Every message back from the page is untrusted, parsed and capped on the phone and capped again
by the route; the most a lying page can do is fake a read of itself for the one person looking at it.

**Disconnect** (in Connected apps) removes the fact here; the account's session is removed with it, on every device
(below). The site's own sign-in stays in a device's WebView until they sign out on the site, as in any browser.

## The sign-in is the account's

A site sign-in belongs to the account, not to a device: sign in once on any device, use it on every device. (It used to
be the opposite: "the session never leaves the phone".) `onPhone: true` still means only that the app reads this site and
the server's own browser never does, since a data-centre address is what the big shops block; such a row may now also
carry cookies and storage.

**What is kept.** The site's cookies (httpOnly ones too) and its localStorage, as the app's site view holds them, in the
login row, encrypted with `CONNECTOR_TOKEN_KEY` exactly like a connector token (`src/connectors/crypto.ts`; with no key
nothing is written). What arrives is judged first (`src/sites/session.ts` `cleanSession`): at most 200 cookies and 200
storage rows, bounded names and values, 400 000 characters in all, and only what belongs to that site (its host, a
subdomain, or a parent with two labels that is not a public suffix like `co.in`) so a sign-in page cannot leave a
cookie for another site. Passwords and one-time codes still never reach us.

**Who gets it.** Only the person's own signed-in app, one site at a time: `GET /sites/session/:site` before the site
view opens the page, `PUT` after a sign-in and after a read, so a session the site renewed is renewed everywhere. Answers
carry `cache-control: no-store`, and nothing here is logged or listed: the connected-sites list never carries cookies. A
build that declares `SiteViewSession` is told where (`SiteViewProps.session.at`); the three steps are in the contract
comment in `shared/types/sdui.ts`. An iPhone is told only when its bundle also says `SiteViewSession2`, because the first
bundles held the site view on about:blank, which took the app down on iPhones (8.9.3 build 89); Android and the window
are told on either name. A build without it works as before, the session staying in that one view. A login the
server's own browser holds (the panel's) is not handed out.

**Sign out removes it everywhere.** Disconnect deletes the login row, and the session is in the row. `GET` then answers
404 and a device clears that site.

**One honest limit.** Some sites tie a session to the device that made it (a fingerprint, a device cookie) and may ask to
sign in again on a new device. That sign-in then replaces the held session, and the first device picks it up next time.

## What is built, and what is not

**Built:** the switch and its gates (`gate.ts`), the store (`store.ts`, migration **0098**), `engine.visit()`,
the page reader, the `site_read` role, the service and its manners (`service.ts`), and `tests/sites.test.ts`.

**Not built yet:**

* ~~**The routes and the screens.**~~ Built: `routes/bots/botsSites.ts`, `bots.sites` and the panel screen, and a
  way to add a site — `GET .../sites/search?q=&web=1` (any site: the catalog's by name, an address, a name looked
  up on the web; "Finding a site" above), reached from Connected apps, where what is connected is listed too.
* **The clock.** `dueNow()` answers which things are due; nothing calls it on a schedule yet.
* **The phone's half of the panel.** The server side is done (`sites/panel.ts`, `sites/frames.ts`, `engine.hold()`,
  the routes); what is missing is the component that draws the frames and sends the taps. It lives in `app/**`, so
  shipping it publishes an OTA — a decision for the owner, not for a build.
* **Acting.** One narrow piece is built: filling a food order's cart on the phone, never paying (docs/site-portrait.md).
  Anything wider is still the other half, and a much bigger one.
