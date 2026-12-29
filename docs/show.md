# What a bot draws: building blocks, not a list of widgets

A bot writes words. Some answers are clearer drawn: a **selector** when the bot asks the person to pick, a **box for the one thing they must not miss**, the **steps** of a plan, a **table** or a **chart** of the numbers, a few **next questions** to tap, a small **form** when it needs several details, a **drawing** of a shape. No list of components could cover every answer, and none is kept. The pipeline decides, answer by answer, what helps, and draws it from a few building blocks that fit together, the way a page is made of a handful of tags. Whatever it draws wears **one look**: monochrome, minimal dot art whose dots spring in, with Blip beside it now and then (sections 5 to 7), all of it from the server, with nothing new in the apps.

Code: `tulmi/src/show/` (the blocks, the checker, the designer, picks back into words, every picture as dots), `tulmi/src/experience/bots/show.ts` (the drawing), `tulmi/src/experience/bots/screens/bots/parts.ts` (the chat), `tulmi/src/botsBots/chat.ts` and `routes/bots/botsBots.ts` (kept, answered). The role is `bot_show` in `tulmi/src/principles/roles.ts`.

* [1. The building blocks](#1-the-building-blocks)
* [2. Who decides, and when](#2-who-decides-and-when)
* [3. Answering a drawing](#3-answering-a-drawing)
* [4. On the screen](#4-on-the-screen)
* [5. The look: monochrome dot art](#5-the-look-monochrome-dot-art)
* [6. The motion: springs, with nothing new in the apps](#6-the-motion-springs-with-nothing-new-in-the-apps)
* [7. Blip](#7-blip)
* [8. Safety](#8-safety)
* [9. Money](#9-money)
* [10. Adding a block](#10-adding-a-block)
* [11. Settings](#11-settings)
* [12. What needs a live check](#12-what-needs-a-live-check)
* [13. A thing in 3D](#13-a-thing-in-3d)

## 1. The building blocks

`show/types.ts`. Every block is plain data. Boxes hold any block, boxes included, three deep.

| Group | Blocks | Drawn as |
| --- | --- | --- |
| words | `text` (title, heading, body, label, meta, big, mono), `callout` (info, tip, warn, good, bot), `list` (bullet, number, check), `facts`, `table`, `stat`, `steps` (done, now, next), `divider` | the kit's text, a card with a coloured edge, a list card, the kit's table (cards on a phone when it has more than three columns), the bead timeline |
| numbers | `chart` (bar or line), `progress` | bars from Stacks; a line, its dots and its low and high as an SVG; the kit's meter |
| pictures | `draw` (circles and SVG paths on a canvas of its own), `solid` (a thing in 3D that turns under the finger and works: section 13), `image`, `link` | an SVG with shapes, sized to its box and captioned; a picture; an outline button that opens the page |
| boxes | `row`, `grid`, `card` | a wrapping row, the kit's grid, a card (a tone colours its edge) |
| asking | `choice` (one tap, or several and Send), `suggest` (next questions in the person's voice), `form` (text, number and choice fields, and Send) | outlined chips, or rows with a note; filled grey chips; a card with fields |
| open | `part` (`kind`: `box`, `text` or `control`; `role`: any words) | whatever look its role resolves to (section 1a) — the one block for a thing this app has no name for |

**`part` is the way out for anything the rest cannot say at all** — the one OPEN block, and the answer to "a catalogue is never finished". A person makes a bot nobody planned for, it needs a thing nobody wrote, and the answer cannot be "wait for a release". So the model names what a thing IS (`role`: any words — `code`, `comparison`, `severity`, `rating`, `deployment_failure`) and **never how it looks**. `show/style.ts` resolves every role, invented ones included, onto a look this app already draws and has already tested: `role: "api_snippet"` is mono, `role: "deployment_failure"` is a card with a warning's edge, `role: "zzz"` is plain body text. **The vocabulary is open at the name and closed at the look**, so nothing can come out off-style, because there is no style for it to come out in except ours.

| kind | holds | drawn as |
| --- | --- | --- |
| `text` | `text` | one of the seven text looks |
| `box` | `children` (any block) | a plain stack, a row, a card, or a card with a tone on its edge |
| `control` | `action` | a button: `{"do":"copy","text"}` puts text on the clipboard (the window's `copyText`, the phone's `copyToClipboard`), `{"do":"say","words"}` sends words as if typed |

A role is resolved in three steps: the table of every role we thought of and its synonyms; then the HINTS, which read the shape of an invented name (`api_snippet` has `snip` in it, so it is code); then the family's plain look. Deliberately not clever — no string distance, no model call, no learning — because the failure of a guess is a thing drawn wrong with nobody told, and a rule a person can read off the page is worth more than one that is right more often. What a control was GIVEN wins over what it was called: one named `copy` holding only words to send can only send, and one holding neither is not a control and is dropped.

A **copiable snippet**, which no named block can express, is three parts: a `box` holding a `text` part with `role: "code"` and a `control` with `role: "copy"`. Nothing was added to the apps for it; `copyToClipboard` is an action every build already honours, and five of the app's own screens use it.

`draw` remains the way out for anything PICTORIAL the rest cannot say (a floor plan, a route, a diagram): the model writes the shapes, so a new kind of picture needs no new block. Colours are a hex or a name of the kit's (`ink`, `grey`, `bot`, and the natural palette).

## 2. Who decides, and when

After a bot has its words, in `bots/run.ts` (step 7), beside its memory:

1. **Whether to ask at all** (`show/design.ts worthDrawing`, free): a question back, two list lines, three numbers, 280 characters, or a link the turn read. A greeting or "Done, it's on your calendar." is never asked about.
2. **One small call**: the `bot_show` role on the tiny tier reads the person's words, the answer and the links the turn read, each fenced as data, and answers `{"blocks":[...],"lists":"drawn"|null}`. The role is told what the blocks are and when each helps, and that most answers need nothing; it is never given an example to copy.
3. **The checker** (`show/check.ts`) reads what came back (section 5), and the answer carries it as `show`.

It is asked only where the answer is drawn: the app's chat asks for it (`draw` on the ask, `botsBots/chat.ts`), and so does **Talk's thread**, which draws it (`POST /v1/ask` takes `draw`, reaching a BOT's answer only: `routes/ask/front.ts`, docs/talk-door.md) — so a routine, a voice call, an API caller and the front door's own roads pay for none. Talk is where this runs most often now, since every message in the app can land there. A reply typed into a bot's **notification** (`NOTIFY_REPLY`, `routes/bots/botsNotifyReply.ts`) goes through that same chat door, so its answer is drawn too and waits in the chat; the push itself carries the words only. A bot turn no message asked for (a routine's answer, a call's opening line: `chat.note`) is never drawn. Never over a change waiting for the owner's yes (the approval card is that answer's drawing); never for words cut for a secret. The bot's own prompt and tools are not touched, so "the skills are the gate" stays true.

**Xode's chat asks for it too** (`code/chat/index.ts`, after `converse` and before the thread is kept; the drawing rides on the turn as `s`, `code/chat/threads.ts ChatTurn`). Xode does not run `bots/run.ts` — its chat is its own loop — so it had no drawings at all, which left the bot most likely to need a copiable command able to write only words. Two things differ there: its `Seen` is **empty**, because what a Xode turn reads are file paths and not addresses, so the checker drops every link and picture by its own rule; and the chat draws it with `live: false` (`screens/codeWork/job.ts`), so a control that SENDS words is left out while a copy, which says nothing to anybody, is drawn on every turn. The reason is that this chat's Send is not the bots chat's: a `say` would post into the wrong conversation. A reply typed into a bot's **notification** (`NOTIFY_REPLY`, `routes/bots/botsNotifyReply.ts`) goes through that same chat door, so its answer is drawn too and waits in the chat; the push itself carries the words only. A bot turn no message asked for (a routine's answer, a call's opening line: `chat.note`) is never drawn. Never over a change waiting for the owner's yes (the approval card is that answer's drawing); never for words cut for a secret. The bot's own prompt and tools are not touched, so "the skills are the gate" stays true.

It runs after the words are whole, so the words stream as before; the drawing comes with the chat's refresh at the end.

## 3. Answering a drawing

* A one-tap **choice** or a **suggestion** sends its own words, as if typed (`POST /v1/botsapp/bots/chat/:slug { message }`; in Talk, the box's own send, through the door).
* A **choice of several** or a **form** keeps what is picked and typed on the screen, under `show.<key>` (the checker gives each its `k0`, `k1`...), and Send posts `{ picks: { turn, values } }`. The chat finds that turn among the person's own with that bot, and `show/answer.ts` turns the values back into words from the labels it kept: picks joined with commas, a field as "Label: value". A value that names no option is left out. Those words are the person's message: the bot, the history, Activity and the chat read them like anything typed.
* **Up at once.** What was tapped is in the chat as the person's own message in the same frame, with the wait every message has under it. The tapped option of a choice is lit while it is out.
* **Once.** While a message is out, a tap on anything that sends does nothing (`askNext.ts free`), and the suggestions are gone.
* **In Talk, the suggestion becomes the message** (`experience/bots/askNext.ts`). The suggestions stand at the thread's own end, not inside the answer. The tapped one leaves its place and slides to where the person's words stand while the black container comes up round it, and the others go. It is one node throughout, and it ends exactly as the kept turn is drawn, so nothing shifts when that comes in. That takes a phone that plays the motion block; on any other build the suggestions go and the message comes in where it stands.

## 4. On the screen

`experience/bots/show.ts` draws every block with the kit's own Stack, Text, SVG, Image, Grid, TextField and Rise, so **every build that draws the Bots app draws these today, with no release**; one that moves (BotsMotion) gets its pictures springing in (section 6), and one that has `BotBuddy` gets Blip alive (section 7). A box hands its children the room it has, so a chart, a drawing or a picture fits the box it is in.

Only the chat's **latest** turn is live. An older turn draws the same blocks still: a choice shows what the person picked (read off the turn after it), and its suggestions and form, which were for that moment, are left out. When the drawing shows the answer's own lists (`lists: "drawn"`), the chat leaves those lists out of the words so nothing is shown twice; the words are kept whole for the history, Share and Report.

## 5. The look: monochrome dot art

Whatever a bot draws, it is drawn **one way**: ink on paper, greys for what matters less, **no colour**, and dots wherever there is a picture. The model chooses the blocks, never the look: the renderer gives every block the same style, so a choice, a chart and a drawing made weeks apart still belong together.

| Block | Drawn as |
| --- | --- |
| `chart` bar | a row of dots a number, as many inked as its share of the largest (the last one partly), on a faint dotted track (`show/dots.ts barsPic`) |
| `chart` line | dotted along its length, its values bigger inked dots, on a faint dotted baseline (`linePic`) |
| `progress` | a row of dots, inked for the share done (`meterPic`) |
| `draw` | every outline dotted along its length at an even pitch, every fill a hex grid of dots inside it; a paint is a tone (ink, grey, soft, faint), never a colour (`drawPic`, `toneOf`) |
| `steps` | a bead each (done inked, now a ring round a dot, next a faint ring) on a thread of tiny dots |
| `callout` | a small dotted mark (a warning's !, a note's i, a tip's spark, a good thing's tick: `glyphPic`) and a dotted edge, ink for a warning |
| `list`, `choice`, `suggest` | dots for bullets, a ring for a check, a ring filled when picked; a suggestion a grey pill with a small dot |
| `card`, `stat`, `form` | a dotted edge |
| `divider` | a row of faint dots |

A picture is five numbers a dot (home x, home y, radius, tone, group), drawn as an SVG's circles, held to `MAX_PIC_DOTS` (1,400) by spacing a busy drawing's dots wider. Paths are read in the SVG grammar the checker lets through (M L H V C S Q T A Z), flattened and dotted, so a drawing reads the same at any scale. Photos (`image`) are shown as they are.

## 6. The motion: springs, with nothing new in the apps

Nothing here asks the apps for anything new: the motion is made from the **Rise** node the apps already draw (the sign-in and Home come in with it). A picture's dots are cut into pieces (`show.ts piecesOf`), the pieces are stacked on one canvas, and each piece is a Rise with its own delay, its own travel and the spring that suits the picture (`show.ts SPRING`):

| Picture | Cut into | How a piece comes in |
| --- | --- | --- |
| bars | runs of five dots along each bar, left to right, bar after bar | rising a little and growing from small, quick and lively |
| a meter | runs of four dots, left to right | the same |
| a line | its segments, left to right | dropping in from above and settling |
| a drawing | its shapes, in order | gathering from the picture's middle, softer |

On the **phone** a Rise is a real damped spring (stiffness, damping and mass, all from the server: it overshoots a little and settles, as a weight on a spring does). The **window** plays the same delay and the same travel eased in CSS; it has no spring of its own, and giving it one would be an app change.

Only an answer that has **just come in** springs in (the chat's newest turn, within two minutes: `parts.ts FRESH_MS`); a refresh later, or an older answer, draws the picture at home, so scrolling the chat never replays it. On the newest answer a **tap** on a picture brings its dots in again on their springs: the picture holds two faces, as it came and one that springs in, and the tap swaps them (`toggleState` on `taps.<key>`, `visibleIf` on each face), so a tap mounts the other face. A picture of more than 400 dots does not answer taps (it would be sent once more), and none is cut into more than 12 pieces. A build without BotsMotion gets the same dots, still. Reduce Motion is the apps' own: a Rise lands in place.

It keeps to `docs/renderer.md`:

* **Today's kit only** (section 2): Stack, SVG, Rise, BotBuddy, the actions `toggleState` and `callEndpoint`, `visibleIf`. None of the blocks that are not reachable yet (section 3).
* **A fallback on every node a client might not have** (section 4): every Rise carries its piece's dots, still, and Blip's BotBuddy his pose's picture, so a client that has either switched off (`sdui.off`) draws the picture all the same.
* **The screen limits** (section 5): a chat screen hands its turns one dot budget (`parts.ts SCREEN_DOTS`, 5,000 dots, every copy counted, about 275 KB at most), the newest answer first; an older picture is thinned to what is left (`dots.ts thinPic`), and one that would keep fewer than 24 dots leaves only its words (labels, values, caption). Only the newest answer sends a picture twice (the tap's face) or with its fallbacks.
* **Launch dark** (section 6): `BOT_SHOW` off, staged by `BOT_SHOW_USERS`.
* **Vocabulary 1, on purpose.** The blocks landed on 14 Nov behind `SDUI_V2` (section 3), and `motion` (SPEC 2.5) would express these springs better than `Rise` does. The drawings still do not use it, because `needs` is worked out per **screen** and a client missing a block is served "Open X0 again" in place of the screen, never a lowered one (`sdui2/gate.ts`). A chat must not do that for decoration. So the chat stays vocabulary 1 and every build draws it.

  **When to move them** (worth doing, not yet): once `SDUI_V2` is on and the store build carrying the blocks is out. Then emit the motion form **only for a client that declares the `motion` block**, so the screen is vocabulary 2 for those clients alone and the gate passes, and keep the `Rise` form for everyone else. It needs `blocks` on `BotsCtx` (`experience/bots/kit.ts`, `registry.ts`, `experience/screens.ts`), which nothing here touches today. What it buys: the **window gets real springs** (its v2 `motion` simulates one — `TAILZU-DESKTOP/src/app/sdui/v2/motion.js`; a `Rise` there is only a CSS ease), fewer nodes, and `Rise` is on section 7.1's list of single-feature nodes being undone.

## 7. Blip

Now and then Blip, the app's little bot, stands beside the first picture (or callout, choice, form, stat or box) of an answer: the designer asks for him with `"blip"`, one of `survey` (numbers or a drawing to look at), `read` (a note), `think` (a choice to make), `wave` (good news). Most answers have no Blip. On the newest answer of a build that has him alive (`BotBuddy`), he is the engine's own bot, in ink, his motion its physics, standing right beside the picture on its baseline; on an older answer, or an older build, his pose's picture (`hello`, `listen`, `think`, `done`). He is dot art himself: his body is dotted.

## 8. Safety

* **The blocks are data.** An unknown type, a field of the wrong kind or a value out of range drops that block alone; a long text is cut; caps on everything (`SHOW_LIMITS`: 8 at the top, 48 in all, 12 items, 8 options, 6 links). Three asking blocks and one suggestion row at most.
* **No made-up addresses.** A picture loads by itself and a link carries whatever is in its address, so a page could otherwise talk the model into building one with the person's details in it. A `link` or `image` must be an https address **this turn read**, character for character: the person's words, what they attached, the bot's files, a tool's result (`show/links.ts`). The bot's own answer does not count. No user name or password in an address.
* **No secrets.** A drawing with anything that looks like a secret, or one of our keys, is dropped whole.
* **Kept rows are read again.** A drawing read back from the chat goes through the checker again before it is drawn or answered.

## 9. Money

The call goes through the request's meter, so it comes off the bot's own request and day like every other call of the turn: at most `SHOW_CAP_PAISE` (70, as the memory note), never with under 4 paise left, and the memory step is given what is left after the drawing's share. The input is capped (600 characters of the ask, 2,400 of the answer, 8 links) and the answer at 1,000 tokens. A thing in 3D has a cap of its own (section 13).

## 10. Adding a block

Rarely needed: try it as a composition, or as `draw`, first. When one is worth it: its shape in `show/types.ts`, its check in `show/check.ts`, its drawing in `experience/bots/show.ts` from the kit's parts in the look of section 5 (a picture as dots through `show/dots.ts` and `dotsNode`, with a `SPRING` that suits it), and one line in the `bot_show` contract.

## 11. Settings

Off by default: `BOT_SHOW=true` turns it on. `BOT_SHOW_USERS` (comma-separated account ids) is the stage before everyone: while it names anyone, only they get drawings. Off, the words alone, as before.

```
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh BOT_SHOW=true BOT_SHOW_USERS=<your account id> && ./deploy/ship.sh'
```

## 12. What needs a live check

What needs a real model: how often the role draws, and how well.

And for a thing in 3D: on a real iPhone, that a finger moving up over it scrolls the chat and one moving sideways turns it; in the Mac and Windows window, that the wheel over it still scrolls the chat. Both are set up in the page (`touch-action`, `overscroll-behavior`) and neither could be tried where this was written.

## 13. A thing in 3D

"Show me how an engine works" is answered with an engine: a crank that turns, a rod that keeps its length, a piston the rod pushes, in the same dots as everything else, turned with a finger. Code: `tulmi/src/show/solid/`.

| File | What it does |
| --- | --- |
| `types.ts` | what a thing is: parts, never code and never a mesh. A shape, its size, where it is, what it rides on, how it moves. And the same with its names taken out (`pack`), for the address |
| `check.ts` | a model's parts read one by one: what is wrong goes alone, and what a model should not have to work out is worked out (below) |
| `build.ts` | the call that builds one: role `bot_solid`, the `code` tier |
| `engine.ts` | the dots of one moment, from any side. One function with nothing outside it, so the server draws the still with it and the page carries a copy |
| `page.ts` | the page it is live on, and its address |
| `pic.ts` | its first moment as dots, for where there is no page |

**Who asks for one.** Two ways, and no rule on the words in either. The bot itself, with its `draw_3d` tool, when seeing the thing is what they want: it is offered wherever an answer is drawn, the building begins at once beside the writing, and the words do not wait. Or the designer of section 2, which may put `{"type":"solid","what"}` among its blocks when the answer is about how a thing is shaped, put together or works. One an answer. When the bot asked and it could not be built, a line says so where it would have been, because the words above speak of it; when nobody asked, nothing is said.

**What code works out.** A gear only names the one it `meshes` with: its size of tooth, its distance, its turning the other way in the ratio of the teeth and a tooth of one in a gap of the other follow. A piston names the pin that pushes it. A rod names what it joins. Anything may be copied round an axis, a step on, or both at once, which winds: spokes, the rungs of a helix, a spiral stair. A name is written once, however many parts have it. A point to turn round may be a part's name, or its carrier's place as it stands on the ground: both mean the carrier's own middle. A curve or a surface may be a formula, read by the cinema's own little grammar (`cinema/scene/formula.ts`); nothing a model wrote is ever run. A curve keeps only the points it needs.

**Where it is live.** In the apps' `LiveView`, which every build in use has, so nothing had to be released. One page, `GET /solid/<version>`, the same for everyone and kept for good; the thing itself is in its address **after the `#`**, which no browser sends, so the server keeps nothing for it and no log has it. Its content policy lets it run its own script and load one typeface, and nothing else. A finger moving sideways turns it, two bring it nearer, a tap springs its dots, two taps put it back; it sways a little when left alone, rests after a minute and a half, and with Reduce Motion on nothing moves until it is touched. A phone that falls behind is given fewer dots.

**One at a time.** In a chat the newest is live, and tapping another makes that one live instead (`solid.open`); the rest are their first moment in dots. One whose page will not open goes back to its dots too (`solid.bad`). A build without `LiveView` draws the dots, which spring as any drawing's do.

**What it costs.** At most `SOLID_CAP_PAISE` (220) a thing, a few tens of paise in practice. For X0's own bots it is on top of what one ask may cost, because their budgets for an ask are smaller than its worst case; for a bot someone made it comes out of that bot's budget. It is waited for 45 seconds at most, 24 when nobody asked for it.
