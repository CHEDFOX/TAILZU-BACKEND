# The Oracle: a bot that reads your sky

The Oracle is a built-in bot that answers what a person asks about their life (love, work, money, health, timing, a choice in front of them) by
reading their birth chart and the world's divination traditions. Its engine is **Plutto's oracle**, copied into this repository and run as a service
of its own (`oracle-worker/`). The Bots app shows it as a chat and nothing in its way.

* [1. How a question is answered](#1-how-a-question-is-answered)
* [2. Birth details](#2-birth-details)
* [3. The page and the looks](#3-the-page-and-the-looks)
* [4. The models, and when one is down](#4-the-models-and-when-one-is-down)
* [5. Money](#5-money)
* [6. Privacy](#6-privacy)
* [7. Configuration and deploy](#7-configuration-and-deploy)
* [8. Keeping the engine in step with Plutto](#8-keeping-the-engine-in-step-with-plutto)
* [9. Tests](#9-tests)

## 1. How a question is answered

```
the person ──> Bots app chat ──> runBot (bots/run.ts) ──> runOracle (oracle/run.ts) ──signed──> oracle-worker /v1/answer
                                                                                                   │
                         words stream back as they are written <───────────────────────────────────┘
```

1. **The X0 Bot server** (`tulmi/src/oracle/run.ts`) takes the Oracle's turns; every other bot runs the usual tool loop. It sends the message, the
   last turns (from the bot's thread, as for any bot), the person's sky (when and where they were born) and the route their last question took.
2. **The worker** (`oracle-worker/server/answer.py`) runs Plutto's pipeline once:
   * **the router** finds the subsystems that answer the question (about 300: Vedic's marriage chart, KP's event promise, a Western solar return,
     the Mayan day-sign...) by meaning, then one small model call picks the exact ones. No list of topics anywhere: a question nobody foresaw still
     lands near what can answer it;
   * **the engines** compute them from the birth details; **the council** weighs how sure to sound;
   * **the reply** is written in the Oracle's voice: plain words, no technical terms unless asked, dates only where the data gives them, every hard
     thing with what eases it, and sometimes a follow-up hook when it is psychologically alive.
3. **The words stream back** to the chat as they are written; then the route is kept (`oracle_people.last_route`) so a follow-up on the same subject
   ("and next March?") is read the same way.

In the model test (nine deep questions), the engine's part took 3.5 to 8.6 seconds, the first words came 6 to 21 seconds after the question (about
14 typically), and whole answers took 13 to 27 seconds.

A draw asked for in the chat ("pull a tarot card") is laid by the worker, seeded, and read as the heart of the answer; the cards come back in the
answer's notes.

### The moment, and the shells

Two things the worker adds to a turn on its own (`oracle-worker/server/moment.py`, X0's, not Plutto's: `app/` is overwritten by a sync):

* **The moment.** A question that wants a yes or a no ("Will I get the Pune job?", "kya mujhe naukri milegi?", "क्या मुझे नौकरी मिलेगी?") is also read
  from the chart of the minute it was asked, at their place (Prashna, through Plutto's own `build_prashna`). The verdict goes to the top of what the
  reply reads, so the answer leads with yes, no or not yet; the birth chart deepens it, and if the two disagree the reply says so. A when/what/why
  question is not a yes-or-no question, and neither is a request made of Chamen ("can you read my chart?"). The note under the answer: "Read from
  the minute you asked, 10:42 am." (their clock; India's when the device sent no offset). Plutto's router reaches Prashna only when a birth chart
  cannot settle a question, so for someone whose chart is known it never did.
* **The shells.** "Throw the shells" (cowries, kauri, कौड़ी) throws sixteen cowries (Mérìndínlógún), seeded by the conversation, the question and the
  minute, so a retried message gets the same throw. The number mouth up names one of sixteen odù, read with Plutto's own lines (`talks_back.py`
  `ODU`) and handed to the reply as the heart of the answer. The note: "Thrown for you: 9 of 16 shells mouth up (Osa)." The answer also carries
  the sixteen as they fell (`shells`), for a chat that wants to draw them.

### One system, by name

"/vedic will I move this year?" reads through Vedic astrology alone; "/bazi", "/kabbalah", "/tarot", "/shells" the same for theirs
(`src/oracle/systems.ts` on X0, `oracle-worker/server/systems.py` on the worker).

* **The bar.** On a build that draws the "/" field (MentionField with MentionCommands), typing "/" in Chamen's bar (its page and its chat) lists
  the ones people reach for, each with a line: vedic, bazi, western, kp, kabbalah, numerology, tarot, iching, runes, shells, humandesign, mayan,
  places. Picking one puts "/name " in the words. Any older build keeps the plain box, where typing "/vedic …" does the same. More can be typed than
  are listed (/saju, /tibetan, /ziwei, /lenormand, /qimen, …).
* **The name forgives.** Its own spelling, its other names (/jyotish, /chinese, /cards), the same letters in another order (/kalabbah), or up to
  two letters off (one for a short name). Only one nearest match is taken. The names chat keeps (/help, /new, …) are never a system.
* **What it does.** The question goes without its /name, with `system` (the worker's id). A tradition the engine reads (bphs, kp, western,
  chinese, mandala) runs Plutto's own single-tradition pipeline, which searches and picks inside it. A whole system (kabbalah, numerology, …)
  or a draw is Plutto's router asked with it named, so it is shortlisted and kept to. A draw the router did not lay is laid by the worker. The
  shells are X0's throw. The reply reads THE SYSTEM at the top: only this one, in its own terms. A named system gets no Prashna moment and does
  not reuse the last route. The note: "Read only through Vedic astrology." (a draw has its own note, of what fell).
* **Nothing after it.** "/tarot" alone asks "What do I most need to hear right now?"; a chart system "What do you see for me right now?".
* **A /name it does not know** gets the list back, before anything is asked or charged. The worker refuses an unknown id too (400).

### Suggestions and reels

Under Chamen's last answer, up to three things to open next ("Go deeper"), each a **reel**: a reading of that one thing, written for the person,
page by page (`oracle-worker/server/reels.py`, `src/oracle/reels.ts`, `screens/bots/oracleReel.ts`).

* **One loop, every system.** The worker's catalog is one pass over the subsystem index: every engine subsystem (Vedic, KP, Western, BaZi,
  astrocartography), each of the twelve houses, every whole system (Kabbalah, Mayan, Qi Men, …) and each of its methods (Kabbalah's path letter,
  sephirah, world), every draw and the shells: about 500. Nothing is listed by hand; a system added to the registry is a suggestion and a reel.
  Left out: readings of two charts (synastry, compatibility), and the body readings and practices (a palm, a face, tea leaves, a pendulum), which
  read something no birth chart holds.
* **From the system asked.** After "/vedic …" the suggestions are Vedic's only; after "/kabbalah" Kabbalah's methods; after "/tarot" the other
  draws. With no system, they come from the systems the answer was read from (no one system takes every place, and one house at most). Nearest in
  meaning to the question (the router's own shortlist), or by its words when there is no meaning search; never what the answer already used;
  never "your lifespan" or "the poverty combinations" unasked. No model is asked: suggestions are free.
* **Paid, and of its time.** A reel is written by the chat model from the item computed from their chart (the engine section, the system's deep
  profile, or the draw laid now) and today's sky against it: a cover and five pages, in their app language. It costs what the model charged (about
  a rupee), from Chamen's day budget (₹50 a day: a cap on what Chamen may spend, not money taken from them), and is written down in their
  activity like an answer. Nothing is written until they tap "Write my reading". No price is shown, as none is on a chat answer.
  It is kept: opening it again is free until it stops holding (a moment, a throw or a draw an hour; anything else the end of their day), then a
  new one is written and paid for. Kept per chart: Mom's tarot is not theirs.
* **The list.** "Go deeper" is one quiet card of up to three rows: the name, what it reads in grey, a chevron, hairlines between. When all
  three are from one system it is named once, over the card ("Go deeper · Vedic (BPHS)"); otherwise each row says its own.
* **The screen: a vertical reel, like Plutto's.** On a phone with the gesture and motion blocks that said how tall its window is
  (`ctx.viewport`, from `capabilities.device`): full screen and dark, each page one screen tall. A drag on y follows the finger; a flick or a
  drag past half a screen moves exactly one page, on a spring, as Plutto's paging does, with a tick on every landing; the neighbouring pages
  shrink to 0.92 and fade to 0.4 (Plutto's numbers); dots down the right light the page in view. Built from the existing blocks: every page
  carries the same drag on the same value (the whole run, so its progress reads alike), whose snaps are only itself and its neighbours, so no
  flick lands two pages on; the drag's progress (1 at the cover, 0 at the last page) drives the column's translateY, each page's scale and
  opacity, and the dots. No scroll view round it, so nothing fights the drag. A reel of more than 11 pages (the device's 12 gestures a
  screen) would get the one-at-a-time view; the worker writes at most 8.
  The window and older phones get the pages one at a time (`reel.at`, an eq condition per page), bars at the top, Back and Next. Either way the
  last page offers "Ask Chamen with /vedic" (the item's system).
* **Routes.** `GET /v1/oracle/suggestions`, `GET /v1/oracle/reel?item=&tz=` (reads, never writes), `POST /v1/oracle/reel` (writes and charges).
  Worker: `POST /v1/catalog`, `POST /v1/reel`; `/v1/answer` returns `suggestions`. Migration 0127: `oracle_people.suggest`, `oracle_reels`.

### Today

The top of Chamen's page, once their chart is whole: the day's line for them, a dial of the day with the hour to leave alone cut out of it, and
"How do you know?" behind a tap. It is Plutto Home's first two things (`talks_back.py`: `_knock` and the dead hour), as data, drawn X0's way.

```
Chamen's page ──> GET /v1/oracle/today (routes/bots/oracle.ts) ──signed──> oracle-worker POST /v1/today (server/today.py)
```

* **The line**: two or three short sentences from the day (its lunar day, the Moon's star, the weekday) and their chart (their Moon's star and
  room, their running period). One call on the fast chain with Plutto's prompt; a line that names anything technical or invents something about
  their day ("that message", "yesterday") is refused by Plutto's guard words, and the written line for the lunar day stands in. A model helps; it
  is never needed.
* **The hour**: Rahu kalam on the real sunrise and sunset at their place (the engine's `get_muhurta`), said "Leave 1:51–3:14 pm alone".
* **How do you know?**: what it was read from, the only place a technical word appears. Opens on the phone with no round trip.
* Once there is a conversation, the card folds to one line (a small dial and "Leave 1:51–3:14 pm alone") so the chat comes first; a tap opens
  the line and "How do you know?" under it, with no round trip.
* Always their OWN day, whoever is picked to read for; in their app language (English for "auto"). Kept per person and day in the worker and for
  30 minutes on the server. While their chart isn't whole, or when the worker can't answer, the page simply draws without it.

The first questions under it change with the day: one open question, one yes-or-no question (so the moment is found), "Tell me something I
don't want to hear", and the shells one day, a tarot card the next.

**"Ask any bot"** (`bots/door.ts`) sends a question to the Oracle when it asks for a reading in so many words, with no model asked: a kundli, a
horoscope, tarot, "when will I get married?", "meri shaadi kab hogi", "मेरी कुंडली" (the `oracle` line in `HINTS`), or names it ("ask the oracle").
Its purpose is in everyday words (life, love, work, a chart), so those are not counted for it (`NAME_ONLY`): a love letter stays Keybot's and a chart
of expenses is not a reading. Words that are also names or amounts (Rashi, Dasha, राशि as a sum) never count alone. Between two bots, the tiny tier
decides, as for any bot.

## 2. Birth details, and the cards that ask for them

The Oracle needs the date, the time and the place of birth — **all three**, since none of them can be guessed at — and reads better with the person's name and gender. They come two ways:

* **The cards** (`experience/bots/screens/bots/oracleCards.ts`), the first time someone opens the Oracle: one card over its page, the way the
  microphone and keyboard card and the About you card ask (a BotCard overlay, the page blurred behind it), with the day's character on its stage.
  One step after another, each kept as soon as it is answered, so leaving halfway loses nothing:
  1. **When**: the date and the time, both asked for (`PUT /v1/oracle/sky { date, time }`; the route still takes a sky without a time, for the ones saved before this and for an older build). The cards cannot be put off: there is no reading
     without a chart. Only Change's cards, with a sky already kept, have a Cancel.
  2. **Where**: the town or city, with suggestions as they type (`GET /v1/oracle/places`); a tap keeps one (`PUT { placeId, place, session }`),
     Keep finds what they typed (`PUT { place }`). With `GOOGLE_PLACES_API_KEY` the suggestions are Google's (`oracle/places.ts`: the Places API
     Plutto uses, autocomplete then details, towns and cities only, one session per card so a search and its pick are billed together). Without
     it, or when Google refuses, the server's own: the cities table, then `PLACES_GEOCODER`. The app shows no list from state, so the
     suggestions are five rows, each shown while the search's answer has one.
  3. **You**: their name and gender, only when the app does not have them (the About you card's read, `GET /v1/bots/first-run/about`, and its
     write, `PUT /v1/profile`, so every bot has them; a name guessed from the email does not count as theirs). Signed in with Apple, the name is
     never required (App Review 4).
  Then "Ask away", the character's happy moment, and the page with the sky's line. **Change** on that line opens the cards again, filled in.
  A build without the living card gets the same steps in a plain card at the top of the page.
* **The chat**: "13 July 1994, 9:30 am, Mumbai" or "13/07/1994 subah 9 baje Delhi" in a message is read, kept, and said back in the notes.

Both are read by the same rules (`oracle/birth.ts`, no model). A date is day before month (05/07/1994 is the 5th of July) unless the first number
cannot be a month. **A sky with no time is not read at all** (`birth.ts isComplete`): the worker takes an hour and a minute and
nothing that says they were guessed at, so a sky without a time could only be sent as noon — a chart whose ascendant and houses are
confidently wrong, built on an hour nobody gave. `timeKnown: false` survives on a draft and on the skies saved before the time was
asked for; those are not read until the time is given, and the cards ask for it alone, keeping the place. A sky is read only once it is whole
(the cards keep the when first). The name and gender go to the engine with the birth details: several of its systems read a woman's chart as a
man's without the gender ("Other" is not sent: the engine reads only male and female).

**No reading without a chart.** Until the sky is whole the Oracle's page has no ask bar, and wherever else a question reaches it ("Ask any bot",
@oracle, Ask's list of bots) the turn refuses before anything is asked (`oracle/run.ts`): the engine is not called, nothing is charged, and the
answer says what is missing (the birth details, the town, or a place not found) and sends them to the cards. Ask's answer from the Oracle has
"Open the Oracle".

## 2a. People, and charts shared with you

Chamen reads for more than the person themselves (`src/oracle/people.ts`, `routes/bots/oracle.ts` `/v1/oracle/people`, migration 0119).

- **One chat.** Picking someone does not open another conversation: each question is read against whoever is picked when it is asked
  (`readFor`). The pick, the people added (up to 20) and the person's own Chamen-only gender live on their `oracle_people` row.
- **The stage.** A circle at its top left shows who it reads for; a tap opens the people card: **Yours** (themselves, with the gender Chamen
  reads their chart with, switchable there only; the people they added, each with Share and Take out; Add someone) and **Shared with you**.
  The + at its top right adds someone: who it is (a name, and a gender with none picked), when they were born (the wheels), where. Before
  the first question the stage says "Ask Chamen anything"; once they have asked, those words go and the card is shorter.
- **Shared, not shown.** A chart (their own, or someone they added) can be shared into any space they are in, a one-to-one pair included
  (`oracle_shares`). Its members can pick it and ask about it; the server reads it for them, so they see a name and the readings, never the
  date, the time or the place. Membership is checked on the page and on every question: leaving the space, or the owner taking the share
  back, ends it at once (the pick falls back to their own chart).
- **Gender.** Their own first chart starts with the profile's gender already picked; switched in Chamen it is Chamen's alone, and the
  profile is left as it is. Someone added later has none picked.
- **The wheels.** Birth dates and times are picked, never typed: the day, the month and the year side by side, each a column to scroll
  and tap, then the hour, the minute and am/pm. Server-drawn (a Scroll box of pressable rows), so every build has them; the parts go to
  the server as they are (`birth.ts whenFromParts`), and 31 February is refused in words.

## 3. The page and the looks

`experience/bots/screens/bots/oraclePage.ts`: the Oracle's bot page and its chat are one page.

* **The head**: back, the Oracle, its line, and (once there are turns) the day's character, small.
* **The sky**: the birth-details card until they are kept; then one quiet line ("13 July 1994, 9:30 am, Mumbai") with Change.
* **The row**: the stage is the first card of a row, and Today the second (section 1, "Today"); more cards join it the same way (Coming,
  Receipts...), so the page never grows past one row and the chat. On a phone the row scrolls sideways, each card 300 pt wide so the next
  shows at the edge; in the window they sit side by side; a phone build without sideways scrolling (`ScrollX`) gets them one under the other.
* **The nudge**: as the page opens, the row leans left far enough to show the next card and springs back, so it reads as "there is more
  this way". Pure spring, from two of them on two nested boxes (`NUDGE` in oraclePage.ts): the outer springs to -160 quickly (k 120,
  critically damped), the inner to +160 slowly (k 35, damping 0.8). Their sum starts and ends at rest: it leans about 44 pt by 0.21 s,
  eases back, passes rest by about 2 pt and settles by 1.2 s. It is vocabulary-2 motion, so it is sent only to a phone that has the motion
  block (the screen then says it needs it); Reduce Motion folds it to nothing on the device. Everyone else gets the same row, still.
* **The chat**: the turns. Before the first, the day's character big on a stage of his own, and four first questions once the sky is kept. One
  character is on the page, never two: the stage and the head share his life (`page.oracle`), so the first answer moves him up into the head. A build
  that cannot draw him gets the plain empty state. The bots' own ask bar.

**The characters** are data in `shared/bots/looks.json` (catalog v2): **the Wanderer** (undyed camel wool, a soft-peaked hood, a staff with a
lantern) and **the Seer** (midnight cloth, a cowl and a cape, a crystal and cards), with no symbols on either, and their small stories as moments
(`w.lookup`, `w.wave`, `w.rain`, `w.walk`, `w.light`, `w.spyglass`, `w.campfire`; `s.wrap`, `s.bow`, `s.sweep`, `s.crystal`, `s.tarot`,
`s.book`). One wears the day (the Wanderer on one day, the Seer on the next), on the page, for builds that play looks (`BotMoments`). The Oracle is
the `custom` kind with an avatar of its own, so no app update is needed: phones fetch the catalog (v2) when the bootstrap names it; the starter copy
inside each app is refreshed at its next release.

**Home.** Home's grid draws the first three bots (Xode, Keylessbord, Plan Ease) and then the Oracle and the mail bot wherever they are set up
(`shell/home.ts homeShown`), on the phone and in the window; the Oracle's tile wears the day's character and plays his small story once
(`oracleTileLook`). Every other bot is a chip under the grid on the phone ("More bots"), and the window lists every bot in its sidebar. It is also
reached from Ask's list of bots, from "Ask any bot" and by its name. Handing the tile from one character to the other on the same visit (one walks off, the other peeks in and
enters) needs a tile that holds two avatars: an app update, for later.

## 4. The models, and when one is down

The worker runs with `ORACLE_PROFILE=bot` (Plutto's `app/core/config.py` PROFILES):

| Role | Chain, best first |
| --- | --- |
| the reply | `anthropic/claude-sonnet-5.5@low`, `google/gemini-3.8-flash@low`, `openai:gpt-6.1-sol@low` |
| the router, the planner, the council | `anthropic/claude-haiku-5.5`, `openai:gpt-6-luna`, `google/gemini-3.1-flash-lite` |

They were chosen by a live test (Plutto's `scripts/compare_reply_models.py`): nine deep questions through the real pipeline, graded blind by two
judges from other labs. A Sonnet setup came first in 16 of 18 gradings; at low thinking it kept its quality, its first word came sooner, and no reply
was cut off by its own thinking.

A model that fails hands the same request to the next one; a model that then fails a one-word check is skipped for ten minutes, and the conversation
it failed in keeps the model that took over (`app/core/llm.py`). `openai:` calls OpenAI directly with `OPENAI_API_KEY`: the spare that still answers
when OpenRouter itself is down or out of credit. When every model fails, the chat says the Oracle can't be reached and nothing is made up. Any chain
can be changed with `LLM_CHAIN_CHAT`, `LLM_CHAIN_DEEP` and `LLM_CHAIN_FAST` in the worker's environment.

## 5. Money

One answer is 2 to 4.5 US cents (about 3 typically, in the model test): the reply's own cost, which OpenRouter reports, and a fixed allowance for
the small calls before it. The worker
reports it in dollars and the server turns it into paise at the server's rate (`code/brain/money.ts`). The Oracle's budgets: 600 paise a request, 5,000
a day. A request whose cap cannot cover one answer (250 paise) is refused before anything is asked (402), with a sentence a person can read.

## 6. Privacy

* The worker is told who is asking only as a hash (`oracle:<sha256 of the id>`), enough to keep one model for one person's conversation.
* The birth details and the last route are in `oracle_people` (migration 0078): the person's own row, owner-only, deleted with the account and with
  "delete my data". The memory twin is used when there is no Supabase.
* Nothing a person asks is logged by the server or the worker (no access log, errors by their kind only). The worker writes nothing that outlives
  it: its scratch is in `/tmp`, gone with the container.
* What a person asks goes to the model providers, as any bot's message does.

## 7. Configuration and deploy

| Where | Key | |
| --- | --- | --- |
| `tulmi/.env` | `ORACLE_WORKER_URL` | `http://oracle-worker:8000`; with the secret, the Oracle is among the bots (`deploy/oracle-up.sh` sets it) |
| `tulmi/.env` | `ORACLE_WORKER_SECRET` | **secret**, signs every call (`deploy/oracle-up.sh` makes it) |
| `tulmi/.env` | `OPENROUTER_API_KEY`, `OPENAI_API_KEY` | **secrets** the server already has: the models; OpenAI for the search by meaning (without it, each question shows the model the whole list) |
| `tulmi/.env` | `GOOGLE_PLACES_API_KEY` | **secret**, optional: the birthplace card's suggestions from Google (the Places API Plutto uses; Plutto's key works). Read by the server, not the worker |
| compose | `ORACLE_WORKER_CONCURRENCY`, `ORACLE_WORKER_MEMORY`, `ORACLE_WORKER_CPUS` | answers at once (8), memory (1g), CPUs (1) |

One env file, `tulmi/.env`: the worker reads it as the backend does (the engine is the owner's own Plutto). It drops the database, Supabase,
payment and push names before the engine is loaded (`server/config.py`), so Plutto's memory store keeps its files in `/tmp` and never creates its
tables in the server's database; the only other names the two share are `HOST` and `PORT`, which the worker never uses (it starts on its own
port). `deploy/oracle-up.sh` switches it on once; after that `./deploy/ship.sh` rebuilds and restarts it with the backend and checks that it
answers, so a change to it, or a key changed in `tulmi/.env`, reaches it at the next deploy. `GET /healthz` says whether the model keys arrived
(`"models"`, `"meaning"`), never what they are.

Deploy steps are in DEPLOY.md ("The Oracle"): `./deploy/oracle-up.sh && ./deploy/ship.sh` (migration 0078 runs on deploy). `BOTS` must be on. Without `ORACLE_WORKER_URL` and `ORACLE_WORKER_SECRET` the Oracle is not listed and
`/v1/oracle/*` answers 404 `oracle_off`.

**Licence.** The engine computes the planets with the Swiss Ephemeris (`pyswisseph`), which is AGPL-3.0 unless the Swiss Ephemeris Professional
Licence is bought from Astrodienst. Under AGPL-3.0 the worker's source must be offered to the people who use the Oracle. Plutto runs on the same terms.
THIRD_PARTY_NOTICES.md has the line.

## 8. Keeping the engine in step with Plutto

`oracle-worker/app/` is Plutto's own code, byte for byte, under the same package name, so no import is rewritten: every module the pipeline and its
reply can reach (about 340, 4 MB), and the ephemeris. To bring in Plutto's newer oracle:

```
python3 oracle-worker/sync_plutto.py <path to Plutto-Backend>
cd oracle-worker && python -m pytest -q
```

The reply's layout and language rule live in `oracle-worker/server/reply.py`, copied from Plutto's chat (which is the app's HTTP layer, not part of
the engine): a change to how Plutto's chat replies belongs there too.

## 9. Tests

* `tulmi/tests/oracle-birth.test.ts`: the ways people write a date, a time and a place; Hinglish times; nothing made up.
* `tulmi/tests/oracle-worker.test.ts`: signed the media worker's way, streamed, failures said in words; the shells and the moment handed on;
  today signed, its hour kept only when it reads as one.
* `tulmi/tests/oracle-run.test.ts`: listed only where set up; birth details kept from the chat; nothing read, asked or charged without a whole sky;
  name and gender sent with it; the route sent back; the person never named to the worker; the money; down and not configured; "Ask any bot" sends a reading there, and a name, an amount or a plain plan elsewhere.
* `tulmi/tests/oracle-routes.test.ts`: the cards over HTTP: whole or in parts (the when, then the place), suggestions, what is missing in words;
  today: nothing until the chart is whole, kept 30 minutes, null when the worker can't answer.
* `tulmi/tests/oracle-page.test.ts`: the cards (when, where with five suggestion rows, name and gender only when owed; what is kept is passed;
  no putting them off, Cancel only in Change's; the plain card) and the page (no ask bar until the sky is kept; one character, big on his stage,
  then small in the head; the Wanderer one day and the Seer the next; "Open the Oracle" on Ask's answer; today's card, its hour in 12-hour words,
  "How do you know?" closed until tapped; the first questions changing with the day; the row on a phone, in the window and on an older
  phone; the nudge's two springs, stepped like the device's, and the nudged screen passing the publish gate).
* `tulmi/tests/oracle-systems.test.ts` and the "one system, by name" tests in `oracle-run` and `oracle-page`: the forgiving name (/kalabbah,
  /numerlogy, /human-design), only at the start, never a name chat keeps; the question sent without it, with the system; a draw's own question
  when none was typed; an unknown name answered free; the bar's "/" list on a build that draws it, the plain box elsewhere.
* `tulmi/tests/oracle-reels.test.ts`, and the reels and suggestions tests in `oracle-worker`, `oracle-routes`, `oracle-run` and `oracle-page`:
  nothing written or charged until asked; written, charged to Chamen's day, written down and kept; free while it holds, written afresh after (an
  hour, or the end of their day on their clock); per chart; the budget and a failure charging nothing; the screen's pages under its own state;
  the chips under the last answer for the chart picked now.
* `tulmi/tests/oracle-places.test.ts`: Google's suggestions and the picked place in one session, the server's own when Google refuses or there is
  no key, and neither the key nor anything typed in a log line.
* `oracle-worker/tests/test_moment.py`: yes-or-no questions told apart (English, Hinglish, Hindi) from open ones and requests; the throw
  (sixteen, the same seed the same, the odù by the number up); the moment and the throw at the top of what the reply reads; today's line passing or
  refused by the guard, the written line when no model answers, kept for the day.
* `oracle-worker/tests/test_reels.py`: the catalog is every system, subsystem and method once (but two-chart, body and practice readings);
  suggestions from the system asked, else from the answer's; never what was used, never frightening; each kind computed from a chart; the reel
  endpoint and its cost.
* `oracle-worker/tests/`: the signature (the media worker's vector), the answer streamed with the pipeline and the model stood in for, a failure,
  and the server's database and payment keys never reaching the engine; one system by name (a lens through its own pipeline, a whole system
  and a draw named to the router, a draw laid when the router laid another, the shells by name, an unknown id refused).

**Needs a live check**: the worker built and running on the VPS with the real keys; an answer from the real models; the card and the chat on a
phone; the characters drawn by a build that plays looks.
