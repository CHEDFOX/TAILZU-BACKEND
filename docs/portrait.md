# The person's portrait

One portrait of a person, made from everything they have done in X0 Bot since they joined, so the answers fit them. It is theirs: nobody has one
until they turn it on, and they can read, fix and delete every line.

Code: `tulmi/src/portrait/`; routes `routes/bots/botsYouPortrait.ts`; the page `experience/bots/screens/you/portrait.ts` (You, Your space, Your
portrait; also from Settings); table `person_portrait` (migration 0155). Off unless `PERSON_PORTRAIT=true`.

## 1. What it says

Short lines, 120 characters at most, in six parts.

| Part | What | Example | From |
|---|---|---|---|
| Doing | what they make, the projects they return to | Building a salon website with its own bookings | counts, chats, their lessons |
| Energy | when they work, which days, where the work goes | Most active from 9 pm to 12 am | counts |
| Interacting | the bots they use, who they message, their usual order | Talks to Xode the most | counts, asks, food sites |
| Saying | what they come back to, how they like answers | Comes back often to how fast pages load | chats |
| Thinking | how they choose, plan, learn and check | Asks for two options, then picks at once | chats |
| Drivers | what they are after, what gets in their way | Wants the salon site live before March | chats, Discover |

Every line says how it is known: **said** (they said it), **seen** (counted), or **a guess**. A tap shows what it rests on. What was true of them
once and has not shown for a long while stands under **Before**.

## 2. What it is made from

All of it goes back to the day they joined, or to the last time they cleared what is known of them.

| Source | What is read | Where |
|---|---|---|
| What they made and when | the kind and the hour of jobs, notes, pictures, to-dos and the rest of Activities; an allow-list, so a new kind is not counted until it is added | `count.ts` |
| Their own messages to their bots | their words, never the answers; every one of them, a hundred at a time | `sources.ts` |
| What they asked X0 to do itself | the last asks, but not one that was for somebody else | `sources.ts` |
| Keylessbord | when, and how many words. Never the words | `sources.ts` meter |
| Who they ask X0 to message | the name and the app | the context (docs/context.md) |
| Food, trips, lessons | their usual food order (food sites only), what they liked in Discover, the language they are learning; read live and kept nowhere here | `outside.ts` |

**Never read:** what they dictate into other apps; mail; Google or any other connected app; the Oracle's bot and any bot that counts steps or
sleep; what they buy anywhere but food; prices; the network signals (docs/trust.md: they are for keeping accounts safe, and stay in their own
tables).

**Where it ends.** What X0 has let go of itself cannot be read back: what was asked of X0 outside the chats is kept there for about ninety days,
and Talk's look-ups go back a thousand messages. The first count takes the newest 1,000 of each kind of thing they made, 500 notes and 300 jobs.
From the first count on, the portrait's own numbers keep what is let go of later.

## 3. How it is made

1. **Count.** By code, with no model, on the person's own clock. The first time everything is counted. After that, once a day, the last thirty days
   are counted again, so what was deleted is gone from them; older days stand as numbers. The last ninety days are kept one by one and the months
   before them added up, so ten years fit in one small row. All of it counts, and newer counts for more: half as much for every half year of age.
2. **Understand.** A cheap model (role `portrait_read`) reads their messages beside the lines there are, and proposes: new lines, lines shown again,
   lines now wrong, and their tone. It starts with the newest hundred, then goes back a hundred at a time to the first thing they ever said, ten
   readings a day at most. Somebody with a thousand messages is read in one day, with ten thousand in ten; the page says how far back it is. After
   that it reads once a day what is new, when there are eight messages or more. Each reading may cost 200 paise as it is reckoned beforehand, and
   about a tenth of that at today's prices. It is on the person's own meter, and not done at all without their consent to AI or past their limit.
3. **Prove.** Code decides, not the model (`fold.ts`, `guard.ts`). A line with no evidence is dropped. A guess needs three messages from two
   days. A reading adds eight lines at most and takes away four, and one that looks back takes away none: old words never overturn new ones. A line
   they wrote is never changed. One they deleted is not made again, neither from the same messages nor in the same words from older ones.
4. **Before and now.** Nothing is thrown away for being old. What they said themselves is told as true of them before after half a year with
   nothing new to show it; a guess, after 45 days and as long again as it was shown for. An answer uses one only when it is asked about that very
   thing, and says it may have changed. Each part keeps its eight surest lines of now and eight of before.
5. **Shorten.** An answer gets only the lines that matter to it: six at most, 600 characters (`pick.ts`). A greeting gets none.

It starts when they open the page or something needs a line, behind the answer: nothing waits for it longer than 400 ms, and without it the
answer is as it was.

## 4. What it never says

- What is wrong with them, what they are like, how clever they are, a mood, a type. "Decides fast" is behaviour; "anxious" is a judgement.
- Health, religion, caste, politics, sexuality, money.
- Another person's business. A line may name who they message, nothing more.
- A secret, or an instruction to a bot.

The model is told this, and code checks every line whatever it was told. The words it checks for are English, so a line in any other script is
refused. A false alarm costs one line.

## 5. Where it is used

| Where | How |
|---|---|
| Ask's steps and Talk | "How they work" in the context, after what they said themselves; cut to two lines first when there is no room |
| Their bots | a `<portrait>` block of data in the message, only in the person's own chat. Never for somebody calling their bot through its API, never in a test, and never for a job a bot does by itself |
| Nudj | work that wants a clear head ("Write the pitch deck") is suggested in their best free hours; anything else as before |
| Keylessbord | how direct and how formal, and only when X0 writes a draft for someone who chose no tone and has no writing portrait yet. No other line, and never when it cleans up what they dictated |

The brain that decides what an ask means (`/v1/ask/decide`) does not get it: it needs who and which app, not how someone works.

**With it and without it.** Two answers to each of seven questions, for a made-up person, with the real models:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && docker compose exec -T backend node dist/tulmi/scripts/portrait-compare.js'
```

The reading itself has its fixtures in `evals/portrait_read.jsonl` (`npm run eval:prompts -- portrait_read`).

## 6. Kept and forgotten

One row a person, written with the service key only, deleted with the account. It is in their download.

- **Off:** nothing is updated and nothing is used. The lines stay until they delete them.
- **"Use what you've told your bots" off:** the same, whatever its own switch says.
- **Delete a line:** gone, and not made again. Its words are kept only as codes made with the server's key, to know them by if they come up again.
- **Delete it all:** the row is gone and the switch is off. Turned on again, it is made again from everything, as the page says before they do.
- **Clear what your bots know**, and **Delete my data**, clear it too, and nothing from before that moment is ever read for it again: also when they
  had no portrait then, or it was off, or they delete it later. So a row with that moment in it and nothing else may stand for somebody who has
  none. Both work while `PERSON_PORTRAIT` is off.

| Route | |
|---|---|
| `GET /v1/bots/you/portrait` | the page's data |
| `PUT /v1/bots/you/portrait/use` | `{ on }` |
| `POST /v1/bots/you/portrait/lines` | `{ part, text }`, a line of their own |
| `PUT`, `DELETE /v1/bots/you/portrait/lines/:id` | fix it, or take it out |
| `DELETE /v1/bots/you/portrait` | all of it |

## 7. Before it is switched on

1. Migration 0155 is on the database. The deploy that brings this in runs it; by hand it is
   `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0155"`.
2. The comparison above is run and read.
3. The store answers are read again beside docs/store-privacy.md §2: nothing new leaves the phone, but what is kept is now also used to work out
   how someone works.
4. `PERSON_PORTRAIT=true` in the server's `.env`, and a deploy.

The privacy policy is not changed for it, by the owner's decision. What is read, by whom, and what stays out is said on the page itself, before the
one button that turns it on.

### What people dictate: not built, and a separate decision

The policy says today (10.6) that X0 Bot never keeps "what you dictate into other apps". Nothing here reads it. Learning from it would need that
sentence changed first, and a switch of its own that is off.
