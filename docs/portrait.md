# The person's portrait

One portrait of a person, made from what they do in X0 Bot, so the answers fit them. It is theirs: nobody has one until they turn it on, and
they can read, fix and delete every line.

Code: `tulmi/src/portrait/`; routes `routes/bots/botsYouPortrait.ts`; the page `experience/bots/screens/you/portrait.ts` (You, Your space, Your
portrait; also from Settings); table `person_portrait` (migration 0152). Off unless `PERSON_PORTRAIT=true`.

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

Every line says how it is known: **said** (they said it), **seen** (counted), or **a guess**. A tap shows what it rests on.

## 2. What it is made from

| Source | What is read | Where |
|---|---|---|
| What they made and when | the kind and the hour of jobs, notes, pictures, to-dos and the rest of Activities; an allow-list, so a new kind is not counted until it is added | `count.ts` |
| Their own messages to their bots | their words, never the answers; the last 30 days, 400 at most | `sources.ts` |
| What they asked X0 to do itself | the last asks, but not one that was for somebody else | `sources.ts` |
| Keylessbord | when, and how many words. Never the words | `sources.ts` meter |
| Who they ask X0 to message | the name and the app | the context (docs/context.md) |
| Food, trips, lessons | their usual food order (food sites only), what they liked in Discover, the language they are learning; read live and kept nowhere here | `outside.ts` |

**Never read:** what they dictate into other apps; mail; Google or any other connected app; the Oracle's bot and any bot that counts steps or
sleep; what they buy anywhere but food; prices; the network signals (docs/trust.md: they are for keeping accounts safe, and stay in their own
tables).

## 3. How it is made

1. **Count.** Once a day, by code, with no model. Thirty days are kept as numbers a day, on the person's own clock.
2. **Understand.** Once a day, and only with eight new messages or more, a cheap model (role `portrait_read`) reads their messages beside the lines
   there are, and proposes: new lines, lines shown again, lines now wrong, and their tone. At most 150 paise, on the person's own meter, and not at
   all without their consent to AI or past their limit.
3. **Prove.** Code decides, not the model (`fold.ts`, `guard.ts`). A line with no evidence is dropped. A guess needs three messages from two
   days. A day adds eight lines at most and takes away four. A line they wrote is never changed. One they deleted is not made again.
4. **Fade.** A guess not shown again in 45 days goes; what they said themselves, in 180.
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
| Their bots | a `<portrait>` block of data in the message, only in the person's own chat. Never for somebody calling their bot through its API, and never in a test |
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
- **Delete a line:** gone, and not made again. **Delete it all:** the row starts again from that moment, and never looks back before it.
- **Clear what your bots know**, and **Delete my data**, clear it too. Both work while `PERSON_PORTRAIT` is off.

| Route | |
|---|---|
| `GET /v1/bots/you/portrait` | the page's data |
| `PUT /v1/bots/you/portrait/use` | `{ on }` |
| `POST /v1/bots/you/portrait/lines` | `{ part, text }`, a line of their own |
| `PUT`, `DELETE /v1/bots/you/portrait/lines/:id` | fix it, or take it out |
| `DELETE /v1/bots/you/portrait` | all of it |

## 7. Before it is switched on

1. Migration: `ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0152"`.
2. The owner agrees the policy's new words, and they go into 10.6 (`routes/site/policies/privacy.ts`).
3. The store answers are read again beside docs/store-privacy.md §2: nothing new leaves the phone, but what is kept is now also used to work out
   how someone works.
4. The comparison above is run and read.
5. `PERSON_PORTRAIT=true` in the server's `.env`, and a deploy.

### Draft for 10.6 (not live, for the owner to agree)

> **Your portrait, if you turn it on.** X0 Bot can work out how you work, so its answers fit you: what you do in it and when, which bots you use,
> what you come back to, how you decide and what you are after. It is off until you turn it on in You, Your space, Your portrait.
>
> It is made from what you do in X0 Bot over the last 30 days, what you tell your bots, when you use Keylessbord and how many words (never the
> words), who you ask X0 Bot to message, your usual food order, the trips you like and your lessons. Once a day our AI partners read what you told
> your bots to update it. It never uses what you dictate into other apps, your mail, or anything from Google or another app you connected. It never
> says anything about your health, religion, politics, sexuality or money, and never judges your mood, character or intelligence.
>
> Only you see it. Every line shows how it is known. You can fix or delete any line, delete all of it, or turn it off, and then no answer uses it.
> It is not used for ads and is not sold. It is deleted when you clear what your bots know, delete your data or delete your account.

### What people dictate: not built, and a separate decision

10.6 says today that X0 Bot never keeps "what you dictate into other apps". Nothing here reads it. If the owner wants the portrait to learn from
it, that sentence has to change first, with a switch of its own that is off, and the store answers with it. A draft to start from:

> **Learning from what you dictate, if you turn it on.** X0 Bot can also read what you dictate, once, to update your portrait. It keeps the line it
> learned, never your words. It skips password fields, private windows and sensitive apps (10.3). This is a separate switch, off until you turn it on.
