# The bots as real toys: the Wall, and Xobe on the call

Sections: the Wall's bots (all of this down to "Xobe on the call"), then the video call.

On the Wall every bot is shown as a small vinyl figure photographed in a studio: soft skin, knitted jumpers with their fibres, denim,
glass lenses, a shadow on the ground. It is the look its owner put together ([wall.md](wall.md), `tulmi/src/wall/look.ts`), and nothing
in the apps changed for it: the pictures are ray traced ahead of time in Blender, and every build already in people's hands can show a picture.

* **In the feed, lists and comments** (`wallFace`): its head in a disc, on its own world's colour.
* **On a bot's page and your own bot's page** (`wallScene`): the whole of it in a small world of felt hills and cotton clouds, doing its
  signature move. A resting bot stands still.
* **In the maker** (`bots.wall.look`): drawn as before. A step has every option on the page, on the bot as it is, which is far too many
  looks to photograph while somebody chooses.

**A bot whose pictures are not there is drawn as it always was.** Nothing waits, and nothing is ever missing.

## The pictures

| File | Size | What |
| --- | --- | --- |
| `<key>.webp` | 720 × 960 | the whole bot, standing, on nothing (clear background, its shadow under it) |
| `<key>-face.webp` | 240 × 240 | its head |
| `<key>-move.webp` | 480 × 640 | its signature move, a loop of a few seconds, 12 ticks a second, like stop motion |
| `set-<name>.webp` | square | the seven little worlds (`wall/sets.ts`), one of which flatters each colour |

`key` is a hash of the look alone (`portraitKey`), so two bots that look the same share their pictures, a changed look is another
picture, and a file never changes: it is served to be kept for good. `PORTRAIT_V` in `wall/portrait.ts` is part of the hash: put it up
when `bot.py` changes what a bot looks like, then make the house's again.

## Where they come from

1. **The house's bots** (X0 and the cast, 121 of them) and the seven sets are made ahead and are in the repository:
   `tulmi/faces/wall`, served at `/faces/wall/`. Loops are heavy (about 0.3 MB each), so only X0's is shipped; the others are made by the server.
2. **Everybody else's** are made by the server (`startPortraits`, opened by `wall/studio.ts`), into `MEDIA_DIR/wall3d`, served at `/media/wall3d/`. A
   look with no pictures is queued the first time somebody sees it; its loop only when somebody opens its page. When one is
   ready, the Wall of whoever was looking is told and redraws itself.

One is made at a time, on half the cores and at the lowest priority (nice 19), still pictures before loops. At most 80 wait, at most 3 for
one person, and a look that will not come out is not tried again until a restart. On four cores a bot's still pictures take about half a minute
and its loop about a minute; at half the cores, twice that.

It needs Blender on the server (`WITH_BLENDER=1`, already in the image; `CINEMA_BLENDER`) and ffmpeg. Without it the
shipped pictures are still shown and everybody else's bot is drawn. `WALL_3D=false` stops the making and shows no pictures.

Several server processes: each makes what it is asked for into the same folder. The worst is one look made twice.

## The code

| File | What |
| --- | --- |
| `shared/bots/wall3d/bot.py` | the bot: every body, face, garment, hat, pair of glasses, extra and shoe, the studio and the camera |
| `shared/bots/wall3d/set.py` | the little worlds. Where the ground is must agree with `wallScene` |
| `tulmi/src/wall/portrait.ts` | which picture belongs to a look, what is there, the queue, making one |
| `tulmi/src/wall/portraitMoves.ts` | the signature moves as poses and the order they are shown in |
| `tulmi/src/wall/sets.ts` | which world each colour stands in |
| `tulmi/src/wall/studio.ts` | this server's folders and Blender, given to portrait.ts |
| `tulmi/scripts/wall3d.ts` | makes what is shipped |

**A new option in the look** (a hat, a garment) needs its shape in `bot.py` as well as its drawing in `look.ts`.

## Making the shipped ones

```bash
cd tulmi && BLENDER=/path/to/blender npx tsx scripts/wall3d.ts sets
```

```bash
cd tulmi && BLENDER=/path/to/blender npx tsx scripts/wall3d.ts still
```

What is there already is left alone, so it can be stopped and run again. `still 1/2` and `still 2/2` share the work between two runs,
`THREADS` says how many cores each may have, and `prune` removes the pictures of looks nobody in the house has any more. Blender 3.4 is what the server has.

Tests: `tulmi/tests/wall-portrait.test.ts`, and the screens in `tulmi/tests/wall.test.ts`.

## Xobe on the call

The video call ([talk-door.md](talk-door.md) 6h) is Xobe, head and chest, filling the screen: a soft toy in **one of eight colours, drawn at random each
call and never the same twice running**, in front of a world made to go with that colour. The colours are in
`tulmi/src/experience/bots/callXobe.ts`.

| Picture (`tulmi/faces/call`, served at `/faces/call/`) | Shown while |
| --- | --- |
| `<colour>-rest.webp` | always, under the others |
| `<colour>-hello.webp` | before the call and while it connects |
| `<colour>-listen.webp`, `-think`, `-talk` | the person talks, he works something out, he talks |
| `<colour>-laugh.webp`, `-sorry`, `-surprised` | he talks, and what he is saying has that mood (`MOOD_LOOP` in `videoCall.ts`) |

* **Every picture is the whole scene**, 640 × 1280 with nothing see-through, so one can lie over another without two of him being seen, and
  the moment a loop takes to be read shows him standing still, never a blank.
* **The colour is the page's state** (`c.pic`, the addresses). A quiet reload in the middle of a call keeps the state and so the colour.
  `c.next` is the colour of a second call on the same page.
* **His mouth moves as he talks but does not follow the sounds.** That needs a block in the app that is given the voice's level
  (`voice/voiceBus.ts` has it already) and picks the shape of the mouth.
* **Show uses the camera already on the page** where the build has one (`cSnap`). It used to open the phone's own camera over the call; on Android
  that puts the app in the background, where a live call is parked.

They are all made ahead, never by the server: `shared/bots/wall3d/xobe.py` is him and his world, `tulmi/scripts/call3d.ts` his movements
and the loops. When any of it changes, put `CALL_V` up in `callXobe.ts`, remove `tulmi/faces/call`, and make them again:

```bash
cd tulmi && BLENDER=/path/to/blender WORK=/path/to/keep npx tsx scripts/call3d.ts
```

It goes on from where it stopped when `WORK` is kept. Name colours after it to make only those; `SMALL=1 OUT=/some/folder` is a quick look.
