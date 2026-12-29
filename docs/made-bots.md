# Made bots: what a bot somebody made is, does by itself, and tells

A **made bot** comes from one sentence ("a bot that watches my sites from 9 to 6 and tells me about them at 8"). It is kept as a
**blueprint**, a list of plain facts anybody can change, never as code: what it keeps, where it works, what it does by itself, the numbers
it shows. Its chat, its page and its jobs are all drawn from it.

Code: `tulmi/src/bots/blueprint/` (`types.ts` first), `tulmi/src/sites/open.ts`, the routes in `routes/bots/bots.ts`, the screens
`experience/bots/screens/bots/{makeAny,madePage,jobPage}.ts`. Migrations 0121 (the blueprint and its rows), 0152 (what checks saw and found).

## 1. What it is made of

| Part | What it is |
| --- | --- |
| tables | what it keeps, up to 4, each with up to 12 fields |
| connections | where it works, up to 12: an **app** (read or change), a **site** its owner is signed in to (read, or get steps ready), a public **page** |
| jobs | what it does, up to 10: at set times, keeping an eye on things, or when asked |
| metrics | the numbers on its page, worked out from its rows |

The maker (`maker.ts`) writes the first one. A site the sentence names that its owner is not signed in to becomes a public page
(`settle`), so "watch mysite.com" works with nothing connected.

## 2. When a job runs

One shape for every bot and every routine (`routines/words.ts`, docs/routines.md): every day, on weekdays, on some days, every month;
**once or up to 8 times a day**; or **again and again, 15 minutes to 12 hours apart, in the part of the day they choose** ("every 2 hours,
9 am to 6 pm on weekdays"; "10 pm to 6 am" works too). All on their own clock (docs/clock.md). Each job that runs by itself is a routine,
kept in step by `service.ts syncJobs`. A routine that is a job is changed, paused and deleted **as the job**, from wherever it is done
(`routes/bots/routines.ts asJob`), so the two never say different things.

## 3. Checks

A job that keeps an eye on something is a **check** (`jobRun.ts check`). X0 looks first, by itself, with no model (`look.ts`):

* **A public page** is read from the site itself every time, never from the page cache, with a browser when it needs one. It is tried
  twice before it is called down.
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
* **A sign-in held on their phone is the phone's to read.** There a check goes by what the phone has read (their orders and what is
  watched), and that is fresh when the app has been open.
* Which pages: the ones the bot was told to keep (`site_open` with `keep`), else their orders page, else the front page.

A signed-in page is compared by fingerprints only. The page itself is kept nowhere; only what the bot found worth telling its owner is.
After reading one, the run may only open addresses it was given, as after reading mail.

## 7. Changing it

**In its chat**, one tool changes any part (`bot_change`, `change.ts`): its name, purpose and tone, fields, tables, rules, numbers, jobs (name, task, time, what it
looks at, when it tells), and where it works. **By tapping**: its page has every job with its switch, what it works with (Add, Remove),
and each job opens `bots.job` (`jobPage.ts`), where all of it is on one page. Both make the same change, checked whole before it is kept.
Naming something new to look at gives it to the bot. A bot never changes itself while a job runs, and a check never removes a row.

```
PUT    /v1/bots/:slug/jobs/:key       { on } | { name?, task?, when?, schedule?, sources?, look?, tell?, tz }   when: in words
POST   /v1/bots/:slug/jobs            the same, for a new one
DELETE /v1/bots/:slug/jobs/:key
POST   /v1/bots/:slug/jobs/:key/run   once now, its times unchanged
POST   /v1/bots/:slug/where           { to, may? } | { from }
```

The ready times on the page are known to the code; other words about when are read by the model that reads every routine's.

## 8. Not yet

* A page is looked at, not a whole site: another page is one more thing to look at.
* An app that could tell us when something new happens is still asked at each check.
