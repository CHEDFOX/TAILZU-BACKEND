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
| Song, from the inside (below) | | any change said in words (an instrument out, swapped or added, new words, a bigger chorus, another singer), a part made again in place, a longer ending, the same tune in another style, a whole band |

**What they did not ask to change does not change.** A picture's part is laid back into the original's own pixels with a soft edge; a video's
stretch goes back in its place with the original sound under it; a song's part
is joined into the original take, or left by the song model, which is told to keep the rest as it was.

## How a change runs

1. **Words become edits** (`ask.ts`, role `cinema_edit_plan`): the model sees the picture, or a sheet of the video's frames, and answers with
   edits from the list. `readOp` holds every one to its shape: names from the list, numbers in range, times inside the file, files really
   attached. Nothing reaches ffmpeg or a model any other way. When it isn't clear it asks back instead. A quick change skips this step.
   A video's frames carry their number and time, and its shots are told with where each starts and ends (`ffmpeg.ts` `sceneCuts`); a part named
   by what is in it is brought to its shot's edges in code (`toShots`). Every time is one in the file as the person sees it: `movedOn` moves it
   for what the edits before it cut or slowed. Colour, speed, reverse and the sound's tools take from/to too, and then change only that part.
2. **One edit after another** (`made.ts`), the work kept after each, so a server that restarts goes on from there (`recover`, a minute
   after start).
3. **A new version**, and a push (`cinema_edit_ready`).

`start` opens a thing and changes it in one go; `animate` makes a picture move, as a new video of its own that is then changed like any other.

When something fails, the version shown stays the version shown and the project says why. A provider's job is written down as it starts, so
after a restart it is waited for and not paid for twice. What a call will cost is checked against `CINEMA_EDIT_MAX_PAISE` before it is made.

Limits for one person (`service.ts`): video 10 minutes, sound 30 minutes, 40 versions, 200 projects, 6 files with one ask, two going at once;
300 MB for one version (`ff.ts`; a video is encoded to fit), 20 GB for all of them; and three hours of ffmpeg in a day, waiting not counted. Past that the tools, and
videos and sounds they send, wait for the next day; opening a picture and what a model makes do not. A restart starts the count again. When
full, pictures and films that were only looked at, never changed or named, make way, oldest first and only where that is enough; an edit never
does.

For the whole server (`ffmpeg.ts` `quietly`): the desk's ffmpeg runs at the lowest priority, on some of the cores, one run at a time in each of
five lanes: a video encoded; its shots looked for; all work on a sound; one picture; a file only copied. So nobody's picture waits
for somebody's film. Of the edits that only need tools, and the videos and sounds being opened, two of each kind (picture, sound, video) have
their file in memory, one being made and one ready; the rest wait with nothing loaded. What was unfinished when the server stopped is picked up
four at a time.

## Songs

New songs are made by **Lyria 4** (`SONG_MODEL`, $0.10 a song, up to 5 minutes, sung or not), through OpenRouter or, with `GEMINI_API_KEY`, at
Google's own address. `edit/songs.ts` is the one door to it (`SongMaker`: `make` and `change`), so another maker can stand behind it later
without anything else changing; `edit/songWords.ts` is what it is told, in the patterns of Google's own prompt guide. The music under films
and videos stays on Lyria 3, which is cheaper, and so does a song of up to 30 seconds where songs can't be changed anyway.

**Changing one.** Lyria keeps nothing between requests. With each song it hands back a sealed copy of how it was made, and that goes back with
the next change; it is the only way a song with singing can be changed, because Google refuses a recording with a voice in it. We keep it as a
file beside the version (`EditVersion.song`, about 10 MB with the song inside it), never logged, never sent to the apps, deleted with the
version, the project or the account.

* What our free tools did since (a fade, a cut, louder) is remembered, and done again to what comes back. A part named by its time can't be
  found once something before it was cut or sped up: that is said, with Undo as the way out.
* The reader of the person's words is shown the song's sections and lyrics as the model wrote them, so "the chorus" means something.
* Their own recording is sent as it is: it works when nobody sings in it, and is refused in plain words when somebody does.
* An artist's or a known song's name makes the model refuse. The wish is then said again as a sound (role `cinema_song_words`) and tried once
  more. A refused request is not paid for.

**Which way is on.** Songs are always made. Changing them is on in three cases:

| Setting | |
|---|---|
| `GEMINI_API_KEY` | (secret) songs are made and changed at Google, as its documentation describes |
| `SONG_EDIT_OPENROUTER=true` | the same through OpenRouter. Its documentation does not say whether the sealed copy comes through, so this is off until `scripts/song-check.ts` says yes |
| `MUSIC_STUDIO_URL` | the music studio, below: the only one that takes a recording with singing. It also makes a song when the model can't |

With none of them, a change from the inside is refused in words and every other sound edit works. A song made before a way was switched on has
no sealed copy, so only later ones can be changed. To find out whether OpenRouter can (about $0.20):

```bash
docker compose exec backend node dist/tulmi/scripts/song-check.js
```

## The music studio (optional)

The other way to change a song from the inside. The desk talks to
[ACE-Step 1.5](https://github.com/ACE-Step/ACE-Step-1.5) (MIT licence, open weights, commercial use allowed) on a machine of our own with a
graphics card.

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
