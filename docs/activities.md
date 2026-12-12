# Activities: what is coming, and what happened

The second tab (`bots.activities`). It is brief by rule: a row is one line and its meta, and nothing on it is written by a
model. Every line is composed from what is already kept.

```
┌──────────────────────────────────────────┐
│  ⁘ Activities                    (⌕) (☺) │
│  COMING UP                2 waiting on you│
│  ┌────────────────────────────────────┐  │
│  │ ◉ Send the invoice to Mehta     ●  │  │  waiting on you, and overdue, first
│  │   Waiting on you                   │  │
│  │ ◉ Pay the electricity bill      ●  │  │
│  │   Overdue · Mon 26 Oct · Pay BESCOM│  │
│  │   (Done) (Later) (Change) (Delete) │  │  a tap opens the row's controls under it
│  │ ◉ Riya's mehendi                   │  │
│  │   Today at 11 am · Indiranagar     │  │
│  └────────────────────────────────────┘  │
│  Show all 9                              │
│  TODAY                                   │
│  ┌────────────────────────────────────┐  │
│  │ ◉—◉ Three days in Goa      1:42 pm │  │  one conversation, one thread
│  │     1 thing needs your yes      ●  │  │
│  │   │ 12:42 pm  You: plan Goa…       │  │  a tap unfolds it: what was asked, what each bot did
│  │   │ 12:43 pm  Nomaz found it       │  │
│  │   Open the conversation ›          │  │
│  └────────────────────────────────────┘  │
│  YESTERDAY …                         (+) │  the + is the bots (bots.start)
└──────────────────────────────────────────┘
```

## Coming up

Everything scheduled, and every task given out in the app, soonest first. Things waiting on the person and overdue things
come first, then work that is running, then the rest by time. Items with no day come after those, and paused ones last. Six
show until "Show all".

| Kind | Where it comes from | Its controls (each the item's own route) |
|---|---|---|
| routine | `src/routines` | Pause / Turn on, Run now, Change (`bots.routine`), Delete |
| code | Xode's standing work, `code/schedule` (read through `GET /v1/code/schedules`) | Pause / Turn on, Run now, Open, Delete |
| todo | open to-dos, bills and waits, `calendar().openTasks` | Done, Later (`/v1/widgets/act` `pt:`), Change (`bots.plan.item`), Delete |
| event | the calendar's next two weeks; a series is one row at its next time | Change, Delete (just this one) |
| meeting | calls the meeting bot will join (`GET /v1/meet/overview`) | Open, Call it off |
| mail | replies timed to send, or waiting on the person (`GET /v1/mail/overview`) | Stop (a timed one), Open |
| job | Xode jobs running or waiting (the feed) | Open, Stop |
| approval | a connected app's change waiting for a yes (the feed) | Open |

Someone else's item (`fixed`) is only opened, and a to-do of theirs ticked. Delete, Stop and Call it off ask first. A part
that is switched off, or fails to read, simply adds nothing.

`bots.routine` changes a routine in words: what it does, and when ("every Monday at 9"). The time is read by the same rules
as Ask's card (`POST /v1/routines/:id/change`), and a time those rules cannot read is refused, never guessed.

## The days

What happened, one day at a time ("Today", "Yesterday", "Wed 9 Dec"), for seven days. Each of Talk's conversations is one
thread: its bots joined on a line, its title, and what it came to, or "2 questions" when it only asked. Tapping it unfolds
its last few moments (what was asked, and what each bot did, with times) and "Open the conversation" (`bots.session`). Work
that did not come from Talk (a job from Xode's own page, a missed call, a payment, Keylessbord's words) is a thread of its
own. A job that a conversation started is not counted twice.

## Where everything is

| | |
|---|---|
| the rules (pure) | `tulmi/src/botsBots/activityPlan.ts` `planFrom`, `daysFrom` |
| the route | `tulmi/src/routes/bots/botsActivities.ts` (`upcoming`, `days`; `schedules`, `now`, `done` for older readers) |
| the screen and the controls | `tulmi/src/experience/bots/screens/bots/activities.ts` `controlsFor` |
| a routine changed | `tulmi/src/experience/bots/screens/routines.ts` `routinePage`; `routines/service.ts` `change` |
| pause from a screen | `POST /v1/routines/:id/status`, `POST /v1/code/schedules/:id/status` |
| the sample the render check draws | `tulmi/scripts/bots-render/samples/activities.ts` |
| tests | `tulmi/tests/activity-plan.test.ts`, `tulmi/tests/routines.test.ts` |
