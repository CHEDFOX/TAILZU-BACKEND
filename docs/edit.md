# The edit desk

A person says what should change about a picture, a film, a video, a sound or a song, and gets a new version. As often as they like: every
version is kept, and undo and redo lose nothing. It works on what the bot made and on what they bring themselves.

**Where.** In the talk with Xobe (docs/talk-door.md section 3c): send or make a thing, then say it. Tapping the thing opens it on a screen of its
own: the thing, one box to say what to change, Undo and Redo when there is somewhere to go, Save, and three quick changes. There are no tool
tabs and no version list: every edit below is asked for in words.

Code: `tulmi/src/cinema/edit/`. Doors: `routes/bots/cinemaEdit.ts`. Screen: `bots.cinema.edit`, `screens/bots/cinemaEdit.ts`. Server only.

## What can be changed

`edit/ops.ts` `OPS` is the whole list: what each edit is for, what it needs, its range, and the line the reader of the person's words sees. A new
edit is one row there and one case where it is made.

| | Tools (ffmpeg: free, exact, work with AI off) | Made by a model |
|---|---|---|
| Picture | brightness, contrast, colour, warmth, sharpness, blur; ten looks; crop to a shape or a part; turn, mirror; words on it; a logo on it; 1.5 to 4 times bigger | change anything by saying it, the whole or one part; take something out; more scene around it; remove the background |
| Video | all of those but bigger, plus trim, cut out, speed, backwards, fade, join; volume, loudness, noise, tone, echo, pitch; their own music under it | change or take out something in a stretch of up to 10 seconds; go on for up to 15 more; bigger; music, a spoken voice, a sound effect; only the voice, or everything but it |
| Sound, song | trim, cut out, speed, backwards, fade, join, volume, loudness, noise, tone, echo, pitch, music under it | music, a voice, an effect, only the voice or all but it |
| Song, with a music studio | | a part made again in place (new words or new style), a longer ending, the same tune in another style or voice, one more instrument, a whole band |

**What they did not ask to change does not change.** A picture's part is laid back into the original's own pixels with a soft edge; a video's
stretch goes back in its place with the original sound under it; a song's part is joined into the original take.

## How a change runs

1. **Words become edits** (`ask.ts`, role `cinema_edit_plan`): the model sees the picture, or a sheet of the video's frames, and answers with
   edits from the list. `readOp` holds every one to its shape: names from the list, numbers in range, times inside the file, files really
   attached. Nothing reaches ffmpeg or a model any other way. When it isn't clear it asks back instead. A quick change skips this step.
2. **One edit after another** (`made.ts`), the work kept after each, so a server that restarts goes on from there (`recover`, a minute
   after start).
3. **A new version**, and a push (`cinema_edit_ready`).

`start` opens a thing and changes it in one go; `animate` makes a picture move, as a new video of its own that is then changed like any other.

When something fails, the version shown stays the version shown and the project says why. A provider's job is written down as it starts, so
after a restart it is waited for and not paid for twice. What a call will cost is checked against `CINEMA_EDIT_MAX_PAISE` before it is made.

Limits (`service.ts`): video 10 minutes, sound 30 minutes, 40 versions, 200 projects, 6 files with one ask, two going at once. When full, a
picture or film that was only looked at makes way; an edit never does.

## The music studio (optional)

Changing a song from the inside needs a model that takes a song in. The desk talks to
[ACE-Step 1.5](https://github.com/ACE-Step/ACE-Step-1.5) (MIT licence, open weights, commercial use allowed) on a machine of our own with a
graphics card. Without it, songs are still made (through OpenRouter) and every other sound edit works; the song edits are not drawn, and
asked for in words they are refused plainly.

It is a separate server and nothing of it is in this repository. Its own README has the install. On the machine with the card, start its API with
a key (`ACESTEP_API_KEY`), with both models loaded: the quick one for most things and the base one, which alone can add instruments. Then in
`tulmi/.env`:

| Setting | |
|---|---|
| `MUSIC_STUDIO_URL` | its address, best on a private network: songs travel over it |
| `MUSIC_STUDIO_KEY` | the same key as its `ACESTEP_API_KEY` (secret) |
| `MUSIC_STUDIO_MODEL` | the quick model, `acestep-v15-turbo` |
| `MUSIC_STUDIO_BASE_MODEL` | the base model, `acestep-v15-base` |

By its own documentation the quick model fits in about 4 to 6 GB of graphics memory; we have not measured it. `edit/studio.ts` is the whole client.

Also looked at, and not used: the Open Higgsfield projects are front ends over paid services rather than models, so there was nothing in them to
run; the open video models that change a clip (Wan VACE) want a 32 GB card, and OpenRouter's do the same without one.

## Settings

`CINEMA_EDIT` (on with the bot; `false` hides it, its doors answer `404 edit_off`), `CINEMA_EDIT_MAX_PAISE` (30000: the most one go of edits may
spend). Migration 0146 makes `cinema_edits`, the server's alone and deleted with the account, files too.

## Privacy

* The tools send nothing anywhere. What a model makes needs the person's AI consent; what they typed and the file go to the model's maker.
* A clip to change is first sent inside the request. A video model that only reads addresses is lent a signed one that is taken away as soon
  as it is done; making a video bigger always works that way.
* Nothing typed, no picture and no link is logged. The apps never see a model's name, a prompt, a file's key or a cost.

## Tests

`tests/edit-ops` (the list, the plan, the studio's fields), `edit-tools` (each tool on real files with a real ffmpeg), `edit-service` (whole
runs with made-up models: undo, restart, cost, failure, account deletion), `edit-page` (the doors, and every button on the screen is an edit the
desk takes). `evals/cinema_edit_plan.jsonl` are the reader's fixtures. **Not yet run against real models or a real music studio.**
