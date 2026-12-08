# Dubbing

In the cinema bot, a person gives a video (up to 5 minutes) or a recording (up to 10) and a language. They get it back speaking that
language:

* **in the voices of the people in it**: each speaker's voice is cloned from their own lines;
* **without touching the clip**: the picture, its timing, music, effects and room stay exactly as they were. Only the voices change, and
  where lip-synced, only the mouths;
* **sounding like them, not like an AI**: each line is cloned from how that person said that line, so it carries the same feeling;
* **with each line fitted to its time**: the translation is written to the length of the line;
* **with the lips re-synced** (video, on by default) where someone is seen speaking;
* **with subtitles** in the new language, as a track in the video and as a separate .srt file.

There are 35 languages (`cinema/dub/types.ts` LANGUAGES), Hinglish among them. Code: `tulmi/src/cinema/dub/`.

**Off for now** (`CINEMA_DUB=false`, the default since 6 Dec). Off, nothing offers a dub: the card is not shown, the bot neither
describes nor offers dubbing (asked to dub, it says so and offers subtitles in that language), the front door sends nobody to it for a
dub, and `/v1/cinema/dubs` answers `404 dub_off`. Dubs already made stay in their rows. `CINEMA_DUB=true` turns all of it back on
(`cinema/switches.ts` dubOn is the one place that answers).

## What the person sees

The cinema bot's page has a "Dub a video" card. Its screen (`bots.cinema.dub`, `screens/bots/cinemaDub.ts`) has three states:

* **Start**: the language (the common ones as chips, More for all of them), a Re-sync the lips switch, Pick a video and Pick a recording.
* **Working**: the crew's steps ticking off. They can leave. A push (`cinema_dub_ready`) says when it is done.
* **Result**: Open the video (or the audio), the audio alone, the subtitles. Then what it could not do, in words ("1 shot keeps its
  original picture: …"), every line in both languages with who says it and whether it is on screen, Dub another, and Delete.

## The crew

The pipeline works the way a dubbing house works a film. Each step saves the row before the next one starts, so a server that restarts
carries on from where it was (`DubService.recover`, run a minute after start).

| Step | Who | What |
|---|---|---|
| reading | producer | Probes the upload. Refuses one that is too long, silent, or that would cost more than one dub may (`CINEMA_DUB_MAX_PAISE`). |
| separating | sound engineer | Splits the sound into speech, music and effects (`DUB_SEPARATE_MODELS`, one call for up to 5 min). |
| transcribing | transcriber | Every word, its time and its speaker, from the speech track alone (`DUB_STT_MODELS`, diarized). Sound events (a laugh, a sigh) are kept with their times. |
| listening | dubbing director | Each original line is heard (role `dub_listen`, a model that hears audio) and written down as how it was performed: emotion, strength 1–5, delivery, and any sound in it. |
| spotting | spotter (video) | Finds the cuts (ffmpeg scene score). A vision model looks at a frame of each shot and says which shots show a person speaking with a readable mouth. The lines in those shots are ON. |
| adapting | dialogue adapter | The whole script at once (role `dub_adapt`, strong tier), each line written to its own character budget at the target language's pace. ON lines are written to the original length and, where possible, to similar mouth shapes. Each line gets a few words of direction, and its words carry the feeling it was heard with. |
| casting | casting director | Up to 18 s of each speaker's longest solo lines, cut from the speech track. This is the fallback reference; each line normally gets its own (see below). |
| recording | voice actors, sync editor, dubbing director | Each line in the speaker's voice, cloned from that same line as they said it (`DUB_VOICE_MODELS`, 4 at a time), directed with how it was heard performed. A take that needs more than 1.06× to fit is spoken again faster by the voice model (up to 1.3×) rather than stretched. Then it is fitted: an ON line may be sped up to 1.15×, an OFF line to 1.25×, and may use the silence after it. A take that still runs long goes back to the adapter once, with how many seconds too long it was. Then the whole voice track is transcribed and each line compared with what it was meant to say; a line with missing words or a wrong number is recorded once more. Each take is set to the level of the line it replaces and, when the voices were lifted out, given the speaker's recorded tone (EQ matched to their original lines). |
| mixing | re-recording mixer | The original sound, untouched, everywhere the original voices are not. Under the original voices: the separated music and effects, lined up with the original to the sample and level-matched. The new voices on top. No loudness change. A FLAC master and a 320k MP3. |
| syncing | lip-sync artist (video, if asked) | Each ON shot (up to 20 s around its lines) goes with its new voice to a lip-sync model (`DUB_LIPSYNC_MODELS`). The shots with the most visible speech go first, within what the spending limit leaves. A result is used only if it has the right length (±0.6 s) and only the mouth changed (see below). Otherwise the shot keeps its original picture, and the person is told. |
| finishing | — | When no shot was synced, the original picture is copied untouched. Otherwise the original frames are kept and only each synced shot's mouth box is laid over them. Then the new sound and the subtitles as a `mov_text` track, with language tags. The result is checked against the original (length within 0.1 s, likeness ≥ 0.95) and given without the mouths if it fails. |

## The clip is never changed

The rule is that nothing in the clip changes except the voices and, where lip-synced, the mouths. Code holds to it; no model is trusted
with it.

**Picture.**

* No shot is synced: the video stream is copied, bit for bit.
* Some shots are synced: each result is first read against the clip it was made from (`signal.ts` readSync). It is lined up by frame
  (±3), then the pixels that changed are found.
* The result is used only if all of these hold. Otherwise the shot keeps its picture and the person is told why.
  * The change is one region, padded by 20%, no more than 35% of the frame.
  * Outside that region the picture moved by no more than 3 levels.
  * Stray changes are under 8%.
  * The provider did not regrade or re-encode the whole frame.
* Only that mouth box, feathered at its edge, is laid over the original frames, and only during the lines.
* Every other pixel, the frame size, frame rate, timestamps, rotation and colour tags come from the original. They are encoded at
  near-lossless quality (x264 CRF 12, about 50 dB PSNR).

**Sound.**

* The original track is read from the upload itself and kept sample for sample outside the stretches where the original voices are:
  the music between lines, the effects, the room, a laugh.
* Under the voices, the separated bed is used only after it has been lined up with the original (lag and level from the parts with no
  speech). If it does not match well (correlation < 0.5), the dub is carved over the original instead.
* The joins are 150 ms gain ramps, applied per channel.
* No loudness normalisation; a peak limiter with no look-ahead, so nothing shifts in time.
* A line that could not be recorded keeps its original voice rather than going silent.

**Voice.**

* Each line is cloned from 6–14 s of the same speaker: the line itself first, then their nearest clear lines within 25 s. An angry line
  is cloned from angry speech, a whisper from a whisper.
* Each line is given direction from how it was heard performed (`dub_listen`), and the adapter writes the words to the same feeling.
* A take that needs more than 1.06× to fit is spoken again faster instead of being stretched, so the voice doesn't get the
  time-stretched sound.
* Each take is put back at the level of the line it replaces (from −18 to +12 dB). When the voices were separated, it is also EQ
  matched in third-octave bands to that speaker's original lines, so it sits in the same room and microphone.

Measured on real files with ffmpeg (4–5 Dec):

| What | Result |
|---|---|
| Sound outside the original voices, against the original | −120 dB difference (identical), same length to the sample |
| Seam inside a voice stretch, bed against the original | −47.8 dB |
| Picture, synced shot: frames, fps, size, timestamps | identical to the original |
| Picture outside the mouth box | ≈ 50 dB PSNR |
| Rotated phone video (90°) | read upright, finished upright, likeness 0.997 |
| A real clone, level and tone matched to the original speaker | level within 0.7 dB, tone distance 2.0 → 1.7 dB |

### When the voices can't be lifted out

This happens when separation fails, the separated bed does not match the original, or the sound is longer than 5 minutes. The dub is then laid over the original sound ("carve"): the
original drops to 12% under each new line and comes back between lines, with 150 ms ramps so it never clicks. Outside the lines it is the original, untouched. The person is
told.

## Models and money

Everything goes through OpenRouter (`OPENROUTER_API_KEY`):

| Config | Default | Notes |
|---|---|---|
| `DUB_STT_MODELS` | `elevenlabs/scribe-v2,microsoft/mai-transcribe-2.5,fish-audio/transcribe-1-pro` | Tried in order. Without diarization only when none can diarize. |
| `DUB_VOICE_MODELS` | `fish-audio/s2.1-pro,fish-audio/s2-pro` | Zero-shot cloning from a reference clip and its transcript. |
| `DUB_SEPARATE_MODELS` | `bytedance-seed/seed-audio-1-5` | `separate_tracks`. Empty: always carve. |
| `DUB_LIPSYNC_MODELS` | `heygen/heygen-avatar-6,heygen/heygen-avatar-6-turbo` | Through `/videos` with the shot and its voice as signed HTTPS links (data URLs are refused). Empty: no lip-sync. |
| `CINEMA_DUB_MAX_PAISE` | 150000 (₹1,500) | The most one dub may spend. Lip-sync stops at it. |
| `CINEMA_DUB` | false (off for now) | Off: nothing offers a dub and `/v1/cinema/dubs` answers `404 dub_off`. `true` turns it on. |

Prices are read from OpenRouter's model lists every 6 hours (`dub/index.ts` dubPrices). As a rough guide, a 1-minute video with lip-sync
costs about $5, almost all of it lip-sync at about $0.10 a second of synced picture. Without lip-sync it costs about $0.25. Every call is
made as the person: their AI consent is checked, and the cost is charged to them as it is spent (`usage/cost.ts` chargeUsd). Their plan's
allowance is checked before a dub starts.

## Routes

```
GET    /v1/cinema/dubs        -> { languages: [{ code, name }], dubs: [DubView] }   newest first, 20
POST   /v1/cinema/dubs        { media, language, lipSync? } -> 202 DubView           one dub at a time per person
GET    /v1/cinema/dubs/:id    -> DubView
DELETE /v1/cinema/dubs/:id    the dub and every file it kept
```

`media` is an upload's id (`/v1/files`). A DubView carries no owner, no model names and no file keys. Its outputs are signed links.

## Storage and privacy

The row is `cinema_dubs` (migration 0128). Its `plan` column holds the crew's work: the lines in both languages, the takes, and the shots.
The files are kept with the cinema bot's other files: `u/<person>/cinema/dubs/<dub>/…` (mix, stems, voice samples, takes, shot clips, the
outputs). Deleting a dub, or the account, removes the row and every file. The person's voice samples go to the voice model only to speak
their own lines in their own dub. The shot clips and their voices reach the lip-sync provider through links that expire after 6 hours.

## What is checked by code, not trusted

* The adapter's answer is held to shape (`ask.ts` readAdapted). A line it dropped keeps its original words rather than going silent.
* A shot the spotter did not answer for is OFF. That is the cheaper mistake: the line is still dubbed, just not re-synced.
* Every take is heard back.
* Every synced shot is compared with its original, pixel by pixel. Only its mouth is used.
* The finished file is compared with the original before it is given.
* Tests: `tests/dub-script.test.ts` (the pure script), `tests/dub-signal.test.ts` (the measurements), `tests/dub-service.test.ts`
  (the whole run over fake ports), and the prompt fixtures `evals/dub_adapt.jsonl`, `evals/dub_spot.jsonl` and `evals/dub_listen.jsonl`.

## Not yet proven live

On 4 Dec the free speech models were tried live: Fish transcription with speaker tags, and cloned speech from a Hindi reference. Both work.
The paid transcribers, separation, the listening model and HeyGen lip-sync were refused because the account was low on credit. Their request shapes follow
OpenRouter's documentation. The checks above (length, likeness, hear-back) are there so that a provider answering differently than
documented gives a dub with an honest note, not a broken file. Whether Avatar 6 keeps the original footage is not documented. Either way, only its mouth box is used. If it changed more than the mouth, the shot keeps its picture and the
person is told.
