# Routines: bots that work without being asked

A **routine** is something a bot does on a schedule, by itself: "Every Friday at 5, sum up my week", "Weekdays at 9, send me the top tech news", "Every morning at 8, check the weather in Lisbon". The person says it once, in Ask, the way they ask anything; a card shows what will happen; they tap **Save**. From then on the bot does it at that time, even with the app closed, and the answer arrives as a notification.

Code: `tulmi/src/routines/` (the feature), `tulmi/src/routes/bots/routines.ts` (the routes), `tulmi/src/experience/bots/screens/routines.ts` (the card, the list, Home's row). Migration: `tulmi/supabase/migrations/0062_routines.sql`.

It is **on whenever the bots platform is** (`BOTS=true`); `ROUTINES=false` turns it off (the routes answer `404 routines_off`, Ask answers schedule words as an ordinary ask, nothing runs). `ROUTINES_MAX` (default 20) is how many one person may have.

## 1. Saying it

`POST /v1/shell/ask` reads the words first with **rules only** (`routines/words.ts readRoutine`, free, no model). Words that ask for something done again and again are not answered: the reply's `shell.routine` is a **draft** and Ask's answer page shows the routine's card instead of an answer. Nothing is kept yet.

What it reads:

| Said | Schedule |
| --- | --- |
| every day, daily, each day, every morning / evening / night | every day (a part of the day sets the time: morning 9 am, afternoon 2 pm, evening 6 pm, night 9 pm) |
| weekdays, every weekday, Monday to Friday | Monday to Friday |
| every Friday, on Mondays and Thursdays, every Mon, Wed and Fri, every weekend | those days of the week |
| every week, weekly | the day it was set up on |
| every month, monthly, on the 1st of every month | that day of the month (1 to 28) |

A time is "at 8", "8am", "at 7:30 pm" ("every evening at 7" is 7 pm). With no time said it runs at 9 am, and the card shows the time so they can change it.

What is **not** a routine, on purpose: "remind me every day at 8 to ..." (a reminder: Plan Ease's calendar keeps it), a question ("how do I back up every day?"), and "every time ..." (an event, not a time: see section 6).

The card says when ("Every Friday at 5 pm"), what ("Sum up my week"), the first run ("Fri 6 Nov at 5 pm"), and **who does it**: chips of the person's bots with the one "Ask any bot" picked already chosen (`Bots.target`). Xode is never offered (section 5). **Save** sends the draft's token and the chosen bot to `POST /v1/routines`; **Change** goes back to Ask with the words.

## 2. Running it

Every minute (`startRoutines`) the server finds the routines that are on and due, and for each:

1. **Claims** its due time by moving `next_at` on to the next run, only if it is unchanged. Two servers, or two ticks, never run the same routine twice for one time.
2. **Skips** it if it is more than 3 hours late (the server was down): a morning briefing at 3 pm helps nobody. The next run is worked out from now.
3. **Runs** it as its owner through the bot's own road (`Bots.ask`): the bot's rules, skills, connected apps, memory and **budget**. Anything that sends, deletes or pays becomes the same confirm card as always, and the push for it goes out as always.
4. **Keeps** the answer on the routine (4,000 characters), writes it down for Activity, and pushes `routine_done`: "Plan Ease: Sum up my week" with the answer's first line, or "It needs your OK." first when something waits for a yes.
   With `NOTIFY_REPLY` on for the owner (docs/widgets.md §5) that one push is the bot's own `bot_ask` instead, with a **Reply box** on it: the answer is also kept as a quiet turn in that bot's chat, with the run's confirm card and links on it, so the person answers the routine from the lock screen and their words have their subject. Same key, and it still goes for a bot they turned off in What pings you (it carries `data.routineId`, so `you/push.ts` keeps giving it the routines rule, not the bot-chat one). **Not the same words on the lock screen:** for a person's own bot the body says only "Sent you a message." (`notifyReply.ts` `lineOf`) and the title is the bot's name without the task, where `routine_done` says "Nani: Check my email" with the answer. Pushes from one bot also replace each other in the tray (they share the collapse id `botchat-<slug>`), where each `routine_done` stood on its own; the chat and the routine keep every answer. Off (the default), `routine_done` exactly as before.

At most 50 routines a tick, 3 at a time.

**When it goes wrong.** A failed run is kept with why (the bot's own words, such as "Plan Ease has used its budget for today."). **Three failed runs in a row pause it**, with why, and push `routine_failed`. A routine whose bot was deleted pauses at once ("Gym coach was deleted. Pick another bot to turn it back on."). Turning it back on forgets the failures and works out the next run from now.

Pushes follow "What pings you" (`you/push.ts`): sent; in quiet hours without a sound.

## 3. The routes

```
GET    /v1/routines                         { routines, max, choices }
POST   /v1/routines/draft { message, tz, bot? }   { draft } | 422 not_a_routine (nothing kept)
POST   /v1/routines { token, bot?, tz? }    201 { routine }   (or { task, schedule, tz, bot })
PATCH  /v1/routines/:id { status?, task?, schedule?, tz?, bot? }
POST   /v1/routines/:id/status { status }   pause ("paused") or turn on ("on"): the screens' way (the kit sends no PATCH)
DELETE /v1/routines/:id                     204
POST   /v1/routines/:id/run                 once now, the schedule unchanged (429 too_soon within a minute of the last run)
```

Every route is the signed-in person's own; another person's routine is `404`. Saving checks everything again: the bot exists and is not Xode, the task is 3 to 300 characters, the schedule is valid, the person is under the cap, and the same routine does not exist already.

A schedule is `{ every: "day" | "weekdays" | "week" | "month", minute, days?, monthDay? }` in the person's own time; `tz` is their offset in minutes east of UTC when they set it up (the apps send it with every ask).

## 4. On the screen

* **Ask's card** (above).
* **`bots.routines`**: each routine's bot, task, when, next run and last answer, with Run now, Pause / Turn on and Delete (asked twice). New routines are made in Ask. It reloads on the `routines` live topic.
* **Home**: a Routines row under the bots once there is one ("2 on · next tomorrow at 8 am").
* A routine's push opens `bots.routines`; the `bot_ask` that replaces it with `NOTIFY_REPLY` on opens that bot's chat.

## 5. Not yet

* **Xode.** A routine for Xode would be a code job on a timer (dependency updates, a nightly check). It needs the job's own approvals and money rules, so it is refused for now ("Xode can't take routines yet").
* **Events.** "When an invoice email arrives, file it" needs the connected apps to tell us when something new happens (webhooks or polling per app). Xode's PR care already works this way for GitHub (`docs/pr-care.md`).
* **Daylight saving.** The offset is the one they had when they set it up; a routine moves by an hour when their clocks change, until they edit it.
* **Editing on the list.** Change the time or bot by saying it again in Ask and deleting the old one.

## 6. Tests

`tests/routines-words.test.ts` (reading the words, the next run) and `tests/routines.test.ts` (drafts, saving, the tick, failures, pausing, the routes, Ask's card, the screens on both clients).

## 7. The daily update: one note a day, at midnight, to every person

> "there will be daily update on all the things - like a midnight message to all the user - about where they stand and whats on
> the way or to start something"

A person who makes bots and gives them jobs should not have to open each one to learn how it went. Once a day Xobe tells them,
in one short note, across everything of theirs (`src/routines/daily.ts`):

| | |
|---|---|
| where they stand | what ran since yesterday and what it said, the numbers their own bots keep, and first of all what did not work, was stopped or waits for their yes |
| what is on the way | what is due in the next day |
| what to start | one thing worth starting, when one is plain from the above |

**It is a routine, Xobe's own** (bot `talk`, task "Daily update", every day at 0 minutes past their midnight), so everything in
this document holds for it: it runs as the person, through the bot's own road and budget; its answer is kept on it, written
down for Activity and pushed; three failed runs pause it; and it is turned off or moved to another time where their other
routines are. Three things are its own:

1. **Everyone has one.** `Routines.ensureDaily(userId, tz)` makes it the first time a person is seen with their offset known:
   their home opening (`GET /v1/shell/activity`, upcoming, today, only when the request carried `tz`) and a bot being made. It
   does not count towards `ROUTINES_MAX`. One that exists is left as they set it; its offset follows them when it changes.
   "Delete" turns it off instead of removing it, so it is not made again behind their back.
2. **What is said comes from what is true.** The facts are gathered in code (`standingOf`: their routines' last and next runs,
   a made bot's job called by its name, their bots' numbers) and handed to Xobe fenced as data, under one instruction
   (`dailyMessage`). Text that came out of a run is cut to 160 characters and neutralised. The note is always kept in Xobe's
   chat, so it is found in the morning whether or not the push was seen.
3. **A quiet day is not a note.** With nothing run, nothing waiting and nothing due, nothing is sent and no model is asked.
   Once a week (their Monday) the note is the one about starting something.

**Switch**: `DAILY_UPDATE` (true); `DAILY_UPDATE_MINUTE` (0) moves it for everyone who has not moved their own. Off, nobody is
given one and the ones that exist send nothing. No migration: it is a row in the routines table like any other.

**Money**: one run of Xobe on the small tier for each person with something to tell, a day; nothing on a quiet day.

**Not tried on a real model, and not on a real phone**: what the note reads like, and what a push at midnight does on a phone
that is in a sleep focus. Tests: `tests/routines-daily.test.ts`.

