# The bots as living creatures: the Wall, and Xobe on the call

Sections: the Wall's bots (all of this down to "Backdrops"), what they stand in front of, then the video call.

On the Wall every bot is shown as a small living thing photographed in a studio: fur, wool, feathers, scales or wet skin of its own, an eye that
looks back, knitted jumpers with their fibres, denim, glass lenses, a shadow on the ground. It is the look its owner put together ([wall.md](wall.md), `tulmi/src/wall/look.ts`), and nothing
in the apps changed for it: the pictures are ray traced ahead of time in Blender, and every build already in people's hands can show a picture.

* **In the feed, lists and comments** (`wallFace`): its head in a disc, on its own room's colour.
* **On a bot's page and your own bot's page** (`wallScene`): the whole of it standing in a sunlit room (Backdrops, below), doing its
  signature move. A resting bot stands still.
* **In the maker** (`bots.wall.look`): drawn as before. A step has every option on the page, on the bot as it is, which is far too many
  looks to photograph while somebody chooses.

**A bot whose pictures are not there is drawn as it always was.** Nothing waits, and nothing is ever missing.

## The pictures

| File | Size | What |
| --- | --- | --- |
| `<key>.webp` | 720 × 960 | the whole bot, standing, on nothing (clear background, its shadow under it) |
| `<key>-face.webp` | 240 × 240 | its head |
| `<key>-loop.webp` | 648 × 864 | its signature move, a loop of a few seconds, 12 ticks a second, like stop motion: as many points as a phone draws it on |
| `<key>-move.webp` | 480 × 640 | the same from before they were that large: shown until somebody looks at the bot and its new one is made |
| `<key>-call-<loop>.webp` | 540 × 1080 | what it does on a video call, a loop each, on nothing (below, "Now and then, their own bot") |

`key` is a hash of the look alone (`portraitKey`), so two bots that look the same share their pictures, a changed look is another
picture, and a file never changes: it is served to be kept for good. `PORTRAIT_V` in `wall/portrait.ts` is part of the hash: put it up
when `bot.py` changes what a bot looks like, then make the house's again.

## Where they come from

1. **The house's bots** (X0 and the cast, 121 of them) are made ahead and are in the repository:
   `tulmi/faces/wall`, served at `/faces/wall/`. Loops are heavy (about 0.3 MB each), so only X0's is shipped; the others are made by the server.
2. **Everybody else's** are made by the server (`startPortraits`, opened by `wall/studio.ts`), into `MEDIA_DIR/wall3d`, served at `/media/wall3d/`. A
   look with no pictures is queued the first time somebody sees it; its loop only when somebody opens its page. When one is
   ready, the Wall of whoever was looking is told and redraws itself.

One is made at a time, on half the cores and at the lowest priority (nice 19), still pictures before loops. At most 80 wait, at most 3 for
one person, and a look that will not come out is not tried again until a restart. On two cores a bot's still pictures take one to two minutes and
its loop five to ten.

It needs Blender on the server (`WITH_BLENDER=1`, already in the image; `CINEMA_BLENDER`) and ffmpeg. Without it the
shipped pictures are still shown and everybody else's bot is drawn. `WALL_3D=false` stops the making and shows no pictures.

Several server processes: each makes what it is asked for into the same folder. The worst is one look made twice.

## The code

| File | What |
| --- | --- |
| `shared/bots/wall3d/bot.py` | the bot: every body, face, garment, hat, pair of glasses, extra and shoe, the studio and the camera |
| `shared/bots/wall3d/backdrops.py` | the rooms. Where the floor is must agree with `wallScene`, and the camera with `xobe.py` |
| `tulmi/src/wall/portrait.ts` | which picture belongs to a look, what is there, the queue, making one |
| `tulmi/src/wall/portraitMoves.ts` | the signature moves as poses and the order they are shown in |
| `tulmi/src/wall/backdrops.ts` | the list of rooms, and which suit a colour |
| `tulmi/src/wall/studio.ts` | this server's folders and Blender, given to portrait.ts |
| `tulmi/scripts/wall3d.ts` | makes what is shipped |

| `shared/bots/wall3d/alive.py` | what makes a bot alive, read straight after `bot.py`: the coats, their patterns, the eyes (below) |

**A new option in the look** (a hat, a garment) needs its shape in `bot.py` as well as its drawing in `look.ts`.

## Living skin

Nothing is plastic, and no two are alike. `KINDS` in `alive.py` is twelve creatures:

| Covered in | Kinds |
| --- | --- |
| fur, strand by strand | fox, tiger, leopard, patches |
| curled wool | lamb |
| laid feathers | chick, owl |
| laid scales | chameleon, fish |
| bare skin, wet | frog, octopus, axolotl (with its gills) |

* **Which one a Wall bot is** comes from its face and its body alone (`kind_of`), so a new hat, garment or colour never makes it another animal. A new face
  needs its line in `KIND_OF`. The colour its owner chose is the colour of its coat; the pattern in it (`paint`) is different for every look.
* **Nothing grows under clothes**: `dress` looks out from every point of its skin, and where something lies close on it, there is no coat.
* **The eye** (`living_eye`) is a white ball with an iris sunk in it, a clear wet dome over that, and lids that slide. `window` is a light seen only in it.
* **Xobe is another creature in each of his colours** (`kind` in `CALL_COLOURS`).
* A coat costs time: a furred one takes two or three times what a bare one does.

## Making the shipped ones

```bash
cd tulmi && BLENDER=/path/to/blender npx tsx scripts/wall3d.ts still
```

What is there already is left alone, so it can be stopped and run again. `still 1/2` and `still 2/2` share the work between two runs,
`THREADS` says how many cores each may have, and `prune` removes the pictures of looks nobody in the house has any more. The server has Blender 4.5.18; 3.4, which made the shipped ones, draws the same bot.

**Every Wall bot has one eye.** What differs is its size, how low the lid rests, and the lens in front of it (one, never a pair).

## Backdrops

What a bot stands in front of is a picture of its own, so **any bot goes with any backdrop**: Xobe on a call, a Wall bot on its page. The list
is `tulmi/src/wall/backdrops.ts`: fifteen now, from six rooms (`arch`, `curtain`, `halo`, `shelf`, `garden`, `window`), each a function in
`shared/bots/wall3d/backdrops.py` that is given its colours. Each is made twice, `<name>-tall.webp` for a call and `<name>-square.webp`, with a
floor, for the Wall, in `tulmi/faces/backdrops`, served at `/faces/backdrops/`.

A backdrop has one `ground` colour, close to what is seen of it. `suits(colour)` is every backdrop whose ground is far enough from a bot's colour to tell
them apart (`APART_MIN`, as the eye sees it), and only those are drawn for it. A Wall bot always has the same one (`backdropOf`); a call has another each time.

**To add one**: a line in `BACKDROPS`, then

```bash
cd tulmi && BLENDER=/path/to/blender npx tsx scripts/backdrops.ts
```

makes whatever is not there yet, and it is in every draw. Set its `ground` from the picture. `SMALL=1 OUT=/some/folder` is a quick look.

## Xobe on the call

The video call ([talk-door.md](talk-door.md) 6h) is Xobe in a room, at the foot of the screen like somebody across a table: a living creature in **one of eight colours, each another kind, in front of
a backdrop that suits it, both drawn at random each call and neither the same twice running** (`pickCall` in
`tulmi/src/experience/bots/callXobe.ts`).

| Picture (`tulmi/faces/call`, served at `/faces/call/`) | Shown while |
| --- | --- |
| `<colour>-hello.webp` | before the call and while it connects |
| `<colour>-listen.webp`, `-think`, `-talk` | the person talks, he works something out, he talks |
| `<colour>-laugh.webp`, `-sorry`, `-surprised` | he talks, and what he is saying has that mood (`MOOD_LOOP` in `videoCall.ts`) |
| `<colour>-rest.webp` | the call has ended |

* **He has one eye**, as every bot on the Wall has (`EX, EY, ER` in `xobe.py`; a job that says `eyes: 2` has two, which only the small ones in the chat do). It shuts for
  a blink and for nothing else: laughing, it stays open, or there would be nothing on his face.
* **He moves as something with weight does.** `call3d.ts` has the poses he passes through; between them every number is drawn as by a spring, he breathes,
  his eyes are never quite still, and his antennae trail. Ten pictures a second, about 180 for a colour.
* **How large he is.** His pictures are drawn over the foot of the screen, `CALL_TALL` (0.65) of its height, whole (`contain`): his face is a third of the way
  down, clear of the captions, with the room round him. They are made for that, 592 × 1280 (`size` in `call3d.ts`; `tall` and `foot` are the frame, in heads), so a point
  of the picture is about one of a phone's. Rose's are 770 wide, for her gills: as tall, so she is the size the others are. They used to fill the screen, which
  stretched them to two and a half times what they had in them. The edge of a coat is softened in `xobe.py` (`soft`).
* **Only one loop plays.** A loop is unpacked picture by picture for as long as it is on the page, seen or not. Those a call will need are kept open to be read for its
  first `AHEAD_MS` and then let go; the phone has them by then.
* **He is on nothing**, and the backdrop is one picture under him. So only one of his pictures may be drawn at a time. A build with
  `expr` has one Image whose address is worked out from what the call is doing: the phone keeps showing the loop it has until the
  next is read. An older one draws the loop that is wanted, read ahead of time.
* **Who is seen, and where, is settled when the call starts.** The server draws a new pair every time the page is asked for (`c.pic`, and `c.next` for a second
  call on it), and a quiet reload in the middle of a call writes them over the old. So Start copies the pair to `c.held`, which only the phone writes, and the
  call shows that one until the page is left (`hold` in `videoCall.ts`).
* **His mouth moves as he talks but does not follow the sounds.** That needs a block in the app that is given the voice's level
  (`voice/voiceBus.ts` has it already) and picks the shape of the mouth.
* **Show uses the camera already on the page** where the build has one (`cSnap`). It used to open the phone's own camera over the call; on Android
  that puts the app in the background, where a live call is parked.

**Now and then, their own bot.** For a person who has made a Wall bot, about one call in eight (`OWN_CHANCE`, never two running) is with that bot.
The top still says X0, and it is still X0 talking, with the same voice and the same memory; only who is seen changes. It is photographed whole,
so it stands over the keys at its own size (`OWN_TALL`, `OWN_FOOT`), its face where Xobe's is. Its loops
(`CALL_STRIPS` in `portraitMoves.ts`, about forty pictures) are made by the server's queue the first time they open the call page, behind every still picture and every
signature move that is waiting, and it is never drawn before they are all there. That is some tens of minutes of half the server's cores for each look, once.

Xobe's own are all made ahead, never by the server: `shared/bots/wall3d/xobe.py` is him, `tulmi/scripts/call3d.ts` his movements
and the loops. When any of it changes, put `CALL_V` up in `callXobe.ts`, remove `tulmi/faces/call`, and make them again:

```bash
cd tulmi && BLENDER=/path/to/blender WORK=/path/to/keep npx tsx scripts/call3d.ts
```

It goes on from where it stopped when `WORK` is kept. Name colours after it to make only those; `SMALL=1 OUT=/some/folder` is a quick look.

## Xobe while you wait

The small creature in Xobe's chat ([talk-door.md](talk-door.md) 5a "While you wait"): the call's eight again, each with a loop for each thing it does,
`<colour>-got.webp`, `-peek`, `-read`, `-search`, `-write`, `-say` and `-stop` (only its hand, with the stop sign) in `tulmi/faces/wait`, 124 × 167,
taken nearly three times as large and made smaller, so its coat and its edge are clean.
`shared/bots/wall3d/waiting.py` is Xobe with a book, a glass, a pad, a stop sign and a tongue; `tulmi/scripts/wait3d.ts` has the poses, and moves him as the call does
(`scripts/springs.ts`). Its fur has a third of the strands, each thicker: at that size it looks the same and takes half the time. After a change, put `WAIT_V` up in
`tulmi/src/experience/bots/waitXobe.ts`, then:

```bash
cd tulmi && BLENDER=/path/to/blender WORK=/path/to/keep npx tsx scripts/wait3d.ts
```

169 pictures a creature.
