# Cinema: films shot by shot, and pictures

A built-in bot that makes a film from what a person says, the way a small crew would: a director writes the script and the shot list, a
storyboard is drawn and agreed, each shot is filmed by the camera that suits it, every take is looked at before anyone sees it, and the editor
cuts it together with the voice-over, the music and the subtitles. It makes pictures too: posters, product shots, portraits, logos and edits of
a photo the person sends. Every model is reached through OpenRouter (`OPENROUTER_API_KEY`), the key the server already has.

**Films and clips are on** with the bot (`CINEMA_FILMS`, on by default; `cinema/films.ts`). `CINEMA_FILMS=false` turns the film
half off: nobody can start a film or move one forward (the routes answer `films_off` and the tick leaves every film where it is), the
page and the chat offer none, films already made stay, and the bot is pictures and 3D (docs/cinema-3d.md §2a).

Code: `tulmi/src/cinema/`, the doors `tulmi/src/routes/bots/cinema.ts`, the screens `tulmi/src/experience/bots/screens/bots/cinemaPage.ts` and
`cinemaScreens.ts`, migration `0101_cinema.sql`. Off unless `CINEMA=true` (and `BOTS`).

* [0. The crew](#0-the-crew)
* [1. Why it works better](#1-why-it-works-better)
* [2. A film, from idea to cut](#2-a-film-from-idea-to-cut)
* [3. The models and the router](#3-the-models-and-the-router)
* [4. The prompts](#4-the-prompts)
* [5. The eye and the retakes](#5-the-eye-and-the-retakes)
* [6. The edit](#6-the-edit)
* [7. Pictures](#7-pictures)
* [8. Money](#8-money)
* [9. What the server answers](#9-what-the-server-answers)
* [10. Privacy](#10-privacy)
* [11. Configuration and deploy](#11-configuration-and-deploy)
* [12. Tests](#12-tests)
* [13. Still to come](#13-still-to-come)
* [14. Ideas borrowed](#14-ideas-borrowed)

## 0. The crew

Every request is made by the same crew, each doing the one job a real unit gives that person, in the order a production runs:

| Who | What they do | Where |
| --- | --- | --- |
| **Producer** | decides how much ceremony the request deserves (the lane, below), and says go at the gates the person is not asked at - through the same caps, quotes and allowance a person's go meets | `producer.ts`, `service.ts producer` |
| **Understanding** | before the director, the request is read: what the film is for, what the words fix, which approach serves it, what will go wrong, how anyone will know it worked; and once the film is cut, the director watches it against that | `plan.ts readRequest`, `screening.ts`, role `cinema_treatment`, `cinema_screening` |
| **Director** | writes the bible and the shot list, told what kind of thing it is writing (a clip is one moment, not a story) | `plan.ts direct`, role `cinema_direct` |
| **Heads of department** | the prep meeting: the cinematographer, production designer, script supervisor, editor and sound designer read the draft and rewrite what would go wrong on the day | `plan.ts prep`, role `cinema_prep` |
| **Casting and design** | a reference sheet per person and place, a look frame for the whole film | `service.ts sheet` |
| **DP, then storyboard artist** | the camera each shot is likely to get is worked out first, and the still is drawn with the picture model that camera needs | `service.ts artistFor`, `route.ts` |
| **Camera** | each shot filmed by the model that suits it, with a handle to cut in on | `route.ts`, `service.ts render`, `withHandle` |
| **Dailies** | every still and take looked at; mended, retaken, or moved to another camera | `qc.ts` |
| **Editor** | cuts each take in once it is alive and out once it is done, then the film | `cut.ts editWindow`, `cut.ts`, `ffmpeg.ts` |
| **Sound** | voice-over heard back, the room, the sounds of what is seen, the music, the mix | `voiceCheck.ts`, `service.ts tone/spots/music`, `cut.ts` |
| **Colourist** | every take pulled towards the middle of its own film | `cut.ts gradeOf` |

### The producer's lanes

A real production does not hold a script read-through for five seconds of rain on a window, and does not shoot three minutes without
anyone reading the script. So the producer decides, from the request (`producer.ts laneFor`), before anyone else starts:

| Lane | When | The person is asked |
| --- | --- | --- |
| `clip` | 15 seconds or less | nothing: it is written, drawn, filmed, checked and cut, and they are told when it is ready |
| `short` | up to 45 seconds | once, at the storyboard and its animatic (the script is in the storyboard) |
| `film` | longer, or when they ask to read it first (`review: true`) | twice, the script and then the storyboard |

Asking is a gate on money, never on the work: the same crew works on all three. A gate the producer skips runs every check the person's
own go would have run (the board's and the film's quotes, the caps per film and per day, the plan's allowance, the AI consent); when one of
them says no, the film waits at that step for the person, with the reason in its notes (`Waiting for you: ...`). A change to a clip or a
short goes through on its own too. A film made before lanes has no lane, and is asked at both gates as it always was.

### The prep meeting

A director's draft is a draft: a lens that does not suit its size, light from the left in one shot of the stall and the right in the next,
"a kurta" in the bible and "a blue shirt" in shot 4, three actions in four seconds. The heads of department catch that at the read-through
(`plan.ts prep`, one strong-tier call in the role `cinema_prep`), and rewrite only the fields that need it - including writing around what AI
video does badly (two people touching, fine hand work in a close-up, long readable text, two actions in one shot). What has already had the
person's attention is held in code, not only asked for (`plan.ts merge`): the same shots in the same order, the same people in the same
places, the lines and the voice-over word for word, the same keys, names and title. A read-through that breaks any of that, or no answer at
all, leaves the director's draft as it was: it can only improve a film, never stop one.

### The treatment, before the director

A film crew does not start from the client's sentence: someone first works out what the piece is for. When a film is to be written, `plan.ts
readDepth` (the treatment's `depthFor`, with `CINEMA_TREATMENT`) decides how far to read it, and `readRequest` makes one call through this
engine's own `Think` (`service.ts read`, one more step of `writing`, not a new status):

| Film | Read |
| --- | --- |
| a draft, or `CINEMA_TREATMENT=off` | not at all: written exactly as before |
| a clip | lightly: a reasoning model at a small price, a few seconds, a few paise |
| a short, a film, a premium film | deeply: the strong model, thinking hard with room to reason, capped at its own worst case (docs/cinema-treatment.md §2) |

It is told the length, the frame, the language, the lane in a line and the names of the person's own cast and places. What comes back (the
purpose, what their words fix, the approach and why, what will go wrong, and the checks that say it worked) is **kept on the film**
(`Film.treatment`, inside the film's JSON, so no migration) and read back with `treatmentFrom`: a change, another cut and a restart work to
the same reading and never ask again. Its cost is counted in the film's spend and on the person's meter like any other call, and a day with
no room for it skips it. **It can only improve a film**: no answer, a refused call or nonsense leaves the film written exactly as today.

The director, the read-through and a change are told it in their user message (`tellMaker`; a change without the craft's page, since the film
is already written): the director carries out the approach and makes each listed check plainly true somewhere in the film, the read-through
also rewrites the shots that fail the purpose or a check, a change keeps the purpose. The invariants `plan.ts merge` holds in code are
untouched. The eyes on a still and a take are **not** given the checks: a check about the whole film is not true of every shot.

**The screening** (`screening.ts`, role `cinema_screening`). When the cut is done, and only for a film that was read, ONE vision call sees
about ten frames sampled across it in time order, each with its second, and the checks (`tellEye`), and answers which checks the film may not
show and one line on what would improve it. It is the director's notes: it never retakes, recuts or spends anything but its own call
(`Film.screening`, keyed on the cut's fingerprint, so a restart does not ask again and a changed film is watched again). The film waits at
`cutting` for it (`flow.ts`, step `screen`), is skipped when the film's money cannot hold the call, and a call that fails leaves the film
done as it always was. The page shows "How I read it" (closed, under what the film waits for, at the script gate too) and, once watched,
"It may not show: ..." with the note, which can be taken as the start of a change in the person's own words. Never a number or a model.

### The DP before the storyboard artist

ByteDance's video models (Seedance) refuse a first frame that "may contain a real person" unless the picture was made by ByteDance's own
image models on OpenRouter and sent unmodified - a live run found it, on a Gemini still of a man pouring chai. So the catalog knows which
makers check where a face came from (`models.ts faceFrom`), every still records which model drew it (`ShotState.stillBy`), and:

- **before a still is drawn**, the router is asked which camera the shot is likely to get, as if any frame were fine; when that camera takes
  a face only from its maker's pictures, the still is drawn with one of those (Seedream 5.5), so the best camera for the shot can film it
  (`service.ts artistFor`);
- **when a take is filmed**, a maker that checks faces is used for a live-action shot with people only when the frame it opens on was drawn
  by one it accepts (`route.ts can`, `frameBy`) - a continuing shot opens on another model's last frame, so it never is;
- **a refusal for a face** blames that model at once rather than after two failures (`service.ts afterFailure`).

Pictures are typed by their bytes when they are sent (`service.ts imageType`): the image models answer in JPEG as often as PNG, and a data
URL that calls a JPEG a PNG is a lie a provider may refuse.

### The editor's in and out

A model animating a still sits on it for a moment before anything moves - a freeze a viewer reads as the film catching - and some go still
again once the action is spent. Every take is measured as it comes in (`ffmpeg.ts deadEnds`: ffmpeg's `freezedetect`, how long the picture
stands frozen at its head and its tail; a live Veo take measured clean, a take with a frozen second and a half measured 1.52) and the editor
cuts it in once it is alive and out once it is done (`cut.ts editWindow`): at most 1.2 seconds off either end; never the head of a shot that
continues the one before, nor the tail of one the next continues (those frames are the join); only a breath off a spoken shot; never below
the voice-over over it. So the cut does not lose seconds to it, a shot is filmed **with a handle**, a second longer than it runs
(`service.ts withHandle`, not for a draft, a spoken shot or either side of a join), and what is left over after the freezes comes off the head
first, then the tail. Measured once and kept on the take (`Take.dead`, `Take.len`), so every other cut of the same takes trims for nothing.

## 1. Why it works better

The big tools sell a vending machine: pick a model, pick a preset, type a prompt, pay, look at a five-second clip, sigh, pay again. Continuity,
story, sound and the edit are left to the person. This bot works the other way round:

| The usual way | Here |
| --- | --- |
| The person picks a model and a preset | The person says what they want; the router picks the model per shot from what the shot needs (faces, motion, physics, a camera move, spoken lines, words in frame), within the quality they chose |
| One clip at a time, no story | A director writes a bible (who, where, the look) and a shot list with film grammar: an establishing shot, varied sizes, one action and one camera move a shot, the 180-degree rule, cutting on action |
| Every attempt costs video money | Everything is a still first (cheap). The storyboard and the voice-over are looked over before a second of video is made, and every shot is animated *from its agreed still*, so what was agreed is what is filmed |
| A face changes from clip to clip | Reference sheets for each person and place seen more than once, and one look frame for the colour and light, passed with every still; the motion prompt never re-describes the picture |
| The person checks every clip and pays for the bad ones | A vision model checks every still and every take against the shot card. A take with one local fault - a warped sign, a sixth finger, the wrong shirt - is **mended** by an edit model at three cents a second rather than filmed again at forty; anything else is retaken with a fix line, or on another model when the fault is the model's (bodies, melting, physics). After three takes the best is kept, with a note |
| A mouth that does not match the words | A shot of one person speaking is driven by **our own recording** of the line, in the character's own voice: the mouth says the words that were written, in the language they were written in. This is the part every video model gets wrong outside English, and Hinglish worst of all |
| A visible join wherever two clips meet | Shots that carry one moment on are filmed as **one unbroken take** and cut apart afterwards at the beats, so between them there is no join at all |
| One film, one shape | The same film is cut again to another shape for nothing - a 9:16 for a feed from a 16:9 - cropping towards the subject rather than letterboxing, with the words drawn into the picture for the feeds that play without sound |
| Stitching, voice-over, music and subtitles are done elsewhere | The cut is made here: dissolves where asked, the voice-over placed and measured, the music ducked under it, subtitles, loudness for phones |
| Change one thing, start again | A change in plain words, to the film or to one shot: only what it touches is made again (a new line is a new take from the same still; a new coat is a new still and a new take; the cut follows) |
| Credits, and surprise charges | No credits and no prices: the person's plan covers their films. They say go twice (the script, the storyboard); the money is ours to watch, within limits per film, per day and per plan |

Hindi and Hinglish are first-class: the script, the lines, the voice-over and the subtitles are written in the person's language.

**Any length, and every shape.** A film is any number of seconds from 5 to 180, not three sizes. And it can be any shape - 16:9, 9:16,
1:1, 4:5, 5:4, 4:3, 3:4, 21:9 - although the video models make only three of those. A film is **filmed** in the nearest shape every model
can make (`types.ts filmShape`, and per model `route.ts filmedAs`, which never turns a tall film wide) and **cut** to the shape that was
asked for, cropping towards the subject exactly as another cut of the same film does. So a 4:5 for a feed costs what a 9:16 costs, and a
model that can film the asked-for shape outright is preferred over one whose frame has to be cropped. One shape is chosen for the whole
film, so its stills, its takes and the frames a shot carries on from are all in step; the cut is the only place a film changes shape.

## 2. A film, from idea to cut

`Film.status` (`src/cinema/types.ts`):

| Status | What is happening | Who moves it on |
| --- | --- | --- |
| `writing` | the director writes the bible and the shot list (`plan.ts direct`, the strong tier) | by itself, about a minute |
| `script` | the person reads it and changes anything in plain words (`revise`) | **the person**: Make the storyboard (`approve-script`) |
| `boarding` | the look frame, the reference sheets, the stills (two for a shot with people; the eye keeps the better), the voice-over, and then **the animatic** | by itself |
| `board` | the storyboard, and the animatic to watch it as a film | **the person**: Film it (`approve-board`) |
| `rendering` | each shot animated from its still, checked, retaken | by itself |
| `cutting` | the cut, and any other shape of it the person asked for | by itself |
| `done` | the film, ready to watch, download and share | a change sends it back to `rendering`; asking for another cut sends it back to `cutting` |

`failed` (something could not be got past) and `stopped` (the person stopped it) end it. `Film.hold` says why a moving film waits: `budget`
(the film has reached a limit and is paused for today: it carries on by itself, or sooner with a bigger plan) or `shot` (a shot the eye gave up on:
Try again, or change it).

**The animatic** (`Step "animatic"`, `service.ts animatic`, `ffmpeg.ts stillClip`). A storyboard is a page of pictures, and nobody can tell
from a page of pictures whether a film works. So the last thing `boarding` does, before the person is asked for anything, is cut one: every
frame the director drew is held for exactly as long as its shot is meant to run, with a slow drift across it that turns direction shot to
shot, and the **same cutter that makes the film** lays the voice-over over the top, dissolves where the shot list dissolves and masters the
sound. The person watches the whole film, at its real length, in its real shape - and only then says go to the part that costs.

It is ffmpeg on frames that have already been paid for, so it is **free**, and it is made again whenever the storyboard changes
(`compile.ts animaticPrint`: the stills, the voices, the lengths and the shape). It is cut at 720 whatever the film's tier, because it is a
thing to watch once rather than keep, and it carries no music: music is made for the film, at the cut. A build whose ffmpeg cannot hold a
still (`CinemaDeps.media.hold` absent) hands the storyboard over as it always did.

**When something cannot be made at all** (`flow.ts STEP_TRIES`, `cannotMake`; `service.ts tried`). A take has always known when to stop
(`qc.ts MAX_TRIES`). A reference sheet, a still and a voice-over did not: a provider that refuses one of them refuses it on **every
tick**, so a film would sit on "Drawing the storyboard…" for ever, paying for the same refusal again and again, with nothing in the log
but the name of an error class. A real run found this three times in one afternoon. Now each piece of work counts its own failures in a
row on the film itself (`Film.tries`, so a restart remembers, cleared the moment it succeeds), and at three the film **fails and says
which thing it could not make** - "We could not make a picture of Dadi. Change the words for it and try again." - which is something a
person can act on. Acting on it really does try again: a change (`revise`) clears every count and the line that said why, and the film goes back to
its script to be approved; Try again on a shot (`retry`) clears that shot's still and voice-over counts, and a film that had given up goes
straight back to drawing its storyboard, with every count cleared, on the budget it already had. A strike is a real refusal, not
a moment's trouble: a step that failed rests before it is asked again (`service.ts STEP_REST_MS`, thirty seconds after the first
failure, a minute after the second), so three strikes take at least a minute and a half rather than three ticks five seconds apart,
and a provider's short outage no longer fails every storyboard in progress. Our own "not just now" (`no_model`: the catalog is empty,
or could not be read) is not a strike at all; the step rests and is asked again.

**How it moves.** `flow.ts steps(film)` is one pure function that looks at a film and says what to do now: make a sheet, a still, a voice-over,
a take; ask how a take is going; check one; cut; or move the status. The service (`service.ts`) runs the steps every few seconds (`tick`), a
few at a time, one of each per shot, as the film's owner. Because every decision is made again from the film's own data, a server that
restarts picks each film up where it was, and a changed shot is made again by itself: each shot carries fingerprints of what its still and its
take were made from (`compile.ts stillPrint`, `takePrint`), and a step is due when a fingerprint no longer matches.

**What waits for what.** Sheets and the look frame before the stills that need them; a shot that *continues* the one before waits for that
shot's chosen take, starts on its last frame and lands on its own still (first and last frame), so the moment carries on with no jump.

**A mouth that says our words** (`route.ts wantsLipSync`, `compile.ts castVoice`, `linePrint`). A shot of one person speaking, close, with
the camera near enough still, in a language that is not English, is not left to the video model's guess at the words: the line is recorded
here in the character's own voice and a lip-sync model drives the mouth with it. The character's voice is written in the bible as words ("low,
warm, unhurried Mumbai Hindi"), which is what the video models are told; those words also choose which of the voices we have records it, so
the same character sounds the same in every shot of every film, and the narrator's own voice is left to the narrator. The shot is given the
seconds the line needs, exactly as a voice-over's are. One try per shot: if it does not pass the eye, the shot is filmed the ordinary way.

**Several shots as one take** (`route.ts runFrom`, `compile.ts runPrompt`, `ffmpeg.ts slice`). A frame-to-frame continuation is good, but the
join is still the weakest moment in a film. Where two or three shots in a row carry one moment on - the same place, the same people, nobody
speaking, fifteen seconds between them at most - and one model of the film's quality can render the whole length and land on a last frame,
they are filmed **once**, as one unbroken move, and the take is cut apart afterwards at the beats. The prompt is a labelled timeline (what the
camera does and where it must be at each boundary, because that is where the cut will fall). Each piece becomes a take of its own and is
checked on its own; a piece the eye fails is filmed again by itself, the ordinary way, so a bad run never repeats. A run is only ever tried
before anything in it has been filmed. The film costs the same per second; what it buys is that between those shots there is no join.

One detail worth knowing, because it is the sort of thing that only shows up in a test: a shot that continues the one before carries that
shot's *chosen take* in its own fingerprint, so each piece of a run is stamped with the fingerprint it will have **once the pieces are the
chosen takes**. Stamped with the fingerprints of the moment instead, every piece but the first would be thrown away and filmed again as soon
as the first one passed the eye.

## 3. The models and the router

Two halves, kept apart (`models.ts`, `imageModels.ts`):

* **Live**: OpenRouter's lists (`GET /api/v1/videos/models`, `/api/v1/images/models`), read at boot and every six hours: the durations, aspect
  ratios and resolutions each model takes, whether it takes a first and a last frame, whether it makes sound, and its price. A price change or
  a new duration needs no deploy.
* **Craft**: our judgment, model by model, 0 to 5 on realism, faces, motion, physics, camera moves, stylised looks, spoken lines, words in frame
  and keeping a face; its tier (draft, standard, premium); how it wants its prompt written. A model is used only when it is in both halves.

The video models judged today: Google Veo 3.1 (and Fast, Lite), Gemini Omni Flash, Kling v3.0 Pro and Std and Kling O1, Seedance 2.5, 2.0, 2.0
Fast and Mini, Wan 3.0, 3.0 Prime, 2.7 and 2.6, HappyHorse 1.1, Hailuo 3 Max, Runway Gen-4.5, FLUX 3 Video. The Chinese labs' models are
first-class: on motion, camera moves and keeping a face they are often the best choice, and usually the cheapest. Of these, Kling v3.0 Pro and
Std, Kling O1 and Wan 2.6 and 2.7 were not on OpenRouter's list on 10 Dec 2026: they stay judged, and are used again the day they return.
Pictures: Nano Banana 2.1 and Gemini 3 Pro Image, Seedream 5.5 and 5.0 Flash, Qwen Image 3 Pro and 2.1 Turbo, Hunyuan Image 3.5, GPT Image 2,
FLUX 3, Recraft 4.1 vector. What the router picks for each kind of shot, as of that day, is written out in `cinema-routing.md`.

**The record.** Every still, take and picture is already looked at by the eye (`qc.ts`, `pictures.ts`), model by model, and each look is
now kept (`record.ts`, one row a model and a kind of work, `cinema_model_record`): how many were checked and passed, the sum of their means,
which of the model's own faults the eye named (identity, anatomy, morph, physics, artifact: the ones a retake on another model mends), and
how often the maker refused outright. A still counts for the artist that drew it, a take for its camera (not a mended take, which is the edit
model's work, nor a lip sync, nor a model that is not among the animators), a picture for the model that made it. It holds no person: a
model's id and counts, nothing else. The router is given two things from it. A model's **form** multiplies its fit: one plus half the gap
between its pass rate and the pooled rate for that kind of work, the rate pulled towards the pooled one as if twenty more checks had gone the
average way (so a lucky few move it very little), held between 0.9 and 1.1 and exactly 1 until the model has five checks. It is bounded
because fits run from about 8 to 20: a tenth either way settles a close call between models our scores cannot tell apart and never
overturns a clear one, so the record is a nudge to our judgment, not a replacement for it. And an understudy **earns its part** with thirty
checks and a pass rate within three points of its lead's (or of the pooled rate when its lead has none): the router then stops marking it
down and stops making it wait behind its lead. The service reads the tallies at most every ten minutes and keeps the last it read when a read
fails; every write is fire and forget, so a store that is down changes nothing about a film (an empty book is form 1 everywhere and nothing
proven: the craft scores alone). Every `route`, `runFrom`, quote and picture is given the book, so a quote and the take it quotes agree. The
admin alone can read it: `GET /v1/admin/cinema/record` (the admin secret), a line per model with its rate, form, mean, faults, refusals and
whether it is an understudy that has earned its part. It names models, so it is linked from no screen.

**Understudies.** Newer models are live before we have judged them. When a maker says a model succeeds one we have judged (`models.ts
Craft.under`: FLUX 3.1 Video behind FLUX 3 Video, HappyWan and HappyWan Prime behind Wan 3.0 and Prime; Nano Banana 3, FLUX 3.1 Image and GPT
Image 2.6 Sunburst behind their predecessors), it enters as an understudy: it carries its lead's scores, has a little taken off (`route.ts
UNDERSTUDY`), and is never put on before its lead while the lead can do the shot. So it works first as the second camera: on a retake that
blames the lead, or a shot the lead cannot do. It loses the handicap, and the waiting, when the record says it has earned the part
(`RouteInput.proven`). A picture's understudy is also put to the screen test (section 7).

**The router** (`route.ts`) scores each model for each shot: what the shot needs (`needs`: a close-up with people needs faces, fast action needs
motion, rain needs physics, an orbit needs camera, lines need dialogue) times the model's scores, less a little for the price (more in the
cheaper tiers) and for a duration it cannot quite make. Hard rules first: the film's aspect ratio; a last frame for a shot that continues; sound
for a shot with lines; never above the film's tier (unless the person pinned the model); a model blamed for this shot is passed over on a retake.
A model that can only render below the film's own size is marked down a little for each step (`SOFT`: two points a step at premium, one at
standard, four tenths in a draft), because a premium film is cut at 1080p and a 720p take is enlarged in the cut and sits soft beside the
others; sizes are counted in steps, so a maker's 768p is its 720p and its 1K the 1080p of a picture model (`models.ts resClass`, `renderRes`).
OpenRouter's prices are read in all three ways it writes them: dollars a second, cents a second, and Seedance's price per video token. Where a
model writes two equally specific prices (a low and a high quality at each resolution), the dearer is the one set aside: we send no quality, so
we budget for the worse case, and the real cost comes back with the take.

**What the list says it can do.** The video list also says what each model takes, and the parser keeps it (`VideoModel`: `tasks`, `inputs`,
`required`, `upscale`, `qualities`), tolerantly: anything malformed is left out. Today it is used for one thing, the one-job check below.

**The one-job models.** A few models do not animate a still at all: they do one job on a clip we already have, so they are kept out of the
animators' catalog (which asks for a first frame and a list of durations) and picked by their job (`models.ts JOBS`, `route.ts pickJob`):

| Job | What it does | Today |
| --- | --- | --- |
| `edit` | a clip and one instruction back: the mend above | FLUX Video Edit, three cents a second; Runway Aleph behind it |
| `lipsync` | a still and a recording of ours, and the mouth says our words | HeyGen Avatar IV, five cents a second |
| `upscale` | the finished cut enlarged | FLUX Video Upscale, by the megapixel-second |

A one-job model is also checked against what the live list says it takes, when the list says anything: an edit or an enlargement must take a
clip, a lip sync must take a recording, and one that does not is left out. With no such list, our own is trusted. HeyGen's Avatar 6 and its
Turbo are listed behind Avatar IV until they have been tried live.

Each is an **improvement with a fallback, never a dependency**: OpenRouter documents the fields for sending a clip, a recording or an
enlargement (`input_references`, `previous_job_id`, `upscale_factor`) but does not say which models read them. So a mend that is refused
becomes an ordinary retake, a lip sync that is refused becomes an ordinary take, and an enlargement that is refused leaves the film as it was
with a word to the person. Nothing a person asked for can fail because of them.

**A model that always makes its own sound** (Gemini Omni) publishes only a with-sound price. That is the price, silent or not: `usdPerSecond`
falls back to it rather than reading the model as unpriced, which would have dropped it from the catalog altogether.

## 4. The prompts

The result comes from the detail, and the detail starts with the director. Every shot card is written in full (`plan.ts`
`DIRECTOR_SYSTEM`): concrete, visual, specific, with no empty words, and with the result first:

| Field | What the director writes | Where it goes |
| --- | --- | --- |
| `intent` | what the viewer should feel or understand by the shot's end | the still, the motion, the eye's check |
| `frame`, `composition` | the opening instant; the layers (foreground, subject, background), the subject's place, where the eye goes, the space left | the still |
| `action` | what moves, in order, with direction and speed | the motion (a Seedance timeline: one beat per sentence) |
| `performance` | two to four visible cues of the acting ("her eyes drop to the cup, a small smile"), never a named feeling | the motion, the eye's check |
| `camera` | the one move: speed, direction, the framing it starts and ends on, what the focus does | the motion, the eye's check |
| `light` | the key's direction and quality, its colour temperature, the practicals, the fill and rim, the time of day | the still, the motion |
| `atmosphere` | what moves in the air and the place: rain, steam, dust in a beam, wind in fabric | the still, the motion |
| `end` | the last moment, as a still | the motion ("Ends on:" / ENDING STATE), the eye's check |
| `sound` | the ambience, then the effects tied to what happens | the motion's audio |
| people | `look` (age, skin, face, eyes, hair, marks, build, posture), `wardrobe` (every garment's colour, fabric, fit), `voice` (pitch, pace, accent) | sheets and stills; the voice in every spoken line |
| the look | palette, light, lens character, stock, colour `grade`, `texture` | the look frame, every sheet and still |

The person reads the acting, the camera and the intent in the script and can change any of it in plain words before anything is made.

One card then becomes (`compile.ts`):

* **the look frame**: one key-art picture of the film (the logline, a composition with depth, the light, the lens, the palette, the grade, the
  texture, the mood), given to every still as its style reference;
* **the reference sheets**: each person front and three-quarter on grey, 85mm at f/8, soft even light, every detail of face and clothes; each
  place empty, 24mm, deep focus, every material and prop in view;
* **the still** (300 words or more; image models read long labelled prompts well): the shot, angle, lens and depth of field (a close-up's
  background melts away, a wide holds everything sharp), the scene, the composition, each person in full, the setting, the atmosphere, the
  lighting setup, the palette, the grade, the texture, the mood, the purpose, each reference image named by its number with one role ("the
  face, hair, build and clothes of Ravi; not the background or the pose", "the colour grade, the light and the film texture only"), and a
  quality lock (skin texture, eyes with catchlights, hands with five fingers, coherent perspective; for animation, on-model drawing);
* **the motion**: what changes from the still, in the model's own way and at the length it reads best (`models.ts maxPrompt`): Veo about 200
  words, camera first, the acting, `Ravi says in a low, warm voice: "…"`, `Audio:`; Kling tighter and motion-led, `[Ravi, low warm voice]:
  "…"`; a busy Seedance shot as a labelled timeline (STARTING STATE, CAMERA, each beat with its seconds, a settling moment, PERFORMANCE,
  ENDING STATE, CONTINUITY, ATMOSPHERE, PHYSICS, AUDIO); Runway short, no sound. Every motion prompt: the action first (a model weighs the start
  most), one camera move with its speed and focus, the acting cues, the atmosphere moving, physics when water, cloth or fire is in it, crowds
  kept apart, the ending named, the purpose, the identity kept, the sound with "no music" (the film's music is added in the cut), the empty
  words (cinematic, epic, stunning…) taken out, no model names, durations or aspect ratios in the words. Never a re-description of the still:
  that is what makes faces drift and clothes change. Over a model's cap, the light goes first, then the sound, the purpose and the atmosphere;
  never the action, the camera or the ending.

Kling's sound cannot be told "no music", so a Kling take is silent unless someone speaks in it (`wantsAudio`).

**Pictures** get the same treatment (`pictures.ts`): an art director's brief of 120 to 220 words in ten parts (subject in full, the moment, the
setting, the composition and text space, the lens and focus, the lighting setup, the colours and grade, the medium, the mood, and for a poster
the exact words with their typeface, size, placement and hierarchy), decided by what the picture is for, then a quality lock by kind (a
portrait's eyes tack-sharp, a product exact in shape and label, a logo bold and flat, an edit changing only what was asked).

## 5. The eye and the retakes

Every still and every take is looked at by a vision model (`qc.ts`): the shot card, who must look like what, the agreed still, frames from the
take, and for a shot that continues or stays in the same place, the last frame of the shot before. It answers five scores (identity, action,
camera, quality, continuity), the problems it saw and one concrete line that would fix them; it is told the shot's intent, the acting, the
camera move and the ending, and marks the take on whether it delivers them. What passes is decided in code: no major problem, nothing
under 6, a weighted mean of 7.

| After a take is checked | |
| --- | --- |
| it passes | kept |
| every problem is a local one and the take is good everywhere else (nothing under 6) | **mended**: the clip and one instruction to an edit model, three cents a second against forty for a second of Veo. Tried once per take: a mend that will not start falls through to an ordinary retake, carrying the same fix line |
| a problem a prompt can fix (the action, the camera, the framing, the words) | retaken with the fix line ("Important: …") |
| a problem of the model's own (bodies, hands, melting, physics, a face that changes) or the same problem twice from it | retaken on the next model in the router's list |
| three checked takes, or the money would not cover another | the best is kept, with a note to the person, unless it is unsafe or anything is under 4 |
| otherwise | the shot waits for the person (`hold: "shot"`); the other shots carry on |

The frames go to the eye as **one tiled picture** in time order, rather than one at a time: it sees the whole movement at once, which is what
catches a shot that morphs or runs backwards, and it is one image to read instead of five.

**What a mend is trusted with** is a short list, in code: a warped sign or label (`text`), a smear or a floating object (`artifact`), a hand or
a limb gone wrong (`anatomy`), the wrong clothes (`wardrobe`). A melting face, a camera that went the wrong way, an action that never happened
- those are not mended, because an edit model would have to invent the shot again. The clip is named to the model by the **job of ours that
made it**, so nothing of the person's is uploaded or left at an address; only where the model will not work that way do the bytes go, as a data
URL, exactly as a still's do. A retake the money would not quite cover is no longer a reason to settle for a failed take: the film is extended
by itself first, within its caps, and only then is the decision made.

A take that fails at the provider (an error, not a bad picture) is tried again; after two from one model that model is blamed; after four the
shot waits. Failed generations are not billed by OpenRouter. Stills are checked the same way, two candidates for a shot with people, the better
one kept, one more pair with the fix when neither passes.

## 6. The edit

`cut.ts` works out the edit and ffmpeg's arguments; `ffmpeg.ts` runs them on the server (its image has ffmpeg):

* **picture**: every take scaled and padded to the frame (1080p, 720p for a draft), 24 frames a second; plain cuts, a half-second dissolve
  where the shot list says so; a short fade in and out. The finished film is then looked at for a blank stretch in the middle
  (`blackdetect`), which the per-shot eye cannot see by construction - a take that came back black, or a dissolve that went through nothing;
* **sound**: each take's own sound (its lines and ambience, or silence), the voice-over placed at the start of its shot, the music (Lyria,
  through OpenRouter) looped to length and ducked under the voice with a sidechain compressor, the mix brought to -16 LUFS. The mix is
  **listened to first** and then normalised with what that heard, because one pass alone lands about half a unit out, through a limiter
  running at four times the sample rate so it sees the peaks that fall between samples. Then the **finished file** is listened to again: AAC
  adds peaks that no filter could see before encoding, so while it is still over -1 dBTP the sound alone is encoded again, lower, with the
  picture copied across;
* **words**: the lines and the voice-over as a soft subtitle track and an `.srt` beside it.

The voice-over is recorded while the storyboard is drawn (`pipeline/tts.ts`, in the film's voice) and measured: a shot whose words need more
seconds is given them before anything is filmed, so words are never cut to fit.

**And heard back** (`voiceCheck.ts`). A machine reads the line and nobody listens before it is cut in, so every recording is transcribed with
the server's own speech-to-text and compared with what it should say. A number read as another number ("ninety-nine" as "nineteen") always
fails, and so does a line cut short; the second reading writes the numbers out in words, which is what stops a voice engine guessing. Hindi and
Hinglish are the hard part, and are handled in the comparison itself: a Hinglish line written in Latin letters comes back in Devanagari about
half the time, so when the scripts differ the letters are not compared at all - only the numbers, which survive transliteration, and how much
was said. Within one script the words are compared loosely, because Hinglish has no settled spelling. Number words that are ordinary words too
("do", "no", "ek") are read as numbers when the two readings are compared, but never failed on.

**Subtitles are timed to be read.** Every cue is held for the time its characters take to read - counted by script, because Latin, Devanagari
and the Han and kana scripts are read at very different speeds - and no two are ever on screen at once: a cue that would run into the next one
ends where that one starts. Where the recogniser reported word timings, the voice-over's subtitle is timed to the speech rather than the clip.

### Other cuts of the same film

Every take and every still is already ours, so the same film can be cut again for nothing: `POST /v1/cinema/films/:id/edition
{ aspect?, captions? }` adds a row, the next tick makes it, and asking again takes it away (`Film.editions`, at most five).

* **Another shape.** A 9:16 for a feed from a 16:9 film, or a square. It **crops to fill** rather than letterboxing - bars on a phone look
  like a mistake - and the crop leans towards the subject rather than sitting in the middle: `compile.ts subjectBias` reads the character's
  name in the card's own composition and the side named just after it, and the crop moves at most 60% of the way towards that side.
* **The words in the picture**, for the feeds that play without sound: a few words at a time, big, in the lower third, timed to the speech
  where the recogniser gave us the words (`cut.ts capsOf`, `assOf`, drawn by libass). Not the same thing as the subtitle track, which is kept
  as well. The speaker's name is dropped: a subtitle's "Ravi: Lo, garam chai" is read on screen as "Lo, garam chai". Where fontconfig has no
  font for the film's language the words would draw as boxes, so they are left off and the person is told.
* **Bigger** (`POST /films/:id/enlarge`) is the one thing here that is not free: an upscale model charges by the pixel, so a long film costs
  more to enlarge than it did to make. The price is worked out first (`models.ts upscaleUsd`) and a film that will not fit inside its own cap
  is told so plainly instead of being left to pause. Its job id is kept on the film, so a server that restarts waits for the same job rather
  than paying for another.

The film's music is kept with the cut (`Cut.music`, `musicOf`), so cutting the same film again - after a change, or into another shape - never
pays for it twice.

### The editor's package

A film made here ends as one MP4, and a working editor cannot use that: they need every take at full length, the sound on tracks of its own,
and a timeline their program opens, so they can recut, regrade and finish it themselves. **One download** gives them that
(`handoff/`, `GET /v1/cinema/pack/<key>`). At the storyboard it is the pack to plan a shoot with (`shotlist.csv`, `board/S03.jpg`, `animatic.mp4`,
`voice/S03.mp3`, a `README.txt`); once the film is cut it grows into the editor's own: `film.mp4`, `subtitles.srt`, **`takes/S03.mp4`** (the
chosen take of every shot, whole, as it came and ungraded - the handle is still on it), `alternates/S03_alt1.mp4` (the other passed take of a
covered beat), `sound/room.mp3`, `sound/music.mp3`, `sound/S03_spot.mp3`, and the same timeline four ways: `timeline.xml` (Final Cut Pro 7
XML, which Premiere Pro and Resolve import), `timeline.otio` (OpenTimelineIO, Resolve), `timeline.fcpxml` (Final Cut Pro) and `timeline.edl`
(CMX3600, a picture list only - the sound is in the OTIO and XML timelines - for Avid and anything older). The README says which opens in which program, and that the program may ask once where the media is.

* **One reel, four writers.** `handoff/reel.ts` makes the film as a timeline in whole frames at 24 (`reelOf`), and the four formats only
  write it down (`otio.ts`, `fcp7.ts`, `fcpxml.ts`, `edl.ts`), so none of them can round a second differently. The reel is built from what the
  cut uses: the same window of each take (`cut.ts shotWindow`, the one function `service.ts cutShots` calls too, then `holdWindow`), the same
  starts and dissolves (`timeline`), the same place for the voice-over and for each spot sound (`VO_LEAD`, `spotAt`). Tracks: A1 the takes' own
  sound (a take that came back silent, `Take.sound`, is left off it), A2 the voice-over, A3 the spots, A4 the room, A5 the music; the room and the music are laid end to end to the film's length, the last
  copy trimmed, as the film loops them. Their lengths are measured when the package is asked for (`service.ts pack`), else they are as long
  as they were asked to be.
* **The dissolve, in two sentences.** In our cut shot B starts half a second before shot A ends and the two overlap; an editing program wants
  clips that touch and a transition centred on the cut, which is the same picture when the cut is put in the middle of the overlap - A's out
  comes in by half the dissolve, B's in goes later by half, and a transition of the whole length (an even number of frames) sits on the cut, using
  A's frames up to A's real out and B's from B's real in. So every clip ends where the next begins, and the reel ends where its last clip does.
* **Streamed, never built in memory.** `handoff/pack.ts packOf` only decides which files there are; the route sends a STORE-only zip
  (`handoff/zip.ts`, no dependency, UTF-8 names, one date for every entry so the same film is the same bytes, no zip64: refused in words past
  65,000 files or 3.9 GiB) and reads each file from the blob store only when its turn comes, so one entry is in memory at a time and a file that
  is gone is left out rather than ending the download half way. A person opens it by a signed, expiring link of its own (`media.ts signPack`:
  a signature made for packages alone, so a file's link never opens one), and the film is loaded as the owner named in the key. The film's view
  carries the link (`FilmView.pack`) only once there is something to hand over, and the page shows it as a card below the other cuts: "For your
  editor" when the film is done, "The storyboard pack" while it waits at the storyboard.
* **A take filmed as one run** is a take of its own per shot by the time it is chosen (`service.ts`: each piece is stored as its own `Take`
  with its own clip, shot number and key), so the package hands it over like any other.
* **The privacy rule holds here too.** No file name, no word of the README, the shot list or a timeline is a model, a prompt, the checker's
  numbers, a cost, a provider's job or a person's id: files are named for their shot, and the package for the film's title. A test reads
  every name and every text for them.

### The asset bible: the same woman in shot 1 and shot 7, and in the next film

Holding a face still across seven shots is what separates a film from a pile of clips, and holding it across seven *films* is what nobody
else does at all. Three things make it happen, and none of them asks the person for anything:

- **A reference sheet per person and per place**, drawn before any still, and every still of that shot is made from it. That is what keeps
  shot 1 and shot 7 the same woman (section 4).
- **Handing over the storyboard remembers them** (`service.ts remember`). Every person and place the film drew a sheet for is kept - the
  look exactly as written, and **a copy of the sheet under the person's own name rather than the film's**, so deleting the film does not
  take the face with it. Nobody thinks to press Keep before they need it, so it is not asked of them.
- **The next film finds them already there.** The director is told about them and must use their keys, and whatever it writes is then
  overwritten with the kept look, wardrobe, voice and sheet (`plan.ts keepCast`, `keepPlaces`). Ravi is the same man; the stall is the same
  stall. Places are new here: they used to be redrawn each time, which is the thing that stopped a run of films feeling like one world
  (migration `0103_cinema_places.sql` puts them beside people in `cinema_cast`, told apart by `kind`).

What is kept is only what there is a face for: a person seen in a single shot never had a sheet drawn, so there is nothing to hold on to.

### Coverage: the beats the film turns on, shot twice

A real unit shoots a wide **and** a close of the moment that matters and lets the edit choose. The director now does the same: on the two
or three beats the film turns on - and no others - it names a second size in the shot card's `cover`, and that beat is filmed **both
ways**, beside the first take rather than after it (`Step "cover"`, `flow.ts`).

Both are checked by the same eye, and the better of the two is the one that is cut in (`qc.ts afterCheck`: where a beat is covered, a take
that passes no longer wins just for coming back first - the scores decide). The other stays in the film's takes, and the shot's page lists
it, so the person can switch to it.

Three rules keep it from running away with the film: coverage is filmed **only on the first attempt** (a retake is a repair, not more
coverage); it is filmed only when the money covers it, like any take; and a second angle still in the air **holds the cut** - a film does
not go to the edit while one of its two cameras is still coming back.

### The sound of a place

A take brings back whatever sound its model felt like making, and seven of those do not add up to a place. So the film is given its own:

- **One room, under the whole of it** (`compile.ts tonePrompt`, `service.ts tone`). An ambience bed from the places the film visits and the
  mood it is in, looped to length, kept well down (`TONE_LEVEL`) and **ducked under the voice** the way the music is, so a line is never
  fought for.
- **The sounds of what is seen** (`spotPrompt`, `service.ts spots`). Every shot card already says what its shot sounds like - rain on tin,
  chai hitting the glass - and until now that only went into the prompt. Now each is made as its own short sound and laid a beat into its
  shot, so it lands with the picture rather than on the cut. At most `SPOTS_MAX` of them, on the longest shots, because a film with a sound
  on every cut is a cartoon.

Both are asked for as **sound design and not music** (`openrouter.ts makeSound`: no melody, no instruments, no speech), and both are kept -
the room on the film, each sound on its shot - so another shape of the same film, or the words burned into it, costs nothing more. A build
without a sound generator (`CinemaDeps.media.sfx` absent) cuts exactly as it did before.

### One film, not seven clips

Shots come back from whichever model routed best for each of them, and those models do not agree about exposure, contrast, or how warm the
world is. That disagreement is the loudest tell that a film was made by a machine - louder than hands, louder than physics - because no
camera changes its mind between cuts.

So **every take is measured and pulled towards the middle of its own film** (`ffmpeg.ts levels`, `cut.ts gradeOf`). The middle is the
**median** of what the shots measure, not the mean, so one wildly wrong shot cannot drag the film after it. The pull is a share of the
distance (0.65) and is capped (26 of 255 in brightness, 14 in colour, 18% in saturation), and a shot already within 3 of the middle is left
exactly as it came: **a shot that is meant to be dark stays dark**. A film that is near grey all through has no colour to be matched to, so
its saturation is left alone rather than everything being pushed the same way for no reason.

It is measured once and kept on the take, so every later cut of the same takes - another shape, the words burned in - grades for nothing.
`gradeOf` is pure, so what a film will look like can be read off the numbers without running ffmpeg, and `cutArgs(plan, { grade: false })`
leaves every shot exactly as it came.

## 7. Pictures

`pictures.ts`: a cheap model reads the ask (what kind of picture, the words that must be spelled right, the frame, a full description with no
empty words; anyone from the person's cast named in it brings their reference sheet); `imageModels.ts routeImage` picks the model (words →
the models that spell; a face that must stay someone's → the ones that keep a reference; a logo → a vector model, as SVG; a product → the ones
that keep it as photographed); two candidates where faces or words are involved; the eye checks spelling, anatomy and likeness; one more try
on the next model with the fix when none passes; then the best, with a note.

**Resolution.** A model's own default is about 1K, which is what every picture used to come back at. A premium picture now asks for 4K where
the model lists it, else 2K (`imageModels.ts pictureResolution`); a premium film's sheets and stills ask for 2K where listed, because a 1K
still is smaller than the 1080p take it opens (`stillResolution`). Standard and draft keep the default.

**The screen test.** Where two candidates are made anyway and the first model has a live understudy, one is made on the lead and one on the
understudy instead of two on the lead: the same money buys a real comparison, judged by the same eye, and the record (`PictureOut.seen`) keeps
what each came to.

### The right department

A person says what they want in the bot's talk; nobody chooses from a menu. `propose.ts` reads the talk into a **proposal**, and the proposal
names its **kind**, the way a production office sends a job to the right department:

* **a picture** is one still image: a poster, a logo, a product photo, a portrait, a thumbnail, an invitation, an edit of a photo they sent.
  It is not a five-second film, and it costs a fraction of one;
* **3D** is a thing to turn round and look at: a model of an object, a turntable of a product as a render, something "in Blender". It starts
  as a picture of the idea and is built in 3D from the one they like (docs/cinema-3d.md §2a);
* **a film** is anything that moves through time, has sound or tells something: a video, a reel, an ad, a clip.

When their words fit two, the cheaper is proposed and the card says the other is a tap away ("Just a picture instead", "Make it a short film
instead", "Just the picture"): the card holds both, so the tap changes only what is showing, with the same concept, and asks no model. A kind
the model does not name, or names wrongly, is a film, which is exactly what every answer meant before kinds existed. A picture or a 3D idea
has no length (it is not asked of the model and the card shows none), so only a film is refused for lacking one.

Create sends each kind to its own door and draws the result in the talk where it happened. A film is `POST /v1/cinema/films`, as always. A
picture, and the picture a 3D idea starts as, is `POST /v1/cinema/pictures` with the card's words, the shape chosen on it (`aspect`, used
instead of the model's own reading of the words when it is a shape pictures are made in) and the session (`session`, so `madeIn` lists it
for that talk, the one thing a `cinema_pictures.session_id` already held in migration 0102 but nothing wrote). The picture drawn in the talk
offers **Make it 3D** (the same `POST /v1/cinema/scenes { picture }` the 3D page sends) only where this server can render, and **See it in
3D** once it is built. With films off, a film is not proposed and a picture or a 3D idea still is. Nothing is made, and nothing is charged,
until Create.

**The cast.** A person can keep a character from a film (Keep in my cast): their name, look, clothes and sheet, to bring into another film or
picture by name. `cinema_cast`, `POST /v1/cinema/films/:id/cast/:key`.

### Understood before it is drawn

A picture that deserves it is first understood, as a film is before it is written (docs/cinema-treatment.md): `pictures.ts understandPicture` decides
the depth with `depthFor` (none at a draft or with `CINEMA_TREATMENT=off`; light at standard; deep at premium, with a photo of theirs, or when they
said a lot) and makes one call through the picture's own `Think` (cheap for light, strong for deep; capped at 80 and 600 paise; skipped when the
day has less than that left). It is told the frame they chose, the quality, the photos they sent, whether the picture is the first step of a 3D idea
(`for3d` on `POST /v1/cinema/pictures`, sent by the 3D card and the "An idea" box), and the names of their cast. Its cost is the picture's cost.

The brief is written to it (`cinema_picture_read` is shown `tellMaker`, and its purpose stands rather than being decided twice; for an edit the
craft's "what must not change" is the first thing it says). The eye is shown the checks (`tellEye`) and answers `missed`; a picture that misses a
check has not passed, between two candidates the one that misses fewer wins before the scores count, and the one more try is told
`tellRetry(missed)` with the fix. No new tries and no new money beyond the one call. A treatment that is not made, or not usable, changes nothing:
the two calls are byte for byte what they were.

The treatment and the checks the kept picture still misses are kept in `cinema_pictures.treatment` (`{t, missed}`, migration 0137) and read back
through `treatmentFrom`. The picture in the talk and in "Your ideas" carries a closed "How I read it" (`tellPerson`) and, when a check is still missed,
"It may not show: ...". Never a model, a prompt, a mark or a cost.

## 8. Money

The person never sees a cost: no prices, no rupees, no credits. Their plan covers their films, and the money is ours to watch:

* **A budget per film, from the quotes, never shown.** Saying go to the script sets the film's budget to the storyboard's quote (`quote.ts
  boardQuote`: the look frame, the sheets, the stills, the voice-over, and a quarter more for stills the eye sends back); saying go to the
  storyboard adds the film's quote (`filmQuote`: each shot at its model's rate for its seconds, 40% for retakes, the music).
* **Never past the budget.** Before a paid step starts, what it will cost is set aside; a step the budget does not cover is not started.
* **Extended by itself.** When the retakes need more, the service adds a quarter at a time (`extend`), as long as the plan's allowance says
  yes (`enforceQuota`) and it stays under `CINEMA_FILM_MAX_PAISE` for one film (₹1,500 by default) and `CINEMA_DAILY_PAISE` for one person's
  day (₹3,000). Past them the film is paused for today (`hold: "budget"`, a push): its page says it carries on tomorrow, or sooner with a
  bigger plan, and offers the plans. Saying go to a script or a storyboard, and making a picture, ask the plan's allowance first too.
* **Recorded.** Every call is put on the person's usage meter as the "cinema" bot (`chargeUsd`) and on the film (`spentPaise`), at the cost
  OpenRouter reports where it reports one. Writing the script and reading a picture's ask are on the meter but not in the film's budget.
* **Never sent to the app.** The routes answer without budgets, spend or prices (`public.ts`), and the bot's chat never speaks of them.

## 9. What the server answers

Routes in `routes/bots/cinema.ts` (the header lists them all): the overview, a new film, a film, approve the script, approve the storyboard,
add money, a change, try a shot again (on a model the person picks), another cut of the same film (`edition`), the film enlarged
(`enlarge`), stop, delete; keep a character, drop one; a picture (in the shape the card chose and the session it was made in), delete one; and the media route. Every still, take and film is opened by a signed link of ours (`media.ts`, `/v1/cinema/media/<key>?exp=&sig=`, a day), made fresh
each time a screen is drawn; never the storage's own address. The editor's package has a door of the same kind, `GET /v1/cinema/pack/<key>?exp=&sig=`
(`media.ts signPack`): it streams one zip, named for the film's title and sent as an attachment (`application/zip`). Refusals are `{ code, message }`: `cinema_off`, `not_found`, `wrong_status`,
`no_model`, `cinema_film_cap`, `cinema_day`, `quota_exceeded`, `ai_consent_needed`, `bad_photo`, `bad_link`.

**The bot himself.** The cinema bot wears the **director** (`shared/bots/looks.json`): a charcoal cap and a viewfinder on a cord at his
neck. Three moments are his small ones: `c.clap` (he holds the clapperboard up, swings it open and claps it: his Home card, over and over),
`c.frame` (he makes a frame with his hands and finds the shot: the page before the first film) and `c.premiere` (he throws the film up in
the air, once, when one is finished). The parts they are drawn from (`slate`, `clapstick`, `lens`, `filmframe`) are in the catalog too, and
the apps' starter copies are regenerated with it (`TAILZU-FRONTEND/app/src/botTiles/genStarter.mjs`).

**The making, acted out** (`screens/bots/cinemaMaking.ts`). While a film is being made the card in the talk does not show a bar filling up.
It shows **the frame it is being made in** - the very shape that was asked for - and him inside it, doing the job the film is actually at:

| where the film is | what you see |
| --- | --- |
| `writing`, `script` | `c.script`: he writes on the pad, reads it back, screws the page up and throws it, walks out of frame to think, comes back with the one that works |
| `boarding`, `board` | `c.board`: the board is wheeled in while the script is still in his hand; he draws it, leans back on his heels to see whether it reads, goes in again |
| `rendering` | `c.shoot`: the board goes out as the crew come in with the camera and the light, he claps it, and it rolls - the light warm, him watching the frame (`c.shoot.big`: a unit of four) |
| `cutting` | `c.cut`: the crew pack up and go as the bench is wheeled in, and the takes go past him on the monitor, the frames he keeps drifting up out of it (`c.cut.big`: the same four leaving) |
| a picture | `c.sketch`: he draws it at the board, leans back to look at it, and carries the board off when it is done |
| `done` | the film itself, with Watch, Save it and Open it |

The crew are **the same cinema blip, smaller** (`crew_cam`, `crew_lamp`: a camera on sticks and a light on a stand, each with a blip at
0.62 of his height, cap and all). Everything they need is in the catalog as parts - `script_pad`, `paperwad`, `easel`, `monitor` - so the
whole performance is a catalog push, not an app release.

**How big the unit is follows the film.** A one-shot film is a camera and a light; a film of three shots or more gets `c.shoot.big` and
`c.cut.big`, the same two recipes to the second with four of them on the floor, the ones at the back drawn smaller. The rule
(`BIG_UNIT_SHOTS`) is read at both ends, so the crew that walked on is the crew that walks off. They are **two parts, not four**: a
recipe may only put four things on the floor - `WSLOTS` is 4 in every engine that has shipped, the frozen window one included - so a
crew bot's mate is drawn inside the same part, in the same `d` as the first (one shape can hold both their heads, both their caps, both
their eyes, so a second bot costs no shapes at all, and the twelve-shape limit still holds). A bigger unit is also given a **wider
room** - `roomFor` goes from 3.6 of him to 4.4 - which is the same thing as drawing him smaller, and is why the one at the back is
inside the frame even in a 9:16.

**It is one performance, not five.** Once the film is going the person is never shown a new scene: each recipe **strikes the set before
it and wheels in its own**, in the same room, with the same bot. The board rolls in from the right while he still has the script in his
other hand; it rolls out again as the camera and the light walk in; they walk out as the bench comes in; and when the film is there the
frame simply becomes the film. `loopFrom` keeps that changeover out of the loop, so it plays once and then the room settles into its work
for as long as the work takes. What drives it is the server and nothing else: every status move goes through `update()`, which publishes
on the bot's live topic, the session screen is subscribed to it (`live: [botTopic(bot)]`), and the next draw carries the next recipe. The
bot himself is kept by `life: film.<id>`, so he is the same bot across every one of those draws - he does not jump, reset, or start again
when a message arrives in the talk.

**A crowd only where a crowd belongs** (`cinemaMaking.ts` `farBots`, `crowdFor`). A film set is a busy place - the unit at the
camera and other people further back, waiting and watching - and the frame should say so: six pale blips at six depths behind
a full unit, three behind a single camera. Writing a script is not a busy place, and nor is cutting. Those are one person and
a long afternoon, and the empty room behind him is the truth of them, so they get **nobody**. The crowd is drawn into the
frame as an SVG behind him rather than into the recipe: it belongs to the room and not to any one stage, and the recipes have
no slot to spare. Its distance is measured in his own heights, not the frame's, so a narrow frame reads as a narrow room with
them close behind instead of a tall one with people floating in the air.

Five things hold the staging together, and a new recipe has to keep them:

- **The engine already stands him a fifth to a third of the way in** (`core.ts` `setup()`: `w * (0.2 + rand * 0.12)`), so the floor to his
  right is the set and no recipe needs to walk him there. It must not: a ground prop's `x` is bot-heights **forward** of him, so the moment
  he turns, everything on the floor jumps to his other side. Only `c.script` walks, and it carries nothing.
- **`walk`'s `x` is a share of the stage, not bot-heights** (`dx` is bot-heights, from where he began). Worth knowing before writing one.
- **A lean that changes direction walks him off his mark.** He steps to catch himself when he leans in and does not step back
  when he leans out, so an alternating lean ratchets him across the floor a step a loop, dragging the set with him (every
  ground prop hangs off his hip). The catalog has known this since `sweat` ("he stays at it: leaning in would walk him off"),
  which holds itself with a `walk toward: start`. Over a ten-second recipe that is not enough: `c.board` and `c.sketch` keep
  **one small lean, held**, and appraise the work with a `tilt` of the head instead.
- **Every making recipe opens with the same mark** (`walk x 0.22`, held for the whole recipe). The engine stands him anywhere
  from a fifth to a third of the way in (`setup`: `w * (0.2 + rand * 0.12)`), which is fine for a bot on his own and no good
  at all when a set is placed from where he stands. One mark for all of them also means a handover moves nothing: he is
  already standing where the next recipe wants him.
- **Particles are the only real physics on the floor, and they are small.** A thrown page or a passing frame carries gravity,
  drag, spin and `floor` (it lands and bounces at 0.42), which is what makes the throw and the takes read as weight rather
  than animation. A part at `size` 1 is a fraction of his height, though, so anything left *resting* on the floor of a card
  this size is a three-pixel speck at the very bottom edge: litter that builds up through a loop was tried and dropped. Keep
  the physics for things in flight.
- **The room is kept a fixed number of him wide**, whatever the frame's shape, by `makingFrame`'s `size` (`min(h * 0.52, w / roomFor(moment))`).
  That is what lets one recipe play in a 16:9 frame and a 9:16 one: the marks the crew walk to are in bot-heights, and the room is always
  the same number of them across. A build that draws no bot gets the frame alone, in the film's shape, which is still the truth of it.

**The screens** (`experience/bots/screens/bots/cinemaPage.ts`, `cinemaScreens.ts`; drawn by the apps from the server, no app release):

* **Home** (`screens/shell/home.ts`): a card of its own among the first tiles, wherever the bot is on, with the director clapping his board
  and the line "Makes your films and pictures".
* **The bot's page** (`bots.bot`, slug `cinema`): **the director's own card** over the page, the way the postie's and the Oracle's sit over
  theirs - the one film worth knowing about and him doing what matches it: the board clapped for a film that needs a decision (Open it), the
  film thrown in the air for one that is ready (Watch it), the frame found with his hands while one is being filmed (See how it's going).
  One director to a page: this card, or the invitation at the bottom when there is nothing at all. Then the films waiting for the person (a
  script or a storyboard to approve, a shot to look at, today's limit); a new film (their words; Length, Frame and Quality as segmented
  controls; Write the script); a picture; the other films with their first still; the pictures; the cast.
* **A film** (`bots.cinema.film`, params `f`): the title and where it stands, then the decision as one card at the top (Make the
  storyboard; Film it; paused for today, with the plans; the finished film's still with a play mark, Watch, Download, Share or Copy link, the
  subtitles; or what is happening now). Then, once it is cut, **Other cuts of this film**: the ones already made, each ready to watch and
share, and below them the ones that can be - Vertical, Vertical with the words in the picture, Square, this shape with the words - each one
press and no price, and pressing one again takes it away; and one row for the big version. Below them **For your editor** (the package: every
take, the sound on its own tracks, the timeline), or **The storyboard pack** while the film waits at the storyboard, each one Download. Then the script (the look, who is in it, the shots as a numbered list) or
  the storyboard as a grid of stills (four across in the window, two on the phone), each tile with its number, size, seconds, a mark for where
  it stands and what happens. A change to the whole film; the cast; the notes; Stop and Delete.
* **A shot** (`bots.cinema.shot`, params `f`, `n`): its still, large; where it stands; its card in full (what it is for, what happens, the
  acting, the camera, the frame, the light, the air, how it ends, the lines, the voice-over, the sound); the takes, each with what the
  checker said in words ("Sent back: her hand passes through the glass"); Try again when it gave up; a change to this shot only.

**What the person never sees.** The models, the prompts, the provider's jobs, the models a retake passed over, the fix lines, the
checker's numbers and every cost stay on the server: the routes answer with the film as the person sees it (`public.ts publicFilm`, `publicPicture`), so
not even the app's traffic carries them. A shot that cannot be made says what to change ("Spoken lines can't be filmed at this quality"),
never which models there are; a provider's own error text is never shown. The bot's chat is told never to name the models either. The
prompts are our craft, and the models are ours to change from one day to the next.

The render check draws the whole flow on both clients, Home to the finished film, from `scripts/bots-render/samples/cinema.ts`:
`cd tulmi && npx tsx scripts/bots-render/showcase.ts --only cinema`.

**Pushes** (`push/defaults.ts`): `cinema_board` (the storyboard is ready), `cinema_hold` (the film waits for you), `cinema_ready` (the film is
ready), each opening the film's page; quiet in quiet hours, none with the bot turned off; never a word of the film but its title.

**The chat.** The bot's chat runs the usual loop with no tools and the person's films and pictures as its knowledge (`digest.ts`): it can say
what is waiting and why, and points to the page to make or change anything.

## 10. Privacy

* What a person types for a film or a picture, and the photos they send for an edit, go to OpenRouter and the model's maker to make it. Their
  AI consent is asked first (every step runs as them, through the server's guarded fetch). Video generation is not covered by OpenRouter's zero
  data retention.
* Reference images and first frames are sent as data, never as links to our storage. (The edit desk may lend a video model a signed address
  for minutes: docs/edit.md.) Nothing here logs a prompt, a picture or a link.
* The films, takes and pictures are the person's: in R2 under their own folder, rows readable by the server alone, deleted with the film or the
  account (`forAccountDelete`).
* The director refuses real people's likenesses, brands they did not ask for, sexual content involving minors, gore and hate; the eye marks an
  unsafe take, which is never kept.

## 11. Configuration and deploy

| Setting | |
| --- | --- |
| `CINEMA` | `true` puts the bot among the bots (needs `BOTS`) |
| `CINEMA_FILMS` | films and clips, on by default; `false` leaves the bot as pictures and 3D, and stops every film where it is |
| `CINEMA_MEDIA_SECRET` | signs the media links (secret); not set, a secret is made at each start |
| `CINEMA_FILM_MAX_PAISE`, `CINEMA_DAILY_PAISE` | the caps (above) |
| `R2_*` | where the files live; without R2 they are kept in memory and a restart forgets them |

Migration 0089 (`cinema_films`, `cinema_pictures`, `cinema_cast`). Migration 0135 (`cinema_model_record` and the function
`cinema_model_seen` that adds to it in one statement; server key only, no person in it). DEPLOY.md, "Cinema", has the steps.

## 12. Tests

`tulmi/tests/cinema-*.test.ts`, none of which needs a key or the network:

* `cinema-engine`: OpenRouter's lists read (prices in all three forms, frames, sound), the router's hard rules and choices, the one-job
  models found by their job with their own prices, the request for a take in each of its shapes (a still as frames; a clip of ours named by
  its job; a clip or a recording as references; an enlargement), the prompts (refs and their roles, empty words, endings, Kling's lines,
  Seedance's timeline, the caps), the fingerprints, the prices
* `cinema-flow`: the eye's verdicts and what follows a check, the mend and what it is trusted with; the order of work, the money left, the
  holds, a change that remakes only what it touches; which shots can be filmed as one take
* `cinema-plan`: a model's script made safe; the director asked once more, a one-shot note changing one shot, sheets kept through a revision
* `cinema-record`: the pass rate and its prior, a model's form and its bounds, an understudy earning its part, the routers taking the record
  (a close call flips, a clear one does not), the store's counts, and the admin's door (the service writing the record down is in
  `cinema-service`)
* `cinema-routing`: the routing table for each archetype shot and kind of picture at each tier, pinned from the lists of 10 Dec 2026
* `cinema-pictures`: reading an ask, two candidates, a retry on the next model, a logo as SVG
* `cinema-propose`: what the bot thinks they want, read from the talk; a card only when ready; the length and the shape clamped; the right
  department (a film, a picture or a 3D idea read from the answer, a film when it is not said, a picture or a 3D idea needing no length, a
  film still refused without one, the shape defaulted by kind)
* `cinema-session-page`: a session's screen, on the phone and the window: the talk, the dotted line, the film as it stands; the card for each
  kind (a picture's has no length, a 3D idea's says a picture comes first, a film's is as it was), what Create sends, the line to the
  neighbouring kind, and Make it 3D on a picture only where this server can render
* `cinema-cut`: the timeline, the reading time and the overlap of subtitles, the captions a few words at a time and the ASS they are written
  to, the crop that leans towards the subject, the two-pass loudness and the peak readers, where a film goes blank, and, where ffmpeg is
  installed, a real cut of three clips with a voice-over and music, the same takes cut to another shape, the words drawn into the picture (and
  left off when no font can draw them), one take cut apart at the beats, a tiled contact sheet, and a loud film measured after encoding to
  prove it comes in under the ceiling
* `cinema-voice`: the voice-over heard back - numbers across English, Hindi and Hinglish, a line heard in another script, a line cut short
* `cinema-store`: the store's ownership and the account's deletion; signed links
* `cinema-service`: a whole film with every model faked, from the idea to the cut, a failed take retaken, a take mended instead of filmed
  again (and filmed again when the edit model will not take it), a mouth driven by our own recording (and the ordinary way when the lip-sync
  model will not take it), another shape cut from the same takes with nothing spent, the music not paid for twice, the film enlarged and one
  too long refused, a late change, the caps, a picture (and one made in a session listed for that session alone, in the shape chosen)
* `cinema-handoff`: the editor's package - the reel (adjacent clips, the dissolve against `timeline()`, in and out equal to `editWindow`, sounds
  placed, the room and music laid to length), each timeline format on a fixed reel, the shot list as safe CSV, the zip read back (names, sizes,
  checksums, `unzip -t`), what is in the package at the storyboard and once cut, that no name or word of it is a model, a prompt, a price or an
  id, and the door (a signed link opens it; a tampered, expired or borrowed one does not; nobody else's film is reachable)
* `cinema-routes`: the doors off and on, refusals, the allowance, photos, links, the bot among the built-ins and the front door's pick
* `cinema-page`: the page and the film page at each step, on the phone and the window, through the app's linter

## 13. Still to come

* **A first live run** (December 2026) proved the paths end to end on the real API: a still (Gemini 3.1 Flash Lite, 4 seconds, $0.03,
  JPEG), a take from it (Veo 3.1 Lite, 4 seconds of 720p with sound, 43 seconds to make, $0.20, the pour, the steam and the face held), and
  music (Lyria clip, 30.8 seconds of MP3 in 16 seconds, $0.04). It found three things the code did not know, all fixed: sound comes back
  **only as a stream** (`openrouter.ts soundOut`, `parseAudioStream`: the music and the sounds had never worked), **ByteDance's face rule**
  (above), and stills that are JPEG. It stopped at the account's credit, so the craft scores and the eye's thresholds are still to be
  tuned on a run of real films, and the mend, the lip sync and the enlargement are still to be tried live.
* Seedance's draft-then-final mode where OpenRouter offers it, and its cheaper rate with a video input (`video_tokens_with_video_input`),
  which would make a mend cheaper still on that family.
* A hook score for the first two seconds. The research here is real but narrow: engagement is predictable as **one number** - the chance a
  viewer watches past five seconds - at about 0.71 Spearman on a 120,000-video corpus (SnapUGC, ECCV 2024), and plain CLIP features reach
  0.677 against the winner's 0.707, so a small head on a CLIP embedding would do. A drop-off *curve* from the picture alone is not predictable
  by anything published. Saliency (where the eye goes) is worth more per rupee: TASED-Net is MIT-licensed, 82MB, and properly benchmarked, and
  the per-frame entropy of its map is a cheap flag for a shot that directs the eye nowhere. Memorability and "neural response" are not worth
  having: every usable model is research-only or non-commercial, and the one real brain-response model predicts fMRI at r≈0.21, which says
  nothing about whether a film holds anyone.
* OpenRouter's completion webhooks instead of polling; an in-app player (the Bots kit has no Video node yet: Watch opens the film).
* A rough-cut pass that trims or drops shots before the cut.

## 14. Ideas borrowed

From open projects and guides, ideas only, no code: dependency-aware scheduling and choosing between two keyframes with a judge (HKUDS/ViMax,
MIT); per-model prompting rules, the ending named, empty words dropped (smixs/visual-skills, CC BY 4.0; Square-Zero-Labs/video-prompting-skill,
Apache-2.0); a single style frame for every still (wind-comic, MIT); separating a prompt problem from a model limitation when retaking (VISTA);
audio-first timing (fal-ai-community/skills, MIT); the reading time of a subtitle and never two at once, and mending a clip rather than
remaking it (lemomo-ai/lemo-opuscar, MIT code with CC BY-NC docs - the ideas, written here from scratch).
