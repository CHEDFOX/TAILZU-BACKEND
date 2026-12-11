# The book

The book is what a person tells X0 to keep, by kind, and gets back exactly: money owed both ways, things lent, dates, promises,
where things are, notes about people. Their bots already learn short lines about them (`bots/memory.ts`, `you/space.ts`); those
are for colour. The book is for what must come back exact and be added up. Code: `tulmi/src/book/`. Migration:
`tulmi/supabase/migrations/0133_book.sql` (`book_entries`). Switch: `BOOK` (default on).

## 1. The seven kinds

`money`, `thing` (lent or borrowed, done when it is back), `date` (a birthday, a renewal; a yearly one has no year, `--03-14`),
`promise` (theirs or someone else's, done when kept), `where` (where something is), `person` (a line about someone), `note`
(anything else). Every entry has a kind, the other person as they said it (`person`) and that person's key (`who`: "Rahul",
"rahul bhai" and "RAHUL" are one person), and the fields its kind needs. The shapes are `book/types.ts`.

## 2. Money

Each money entry is one **movement**, signed, in minor units (paise), never a float: `lent` and `paid_back` are +, `borrowed` and
`got_back` are -. "Rahul owes me 500", then "he gave 200 back" is +50000, -20000: he owes 300. Totals per person and per
currency are worked out by code from the entries (`ledger.ts`), never by a model. "Settled" writes one movement of minus the
balance, so the history still adds up. An amount past a sane limit, or one that is not a number, is refused.

## 3. Private

Only the person's own **built-in** bots (`ownerId === null`), on their own surfaces (`surface` "chat" or "command"), may get the
tools: never a bot they made, never an API caller or a test. In `bots/run.ts` the tools are offered only to Talk, Nudj, or the bot
answering as Talk (`everyApp`). It is never put in a prompt unless their own turn asked a bot to look. It is not shared with a group.
Secrets (a password, PIN, OTP, card number) are refused by the code whatever a model asked. Erasing the account deletes the
rows (`routes/account/account.ts`); "Download my data" includes them (`you/data.ts`); "Forget everything" is `DELETE /v1/bots/you/book`.

## 4. Talk's quick road

In `routes/bots/botsTalk.ts`, after the picture road and before the orders road, a whole message that is ONE plain money
statement ("Rahul owes me 500") or ONE plain money question ("how much does Rahul owe me") is kept or answered by rules
(`book.quick`, `book/quick.ts`): no model, nothing spent. The answer is kept on the thread as Talk's own. Anything the rules are
not sure of (a compound message, a message with "@" for someone, a question about something else) is not taken: it goes through the door, where the bot has the tools.

## 5. The tools

`book_keep`, `book_find`, `book_change` (`BOOK_TOOLS`, run by `runBookTool`), built in `bots/tools.ts` when `ToolEnv.book` and
`ports.book` are both there. `book_find` returns each entry with its id and, for money, the balances worked out to the paisa; a
bot changes or forgets by that id (or `last`). `bots/look.ts` tells the bot, in one line, to look in the book for these things.

## 6. Routes (`routes/bots/botsYouBook.ts`)

Signed in, only your own; 404 `book_off` while `BOOK` is off. `GET /v1/bots/you/book` (overview), `GET .../kind/:kind`,
`GET .../person/:who`, `POST /v1/bots/you/book` (keep by hand, as "you"), `PATCH .../entry/:id` (`done`, `what`, `place`,
`day`), `DELETE .../entry/:id`, `DELETE /v1/bots/you/book`. A `tz` (minutes from UTC) is read from the query or body.

## 7. Screens (`experience/bots/screens/you/book.ts`)

`bots.you.book` (what you are owed and owe, what is coming up, a tile for each kind), `bots.you.book.kind` (money by person with
their balance; the rest as entries with Done/Back and Forget), `bots.you.book.person` (one person's balance and everything about
them). Opened from "Your book" on the You screen.

## 8. Not done yet

Voice calls have no book tools. Nothing reminds a person of a due day or a coming date. Bots they made, and the specialist built-ins
(except when answering in Talk), do not have it. "Delete my data" (chats, notes, files) leaves the book; it has its own forget.
