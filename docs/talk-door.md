# Talk: the one screen

The app used to open on a grid of bots. On a phone that grid is a list you scroll — eight living tiles one to a row,
then chips for the rest, then the routines and the notes strip — and every job began with a decision nobody should have
to make: *whose* job is this? Keylessbord's, Plan Ease's, the Travel bot's, Xode's? Pick wrong and you are back out,
scrolling.

So the app opens on **Talk**: one thread, you say what you need, and whichever bot it belongs to answers **in it**.
Nothing is picked first. The bots are all still there, each with its own page for its own work; what has gone is having
to go and find one.

**Nothing here is a second brain.** Every message goes through the door that already exists — `POST /v1/shell/ask` →
`POST /v1/ask` → the front door's rules, its picking of a bot, its guards, its budgets, its routine drafts, its Activity
row ([front-door.md](front-door.md), [bots.md](bots.md) section 7). This is a *thread* over that door, and two marks.

* [1. The screen](#1-the-screen)
* [2. The two marks: "/" and "@"](#2-the-two-marks--and-)
* [3. What draws in the chat](#3-what-draws-in-the-chat)
* [4. Xobe is the one door: nothing to pick](#4-xobe-is-the-one-door-nothing-to-pick)
* [5. The thread](#5-the-thread)
* [6. The door](#6-the-door)
* [7. The asks that moved with the landing](#7-the-asks-that-moved-with-the-landing)
* [8. Older builds](#8-older-builds)
* [9. What is left before the Bots tab could go](#9-what-is-left-before-the-bots-tab-could-go)
* [10. Where everything is](#10-where-everything-is)
* [11. What needs a live check](#11-what-needs-a-live-check)

## 1. The screen

```
┌──────────────────────────────────────────┐
│  ( ● Xobe )                              │   who this is; nothing to pick
├──────────────────────────────────────────┤
│                      what's on tomorrow? │   your words
│  ● Plan Ease  2:32 pm                    │   WHO answered — one thread, every bot
│  Three things, and one needs leaving     │
│  early.                                  │
│  ●─── Riya's mehendi, 11 am              │   what the bot drew from its own answer
│  ○─── Salon, 1 pm                        │
│  Share  Report                           │
│                                          │
│          the cart rounds 99.5 down, fix  │
│  ● Xode  2:42 pm                         │
│  ┌────────────────────────────────────┐  │   no words at all: the job IS the answer
│  │ ● Xode is on it         Watch  ›   │  │
│  └────────────────────────────────────┘  │
├──────────────────────────────────────────┤
│  [ (+) Say it…                      ↑ ]  │   the box runs the width, a small + in it; / a bot, @ someone
└──────────────────────────────────────────┘
│      Xobe              Activities        │
```

`bots.talk` is the first tab and `initialTabId`, so it is what the app opens on. The **Bots** tab keeps the grid,
because a bot's own page — a trip, a day's plan, a mailbox, a film — is a place and not a message.

### 1a. The welcome, and the line of the day (`screens/bots/talkWelcome.ts`)

An empty thread opens on the bot in a dashed box. **One bot, in one place:**

* **The first visit** (the welcome Home used to play, due on the same read, `GET /v1/bots/first-run/arrival`): he waves
  with "Hi Aanya, I'm X0 · Every bot here is me, ready for one job." for `HELLO_MS` (3 s), **alone on the screen**: the head
  and the bar wait, keeping their room, and fade in with the box (`fadeInWithBox`), so he never moves. He does **not** walk off: the
  box draws in around him where he stands, he turns to listening, and his words change to "Say what you need". The
  chips and the two marks come in under it, and the microphone and keyboard card (which keeps its own bot) waits
  `CARD_AFTER_MS` more (`cardDue`), so the two never land together. The thread does not jump to its end while this
  plays (`startAtEnd` off), or the head would be carried off the top when the words change size.
* **Back after a long time away** (`kind: "back"`): the same, with "Welcome back, Aanya · X0 and your bots missed you."
* **Every visit after**: the same box, with a short line for the hour in the person's own time under him — "Morning,
  Aanya", "Midday ask?", "Golden-hour chat?", "Moonlit chat?" (`DAY_LINES`; the parts of the day are Home's,
  `touches.ts dayPart`). One line a part of the day, the next one the next day.

Only on an empty thread: someone who already has turns gets their thread and no hello over it. A build that cannot
move (no `BotsMotion`) draws the hello still, inside the box. Closing the card ends the welcome on Talk and Home alike.

**In the window** the thread scrolls and the box stays put at the window's foot (the page's `dock`), with the answer being written
over it; a long one scrolls in its own box, held at its newest words, so it never pushes the box off a short window. The thread
hangs from its end (`startAtEnd` over a `dock`, kit.ts `deskPage`), so it stays at the newest turn while the answer takes room from
under it. It was a `fixed` page with nothing in it that scrolled, so whatever was longer than the window could not be reached.

The header is Xobe's name plate alone (except on a `BotFaces` phone, below): its Blip and its name, and not a button (section 4). It used to carry the dotted face at the left (the bot's face, for a phone with `LaunchFace`) and
search and the person's profile button at the right; all of them are gone. The way to your people and spaces is now a button in
Activities' header (shown only with Spaces on), search is reached from the other places that open it, and the profile and
settings from Activities' header (and the Wall's, in the window). The row keeps its gap and the room under it.
Xode has no header of its own (14 Dec): its pages are ordinary pages with a back arrow to Xobe. Because this header draws no face, a phone's launch plays its `calm` dissolve
instead of flying to it (docs/launch.md "Format 3").

**The head on a phone that says `LaunchFace`** (every build in people's hands from 8.9.3; launch.md "Format 3"): the face of who you are
talking to sits alone at the top centre (row: grow, face, grow; no search or profile button, as on every build), in that bot's
colour (Xobe red). A tap on it does nothing (there is no one else to pick); there is no name pill and no chevron, and the face
does not open people and spaces, which are in Activities' header (above), You ("Spaces and chats") and on Home. Where the head is
not pinned at the top (`dots`), it is the name plate alone, since the launch could not land there. A build that also says `TurnFace` draws the
face as one you can turn with a finger (it springs back on its own).

**All of it is the server's** (shell/modeHead.ts): a build without `BotFaces` carries only Xobe's red face, so it is sent every
other colour's face by address (`faceSource`, `/faces/face-<colour>.png`,
tulmi/faces, served immutable by routes/app/staticFiles.ts). A phone without `TurnFace` that has the `gesture` and `motion` blocks
is sent the head in 3D (`spun`): the art's exact figure built in Blender (its outline, ears and antennas given depth, matte deep
black, the camera straight on without perspective so facing you it is the picture) and rendered from every angle (tulmi/scripts/head3d;
all the way round in 10 degrees, tipped to ±45 in 15), the glass painted with each colour's own art, one sheet per colour at
`/faces/turn/<colour>.webp`.
A box in the face's place that never moves takes a tap (the picker) and a drag both ways into `ui.<into>` (`faceHead` for the
header, `face64` for an empty chat's big face, so two faces never turn together); the drag slides the sheet behind a window the
face's size so the angle under the finger shows (`step` keys, on the phone's UI thread), and let go it springs home to facing you
(`SPIN`: k 28, damping ratio 0.71). At rest the art itself shows, the very face the launch lands on. The antennas are alive at every angle
(`ANTENNA`, `livelyAntennas`). Each was rendered alone in 3D from every angle (one sheet each for every colour,
`/faces/turn/antenna-l|r.webp`), and a white cut (`/faces/turn/cut.webp`) covers the head's own antennas outside the head. Each
antenna is bent about its foot by a damped spring whose swings are worked out on the server (`ring`) and sent as keyframes. The
phone gives motion only where the finger is, not how fast it goes, so the swing is laid along the turn (`swingAlong`): turning,
they trail the way the head turns, swing past and ring down; tipped, they splay; let go, the head springs home through the same
swing the other way. They wake with a ring once the launch has landed (`live`, 4.5 s) and twitch now and then (`loop`).
How the phone takes it (the app's own motion and gesture blocks, which a server change cannot alter):
- **Keys from 0 up.** A drive's keys are read from 0 up, and a node with a key below 0 has its whole motion refused. The drag runs
  both ways from 0, so every drive is sent looped round 1000 (`along`), and below 0 it reads the same as it was meant to.
- **Parked layers.** Every layer the motion alone shows waits 10,000 points to the left, and its drive brings it back. With no
  motion played (motion off, safe mode, or past the app's 64 moving nodes), the art alone is drawn.
- **The finger.** It is taken by a box in the flow, sized, in a row of the face's place. A gesture's wrapper has no size of its
  own, so round an absolutely placed box it has no height, and Android never starts the drag.
- **Turning about the foot.** The antennas' turning nodes are in the flow too: the phone turns a node about its wrapper's middle.

A screen that
sends it states the blocks in its `needs` (bots/index.ts `statingGestures`). Under each answer the line is the answering bot's face and the time; names stay in
accessibility labels and in the picker. Every other build keeps the head above.

## 2. The two marks: "/" and "@"

Both are read **for nothing** (`botsBots/talkWords.ts`, pure, no model), and neither is taken on the client's word.

| Mark | Means | Rule |
|---|---|---|
| `/` | **a bot** | `/plan what's on tomorrow` goes to Plan Ease, with the `/plan` off the words. The slug has to be one of **this person's own** bots. |
| `@` | **a person** | `@Mom ask about the advance` is still answered by whichever bot fits, and that bot is **told it is for Mom**. |

**Why "/" is the bot and not the command.** A bot's own saved commands are already `/name` *inside* that bot
([bots.md](bots.md) section 6). At the door, before any bot is chosen, there is no bot whose commands those could be —
so "/" there is the choice of bot. The first `/word` that is one of the person's bots is read as one; **a `/word` that
is not is left in the words exactly as typed**, so the bot that does answer expands it as its own command, as it always
has. One mark, two heights, no ambiguity.

**"@" is a person, and the name is ours.** The chip sends an **id**; the server checks it is someone they still share a
space with and reads the **name off that list** — never off the body. The name is then cut down to what a name can hold
(letters, digits, spaces, `.'-`, 40 characters) and said to the bot as one plain line at the **end** of the words:
`(This is for Mom.)`. Last, so the person's own first words are what the door scores. This matches
[social.md](social.md) section 5: outside a group conversation, "@" means that person. Nothing writes `to_id`.

With Spaces switched off nobody is connected to anybody, so the "@" list is empty and the mark offers nothing
([spaces.md](spaces.md)).

**How the two lists look.** Each bot in the "/" list is drawn as **its own tiny bot**, in the look its kind wears and in its
colour (the same tiny figure a person is in "@"), never a dot: the list sends each bot's `kind`, and the clients draw it with
PersonBot's engine (`personBotCore.ts` / `personBot.js`, `kind`).

**"@" with nobody in it adds somebody.** When the People list has no one to show (nobody yet, or nobody by what follows the
"@"), it draws a small ink **+** and **"add people"** in tiny type instead of "Nothing here yet" (`MentionFieldProps.addPeople`,
capability **`MentionAdd`**). Picking it takes the "@query" out of the words and opens **a card over Xobe** to add a person
by their username: Spaces' own search as it is typed, and Spaces' own door to add (`POST .../spaces/people`, one to one,
[social.md](social.md) section 3), so a person is added the one way everywhere. Connected at once, they are in "@" as the
screen refreshes; asked, once they say yes. Only where Spaces is on, and for a build that declares `MentionAdd` and draws an
overlay card (`BotsMotion`); anything else keeps the words (`talkDoor.ts` `addPersonCard`).

**Talk's own names.** None are offered (`TALK_COMMANDS` is empty). `/new` is still Talk's own (`TALK_KEPT`) — never sent to
a model, never read as a bot — and it starts a new chat, as the head's balloon card's Start new does (section 4).

## 3. What draws in the chat

**The screen draws nothing new, and that is the design.** Every part of a turn is something the app already draws:

| In a turn | Drawn by | Where it comes from |
|---|---|---|
| the words | `answerBlocks` (`screens/bots/parts.ts`) | as every bot's chat draws them |
| **what the bot drew** | `showNodes` (`experience/bots/show.ts`) | the blocks **the bot itself chose from its own answer** — a choice, the steps, a table, a chart, a drawing ([show.md](show.md)) |
| what it found | `findsCards` (`screens/finds.ts`) | flights, stays, money, weather (`src/everyday`) |
| a routine to save | `routineCard` (`screens/routines.ts`) | the door's draft, sealed on the turn |
| a job, a payment, a yes waiting | `jobCard` / `payCard` / `waitsCard` (`screens/shell/doorCards.ts`) | shared with the Ask screen — one implementation, two screens |
| Share and Report | `answerShare` (`parts.ts`) | App Review 1.2 and 4.7.1 |

So a "bot interface" appears in the chat only where the answer needs one, and only as big as it needs, because the
model picks the blocks and the renderer gives them all one look. **A card is small on purpose**, and what it opens, opens under
it, in the chat (section 3d).

**What is left to do is a card any bot can leave** (`bots/cards.ts`, 26 Dec): a link among the answer's `opens` whose address
is the card itself (`x0-card:`), so every road that carries links carries it and every chat that draws links draws it
(`screens/bots/botCards.ts`). It is read as data: places and actions are lists of ours, and anything else is no card.

| Bot | Done in the thread | Its card |
|---|---|---|
| Babbl | how something is said, a word kept, a due word used | the lesson, a new language, the word with Play ([lingo.md](lingo.md) 8c) |
| Nudj | what its page's one box understands: a wait, a bill, the notes, a day, a family ask, a pasted notice (`botsBots/planTalk.ts`), before any model | Undo, Ask, Check and add, Open your Plan |
| Nomaz | the trip kept and added to (`trip_save`, `botsBots/tripTool.ts`), and read back each turn; links it opened here are on the trip page too | Trip to Goa |
| Kutt | the idea read from the talk while it answers (`cinema/propose.ts`) | Start the film, or start in 3D with its picture first; subtitles, dubbing and the watch check open under the answer |
| Sribbu | goes into a call (`meet/ask.ts`: only when the message is plainly that, now) | the meeting, the meetings, the mail |
| Keylessbord | writes in their own voice (`personality/voice.ts`); the newest answer reaches it whole, so "make it shorter" is about all of it | none: the words are the answer |
| Chamen | what was drawn, thrown or kept is said under the reading | the first two of "Go deeper" |
| Xode | its question back is said, with its options to tap; "ok, change it" is read with what came before | GitHub, the project |
| a bot they made | its rows | its page, once a row changed; Connect for an app it lacks |

Which card, for the bots whose answer does not decide it, is by rules (`bots/ways.ts`): one, and only where there is
something there about this ask.

Two things are new, and only these: each answer says **which bot gave it** (a turn's `by`), because one thread holds
every bot now; and a **drawing's taps go back through the door** (`ShowOpts.path`), because the bot that drew a choice
is not the thread's bot and need not be the one that should answer what was picked. The picks become the person's words
and are routed on their own merits.

**The front door's answers are drawn now.** `show` was asked for only where an answer is drawn, and the front door was
not such a place ([show.md](show.md) section 2). Talk is: `POST /v1/ask` takes `draw: true`, which reaches a **bot's**
answer only. The front door's own roads keep their visual ladder ([front-door.md](front-door.md) section 4), and an API
caller, a routine and a voice call still pay for no drawing.

### 3a. Photos and files, the way a chat app does them

On the phone (9 Dec), and in a window that says `BoxFiles`, what is on the message sits **inside the type box**, as part of the
message being written:

```
  ┌──────────────────────────────────────────────┐
  │ ┌──────×  ┌──────×  ┌────────────────×  ┌──  │   a row across the top of the box, scrolling sideways
  │ │ pic  │  │ pic  │  │ (clip) Goa iti… │  │    │   newest at the right; a file on its way last, dimmed
  │ └──────┘  └──────┘  │ 1.2 MB          │  └──  │
  │                     └─────────────────┘       │
  │      Say it…  / a bot, @ someone              │
  │ (+)                                      (↑)  │   the + and the keys stay at the foot, level
  └──────────────────────────────────────────────┘
  (+) → Photo · Camera · File     the insert card (the window: Photo · File · Screenshot · Paste); a pick closes it once the file is up
```

* **The row** (`ask.ts` `boxFiles`) is drawn in Talk's "/" box, Talk's plain box and each bot's own chat bar (`parts.ts`
  `chatBar`), for a phone that can upload and for a window that can upload and says `BoxFiles` (`filesInBox`: `FileUpload`, files
  on, and the phone or `canBoxFiles`). It is the box's first child; the field
  and its keys stay in their own row under it exactly as before (`inputBox` `top`), so with nothing attached the box is the size
  it always was. The box clips to its own rounded corners, so a row cut at the right edge is cut inside the curve.
  * **A picture** is a 64 pt square, corners 14, its picture bound to the phone's own copy of the file (`shots.<i>`, the upload's
    `sent.pic`, a `file://` address the Image draws). Anything else is a tile as tall, 172 wide: its kind's glyph in a small round,
    its name on up to two lines, its size under it.
  * **Each has a round × on its corner**, 22 pt, ink on paper with a grey ring so it reads on a white picture and a dark one. It
    takes that one file off, at the same place in all three lists (below), and nothing else.
  * **Several** sit side by side, 8 apart, and scroll sideways where the phone says `ScrollX` (the window: `BoxFiles` brings it,
    it has no `ScrollX`); a phone without it wraps them onto a second row. At most `INSERT_PATHS.most` (8), as before.
  * **The first one lines up with the + key** in Talk's box (10 in from the box's left, as the + is; the window's 8), and with the
    words in a bot's chat box, whose + stands outside it.
* **Three lists, always in step.** `attach` (the refs that are sent), `shots` (the pictures on this phone) and, for a box that draws
  the row, `attachSizes` (each file's size in words: the ref has only its bytes, and `sent`, which has the words, is cleared once
  the file is on the list). A pick, a paste, the insert card's Clear, a ×, a send (`askMoment.ts` `start`), a failed send
  (`failed`) and its end (`done`) all move the three together (`sizes` on `uploadAdd`, `pasteAdd`, `insertCard` and the moment's
  files). Only the boxes that draw the row keep the third list; everything else is exactly as before.
* **Pasting** is the same as inserting: a picture pasted into the box (long press then Paste where the build has `PasteFiles`)
  goes up through `pasteAdd` (`uploadFile` pick "clipboard") and lands in the same row as soon as it is up, with its thumbnail
  (the app writes the pasted picture to its cache and hands that address back as `sent.pic`). Pasted words stay words.
* **The icons move, on a phone that plays the motion block** (`kit.ts` `canGlyphMotion`; `glyphs.ts` `movingMark`, keyframes
  only, so a deploy carries them). The video call's eyes and the voice key's bot blink now and then, each on its own loop; the
  meeting's mugs steam without end, and a tap makes them toast before the room opens (`modeHead.ts` `afterToast`: the page's
  `roomToast` is on for `TOAST_MS`). A send key drawn by the server (`roundButton("send", …, { fly })`, the plain box and the
  bots' own chats) lands its plane as the key arrives and takes off on a tap, the words going when it has left
  (`SEND_TAKEOFF_MS`); the "/" field's own key does the same in each app's own code (the phone's `SendPlane.tsx`, the window's
  `mention.js` `mfFly`). Every loop's first key is the still glyph, which is where Reduce Motion leaves it. Everyone else gets the
  still marks and the plain taps, byte for byte.
* **The window's own send key gets the airplane from the server.** The window's "/" field draws its send key in its own code, and
  every build before `SendPlane` draws an arrow there. To such a window the server lays the key's face over it (`ask.ts`
  `deskSendFace`, `kit.ts` `needsSendFace`): the same 36 circle in `boxSendKey`'s place, opaque, ink when there is something to
  send and the key's own faint grey when there is not, taking no taps, so a click reaches the window's own key and sends as it
  always has. A window that says `SendPlane` draws the airplane itself and flies it on a send, and is sent nothing over it.
* **A photo on its own is a message.** The "/" field shows its own send (an airplane seen from above, the same path as `glyphs.ts`
  `send`; "arrow" below, from when it was one) only once a word is typed (the app's `canSend`:
  words, or a shared thing) and nothing tells it about files, so while there are files and no words **the box's own send**
  (`boxSend`, the same size and look as the field's arrow) stands where the keys stand, and the mic and the voice key are not
  there. The window's "/" field always draws its arrow, faint until a word is typed, so there the box's send is laid over that
  arrow (`boxSendKey`: absolute, 8 in from the row's right, centred). The moment a word is typed the field's own arrow takes over; the two are never shown together. In the plain box the one
  send key shows for words or files, and it and the return key send the files with no words (`sendField` `files`). With no
  words the bot is told what came ("Have a look at this photo.") and the person's turn keeps no made-up words, only the files.
* **After sending** the box empties at once and the files go up with the bubble; a send that fails puts the words and the files
  (with their sizes) back in the box, in the row.
* **The voice strip, the mic card and the insert card** stay where they were, above the box; on the phone the ask moment is
  in the thread (section 5a), in the window it is above the box. In a window with
  `BoxFiles` the insert card draws the pictures too, not only their names.
* **Level keys.** The +, the field's line and the keys share one middle in every box, on one line and as the words grow:
  * The phone's "/" field is 52 tall on one line (8 of padding, a 36 line of 20 with 8 above and under it, 8), and grows upward a
    line (20) at a time to a 120 field, then scrolls. The + and the keys stand at the box's foot, 8 up (`alignSelf: "flex-end"`,
    `paddingBottom: 8`), which is where the field's own arrow stands, so a 36 key's middle is 26 above the field's foot: the middle
    of the last line. The placeholder is the first and only line on its own, so it is level with them.
  * The plain box (a 44 field, one line, its words centred) is one row centred on its cross axis, so the + inside it, the words
    and the 40 send share the row's middle.
  * The window's "/" field is one line in a 40 line box, so its + and the box's send are centred in the row.
  * A bot's chat box has its + (46) outside it, at the box's foot, lifted by half of what the box is taller than the key on one
    line: 8 for the phone's "/" box (62), 4 for a plain box (54), 2 for the window's "/" box (50). A window without `BoxFiles`
    keeps its + as it was.
* **The thread shows what was sent**, on the person's own turn above their words: a photo as itself, by a signed link to their own
  upload made fresh each time the thread is drawn (`media/link.ts`), any other file as a chip with its name. The turn keeps the
  refs (`extra.files`: id, name, kind, mime, size), never the bytes.

**Not done, and why:**

* **No picture before the upload ends.** While a file goes up the app keeps only its name, its pick kind and how far it is (`up`:
  TAILZU-FRONTEND `app/src/media/media.ts` `show()` writes `progressOf(…)`, no address); the local copy arrives with the answer
  (`sent.pic`). So the file on its way is a dimmed square with a camera glyph (a picture) or a dimmed tile with its name and the
  percentage (anything else), with a thin bar across its foot, and its picture appears the moment it is up.
* **No × on a file still on its way.** Nothing in the contract stops an upload that has started (a second pick replaces it), and
  hiding the tile would only let the file land on the message unseen.
* **A video is a tile**, not a picture: the Image cannot draw a video file.
* **A window that does not say `BoxFiles`** (every one out today) keeps the old arrangement, byte for byte: a chip for a file on
  its way, then the strip of what is on the ask with its own send, above the box (`askFiles`; a name per file, since it draws no
  picture). `BoxFiles` (`shared/types/sdui.ts` `BOX_FILES_CAPABILITY`, `kit.ts` `canBoxFiles`) is said by a window release that
  draws an Image whose `source` is bound to state, a `Scroll` sideways, a key laid over a tile's corner, and joins a pasted or
  dropped picture to the row (`on.onPasteFiles`). In such a window Talk's box neither grows nor shrinks (`inputBox` `keep`): a box
  that clips may otherwise be squeezed to nothing by the column it stands in.
  Home's ask bar, the Ask screen and Xode's task bar keep the strip above their box too, on every build.
* **Not yet:** pictures in a bot's answer, and a picture that is not kept (a server with no R2) shows as an empty frame.

### 3b. Pictures, made when asked

"Make a poster for Riya's birthday", "draw a cat on a skateboard", "logo banao mere cafe ke liye", or a photo sent with "remove
the background": Talk makes the picture and the **Cinema** bot answers with it, under its words. A tap opens it to change (section 3c).

* **What counts** is the router's to say (section 6q), at 0.75 sure or more, because a picture costs money and most of a minute.
  Less sure, the bot that answers decides, with the same tool. The old word rules (`botsBots/pictureAsk.ts`) are read only when no
  model could be asked: they took "Draw the curtains at 7pm" and "What colour should I paint my bedroom?" for pictures.
* **The engine is the cinema bot's** (`cinema/service.ts picture`): it reads the ask, picks the model for what the picture needs
  (words to spell, a face to keep, a logo), makes it, checks it, charges it to the person and keeps it, under the bot's own
  daily cap and the AI permission. The photos they attached go as its references (`server.ts` reads them from their files).
* **The photo may be the one just sent** (7 Dec): "turn it into a cartoon" a message after the photo sends none of its own, so
  the newest photo on the person's last few turns is the reference (`botsTalk.ts threadPhotos`).
* **Money, said plainly, is kept by the book** (docs/book.md): the router names `book_keep` or `book_find` as the first step and it is
  kept or answered there, on the thread as Talk's. Anything else about money goes to the bot, which has `book_keep`, `book_find` and
  `book_change`. Off with `BOOK=false`.
* **The bot can make one too** (8 Dec, `bots/tools.ts make_picture`): the router's first step is the fast road. Whenever the
  Cinema bot or Talk answers and sees an ask for a picture the router did not name, it makes it with the `make_picture` tool:
  the same engine, the same caps and refusals (a refusal comes back as the tool's words, so the bot can say why). The photo is
  this message's own, else the one just sent (`photos` on `/v1/shell/ask`, from `botsTalk.ts`). One picture an answer; it rides
  on the answer as `answer.images` and is kept on the turn. No other bot has the tool.
* **A file is read for whichever bot answers** (7 Dec, `routes/ask/front.ts`): in Talk the answering bot need not have the Files
  skill, and it is not told it cannot read what was already read for it (`bots/scope.ts filesRead`).
* **Its refusals are the answer** (no AI permission yet, today's pictures used up), so the thread says why there is no picture.
* **The turn keeps the picture's id and type** (`extra.images`); the thread draws it by a signed link made fresh each time
  (`cinema/media.ts`).
* **Off with the cinema bot** (`CINEMA`): with no engine, a picture is never offered to the router.

### 3c. Videos, songs, and changing anything by saying it (25 Dec)

"Make a 10 second vertical video of a chai stall in the rain", "make a birthday song for Riya", then "make it warmer", "cut the first 3
seconds", "undo". It all happens in the thread. No form, no settings, no other page.

1. **The router says it** (section 6q, `make_media`): a song, a video, a picture brought to life, a change, or undo. A change is about a file
   sent with the message, else the newest thing in the talk (`makeTarget`), and the router is told what that is. "Take out the red house" and
   "make it warmer" change it; "make another song" is a new one; a mail, a reminder or a list of workout music is none of these. It must be 0.75
   sure, because these cost money: less sure, the bots can still start one with their own `make_media` tool, in Talk only, one an answer. The old
   word rules (`botsBots/makeAsk.ts readMake`) are read only when no model could be asked.
2. **One question, only when something that matters is missing** (`missing`): a video's shape, when neither the words nor where it is going say
   it ("a reel" does), and what it is about, when they gave nothing. The shape is one card of three taps; typing or saying the answer does the
   same (`answered`). Said something else instead? The question is dropped. Everything smaller is chosen: ten seconds, a two-minute song.
3. **Started at once** (`cinema/make.ts`). A video up to 15 seconds is filmed straight through; a longer one shows its storyboard first and
   waits for one yes. The turn keeps a mark (`did.make`), and the thread draws it as it stands (`screens/bots/makeCard.ts`).
4. **There**: the thing itself, with Edit and Save under the newest. An older turn keeps the version it made, so scrolling back is the
   history. A tap opens the edit screen under it (docs/edit.md): the thing, one box, three quick changes, and Edit by hand for the whole screen.

5. **Again**: Reuse beside Save keeps it as a recipe (docs/recipes.md). "Make my festival poster again, for Holi" then makes it by its name: the
   router (`make_recipe`, 0.75 sure too) and the tool of the same name are told the recipes there are, and only when there are any.

Refusals (today's limit, still on the last change) are said as the answer. With the cinema bot or the edit desk off, the words go through the
door as before.

### 3d. Everything happens in the chat, and a press shows at once (1 Jan)

A card in the thread used to open a page, after a wait that showed nothing, so people pressed again. Now nothing pressed in the thread leaves it.

1. **The press is shown by the app, not the server** (`experience/bots/inChat.ts press`, `once`). It writes what was pressed into the page's state,
   then sends. The button turns to "One moment…" or its card to "Opening…", and a second press does nothing. What was pressed is kept with the
   page's **mark** (`talkMark`, a hash of what presses change): the page that comes back with the work on it has another mark, so the pressed look ends
   by itself. A failure gives the button back and says the server's own reason. With no news after four seconds, the page is asked for.
2. **What a card opens, opens under it** (`stays`, `stageNode`). The screen is the one its own page has, drawn with `ctx.inChat`: its body, without the
   page's head, its name, or a second box to type in. Back, close and "again" are steps in it. The screens that do are a list (`IN_CHAT`), and the
   route refuses any other.
3. **A bot's page is never opened from the thread.** "Open your Plan" is now "Show my week", and asks that here (`askedFor`).
4. **What is open is kept by the server** (`botsBots/talkStage.ts`), one thing for each person, in memory, for half a day. So the quiet reload that brings
   a message brings it too. A step that listens to no news (a lesson, a site being worked on) is not read again under the person. One that could not be read says to pull, and is. While one is open the
   thread keeps its first turn, because a phone keeps a part of a page by its place.
5. **A step never starts one of the chat's own state names** (`StayOpts.keeps`): what is typed and not sent, and its files, stay.

**A thing in 3D starts with its picture**, on the turn that offered it: the idea drawn first, then "Build it in 3D" or "Another", then the thing with its
sides, its files and a box to change it. `POST /v1/botsapp/talk/make { turn, do, words? }` reads what to make from the kept turn, goes through the cinema's
own doors (so its limits and its refusals are the same), and keeps what came of it on that turn (`did.make` `idea:` and `scene:`).

**What still leaves the chat, on purpose**: editing by hand (the whole screen to draw on), the settings, a payment app, a sign-in on another site (GitHub,
Google), and any link to the web.

| | |
|---|---|
| a press, a step, what may open here | `tulmi/src/experience/bots/inChat.ts` |
| what is open | `tulmi/src/botsBots/talkStage.ts` |
| the routes | `tulmi/src/routes/bots/botsTalk.ts` (`/talk/make`, `/talk/stage`) |
| the 3D cards | `tulmi/src/experience/bots/screens/bots/makeCard.ts`, `tulmi/src/cinema/scene/view.ts` |
| tests | `tulmi/tests/in-chat.test.ts` |

## 4. Xobe is the one door: nothing to pick

**No bot is picked to talk to.** There is no switcher and no card of bots (14 Dec). Talk is Xobe's one chat, every message
goes to Xobe, and Xobe routes it to the bot whose workflow it is (section 6, `bots/door.ts`): the model reads what every bot
does and picks, for every message. The answer lands in Xobe's thread with `by` saying which bot gave it. **"/" and "@"
stay**: "/plan …" names a bot (answered in Xobe's thread), "@Mom" names a person.

* **The head** (`shell/modeHead.ts`): Xobe's name plate (its black head and "Xobe"), or on a `BotFaces` phone its face at the
  top centre; not a button. It is the only head: **Xode has no head, plate or switcher of its own**. Xode's pages (its home,
  meeting it, its projects) are ordinary pages whose back arrow goes to Xobe (`back: toTalk`; while getting started the arrow
  rides in the steps' top slot, `setupTop(backButton(toTalk), stage)`, so its buddy stands in one place on every step).
* **`in` is not read any more.** A screen or link from before that opens `bots.talk { in: slug }` gets Xobe: its thread, its
  title, its box (`talk`). A message that still says `in` is Xobe's like any other, through the door, and never refused (it
  used to be 404 for a bot that was not theirs). `GET /v1/botsapp/talk` answers `in: null`.
* **A bot's page is a place, not a chat.** It says what the bot is for and keeps its own work (a trip, a day, a film). Its foot is
  **"Ask Xobe… /slug"**, which opens Xobe (`botSessions.ts talkKey`, `toTalk`); a starter tapped there is said to Xobe with that
  bot named, as "/" names it (`sayToXobe`: `POST /v1/botsapp/talk { message, bot }`), and Xobe opens with the answer in its thread.
* **Xode works from plain words in Talk.** A project's work asked for in plain words goes to it by the same route, and Xobe
  works out WHICH project from the words (section 6d): nobody opens a project first. The answer is the job card. Its own pages
  (projects, jobs) are still places, reached from those cards.

**Xobe's chats: the balloon (15 Dec).** Talk shows the **current chat** (the session last touched,
`botsBots/sessions.ts`). At the head's right edge, on Talk only, a button with one balloon (`glyphs.ts balloon`) opens
**Your chats** (`shell/modeHead.ts chatsCard`): every chat with Xobe, newest first, named from its first words, with when
it was last going and a tick on the one on screen, and **Start new**. A chat tapped is carried on
(`POST /v1/botsapp/bots/session/:id/here`) and Start new opens one (`POST /v1/botsapp/bots/sessions/talk`); either makes it
the current one, Talk refreshes onto it, and what is said next goes there. A chat nothing has been said in is not listed, and
while Talk is on one, Start new makes no other. It is an overlay card where the build draws one (`BotsMotion`), a plain card
under the head elsewhere. At the head's left edge, on Talk only, a plus of the same size, **Make a bot**, opens the make screen
(`bots.make`) straight from Xobe; being as wide as the balloon, it keeps the face at the top centre at the screen's middle,
where the launch lands. Within a chat a dotted line still marks a long silence and a rule the day
(`screens/bots/parts.ts threadBreak`).

## 5. The thread

One thread, kept under the slug of the built-in generalist (`talk`), **whoever answered** — that is what makes it one
conversation rather than one per bot, and it is why the next message has a subject. The specialist bots keep their own
threads for their own pages, untouched.

A turn carries, beyond what every chat turn carries:

* **`by`** `{ slug, name, color }` — the bot that answered. Only Talk's thread has it.
* **`did`** `{ job?, upi?, finds?, needs?, routine? }` — what the answer left to do: ids and counts, never words a model
  wrote. The cards are drawn from it.
* **`forName`** — who the message was for, as it was shown when it was sent. A name, never an id.

All three are read back through a checker, because a kept row is data like anything else (`botsBots/chat.ts byOf`,
`didOf`). **A turn with no words is still kept** when it has a card: a job started or a payment filled in *is* the
answer. A turn with neither words nor anything done is the one case there is nothing to keep.

Sessions work as they do everywhere (`botsBots/sessions.ts`): a message joins the one last touched, and nothing is
deleted. Clearing is the person's own to do.

**The read is the current chat** (`chat.ofSession` of the session last touched, oldest first, the last forty turns; the
turns as kept when there is no session yet), with `sessions` (the last thirty chats) for the balloon card, and a message
with no session named is read in, and kept to, that chat (section 4). `?session=` still reads one session alone, for a link
to it.

### 5a. Sending on the phone: one chat, going on in one place (12 Dec)

On the phone, what is sent and the answer as it comes are drawn **at the end of the thread**, as its own turns are
(`askMoment.ts askMomentInThread`, `talkDoor.ts threadMoment`), not in a pane over the box: the person's bubble is the
thread's own bubble (`parts.ts bubble`, words whole), their pictures are drawn at the thread's sizes (200 for one, 120 for
several) from this phone's own copy (`sentShots`), and the answer is written in under the thread's line for the bot of the
chat. The page follows the end while it is near it, as a chat does (no `holdEndWhile` on the phone).

**While you wait** (`askWait.ts`; the pictures: [wall3d.md](wall3d.md) "Xobe while you wait"). In Xobe's own chat, on the phone and in the window, one
small creature waits with them, 42 tall. It is one of the call's eight (`waitXobe.ts whoWaits`): the same for the whole ask, another for
the next. It is in one place at a time, and the place is what is really happening:

| Where | When | What it does |
| --- | --- | --- |
| beside the message just sent | no step yet, or "Reading…" | has it, and is pleased (the frog and the chameleon take it with their tongue) |
| over the edge of the box | "Thinking…" | looks about, taps a finger |
| in the line, before the step's words | any other step | searches (a glass), writes (a pad) or reads (a book), as the step says |
| in the line | the answer's words are coming | says it |

* **The box and its keys are never touched**: the one over it only looks over its edge.
* **Stop is a sign**: at the other end of the line the creature's own hand holds up a small stop sign, swaying, and shaken now and then (`waitSign`). A tap
  stops the answer and the sign goes. Every other chat keeps the word.
* **Nothing else moves** when it goes from one place to the next: the line keeps its height throughout, and the one over the box takes no room.
* **Thinking after something was looked up says "Putting it together…"** (`askStream.ts TOGETHER`), so the wait never seems to start over.
* Plain pictures and conditions: any build with `AskStream` draws it, with no app update. One without gets the bot at the corner, as every other chat does.
  The pictures are read ahead from the first word typed (`waitReady`), about 450 KB, once.
* A new step in `stepWords` needs its place: `waitAt`, where exactly one place holds for every step.

**A send that lands does not refresh.** The kept turn comes in by the quiet reload the send's own POST sets off (the door
publishes `bot:talk`, which Talk listens to): the Store, the scroll and the box are kept, and there is no spinner. The
screen's state carries `talkAt`, the newest turn this draw of the thread has; the send notes it in `talkWait` before the
call goes out, and the moment is drawn while the ask is out or the thread still ends there. The quiet reload brings a tree
that ends at the kept turn, so the moment goes in the same frame the turn comes in. If no reload has come after 4 s
(`LAND_FALLBACK_MS`: no live socket, an older build) the send refreshes as it always did, and never while a voice
conversation is on (`TALK_REFRESH`).

**The newest picture lies over this phone's copy** (`sentFiles` `underlay`): the kept turn's signed link is drawn over the
picture that was in the moment, so it does not go blank while the link loads. A screen drawn afresh has no copy and draws as
before. **A file still going up holds the send** ("One moment, your file is still going up."): sent then, the words would go
without it and it would land in the box after them. An empty thread's starters give way to the first thing sent.

**A tap in the thread is the same send** (`sendWords`): a starter, a next question, a choice, a form. `nextTap` in the screen's state says
which next question is out (`askNext.ts`): that pill is then the message's own bubble and the moment draws none (`stood`). `talkWait` is set
after the words, so a stopped or failed message is never drawn again on the way to the next one.

The window's moment stays over the box and a send refreshes; what was tapped comes in there from above (`came`).

## 6. The door

```
POST /v1/botsapp/talk { message | picks, in?, bot?, to?, session?, streamId?, attachments?, tz?, clientId?, typedAt? }
   │  in: not read (an old screen's; the message is Xobe's like any other)
   │  readTalk: "/" → a bot of theirs, "@" → an id checked against their own people, "/new" → starts nothing
   ▼
POST /v1/shell/ask  (unchanged: the routine draft, the outbox's answer-once)  + draw: true
   ▼
POST /v1/ask        (unchanged: the front door's rules, its pick of a bot, its guards and budgets)
   ▼
chat.keepDoor       both turns on the thread, with `by`, `did` and the drawing
   ▼
{ turns, shell, session }
```

| Route | |
|---|---|
| `GET /v1/botsapp/talk?limit=&session=` | the current chat oldest first, every chat (`sessions`) for the balloon card, and who "@" offers (`in` is always null) |
| `POST /v1/botsapp/talk` | one message, done, and kept: in Xobe's chat, or with `in` in that bot's |
| `DELETE /v1/botsapp/talk` | start Xobe's over |

**`in`** (the switcher's bot, before 14 Dec) is not read: every message is Xobe's and goes through the door, kept in Xobe's
thread. A bot named with "/" (or the field's chip, or a bot page's starter) is checked against the person's own bots and
answers through the door, in Xobe's thread with `by`.

**A refusal keeps nothing.** When the door says no — the day's allowance spent, overloaded, stopped — its own answer
goes back as it is and the thread is untouched. A thread holding the person's words with no answer under them reads as
an answer that was lost.

`BOTS` off: every route here is 404 `bots_off`, as the rest of the bots area is.

### 6b. Every app they connected, and their sites

Talk is one thread every bot answers in, so the bot answering there is not held to its own short list of apps. Talk's door
marks its messages `everyApp` (`botsTalk.ts` → `/v1/shell/ask` → `/v1/ask`), and then:

* **The answering bot gets every app the person connected** (`bots/run.ts`: its own list first, then the rest), each app's
  tools under its usual name (`gmail__search_mail`). The apps' own permission tiers hold: a read runs, a change asks first.
* **It is told what it can reach**: the apps by name, the sites they are signed in to, and what is being watched there with
  its latest card ("Headphones order — Out for delivery · arriving 6 pm"), so "where is my order?" is answered from it.
* **Sites stay read only** (`docs/sites.md`): what it may do with one is read, watch another page (`site_watch`) and open the
  order card (`order_options`, section 6p). It is told it cannot press, type, order or pay on them.
* **An ask about something they connected that no bot fits** ("anything from HDFC in my Gmail?", "is my Amazon refund done?")
  goes to Talk's own bot instead of the front door's road, which has no tools and would answer from nothing
  (`bots/service.ts target`, `touchesWhatTheyConnected`: an app or site named, or what they hold, "my inbox", "my order").
  Plain chat keeps its road.

Outside Talk nothing changes: a bot keeps to its own list, and no site is offered. Ask on the computer has their sites by a road of its
own, with no card in it (docs/sites.md "In Ask on the computer").

### 6c. The thread, as the working side reads it (6 Dec)

Xobe is one thread, but each message used to be routed and answered as if it were the first. Four things now ride with it:

* **Who answered goes to the door** (`botsTalk.ts exchanges`): the last eight exchanges, each with the bot that answered
  and what it answered: the newest one up to 2,000 characters, the ones before it 500. "Tell me about the seventh" is about
  the list just given, and used to be read with its second half cut off. What was drawn under it (the options on an order
  card) is said in a bracket after it. The picker reads "what they said -> who answered: how it began" (`bots/door.ts`), so
  a follow-up ("and Saturday?") goes where the last ask went.
* **An answer to a bot's own question goes back to that bot** (`askedBy`): when the newest turn is a bot's drawing and the
  message is its picks, or the label of one of its options, no model is asked who should answer. Only a bot of theirs or
  Talk's own, never Xode. Anything else typed is routed on its merits.
* **The answering bot is given the thread** (`bots/run.ts`): those exchanges become its history, with another bot's answer
  marked as that bot's, so "the second one" means something.
* **Only the apps the message is about** (`bots/apps.ts appsAbout`): an app named ("my gmail"), or the kind of thing
  asked for (mail, calendar), picks the apps whose tools are offered; words that say nothing are read with the message
  before; still nothing gives every app. The room for tools (24) is shared between the apps (`fairShare`), so the first
  app in the list can no longer take all of it.

### 6d. The whole talk, in the least room (6 Dec)

Eight exchanges are told as they were said (`bots/thread.ts` RECENT_EXCHANGES); a talk is longer than that. Everything before them is covered in two steps (`bots/thread.ts`):

1. **The outline, for nothing.** Each earlier exchange is one numbered line: what they said, who answered, how the answer
   began (`botsTalk.ts earlierLines`, up to the newest 120). When the outline fits its room (2,400 characters, about ten
   exchanges) the bot is shown it as it is, and no model is asked.
2. **Read in layers, when it is heavy.** The outline is cut into layers of 30 lines. The tiny tier reads each layer once,
   beside the new message, all layers at the same time (`thread_read`), and gives back one line on what that stretch was
   about and the numbers of the lines the message needs. The bot is shown every layer's line, so the whole talk is still
   covered, and the needed lines word for word. The small model only chooses and sums up: the lines the bot reads are
   the talk's own.

It rides in `<earlier>`, and the bot's "where to look" lines name it. Tried on a made-up talk of 75 exchanges with the
answer in the 12th: 11,168 characters became about 800, the right line was handed over, in 1.2 seconds, for well under
a paisa. If the small model is down, the newest lines that fit are sent. Every bot's own chat is covered the same way
(`botsBots/chat.ts send`, `outlineOfTurns`): its last sixteen turns (the newest four whole, the others up to 500 characters: `bots/prompt.ts`), everything before them as the outline, beside the
rolling summary it already keeps (`bots/memory.ts`).

**What an answer leaves to do is drawn here too.** A change waiting for a yes, and a link to finish in another app, were
dropped on the way into the thread, so in Xobe a bot could say "I've got that ready" with nothing to press. The door's
reply now keeps them (`chat.ts keepDoor`, `opensOf`, `approvalsOf`) and the turn draws the same buttons a bot's own chat
draws (`parts.ts turnActions`).

**Cards under an answer** (a choice to tap, steps, a table) are the drawing step, which is off until `BOT_SHOW=true`
(docs/show.md). With it off, Xobe answers in words only; that is a setting, not a fault.

### 6e. Speaking to Talk: the mic key and talking by voice (9 Dec)

Two ways to use your voice, both on the phone only.

**The mic key** sits at the right end of the box in Talk and in each bot's own chat, while the box is empty. Tap it,
speak, tap the stop key, and what you said is written into the box (the same `recordVoice` the ask bar uses,
`media.ts listenAction`). Nothing is sent: you read it, change it if you want, and send it yourself. Once there is a
word in the box the keys step aside and the field's own send key comes back in the same place (on the plain box, the
send key is shown again the same way). It writes where the field reads: `draft.text` for Talk's "/" field, `sayDraft.text`
for a bot's chat with "/" commands, and the plain box's own path otherwise.

* The first tap only *reads* the microphone permission (`checkPermission`). Allowed, it listens at once. Not yet, a small
  card opens above the box: "Let Xobe hear you", what the microphone is for, and one Continue. Only that Continue asks
  the phone (`requestPermission` with `primed`, because our card has already explained; App Review 5.1.1(iv)). A second
  tap on the mic closes the card. Blocked in Settings, the line that opens Settings shows instead.
* Gate: a phone that declares `VoiceRecord` (`media.ts canRecord`).

**Talking by voice happens in Talk itself.** Beside the mic in Talk's box (not in a bot's chat) is the voice key: a white bot
wearing a headset on an ink circle (`glyphs.ts` `voiceChat`), the size of the box's other keys. A tap starts a hands-free conversation with Xobe, which routes
what is said as it routes what is typed, and you stay where you are. The thread is still there and keeps up as the conversation is kept on
it, the box still types and sends, and a compact strip just above the box says what is going on. There is no separate talking
screen any more (`bots.talk.voice` is gone). It is **live first, with turns as the fallback** (`screens/bots/talkVoice.ts`,
placed by `talkDoor.ts`).

**The strip**, only while a conversation is on: at its left the face of the one you are talking to; then the state in a word
(Connecting, Listening, Thinking, Speaking, Paused, with a small ink dot that breathes while it is on) and the newest two lines of
words (what you said while it listens, what the voice says while it speaks, "Tap to talk" while paused); at its right a pause key
(the mic while paused) and End. While it is on, the mic key and the voice key are not in the box: the microphone is in use, and the
strip has its keys. The box itself stays, and does not move when the strip comes.

**Why it can live on the chat screen.** A voice session belongs to the screen's store: the app ends the live call, the turn's
listening and the speech when the store goes (`ScreenHost` leaveCall, leaveVoice, leaveSpeech). A quiet live reload keeps the store
and keeps every state path changed on this screen since the server last said it (`live.ts reloadQuietly`, `liveCore.ts
mergeLiveState`). So the thread can be reloaded under a conversation that carries on. Three rules follow:

* **One prefix.** Everything the conversation writes is under `v` (`v.phase`, `v.said`, `v.card` and so on), never a top-level
  path, so the merge keeps it as changed here, it never meets the mic key's state or Talk's own, and its words are never taken for
  typing (a reload is held back only while top-level words change with the keyboard up). Every action it adds starts with `v`.
* **No refresh while it is on.** A `refresh` gives the screen a new store, which ends the conversation. Everything that would refresh
  while one is on waits for the quiet reload instead (below).
* **Nothing starts by itself.** No `onAppear`: the key starts it, and a reload draws the same tree with the state it had.

**Typing while talking.** The box sends as it always does: on the phone no send refreshes (section 5a), so a conversation is
never ended by one; the fallback refresh after 4 s is skipped while one is on. The starter chips on an empty Talk do the same. What was typed, and its answer, are also told to a live
conversation on the same thread (`talkLive.told`: two items of the conversation, the person's words marked as typed and the answer as
it would be said, each cut to 600 characters, with no reply asked for), so "what did it say?" makes sense to the voice. A message
typed on another device is told the same way. The live conversation's own `ask` carries a mark (`x-talk-live: ask`) and is never
told back to it.

**Taps on the thread while talking.** An answer's drawing (a choice to tap), a change waiting for a yes, a job's question: each is
a write and then a `refresh`. One shared piece, `talkVoice.ts quietTaps`, goes over the thread once: a refresh after a write whose
route publishes a topic Talk listens to (`live/topics.ts topicsForWrite` against `topicsForScreen("bots.talk")`) becomes "refresh
only if no conversation is on", so while one is on the change comes in by the quiet reload. With no conversation on, each runs
exactly as before.

* Keep the conversation: answering a drawn choice (`POST /v1/botsapp/talk` with picks), a change's yes or no (`/v1/tasks/:id/approve`,
  `/deny`), a job's question answered (`/v1/code/jobs/:id/answer`), and anything sent to a bot's own chat
  (`/v1/botsapp/bots/chat/:slug`).
* Still end it: adding a person from "@" (`/v1/botsapp/bots/spaces/people`, which publishes nothing Talk listens to, so without
  the refresh the bar would not learn of them), saving a routine (it opens another screen), any link or button that opens another
  screen, and "Try again" on the note that the thread could not be read. (The history and research readers under the thread never
  refresh on Talk, so they leave a conversation alone.)

**Live** (a phone that says `VoiceRealtime`, which 8.9.3 does, and a person Talk's live conversation is on for:
`botsBots/talkLiveSwitch.ts`, the switch, `OPENAI_API_KEY` and `TALK_RT_ALLOW`). One realtime conversation, on the same machine as
Nudj's call (docs/plan-ease.md "Realtime voice", app docs/STREAMING.md "The realtime call"):

1. The voice key reads the microphone permission. Allowed, it starts the live call (`vCall`, a `voiceCall` with Talk's paths and
   everything under `v`); not yet, the conversation's own card ("Let Xobe hear you", one Continue, `primed`) opens above the box,
   and its yes starts it. A second tap on the key closes the card, and the key closes the mic key's card as it goes.
2. The phone talks straight to the voice service over WebRTC. Our server does the SDP exchange with its own key and holds a side
   connection on the same conversation (`botsBots/talkLive.ts`), where everything that matters happens: the AI permission asked again
   on every turn, each response's cost recorded, the idle end, the hard length, the transcript kept in the chat. The phone's data
   channel is read only.
3. The voice is X0's (or the chosen bot's, by name) in a natural voice: the realtime voice nearest the one the person picked to be read
   to in (`realtime/voices.ts`), as the call chooses it. It says a few words of hello once connected, then answers by itself as the
   person speaks, and talking over it cuts it off.
4. **The brain is Talk's door.** The voice answers greetings, thanks, "can you hear me", its last answer again, and small talk by
   itself. For anything else (their own things, their bots, the web, a fact it is not sure of, anything to be done) it calls its one
   tool, `ask`, with the request in the person's own words, says a short holding phrase, and the server sends that request through
   `POST /v1/botsapp/talk` with `mode: "voice"` (and `in`), as the person, exactly as a turn would. Every bot, tool, permission, budget
   and safety rule of Talk applies, and the door keeps the pair of turns. The voice is given the answer's `spoken` text and says it
   in its own words, and when `more` is true it says there is more in the chat. Past 8 seconds it says it is taking a while; past 45
   it is told the ask failed (the door goes on and its answer lands in the chat), and a failure or a refusal is said as one.
5. **The chat has the whole conversation, each exchange once, and keeps up.** What the voice answered by itself is kept as an
   ordinary pair (the person's transcribed words and the voice's spoken ones, `keepDoor`, with X0 as who answered on Xobe's thread),
   and the session publishes `bot:talk` (and the chosen bot's topic) once per pair kept. An exchange that went through `ask` is kept
   by the door alone, and the door's write publishes `bot:talk` like any message's (the route hook, `live/writes.ts`). Either way Talk
   reloads quietly and the new turns are right under the strip, so whatever an answer drew is there to tap.
6. **Pause** ends the live part and tells the server (`/stop`); Tap to talk (the strip's mic, or its words) resumes the same
   conversation (`resume: true`, its length carried on). **End** ends it, tells the server, and the strip goes; Talk stays as it is,
   and the next tap starts afresh, live.
7. **It falls back to the turns with no tap** when the live part cannot start (any non-200: the switch, the AI permission, the length
   used up, the server full) or breaks (the media drops and the view says it broke): `vFallback` sets `v.mode` to turns and listens.

* The doors (`routes/bots/talkLive.ts`): the shipped phone posts only `{sdp, resume}` and appends `/ready` and `/stop` to its path,
  so who and the clock are in the path: `POST /v1/botsapp/talk/live/<xobe|slug>/<tz>` -> `{sdp, maxSec}`, then `.../ready` and
  `.../stop`; `GET /v1/botsapp/talk/live` is the phone's `viewPath`, `{state}` alone: `ended` means the server ended it and the
  conversation is paused, anything else means it broke. `POST /v1/botsapp/talk/live {sdp, resume?, in?, tz?}` and `/live/ready`,
  `/live/stop` do the same for a caller that can send a body. The start's checks, in order: the switch and the key and the allow-list
  (404), the AI permission (403), bots on (404), the bot being theirs (404), one already live (409), the length used up on a resume
  (409), this process full (503, 40 at once), the offer (400). Nothing reaches the voice service before the last one, and none is
  about money.
* **The cost is recorded, never capped**: each response priced exactly as the call prices it (same price table), on the one
  `[talk] live` log line (`usd`, `paise`, counts, never words) and on the person's token log under Talk (`talk.live`). There is no row
  for a conversation, so no database total. What an ask costs is the door's, metered by the door as any message to Talk is.
* An error event from the voice service (an item it would not take, say) is logged by its code and ignored; the conversation goes on.
* Without the capability, or with the switch off or no key, the conversation is the turn loop below.

**Turn by turn** (every other phone that can talk back, and the fallback). planCall's turn-by-turn call with Talk's door:

1. The voice key reads the microphone permission. Allowed, it listens; not yet, the same card with one Continue.
2. **Listen**: `voiceLive` once, into `v.heard`, with live words in the strip; a second of quiet ends the turn. `duplex` keeps
   the phone's audio set up for speaking back.
3. **Reply**: what was heard goes to `POST /v1/botsapp/talk` with `mode: "voice"` (and `in` when a bot was chosen). Both turns are
   kept on the same chat, exactly as a typed message would be, and the thread reloads quietly with them.
4. **Speak**: the strip shows the answer without its marks (`v.turn.shown`) and says `v.turn.spoken` out loud, loud, with the
   phone's own voice; when the speech ends (`onDone`), it listens again, unless a pause or End came meanwhile.
5. Pause stops both; Tap to talk listens again. End stops both and the strip goes.

* Gate: the phone, with `VoiceLive`, `LiveWords` and `DoubleTap` (`canVoice`) and `BotCall` (`canCall`): `canTalkVoice`. A build
  without them, the window, and a Talk whose thread could not be read get no voice key and nothing of the conversation: Talk is
  exactly the tree it was for them, byte for byte.

**What ends a conversation.** End. A pause (it can be resumed). Leaving Talk any way at all: a bot's page, Activities, a link, the
app going to the background (the app ends a screen's call, listening and speech when its store goes, and the live call posts `/stop`
itself). Live, the server ends it after 60 s with
nobody saying anything (`TALK_RT_IDLE_SEC`; an ask still out or a reply still being made puts it off), with a short goodbye, and at
the hard length of 15 minutes over all its pauses (`TALK_RT_MAX_SEC`, a goodbye 15 s before); either way it shows as paused. The AI
permission taken back: at once. And a tap on the thread that still refreshes (the list above). **An abandoned session** (a phone
that vanished without `/stop`): never told `ready`, it is hung up after 15 s; told `ready`, the idle end says goodbye and hangs up
about a minute after the last thing said, and the phone's own backstop closes its media at `maxSec + 10 s` in any case.

**What the door adds for mode "voice"** (`botsBots/talkSpoken.ts`, applied in `botsTalk.ts`): three fields beside the
usual answer, which is itself unchanged and kept in the chat as written.

* `spoken`: what the voice says. Plain sentences: no marks, no emoji, no code, a link said by its words and a web address
  not at all. An address takes the few words that only point at it with it ("See https://…", "on https://…"), and a
  sentence left with fewer than two words is not said, so the voice never says "See." or "Book it on today". When nothing
  can be said out loud (only an address, only code), it says "It's on the screen." It stops at about 900 characters, a
  minute or so, at the end of a sentence.
* `shown`: the whole answer, its lines kept, only the marks taken off.
* `more`: true when the answer also left something only the chat can draw (a card, buttons, a change waiting for a yes, a job,
  a picture). The voice says there is more in the chat; it is right under the strip.

A message without `mode`, or with `mode: "text"`, gets exactly the answer it always did.

**Not done / known:**

* Proven only with fakes: the voice service, the phone's WebRTC and the side connection were stood in for in tests. A real phone
  with a real key has still to show the hello, barge-in, the holding phrase, the "taking a while" line, the goodbye, and that the
  voice really calls `ask` for the things it should and not for small talk.
* The items a typed message is told to the voice as (a user `input_text` item and an assistant `output_text` item, with no reply
  asked for) follow the voice service's published shapes, but only the real service can confirm it accepts them. If it refuses one,
  its error event is logged by code and ignored, and the conversation goes on without it.
* Tapping End in the moment after Tap to talk, while the phone is still checking the microphone permission, can still start the
  conversation again once the check comes back; End again stops it.
* While a conversation is on, the thread waits for the quiet reload, which the phone puts off by up to a second and holds back
  while the person is typing: a turn can land a moment later than a refresh would have brought it.
* The bubble of a form or a choice of several says its Send button's words until the kept turn comes in with what was picked.
* The live part's seconds and its "paused, resume" state are held in one server's memory: a resume that lands on another process,
  or after a restart, starts its length again, and a restart cannot hang up the conversations it held (Nudj's call sweeps its rows
  at boot; Talk has no rows). The phone's own backstop closes the media at `maxSec + 10 s`.
* An `ask` goes as the person with the sign-in last seen from their phone (the start, `ready`, each read of the view). A sign-in that
  expires in the middle of a long conversation with no read in between would make the next ask fail, said as a failure.
* The request the door keeps as the person's turn is the voice's restatement of what they said (complete enough to stand alone),
  not the transcription word for word.
* With a bot chosen, the message goes to that bot's own chat route, which takes no `mode`: the bot is not told the answer
  will be heard, so it may write a list or a link. The door still makes `spoken` and `shown` from what it wrote.
* No warm-up of the microphone (`voiceCallSet warm`): there is no answer to overlap it with here.
* A box holding only spaces counts as not empty, so the mic and voice keys do not show (and neither does the "/" field's
  send). The app's conditions have no way to say "only spaces" (no trim and no pattern), so this stays until they do.

### 6f. Xobe thinks, then assigns; and works out the rest itself (14 Dec)

Xobe is the front; every bot works behind it. The aim is the least asked of the person: what can be worked out is worked out.

* **The router reasons before it assigns** (`bots/door.ts` understand, role `bot_pick`): on the cheap tier (as quick as the
  tiny one and a better reader), it writes a short `think` (what they want done, whose job that is) before `bot`. The
  reasoning is never shown or kept; only short ids (`model:understood`, `model:deep`) leave the door.
* **It says when the answer needs careful thought** (`deep`: maths, a plan, a why, a choice with trade-offs). Whichever bot
  answers then writes on the code tier, which thinks before it writes (`bots/run.ts`): with room for that thinking on top of
  the answer's own (`REASONING_ALLOWANCE`, else the thinking takes the answer's room and it comes back cut), with a medium
  answer at least, and with up to ₹4 for the one ask on X0's own bots (`DEEP_ASK_PAISE`: a look at the web and then a thought
  answer cost ₹1.40 to ₹2.20, and the second call was refused at the ordinary ₹2). A bot of the person's own keeps the budget
  they gave it, and the day's cap holds everyone. If the money runs short after the looking, the answer is written from what
  was found on a tier that does not think. An ask that goes down the front door's own roads thinks there (`FrontCtx.think:
  "deep"` → `front/decide.ts` `xobe:deep`). With `BOT_STRONG=paid` (or `all`; `off` by default) such an ask is written by the
  strong tier for those people, held to ₹15 for one (`BOT_STRONG_PAISE`) and ₹60 a day for all of theirs
  (`BOT_STRONG_DAILY_PAISE`), a day apart from the bot's own; when one cannot be paid for, the code tier writes it. A lookup, a task and small talk stay cheap.
* **Nobody's ask goes to Talk's own bot, not to a word in it** (`bots/door.ts roadOf`). The front door's rules see a word
  ("screen", "card", "menu", "error"); the router read the message. "Which SIM card is best", "show me the menu of that place"
  and "my phone screen is cracked" were sent by a word to the page maker or to a code reply with no tools. Now the router can
  say a page was asked for (`page`, offered beside `make`), and then one is made whatever the words were
  (`FrontCtx.page`); with no such word from it, only a change to the page just made ("make it blue") goes there, and code
  goes down that road only with a project in hand. The rules alone decide when the router could not be asked.
* **A road that is not there is not taken.** With pages off on the server, or the front door off, Talk's bot answers in words
  instead of the person being told that something is not switched on.
* **A page that was made can be opened**: its turn has "Open the page" (`x0-page:<id>` in `opens`, `botsBots/needs.ts
  PAGE_SCHEME`), which opens the page's own screen.
* **Nudj and Keylessbord can look something up in Talk** (`run.ts LOOKS_UP`: the web search and the page reader, only there),
  because the router sends them asks that turn on a fact ("plan Saturday around the new film"). The bot that reads their mail
  stays without the web on purpose.
* **Xode from plain words** (`front/decide.ts`): sent from Talk (no project in hand) by someone with projects, the front door's
  model reads every message with their projects listed and names the one it is about; a change is then a job in it and a
  question is the code's, as if sent from inside it. One project only and a change to code: it can only be that one
  (`project:only_one`).
* **Connecting GitHub is all it takes** (15 Dec, `front/index.ts`). Beside their projects the router is shown their GitHub repos
  not added yet (`listRepos`: their own, and others' they can write to; 28 at most, names only), as `repo:<id>`. One it picks is
  added as a project there and then (`addProject`, as "Pick projects" adds it, its brain's first read started in the
  background), and the work goes on in it. Nobody picks projects first.
* **Which project, asked once.** A change from Talk, several projects or repos it could be, and the words named none: "Which
  project is this for?" (`pickFrom`, `project:which`), with up to four drawn as a choice to tap (`routes/ask/front.ts tapsOf`).
  The ask is remembered for 15 minutes; a project tapped or named next (80 characters at most) runs it, whole, in that project.
  Anything else said is a new ask, and the question is let go. A question about code that names none is answered across them.
* **GitHub not connected: the card.** GitHub set up on the server, nothing of theirs connected (`github: "none"`), and the ask
  was about their code (a change, a code question, or Xobe gave it to Xode): it is answered, with "Connect GitHub and I'll make
  changes like this in your code myself." and a **Connect GitHub** button (`decision.connect`, `github:connect`). The button
  opens Xode's first step (`x0-open:code.connect` → `bots.code.start { step: meet }`), which makes GitHub's install link fresh:
  a turn is drawn again days later, and GitHub's link is signed and short lived. Other callers get the words only.
* **Once connected, the ask goes on by itself** (`botsBots/talkResume.ts`). The answer with the card is marked on its turn
  (`did.need: "github"`, `botsTalk.ts`; `did.connect` on turns kept before 15 Dec). When GitHub sends them back connected (the App's install callback, or "Sign in with GitHub"'s:
  `routes/code/code.ts pickUp`), the ask before it is run again as theirs through the same front door (what was kept about their
  projects forgotten first), and its answer is put in Talk as Xode's turn: "GitHub's connected. Picking up where we left off."
  and the job card (or "which project?" with its taps), pushed, and the open screen reloaded (`bot:talk`). GitHub's page says
  "Xode is picking up what you asked for." Only while the marked answer is still the newest turn and within a day: anything said
  after it means they moved on. Picked up once (the new turn is the newest), one at a time per person; a failure says so in the
  thread ("Say it again").
* **The desktop's one key asks the same router.** `POST /v1/shell/route` (which bot the one key's words go to) is Xobe's
  understanding pick, not the rules-first match, and an ask sent to Xobe's own bot (`talk`) gets Talk's reach (every app,
  their sites). The desktop's Talk is the same screen as the phone's (server-driven), with the same door.

### 6g. Every bot says what it needs first, and Talk picks the ask up once it is there (15 Dec)

The GitHub flow (6f), for every bot (`botsBots/needs.ts`). A bot that is short of something leaves **one button** under its words:
a link in its answer's `opens` whose url is a need, `x0-need:<kind>[:<ref>]`. Everything already carries `opens` (the envelope,
the door, Talk's kept turn), so nothing new rides beside the answer. Talk reads the need off it and marks the turn
(`did.need`); the screens draw the button as the screen that gives it (`screens/bots/parts.ts needAction`).

| Need | Who leaves it | The button opens | Given when (`needMet`) |
|---|---|---|---|
| `github` | Xode, through the front door (6f) | Xode's connect step | GitHub's install or sign-in callback (`routes/code/code.ts`) |
| `birth` | Chamen with no whole chart (`oracle/run.ts`): "Add your birth details" / "Add your birthplace" | Chamen's cards (`edit=1`) | `PUT /v1/oracle/sky` keeps a whole chart (`routes/bots/oracle.ts`) |
| `birth_person` | Chamen asked about someone not added ("Rahul isn't one of your people in Chamen yet", "Add Rahul"), or added without a whole chart ("Add Riya's details", ref `p:<id>`) | Chamen's page; for someone not added, Add someone open with the name in it (`add=1&name=`) | `POST /v1/oracle/people` |
| `mail_setup` | the mail bot with no business ("Set up mail"), or one begun and not finished ("Finish mail setup"): `mail/digest.ts NO_BUSINESS`, `SETUP_UNFINISHED`, read in `bots/run.ts` | the mail bot's page | a business of their own comes back `ready` from any write (`routes/bots/mail.ts`) |
| `app` | any bot in Talk whose words name an app that is not connected, by its own name ("check my Gmail"): `bots/run.ts` | that app's Connect (`ref` = its id) | `POST /v1/connectors/:id/connect` (a pasted link that works) or the sign-in callback |
| `site` | any bot, or a step of a job, that needs a site the person has not signed in to (`site_connect`, `sites/offer.ts`): up to three, "Connect Zepto" (`ref` = its host) | that site's sign-in, which comes back here after | `POST .../sites/connected` (`routes/bots/botsSites.ts`); any one of those offered will do. A job waiting for it goes on first (`errands.given`), else the ask is asked again |

**Chamen reads who the question names.** "(This is for Riya.)" (Talk's "@") or the name of one they added ("what about Mom's
month?", by whole name or first name) is read for that person, not whoever is picked on the page (`oracle/people.ts namedIn`).
A capitalised name after "for", "about" or "of", or before "'s", that is none of theirs is said back with "Add <name>", and
nothing is read against the wrong chart. Days, months, planets and their own name are never taken for one.

**Picking it up** (`botsBots/talkResume.ts`). The route that saves the thing calls `needMet(userId, need)` (never throws, never
waits); server.ts hands it to Talk's pick-up. If Talk's newest turn is marked with that need (the same kind, and the same app
or person where both name one) and is under a day old, the words that asked are asked again: of Xode through the front door
for `github`, else of the bot that answered (`Bots.ask`, drawn, every app; a turn kept without who answered goes to the
need's own bot: Chamen, mail, Talk). The answer lands in Talk as that bot's turn, after a line saying what was given ("Got your
birth details. Here's what you asked."), pushed, and the open screen reloads. Still short of something, the new turn is marked
again, so giving that picks it up too. Once, one at a time per person; a failure says so in the thread.

**Adding one.** A kind in `NEED_KINDS`, its screen in `needAction`, its line in `talkResume` `RESUMED`, the bot leaving
`needButton(...)` in `opens` where it finds the gap, and `needMet` where it is saved.

### 6h. Video call, and Xobe's character (16 Dec)

**Video call** (screens/bots/videoCall.ts, `bots.call.video`; the head's camera button, where the live conversation is on and the phone
can hold one). It is Talk's own live conversation (botsBots/talkLive.ts), started at `POST /v1/botsapp/talk/video/<tz>` (then `/ready`,
`/stop`), which gives the session two more tools besides `ask`:

- `look { what }`: Xobe wants to see something. The view (`GET /v1/botsapp/talk/live`) says `wants`, Talk's topic is told, and the call
  screen reloads quietly (the call goes on) with the Show button lit and what Xobe asked.
- `show { title, steps }`: a guide on the screen, up to six steps, in place of the last.

The app in people's hands takes a picture only when the person taps Show: `uploadFile` with `pick: "camera"` opens the phone's own camera
and posts to `POST /v1/botsapp/talk/video/frame`. The server makes it a JPEG at most 1024 wide (ffmpeg) and puts it into the call as the
person's message (`input_image`), and Xobe answers (`talkLive.frame`, at most `FRAMES_MAX` a call). Pictures taken by themselves every few
seconds need a build whose Camera can send what it takes: not this one. Xobe fills the screen, another living creature in another colour each call,
in front of a room that suits it (now and then the person's own Wall bot is the one seen): waving, listening, thinking, talking, and laughing or sorry when that is what he is saying, by `c.phase` and the
view's `mood`. The pictures, and how to make them: [wall3d.md](wall3d.md) "Xobe on the call".

**What it is told it is** (talkLiveWords.ts `VIDEO_RULES`, 28 Dec). The call has rules of its own, in place of Talk's: it is X0, the
person's AI assistant, called on video as one calls a friend who knows a lot, there for whatever they bring to the call and show it.
It used to be Talk's rules with five more, and it spoke of the app, the chat and the bots, because those were all it had been told of.

- It never brings up the app, its chat, bots or features by itself; asked, it answers in a sentence.
- It starts on nothing of the chat. Called back within half an hour, it is told the last six exchanges of the call before
  (TalkLive `lastSaid`, read from what is kept of the call, so a deleted one is not remembered). `ask` still knows the whole thread.
- `ask` is described by what it does, not as asking X0. An answer that left a card in the chat is mentioned only when the card
  waits for their yes or their choice.
- Its hello picks up a call; its goodbye hangs up and says they can call again, not "carry on in the chat".

Talk's own voice (6e) is told what it always was.

**Captions.** What the person last said and what Xobe is saying are written over the picture as the call goes, under "You" and "X0"; long
words keep their newest lines in sight. The CC key beside Show puts them away and brings them back. They are on to begin with, and the choice is
kept on the phone for the next call where the build has the `local` block (`videoCall.captionsOff`); any other keeps it while the page is open.

**Xobe's character** (the person asked for it): witty, wise, funny, plain and open; the person runs things and Xobe works for them; a
telling-off when it is earned, briefly and warmly. It is in Talk's own bot (bots/builtin.ts: its tone and three rules) and in the live
voice (talkLiveWords.ts `XOBE_CHARACTER`, for Xobe only: a person's own bot keeps its own tone). The meeting reader (docs/room.md) speaks
the same way.

**The camera on by itself** (a build with `CameraEvery` and `SendFile`, sent over the air; the call screen then states the `media` block):
a small view of what the phone sees, the back camera first and a tap to turn it round. It takes a picture every 5 seconds and sends it
to `…/video/frame?auto=1`; the server keeps only the latest and says nothing of it. When Xobe calls `look` and that view is under 15 seconds
old (`SEEN_FRESH_MS`), it goes into the call at once as the person's message, and the Show button is not needed.
There, Show takes its picture with that same camera and the call stays in front. Older builds: Show opens the phone's own.

**After the call** (botsBots/callKeep.ts, 27 Dec). A call that is over is a row on Activities, and its page (`bots.activities.item?id=vcall:<id>`,
screens/bots/callAfter.ts) has a few lines on what came of it, what is left to do, **each picture X0 looked at with what it said to it**, the steps it put on
the screen, and everything that was said, a tap away. Copy, Share, Call X0 again, Delete (the pictures go too). The call screen, once it has ended, has "See what came of it".

- **The pictures that matter are the ones X0 looked at**: shown by the person, or the camera's own when X0 called `look`. The rest of the camera's pictures are
  never kept. The same view twice is one picture (`alike`); at most 24 a call. They are private files under the person's own folder, opened by signed links
  (`/v1/botsapp/talk/calls/pic/…`).
- **What was said** is noted as it happens (TalkLive `beat`, `picked`) and handed over in one place, when the call ends for any reason (`leaveKept`), in the
  background: nothing of it can hold up or break the hang-up. A call carried on after a pause is still one call. One where nobody said or showed anything leaves nothing.
- **The write-up** (role `call_read`, the cheap tier, on the person's meter) comes some seconds later; until then the row says "Writing it up". With no AI permission or no
  model, the pictures and the words stand by themselves, and the row goes by the steps' name, or "Video call with X0".
- **Kept 30 days**, as long as Activities shows it (`sweep`, once a day); gone at once with Delete, Delete my data and the account. Table `video_calls`, migration
  0146; without it a call leaves nothing, and everything else works as before. Pictures need the R2 bucket; without one they are gone at a restart.

**A meeting in the room** is the head's people button: docs/room.md.

### 6i. "Hey Xo" (16 Dec)

While Talk is on show, on a build that says `WakeListen` (sent over the air: no new binary) and a phone that can hold the live
conversation, the screen says `wake` and the phone listens for its name:

- **On the phone, only loudness** (app media/wake.ts, wakeCore.ts): the recorder runs in short stretches; with nobody speaking each is
  thrown away unsent. A burst of speech (a few seconds) is sent to `POST /v1/botsapp/talk/wake`.
- **On the server** it is transcribed, checked for a call at its start (talkLiveWords.ts `wakeOf`: "hey / hi / listen / suno … Xo, Xobe,
  X0" in the ways the recogniser writes them, or a bot of theirs by name; "Xobe, …" alone at the start too; a mention in the middle of a
  sentence is not a call), and forgotten: nothing of it is kept or logged. Answer: `{ wake, said? }`.
- **Called**: the screen's `onWake` runs (talkVoice.ts `vWake`, the voice key's own start of the live conversation). What was said with the
  call waits up to a minute (`talkLive.woken`); the conversation says a word that it heard ("Yes?") and answers it, and the exchange is
  kept in the thread like any other.
- **It always gives way**: a call, a recording, a sound, a spoken line, the voice session, the app in the background, the screen gone. It
  never asks for the microphone itself. The line above the box says "Listening for "Hey Xo"" with Turn off (action `wakeSet`,
  remembered on the phone), or "is off" with Turn on.

**The voice** (ttsVoices.ts `voiceFor`, in the live conversation, Nudj's calls, spoken answers and read-aloud): the one the person chose,
always; else the opposite of theirs when the app knows it (a woman hears Onyx, Cedar in a live call: a man's voice, soft and steady);
else Sage, soft and calm, a woman's voice. Xobe's character says its voice is soft, warm and unhurried, that wit and a light joke are
normal, and how it sounds: thinking out loud for a beat ("hmm…"), small pauses, a real soft laugh or chuckle when something is funny,
an "oh!" when surprised; one touch a reply at most, none when it is serious; never a stage direction said out loud.

### 6o. Hey Xo anywhere, and a call that says why it fell back, from the server alone (18 Dec)

- **Hey Xo, anywhere in the app** (kit.ts `wakeOf`). Talk keeps its own listening, and every other phone page now listens
  too, for a person with live voice on.
  - Pages that use the microphone themselves (the video call, the meeting in the room: `noWake`), or keep the phone awake
    for a recording, do not.
  - Heard, the phone switches to Talk. Talk claims the wake once (TalkLive `claimWake`) and starts the conversation as it
    opens: a zero-height node with `onAppear: vWake`. The conversation answers what came with the call.
- **Why a live call fell back.** Every try to start one is kept for two minutes (routes `start` → TalkLive `noteTry`), and
  the call's view says how it went (`tried`). When a call falls back, the video call and Talk's voice ask the view and say
  why (talkVoice.ts `sayWhyItFell`):
  - the phone's own words first, from a build that writes them (`whyPath`);
  - else the server's refusal;
  - else "it reached Xobe, but the connection from this phone couldn't be made";
  - else "it never reached Xobe: something on this phone (the microphone or the network) stopped it".
- Found by this: Talk's live voice had been falling back to turns silently on an iPhone. Its fallback now says so once.

### 6n. The face as one component, so it never breaks (17 Dec)

The turn as data (shell/modeHead.ts `spun`) lives only on a page sent with the gesture and motion blocks. Any page too big
for them lost it: that is why the face stopped turning on a long chat (6l).

A build that declares **`TurnHead`** (the phone's bots/TurnHead.tsx, over the air) is sent the face as one component
instead (`turnable`, `turnHead`). It needs no block, so it is the same on the plain page.
- **Props:** the sheet (`/faces/turn/<colour>.webp`), its layout (`cols`, `yaws`, `yawStep`, `pitches`, `pitchStep`) and
  how the turn feels (`SPIN`).
- **Child:** the face at rest. **Fallback:** the still face.
- **On the phone:** the drag runs on the UI thread, shows the angle under the finger (turnHeadCore.ts, the same sums as
  `spun`) and springs home. In safe mode it is the still face.
- The antennas ride along as they are in the sheet. The springy antennas of `spun` stay with that path.
- Older builds still get `spun` (gesture and motion) or the old TurnFace, as before.

### 6m. Scroll back, through the whole chat (17 Dec)

**Nothing said is ever deleted** (chat.ts): a conversation is as long as it is. What one page can carry to a phone is not, so
the chat opens on its newest forty turns and grows backwards as the person scrolls up.

- **The window** (botsBots/talkWindow.ts) is per person and per chat. Each time the page nears its top, the Screen's
  `on.onStartReached` (a build with `ScreenStart`, app over the air) calls `POST /v1/botsapp/talk/earlier`: thirty more,
  and the page is told to draw again. The phone keeps the reader's place: the offset grows by exactly what landed above
  (Screen.tsx, endCore.ts `keptPlace`).
- The window goes back to the very first turn (2,000 at most on one page). Left alone 20 minutes, or moved to another
  chat, it is back to the newest forty.
- `GET /v1/botsapp/talk?window=1` reads that many and says `start` when they reach the first turn. At the top the page then
  says "This is where this chat began"; before it, "Earlier messages…" while it asks. A build without `ScreenStart` gets
  "Show earlier messages" to tap instead.
- **Older turns are drawn light** (talkDoor.ts `lighten`). Past the newest forty a turn keeps its words, who answered, its
  links and its pictures, and drops what was drawn under it and the approvals it waited on, so hundreds of turns still fit
  one page.
- If a page is still too big, `smallerTalk`:
  1. makes every turn but the newest ten light;
  2. then cuts their words to 600 characters;
  3. only then shows fewer turns. The turns it leaves out can be scrolled back to again.

### 6l. A long chat kept the face from turning (17 Dec)

**The bug.** Talk's face turns only on a page sent with its blocks (gesture, motion). A page that breaks any of the phone's
limits with them is sent plain instead (bots/index.ts drawLoaded). The limits are 512 KB, 2,500 nodes, 600 expressions and
so on. A chat of forty turns with long answers passes 512 KB, so once a chat grew long enough the face stopped turning,
with nothing said anywhere.

**The fix.**
- A screen can say how to make its data smaller (`BotsScreen.smaller`). Talk keeps two thirds of its newest turns each
  time, down to ten.
- The page is made again smaller, still with its blocks, up to four times, before it goes plain.
- Either way, the server's log says so, with which limits were broken
  ("screen too much for the phone: sent smaller, blocks kept" / "... sent without blocks").

### 6k. The head's two marks (17 Dec)

The video call and the meeting in the room are one family of two-tone marks (glyphs.ts `mark`), both inside the corners of a
camera's frame:
- the video call: Xobe's face, two eyes and a smile;
- the meeting: a voice, the room's conversation caught.

They replace a plain camcorder, and the `people` glyph, which Activities already uses for your people and spaces.

### 6j. The feeling in the voice (17 Dec)

The desktop's Ask has moods: each answer starts with a tag (`talk_reply`: laugh, ponder, done, sorry, surprised, shy, nope),
and Blip acts it out. On the phone, **the voice carries the moods too**.

- **The live call** (every bot, not only Xobe) is told `VOICE_FEELING` (botsBots/talkLiveWords.ts), right after the
  rules: amused with a soft laugh, thoughtful and slower, pleased, softer and lower when sorry, lifted when surprised,
  bashful when praised, and calm and firm when saying no. It also follows the person's own feeling: gentle when they
  are upset, lively when they are excited. Xobe's "How you sound" (laughs, "hmm…", small pauses) sits on top.
- **Blip on the video call acts the mood out.** A live reply has no tag, so its words, written before its voice has
  finished playing, are read for one (talk/speak.ts `moodOfSaid`).
  - The view carries `mood`, and the screen plays `MOOD_MOMENT`: react.laugh, l.mutter, celebrate, facepalm,
    react.leanaway, l.hum and shrug.
  - The screen is told only when the mood changes. Talk's own screen is never reloaded for it.
- **Read aloud:** `POST /v1/speak` takes `mood` (a TalkMood). It is added as a voice steer (`MOOD_VOICE`) to any
  `instructions`. An unknown mood adds nothing. The desktop can send a turn's mood with each sentence it fetches.

### 6p. Whatever Talk can open, the bot that answers can open (26 Dec)

The owner, at 3:23 in the morning and signed in to Swiggy: "See if any restaurant is taking orders". The answer said to name a
dish, and "Anything veg" was then answered with 'Say "order ghee podi idli" and the Swiggy card will appear'. Talk could show
that card all along. It opened it only for words its rules knew, before any model was asked, and the bot that answered everything
else had no way to open it and was told in its own message to hand the person the words. **The rule now: what a bot could tell
them to say, it does itself.**

| Tool | What it opens | Who has it |
|---|---|---|
| `order_options` (`sites/history/orderTool.ts`) | the order card, or the look into the best one (docs/site-research.md): their usual, a dish, a product, "anything veg", what is open now | any bot answering in Talk |
| `computer_task` (`bots/talkTools.ts`) | a job handed to their computer (`src/computer`) | Talk's own bot, from the phone, with a computer linked and no file sent along |
| `routine_draft` (`bots/talkTools.ts`) | the card to save something done again (docs/routines.md) | Talk's own bot |

Pictures (`make_picture`, 3b), the book (`book_*`) and signing in to a site (`site_connect`, 6g) were already tools, and a new
bot is started by the router (`make`, 6f).

* **The same service and the same card.** A tool hands the planner (`Bots.useOrders`, set where Talk's routes are registered) what
  the model understood, field by field (`ask.ts askOf`), and no rule reads it again: turned back into a sentence, "toy train" came
  out of the rules as nothing to buy. The sentence (`orderWords`) is only what the turn keeps. What comes out rides on the answer (`answer.order`,
  `answer.routine`), is kept on the turn as a typed order's is (`did.order`, `did.research`, `did.orderWait`,
  `did.routine`) and is drawn the same. Nothing else is drawn over it. An answer that comes back empty says the card's own line.
* **Only in Talk's own thread**, where it is kept and drawn (`RunRequest.cards`, set by the front door for a drawn, every-app
  ask). Never through a key, in the test console, or in a job working by itself.
* **It opens, and spends nothing.** Cash on delivery or paying online, the cart and paying stay the person's, on the card and on
  the site (docs/site-portrait.md 3b). A routine is saved by them. The computer asks there before anything that is hard to undo.
* **A computer job holds only words the person said or was shown** (`theirWords`: this message and the last two exchanges), and
  an address or a long number only if they said it themselves, since an answer may have quoted a mail. Words from a page, a mail or a file are refused, so nothing read can send their computer to work. A word that shuts, sends, deletes or changes something is held to the same rule as any other: "shut down the computer" needs "shut" to be theirs. Something for later is a
  routine's, not the computer's, and it is one job an answer. An ask picked up by itself once something was connected
  (`talkResume.ts`) never has this tool: the first time it was asked may have handed the job over already.
* **A computer job starts at once, quietly, and is answered here.** On a computer that is on there is no countdown and nothing to press,
  and Blip does not come out for it by himself: nobody asked him anything on that screen. What it does or finds out is written in this chat, like
  the answer to anything else (`computer/service.ts`), with a push. A question it needs answered first is asked here too, and ends the job. Only a yes it needs (a payment, something that can't be undone) or a sign-in brings Ask's card up
  on the computer, and the chat says it is waiting there. A job of more than a moment shows a small card on the computer with a Stop
  (`desktop.tasks.working` turns it off). One that waited, because the computer was off or locked for more than two minutes, still asks
  there before it starts.
* **No release was needed for it.** The app runs such a job as it runs any question. What keeps it quiet is the server, which leaves out
  what is only said or drawn (`computer/quiet.ts`: the tasks page says which run it is), and Ask's own page, which the server hands out
  (TAILZU-DESKTOP `guide/quiet.js`). An app from before 0.4.1474 does not take that page and shows Blip as it did, until it updates. Using
  Ask or starting a dictation on the computer in the middle of a job stops the job, and the chat says so.
* **With several computers it goes to the one it is for** (`computer/computers.ts`). A computer is a sign-in: the session its token names. Signed
  in again, it is the same one: its tasks page keeps a mark there, and what waited for the sign-in before waits for this one. Each has its own messages, its own pages that are up and its own runs (`agent/relay.ts`), so a job for one
  is never seen, started or answered by another. One they signed out of, or have not used for a month, is not in the list.
  Which one is the model's to say, only when the talk says: the picker and the bot are given the names and where the last job went, and only
  while there are several. When it is not said nothing starts. X0 asks, and under its answer is a row to press for each, with which are on
  (`computerCard.ts`; `POST /v1/computer/tasks/:id/on`); a press starts it there at once. Answered in words instead, or not in a day, the one that
  waited is let go. With one computer nothing is asked and it is "your computer". A computer's name is the one its app says, else the one given
  when a phone signed it in, else what it runs ("Windows PC 2").
* **Blip comes when he is wanted.** At the computer his key and his name bring him out as they always did, over a job from the phone too.
  From the phone, "show me on my laptop where export is" or "get Blip to open Spotify" is a job with him in it (`computer_task`'s
  `blip`, migration 0148): he comes out there with his card and voice, and the answer is in this chat as well.
* **A question about computers is answered here.** "How do I take a screenshot on my laptop" is Talk's to answer. Only what the computer
  alone can tell ("how much space is left on my laptop") is looked up on it, and comes back the same way.
* **What is open now.** Asked at an hour ("open now", "still delivering", "taking orders"), on a phone, for a site signed in
  there whose delivery area is known, the card is a live look: the phone reads the site's own search. With no dish named X0
  looks for the first of what they usually have at that hour, or a dish for the hour when it knows none, and the bot is told
  which it chose so it can say so. A place the page marks closed or opening later is left out (docs/site-research.md). With no
  area known the card is picks for that hour that each open the site's search, and the bot is told that none of it says a
  place is open. A dish they named is the site's search for it then, never the look that waits for "which area?": that draws
  nothing, and the bot's words would say it is looking. A look that finds nothing leaves picks that open the site.
* **A short reply carries on from the card**: "anything veg", "कुछ वेज", "paneer tikka", "for breakfast", "something cheaper". The router
  is shown the last order (`did.order`, `did.orderAsk`) and names the whole of the new one, so a reply in any language works, and "no
  thanks" or "cancel" is not a dish. When X0 has just asked which area the order should come to, `order_area` is the reply's own act, so
  "near me" and "Indiranagar" are places there and nowhere else.
* **"Something else" is another card** ("another one", "kuch aur dikhao"): the router names the same order with what was on the last card in
  `avoid`, a finished look included (`OrderPlanner.shown`). What was turned down is kept with the turn, so asking again does not bring it back.
* **No word rule reads an order while a model can** (section 6q). `ask.ts` is asked only when the router could not be: it took "Book
  dinner with Rahul on Friday" and "Get me a new password" for orders.
* **The card speaks for itself.** The bot says one short sentence over it, in their language: not the names, the prices, how it works or
  what it cannot see. The part of the day, and "open now", count only when the person said so; models filled in both. For a thing
  they never ordered, a bot's card is its search alone.
* **One card an answer, and three looks at most.** Asked for a second card, the first is replaced and the bot is told so.
* **The bots' own message says it too** (`bots/look.ts`): "anything a tool of yours can do: do it now and show it, and never tell
  them words to say or type to get it"; for the web, "a result that misses what they asked: search again in other words, and
  open the best page before you judge". The lines are at most ten, and when there are more sources than that the rules and the
  web's lines are the ones kept.

### 6q. No word rule decides what they meant (28 Dec)

The owner: "we don't need hardcoded rules - the smart routing and models should handle the things in the most efficient way". Talk read
orders, routines, pictures, songs, computer jobs, calls, money and lessons off the words before any model was asked. It was quick, and wrong
for every sentence that only looked like one: "My back hurts every morning" was a routine, "Get me a new password" an order.

**The router says it, in the call that already runs.** `bot_pick` reads every message in Talk anyway. Its one answer now also names:

| Field | What | Then |
|---|---|---|
| `act` | the first step, when they plainly ask for one thing a tool does and nothing about it is missing (`bots/act.ts`) | that bot's own tool runs at once, and its card or line is the answer |
| `apps` | the connected apps the answer needs | the bot is handed those and no others |
| `bot` = `page`, `research`, `hello` | a road in place of a bot | the front door goes there and asks nothing again |

* **It costs less, not more.** An order or a routine is this one small call. A bot asked to open the same card is two more.
* **Only what can be done on this turn is offered** (`service.ts canDo`): no computer job without a linked computer, no picture without the
  engine, no `order_area` unless X0 has just asked for the area.
* **Surer where it costs or acts.** A picture, song or video needs 0.75, a computer job or a call 0.7, a job of several parts 0.6, a card 0.5.
  Less sure, the bot reads the message and has the same tools.
* **Nothing is looser.** The tool that runs is the one the bot would have called, with its own checks: the card is tapped, the routine is
  saved, a computer job holds only their own words. A tool that cannot do it hands over to the bot, which is told why.
* **In their language.** The router writes the one line over the card. A tool's own line, which is English, is used for English and when the
  tool has something to say that the router could not know.
* **The word rules are the fallback** (`ruleAct`), read only when no model could be asked. Tap answers (a card's own label), "/" and "@" are
  exact and stay.

## 7. The asks that moved with the landing

Home carried the app's asks because Home was where everyone landed. Moving the landing without moving them would have
been the real bug in this change, so Talk draws the same ones, with Home's own code (`shell/home.ts homeNotices`):

* **the AI permission** — the one that matters most. Nothing may be sent to a model before it is answered
  (`privacy/aiGate.ts` refuses the call), so a Talk that landed people and never asked would have met them with a
  refusal and no way to clear it. It is still asked **once**: the answer is the server's, so answering on either screen
  clears it on both.
* the microphone and keyboard card, the first time anyone lands in the app
* the username card, the notifications ask, and the account-deletion notice

## 8. Older builds

Talk's bar wants `MentionField` with `pick: "bot"` and `commands`, which is the capability **`MentionCommands`**. The
default is the opposite — "/" then a bot opens that bot's **things** to share, which is what a space's composer is for —
so a build that does not declare it and were sent Talk's field would answer `/plan` by fetching things nobody asked for.

A build that does not declare it is sent **the plain message box** instead, which sends through the same door. (The
window's `mention.js` drew Talk's field from the start, but `sdui/core.js` never said `MentionCommands`, so the window had
the plain box until it did, in December.)
**Plain language is the whole way in there, and everywhere**: the marks are a faster way of saying something, never the
only way, and nothing is out of reach without them.

**Pasting into the bar used to do nothing**, and this change fixes it. The field owns its own words and only ever read
its draft when that draft went **empty**, so the insert card's Paste — which writes the clipboard into the box — never
showed up. Both clients now adopt a draft that changed from outside the field (what the field last wrote is the test,
so its own writes are never re-adopted), and the window puts the caret at the end of what arrived, because you paste
in order to carry on typing after it.

**A literal "@" used to draw as nothing**, and this change fixes it. Both renderers read a prop beginning with "@" as a
key into the bootstrap's copy, and a key they do not have blanks the prop — so `@Mom`, an email address and Talk's own
"@" mark all came out empty. They now read a leading `\@` as the character itself, exactly as `$` is escaped in an
action's text; the kit writes the backslash (`kit.ts atText`). Phone: `Renderer.tsx`, `fill.ts`. Window:
`sdui/theme.js`.

## 9. What is left before the Bots tab could go

The aim is a Talk good enough that the grid is not needed at all. It is not there yet, and these are the things the
grid still does that a thread does not. Each is small on its own; the order is what matters, because the last one is
the only one that is a judgement rather than a build.

1. **A bot's own page is still a page.** Plan Ease's day, a trip, a mailbox, a film, Keylessbord's settings: these are
   places you return to and change, not answers to a message. Talk reaches them through a card, which is the right
   shape for "open the thing"; what it has no way to express is "take me to the thing I was in yesterday". A short
   **recents** row above the box would cover it — the last two or three pages, not a list of every bot.
2. **Making a bot.** `bots.make` is only reachable from the grid's last tile. It wants a "/" row of its own
   (`/new-bot`), which is a few lines once the commands list is a real list.
3. **A bot that needs you.** Home's `needsCard` and the working state are read off `ctx.live`; Talk shows neither. A
   needs card belongs at the top of the thread, above the turns, and should go there before the grid does — it is the
   one thing the grid says that nothing else says.
4. **Then the judgement.** Watch, for real accounts: how often anyone opens the Bots tab once Talk is first, and
   whether the door's pick is good enough that the people who do open it are not opening it to work around a bad
   route. `pickedBy` and the tab's own use say both. If the grid is still being opened daily, the answer is not to
   delete it but to find out what it is being opened *for* — that thing is what Talk is missing.

Nothing here is blocked. The grid staying costs one tab, and it is the honest place for a bot's own work until the
four above say otherwise.

## 10. Where everything is

| | |
|---|---|
| the two marks, read for nothing | `tulmi/src/botsBots/talkWords.ts` |
| the thread's turns (`by`, `did`, `forName`, `keepDoor`, `wordsOfPicks`) | `tulmi/src/botsBots/chat.ts` |
| the door | `tulmi/src/routes/bots/botsTalk.ts` (registered from `routes/bots/botsBots.ts`) |
| what the answering bot can open (6p) | `tulmi/src/bots/talkTools.ts`, `tulmi/src/sites/history/orderTool.ts` |
| the first step the router names (6q) | `tulmi/src/bots/act.ts`, `tulmi/src/bots/door.ts` |
| `draw` through the front door to a bot | `tulmi/src/routes/ask/front.ts`, `routes/bots/botsShell.ts` |
| the screen | `tulmi/src/experience/bots/screens/bots/talkDoor.ts` |
| the head (Xobe's name plate or face; the only one) | `tulmi/src/experience/bots/screens/shell/modeHead.ts` |
| the line where a session began | `tulmi/src/experience/bots/screens/bots/parts.ts` `threadBreak` |
| a bot page's doorway to its chat | `tulmi/src/experience/bots/screens/bots/botSessions.ts` `talkKey` |
| the job / pay / waits cards, shared with Ask | `tulmi/src/experience/bots/screens/shell/doorCards.ts` |
| the tabs, Talk first | `tulmi/src/experience/bots/index.ts` `botsNav`, `kit.ts` `TABS` |
| the field | `TAILZU-FRONTEND app/src/sdui/components/{MentionField.tsx,mentionCore.ts}`, `TAILZU-DESKTOP src/app/sdui/mention.js` |
| the capability | `shared/types/sdui.ts` `MENTION_COMMANDS_CAPABILITY`; declared in the clients' `registry.ts` / `sdui/core.js` |
| the Activities tab: the work, never the talk (what needs them, is being done, is coming, was done) | `docs/activities.md` |
| an ask typed offline: its answer, put in this thread when it comes | `shell/sentAsks.ts` `setSentAskKeeper`, set in `botsTalk.ts` |
| the cards the bots leave | `tulmi/src/bots/{cards,ways}.ts`, `screens/bots/botCards.ts` |
| the mic key and its card | `tulmi/src/experience/bots/media.ts` `micKeys`, `micAsk` |
| talking by voice | `tulmi/src/experience/bots/screens/bots/talkVoice.ts` |
| what is said and shown of an answer | `tulmi/src/botsBots/talkSpoken.ts` |
| the files inside the box, and its send for files alone | `tulmi/src/experience/bots/ask.ts` `boxFiles`, `boxSend`, `INSERT_PATHS.sizes`; `screens/bots/parts.ts` `inputBox` `top`, `sendField` `files` |

## 11. What needs a live check

**Needs a live check** (nothing here can know):

* **Whether real models open the card** when an ask only hints at food or a purchase, and stop telling people what to type.
* **How the sites word "closed"** on their search pages at night: the marks looked for are in `research/candidates.ts` (`CLOSED` and the three after it).
* **Whether the door picks the right bot often enough to carry the whole app.** Talk makes the front door's pick the
  main way anything gets done, and it was previously one way among several. `pickedBy` is written down on every
  decision ([front-door.md](front-door.md) section 9) — read real ones before widening the rollout.
* **What a bot chooses to draw, on real answers in a thread.** `bot_show` now runs on every Talk answer, which is far
  more often than it ran before. Watch the cost (`SHOW_CAP_PAISE` is 70 a turn) and how often it draws nothing.
* **Whether people find "/" and "@" at all**, or only ever type plain language. The empty thread says what they do; if
  nobody uses them, the marks are decoration and the starters are what matter.
* **The thread's length over weeks.** Forty turns are drawn and everything is kept; a year of one conversation has
  never been looked at here.

## 12. Translation: what is the UI's and what is the person's

`localize()` (`tulmi/src/experience/i18n.ts`) rewrites a screen's copy into the person's language. A chat's words are not copy:
the person's bubble (`parts.ts` `bubble`), a bot's answer (`answerBlocks`; the bots answer in the language they were asked in),
file names on sent files, and a person's own words on an Activities row are marked `verbatim` (`experience/verbatim.ts`, a
`props.verbatim: true` on the node). A sentence of ours with a name or a time in it is phrases (`experience/say.ts`): the words
are translated, what goes into them never is. A marked subtree is never collected, never sent to the translator and never rewritten, and
every screen has the mark stripped on its way out (English readers too), so the phone never sees it.

A screen also waits at most `LOCALIZE_WAIT_MS` (700 ms) for words it has not translated yet. Those go out in English this once;
the translation finishes in the background and fills the cache, so the next fetch has it.
