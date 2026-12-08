# Subtitles

In the cinema bot, a person gives a recording (up to an hour) or a video (up to 30 minutes) and picks a language. They get subtitles
back, timed to the words:

* **in any of the 35 languages** (`cinema/dub/types.ts` LANGUAGES, Hinglish among them), or in the language spoken;
* **timed from the words themselves**: every cue starts when its first word is said and is moved onto the voice where the sound shows
  it. No model touches a time;
* **proofread**: what the recogniser misheard is put right from the whole transcript, with the names the person gave spelt their way;
* **as files for any editor, player or platform**: `.srt` and `.vtt`, plus the original language's when translated;
* **for a video**:
  * the video with the subtitles as tracks you can turn on and off. The picture and sound are copied bit for bit;
  * and, when asked (on by default), a captioned video with the subtitles drawn into the picture.

Code: `tulmi/src/cinema/subs/`.

## How someone uses them in their films and clips

The result screen says this too, under "Using them".

| Where | What to take | How |
|---|---|---|
| Premiere Pro, DaVinci Resolve, Final Cut, CapCut | `.srt` | Import it. It lands on the timeline as timed captions they can restyle, move or edit. |
| YouTube, Vimeo, Facebook | `.srt` or `.vtt` | Upload it as the video's subtitles. Viewers turn them on, and they're searchable. |
| VLC, QuickTime, a phone's player, sending the file | the video with subtitles | The tracks show under the CC button. The asked language is on by default and the original is the second track. |
| Reels, Shorts, TikTok, WhatsApp | the captioned video | These apps don't show subtitle tracks, so the words are drawn into the picture. A vertical clip's sit higher, clear of the app's buttons. |
| A web page (`<video>`) | `.vtt` | `<track kind="subtitles" src="….vtt">`. |

## What the person sees

The cinema bot's page has a "Subtitle a video" card. Its screen (`bots.cinema.subtitles`, `screens/bots/cinemaSubs.ts`) has three
states:

* **Start**:
  * the language: As spoken, the common ones as chips, and More for all of them;
  * names in it (optional: people, places, brands);
  * Draw them into the video too;
  * Pick a video, or Pick a recording.
* **Working**: the steps ticking off. They can leave. A push (`cinema_subs_ready`) says when it is done.
* **Result**:
  * the files, which save with a proper name, `<video>-<language>.srt`;
  * Using them;
  * Worth knowing (what it could not do, in words);
  * every cue with its time, with the original under a translation;
  * Subtitle another, and Delete.

## The steps

Each step saves the row before the next starts, so a server that restarts carries on (`SubtitleService.recover`, run a minute after
start).

| Step | What |
|---|---|
| reading | Probes the upload, refuses one too long or silent, and keeps a small copy of its sound (mono 16 kHz) for the recogniser. |
| transcribing | Every word with its start and end time and its speaker (`DUB_STT_MODELS`, the dubbing studio's recognisers, diarized where they can be). The names the person gave go as key terms. A recording over 10 minutes is heard in parts, each cut at the quietest moment near its end, and each part's words are put back at their own time. The words become cues (`cues.ts` cuesOf), and each cue's edges move onto the voice (snapToVoice). |
| proofreading | Role `sub_proof`. Only the cues it changed come back, and a change is used only if it is a correction: within 40% of the letters and about the same number of words. A rewrite keeps what was heard. |
| timing | Each cue is re-broken into lines and timed for reading (timeCues). |
| translating | Only when another language is asked for. Role `sub_translate`: each cue, with the cues before it, condensed to its `max` (what can be read in its time on screen) the way subtitlers condense. Cues it dropped are asked for once more, then keep the original with a note. The translation keeps the original's timing exactly. |
| finishing | `.srt` and `.vtt` (and the original's), the checks (cues, the fastest read, how many corrected), the video with subtitle tracks, and the captioned video. If a video step fails, the files are still given and the person is told. |

## How a cue is made

These are the rules a broadcaster checks (`cues.ts`), all applied in code:

* **Lines.** At most 2 lines of 42 characters, or 16 in Chinese, Japanese and Korean. A vertical video gets 30 (12 for CJK) so the lines
  fit across it. Lines are balanced and broken after punctuation, never after a little word ("the", "of", "and").
* **Breaks.** A new cue for another speaker and after a pause of 1.2 s. Otherwise the best set of breaks over each stretch of speech is
  chosen, not the first that fits. It prefers a sentence's end, then a comma or a pause, and avoids cues that flash by or ask to be read
  faster than 17 characters a second (9 for CJK).
* **On the voice.** A cue's start moves onto where the sound shows the voice starts (up to 0.25 s earlier), and its end onto where it
  stops (up to 0.3 s later). It never moves past a neighbour's words. Under music the sound rarely shows an edge, and nothing moves.
* **Time on screen.**
  * At least 5/6 s, and long enough to read.
  * It lingers up to 0.6 s after its words when nothing follows, and never runs past the end of the recording.
  * Two frames before the next cue, and a gap under 0.5 s is closed so it doesn't flicker.
  * For a video, every edge falls on a frame.
* **Drawn in.** The captioned video's look is sized to the picture: type at 5.6% of the height (6.4% of the width when vertical),
  white with a dark outline and soft shadow, centred at the bottom, or 20% up on a vertical clip. Lines are re-broken for that width.
  Nothing in the words can act as markup.

## Models and money

| Config | Default | Notes |
|---|---|---|
| `CINEMA_SUBS` | true | Off: the card is not shown, the bot does not offer subtitles, and `/v1/cinema/subtitles` answers `404 subs_off` (`cinema/switches.ts` subsOn). Independent of dubbing, which is off for now. |
| `CINEMA_SUBS_MAX_PAISE` | 30000 (₹300) | The most one job may spend. An hour of sound, proofread and translated, is far under it. |
| `DUB_STT_MODELS` | shared with dubbing | Tried in order, with speakers first, then without. |

The proofreader and the translator are on the strong tier. As a rough guide, a 10-minute video costs well under $0.50: transcription is
about $0.04, and the rest is the two text passes. Every call is made as the person: their AI consent is checked, and the cost is charged
to them as it is spent (`usage/cost.ts` chargeUsd). Their plan's allowance is checked before a job starts. Two jobs can run at a time
per person.

## Routes

```
GET    /v1/cinema/subtitles       -> { languages: [{ code, name }], jobs: [SubView] }     newest first, 20
POST   /v1/cinema/subtitles       { media, language?, spoken?, burn?, terms? } -> 202 SubView
GET    /v1/cinema/subtitles/:id   -> SubView
DELETE /v1/cinema/subtitles/:id   the job and every file it kept
```

* `language` absent, `""` or `"same"`: the language spoken.
* `spoken`: the language it is in, when known. It helps the recogniser. Hinglish is heard as Hindi.
* `terms`: names and words in it, as a list or comma-separated.
* A SubView carries no owner, no upload id, no model names and no file keys. Its files are signed links.
* A subtitle file, or any cinema file asked for with `dl=1`, is served as a download. `as=<name>` names the file; the extension is always
  the key's own.

## Storage and privacy

The row is `cinema_subtitles` (migration 0129). Its `plan` holds the cues in both languages and the keys of the files. The files are kept
with the cinema bot's other files, under `u/<person>/cinema/subtitles/<job>/…`. Deleting the job, or the account, removes the row and
every file. The sound goes to the recogniser and the words to the proofreader and translator only to make that person's subtitles.

## Tests

* `tests/subs-cues.test.ts`: the rules.
* `tests/subs-service.test.ts`: the whole run over fake ports.
* `tests/bots-door.test.ts`: asking for subtitles reaches the cinema bot.
* The prompt fixtures `evals/sub_proof.jsonl` and `evals/sub_translate.jsonl`.

## Measured, and not yet proven live

Run on 5 Dec with real ffmpeg, on a 1280×720 video and a 1080×1920 phone video (stored rotated):

| Check | Result |
|---|---|
| Picture and sound in the video with subtitle tracks | identical to the original (stream checksums equal), with the phone video's rotation kept |
| Tracks | Hindi (default) and English, tagged `hin` and `eng` |
| Captioned video | same frame count (175 and 210), frame rate and upright size as the original |
| Drawn-in Devanagari | conjuncts joined correctly; English on two balanced lines; the vertical clip's subtitles larger and higher |

The recogniser, proofreader and translator could not be run live: the OpenRouter account was out of credit, and even the free
recogniser was refused. Their request shapes are the dubbing studio's, which was tried live on 4 Dec. Whatever they answer is held to
shape, so a provider answering differently gives an honest failure or note, never broken files.
