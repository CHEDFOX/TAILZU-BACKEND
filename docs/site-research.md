# Looking into it before it orders

"Order a phone charger", "get me the best protein bar", "biryani order karo" when they have never had that one. Until now
the answer to a thing they had not ordered before was whatever a model remembered of the site, or the site's search left for
them to scroll. Now X0 does the looking first: it reads what the site itself offers for those words, picks a few that fit
this person, reads what people who bought them wrote on the open web, and puts one best pick on a card with the reason, a
buyer's own words, and the one thing buyers complain about. Then they tap to order it (docs/site-portrait.md).

**It always ends with an answer.** The web being down, a page that will not read, a model out of budget: each ends in the
same few options, ranked by rules, with a line made only of facts X0 holds. What cannot happen is a quote nobody wrote. Every
quote is looked for on the page it came from, and one that is not there is dropped.

Code: `tulmi/src/sites/research/` (`brief.ts`, `phone.ts`, `candidates.ts`, `rank.ts`, `reviews.ts`, `service.ts`,
`store.ts`, `types.ts`), routes `tulmi/src/routes/bots/botsSiteResearch.ts`, screens
`tulmi/src/experience/bots/screens/sites/research.ts` and `orderCard.ts` (`bestCard`) with the thread in
`screens/bots/talkDoor.ts`, the start in `tulmi/src/server.ts` (`talkOrders.plan`), the ask in
`tulmi/src/sites/history/ask.ts`, migration **0131**, three model roles in `principles/roles.ts` (`site_candidates`,
`site_verdict`, and `site_facts` for what is known of the site, docs/sites.md "Knowing the site"), tests
`tests/site-research.test.ts`, `site-research-routes.test.ts`, `sites-research-screens.test.ts`. Behind `CLOUD_BROWSER`,
like everything in sites: off, nothing runs.

```
Talk hears an ask  →  a brief  →  the phone reads the site's own search, unseen  →  candidates copied, held to the page
  →  three shortlisted by rules  →  what buyers wrote read on the web  →  one ranking for this person  →  the card
```

## When it runs, and when it does not

It runs when **all** of these hold (`server.ts` `talkOrders.plan`):

* **The turn is from a phone** (anything that is not the desktop app). Only a phone can read the site's own search page,
  as them. The window is answered as it was before research existed. A phone too old to hold a site is told the same words,
  and then shown the cards Talk drew before research, since nothing can read the page for it.
* **They named a thing** (`ask.want` is not empty): "a phone charger", "running shoes", "biryani". Not "the usual" and not
  "same as last time", which stay instant, as the planner answers them (docs/site-portrait.md §3).
* **And the thing is new to them or they asked for the best of it.** New: nothing in their orders matches the words
  (`plan.ts` `wantsNew`), or they have no orders read yet at all. The best: they said "best", "top rated", "compare",
  "recommend", "which is the best", "sabse accha" (`ask.ts` `ASKS_FOR_BEST`). A thing they have ordered before and
  asked for plainly is still answered from their own orders, with no wait.
* **A site can be searched.** The site they named, if they are signed in to it; otherwise the food or shopping site they
  are signed in to that they order from most, a food site for a dish and a shop for a product. It must have a search
  address: the catalog's, or the one learned from its home page (docs/sites.md "Knowing the site"). A site with none is
  not researched, and the ask is answered as before.
* **The words name something once the money and the narrowing words are taken out** of them. "Under 500" alone is not a thing.

Anything else, and any failure in starting, falls back to the cards Talk drew before: the planner's picks, a live look for a
new dish, or the site opened at its search.

## The brief

`brief.ts`, by rules, no model: the same words give the same brief every time. It holds what they want and what narrows it.

* **What** they want, as words, with the money and the narrowing words taken out ("a phone charger under 500, veg" is
  "phone charger").
* **The money.** What they said wins, because "under 500" is an instruction and what they paid before is a guess about them:
  "under 500", "below 2k", "between 500 and 1000", "2k se kam", "₹800 earbuds" (a sum with a money mark and no word before
  it is a ceiling). A bare number is not a budget: "iphone 15" and "pack of 6" name things. Said nothing, the budget is **what
  they usually spend on this**, from their orders that went through: with three or more orders of that one thing, the middle
  half of what they paid; for food with fewer than that, a meal a half over their usual one; otherwise none. No band is
  better than an invented one. Which of the two it is rides on the brief and is said as one ("what you usually spend").
* **A lean**: "cheap", "sasta", "value" lean to value; "premium", "best quality", "flagship" lean to premium.
* **Narrowing words**, up to five: veg, non veg, vegan, jain, eggless, sugar free, gluten free, organic, halal.
* **Where they are**, for food: the default address's area and city, else the area they said, else the area their orders went
  to (docs/sites.md "Knowing the site").
* **Who they are**: up to eight short lines of their taste (insights, palate, what they choose for). They are read by the
  model that ranks and never drawn on a screen, as in docs/site-portrait.md §2b.

## When they are asking (18 Dec 2026)

The brief carries **when** (`brief.ts` `whenOf`): the part of the day they named ("for lunch"), else the hour's on their own
clock (`portrait.ts` `slotOf`: breakfast, lunch, evening, dinner, late), and the day and time in words ("Thursday, 11:40 pm").
* **What is closed is left out.** The candidates model copies, for each result, how many minutes the page says it takes
  (`mins`) and whether the page says it is closed, opens later, is sold out or does not deliver there (`closed`). Both are
  held to the page: a time only when that figure is written on it, closed only when the page says one of those words. The
  shortlist leaves out what is closed, unless nothing else is left.
* **How soon counts, more at some hours.** For food, the shortlist gives a little to what comes in 30 minutes or less and
  takes from what takes over 45, more at breakfast, lunch and late at night (`rank.ts` `soon`). A thing to buy comes in days
  whatever the hour: no difference.
* **The judge is told** "When: Thursday, 11:40 pm, ordering late at night", each candidate's time and whether it can be had
  now, and to put what suits the hour first among equals, never one that is closed first, and never to change the thing they
  named because of the hour (`roles.ts` `site_verdict`). A reason made by rules says how soon it comes.
* **Talk says the meal**: "Finding the best biryani for a late-night bite on Swiggy. I'm looking at what Swiggy has open now,
  then at what people who ordered it say."

### A thing to buy (20 Dec 2026)

`research/time.ts`, by rules, on their calendar (`when.date`, `when.day`):
* **By when they need it** (`needByFrom`): "today", "urgently", "by tomorrow", "before Friday", "by 24th Dec", "this weekend",
  "within 3 days". It is kept on the brief (`by`) and its words are not part of the thing ("a phone charger by tomorrow" is
  a phone charger).
* **When each arrives**, as the page wrote it (`arrives`, copied and held to the page: "Get it by Tomorrow", "FREE delivery
  Wed, 23 Dec"); `arrivalDays` reads today, tomorrow, a weekday, a date, "in 4-6 days", and quick commerce's minutes as today.
  Needed by a day: one that cannot come by then drops all but out. Needed whenever: arriving in a day or taking a week or
  more only settles a near tie.
* **The judge is told** the date, by when it is needed, the fixed-date days coming up in two weeks a purchase may be for
  ("Christmas (25 Dec, in 5 days)"; moveable feasts are left out rather than guessed), and each one's arrival; the season is
  read from the date. Talk says it: "Finding the best phone charger on Amazon that can come tomorrow."
* **From their own orders** (`plan.ts`, `taste/features.ts` `seasonOf`): besides what runs out and is due again, what they
  bought around this time last year and not since (woollens in December, a raincoat in June) is offered once: "You bought
  this around this time last year" ("THIS TIME OF YEAR" on the site's page).

## After the card: a change of mind (18 Dec 2026)

What is said right after Talk's own order turn is read with that order (`ask.ts` `followUpWords`, `botsTalk.ts`):
* **A change of mind is a new ask**, on the same site and for the same meal they had said: "order dinner on swiggy", then "but
  I want paneer tikka", is "order paneer tikka from swiggy for dinner". So are "no, pizza instead", "actually I'd rather have
  dosa", "make it momos", "how about masala dosa", and a dish named on its own. New words that name their own site or meal keep
  theirs. Until now the old words and the new were run together, and the talking became the thing: "the best biryani but".
* **A narrowing** ("veg", "under 300", "something spicy", "you choose") is read with the order it narrows, as before.
* **A change of mind that names nothing** ("but I want this", "something else") is no order: the bot answers it, with the
  thread in front of it. So is anything else said after a card.
The words of talking ("but", "not", "instead", "rather", "actually"…) are never part of what is wanted, and "I want pizza" or
"I feel like biryani" is an ask on its own; "pizza recipes" and "how to make biryani" are not.

## The site's own search, read on the phone

The server never opens the site. The thread draws an unseen `SiteView` in read mode (the same node the orders page and the
dossier use) at the site's search address with their words in it, signed in as them. `phone.ts` is what it runs:

* **It waits for the page to draw.** On a build that can wait (`SiteViewWait`) it asks to be read again, two seconds on, up to
  seven times, until the page shows at least three amounts of money, or says there are no results, or shows a sign-in. Then
  it answers with whatever is there. A build that cannot wait reads once after its own settle.
* **It gathers the links.** Up to 60 links to the site's own host, https only, whose words a person would read as a name
  (6 to 160 characters), the catalog's product or restaurant pages first. It also gathers the pictures on the site's own image
  servers with what each is of. They are written above the words and taken off again by the server.
* **The whole read stays under the phone's 20,000 characters**, or the node would draw nothing.

What it read is posted to `POST /v1/botsapp/bots/sites/research/:id/read`. The page must be on the site's host, and a page that
looks signed out gives no candidates.

## Candidates, held to the page

A small model (role `site_candidates`, the tiny tier) copies what the page shows: up to twelve results, each a name, the
brand or the restaurant, a price, a rating, how many rated it, one short note. It is shown the page's words and the links as a
numbered list of **their words, never their addresses** (`candidates.ts`). Then code checks every field:

* **The name is on the page**, or the result is dropped; so is a duplicate of the same name and seller.
* **The brand, price and rating are on the page.** A price it worked out, a rating it rounded and a brand it guessed are
  gone, because each is exactly what a shopper would be shown as fact. A price counts when its digits are written on the
  page, commas aside. A rating counts when it is written on the page and is 5 or less. The count of ratings counts when it is
  written on the page in full ("9,120") or the short way a shop writes a big one ("9.1K", "1.2 lakh"), which the figure
  has to round to.
* **The address comes from the links, picked in code.** The model gives a number; code takes that link and checks it is https
  and on the site. A result with no link is opened through the site's search for its name instead.
* **The picture** is only the site's own, from an image server the catalog names (`pictures.ts`), or none.
* **The note** is kept only if those words are on the page.

The page is data: fenced before the model sees it, which is told to copy what it shows. A candidate with no price has no
price; one nobody rated has no rating.

## Three to look at closely

`rank.ts`, by rules, the same page giving the same three every time. A rating is worth what its number of raters make it, so
it is pulled toward the middle (3.8) by fifty imaginary raters first: a 4.8 from six people is a hope, a 4.4 from nine thousand
is a fact. A result nobody rated scores the middle with no weight. Then fit comes first (how many of the words they asked
for are in the name or the brand), then the rating, then their money (within the budget a little up, over it down, a lot down
when far over), the narrowing words (a meat dish for a veg, vegan, jain or eggless ask is pushed far down), and last, among
equals, the lean: the lower price for value, the higher for premium. Three, each a different name and seller.

## What buyers wrote

`reviews.ts`. For each of the three, X0 searches the open web with the server's own web search (the one new places use):
for food, the restaurant, the area and the dish and "review"; for a product, its name and brand and "review". It takes the
first four results, **drops any on the shop's own site** (a shop calling its goods excellent is the thing being checked), reads
up to two pages each, 7,000 characters of each, and ignores a page under 300. Every page goes to the model inside an untrusted
fence with any fence of its own taken out.

One reasoning call (role `site_verdict`, the cheap tier) puts the three in order for this person and says why for each, from
the reviews and what is known of them, in 200 characters. Beside each it may give `said`, a buyer's own words, and a
`caveat`, a drawback buyers mention, **each with the number of the page it was copied from**. Then code checks:

* the quote is **on that page**, and is long enough to be a thought (15 to 240 characters for the words, 10 to 160 for the
  drawback);
* **and that page is about the thing**: it names the brand, or the first two words of the name that are longer than two
  letters. A review of something else on the same page of results does not vouch for it.

A quote that fails either test is dropped and **the verdict stays**: a ranking with no quote is honest, a quote nobody
wrote is not. When the model puts first one nobody vouched for while another has a buyer's words, the vouched ones go ahead.
The card says where the words are from ("someone who bought it, on reddit.com", "someone who ate there" for food), and
what was looked at ("Compared 12 on Amazon · read 4 reviews").

**Time.** The whole of it, shortlist to ranking, is held to **25 seconds** (`REVIEW_MS`). Past that, or on no pages, no search,
or a model that failed, the three come back ranked by rules, each with one line of facts in hand: "Rated 4.4 by 9,120 people
on Amazon, and within what you usually spend." or "The closest match on Amazon; I found no reviews to go on."

## The area question

Food is sold by where you are. When the ask is for food and nothing says where (no default address read, nothing said, no
area in their orders), the run starts as **asking**: nothing is read and no card is drawn. Talk says "Which area should it
come to? Tell me your area and city, and I'll find the best biryani near you." Their next short reply (six words or fewer,
at least three letters) is taken as the area, kept for that site as what they said (80 characters; letters, digits, spaces,
commas and hyphens), and the run carries on reading. Talk answers "Got it. Finding the best biryani near Koramangala
Bengaluru." A reply that cannot be an area is read with the ask it answers, as any short answer to an order is. Nothing else is ever asked: for a product there is no question.

## What the person sees in Talk

All under Talk's own words, in the thread (`screens/bots/talkDoor.ts`, `sites/research.ts`):

| state | Talk says | under it |
| --- | --- | --- |
| asking | "Which area should it come to?…" | nothing |
| reading | "Finding the best {thing} on {Site} for you. I'm looking at what {Site} has, then at what people who bought it say." | a card: the site, "Finding the best {thing}", "Looking at what {Site} has, then at what people who bought it say." The unseen read is on it, and nothing for the person to do. |
| reviewing | the same | "Reading what buyers say about the top picks." and a "Show my picks" button, which asks again |
| done | the same | the best pick, then the other two as rows, "Also worth a look" |
| failed | the same | the cards Talk drew before research (the planner's picks, or the site opened at its search) |

**The best pick** (`orderCard.ts` `bestCard`): its photo, "BEST PICK", the name (and the restaurant or brand), the price the
site asks, the rating and how many gave it ("4.4 · 9,120 ratings"), why it won, the buyer's words in quotes with where they
were said, "Worth knowing:" and the drawback in quotes when buyers gave one, and what was looked at. Then how to pay: on a
phone that draws a site, "Cash on delivery" and "Pay online", and the line saying what each does (docs/site-portrait.md
"The checkout"). Anything else gets the one button and its line that it always had. Each of the other two is a row with its
picture, its price and rating, which opens the same order.

The thread reads the run again after each step, so it never strands: its state is on the server, and a run still reading or
reviewing five minutes after it began is failed the next time anything looks at it, so a phone that went away leaves no card
waiting for ever. The newest two runs in a thread are drawn, a screen holds at most two unseen reads in all, and only the
newest run that is still reading keeps its read; an older one says where it is and offers its picks.

## What it costs

Both caps are the ceiling for one call, exported from the source, not a budget anybody thinks about:

* **The results page**: `SITE_CANDIDATES_PAISE` (**60**), one tiny-model call on a long page.
* **The ranking**: `SITE_VERDICT_PAISE` (**200**), one reasoning call on three candidates and their pages.
* The brief, the shortlist, the fall-back ranking and the area question cost nothing. The search and the reading of review
  pages are the server's web reader, not a model.

So a run is at most **₹2.60** of model, and a run that finds nothing to read costs at most the first 60 paise. A run is made
only by an ask in Talk that is new to them or asks for the best, so it is never on a clock. The phone's read of the site's
search is one page load as them, in the same way as any page of theirs.

## What is kept, and what is forgotten

Table `site_research`, migration **0131**, one row an ask: the words they said (300 characters), the brief (including the
few lines of taste it carried), the candidates as checked, the options the card draws (each with its buyer's words, the page's
host, and the drawback), what was looked at, the state and when it began and finished. **Not kept:** the site's page, the review
pages, or anything that was not checked. A row is data when it is read back: the options go through the same checks as a
Talk card's token, because a card opens a real site, and the candidates are cleaned to their shape and caps.

Every run is checked to be theirs: another person's run, and one that does not exist, read the same, as not found.

Forgotten with the site: "Forget all of it" on a site's page and Disconnect both delete their runs for that site (with its
dossier, docs/sites.md "Knowing the site"), and deleting the account deletes them all. A run nobody finishes is turned
to failed when it is next looked at.

## Setting it up

Run after 0130 (what is known of the site is the search address it reads through):

```
ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0130 && ./deploy/migrate.sh 0131"
```

Then it is on wherever `CLOUD_BROWSER` is on (with `CONNECTOR_TOKEN_KEY`), for the people `CLOUD_BROWSER_USERS` names. Review
pages use the server's web search, which works with no setting (DuckDuckGo's page); `WEB_SEARXNG_URL` or `BRAVE_SEARCH_KEY`
make it better (`tulmi/src/config.ts`).

## What it does not do

* **Only on a phone, and only a signed-in site.** The site's search is read as them, on their phone. Nothing is read in the
  window, on a phone too old to hold a site, or for a site they are not signed in to.
* **A site whose search address is not known** is not researched. A catalog site has one; any other site learns it from its
  home page, and one with no search form on it never does.
* **A results page that does not read.** A page that draws nothing in time, shows a sign-in, or has results the model cannot
  make out gives no candidates; the run ends as failed and the thread shows what it showed before research.
* **Only the first page of results**, and up to twelve of them.
* **What buyers say is only as good as the web search finds.** A thing nobody reviewed is ranked on the site's own numbers and
  says so. Reviews are read for three things, not twelve.
* **Food needs an area, a shop does not.** And a food result is a restaurant with the dish searched for; what the site lists
  for it is not read dish by dish.
