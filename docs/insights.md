# What the server tells the team about itself

The team's dashboard (Xooteq Mail, "App insights") shows every pipeline of X0 Bot with the models behind each step, which models are
failing and how, and what each costs. The server writes two things into the database for it:

| What | Table | In one line |
| --- | --- | --- |
| **The map** | `insight_manifest` | every pipeline as a short row of steps, and the models behind each step as this server is set up right now |
| **The call log** | `insight_calls` | how every try at a model ended, counted by day, door, purpose, model and outcome |

**No person, no word, no error message.** Neither table holds a user id, anything that was sent or answered, or the text of an error.
A failure is its outcome and the provider's status number. An error may be *read* to tell a model that is gone from one that is busy,
and nothing of it is kept. So an account's deletion has nothing to take from them.

The code is `tulmi/src/insights/`:

| file | what it is |
| --- | --- |
| `types.ts` | the shapes: `Manifest`, `Area`, `Pipeline`, `Step`, `Slot`, and the call log's `Door`, `Outcome`, `CallNote`, `CallDay`. The dashboard keeps a copy; change both together, and only by adding |
| `pipelines.ts` | the map, kept by hand: areas, their pipelines, each pipeline's steps. Data only |
| `slots.ts` | every place a model is named, turned into the models behind it from the settings |
| `manifest.ts` | `buildManifest()`: the map with its slots filled in, and the few numbers the dashboard needs to read the rest of the database |
| `calls.ts` | the call log: `noteCall`, the counting, the writing, the sweep |
| `publish.ts` | `startInsights()`: writes the map and starts the call log (the `INSIGHTS` switch, `server.ts`) |

## The map

* **An area** is a part of the product: Keyboard, Ask, Talk and Xobe, Your bots, Nudj, Xode, Cinema, and so on.
* **A pipeline** is one thing the product does, as a row of two to seven steps: "Dictation", "A bot's turn", "A film".
* **A step** says in one plain sentence what goes in and what comes out. It names the **slots** its calls can go to and the
  **purposes** those calls carry, which is how the dashboard puts live use and failures on the right step. A step no model takes part
  in is "rules" and has no slots; there are few, kept only where a row would not read without them.
* **A slot** is a place a model is named: a brain tier (`tier:cheap`), the writer, Ask's ladders, a speech engine, cinema's lists, a
  worker's chain. It holds the models in order and how they are used: a **ladder** (tried in order), a **pool** (one is picked) or
  **together** (all hear the same thing).

**The models are filled in from the running configuration.** `slots.ts` reads the same settings the code reads (`CODE_MODEL_TIERS`,
`CLEANUP_MODEL`, `AGENT_MODEL`, `STT_PROVIDER` and the rest) and builds each ladder the way its own code builds it. A slot says whether
it is as the code ships (`default`) or a setting on the server changed it (`setting`). Which provider keys are in place is read; a key
never is.

**The two workers' chains are their shipped defaults.** Sribbu (mail) and Chamen (the oracle) run in their own processes with their own
settings, which this server cannot read. Their slots show what the workers ship with and are marked `shipped`.

**Where and how often.** One row of `insight_manifest` (app `x0`), written 20 seconds after boot and every six hours. A setting changes
with a restart, so the row is never older than the server; its `at_ms` also tells the dashboard the server was up then. A map that
could not be built or written is one line of the log and the next try in six hours.

**The script.** `tulmi/scripts/insights-map.ts` prints the map as JSON and calls nothing:

```
cd tulmi
npx tsx scripts/insights-map.ts                 # this machine's settings, as the server would publish it
npx tsx scripts/insights-map.ts --shipped       # the code's own defaults, whatever is set here
npx tsx scripts/insights-map.ts --count         # how big it is
```

**The dashboard ships a copy made with it**, so its Pipelines and Models pages have something to show before a server has published
its own. Write that copy again after a change to `pipelines.ts`, to a default model or to one of cinema's lists, with both repositories
side by side:

```
cd tulmi && npx tsx scripts/insights-map.ts --shipped --out ../../Xooteq-Mail/dashboard/server/insights/map.shipped.json
```

`--shipped --check <file>` says whether a copy is still the map (exit 1 when it is not). The shipped map carries no time, so writing
it twice gives the same file.

## Keeping the map when you add a model call

1. **Give its purpose a step** in `insights/pipelines.ts`: on the step it belongs to, or a new step, or a new pipeline. Name the slot
   it goes to (the tier, or the setting's slot).
2. **`tests/insights-map.test.ts` checks it.** It reads the code for the purposes written beside a call (`purpose: "…"`) and fails on one
   that is on no step, and on a purpose of the map that nothing sends any more. One handed on as a plain argument it cannot see.
3. **A new setting that names a model gets a slot** in `insights/slots.ts`: its id in `SLOT_IDS`, the setting in `ModelSettings`,
   `SHIPPED_MODELS` and `modelSettings()`, and its line in `resolveSlots()`. The defaults repeated there are
   `config.ts`'s, and each ladder is the code's that builds it: change both.
4. **Write the dashboard's copy again** (the command above).

A row has to stay readable by someone who never saw the code: step names of two or three plain words, one sentence each, no
addresses, no file names, no model names. The test holds that too.

## The call log

A **door** is one way a call goes to a model. Each door says how each try went (`noteCall`), and the log adds it up.

| Door | Where | Purposes |
| --- | --- | --- |
| `brain` | `code/brain/gateway.ts` callModel: Xode, the bots, Talk, the front door, cinema's planning and the rest | the call's own (`talk.reply`, `bot.run`, `agent.work`) |
| `ask` | `agent/llm.ts` planStream: Ask on the desktop and the phone | `ask` |
| `writer` | `pipeline/writing/model.ts` complete: Keylessbord's writing, the meeting brain, the brief | `keybot` unless the caller says: `meet.answer`, `meet.notes`, `meet.brief`, `rooms.answer` |
| `reader` | any other answer priced by `usage/cost.ts` openRouterUsd: notes, Nudj's reading | `notes`, `plan:capture`, `plan:glance`, `plan:draft`, `plan:judge` |
| `speech` | `pipeline/stt.ts` (a recording heard, one note an engine) and `pipeline/tts.ts` (read aloud) | `stt`, `tts` |
| `media` | `cinema/openrouter.ts`: a picture, a take, music and sound | `cinema.image`, `cinema.video`, `cinema.sound` |

| Outcome | What happened |
| --- | --- |
| `ok` | it answered |
| `failed` | the provider refused or broke; `status` says how (429, 500, 400) |
| `timeout` | it did not answer in time |
| `empty` | it answered with nothing |
| `gone` | the provider says the model is not there any more (a 404, or its words for retired, renamed, nobody serves it) |
| `invalid` | it answered, and not in the shape asked for, twice |
| `stopped` | the person stopped it |
| `skipped` | it was not asked at all: its breaker was open |

**One row** of `insight_calls` is one UTC day, door, purpose, model, outcome and status (0 when there is none), with:

| column | what it counts |
| --- | --- |
| `calls` | tries that ended this way |
| `fallbacks` | how many of them were not the first choice for their call |
| `tokens_in`, `tokens_out` | their tokens |
| `usd` | what the provider said they cost, US dollars |
| `ms_total` | their milliseconds, added up |
| `last_ms` | when the latest of them ended |

**Exactly one note per try.** A model asked three times on one call (a retry, a larger allowance) is three notes; a ladder that tried
three models is three notes, the second and third as fallbacks. A door that notes its own tries tells `openRouterUsd` so (`noted`), and
the answer is not counted a second time there.

**Never on the call's time.** `noteCall` is a few additions in memory and cannot throw. The counts are **written every 15 seconds**
and at stop, as one batch through the function `insight_calls_add(rows jsonb)`, which adds each count onto its row, so two servers
adding together both count. A write that fails is tried once more with the next and then dropped: a gap in a chart, never a slower
answer. At most 5,000 different counts wait at a time. Counts are **kept 180 days** (a daily sweep).

**Reading the counts.**

* `skipped` and `invalid` are markers, not requests. An `invalid` row is in addition to the `ok` rows of the two calls that
  answered. `sum(calls)` is tries plus these markers.
* `fallbacks` counts tries: a fallback model retried counts twice.
* For `ask`, `stopped` is mostly healthy: the reader had its action and cut the stream, or the device cancelled.
* A request this server refused to send because the person has not agreed to AI is no try at a model, and is not counted.
* `usd` is only what the provider reported. A charge the meter estimated is not in it, so dollars by model can be under the meter.
  Sound includes its small fallback estimate. Speech has no dollars here.
* Speech: an engine that answered with no words counts `ok` (silence is an answer); a refusal counts `failed` with its status.
* Each add rounds to a millionth of a dollar.

**Noting a new door.** A new way to a model that does not go through the brain's gateway calls `noteCall` once per try, with the
door, the purpose, the model and how it ended. Around a promise, `noteWhenDone(work, note)` does it and hands back the same promise,
so what the caller awaits and catches is untouched; `noteIfFails` is for work whose answer is noted elsewhere; `failureOf(err)` reads
an error for `gone`, `timeout` and its status. A new door's name goes in `Door` (`types.ts`, and the dashboard's copy) and in `DOORS`
(`calls.ts`). Never hand it a person's id, a word of the call or an error's message: it has no place for them.

**Not yet noted.** These calls are on the map and not in the call log:

* live speech (the sockets of `routes/writing/live-engines.ts`) and the live voice (`realtime/openaiCalls.ts`)
* who said what and how a voice sounds (`notes/speakers.ts`, `notes/voiceSound.ts`), and a recording in an uploaded file
  (`media/speech.ts`)
* the app's own translations (`experience/i18n.ts`) and the safety check on a post (`botsBots/filter.ts`)
* dubbing's and subtitles' sound (`cinema/dub/audio.ts`)
* Nudj's reading when it **fails** (its answers are noted)
* Xode's jobs when they run on Cloudflare, and the two workers (mail, the oracle), which keep their own records
* the first of a pair when a model answers "reasoning is required" and is asked again at once, and the retries the provider's own
  client makes inside one call
* a take that was started before a restart and finished after it

## The tables

Migration `0146_insights.sql`, safe to run again. It runs with the deploy. To run it by hand:

```
ssh root@91.108.104.168 "cd ~/tulmi && git pull --ff-only && ./deploy/migrate.sh 0146"
```

| | |
| --- | --- |
| `insight_manifest` | `app` (the key, `x0`), `body` (the map, jsonb), `at_ms` |
| `insight_calls` | `day`, `door`, `purpose`, `model`, `outcome`, `status` (together the key), and the counts above |
| `insight_calls_add(rows jsonb)` | adds a batch of counts onto their rows in one statement; returns how many rows it wrote |

Row-level security is on for both tables with no policy, and only the service role may call the function, as `token_uses` does: the
server writes with the service key and no person's token can read or add. Until the migration has run every write fails quietly (said
at most once an hour in the log), and the dashboard shows the map it shipped with and no call counts.

## The switch

`INSIGHTS`, on by default. It needs Supabase (without it nothing is started and nothing is counted) and migration 0146.
`INSIGHTS=false` turns both off: the map is not written and no call is counted. Until the log is started a note is one check and a
return, so tests and the Cloudflare Worker count nothing.

## What the dashboard does with it

It reads X0 Bot's database **read only**: the map, the call log, and the tables the app already keeps (spend, tokens, people).
It checks the provider's model list **itself** (OpenRouter's public list, no key), so a model on the map that is retiring or gone is
flagged there even before a call to it fails here.
