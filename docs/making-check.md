# The making check: what we make, with the real models

The tests use stand-in models, so they can't say whether a dub sounds like the person or a poster keeps its look. This makes a few things with the
real ones, measures what code can measure, and says what to look at.

## Run it

What there is, and about what each costs:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/making-check.sh'
```

Everything (about $2 to $4, twenty minutes or so):

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/making-check.sh all'
```

Only some, the cheap ones first:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/making-check.sh picture subtitles meeting'
```

The files land in `~/making-check` on the server. The last line it prints is the command that brings them to your computer.

It runs in the server's container, beside the server, with its keys. It opens no database: nothing appears in the app, nobody is charged, and
nobody is told. A film can't cost more than `CINEMA_FILM_MAX_PAISE`.

## What each one does

| | What is made | What it measures | What to look at |
|---|---|---|---|
| `picture` | a Diwali poster; kept as a recipe; made again for Holi | that the recipe found what changes | both have one look; the second says Holi and 30% off, and Diwali nowhere |
| `film` | 10 seconds, vertical, a chai seller in the rain | its length, its shape, that it has sound | one man all through, the pour, the rain heard |
| `scene` | a mug on a table, built in 3D | that it was built, and that the model to take away came with it | a mug with a handle, standing on the table, lit from one side |
| `subtitles` | a clip of two people speaking Hinglish, subtitled in English | that eight things said are in them, and that they are in English | each line comes up as it is said |
| `dub` | the same clip, in English | its length, that it is English, that those eight things are in it | the same two voices, the same feeling |
| `meeting` | the same clip, heard as a meeting's bot hears it, and its notes | that those eight things were heard | the notes: Friday, the budget, who talks to finance |

The two in the clip are our own reading voices, on a plain picture. For a harder test, use a clip of real people (a minute is plenty). Put it on the
server, then name it:

```bash
scp clip.mp4 root@91.108.104.168:~/
```

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/making-check.sh subtitles dub ~/clip.mp4'
```

Add `--lips` to a dub to move the mouths too. It needs R2 and `CINEMA_MEDIA_SECRET`, because the lip-sync model fetches the clip from a link. It
costs the most of anything here.

`meeting` needs `DEEPGRAM_API_KEY` in `.env` to check the hearing; without it, only the notes are written.

## One real call

Nothing here joins a call. Do that once by hand, in the app, with one other person:

1. Open the meeting bot, and under "You'll be speaking" choose **Hindi, Hinglish or another**. Paste a Google Meet link and let the bot in.
2. Say, in turns: "रोहन, poster Friday तक ready हो जाएगा?", "हाँ, लेकिन budget दो लाख से ज़्यादा लगेगा", "ठीक है, मैं finance से बात करती हूँ".
3. With `MEET_DEEPGRAM=true`, ask it out loud: "X0, what did we say about the budget?" It should answer within a few seconds.
4. End the call. The notes come within a minute with `MEET_DEEPGRAM=true`, and within ten without it.
5. On the note, press Translate and pick English, then Hindi. Names, the date and the amount must be the same in both.

## When something is not right

It says what: out of credit (top up OpenRouter), a model that would not take the ask (try again, then look at `docs/cinema-routing.md`), or a
measure that failed (open the file and see). One that breaks doesn't stop the next. `engine-log.txt`, among the files, has every model asked and how
each try ended.

Code: `tulmi/scripts/making-check.ts`. `tulmi/scripts/song-check.ts` (DEPLOY.md) is the same idea for changing a song.
