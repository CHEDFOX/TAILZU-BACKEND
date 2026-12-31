# The person's context (`tulmi/src/context`)

The one key's brain and Ask used to start every request nearly blank: the screen, the run's own steps, the last 3 asks the computer sent. The context is a short block of what X0 knows of the person, built on the server, so a follow-up ("send it to Dev too") and "message Riya" (which app) work from any of their computers.

| Section | What is in it | Where it comes from |
|---|---|---|
| You | name, language, time zone, what they told their bots; each marked `confirmed` (they said it), `found` (their settings, the device) or `guessed` | the profile (`profile/store.ts`), the request's offset, the bots' shared facts (`bots/shared.ts`), the script of their asks |
| How they like things, Today, Their X0 Bot | only when the caller asks for all of them (`for(user, { all: true })`, Ask's steps): what they call X0, their languages and writing voice, what was learned of how they write; their next event and open to-dos; their plan, the share of it used and the apps they connected. "Personalise" off leaves out what was learned and their day | `context/more.ts`: the writing settings (`personality/store.ts`), `bots/moment.ts`, the usage meter, `connectors/` |
| How they work | up to six lines of their portrait that matter to this ask, each with how it is known; only for Ask's steps and Talk, and only for someone who turned it on | `portrait/` (docs/portrait.md), read live, never kept here |
| People | who they message and through what, how often, when last | learned from `/v1/ask/decide` answers with `do: send` and `to` |
| This conversation | the last 6 asks in full (said, did, to, via, what it meant), older ones folded into one line before them | kept from `/v1/ask/decide` |
| Open work | routines on or needing them, Xode's questions, connected apps' calls waiting for a yes | read live (`routines/`, `code/jobs`, `connectors/tasks.ts`), never kept |
| Recent results | what X0 did lately: an Ask run's last words on the ask it came from, a routine's last run | `/v1/agent` when a step ends with DONE; the routines' rows |

## How it is built (Xode's way, `code/agent/context.ts`)
1. **One builder.** `contextFor(userId, { now, tz, about, max })` returns `{ text, parts, trimmed, turns }`. The sections are always in the order above, each only when it has something.
2. **A hard cap.** `CONTEXT_MAX_CHARS` (2,000, up to 8,000). Over it (Ask's steps have 4,000: `routes/ask/agent.ts ASK_CONTEXT_CHARS`), cut in this order: the facts furthest from what they asked (six stay), then how they work (two lines stay), then the folded summary, then the older asks (the newest two stay), then the guessed facts, then the people past the first three; still over, lines go from the end. What was cut is in `trimmed`.
2a. **The section limits follow the configured budget** (`build.ts forBudget`). The numbers in step 1 — eight facts about them, eight people, four pieces of open work, three recent results — are applied BEFORE the cap is measured, and the cap only ever cuts. So while they were fixed, raising `CONTEXT_MAX_CHARS` bought **nothing at all**: the sections never produced more than about 2,000 characters, and a bigger budget was a bigger empty room. They lift in proportion to the configured budget now, to four times at its ceiling of 8,000. At 2,000 every number is exactly what it was.
   Two things to know. The lift reads the **configured** budget, never a caller's own `max`: the configured budget says how much is GATHERED, a caller's `max` only CUTS. (Tying it to the caller's number made a smaller `max` produce a shorter text and so nothing to trim, which broke the trim order's own test.) And how many asks are KEPT does not scale (`keep.ts TURNS_KEPT`, 6): that is storage, one row per person, so more of those is a decision about what is written down rather than what a model is shown.
3. **Never throws.** Each source is read on its own within 500 ms; one that fails or is slow leaves its section out.
4. **Data, never instructions.** Every value is one line, a secret is withheld (`forModel`), our fences are broken (`neutral`). The decide prompt fences it in `<<< >>>` ("What X0 keeps about them"); Ask's planner gets it in `<context>` with a line saying it is data.
5. **Folding is by rule.** An ask that leaves the last 6 becomes "send to Riya: the mockups…" in the summary, and the oldest pieces drop once it passes 400 characters. No model is called for it.

## Where it is used
- **`POST /v1/ask/decide`**: the block goes into the prompt; the computer's own `last` is used only while the server has kept no asks. The decided ask is kept after the answer (not for a private field, a private window, X0 Bot's own window or empty words). The body may carry `tz` and `privateWindow`.
- **`POST /v1/agent`**: at a run's first step only, the block goes into the planner's message (`agent/prompt.ts`); later steps have the run's history. A step that ends with DONE puts its SAY words on the matching ask from the last half hour (not for a step marked `privateWindow`).
- **`POST /v1/talk`** (docs/talk.md): the block goes to the brain and to the answering model; each turn is kept as an ask, and a spoken answer as its result, under the same rules. Clearing the context clears the person's talks too.

## What is never kept
Nothing from a private field, a private (incognito) window, X0 Bot's own window, a sensitive app (`pipeline/sensitive.ts`) or an answer read off a picture (what a task came to is kept, though its last step saw one); nothing that looks like a secret, a password or a code (`code/policy.ts` scanForSecrets, and the words by name); nothing at all while Settings › Privacy "Use what you've told your bots" is off (`privacy.personalise`), and then nothing learned is shown either.

A private window is not refused. The desktop reads it, acts in it and answers there like anywhere else (unless the server's `desktop.agent.privateWindows` is off; then it refuses one as it does a sensitive app, `privateField`). Each request from one carries `privateWindow: true` (`/v1/agent`, `/v1/ask/decide`, `/v1/talk`, `/v1/transcribe-clean`, `/v1/refine`). The context may still be read for it, so a follow-up works, but nothing of it is written: no ask, no result, no person (`notKept` says `private_window`), no turn in the talk, no decision in the brain's cache, no History entry and nothing learned from its writing.

Two things live only in memory, for minutes: the last four answers of an Ask conversation (`agent/recent.ts`, 5 minutes, so "should I buy them?" knows what "them" is even from an app that sends no thread; none while "Use what you've told your bots" is off, none for a sign-in several people share, none that holds a password, and gone with everything below) and the second reading of the words (docs/ask-decide.md). An Ask run that was kept also stands in Activities (`shell/events.ts` noteDid, `ACTIVITY_ASKS`), 90 days.

## Kept and forgotten
Migration 0065 (`person_context`): one row per person, written with the service key only, gone with the account. Without it, memory. At most 30 people and 6 asks.

- `GET /v1/context?tz=` what is kept, and the block a model is shown now
- `DELETE /v1/context` everything; `DELETE /v1/context/people/:name` one person; `DELETE /v1/context/turns` the asks and their summary. The last answers above and the copy of their asks on Activities go with the first and the third

All are the signed-in person's own. `CONTEXT=false` turns it off. What the bots were told has its own routes (Settings › Privacy).
