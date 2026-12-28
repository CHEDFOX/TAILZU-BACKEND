# The one key's brain (`tulmi/src/askDecide`)

The person holds one key and talks. Whatever they said is an ask; `POST /v1/ask/decide` says which kind, so the computer does it without asking them which.

| `do` | What it is | What the computer does |
|---|---|---|
| `write` | words for the text box in front (dictation, or "reply saying I'm late") | types them; the pill can take them back |
| `send` | a message to someone through an app | Ask does it on the screen; they already said to send, so no "send?" card |
| `answer` | a question or advice; `screen` about what is in front, `web` needs fresh facts | Ask answers: looks at the screen, or searches and reads pages |
| `task` | something to do, one step or many | Ask's long job: plan, steps, "your turn" only for passwords, codes and payments |
| `routine` | something to do again on a schedule | saved as a routine (src/routines) |
| `notes` | start or stop meeting notes | notes |
| `bot` | clearly one of the person's bots | sent to that bot |

**What Ask then owes.** A question about whether (buy, sign, trust, take, which) is `think` by the rule `judge` (`depth.ts`), and Ask is told to give a verdict first, look things up itself, and never hand the looking back (`agent/prompt.ts` ANSWER_NOTE, JUDGE_NOTE). An answer that gives up or sends them to a website goes back to the planner once (`agent/lines.ts` GIVES_UP, SENDS_AWAY), a sentence about the search is left out (ABOUT_SEARCH), and a yes to an offer is the offer (`agent/offer.ts`).

**How an answer is held to that** (`run.ts`, `lines.ts`):
- What kind of answer is owed is told **last**, beside `<said>` (`toldBlock`): a verdict (`JUDGE_NOTE`), or for "what should I say to this" the words to send and nothing before them (`REPLY_NOTE`, `asksForReply`). Told at the top it was forgotten by the end of a long page.
- A question in Hindi, Hinglish or any language not in English letters has its language told after that (`inTheirs`), but not when they ask for English or for words to send.
- Once something was found, the planner is told what it searched and to answer from it (`SEARCH_MORE_NOTE`). The same search again (`sameSearch`) is not run: the next call answers. A last call that ends without a word, with something found, is asked once more for the answer alone (`closing`), so "I couldn't find that here" is never said over results in hand.
- After a search, a line that opens by giving up, sends them off to look, talks about the search, or says again what was said before it (`saysAgain`) is left out.
- A thing to know said in no sentence ("best phones under 20000", "iphone 16 price") is a question (`intent.ts` `wantsAFact`), unless a text box is waiting for it or the brain that heard it read a job.
- Whether something may be taken, given or mixed ("can I take this with ibuprofen") is a judgement (`depth.ts`), never the quickest model's first thought.

Two reads go beside `do`, for the voice chat (docs/talk.md) and anything else that answers: `chat` (casual talk, a joke, a small question about nothing on screen; `do` is `answer`, so this route still has its seven kinds) and `depth`, `quick` or `think` (`askDecide/depth.ts`: maths, a deep why or how, a comparison, a plan, code). The model's `depth` stands; the rules in `depth.ts` are read only when it named none.

## How it decides (Xode's way)
1. **Safety first, for nothing.** A password field or Tailzu's own window: typed, no model, the words never leave.
2. **One call** (role `ask_decide`, cheap tier, 30 paise cap) with the app, window title, the text box, the person's context (docs/context.md: who they are, who they message, their last asks; the computer's last 3 asks only while the server has kept none), a talk's last turns with what each answer found, and the person's bots. Any language. A short follow-up is made whole in `goal`.
3. **No second call.** Measured on the same words, the cheap tier decides as the tiny one did in 0.6 s against 1.5–2 s, for about half a paisa more a turn. An unsure decision is kept, and its `sure` says so. A call that stalls moves on to the next model of the tier (the gateway's ladder) instead of waiting out the tier's 45 s: past 1.2 s for the one key, whose app waits 2.5 s and has its answer within 2.1, and past 3 s in Talk. When no model answered in time the route says `do: null`, and the app's own word lists decide.
4. **Never stuck.** Down (after the gateway's own ladder of models), or under 0.45 with a text box in front: typed. No box: Ask, which can ask one question itself.
5. **Rules only raise the risk** (`askDecide/risk.ts`). Money and deleting are read from the words (`risk`), whatever the model said, so they are always confirmed: in about twenty languages (English, Hinglish, Hindi, Spanish, Portuguese, Italian, French, German, Dutch, Turkish, Indonesian, Swahili, Russian, Arabic, Bengali, Tamil, Korean, Chinese, Japanese), each word a stem at the start of a word, word edges by letters (`\p{L}`), not `\b`, which ends a word at ö or é.
6. **What it decided stands.** Rules used to change the answer after it was given: a messaging app's name with a word that sends became a send ("I hate it when people send long emails"), a word about money became a job ("I paid way too much for that coffee"), a word about a day became a bot's. They are gone. The role says it in one line instead: told to do, send, pay or delete something is never chat, and asked about it is an answer.
7. **A routine comes with its schedule.** For `routine` the same answer says how often (`repeat`, read by `routines/words.ts routineOf`), and it is kept with the decision for half a minute (`askDecide/kept.ts`), so the card for it asks no model again. A routine with no "how often" goes to a bot as an ordinary ask. The schedule words (`readRoutine`) are read only when the model gave none.
8. **A second reading.** Dictation is heard by two recognisers. Where they disagree, the one not chosen is kept a minute in memory (`pipeline/stt/otherReading.ts`, never from a private window), for the very clip it came from and no other words, and shown to the brain beside the first, so "audit for this pen" over a page of trousers is read as "these pants"; Ask is shown it too. The names on the screen also go to the recogniser (`stt/near.ts`, six at most): names only, never a word that mixes letters and digits past a model's few ("S24") nor a line that speaks of a password, a key or a code, because the recogniser is another company's.
9. **Cache.** The same words in the same place within 10 minutes: the answer from before. A decision for a private (incognito) window (`privateWindow`) is not cached, and not kept in the person's context (docs/context.md).

## On the computer
The one key asks this first (`desktop.route.decide`, on; apps from before it read `desktop.route.brain`, kept off, because they hold a whole dictation until the stop while they ask). A short dictation is decided at the stop, so its words appear this call's time later (about 0.6 s, never past 2.5). A long one is asked about at its first pause, while the person goes on talking: `write` with a text box in front pastes that stretch and every one after it as it comes, and nothing is asked at the stop (`desktop.route.brainEarly`; an app from before it holds everything to the stop). The app's word lists decide only for `do: null`, a late answer or none, and for words that never come here: its own window, a sensitive app's, a window it could not name.

`do: "send"` is also the person's yes to the send itself, in any language (`agent/risk.ts` `Scene.sends`, the desktop's `run/risk.js` twin): for those very words and nothing said after them. Without it, words the rules cannot read, or with a "don't" in them, ask first.

## Permissions
The setup card is answered once (read text, see the screen, send pictures). The computer sends its state as `grants`; the answer's `needs` is what this ask will use and `missing` what the card has not allowed. The computer asks for that one permission at the turn that needs it, and never for one already given.
