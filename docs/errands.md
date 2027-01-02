# Jobs: one ask, done by itself, told once

One agent is in charge and the others work for it: **the lead** gives each step to a bot, every bot reports back to the lead, and only Talk speaks to the person.

```
the person  ⇄  Xobe  ⇄  the lead  ⇄  the bots       ⇄  each bot's own agents
                                      Nomaz              web research, live flights and hotels
                                      Nudj               calendar, to-dos
                                      Xode               a reader of the code; a coder, and up to 8 helpers on a big change
                                      Kutt               picture, 3D builder, film maker, song
                                      Xobe's own         the site agent, connected apps, the page writer
                                      Sribbu, Babbl, Keylessbord, Chamen, and the bots they made
```

Nobody skips a level: the person hears only Xobe, a bot reports only to the lead, and a bot's agents only to that bot.

"Find a dentist near Indiranagar for Friday, add it to my calendar and email Riya the address" is three things. Talk takes it as one **job**: it answers "On it. I'll tell you when it's done.", does the steps by itself, asks once for everything that needs a yes, and says once what came of it. The person can close the app.

Code: `tulmi/src/errands/` (the feature), `tulmi/src/routes/bots/errands.ts` (Stop, Yes to all), `tulmi/src/experience/bots/screens/bots/errandCard.ts` (the card in Talk), `tulmi/src/connectors/background.ts` (what a call may do with nobody watching). Migration: `tulmi/supabase/migrations/0145_errands.sql`.

**Off by default.** `ERRANDS=true` turns it on (the bots platform on, migration 0145 run). `ERRAND_PAISE` (2000) is the most one job may spend on models. With it off, Talk is as it was.

## 1. Which messages are jobs

1. **Talk's router** (docs/talk-door.md 6q): in the one call that reads every message it may name `errand`, several different things to do, or one to do in the background and report back on. Everything else is answered as before, and costs nothing more.
2. **The planner, one call** (`plan.ts`, role `errand_plan`, cheap tier, at most ₹1.20 and 12 seconds): it says whether it is a job, and the steps: who does each, in what order, whether it only looks, changes something or takes something away, and a time when the person said one. A step that is something to order or buy says so (`buys`: food or shopping, and what), so the order card is made from that and no word rule looks for one.
3. **The code checks the plan**: one to six steps, bots the person really has, no circles, no time in the past. A plan that does not hold is not a job, and the bot answers the message.
4. **Two bots only read.** Xode can be asked about the code of one of their projects, and Chamen for a reading. Each is asked the question alone. To change code is always a thing made (section 8). With several projects and none named it is not a job: Xobe answers, and can ask which. Chamen without their birth details waits for them, like a step that needs an app.

The same words again within ten minutes are the same job. Five jobs at a time a person.

## 2. The lead

The plan is made before anything is known. What comes back is read by the lead (`lead.ts`, role `errand_lead`, the code tier, at most ₹1.60 a time).

- **Only when there is something to decide**, so a job that goes well costs no more: a step could not be done, or an answer found by looking is about to be given to the person.
- **What it may do:** give a failed step again another way, or to another bot; and look up what was missing first. What was to follow waits for that instead of being given up.
- **It ends.** Three times a job, twice a step, nine steps in all, inside the job's budget. With no model to ask, the job ends as it stands.
- **It can choose no change.** It reads what other people wrote (a mail, a page), which the planner never does. So a step it adds only looks; a step given again keeps the ask and the kind the person's own words gave it, and then counts as handed outside words (section 5); no address in its words is passed on.
- **Never again:** what may have gone through, what was partly done, what the person said no to, and what was refused because their month is spent.

## 3. Doing it

- Steps that only look run up to three side by side. Changes run one at a time.
- A step is given what the steps before it found, as data and never as instructions.
- A step has six minutes and three tries, then it has failed and the job says so. What was built on it is not done.
- **A step that could not be done is not done.** The bot begins with "NOT DONE:" and why, or "ALREADY:" when there was nothing to do. A change where nothing went through and that says neither counts as not done. What was to follow is left, and the person is told which step stopped it and what was missing.
- **A step that needs a site or an app connected waits for it** ("Needs connecting" on the card). The person is asked once, together with any yeses, with a button for each one that would do (docs/sites.md "Offered inside an ask"). Once it is connected the job goes on by itself. It waits a day at most, and never asks for the same one twice.
- **A step done on a site** (docs/site-act.md) is a worker like the others. The person is asked once, with its button ("Needs your tap" on the card). They tap, X0 does it there, and the run reports to the job (`reported`), which goes on with what came of it; the chat is told once, by the job. What the site did not show is "not sure", and nothing is built on it. A run that ended where this server did not hear it is found at the next look, every five minutes. It waits a day, and so does its button.
- A step whose last tap is the person's (an order to place, a mail to send) stops the changes after it: "“Order dinner” still needs your tap. Ask me once that's done."
- The job is a row. A server drives it under a lease (90 seconds, renewed), so two servers never do the same one, and one that stops is taken over by the next tick (every 10 seconds).

**Never twice.** A change is written down before it begins. A job cut off after that never does it again by itself: it says it is not sure, and to check. A call that timed out is the same, and is not tried again in that step. A change an app refused is said as not done, and what was to follow it is not done either.

## 4. What the person is told

| When | What |
| --- | --- |
| It starts | "On it. I'll tell you when it's done.", with the steps on a card, the bot at work under each ("Nomaz"), and Stop |
| Changes need a yes, or a step needs something connected, and nothing else can be done meanwhile | one message and one push for all of them: "Yes to both", or each on its own, and a button for what to connect or to do on a site. Good for a day |
| It ends | one message and one push: what was done, what was not and why |

Nothing in between. In quiet hours the push arrives without a sound. A yes carries on from the next step.

## 5. With nobody watching

A yes to one kind of change is remembered (`connectors/tasks.ts`), which is right while the person is there. A job is held to more:

- A step that looks cannot change anything, whatever was said yes to before.
- What reaches somebody else (a mail, an invitation, a booking) asks every time, unless the person's own words name everyone it goes to **and** they said yes to that kind before.
- Handed what other people wrote, an app added by link asks too.
- Things are taken off a list or calendar, and rows deleted, only when they asked for that. Deleting in an app and paying always ask.
- A bot is never changed by a job.
- **Google's apps are used only within an hour of the ask or of a yes.** The privacy policy (11.2) promises they are never reached on a schedule. A step that waited for Friday says so instead.
- Taking back the yes to AI stops every job.

## 6. Money

Each step has at most ₹6 and the job `ERRAND_PAISE` in all. It is counted in the person's spending like any other work, but not against a bot's daily chat allowance.

## 7. Not yet

- Not tried with real models or on a real database, the makers included. Try it on one account first.
- It reaches what the bots reach. Mail and messages are still drafts the person sends, unless an app that sends is connected.
- A time ("on Friday morning") holds; "when the price drops" does not. That is a watched page.

## 8. Things made together

"Make a 3D lamp and put it on my shop's home page" needs a picture, a model and Xode, each using what the one before made. A step may say what it `makes`, and then a **maker** does it, not a bot (`makers.ts`).

| Makes | Who | How long |
| --- | --- | --- |
| `picture` | the picture models (docs/cinema.md) | within the step |
| `model` | the 3D studio: built in Blender from its picture | looked at every 8 seconds |
| `video`, `song` | Kutt | the same |
| `page` | the artifact writer (docs/artifacts.md) | within the step |
| `code` | Xode, in one of their projects, ending as a pull request | the same as a model |

Only what this server can make is offered to the planner. One picture or one model alone is not a job: it goes to its own card in the chat.

**Four things keep the parts fitting:**

1. **One brief.** The planner writes what all parts share (names, look, colours, tone) and, for each thing, what the next step needs of it. Every maker is told both.
2. **The picture first.** A 3D model always gets a picture step before it. The code puts it there, whatever the plan said.
3. **The thing itself is handed on, never a description.** A page is given the real files (docs/artifacts.md section 12). In a project they are committed on Xode's branch before it starts, in the folder that kind of project serves files from (`code/given.ts`), and it is told where they are. A page made before is handed over as the design to build.
4. **A check that it was used.** A page that leaves out a file it was given is refused and written again. Xode's finished branch is read: if nothing names the file, it is sent back once on the same branch. Still missing, the person is told it is only partly done.

**While it is made** the card says who is at work and on what ("Kutt · Building the shade, 2 of 5", "Xode · 2 helpers at work, 1 of 4 parts done") and shows the newest thing there is to see. A server holds nothing meanwhile: a restart carries on from the row. A thing that costs real money to begin (a video, a song, Xode's work) is begun once and never again by itself. When a maker needs the person (a question from Xode), the step says "Needs you".

**At the end**, one message with a link to each thing made. Xode's own notification is not sent: the job tells it. Nothing in a project changes until the person merges the pull request.

**If a part fails**, the lead may have it made another way (section 2). What needed it is not built around a gap.

**Limits.** These are for what is handed on (models, pictures, sounds, films), not for the size of a project: a page carries 48 MB of files, and a project is given 32 MB a file and 64 MB in all. A model is never written heavier than 32 MB (docs/cinema-3d.md §4a), so it fits both. Anything heavier is stood in for by its picture, and the job says so.

## 9. When something fails

Nothing is started over that was done.

- **While it runs**, a server that stops loses no finished step: the next one reads the row and goes on. A failed step is given again by the lead (section 2), alone.
- **Once it has ended** with something not done, its card says "Try again" (`POST /v1/errands/:id/again`), and so does typing it right after. Only what failed, and what was given up because of it, is done (`next.ts undone`); what was done stays, and is handed on as before. It has a job's money again.
- **Inside a step** the maker goes on too: a 3D build from its last finished round (docs/cinema-3d.md), a film that gave up with every drawing and voice it has (`CinemaService.goOn`), Xode from the step it stopped at when errors ended it (docs/code-agent.md). A page is one call to a model and is written again whole.
- **Never again by itself**: what may have gone through in part (a message, a booking), and what the person said no to.
