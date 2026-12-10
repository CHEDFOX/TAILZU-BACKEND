# The type box remembers

What a person has typed in a chat's type box and not sent is kept on their account. It is still there after the app is closed, and it
shows up on their other devices. The clients do the work: they save as the person types and read when the box opens. The server
stores one small value per account per box, serves it, and tells the person's other open devices when it changed.

Code: `tulmi/src/drafts/store.ts` (the store), `tulmi/src/routes/bots/botsDrafts.ts` (the routes), `draftTopic` in
`tulmi/src/live/topics.ts`, `keepDraft` in `tulmi/src/experience/bots/kit.ts` (the prop), migration `0132_type_drafts.sql`.
Tests: `tulmi/tests/drafts.test.ts`.

## 1. The routes

Both need a signed-in person (401 otherwise) and answer `cache-control: no-store`. `box` must match `/^[a-z0-9][a-z0-9._-]{0,63}$/`
(400 otherwise).

* `GET /v1/botsapp/drafts/:box` answers `{ "value": <string | object | null>, "at": <number> }`. Nothing kept, no table yet or a read
  error all answer `{ "value": null, "at": 0 }`.
* `PUT /v1/botsapp/drafts/:box` with `{ "value": <string | object | null>, "from": "<optional>" }` answers `{ "at": <number> }`, the
  server's clock in ms as stored. `at` never goes back for one box: a second write in the same millisecond gets a later `at`. After a
  write it publishes to that person only: topic `draft:<box>`, data `{ from, at }`. **The event carries no words.** If the value could
  not be stored the answer is 503 `{ "error": "not_kept" }` and nothing is published.

`value` is a string of at most 4000 characters; or a plain object (not an array) of at most 12 keys whose values are all strings,
whose JSON is at most 6000 bytes; or null. Anything else is 400. An empty value is stored as null: null, a string that is empty after
trim, or an object whose `text` is missing or empty after trim. `from` is the sending device's own id, a string of at most 64
characters; anything else counts as "".

An emptied box **keeps its row** (value null, a new `updated_ms`), because the other devices need to learn it was emptied.
A person keeps at most 100 boxes: when a new one would make it more, the oldest by `updated_ms` are removed.

## 2. The rule the clients follow

* The client's own unsent local change wins and is pushed to the server.
* Otherwise the server's value wins (read on opening, and again when a `draft:<box>` event arrives from another device, whose
  `from` is not its own).
* Between devices the last writer wins.
* Attachments are not kept, only words.

One client may keep an object `{ text, ... }` and another a plain string in the same box; clients read either.

## 3. The boxes, and the prop

A screen turns it on with one prop, `keep: { box, path }` (`DraftKeepProps`), on a `MentionField` or a `TextField`, sent only to a
build that says the capability **`DraftKeep`** (`keepDraft(ctx, box)` in kit.ts; a build without it gets the same screens as before).
`path` is where the box reads (GET) and writes (PUT) its words.

| Box | Where |
|---|---|
| `talk` | Talk's box on Xobe's own chat (`talkDoor.ts` `bar`) |
| `chat.<slug>` | a bot's own chat (`parts.ts` `chatBar`), and Talk when that bot is chosen on the switcher: the same conversation, the same box |

A slug is lowered; one that does not fit the box pattern gets no `keep`.

To add another box: spread `...keepDraft(ctx, "the.name")` into the field's props (or pass `keep` to `field()` / `sendField()` in
`parts.ts`). Nothing else on the server changes.

## 4. The migration

Run `0132_type_drafts.sql` (table `type_drafts`: `user_id`, `box`, `value jsonb`, `updated_ms`, primary key `(user_id, box)`; row-level
security on, no policy, service key only). Until it is run, a read answers "nothing kept" and a write answers 503 `not_kept`; nothing
throws up to a screen. Deploy the server before the app and desktop builds.
