# Tokens on the Usage page

The Usage page shows how many **tokens** a person's use took: today and this month, and where they went. They can open that by
**task** and then by **request**, down to each model call. Tokens are counts, not money: the Usage page still shows no amount.

| Screen | What it shows |
| --- | --- |
| `bots.usage` | a Tokens card: today, this month, the three biggest tasks, See tokens by task |
| `bots.usage.tokens` | this month's tasks, the biggest first, each with its requests and calls |
| `bots.usage.task` (`k`) | one task: tokens read and written, and its requests, the newest first |
| `bots.usage.request` (`r`) | one request: each model call in order, its model, tokens in (of them cached) and out (of them thinking) |

## What is a task, what is a request

* **Task.** A Xode job is a task of its own, named by what was asked ("Xode: Fix the cart total on checkout"). Every other call goes under
  the part of X0 Bot it was for, from its purpose: Ask, Talk, Your bots, Cinema, Video checks, Wall, Artifacts, Sites, Lingo, Notes, Meetings, Chamen,
  Keylessbord, Nudj, Screens, Widget, else Other (`usage/tokens.ts` taskOf).
* **Request.** What one tap or one message set off: the app's request (the id of its cost tally, `usage/cost.ts`), one step of a Xode job,
  or, for work that is neither (a timer, a background job), that part of X0 Bot in that minute.

## How it is recorded

`tulmi/src/usage/tokens.ts`. One row a model call in `token_uses` (migration 0125): whose, when, task, request, purpose, model, and the
tokens read, written, cached and thinking. **Never a word of what was sent or answered.**

* The brain's gateway records every call it makes (`code/brain/gateway.ts` settle).
* OpenRouter calls outside it (Keylessbord's rewrites, notes, the old Ask) are recorded through `usage/cost.ts` openRouterUsd, which
  all of them already call for the cost.
* A call made before its request has named its person waits for it, two minutes at most.
* Rows are written in batches every few seconds, never on the call's own time. A failed write is dropped: a gap in a list, never a
  slower answer. A hand-minted desktop token's calls are not kept (it is no account).
* Kept 90 days (a daily sweep); an account deleted takes its rows with it.

## Routes

`GET /v1/you/tokens?tz=`, `GET /v1/you/tokens/task?key=&tz=`, `GET /v1/you/tokens/request?id=`: the signed-in person's own only
(`routes/bots/botsYou.ts`).

## Turning it on

Nothing to switch: migration 0125 runs with the deploy, and the log starts with the server. Until the migration has run, writes fail
and are dropped, and the Usage page shows no Tokens card.
