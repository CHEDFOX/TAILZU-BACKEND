# Made bots: what a bot somebody made is, does by itself, and tells

A **made bot** comes from one sentence ("a bot that watches my sites from 9 to 6 and tells me about them at 8"). It is kept as a
**blueprint**, a list of plain facts anybody can change, never as code: what it keeps, where it works, what it does by itself, the numbers
it shows. Its chat, its page and its jobs are all drawn from it.

Code: `tulmi/src/bots/blueprint/` (`types.ts` first), `tulmi/src/sites/open.ts`, the routes in `routes/bots/bots.ts`, the screens
`experience/bots/screens/bots/{makeAny,madePage,jobPage}.ts`. Migrations 0121 (the blueprint and its rows), 0152 (what checks saw and found), 0153 (a site that lets no server in).

## 1. What it is made of

| Part | What it is |
| --- | --- |
| tables | what it keeps, up to 4, each with up to 12 fields |
| connections | where it works, up to 12: an **app** (read or change), a **site** its owner is signed in to (read, or get steps ready), a public **site**, or one page of it when they named one |
| jobs | what it does, up to 10: at set times, keeping an eye on things, or when asked |
| metrics | the numbers on its page, worked out from its rows |

The maker (`maker.ts`) writes the first one. A site the sentence names that its owner is not signed in to is looked at from
outside, as a public site (`settle`), so "watch mysite.com" works with nothing connected. **A site is enough: nobody is asked for pages.**

## 2. When a job runs

One shape for every bot and every routine (`routines/words.ts`, docs/routines.md): every day, on weekdays, on some days, every month;
**once or up to 8 times a day**; or **again and again, 15 minutes to 12 hours apart, in the part of the day they choose** ("every 2 hours,
9 am to 6 pm on weekdays"; "10 pm to 6 am" works too). All on their own clock (docs/clock.md). Each job that runs by itself is a routine,
kept in step by `service.ts syncJobs`. A routine that is a job is changed, paused and deleted **as the job**, from wherever it is done
(`routes/bots/routines.ts asJob`), so the two never say different things.

## 3. Checks

A job that keeps an eye on something is a **check** (`jobRun.ts check`). X0 looks first, by itself, with no model (`look.ts`):

* **A site is looked at whole, and X0 finds its pages** (`pages.ts`). The front page's own links, its menus and footer too, are the list;
  the role `site_pages` (tiny) picks by number the ones this job needs, up to 5 beside the front page, so no address is made up. With 5
  links or fewer nothing is asked. They are picked once, and again when the job is about something else or after a week. A page met later
  is where its news starts from, not news. With no model to ask, the front page alone is looked at, and the next look asks again.
* Each page is held against itself, so what changed says which page. **A site that is down is one thing that is down**, not six.
* **A page they named themselves** ("mysite.com/prices") is looked at as that page.
* **Read from the site itself** every time, never from the page cache, with a browser when it needs one, and tried twice before it is
  called down.
* **The lines are compared, not the page.** A clock, "3 minutes ago" or lines in another order are not news.
* **Nothing new: that is the whole run.** No model, no money, nobody told, no line in Activity.
* **Something new:** the bot is shown what is new, what is gone and the page, and says what of it matters for the job, or that none does.
* **Down** is news once, and so is opening again.
* A run that fails keeps what it saw as unseen, so the next look finds the same news.

**An app** (Gmail, say) can't be looked at without the bot's own tools, so the bot is asked at every check.

What a check found worth saying is kept 60 days (`bot_finds`): the update is written from it, the bot's page shows it under **Found
lately**, and the bot knows it in its chat ("what did you see today?").

## 4. Who is told, and when

Each job has its own choice (`types.ts tellOf`):

| `tell` | On screen | What happens |
| --- | --- | --- |
| `new` | Something new | a notification only when there is something new |
| `each` | Every time | a notification every time it runs |
| `quiet` | In the next update | never by itself: it goes into the bot's next update, and is on its page |

Where nobody chose: a check is `quiet` when the bot also has an update to tell it in, else `new`; a job at a set time is `each`. A yes the
bot needs is always asked for, whatever this says.

## 5. The update, and the money kept for it

A job at a set time is given what the checks found since its last run and how each thing stands, so it never rests on what a chat
remembers. **A check may not spend what the updates of the next 24 hours need** (`keptBack`: one run each, at most half of the bot's day).
With no money left a check still looks and writes down the new lines as they are, and the update still goes out as the list of what was
found. Running out of money never pauses a job; three other failures in a row do, as for any routine.

## 6. Sites they are signed in to

`sites/open.ts` opens one page as them, for a check or for the bot in its chat (`site_open`). The manners are the watch's (docs/sites.md):

* It reads and nothing else. An address that would do something (sign out, cancel, delete, pay) is refused.
* The same page is not opened again before `CLOUD_BROWSER_EVERY_MIN`, whatever asks: it is given what was read. So a check every 15
  minutes sees such a site as often as that floor allows.
* One page of a site at a time, and after three refusals it waits until they sign in again.
* **The sign-in is the account's, whichever device it was made on**, so a check reads the site with no phone and no computer on. What the
  visit brings back is kept for all their devices, unless one of them kept a newer session meanwhile.
* **Some sites let no server in**, the big shops most of all. A refusal then counts nothing against a sign-in made in the app and saves
  nothing over it: the site is left to their own devices for 3 days (an hour when it only failed to open; `site_profiles.away_until`), or
  until they sign in afresh. Meanwhile a check goes by what those devices read: their orders and what is watched.
* Which pages: their orders page (else the front page) first, then the ones the bot was told to look at too (`site_open` with `keep`), else
  up to 2 more that the job needs, found the same way as a public site's.

A signed-in page is compared by fingerprints only. The page itself is kept nowhere; only what the bot found worth telling its owner is.
After reading one, the run may only open addresses it was given, as after reading mail.

## 7. Changing it

**In its chat**, one tool changes any part (`bot_change`, `change.ts`): its name, purpose and tone, fields, tables, rules, numbers, jobs (name, task, time, what it
looks at, when it tells), and where it works. **By tapping**: its page has every job with its switch, what it works with (Add, Remove),
and each job opens `bots.job` (`jobPage.ts`), where all of it is on one page. Both make the same change, checked whole before it is kept.
Naming something new to look at gives it to the bot: a site by its address, or by its name when it is a well-known one ("Flipkart"). A bot never changes itself while a job runs, and a check never removes a row.

```
PUT    /v1/bots/:slug/jobs/:key       { on } | { name?, task?, when?, schedule?, sources?, look?, tell?, tz }   when: in words
POST   /v1/bots/:slug/jobs            the same, for a new one
DELETE /v1/bots/:slug/jobs/:key
POST   /v1/bots/:slug/jobs/:key/run   once now, its times unchanged
POST   /v1/bots/:slug/where           { to, may? } | { from }
```

The ready times on the page are known to the code; other words about when are read by the model that reads every routine's.

## 8. Not yet

* A big site is looked at through its front page and the few pages a job needs, not every page it has.
* An app that could tell us when something new happens is still asked at each check.
