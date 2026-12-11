# The treatment: every creation is understood before it is made

A film crew does not start from the client's sentence. Someone first works out what the piece is **for**, who will see it and where, what the
client's words fix and what they leave open, which of several ways of doing it serves that purpose, what will go wrong on the day, and how
anyone will know it worked. That page is the treatment. The cinema bot writes one for a request before it makes a film, a picture or a 3D
scene, and every department then works from it: the director writes to it, the art director briefs to it, the 3D planner builds to it, and the
eye judges the result against it, not only against "is the anatomy right".

It exists because each engine used to start from the person's sentence alone. A request for "a photo of my bottle" and a request for "a poster
for my sale" got the same kind of thinking, and the checkers judged technique (hands, spelling) and never whether the thing did its job.

Code: `tulmi/src/cinema/treatment/` (`types.ts`, `craft.ts`, `understand.ts`, `tell.ts`, `index.ts`), the role `cinema_treatment`
(`tulmi/src/principles/roles.ts`), the setting `CINEMA_TREATMENT`.
Tests: `tulmi/tests/cinema-treatment.test.ts` (the pure parts), the role's fixtures `tulmi/evals/cinema_treatment.jsonl`.
To read what a model is shown, with its size: `npx tsx scripts/cinema-treatment.ts [--text]` (no model is called).

* [1. The fields](#1-the-fields)
* [2. Depth: how much thinking a request gets](#2-depth-how-much-thinking-a-request-gets)
* [3. The crafts](#3-the-crafts)
* [4. What each department is told](#4-what-each-department-is-told)
* [5. It can only improve a creation](#5-it-can-only-improve-a-creation)
* [6. The setting](#6-the-setting)
* [7. In pictures](#7-in-pictures)
* [8. In films](#8-in-films)
* [9. In 3D](#9-in-3d)
* [10. Privacy: what the person is and is not shown](#10-privacy-what-the-person-is-and-is-not-shown)
* [11. What is not proven](#11-what-is-not-proven)

## 1. The fields

One shape for all three kinds, so the reasoning is the same whoever asks. It holds words only: never a model, a prompt, a cost or a link.

| Field | What it is |
|---|---|
| `kind`, `depth` | picture, film or scene; light or deep (section 2) |
| `craft` | the trade it is: an id from the craft table for that kind, or `open` |
| `purpose` | what should happen in the person who sees it |
| `viewer` | who sees it, and where |
| `must` | what their words fix, kept exact (a name, a label, a colour, a length) |
| `assumed` | what they did not say and was decided for them, one plain sentence each |
| `unsure` | the one thing that, guessed wrong, wastes the work, and which way it went; null when their words settle it |
| `idea` | the approach: one concrete thing, so that two crews reading it would make nearly the same piece |
| `why`, `others` | why this idea over the others, and the ones weighed and set aside |
| `hazards` | what will go wrong with these tools, each with how the work is shaped so it does not |
| `accept` | three to six checks, each something an eye can confirm by looking at the finished thing |

The checks are the point. "The bottle's label reads AURUM" and "the product is seen before the fifth second" can be looked for; "beautiful",
"cinematic" and "high quality" cannot, and the role forbids them.

What a model writes is never trusted (`normalize`): each field is read as a string or a list of strings and cut to a limit (`LIMITS`: a line
is 220 characters, the idea 600, at most six `must`, five `assumed`, two `others`, four `hazards`, six `accept`); a hazard needs both halves; a
craft that is not one of this kind's becomes `open`; and when the model wrote fewer than three checks they are filled from the craft's own, so
the eye always has something to judge by. An answer with no purpose or no idea is no treatment at all.

## 2. Depth: how much thinking a request gets

`depthFor` decides, from the kind of job, with no model:

| Job | Depth |
|---|---|
| `CINEMA_TREATMENT=off` | none |
| `CINEMA_TREATMENT=deep` | deep, always |
| a draft quality tier | none: a sketch is not held up by a meeting |
| a premium quality tier | deep |
| a film in the clip lane | light |
| a film in the short or film lane | deep |
| a picture or a scene of 280 characters or more | deep: someone who says that much knows what they want, so it is read properly |
| a picture or a scene that came with the person's own material (a photo, a picture of the idea, their models or cast) | deep |
| any other picture or scene | light |

**Light** is one call that thinks briefly (`TOKENS.light`, 2,000): the craft index (one line a craft), the purpose, the idea and the
checks. **Deep** is one call that thinks hard: every craft page for the kind, and it is asked to weigh at least two approaches before it
settles. No read is made by a model that does not think at all.

### Who thinks: low cost, and no less quality

The craft is not the model's to know: it is written down (`craft.ts`), and every page of the kind goes with a deep call. What a model
adds is applying it to this one request. A reasoning model at a small model's price does that well, so `thinkerFor` (pure) keeps the
strong model for where what it decides steers expensive work, and has everything else thought through by the `code` tier's reasoning
models (code/brain/tiers.ts) at about a twentieth of the price:

| Who thinks | When | The call (`callFor`) |
|---|---|---|
| the strong model | a premium job of any kind; a film in the short or film lane | the strong tier, reasoning high, room 8,000 (`TOKENS.strong`) |
| a reasoning model at a small price | everything else: a clip, a standard picture, every 3D scene | the code tier, reasoning high for deep (room 6,000), low for light (room 2,000) |

Why there: a standard picture is two candidates at about four cents each, and a strong deep read is about five cents, so on the strong
model the thinking would nearly double the picture; on a 3D scene it would cost more than the whole build. On a film it is under one part
in a hundred of the price, and on a premium picture about a tenth, which is where the strong model's judgment is worth its price.

Two more things keep it cheap without touching what the model is told:

* **The same first, the request last** (`askText`). What is the same for every request of a kind and depth (how it is made, the crafts,
  how to answer) is the start of the message, and the request comes after it. Providers that keep a prompt's start (OpenAI, DeepSeek,
  Gemini, Z.AI, by themselves) charge a repeat of all of it, ten thousand characters on a deep read, at a fraction; and the request is
  the last thing the model reads before it answers. A test holds the start the same across requests.
* **Each call's cap is its own worst case** (`treatment/hold.ts holdPaise`). The gateway refuses a call whose worst case at the tier's
  listed price passes its cap, so a cap set by hand below it saves nothing: every such call is refused, silently. Every engine asks
  `holdPaise` for the call it is about to make. A worst case is a hold, not a bill: the creation is charged what the call really cost.

At the listed prices (88 rupees to the dollar), a light read holds about 107 paise, a deep read on the code tier about 310, and a deep
read on the strong model about 1,200. The code tier's listed price is set about ten times above what its models cost today (tiers.ts
`HAIKU_IN`), so a code-tier read bills a small part of its hold.

What the model is shown, measured with `scripts/cinema-treatment.ts` on one sample request of each kind (the user message only; the stable
role text, 3,331 characters, is added to every call):

| Kind | Light | Deep |
|---|---|---|
| picture | 2,428 | 13,209 |
| film | 2,162 | 9,375 |
| scene | 2,374 | 11,440 |

## 3. The crafts

"A picture" is not one job. A logo, a product photograph and a film poster are three trades with three sets of decisions, and a model told only
"make a picture" makes the average of all of them. `craft.ts` holds a page for each trade the bot is asked for: twelve for pictures, ten for
films, twelve for 3D. Each page says how to know a request is that trade, the decisions its professionals make before they start (with the
choice they usually make and why), what ruins it, and what a finished one shows.

How they are used:

* **The model that understands a request sees its kind's pages** (all of them when deep, one line each when light) and the plain statement of
  what that kind's makers do well and badly (`TOOLS`). An idea that leans on what the tools do badly is set aside before it is chosen.
* **A maker sees one page**: the page of the craft the treatment chose, in `tellMaker`. A prompt carries one trade's knowledge, not thirty-four.
* **No craft names a model or a maker.** The pages are about the work; which model does it is the router's business (docs/cinema-routing.md).
  A test reads both model catalogs and fails if any model, family or company appears in a page.

**`open`.** A request that is none of the crafts (a drawing of how a number feels, a thing with no trade) has no page. The model is told to
reason it out from first principles with the same questions every page answers, borrowing only what truly applies from the nearest craft. A
craft of the wrong kind, or an unknown id, also becomes `open`. Nothing is refused, or forced into the nearest trade, for not being on the list.

## 4. What each department is told

All of it is pure and answers "" (or null) when there is no treatment, so a call site adds one line.

* **A maker** (`tellMaker`): what it is for, what is fixed, what was decided for them, the approach and why, the craft's one page (unless
  `{page:false}`), what will go wrong and the plan for it, and what it has worked when. The request still wins where the two differ: a treatment
  is a reading of it, not a replacement. It travels in the user message, never in the role's stable text.
* **The eye** (`tellEye`): the purpose and the checks, numbered. Its contract carries `EYE_FIELD`, and it answers `"missed"` with the numbers of
  the checks the result does not meet. `missedOf` reads that into the checks' own words (numbers and numeric strings are accepted; out-of-range
  and repeated ones are dropped).
* **A retry** (`tellRetry`): "The last attempt did not show: ..." with the missed checks, inside the retries and money the engine already allows.
* **The person** (`tellPerson`): section 10.

A treatment is made once and kept with the creation (`treatmentFrom` reads a kept one back, cleaned the same way a model's answer is, so a stored
one is not trusted either). A restart, a retake, a change and a next version all read the same one; it is not asked again.

## 5. It can only improve a creation

No treatment (depth none, the setting off, the call failed, the budget would not hold it, the answer was unusable) means the engine behaves and
prompts exactly as it did before treatments existed. `understand` never throws: a refused or rejected call and a null or unusable answer all
give null, and every `tell*` answers "" or null for null. The call is one of the creation's own calls: the same cap and ledger, counted in its
cost, made through the engine's own way of asking (`AskFn`), so the treatment never sees money. If the room left cannot hold it, it is skipped.

## 6. The setting

`CINEMA_TREATMENT` (`src/config.ts`): `auto` (the default) uses the rules in section 2; `deep` thinks deeply about everything, even a sketch;
`off` asks nothing and every creation is made exactly as before.

## 7. In pictures

`pictures.ts understandPicture`, before the brief is written. Light at standard, deep at premium or with a photo of theirs; the
picture's own `Think`, capped at the call's own worst case (`holdPaise`): the strong model for a premium picture, a reasoning model at a
small price for every other. Skipped when the day's allowance left cannot hold that cap.

* **The brief** (`cinema_picture_read`) is told `tellMaker`; the treatment's purpose stands and is not decided twice.
* **The eye** (`cinema_picture_check`) is told `tellEye` and answers `missed`. A missed check is not a pass; between candidates, fewer
  missed checks win before the scores; the one more try that already existed is told `tellRetry`. No new tries.
* **Kept** on the picture (`cinema_pictures.treatment`, migration 0137, as `{t, missed}`); without the migration a picture is still made.
* **Shown**: a closed "How I read it" on the picture's card in the talk and in "Your ideas", and "It may not show: ..." when the chosen
  picture still misses a check (`screens/bots/cinemaRead.ts`). A picture that begins a 3D idea says so (`for3d`).

docs/cinema.md §7, "Understood before it is drawn".

## 8. In films

`plan.ts readRequest`, inside `writing`, before the director. Light for a clip, deep for a short or a film, none for a draft; the film's
own `Think`, capped at the call's own worst case (`holdPaise`), counted in the film's spend. A clip is read by a reasoning model at a
small price; a short, a film and anything premium by the strong model.

* **The director** and **the prep meeting** are told `tellMaker`; **a change** is told `tellMaker(t, {page: false})`, so it keeps the film's
  purpose. The invariants `plan.ts merge` holds in code are unchanged.
* **The per-shot eyes** (`cinema_still`, `cinema_take`) are NOT told the film's checks: a check of the whole film is not true of every shot,
  and would fail good shots.
* **The screening** (`screening.ts`, role `cinema_screening`): once a cut is finished, one vision call sees ten frames taken across it, each
  with its second, with `tellEye`, and answers `missed` and one note. It never retakes, recuts or spends by itself: its notes are shown on
  the film's page, and "Use this as my change" puts the note into the change field for the person to send or not. Once per cut (keyed on
  the cut), capped at 150 paise, skipped when the film's money cannot hold it; a failed screening is recorded empty and the film is done.
* **Kept** on the film's body JSON (`Film.treatment`, `Film.screening`): no migration. A change, another cut and a restart reuse it.
* **Shown**: "How I read it" under the decision card, so at the script gate too; after the screening, "It may not show: ..." and the note.

docs/cinema.md §0, "The treatment, before the director".

## 9. In 3D

`scene/treat.ts treatIt`, after the picture of the idea is read and before the plan. A scene's whole cap is `CINEMA_CAP_PAISE` (400 by
default), so the rule is money first: a call is made only when its worst case fits what is left AND leaves the build half the cap. At the
default cap that is a deep read whenever one is wanted: a scene is thought through by a reasoning model at a small price, whose worst case
(about 310 paise) fits the cap. The build's half of the cap (`BUILD_SHARE`) is kept against the strong tier only, whose listed price is its
real one; the code tier's is about ten times its bill. The treatment is
never the reason a scene runs out of money.

* **The plan** (`cinema_plan3d`) and **the scene** (`cinema_scene`) are told `tellMaker`; **a prop** only what it needs (`propNote`: what it is
  for, what is fixed, the approach); **a fix** is told `tellRetry`.
* **The eye** on the whole scene (`cinema_eye`, never on a prop alone) is told `tellEye` and answers `missed`; a missed check fails the look
  and is what the next round is told, inside the rounds the loop already has.
* **Kept** in `kept.treatment` and `kept.missed`; a next version and a restart reuse it and do not ask again. The page says "Working out
  what it is for" while it is made.
* **Shown**: a quiet "How I read it" card below the render, and "It may not show: ..." when checks are still missed.

docs/cinema-3d.md §2b, "Understood before it is planned".

## 10. Privacy: what the person is and is not shown

The page shows how the request was read (`tellPerson`), quietly, in a small section below the result: the craft's name ("Made as"), what it is
for, the idea, what was assumed, what was not certain, and what will be checked. A check still missed at the end may be said in plain words
("It may not show: ...").

The person is never shown a craft's page (its decisions or what ruins it), a model's name, a prompt, a checker's numbers, a cost or a
provider's job id. The treatment itself holds none of these, and the tests check that `tellPerson` carries none of the craft's decision lines.

## 11. What is not proven

No real model has written a treatment here: there is no key in the build or the tests, so every call in the tests is a fake. What is proven is
the part that does not depend on a model: depth, the reading and cutting of whatever comes back, what each department is shown, the shape of the
craft table, and that a null treatment changes nothing. What is not proven, and wants a live run with real requests:

* that a reasoning model at a small price, given the craft pages, writes treatments as good as the strong model's: that is the judgment
  this design rests on, and the first real jobs are what test it (`CINEMA_TREATMENT=deep` and the tiers' ladders, `CODE_MODEL_TIERS`,
  are the levers if it does not hold);
* that the models answer the contract reliably, at light depth especially (the fixtures in `evals/cinema_treatment.jsonl` are
  there to be run with `scripts/eval-prompts.ts` and a key);
* that the idea chosen is better than the one the engine would have had, and that checks written this way are ones a vision model can judge;
* what a deep call costs in practice: its message is 9,000 to 13,000 characters (section 2) and the model is given up to 6,000 tokens to answer;
* that "Hinglish" and other mixed-language requests keep the words that will appear in their own language, as the role asks.
