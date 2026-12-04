# Dubbing

In the cinema bot, a person gives a video (up to 5 minutes) or a recording (up to 10) and a language. They get it back speaking that
language:

* **in the voices of the people in it**: each speaker's voice is cloned from their own lines;
* **over the original music and sound**: the voices are lifted out and the music and effects (the M&E bed) stay as they were;
* **with each line fitted to its time**: the translation is written to the length of the line;
* **with the lips re-synced** (video, on by default) where someone is seen speaking;
* **with subtitles** in the new language, as a track in the video and as a separate .srt file.

There are 35 languages (`cinema/dub/types.ts` LANGUAGES), Hinglish among them. Code: `tulmi/src/cinema/dub/`.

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
| transcribing | transcriber | Every word, its time and its speaker, from the speech track alone (`DUB_STT_MODELS`, diarized). |
| spotting | spotter (video) | Finds the cuts (ffmpeg scene score). A vision model looks at a frame of each shot and says which shots show a person speaking with a readable mouth. The lines in those shots are ON. |
| adapting | dialogue adapter | The whole script at once (role `dub_adapt`, strong tier), each line written to its own character budget at the target language's pace. ON lines are written to the original length and, where possible, to similar mouth shapes. Each line gets a few words of direction. |
| casting | casting director | Up to 18 s of each speaker's longest solo lines, cut from the speech track, become the reference their voice is cloned from. |
| recording | voice actors, sync editor, dubbing director | Each line in the speaker's cloned voice with its direction (`DUB_VOICE_MODELS`, 4 at a time). Each take is trimmed and fitted: an ON line may be sped up to 1.15×, an OFF line to 1.25×, and may use the silence after it. A take that still runs long goes back to the adapter once, with how many seconds too long it was. Then the whole voice track is transcribed and each line compared with what it was meant to say; a line with missing words or a wrong number is recorded once more. |
| mixing | re-recording mixer | The voices over the bed, high-passed, loudness-normalised to −16 LUFS / −1.5 dBTP. |
| syncing | lip-sync artist (video, if asked) | Each ON shot (up to 20 s around its lines) goes with its new voice to a lip-sync model (`DUB_LIPSYNC_MODELS`). The shots with the most visible speech go first, within what the spending limit leaves. A result is used only if it has the right length (±0.6 s) and is still the same picture (SSIM ≥ 0.5 against the original). Otherwise the shot keeps its original picture, and the person is told. |
| finishing | — | The synced shots spliced into the original picture (scaled, cropped, frame rate and length matched exactly), the new sound, the subtitles as a `mov_text` track, with language tags. When no shot was synced, the picture is copied, not re-encoded. |

### When the voices can't be lifted out

This happens when separation fails or the sound is longer than 5 minutes. The dub is then laid over the original sound ("carve"): the
original drops to 12% under each new line and comes back between lines, with 150 ms ramps so it never clicks. The person is told.

## Models and money

Everything goes through OpenRouter (`OPENROUTER_API_KEY`):

| Config | Default | Notes |
|---|---|---|
| `DUB_STT_MODELS` | `elevenlabs/scribe-v2,microsoft/mai-transcribe-2.5,fish-audio/transcribe-1-pro` | Tried in order. Without diarization only when none can diarize. |
| `DUB_VOICE_MODELS` | `fish-audio/s2.1-pro,fish-audio/s2-pro` | Zero-shot cloning from a reference clip and its transcript. |
| `DUB_SEPARATE_MODELS` | `bytedance-seed/seed-audio-1-5` | `separate_tracks`. Empty: always carve. |
| `DUB_LIPSYNC_MODELS` | `heygen/heygen-avatar-6,heygen/heygen-avatar-6-turbo` | Through `/videos` with the shot and its voice as signed HTTPS links (data URLs are refused). Empty: no lip-sync. |
| `CINEMA_DUB_MAX_PAISE` | 150000 (₹1,500) | The most one dub may spend. Lip-sync stops at it. |
| `CINEMA_DUB` | true | Off: `/v1/cinema/dubs` answers `404 dub_off`. |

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
* Every synced shot is compared with its original.
* Tests: `tests/dub-script.test.ts` (the pure script), `tests/dub-service.test.ts` (the whole run over fake ports), and the prompt fixtures
  `evals/dub_adapt.jsonl` and `evals/dub_spot.jsonl`.

## Not yet proven live

On 4 Dec the free speech models were tried live: Fish transcription with speaker tags, and cloned speech from a Hindi reference. Both work.
The paid transcribers, separation, and HeyGen lip-sync were refused because the account was low on credit. Their request shapes follow
OpenRouter's documentation. The checks above (length, likeness, hear-back) are there so that a provider answering differently than
documented gives a dub with an honest note, not a broken file. Whether Avatar 6 keeps the original footage is not documented. If it does
not, the likeness check catches it, every shot keeps its picture, and the person is told.
