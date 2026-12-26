# Activities: what needs you, what is being done, what is coming, what was done

The second tab (`bots.activities`). Talk holds what was said. Activities holds the **work**: a bill to pay, a call being sat in,
a picture that was made, a change in somebody's calendar. It is the same page for somebody with a home and a holiday coming, somebody
who runs a salon and somebody who writes software.

```
┌──────────────────────────────────────────┐
│  Activities                      (⌕) (☺) │
│  ● Needs you                             │
│  ┌────────────────────────────────────┐  │
│  │ (₹) Pay the electricity bill     ˄ │  │  the first one is open: all of what is asked,
│  │     Last day today · X0 called 1:06│  │  and its buttons
│  │     (            Pay             ) │  │
│  │     ( Already paid ) (   Later   ) │  │
│  │     Open ›                         │  │
│  │ (📎) School circular             ˅ │  │
│  │     4 things, not added yet        │  │
│  └────────────────────────────────────┘  │
│  In progress                             │
│  │ (💻) Put the holiday photos in on… │  │
│  │     ● Waiting for your computer    │  │
│  Coming up                     See all 7 │
│  │ (📅) Kabir's dentist               │  │  a tap opens the thing itself
│  │     Indiranagar      Tomorrow 11 am│  │
│  │ ( ) Collect the school shoes       │  │  only a to-do is ticked on its row
│  Earlier                       See all 9 │
│  │ (▣) A birthday card for Riya       │  │
│  │     Made an illustration   11:42 am│  │
└──────────────────────────────────────────┘
```

## The rule

**A row is a piece of work with an outcome, never a conversation.** It is a record a bot really left behind, and its id is that
record's. Its name is the person's own words or the thing's own name; its line is what it came to, put together by rule from what is
kept. No model writes anything on this page.

So words spoken on the keyboard, an app that was only looked at and a suggestion nobody took are **not rows**. The first is on
Keylessbord's page.

## What X0 did when it was asked

Most of what X0 does is asked for in one sentence, and leaves no record of its own the way a film or a job does. For a while none of it was
on this tab, and a week of Ask and Talk every day looked like a week in which nothing happened. It is here now (`botsBots/activityTalk.ts`),
one row a thing, from what is kept anyway:

| Row | What its line says | A tap opens |
|---|---|---|
| Talk looked into something on a site | "Looking on Flipkart" for the ten minutes a look can take, then "Compared on Flipkart · Nothing Phone 3a", "Nothing found on Flipkart", or "Didn't finish" | the talk it was asked in |
| Talk picked an order | "Picked for you · Behrouz Biryani" | the talk |
| flights, hotels, weather found; links ready to open; a table, a chart, a drawing made | "Found for you", "Ready to open · 2 links", "Made a table" | the talk |
| a cart filled | "Cart filled · Swiggy" | the site's page |
| a job of several parts (docs/errands.md) | "Doing it now", "Waiting for your yes", "Waits for its time", "Needs something from you first", "2 of 3 parts done", "Done" | the talk |
| Ask did something on their computer | the words it ended with ("Sent to Mom on WhatsApp") | the item page |

The name is what they asked, without a sum in it ("a good phone under 20k" is "A good phone"; "restaurants within 5 km" stays whole). Where a sum or a photo was all
they said it is "Something you asked for". The words that count as money, in English, Hinglish and Hindi, are `botsBots/activityWords.ts`. **What has a record of its own speaks for itself:** a turn that made a picture, started a job
or waits for a yes is that thing's row. An order that was placed speaks for its cart, and a cart for the picks. A task sent to the computer
speaks for the run that did it, and what a bot made and left in Talk speaks for the run that handed it over. An ask from a private window or a private app is never written down (`context/keep.ts`), so it cannot be here,
and words that hold a password or a code are not put on a list.

**Done is what was done.** A run on the computer ends the same way whether it did the thing or says it could not. "I couldn't find Riya's number" is a row that did not
work, "Sent to Mom, but I couldn't find Dad" is never folded away, and one that only ended with a question of its own ("Which one?") is no row. None of these is
counted in "5 things done" as if it had all come right.

**Plain answers are one quiet row a day:** "12 questions answered · In Talk". Not a row each, because an answer is read where it was asked and a list
of them is a chat history; and not nothing, because this is where people look to see what X0 did, and a day of ten answers that shows as an
empty day is not true. None of their words are on it; greetings, and a reply that only asks back, are not counted; and it takes a place only where real work leaves one
(`quiet`, `roomFor`). It is not counted in "5 things done". A day that was only read in part (Talk is read 200 turns back) has no number.

**Every Ask run needs one line to be written down.** `shell/events.ts` `noteDid` keeps a run for 90 days: what was said (200 characters), whether it did
something or only answered, and, where it did something, the words it ended with (120): an answer is only counted there, so its words are not written down. "Did
something" is that a control worked or an app of theirs was changed, never that the words opened as an order. The agent route calls it as a run ends
(`ACTIVITY_ASKS`), only where Ask's own memory may keep the run. `forgetDid` takes all of them away again. It is called
by everything that forgets a person's words: `DELETE /v1/context` and `/turns`, Privacy > Clear, and "Delete my data". Anything new that does has to call it too.
For a run from before that, or with it off, the rows come from Ask's memory of its last six asks, only the ones that were something to do, and its plain answers are
not counted at all: a number from six would be a wrong one.

A row says three things: what the thing **is** (the sign on the left: a bill, a call, a picture, the app's own icon), how it stands,
and when. Never which bot did it, never a line of a chat, never an amount of money that a bot, an app or a page gave (what a person
wrote themselves stays as they wrote it).

## The four parts

A part with nothing in it is not there, except Earlier: with something above it and nothing in it, it says "Nothing here from the last 30
days" ("Only things you stopped or said no to" where that is all the whole list has), because two rows and a blank page read as a page that did not load. A thing is in the first part that is true of it.

| | What is in it | On the tab |
|---|---|---|
| **Needs you** | A bot, or somebody, has stopped until they answer; or it is theirs to do and its day is up. What runs out first is first | The first open, three before "Show all" |
| **In progress** | Being done this minute, or held by something that is not them (a computer that is off, today's limit) | Three (two on a phone when something needs them) |
| **Coming up** | Planned: by day, then what repeats, then what has no day | Up to three on a phone (fewer when much is above), five in the window; `bots.activities.all?part=coming` |
| **Earlier** | What it came to, the latest first, for 30 days | Five, eight in the window; `bots.activities.all?part=earlier` |

**One thing, one row.** A missed call about a bill still to be paid is said on the bill. What is asked about in Needs you is not also
in Coming up. A meeting speaks for its notes. A bill that is paid by asking Talk is the bill of the plan (`owedKey`: what for, and to whom): Talk's link is its Pay on the
day (on Nudj's card, where Nudj is asking about it), and "I've paid" ticks the bill, so next month's is made (`botsBots/billPaid.ts`). A payment
whose bill has no row of its own under Needs you keeps its own.

**In progress is what there is recent evidence for.** Every kind that can stand there has the longest it can with nothing happening. After that it is
over, and says so once, under Earlier. `tests/activity-work.test.ts` leaves every one of them alone and looks again.

| Stands in progress | For at most | Then |
|---|---|---|
| a Xode job queued or running | a day without a word on it (every step and every look is one) | "Didn't finish" |
| a Xode job that waits for a computer, or is paused | a week; it does go on by itself, or when they say | the same words, under Earlier |
| a change in an app | an hour | what was changed |
| a task waiting for their computer | a week. Then it is over in the store, so it does not start weeks later and does not count among the twenty | "Never started on your computer" |
| a task running on their computer | three hours, in the store too (`computer/tasks.ts` `overOf`) | "Didn't finish on your computer" |
| a watched page | food and groceries six hours unread, two days in all; anything else three days unread, sixty in all, in the store too (docs/sites.md) | "Stopped checking", on the day it was read last |
| a look on a site | ten minutes | "Didn't finish" |
| a job of several parts | an hour with nothing on it and nothing set for later; a day for a yes or for something it needs | "Didn't finish" |
| a film: its script, the rest of it, past today's limit | ten minutes, a day, two days | "Didn't finish" |
| 3D; subtitles, a dub, a video check | an hour; a day | "Didn't finish" |
| joining a call, in a call, writing its notes | half an hour, twelve hours, an hour | not there, "The notes didn't finish" |
| a recording, a room; reading it back | four hours; an hour | not there; "Couldn't read it back" |
| a call of their own | twelve hours | "Call" |

A routine is never in progress: it is planned, or it came to something.

**Small things are one row a day** on the tab: to-dos ticked from two; pictures, one app's changes, things from Talk and things Ask did from three. A bill paid,
something somebody else did, and whatever did not finish are never folded away. The whole list folds nothing.

**Nothing nags for ever.** A yes is good for an hour (one a job X0 does by itself asks for, a day: `approval.until`), a payment to press for a day. A film waiting for a go, a routine that stopped, a
late to-do: a week. After that a film is a row in Earlier, and a to-do is under Late on the whole list. More late to-dos than their one row can show
are there too, and however many they are, what is really coming keeps its place (`allComing`, 60 rows: a page holds no more bytes than that).

**Put off is what somebody put off.** The hour asked for with Later stands as "Put off"; a bill's own 6 pm reminder, or the day a to-do was moved to, does not.

**The presses need migration 0144.** The table that writes them down (0058) refused every row on a real database, so each press answered 503. The tests
play on a memory store and cannot see that; `tests/bill-paid.test.ts` reads the migrations for it.

**The window knows fewer actions than the phone** and passes over one it doesn't know without a word: no `parallel`, no `download`. `tests/activity-screens.test.ts` holds its pages to that.

**What stands still until it is answered stays until it is:** a job of Xode's that waits for an answer or a yes, somebody asking for
a share of the plan, somebody's mail. After a week it goes last, so an old one is never in the way of today's.

**The mark on the tab is counted elsewhere** (`experience/bots/live.ts`: Xode's questions and yeses, a connected app's yes, asks for a
share of the plan). Whatever it counts has a row here; `tests/activity-mark.test.ts` runs both on the same records, because a mark
with nothing under it is a riddle nobody can get rid of.

## Pressing

**What needs them is answered in its place.** The answer stands where the buttons were for ten seconds, with Undo where it can be
undone; nothing jumps, and what is open stays open when something more urgent arrives: a tap never lands on what was not read. A yes is taken on the row only when every word of the change can be read there: longer than that, it opens
`bots.approve` (`screens/shell/approveTask.ts`), which has them all. A question from Xode is asked whole, with every answer it offers,
and "You decide" for whoever would rather leave it to Xode. What is sent is which answer to which question (`widgets/items.ts` `questionMark`), so an old row
never answers a newer one.

**Every change that asks is a task of its own** (`connectors/tasks.ts` `use`), with its own words, its own yes and its own hour, however many one ask wants; a yes or a
no carries the id of the approval it was read under and is taken for no other. What a bot did by itself in the same ask is a record beside them. **The words over a yes are
that approval's own** (`taskRow`). Not read on a row, so sent to
its page: words that are cut, hide letters, or have an amount in them. What was made before a no is said ("Done in part"), and is never offered to be asked again.

**A page that closes itself uses `leave`** (`experience/bots/leave.ts`), never a bare `back()`: opened from the Home Screen it is the only page there is.

**Everything else opens its own page**, and that is where it is moved, paused, stopped or deleted. A to-do's ring is the one thing to
press on a row that is not a question. An arrow means "opens here". This keeps a list light: a whole month is one page well inside the
size a phone takes (`shared/sdui/kernel.cjs` LIMITS), and one with buttons under every row was not.

**Work with no page of its own** has `bots.activities.item?id=`: a routine's answer, a change in an app (its exact words), a task on
the computer, what Ask did there, a picture, a page being watched, and Xode's standing work.

**Taking a row off** is Edit on the whole list, or "Hide from Activities" on the item. The thing itself is untouched, and what still
needs an answer cannot be hidden.

## What becomes a row

| Work | Read from |
|---|---|
| a Xode job, by the person's own words (`code/jobs/name.ts`: a job's `task` is written for its agent, and can hold the talk it came out of); what a helper of a team asks; Xode's standing work, also when it stopped by itself; what became of its pull request (the branch's own state) | `code/jobs`, `GET /v1/code/schedules` |
| somebody asking for a share of the plan (docs/plan-share.md; nothing is read while `PLAN_SHARE` is off) | `GET /v1/botsapp/bots/plan/share` |
| a change in a connected app: waiting for a yes, being made, made, refused | `connectors/tasks.ts` (`src/shell/feed.ts` `FeedTask`) |
| a payment to press, something an ask is missing (birth details, an app to connect) | Talk's turns (`did.upi`, `did.need`), and a payment from any bot's own chat: the payment and the need only, never the words |
| a routine's answer, a routine that stopped | `src/routines` |
| a task on their own computer | `src/computer` |
| a page being watched, an order placed through X0, a cart it filled | `src/sites` (only for whoever has sites) |
| what Talk found, picked or made; the number of its plain answers | Talk's own turns (`did`, `opens`, `show`), `src/sites/research` |
| what Ask did on their computer | `src/shell/events.ts` `did`, and `src/context` for the last few |
| a job of several parts | `src/errands` (only while `ERRANDS` is on) |
| films, pictures, 3D, subtitles, dubs, video checks | `src/cinema` |
| a page or a bot that was made | `src/artifacts`, `src/bots` |
| a bill paid with UPI, as they said they did | the receipts (`src/shell/events.ts`) |
| a call the bot was in, a recording, a room, a call of their own | `src/meet`, `src/notes`, `src/rooms`, `src/room` |
| replies that wait (one only they can answer by itself, drafts together), replies timed to send, how many it answered in the last day. One the person answered (in any mail app), deleted or marked as spam is gone; one that could not be sent is here | `GET /v1/mail/overview` |
| to-dos, bills, waits, events, trips, what Nudj asks, what somebody else was to do, missed calls, a circular brought in | `src/calendar`, `botsBots/plan*.ts` |

A part that is off adds nothing. One that could not be read is said in a line on top ("Mail couldn't be checked just now."), so a
list with a hole in it never looks like a quiet day.

**To add a kind:** a rule in `activityWork.ts` (or `activityPlan.ts` for something planned) that makes its row from its record; the
reading in `activityRead.ts`; its sign in `activityParts.ts` `signOf`; its kind in `FEED_ID` (`src/you/settings.ts`), so it can be
taken off; and what publishes `activity` when it changes (`src/live/topics.ts`). Give it an `open` to its own page, or a rule in
`activityOne.ts`.

## Where everything is

| | |
|---|---|
| the rules (pure: clock, zone and records handed in) | `tulmi/src/botsBots/activityWork.ts` what came of it · `activityPlan.ts` what is coming · `activityTalk.ts` what was simply asked for · `activityBoard.ts` which part, in what order, folded · `activityWhen.ts` times as a person says them · `activityWords.ts` names, numbers and what counts as money |
| the reading | `activityRead.ts` every bot's records · `activityOne.ts` one of them whole |
| the routes | `routes/bots/botsActivities.ts`: `GET /v1/botsapp/activities`, `/activities/all?part=`, `/activities/item?id=` |
| the presses | `POST /v1/widgets/act` (`src/widgets/act.ts`, the widget's own door), `/v1/tasks/:id/approve` and `/deny`, the thing's own routes; `POST /v1/shell/activity/clear` |
| the screens | `experience/bots/screens/bots/activities.ts` the tab · `activityAll.ts` a part whole · `activityPage.ts` one piece of work · `activityParts.ts` how a row, a part and a press are drawn |
| words with names and times in them | `experience/say.ts`: a line is phrases, so a name never goes to a translator and the sentence still reads right in every language |
| what the evening push counts | `you/push.ts` `dayOf`: the same rules, so "5 things done, 1 needs you." is what the tab shows |
| what the render check draws | `scripts/bots-render/samples/activities.ts`: days made by the real rules. `npx tsx scripts/bots-render/showcase.ts --only 'bots\.activities'` |
| tests | `activity-week` (a week of use in the real stores) · `activity-did` (what Ask did, in its table) · `activity-words` (sums in three languages) · `activity-work`, `activity-board`, `activity-when`, `activity-one`, `activity-same-change`, `job-name` (the rules) · `activities`, `activity-mark` (the routes, from real stores; the tab's mark) · `activity-screens`, `activity-press` (what is drawn, and every press played on a screen: `tests/screen-player.ts`) · `activity-hooks`, `live-writes` (what keeps it true) · `approve-task` · `i18n-phrases` |

`bots.routine` changes a routine in words: what it does, and when ("every Monday at 9"). The time is read by the same rules as Ask's
card (`POST /v1/routines/:id/change`), and one they cannot read is refused, never guessed.
