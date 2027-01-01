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

Doing things came later, and never by the reader: X0 works a site only on the person's phone, after their tap, while they watch, looking
at the page before every step (docs/site-act.md). Nothing anywhere pays online. An order from its card fills the cart that way too; on an
app without it, a fixed script presses "Add" by each dish and "View cart" (`src/sites/history/phone.ts`),
and when they chose cash on delivery it goes on through the site's checkout (`src/sites/history/checkout.ts`). It
presses the site's own "Place order" only when the owner has switched that on (`SITE_COD_PLACE`, off). Otherwise it stops
with the order ready and that press is theirs (docs/site-portrait.md). The watching and reading below press nothing.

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

## A watch ends by itself

A thing is being watched only while somebody is really reading its page (`src/sites/life.ts`). Two clocks, and the first to run out ends it:

| | Not read for | In all |
|---|---|---|
| food, groceries | 6 hours | 2 days |
| everything else (a parcel, a ticket, an application) | 3 days | 60 days |

It does not matter why it was not read: the sign-in is on a phone nobody opened, the site is down, the page says nothing. No fault is counted for it. A watch
that is over is written down as `ended` by whoever reads it next (`store.ts` `settle`: the list, the count, the clock), so it takes none of the few places
a person has, the bots are not told of it, and there is nothing to migrate: rows weeks old come right on the next read. Activities says "Stopped checking" on the
day it was read last, never that it failed.

This is here because of 3 December 2026: the phone's reader of watches went with the sites page's list, the server passes by what is the phone's without a word, and
two dinners stood as being watched for twenty-three days.

* **X0's own watch on a site's orders page** ("Your orders") has no such end: the next order will show there. It goes with the sign-in it is read with, also when
  that moves to the phone, and one left behind gives up its place.
* **Signing out** stops what was watched on that site.
* **A watch they asked for on the orders page** is about one order, and is done when that order has come. (Only X0's own never is.)
* **The clock passes by what is a phone's** (`service.ts` `dueHere`). Those stay due until the phone reads them and stand first in the queue: before, five of them,
  anybody's, and no other page was ever read again.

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

**What a person calls it: Your sites** (30 Dec 2026). From 11 Dec it was called "App-environment", one row under Connect more in
Connected apps, and nobody looking for their sites found it. It is now a row of its own in the phone's **Settings** and **You**,
a part of its own on the window's settings card, and a row in Connected apps on both, **Add any site** ("Search by name, or type
its address"). A row's button is **Add** (and "Added" once it is theirs); a sign-in that lands says "Swiggy added". The words are
`ENV_NAME`, `ENV_HEAD` and `ENV_SAYS` in `experience/bots/sites.ts`. Whoever sites are off for sees none of these.

**The page is the search, the sites they added, and the sites people use under them** (`bots.sites`; the suggested list since
10 Dec 2026, "The directory" below). No cards and no checking. Each site they added has its name, how it is held, and Disconnect
— or Sign in, when its slip stopped working (`screens/sites.ts` `connectedSite`); it is listed the same way with their connected
apps (`bots.apps`) and on the window's settings card.

The search takes a name or an address, and answers as it is typed (`src/sites/find.ts`; in the window on Enter or Find, whose box
runs nothing as it is typed in):

1. **The sites we have checked** (`src/sites/catalog.ts` and its directory, `src/sites/directory.ts`): by name, by a slip
   of the keyboard, by what they sell or by what kind of site they are, the person's country's first ("The directory"
   below). Typing "Swiggy" picks the host, and Connect opens that site's own sign-in, so for these nobody has to read a
   domain and judge it. A site that moves its sign-in
   is an edit to that file, which is a pull request somebody reads. The catalog also knows each site's orders page,
   which is what the order history needs.
2. **Any site, by its address.** "myntra.com" or "https://www.zeptonow.com/login" is its own row at once, opened over
   https exactly as typed. A catalog site typed as its address is the catalog's own row; its sign-in's address typed
   whole is opened as typed.
3. **A name nothing above is, on Find.** Find (or the return key) looks it up with our web search
   (`web/search/engine.ts`: "<name> official website <their country>" and "<name> login"). It is asked whenever no row
   IS what they typed (`find.ts` `answered`), and what it finds goes above the rows that are only near it. A result is
   kept where its address is the name or its first letters, or carries it ("zepto" finds zeptonow.com), or where it is
   among the first three and its own front page is called by the name; then the row says to read the address. Never a
   site about other sites (an encyclopaedia, a review site, an app store) unless that is the one asked for, never one
   that only looks like another; one row a site, at most three: the name itself first, their own country's address before
   another's. Held to 30 lookups a person a day; typing never asks the web.

### A row that is near it is not it

Until 31 Dec 2026 the web was asked only when there was no row at all, and some row nearly always came: any one word of what was typed was
enough. Of 209 well-known names typed in India, 74 gave their site first, 37 gave another ("hdfc bank" was PayPal, "gmail" Royal Mail, "jio"
JioHotstar) and 98 gave nothing, though most were names everybody knows. Now a name of several words is taken together, a word that only
starts like it no longer counts as it, and a short word is no slip of another ("bata" is not Tata). The same 209 give 207 first and none
wrong. The two left are an airline that is part of another now, and "x", which is one letter: the search starts at two. A second list, 449
names of India, the US and the UK written without looking at ours, gave 156 that were not there; most are now, and what is left is closed, has
nothing to sign in to, or is a part of a site we do have.

### Found by name only

`src/sites/directory/named.ts`: 499 banks, government offices, mail, social networks, work tools, games, news and the rest that a person may
type the name of. The directory leaves them out on purpose ("The directory" below): X0 has no errand to suggest there. But "add any site" is
these too. So their name and address are known, and that is all: never in the suggested list, never offered for what they are for, never found
by a kind word. Every Indian bank is at its `.bank.in` address, where the Reserve Bank had them all move; that ending belongs to nobody
(`ownName.ts`), so one bank's page is never taken for another's. `scripts/verify-site-directory.ts --named` checks that each answers.

A name under a listed site is that site only where the same owner holds both (`catalog.ts` `under`): mail.google.com is Google's,
acme.slack.com is Acme's and not Slack.

**Theirs before everybody's** (`src/sites/yours.ts`, 30 Dec 2026). Above those: a site they have already that answers the
words, their work's own site ("acme" for somebody whose account is confirmed at acme.com; never a mail company's), and their
team's own corner of a service ("acme slack" is acme.slack.com, "jira for acme" is acme.atlassian.net), which is also opened as
typed and not taken for the service's front page. The part after the @ is looked at on this server and goes nowhere.

**The address is always shown.** Every row shows its host under its name, so what they are about to sign in to is
there to read.

### Is it the real one

Until 30 Dec 2026 a row off the catalog carried nothing more, on purpose: a warning on every shop we had not heard of says
nothing about any of them. It still does not. What is said now is said only where there is a fact to say
(`src/sites/standing.ts`), and only in two cases:

* **It reads as one of ours and is not it.** "amaz0n.in", "swiggy-login.com", "flipkart.com.offers-sale.xyz", a letter from another
  alphabet, one letter off a long name, a name of ours at an ending it is not kept at, a bank's name beside one of the words such an
  address is hung with ("hdfc-kyc.in"). The row says "Not Swiggy, which is
  swiggy.com.", the real one is put above it, and the sign-in page says it again. It can still be added: a small shop is allowed
  a name close to a big one's. One found on the web, not typed, is left out.
* **Nothing is at the address.** Looked up when it is a whole address (1.2 s at most, ten minutes kept), and only a plain "no such
  name", or one on somebody's own network, counts. The row says so and has no sign-in. Trouble of our own says nothing.

## More than one account

A person can have several on one site: their own Amazon and the family's (`src/sites/accounts.ts`, migration **0155**, 30 Dec 2026).
**One is in use at a time**, and it is the login row it always was, so every reader, bot and task goes on asking for "their sign-in
on this site" and is given that one. The others wait in `site_accounts`, encrypted the same way, each with its own cookies, storage,
orders page and map, six at most. To use another is for the two to change places: whole, one at a time, the one in use put away
before the other takes its place, so nothing that fails half way loses either.

* On the site's own page (`bots.site.portrait`, "Accounts"): the ones they have, **Use**, **Remove**, and **Add another account**, which
  opens the sign-in clean (`?account=new`: the device clears the site first). Only a build given the account's session has it: on any other
  the first would be signed out by the second.
* Whose is whose is the name the site's own page greets them by (`phone.ts` `signInNote`: "Hi, Rahul"), else "Account 2". The same one
  signed in to twice is one account.
* A session comes back under the account it was opened for (`?account=<id>`). One that is not in use any more is refused, never written over
  the one that is.
* What was learned of them there (the dossier, research) was the other account's, so a change forgets it and it is learned again.
* Disconnect signs out of all of them. A bot is told which there are and which is in use, and can be asked to do a thing as another
  (docs/site-act.md).

## The directory

Before anybody types, the page offers the sites people actually use, the way a phone's settings offer the apps to connect:
a **Suggested** list, each row the site's logo on a tile, its name, what it is for and its address ("Food · swiggy.com"),
and Connect, which opens that site's own sign-in. A site they have is in their own list above, not here. Typing hides both lists and searches;
emptying the box brings it back. It is all drawn by the server, so the phone and the window get a new list the day it
deploys, with no app release.

**What is in it** (`src/sites/directory.ts`, which gathers `src/sites/directory/*.ts`, one file a part of the world, after
catalog.ts's six to make `SITE_CATALOG`): 1,148 sites and apps across 92 countries. The ones everybody uses (Netflix,
Uber, Booking.com, Spotify, Wise, Marriott, Klook, 17TRACK…), and each country's own:
India, the US, Canada and Latin America (Brazil, Mexico, Argentina, Chile, Colombia, Peru); the UK, Ireland, Germany, France,
Spain, Italy, the Netherlands, Poland, Sweden and Türkiye; the Emirates, Saudi Arabia, Egypt, Qatar, Kuwait, Bahrain and Oman;
Nigeria, Kenya, South Africa, Ghana and Morocco; Australia, New Zealand, Japan, South Korea, Singapore, Malaysia, Indonesia, the
Philippines, Thailand, Vietnam, Hong Kong, Taiwan, Pakistan, Bangladesh, Nepal and Sri Lanka; and, since 11 Dec 2026, the
smaller markets with their own sites too: Norway, Denmark, Finland, Belgium, Austria, Switzerland, Portugal, Greece, Czechia,
Slovakia, Hungary, Romania, Bulgaria, Ukraine, Israel, Jordan, Iraq, Lebanon, Algeria, Tunisia, Côte d'Ivoire, Senegal, Uganda,
Kazakhstan, Ecuador, Uruguay and Central America. Every country listed has at least five of its own. **Only sites the app can act on
for a person are listed**, in twelve kinds (`DIRECTORY_CATEGORIES`, 11 Dec 2026): Shopping 290, Travel 202, Grocery 126,
Parcels 93, Food 87, Fashion 82, Pharmacy 78, Streaming 73, Tickets 52, Finance 32, Stays 27, and Bills 6 (the wallets people pay
bills from: Paytm, PhonePe, MobiKwik, Freecharge, CRED, Fawry). Each entry is a host (what its cookies belong to), a start for the sign-in (its front page
unless its sign-in page is known: the phone presses the site's own "Sign in" from there), what it is for, `regions` (ISO
country codes, or `*` for everywhere), `rank` (1 to 100, how much it is asked for there), the other names people type, and
`keywords` for what it sells. A company that keeps each country on its own address is listed once per country (Amazon,
Shopee, Lazada, foodpanda, Daraz, Jumia, Vinted, Decathlon…).

* **Verified, not typed from memory.** `npx tsx scripts/verify-site-directory.ts` opens every entry's start over https with
  the certificate checked and follows the site's redirects: an address that does not answer as itself, or sends visitors to
  another company's address, fails it. Two answers short of a page still count, and are listed: **quiet** (the front page
  never answers a data centre, but its certificate checks out and names it: MakeMyTrip, Goibibo, Kroger), and **refused**
  (the site cuts this checker off before a page, by a reset or an empty reply, and Google's favicon service holds a logo
  for exactly that address, or one of its own apps on Google Play links it: ZOZOTOWN and Showmax do this to data
  centres).
  A bad certificate is never either: it fails. The first run of 10 Dec 2026, 997 entries: 965 ok, 3 quiet, 29 failed,
  all dealt with. Nine had moved (Zoom to zoom.com, Korail to korail.com, Mr D to mrd.com, EPFO to epfo.gov.in, Air New
  Zealand to airnewzealand.com, McDonald's India to its own mcdelivery.co.in…); eight were dropped (an expired or
  unverifiable certificate: Cold Storage, Ecom Express, CFE, MTN Ghana, SMSA, SpiceJet; foodpanda Thailand closed;
  6thStreet sends visitors to another name); the rest refuse a data centre. Three more were dropped because nothing
  independent shows them live from here: Indane and HP Gas (every address of theirs cuts this checker off, Google holds no
  logo for them and no app of theirs links them) and Tazkarti (no logo of its own anywhere). **Last run 10 Dec 2026, 986
  entries: 974 ok, 3 quiet, 9 refused, 0 failed**; of those, the 734 kept on 11 Dec are 6 refused (ZOZOTOWN, Spirit, Showmax,
  eSewa, ONCF, Thế Giới Di Động) and the rest ok or quiet. **The 427 added on 11 Dec**, checked the same day: 402 ok and 9
refused at first; 16 not, all dealt with: eight had moved or were typed wrong (efood is e-food.gr, Mr Price mrp.com,
PARKnSHOP pns.hk, CDON cdon.se, Matsukiyo matsukiyococokara-online.com; Inkafarma, ODEL and four sub-name addresses start
without "www"), Interpark Ticket is now Yanolja's NOL (one more name for Yanolja), and nine were dropped (Carrefour's
Kuwait, Oman, Bahrain, Jordan and Taiwan addresses, Qoo10 Singapore and SastoDeal answer nothing; foodora Finland and Xanh SM
send visitors to another address). Three more went because no logo of theirs could be found anywhere a
  server can read (US-Bangla, Bhat-Bhateni, and Slot, whose only app match was a casino game). Run it whenever an entry is added or changed (`AT_ONCE=16` for speed).
* **One address, one session.** The phone's sign-in may go only to the site's own address (and Google's and Apple's), so a
  company that sends each country to its own address is listed a country at a time (Airbnb: airbnb.co.in, airbnb.co.uk…),
  one that moves visitors between addresses by where they are is left out (Skyscanner), and an everywhere site a country
  does not have says so (`notIn`: Temu, SHEIN and AliExpress in India, AliExpress in the US, Disney+ in India, Uber Eats in
  the countries it left). A service open in only some countries lists them (Wolt, Glovo).
* **Left out on purpose:** banks and brokers (reading a bank as a person is not a thing to offer in a list), email,
  messaging and social networks (they are connected apps), Google's own services, China's sites (they need a Chinese
  number), and anything that closed or moved into another company. And, since 11 Dec 2026, everything a person has no
  errand for in the app: utilities (power, gas cylinders, water: BSNL, Indane, HP Gas…), phone, TV and broadband carriers'
  self-care portals, government (passports, tax, ID), insurance, health, jobs, property, cars, gaming, news, learning,
  tools and home services. 252 such entries were listed on 10 Dec and taken out; a site the person wants that is not in the
  list is still connected by typing its address.
* **Every site wears its logo** ("Logos" below): a file in this image for every entry.

**Which country** (`src/sites/region.ts`): from what the device already sends with every screen, its language tag
(`capabilities.device.locale`, "en-IN") and its UTC offset. The tag decides, except a stock "en-US" on a clock plainly
elsewhere (most Indian laptops), where an offset that is one country (+5:30 India) decides; nothing else is looked up or
kept. It reaches the screen as `BotsCtx.locale`, and every search carries it as `cc`.

**The suggested list** (`catalog.ts` `suggestedSites`): the country's sites and everybody's, by rank with the country's own
a little ahead, at most three of a kind at the top so the first screenful reads as the things people do, one entry a name
(their own Amazon, never another country's). A country the directory does not list, or none, is offered what everybody uses.
`GET .../sites/suggested?cc=` gives the same list to a client that wants it again.

**The smart search** (`catalog.ts` `searchSites`), as it is typed, eight rows at most:

* by name, first; by another name ("mmt", "bms", "tata sky"); by its address ("booking.com" finds Booking.com and an address
  finds nothing but the entry whose host it is);
* by a slip: one letter off up to six letters, two from seven ("flipcart", "zomatto", "amzon", "netflx"), never for a word that
  is itself in the directory's vocabulary ("iphone" is Apple's, not one letter off "phone pe");
* by what it sells ("pizza", "iphone", "cricket") and by kind ("groceries", "train", "cab", "recharge", "medicine"), the kinds'
  words being those `dossier/category.ts` reads a home page by, plus what people type; filler is dropped ("order food" is
  "food", "open my swiggy app" is "swiggy");
* where the person is: their country's sites first, then everybody's; a site only another country uses is found by its name
  ("tesco" from Delhi) and never by what it sells (no American pharmacy for "medicine" in Delhi). A word that names a kind is
  never a name, even where a site lists it among its other names or is one word of its name, so "food" in London is
  Deliveroo and Just Eat, not Swiggy, and "pizza" in Delhi is Domino's India, never America's Pizza Hut.

Anything typed with a scheme in front ("javascript:…", "https://…") is read as an address and nothing else: only its host
can find a row.

**What it does not do yet.** The rank is a judgement written in the file, not a measure of anything; a country's list is as
good as its lines. The check runs from a data centre outside India, so a site that sends Indian visitors somewhere else is
caught only where it does so for everybody.

## Logos

Every site in Connected apps, on the window's settings card, in the Suggested list and on the search's rows wears a face of
its own: its company's logo, from one of four places, or else its own mark, drawn (`src/sites/icon.ts`), in this order.
**Every site in the directory has its logo in this image** (one of the first two), so the list before anybody types and
every directory row is drawn with real logos at once, never a letter and never a wait on a site.
An entry is added with its logo.

1. **A file in this image**, for the well-known sites (`src/sites/logos.ts`: Swiggy, Zomato, BigBasket, Paytm,
   PhonePe, BookMyShow, airlines, hotels, big shops, and 49 of the directory's: Tesco, DoorDash, Shopee, Grab, Zalando…). Drawn from Simple Icons by `scripts/make-app-icons.ts` like the
   apps' logos (`experience/appIcons.ts`), and served from `/icons/`. A site matches on its name or a name under it,
   never a look-alike ("swiggy.com.evil.net" is not Swiggy).
2. **The directory's own tiles**, for every other directory site (`src/sites/siteLogoData.ts`, `icons/sites/<host>.png`,
   served from `/icons/sites/`): its own logo, found once by `npx tsx scripts/make-site-logos.ts` and kept as a 128 px
   rounded tile like the Simple Icons ones. Where it comes from, the largest found winning: Google's favicon service
   (what it holds for the site, up to 256 px), the site's own apple-touch-icon or the icons its page names, and, where all of
   those are under 96 px or none came, **the site's own app**: Google Play (taken only when the app's id names the site and
   its page links the site's own name, as eBay UK's app links ebay.com), else the App Store (only when the app's seller is
   the site's address, or its bundle id and title both name it; Apple's search is asked once every five seconds, and rests a
   minute when it says no). A logo that fills its square keeps it, its corners rounded; one on a clear ground sits in the
   middle of a white tile, or a dark one when the logo itself is white. The tile is the site's for exactly the host it is
   kept under, never a name beside it ("pay.nykaa.com" does not wear Nykaa's). Run it after adding entries
   (`--only=a.com,b.com` for some, `--improve` to try again for every tile made from a logo under 96 px, `--sheet` for
   contact sheets to look over); it writes the list after every site, so a stopped run leaves files and list in step.
   An app for a company's staff or partners (riders, drivers, sellers, business, cargo, artists, agents) is never taken.
   Where nothing above finds a site's logo, or finds the wrong one, a short list in the script (`BY_HAND`) names where its
   own company publishes it, each line with why it is theirs: Flipkart's is its main app (never Flipkart Lite), IRCTC's is
   IRCTC Rail Connect (not its catering app), Blue Dart's is the wordmark on its own front page, Keeta's is its food app
   (a power-bank app shares the name), Carrefour Egypt's and Qatar's are MAF Carrefour's app (their sites wear Majid Al
   Futtaim's emblem). The app search only asks that an app's id hold the brand and its page link an address of that name,
   which a game or a namesake can pass, so every tile is looked at before it ships. Of the 1,148 sites, 11 Dec: 110 wear a
   Simple Icons tile and 1,038 their own (340 from their app, 645 from Google's service, 53 from the site itself), 1,020 of
   those from a logo of 96 px or more; all of them were looked over on contact sheets, and identical tiles are only ever
   one company's (Amazon's twenty countries, Just Eat Takeaway's brands, Elkjøp's Nordic names). 7.6 MB in all.
3. **The site's own**, for any other site: its apple-touch-icon, the icon its page names, or its favicon.ico, asked
   for by the server **from the site itself** first, through the same guard as every outbound read (public addresses
   only), with the honest bot name. An .ico becomes a PNG (a phone's Image does not draw .ico); an SVG is skipped.
   Held in memory, served at `/v1/site-icon/<site>.png?sig=…`, signed per site with a secret made at start, so the
   route answers only links this server made and never fetches anything itself.
4. **Google's favicon service**, only when the site refused us or gave only a tab's speck (under 64 px): most big
   Indian shops refuse a server outright (Myntra, Meesho, Ajio, Nykaa, Zepto, Blinkit, Swiggy all answered 403 or a
   holding page from here), and Simple Icons has no file for them, but the service keeps their real logos (Myntra 180,
   Nykaa 230, Zepto and Blinkit 256, Meesho 32, Ajio 24). Asked by this server for the site's **bare name and nothing
   else** (`/s2/favicons?domain=myntra.com&sz=256`): no person, no account, no cookie, and at most once a week a site
   for everybody together, since what comes back is held like the site's own. So Google can learn that somebody here
   connected Myntra, never who. Its grey globe for a site it does not know (a 404) and anything under 24 px are never
   taken; the bigger of the site's own and the service's wins. `SITE_ICON_SERVICE=off` never asks it.
5. **Its own mark, drawn**, for every other site (`src/sites/mark.ts`): its letter on its colour, as a rounded tile like
   the logos beside it. The letter is the site's name's (the catalog's name, else the first letter of its own name:
   "shop.example.co.in" is E). The colour is the site's own when its page declares one (`<meta name="theme-color">`,
   read on the same look as its icons; a white page's white or a grey does not count), else one of twelve, picked by
   its name so it is the same on every screen. No font engine and no browser at run time: the letters were drawn once
   in the app's own face (Geist SemiBold) by `scripts/make-letter-marks.ts` into `icons/letters.bin`, and a tile is
   that coverage over the colour, written as a PNG and kept. A letter on a colour is nobody's logo.

**Never a broken picture.** A screen is handed a link only for a logo already held and checked by its bytes, or for a
mark this server draws. Many big shops refuse a server their favicon (Myntra, Swiggy and Zepto did, from this
container): the well-known ones are why the files exist, the directory's tiles cover every other site in the list (redBus,
which has only a 16 px favicon anywhere, wears its app's icon), the service covers most sites beyond it, and one nothing has
wears its mark — when a logo does arrive, its link is a new one, so no app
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

## When a site changes

Sites redesign: the link to "Your addresses" moves, the orders page gets a new layout, a menu becomes a drawer. X0 reads
those pages for people, so it has to notice and keep up rather than quietly read nothing for months
(`src/sites/changes.ts`, 11 Dec 2026). Every read already comes back with the page's address, title and controls, so this
needs nothing new from the phone, and it works for any site, not only the directory's.

* **A page's shape** (`shapeOf`) is its furniture: the words of its buttons, links and fields, four words and 30 letters at
  most (anything longer is content), numbers as "#", each hashed to eight letters, plus its path's pattern (ids as ":").
  Never its words, items, prices or names. **The usual shape** is what two good reads agree on, so one person's items fall
  away and the site's own furniture stays; it is refreshed from good reads every thirty days.
* **Three things say a page changed**, pooled across everybody who reads that site: a read **drifts** (less than half the
  usual shape is on it), a kept address **moved** (it now lands on the front page, or on a page that says not found), or a
  read **failed** (the reader got nothing usable).
* **Moved, for one person, is fixed at once:** the address comes off their map and their home page is read again soon, where
  the site's own link to the page's new address is found (`mapKeep.ts`); an orders page kept for them is forgotten, and the
  next read hops from home to the site's own "Your orders" again (`history/phone.ts`). The catalog's own orders pages are
  fixed in the catalog.
* **Changed** is three reads that drift or moved, from two people (or from the only person who reads that site): logged
  (`sites: freshbasket.in: its orders page changed`). The reader reads words with a model, not fixed rules, so a new layout
  usually reads as well as the old: once two reads of the new shape agree and still yield, that is the usual shape now and
  the page is steady again ("kept up with it"). Three good reads in the old shape settle it too (a sale banner, an outage).
* **Broken** is changed, and three of the last five reads got nothing: logged as a warning, and that page of that site is
  **not read for anybody for twelve hours** (`paused`: the dossier's trace and the orders readers skip it), so nobody's model
  budget goes on a page that yields nothing. Then one read probes it: a probe that yields makes it steady on the shape it
  has now; one that does not rests it again. What was read before is kept and still shown meanwhile.
* **Where it is kept:** `site_changes` (migration 0134), one row per site and page, for everybody, like `site_known`; who
  read a page is a hash of their id, kept only to count distinct readers. One watch is shared by the dossier and the orders
  reader and loaded at start (`server.ts`).
* **For operators:** `GET /v1/admin/sites/changes` (x-admin-secret) lists every site page that is changed or broken, the
  latest first. A broken page is the one to look at: a directory entry whose address or `orders` page needs updating, or a
  page the reader cannot make sense of. `scripts/verify-site-directory.ts` catches the other kind of change, a site that moved
  or closed, and is worth running weekly.

**What it does not do yet.** It watches the pages that are read (home, addresses, payments, wishlist, cart, orders); the
sign-in itself (`PAGE_SHAPE`, `FIND_LOGIN` in `sites/phone.ts`) and the cart and checkout steps are not watched yet, and a
sign-in that stops being recognised shows only as people failing to connect. A broken page is logged, not paged to anybody.

## Knowing the site

The map says where a site's pages are. This says what the site is, and what is on those pages for this person. It is two
things, kept apart on purpose, because one is true for everybody and the other is about one person.

**What is known of a site, for everybody** (`src/sites/known.ts`, table `site_known`, migration **0130**). What it is for, and
the address of its own search. The first time anyone's phone reads a site's home page, the server learns both, keeps them
once, and a second person who connects the same shop finds it already known. The catalog's six sites keep what the catalog
says; a site is only learned where the catalog is silent. The kept rows are read into memory when the server starts.

* **What it is for** (`dossier/category.ts`, `facts.ts`): one of food, grocery, shopping, fashion, pharmacy, travel, stays,
  tickets, parcels, bills, finance, learning or other. First by rules, free: the words the site says of itself in its
  host name (3 points a word), its title (2) and the first 3,000 characters of its home page (1 a word, 6 at most), a
  word counting once however often the page repeats it. The answer is taken when the winner has at least 3 points and
  leads the next by 2. Otherwise a small model (role `site_facts`) is asked to pick from the list, once, and that is
  all it is asked. What a site is for is also what kind of site it is to the rest of sites: a site that is not in the catalog
  and was learned to be food is ordered from as a food site (`history/kinds.ts` `kindOf`).
* **Where its search is.** The phone looks on the home page for a form that sends a GET and holds a search box, with its
  action on the site's own host (`dossier/phone.ts`), and reports it as an address with `{q}` where the words go.
  Because what one phone says is then used for **everyone**, the address is held hard (`known.ts` `cleanSearchUrl`): https,
  on the site or a subdomain of it, no login in it, at most 300 characters, `{q}` exactly once, and shaped like a search
  and nothing else. One question only, named the way a search box is (`q`, `query`, `search`, `k`, `keyword`, `s`,
  `searchterm`, `text`, `term`), on the front page or on a path that says search (`/search`, `/s`, `/find`, `/results`,
  `/catalogsearch/result`…). A path that does something is never kept, so a page cannot teach every user a link that
  acts. A bad address is ignored and nothing changes. Research reads the site's search through it
  (docs/site-research.md); the catalog's own search address is used before a learned one.

**What is known of a person on a site** (`src/sites/dossier/`, table `site_dossiers`, migration **0130**): the little their
pages teach. Where it delivers to, the ways they can pay, what they saved, what is in their cart.

* **Delivers to** is the saved addresses page, and of each address only its **label** ("Home"), **area**, **city** and
  **postal code**, six addresses at most, the default one marked. A street line, a house or flat number, a landmark, a name,
  a phone number or an email is never asked for and never survives: the model is told not to copy them, and each of the four
  kept fields must be written on the page or it is dropped.
* **Ways to pay** are the payments page, read by rules alone with no model: which of cash on delivery, UPI, card, net
  banking, wallet, EMI or a gift card the page mentions. Never a card, account or wallet number, and never a balance.
* **Saved** is the wishlist, 30 names at most, and **cart** is what is in the cart now, 20 at most, each with a price when
  the page shows one. A name or a price the page does not show is dropped, the way a quote is held to its page in
  docs/site-portrait.md. A cart page with nothing on it clears the cart fact.
* **Near** is where they are in words, "Koramangala Bengaluru". It is the default address's area and city when one is known,
  and otherwise what they said when asked (research asks once, for food, docs/site-research.md). Letters, digits, spaces,
  commas and hyphens, 80 characters.

**Read on the phone, on a schedule** (`dossier/service.ts`). The pages are read unseen by a SiteView in read mode, exactly as
the orders page is, and only for a site they are signed in to on the phone that has not refused three times:

| page | read | where it is found |
| --- | --- | --- |
| home | the first time, then every 30 days | the site's home |
| saved addresses | every 7 days | the map's `addresses` place |
| payment methods | every 30 days | the map's `payments` place |
| wishlist | every day | the map's `saved` place |
| cart | every 12 hours | the map's `cart` place |

A page whose address the map does not have yet is not read, so the four pages after home start once the map has found them
(a first look at the account page does it, "The map of a site"). At most three pages of one site are asked for at once, the home page
first and then the most overdue, and a screen draws at most two unseen reads in all.

* **A page that is not yet due costs a database read and nothing else.** The floor is held on the server, so an app that asks
  too often never causes a model call.
* **An unchanged page costs nothing.** Its hash is kept, and a page with the same words is not sent to a model again.
* **A read that failed, or that met a sign-in, is tried again in half an hour**, not in a month, because what it hit is
  usually gone by then. A sign-in page teaches nothing.
* **Every page read also feeds the map** (`mapKeep.ts`, the part of the orders read that keeps a page's links, shared now by
  the orders page and these), so one more look at their account fills in more of "The map of a site".

Where it shows: the site's own page (`screens/sites/forYou.ts`) has an "On Swiggy" card of facts only, with a line for each
thing known and none for what is not; Connected apps lists their sites under what each is for ("Food", "Groceries"…),
and the order's confirm card names where it will deliver. Talk's bot is told each site's category and facts in the least
room (`bots/run.ts` `reachOf`, the site the words name in full and the others by name and what they are for), and has
`site_about` (read only) for the rest. It says what it can do on a site from that: search and order, search and compare
only, or neither. It is told the words are data a site wrote.

**Money and manners.** One tiny-model call at most per changed page, capped at `SITE_FACTS_PAISE` (40); payments, and a
home page whose words settle what the site is, cost nothing. Nothing here can press, type or spend. **Forgetting:** "Forget
all of it" on a site's page, and Disconnect, delete their dossier, their research runs and the orders learned on that site. What is known
of the site itself stays, since it is about nobody.

**Routes** (`routes/bots/botsSiteDossier.ts`, behind `CLOUD_BROWSER` like the rest): `GET .../sites/dossiers` (their sites
grouped by what each is for, and the pages due), `GET .../sites/dossier/:site`, `GET .../sites/trace` (only the pages due),
and `POST .../sites/dossier/:site/read/:page` for one page read on the phone. What the phone sends is held to what a read
can be: text of 20,000 characters at most, and a body bigger than that is refused rather than clipped.

**What it does not do yet.** It reads these four pages and the home page, and nothing else of a site. Only a phone reads
them, since a data-centre address is what shops block. A site with no home-page search form teaches no search address,
and research does not start there: the ask is answered as it was before research existed. Until migration 0130 is run nothing is kept
and sites work as before.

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
the panel is only what an older build gets. **Always** (31 Dec 2026): since 17 Dec a server with a browser of its own had
taken the sign-in back from every phone, so that a site could be looked at with the phone off, and people were shown a
picture of the page instead of the page: in a small box, half its images refused, on the site's front page with the way
in left to them. The account's session does that job now (`open.ts`; "What is kept" and docs/errands.md).

**The site is the screen.** Under the back arrow it has everything to the foot of the phone, edge to edge
(`PageOpts.fills`, `EDGE_TO_EDGE` in `kit.ts`), and the page round it does not scroll; so has the site X0 works on while they
watch (docs/site-act.md). In a page that scrolled it was only ever as tall as the least it asked for. On Android it gives up
the room the keyboard takes, so the field they type in stays above it (the iPhone's web view does that itself).

**The sign-in is the site's own page, on their phone.** `bots.site.signin` draws a `SiteView` (shared/types/sdui.ts
3e) at the catalog's `signIn` address: full size, their own keyboard, the SMS code filling itself in. Unlike
LiveView this WebView *keeps* what the site sets, so they stay signed in there the way any browser does. It may go
only to the site and the sign-ins it hands off to ("Where a sign-in goes on" below), and the host is always shown. Everything on it is theirs to do: the
password, the code, the choice of account. Google refuses sign-ins inside some apps, and Facebook does on Android; the site's
email or phone sign-in still works there.

### Straight to the sign-in

**It starts there.** Nearly every site of the directory used to start on its front page, 1,140 of 1,148, and the way in was found while the
person looked on. Where a site's own sign-in is (`known.ts` `signInOf`) is now, in this order:

1. the catalog's own word for it, where that is not just the front page;
2. **the table** (`src/sites/signIns.ts`): found by walking to it on the real site as a phone would, then opened by itself as somebody
   new, to be sure it is a sign-in without the walk (`scripts/find-sign-ins.ts`). The big shops that shut their door on a server were filled in
   by hand, and are marked so (165 sites; with 1, 308 of the 1,647 we know by name start on their sign-in, and they are the ones most people
   have);
3. **what was learned**: the address the first person's sign-in was at (`site_known.sign_in`);
4. **what the site itself says, asked then** (`src/sites/signInFind.ts` `wayIn`): on Find, and when a sign-in is opened with nothing known, the
   server reads the site's front page and takes the link it signs people in by; with no such link, the usual addresses, and only one with
   somewhere to type; and where the page does not say, it goes over the site in a browser ("Any site, looked at first", below). 2.5 seconds at
   most is waited for it; it goes on, and is kept for everybody after. Never a seller's or a partner's door, nor that of whoever writes the
   site (`/wp-login.php`), nor something written about signing in (`/blog/a-login-bug`), and never off the name the site's owner holds
   (`ownSignIn`). What a phone says of a site is held tighter than what the server read there: to the site's own front host.

It is used everywhere a site is picked: the search, the suggested list, "Sign in" again, another account, and a bot's offer.

**And where the start is only a start, it is walked.** The phone looks at the page (`phone.ts` `PAGE_SHAPE`), quickly until there is a sign-in and
every two seconds after; if it is not one, it presses the site's own "Sign in" (`FIND_LOGIN`), and failing that tries the site's home
once. A start that is not the front page is first given about four seconds, counted from when it has loaded, to draw its form: many sign-ins
are empty for a moment, and the app used to leave for the front page in it. One the site says is not there (404) is left at once.

**They see it when it is there.** Over the page, until the sign-in shows, is a quiet cover, "Opening the sign-in page": a front page that
shifts, opens a menu and turns into another page is nothing to look at, and a finger on it part way stops the walk (`siteViewCore.ts`
`coverOf`). What happens where none is found is next.

`FIND_LOGIN` knows "Sign in" in the languages sites are written in (`src/sites/signInWords.ts`), and where there is no such button it
looks, in order, for a link whose address is a sign-in's, one kept in a closed menu, their "Account", and the menu itself. "Continue
with Google" is never pressed for them, nor a seller's, an agent's or the company's own people's door. What is learned of the way is a plain
path on the site that says sign-in, with nothing of anybody's in it; an old one costs nothing, since the walk starts from there.

**The walk goes on by itself.** The app asks for the press once a page, and a page is seldom ready at once: the button is drawn a moment
later, the first press does nothing, or "Account" leads to a page of its own with "Sign in" on it. So the script stays for a few seconds
and presses again where it has to: each thing once, the way in itself twice at most and never under what it opened, nothing on a page with
a "Sign out", and nothing more from the moment they touch the page. Tried on 62 sites from our own machine, 28 of which turned
it away: of the 32 that let it in before and after, 10 reached their sign-in before this work and 22 after.

**How it does** (31 Dec 2026): 48 of the most used sites that let our machine in, opened as the app opens them, before this work and after. 25 came
to their sign-in before and 38 after, and in 3.3 seconds against 5.8 (the middle one); none was lost. The rest are IKEA, FedEx, DMart and the
like, where the page is theirs to look round.

**What counts as a sign-in is what the big apps really draw** (31 Dec 2026, from looking at the ones that were missed): a button that is only a box
which takes a tap (Ola's "Next", Groww's "Continue with Google"), "Send One Time Password", a number box and its button far apart in boxes in
boxes where that part says it is a log in (Urban Company, ixigo), a number pad of the site's own with no box at all (magicpin), a sign-in in a
page inside the page (Apple's). A recharge, a newsletter, "get the app by text" and a far-off button still are not. On the way there, "Continue
on web" is pressed past an app's promotion, a little person with no words is their account, and a way in that names somebody else
("International Patients Login") is taken only when there is no other. Without this the page stayed covered, and signing in was never noticed.

**Nobody says they are in; the phone notices** — with the panel's guard: never "signed in" until a sign-in has been
on screen, then two quiet looks in a row with no "Sign in" left on the page (`siteViewCore.ts` `signInStep`). A page that asks for
a code, waits for a tap on another phone ("Approve this sign-in"), chooses between accounts or is half drawn on the way back is
still a sign-in (`phone.ts` `shapeScript`; every kind is a page in `tests/site-sign-in-page.test.ts`). Then
it calls `POST /sites/connected { site }`: **a host name, never a session.** The server keeps the fact
(`onPhone: true`: the app reads this site; the server's own browser opens it only for a bot they made), under the site's one name (`gate.ts`
`siteOf`: www.swiggy.com is swiggy.com). The session itself travels separately, by the account's session below.

### Any site, looked at first

Any site can be searched for or typed, and plenty have nothing to sign in to: a blog, a company's brochure, an address that is for sale. They
used to be offered with an Add like any other, and opened on their front page. Nobody is taken to one now: it is said, and the app stays where
it is.

**What the server makes of a site** (`signInFind.ts` `wayIn`), before anybody goes there:

- **a sign-in**, and where: Add opens on it;
- **none**: it was gone over and has no way in. The row says "No sign-in here, so there's nothing to add. Just ask X0 about it.", with no Add;
- **nothing there** (`pageSays.ts` `nothingIn`): the address is for sale or parked, the site is not open yet, or nobody has put one there. A
  real site says such things of other things ("Coming soon: linen"), so each counts only on a page with next to nothing else on it;
- **moved** to another name (twitter.com, which is x.com): the row is the site it is now. The same name in another country is not a move, only
  where our server happens to be;
- **not sure**: the person's phone looks.

**"None" is said only of a site seen whole.** A plain read is not enough: of 200 well-known sites, the front page of 6 that have a sign-in never
speaks of one until its scripts have run. So the server goes over the site in its own browser, as the phone would and with the phone's own two
scripts (`signInWalk.ts`), one at a time, sixteen seconds at most, as a stranger. It says "none" where the page has drawn itself, with enough on
it to be a site's, its menu opened, and nothing on it, shown or not, spoke of signing in or of an account for five seconds: no word, no icon
("User menu"), no address (`id.posten.no`), nothing in what the page carries for its scripts. A page that asks which country they are in, or
checks for people, or turns a server away says nothing of the site. And it is never said of a site on our own list, which is there because
people have accounts on it. A server with no browser of its own never says it.

**Only in an app** (`signIns.ts` `APP_ONLY`): PhonePe, CRED and three more have accounts and no way into them on the web. Their row says so,
they are not in the suggested list, and a bot never offers them (`offer.ts` `shut`). The list is short on purpose: Rapido looked like one of
them, and its sign-in was at `m.rapido.bike`.

**The sign-in screen says the same** (`noWayIn.ts` `nowhereScreen`), for a site picked without Find: it is looked at as the screen loads, and a
site with nothing to sign in to is not opened. An address typed whole, with a path of its own, is opened as it was typed: they know something
we do not.

**And the phone has the last word.** Where the server was not sure, the phone walks the site under its cover. If no sign-in has shown in fourteen
seconds, or five after there was nothing more to press, the cover stays and says "No sign-in found on danluu.com", with "Look for it myself"
under it, since we may have missed one (`siteViewCore.ts` `coverOf`, `SiteNowhere.tsx`). The page goes on being looked at under it, and a sign-in
that turns up late is shown. A site that will not open says that, with "Try again". Two things are not "none": a check for people ("Verify you are
human") is theirs to pass, so it is shown (`PAGE_SHAPE` `wall`); and a page with a way out on it and no way in means they are signed in there
already, so it is added (`inside`). An app from before this shows the front page after nine seconds, as it did.

What was made of a site is kept for twelve hours, and two where we were not sure, in memory only; a sign-in found is kept for good.

Tried on 48 sites, half with a sign-in and half without: none with a sign-in was said to have none. Then the walk alone went over 144 sites of our
own table, which all have one, as if we did not know them. That showed what it took for a site with none: a page that says something broke, one
with a single button to press first, a person drawn as a bare picture, "member centre" in Chinese. All of those are "not sure" now. Two are left,
baemin.com and rapido.bike, whose front pages never speak of the sign-in they keep elsewhere; the table knows them, and another site like them
would be said to have none. Typing the sign-in's whole address opens it all the same.

### Where a sign-in goes on

Many sites have nobody sign in on their own page. Where the app may go from one (`src/sites/handoffs.ts` `signInHosts`, 30 Dec 2026):

| | For |
|---|---|
| The site, and any address under the name its owner holds (`ownName.ts`: portal.college.edu may go to sso.college.edu; one shop on a shared host may not go to its neighbour) | everybody |
| Google, Apple | everybody |
| Facebook | the window, and a phone that declares `SiteViewSocial` |
| Work, school and other companies': Microsoft, Okta, Auth0, OneLogin, Ping, Duo, GitHub, Amazon, Yahoo and the rest of `COMPANY_HANDOFFS` | the window, and a phone that declares `SiteViewSso` |
| An address on no list | a phone that declares `SiteViewSso` asks them: "This sign-in goes on at sso.example.edu. Continue only if you know it." |

The phone keeps the same list compiled in (`TAILZU-FRONTEND` `signInHosts.ts`) and draws nothing for a name that is not on it, so a name
goes into the phone first. Another company's cookies are never kept or sent: only the site's own are the session.

**Reading is the phone's too.** The app no longer offers a watch (3 Dec 2026: the sites page is only the search, and
"Watch orders" went with its list); the routes remain, and a bot can still start one. A watch whose turn it is is read by an unseen `SiteView` on the
Activities tab when it is opened (`readers`, two at a time; a build that can wait is asked to until the page has drawn its words), in
read mode: it opens the page with the session already on the phone, reads it by the server's own walk (`READ_PAGE`,
the same code), and posts the words to `POST /sites/watch/:id/read`. The order history's own unseen readers are drawn
by Xobe's door and Your space (`screens/sites/forYou.ts` `historyReaders`), not by this page. From there it is the server's read exactly: signed out
or not, three strikes, the model's card. **The manners stay here:** a read before the watch is due is answered from
what the server already has, with no model call, and the screen only draws readers for watches that are due.

**The server looks first, with none of their devices on.** Where the account's session is kept, a watch's turn is tried from here as them
(`open.ts` `whole`, `service.ts` `checkOne`), wherever the site lets a server in. A door shut on it counts as nothing against the sign-in and
leaves that site alone for days; the watch then waits for the app, as above.

**The scripts live on the server**, passed in the node's props, so how a page is looked at and read changes when
this server deploys. Every message back from the page is untrusted, parsed and capped on the phone and capped again
by the route; the most a lying page can do is fake a read of itself for the one person looking at it.

**Disconnect** (in Connected apps) removes the fact here; the account's session is removed with it, on every device
(below). The site's own sign-in stays in a device's WebView until they sign out on the site, as in any browser.

## Offered inside an ask

"Get me milk and eggs" from somebody with no grocery site connected is answered with the sites that would do it, to connect there and
then (`src/sites/offer.ts`; the bot's tool is `site_connect`). At most three, the nearest first: the ones the person named, else the
directory's for that kind of thing in their country. One they already have is used, and nothing is offered.

**Only a site we know the address of.** The model gives a name or what it is for, never an address, so nothing a page or a message says can
send a person to sign in at a host nobody checked. By what it is for, that is the directory's; by its name, a bank or LinkedIn too ("Found
by name only"). Something the directory has no site for (a plumber) gets no offer. A name nobody here knows is never answered with another
site as if it were it: the bot says they can add it in Your sites, by its name or its address (`offer.ts` `unknown`).

One there is no signing in to on the web is never offered; the bot is told, and says so (`offer.ts` `shut`).

**Where they are** is the phone's region, else its clock (`src/sites/whereabouts.ts`, remembered while the server runs, never
written down). Not the phone's location.

Connecting is a need like any other (`x0-need:site:<host>`, docs/talk-door.md 6g): after the sign-in the screen goes back, and the ask is
picked up by itself. Any of the sites offered will do. A job that needs one waits up to a day and then goes on (docs/errands.md 2).

## In Ask on the computer

The owner, signed in to Swiggy, told Ask to order food (28 Dec). Ask answered with Amazon, then with "Ask me as a command and I'll
open it in Shopping", said that Swiggy was not connected, asked Talk, and described a card that was only ever in Talk. Ask had never been
told of the sites, and an order for food matched one tool, Amazon's search. Now (`tulmi/src/agent/sites.ts`):

* **Ask knows the sites.** Each step on a computer carries `<sites>`: the names they are signed in to, and which have to be signed in to
  again. A read that failed says nothing, and is never told as "not connected". What it can do lists them too.
* **The model asks for an order; no word rule does.** On a computer Ask has a line of its own, `ORDER {"kind","what","ideas","site","veg"}`,
  with the parts a bot in Talk gives `order_options`. It writes it when it understands that they want something to eat or to buy, however
  they put it, and for "show me" or "the veg one" said after such an ask. What can be ordered comes back as `<order>`, each with its
  address, and Ask goes on from it. Whether they told it to order (it opens the best one and works the site to the cart) or are only
  hungry (it says two or three and offers) is its own reading, and so is the dish when they named none (`ideas`): their real past orders
  come first, and the fixed table of dishes by the hour (`history/plan.ts` STARTERS) is not used here.
* **Amazon is not the answer to "order".** Where `ORDER` is there, the Shopping hand-off is not shown to the planner (`cards(…, { without })`).
  The rules in `connectors/intent.ts` gave it every "order …", an uber to the airport included. Everywhere else, the phone included, the rules' pick is now told as a guess beside the names of the person's other connected apps, and the model picks.
* **Asked or told.** When the rules and the brain that heard it disagree (`agent/intent.ts` `either`), Ask was told "they did not order it".
  It is now told to settle that from their words. A send, a buy or a delete in such a run still asks.
* **No card, no other app.** Ask is told that only what it says and opens reaches them, that an order is never a bot's, and a bot's answer
  comes back marked as words alone.
* **The browser may want its own sign-in.** The sign-in here is X0 Bot's, on the phone or the server. Where the site asks on the
  computer, that part is handed to the person.
* **What the desktop app opens.** The app opens only a site they named, so that a page cannot send them anywhere. From the version with the
  capability `SiteLinks` it also opens where an order starts on the known food and shopping sites (`run/openLink.js` ORDER_PAGES,
  `run/apps.js` SITES; `SITE_LINKS` in `sites.ts` is the same list, and the two change together). An older app is given a web search for
  the site and the dish, and the site's result is pressed there.

What stays fixed: which pages the app may open by itself, and paying, which is always the person's. The phone's Ask is as it was: an order
there is Talk's. Where words are still read by rules in the other pipelines: docs/word-rules.md.

## The sign-in is the account's

A site sign-in belongs to the account, not to a device: sign in once on any device, use it on every device. (It used to
be the opposite: "the session never leaves the phone".) `onPhone: true` still means that the app reads this site and a
watch from here never does, since a data-centre address is what the big shops block; such a row may now also
carry cookies and storage.

**A bot they made uses it too, with no device on** (`src/sites/open.ts`, docs/made-bots.md "Sites they are signed in to"). Its checks
run at hours when nobody has the app open, so the server's browser opens the site with the account's session, reads, and keeps what the
site renewed for every device, unless a device kept a newer one meanwhile. A site that turns it away counts nothing against the
sign-in and nothing is saved over it; the site is left to their devices for some days (`away_until`, migration 0153) or until a fresh
sign-in. An address that would do something is never opened.

**What is kept.** The site's cookies (httpOnly ones too) and its localStorage, as the app's site view holds them, in the
login row, encrypted with `CONNECTOR_TOKEN_KEY` exactly like a connector token (`src/connectors/crypto.ts`; with no key
nothing is written). What arrives is judged first (`src/sites/session.ts` `cleanSession`): at most 200 cookies and 200
storage rows, bounded names and values, 400 000 characters in all, and only what belongs to that site (its host, a
subdomain, or anything else under the name its owner holds, `ownName.ts`) so a sign-in page cannot leave a
cookie for another site. Passwords and one-time codes still never reach us.

**Who gets it.** Only the person's own signed-in app, one site at a time (and the server's browser, for a bot of theirs, as above): `GET /sites/session/:site` before the site
view opens the page, `PUT` after a sign-in and after a read, so a session the site renewed is renewed everywhere. Answers
carry `cache-control: no-store`, and nothing here is logged or listed: the connected-sites list never carries cookies. A
build that declares `SiteViewSession` is told where (`SiteViewProps.session.at`); the three steps are in the contract
comment in `shared/types/sdui.ts`. An iPhone is told only when its bundle also says `SiteViewSession2`, because the first
bundles held the site view on about:blank, which took the app down on iPhones (8.9.3 build 89); Android and the window
are told on either name. A build without it works as before, the session staying in that one view. A login the
server's own browser holds (the panel's) is not handed out.

**Sign out removes it everywhere.** Disconnect deletes the login row, and the session is in the row. `GET` then answers
404 and a device clears that site. The orders learned there go too (`botsSites.ts`, 1 Jan 2027): before, a site of the directory kept them, and
the bots went on using them, until "Forget all of it".

**What people are told** is section 13.6 of the privacy policy (`routes/site/policies/privacy.ts`), there while `CLOUD_BROWSER` is on. What is
kept, read or sent changes here and there together.

**Signed in again is believed at once.** A sign-in in the middle of anything (a task on the site that stopped at the sign-in page) clears
what the site refused before and any days it was left alone (`service.ts` `believedAgain`), so nobody is asked to sign in for a thing
they have just done.

**One honest limit.** Some sites tie a session to the device that made it (a fingerprint, a device cookie) and may ask to
sign in again on a new device. That sign-in then replaces the held session, and the first device picks it up next time.

## What is built, and what is not

**Built:** the switch and its gates (`gate.ts`), the store (`store.ts`, migration **0098**), `engine.visit()`,
the page reader, the `site_read` role, and the service and its manners (`service.ts`). On top of
that: the order history and what is learned from it (docs/site-portrait.md), the map of a site, what is known of a site and
of a person on it ("Knowing the site", migration **0130**), research before an order (docs/site-research.md, migration
**0131**), and the checkout that takes a filled cart on to the payment page, and for cash on delivery to the last press
when the owner allows it (docs/site-portrait.md "The checkout").

* ~~**The routes and the screens.**~~ Built: `routes/bots/botsSites.ts`, `bots.sites` and the panel screen, and a
  way to add a site — `GET .../sites/search?q=&web=1` (any site: the catalog's by name, an address, a name looked
  up on the web; "Finding a site" above), reached from Connected apps, where what is connected is listed too.
* ~~**The clock.**~~ Built: `clock.ts` looks at what is due, one at a time, every 15 seconds (five at most a pass), when
  the server has a browser of its own. A site held on a phone is read by the phone and has no clock here.
* ~~**The phone's half of the panel.**~~ Built, as a page the server writes rather than an app component ("On the phone,
  and why it is not an app component").
* **Acting, past one tap.** Acting is built as far as one order for one person, in one app, while they watch: the cart is
  filled, a cash on delivery order may be placed, a pay online order is taken to the payment page and the person pays.
  Paying online is never done by X0, and it never types a password, a code or a card. Everything wider (forms, bookings,
  returns, anything on any site, one site after another) is the loop in docs/site-act.md, on the phone while they watch.
