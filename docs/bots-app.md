# The Bots app: building its screens

The new design of the phone and desktop apps ("everything is a bot": tabs **Bots / Activity / You**, Home is your bots) is
server-driven like the rest of Tailzu. The backend builds node trees from a **kit**; the phone (`TAILZU-FRONTEND/app/src/sdui`) and
the window (`TAILZU-DESKTOP/src/app/sdui/`) draw them. Design source: `bots-design/` (STYLE.md, Kit1-3, every board, `check.cjs`).

* [1. The switch](#1-the-switch)
* [2. Where things are](#2-where-things-are)
* [3. Adding a screen](#3-adding-a-screen)
* [4. Data and actions](#4-data-and-actions)
* [5. The kit](#5-the-kit)
* [6. Tests](#6-tests)
* [7. The render check](#7-the-render-check)
* [8. The node types the kit adds](#8-the-node-types-the-kit-adds)
* [9. Rules, and what not to touch](#9-rules-and-what-not-to-touch)
* [10. Live updates](#10-live-updates)
* [11. The calendar and to-dos](#11-the-calendar-and-to-dos)
* [12. Usage, not money](#12-usage-not-money)
* [13. Looks and moments](#13-looks-and-moments)
* [14. Pull-a-bot](#14-pull-a-bot)
* [15. Quick access from outside the app](#15-quick-access-from-outside-the-app)

## 1. The switch

`BOTS_APP=true` (config.ts) turns it on, for a build that declares **`BotsKit`** in `capabilities.components` (today's phone and
desktop builds from this change on). `BOTS_APP_TESTERS=a@x.in,b@y.in` narrows it to those sign-ins while set.

* **Off, or an older build: today's app, byte for byte** (tests/bots-app-boot.test.ts checks the bootstrap is identical).
* **On:** the bootstrap sends the tabs `talk` / `bots` / `activity` (screens `bots.talk`, `bots.home`, `bots.activity`), lands on
  **`bots.talk`** — the one screen, where you say what you need and whichever bot it belongs to answers in the thread
  ([talk-door.md](talk-door.md)) — adds the Geist fonts, flag `bots.app: true`, and warms the three tabs. The screen route answers
  every `bots.*` id, and `home` (where every "go to the app" in today's flows points) resolves to the landing tab's screen.
  Talk also carries the asks Home carries, the AI permission above all: moving the landing without moving them would have met
  people with a refusal they had no way to clear (talk-door.md section 7).
* **The first run** (screens/firstRun.ts): Welcome → Sign in → Code in the sign-in gate (`auth.screen` = `botsAuthTree()`), then
  straight to Home and its welcome: nothing is asked once they are in (App Review 4). The boot marks a signed-in account onboarded
  (routes/app/appScreens.ts), with the name Google or Apple sent saved on it when it has none (`providerNameToSave`; the same on
  `PUT /v1/profile { onboarded: true }`), theirs to change later. The gate is an OnboardStage with a `BlipSpot` per step, so the apps draw **one Blip** walking across it
  (the phone's BlipHost, the window's blip.js walker). `bots.name-it` is only a hand-off to Home now, for an app that still opens it.
  The name and gender are the About you card's, on Home from the 3rd visit (firstRun/aboutCard.ts): the name filled in from the sign-in and editable (signed in with Apple, never required, and no field when Apple gave none), the gender, then a second step that names the assistant. It cannot be skipped: it stays until all three are saved, and comes back on the step still owed. Language, Turn on Keybot, First
  words and Plans are pages reached from the app.
  After it, the first time they land on Bots, **one card** comes up over a blurred Home (`arrivalCard`, firstRun.ts): the
  microphone (asked for real), then on the same card the keyboard (straight to its settings); allowed or refused, the mic moves it
  on; with both on, the bot's small happy moment and it closes. "Not now" closes it for good. It is due until answered
  (`GET`/`PUT /v1/bots/first-run/arrival`, personality `botsArrivalAt`) and decides only once the app's readings arrive (Home's
  state starts them as `null`: `keyboardEnabled`, `keyboardReady`, `micGranted`). Keybot carries the same card in the page for
  whatever is still missing (`keybotCard`), and none when all is on. A window asks for its microphone (`DeskMicAsk`) and shows
  Accessibility (`DeskAskSetup`) only where it declares them; one that declares `DeskAxState` also writes `axGranted` (the
  Mac's answer, true elsewhere), so the Accessibility step goes and the card closes on its own once it is on.
* **Signing in on a computer with the phone** (src/auth/deviceLink.ts, routes/account/deviceLink.ts, migration 0049): the window's
  sign-in draws a QR and a typed code (`DeskLinkSignIn`, desktop linkSignIn.js); the phone opens `bots.link` (its camera,
  or You › Link a computer) and approves; the window redeems a one-time sign-in, once.
* **Existing screens stay reachable** by their ids: `settings`, `keyboard`/keyboard settings, `history`, `paywall`, `personality`…
  and in a window the desk's `desk_today` and `desk_notes` (the sidebar links Today and Meeting notes to them). The sidebar's Settings is
  `bots.settings`: on the phone a page, in the window a card over a soft wash beside the sidebar (`page({ sheet: true })`,
  `screens/you/settingsCard.ts`) with every part in a light box: account and plan, this computer's Keylessbord key and switches,
  talking and writing, notifications, privacy and your data, help, and every connected app as a tile with Connect, whose full line
  shows on hovering its icon (a stack's `hint`, for a window that declares `HoverHint`). Ask and Xode have no switches there: they
  are on from the start (privacy policy 10.5, 12.6).
  They draw as today, with the app's own chrome.

## 2. Where things are

| | |
| --- | --- |
| `tulmi/src/experience/bots/kit.ts` | theme + one helper per design primitive (section 5). Builders import only this. |
| `…/bots/glyphs.ts` | line icons, status marks, the Tailzu mark, the living tab icons |
| `…/bots/palette.ts` | greys (`C`), bot colours, each bot's look (colour, icon, head) |
| `…/bots/art.ts` | Blip heads (PNGs in `tulmi/blip/bots`, served at `/blip/bots/`) and which animated loop plays each pose (`blipLoopFor`; the loops are the onboarding's, `experience/blipLoops.ts`) |
| `…/bots/ids.ts` | **every screen id** (`SCREENS`), mapped to its boards and its file; `botRoute(slug)` |
| `…/bots/live.ts` | the live state every screen gets (`ctx.live`), `BotsDeps` |
| `…/bots/deps.ts` | the real `BotsDeps` (routes/app/appScreens.ts builds one per request) |
| `…/bots/registry.ts` | `screen({ id, load?, build })` |
| `…/bots/screens/{shell,you,bots,keybot,code,firstRun}.ts` | **the screens, one file per area: yours** |
| `…/bots/screens/bots/talkDoor.ts` | **Talk, the one screen the app opens on** (`bots.talk`): one thread every bot answers in, the bot switcher (Xobe, each bot's own one chat, Xode), the "/" and "@" field. It draws nothing new — the words, what the bot itself drew (`show.ts`), the finds, the routine card and the job/pay/waits cards are all the app's own. [talk-door.md](talk-door.md) |
| `…/bots/screens/shell/doorCards.ts` | what an answer left to do, as cards: a Xode job to watch, a payment to press, changes waiting for a yes. Shared by Talk's thread and the Ask screen, so there is one of each |
| `…/bots/screens/planItem.ts` | Plan's add / change an event or a to-do (`bots.plan.item`), registered with bots.ts's list (section 11); its add form is also "Plan something"'s for an older build (`planAddForm`) |
| `…/bots/screens/bots/planHome.ts` | Plan Ease's home, the threaded day (`bots.plan` with `PLAN_V2_HOME`): the header's walking bot and +, the week strip, the thread, one Needs-you card ([plan-ease.md](plan-ease.md) section 2) |
| `…/bots/screens/bots/planMake.ts` | "Plan something" (`bots.plan.make`): the card, Check, Change, Done, and the box that fills it ([plan-ease.md](plan-ease.md) section 10) |
| `…/bots/screens/safety.ts` | Reporting and blocking in Spaces (App Review 1.2): someone's page (`bots.person`), the report screen (`bots.report`), Blocked people (`bots.blocked`). Rules: `src/botsBots/{blocks,safety}.ts`; routes: `routes/bots/safety.ts` (with the admin's `/v1/admin/reports`, the console's Reports tab); migration 0057 |
| `…/bots/screens/keybot{Stats,You,Parts}.ts` | Keybot's other pages: the old Stats tab's cards (month, day, apps, speak, days), the old You tab's Voice, Haptics and name pages, and Keybot's small parts and charts ([bots-keybot-parity.md](bots-keybot-parity.md)) |
| `…/bots/index.ts` | joins the screen files, bootstrap nav, the switch, `buildBotsScreen` |
| `…/bots/fixtures.ts` | fake deps and the boards' sample day (Aanya), for tests and the render check |
| `…/bots/lint.ts` | `lintTree(root)`: the kit's rules as a check |
| `tulmi/scripts/bots-render/render.ts` | the render check (section 7) |
| `tulmi/scripts/bots-render/preview.ts` | the live preview: every screen, clickable, in both renderers, as static files (section 7) |

## 3. Adding a screen

1. Find its id in `ids.ts` (`SCREENS.usage` is `bots.usage`, Budget's place, file `screens/you.ts`). Link to screens only
   through `SCREENS` and `botRoute()`. An id with no screen yet answers an "on its way" page, never a 404.
2. Add it to your area's list (that file is yours; nothing else changes):

```ts
// screens/you.ts
import { meta, page, title, usageMeter, whenWords, SCREENS, type BotsCtx } from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";

/** GET /v1/you/usage, as much of it as this screen reads: shares used and when they reset, never an amount. */
interface Usage { usage: { stretch: { used: number; resetsAt: number }; month: { used: number } }; how: string }

function usage(ctx: BotsCtx, d: Usage | undefined) {
  const at = (t: number) => `Resets ${whenWords(t, ctx.live.now, ctx.tzOffsetMinutes)}`;
  return page(ctx, {
    back: true, nav: "you", title: "Usage",
    body: [
      title("Usage"),
      usageMeter("This month", d?.usage.stretch.used ?? ctx.live.usage.used, d ? { resets: at(d.usage.stretch.resetsAt) } : {}),
      ...(d ? [usageMeter("This month", d.usage.month.used), meta(d.how)] : []),
    ],
  });
}

export const youScreens: BotsScreen[] = [
  screen<Usage>({ id: SCREENS.usage, load: (_ctx, deps) => deps.api<Usage>("GET", "/v1/you/usage"), build: usage }),
];
```

3. **One id serves both clients.** `page(ctx, …)` draws the phone frame (safe area, scrolling body, footer, tab bar when `tab` is
   set) or the window's (sidebar, a main column at most 880 wide, footer at its foot). Branch on `ctx.client` only where the boards
   differ (bots.home does: `homePhone` / `homeDesk` in screens/shell.ts, **the reference screen: copy its shape**).
4. A **top-level** page sets `tab: "bots" | "activity" | "you"`; a pushed page sets `back: true` (and `nav:` to light a sidebar item:
   a bot's slug, `make`, `today`, `notes`, `settings`).
5. Test it (section 6) and look at it (section 7).

## 4. Data and actions

**`ctx.live`** (no read of yours needed): `bots` (needs-you first, then working, then the built-ins, then the person's own; each with
`color`, `icon`, `head`, `state`, `working`, `needs`, `doing`), `needs` (each with its question and ready `choices`: label, kind,
action), `working`, `week` (`done`, `minutesSaved`), `usage` (the usage meter: `used` this month and `month` as fractions, `state`
ok / near / out, `resetsAt`, `windows`; section 12), `spend` (ours, never drawn), `tab` (what the tab icons show: the You ring is
`usage.used`), `greeting`. It comes from GET /v1/bots's list (the four built-ins when BOTS is off), the Code bot's jobs (with the agent's waiting
question), connected-app tasks, history stats; see live.ts's header.

**Your own reads go in `load`**, through `deps.api(method, path, body?)`: the app's own routes, in-process, as the signed-in person
(GET /v1/bots/:slug, /v1/bots/:slug/memory, /v1/code/jobs/:id, /v1/code/projects, /v1/tasks, /v1/connectors…, see docs/bots.md,
docs/code-*.md). `load` failing draws the screen with `data === undefined`: draw the honest empty state, never a fake number.
Builders stay pure: no clock (use `ctx.live.now`), no I/O.

**Actions** are plain SDUI actions; the kit has `open(id, params)`, `back()`, `toTab(tab)`, `call(method, path, body, { ok, fail,
assignTo })`, `seq(...)`, `botRoute(slug)`. Conventions: a write is `call(...)` then `{ kind: "refresh" }` (the window also refetches on
its own after a write) and a short ink toast; errors are a toast in plain words ("Couldn't send that. Try again."). **A card over the page (`botCard` with
`overlay`) says its errors in the card** (`cardSays.ts`): both apps draw their toasts under it, where they cannot be read, so a toast is
only for a press that also takes the card away (`tests/card-says.test.ts` holds every such card to it). State lives in
`page({ state })` and is read with `"$state.x"` in bodies, paths and navigate params on both clients. Money: "you press pay", never
an automatic charge, and **no amount on any screen** (section 12): not what Tailzu costs, not a price, not a payment's amount.

## 5. The kit

`import { … } from "../kit.js"`. Every helper returns nodes; nothing reads data.

| Helper | What |
| --- | --- |
| `page(ctx, opts)` / `phonePage` / `deskPage` | the screen: frame, tab bar or sidebar, `back`, `body`, `footer`, `state`, `actions`, `gap`, `maxWidth`. In the window a page scrolls whole over its `dock` (a chat's box, a call's buttons), and with `startAtEnd` hangs from its end; `fixed` turns that off, for a body with a scrolling box of its own (`tests/desk-scroll.test.ts` holds every window page to it) |
| `comingSoon(ctx)` | the "on its way" page |
| `text(s, { size, weight, color, mono, lineHeight, tracking, upper, align, lines, bind, onPress })` | any text (Geist face per weight) |
| `title` · `heading` · `sectionLabel` · `body` · `meta` · `bigNumber` · `mono` | type roles: 26/700 · 20/600 · 11/600 caps · 15 · 12 grey · 34/700 · Geist Mono 12 on grey |
| `row` · `col` · `box` · `grow` · `gap(h)` · `divider()` · `grid(children, columns)` | layout |
| `when(cond, node)` · `whenEq(path, value, then, else)` | show by state; a style value that follows state |
| `card(children, { padding, gap, onPress, dashed, selected, direction })` | 1px #e6e6e6, radius 20 |
| `listCard(rows, { title })` · `listRow({ label, value, sub, left, right, chevron, onPress, strong })` | settings-style lists |
| `button(label, onPress, { kind, size, icon, wide })` · `primaryButton` · `secondaryButton` · `quietButton` · `roundButton(icon, onPress)` | pills: 54 (lg) or 44 (md); one primary per screen |
| `chip(label, { selected, onPress, dashed })` · `chips(options, path)` · `segmented(options, path)` | choices into state |
| `switchRow(label, path, { sub, onChange })` · `switchMark(path)` · `stepper(value, onMinus, onPlus)` | settings controls |
| `backBar({ title, onBack, right })` | 44 x 44 chevron |
| `statusMark("working" \| "needs" \| "done" \| "waiting" \| "failed", { color, size })` | the five marks |
| `botAvatar(look, size)` · `botChip(bot)` · `botTile(bot, { idle, onPress })` · `makeBotTile()` · `botLine(bot, idle)` | bot identity |
| `meter(value, max, { label, valueText, segments })` · `stages(names, current, color)` | progress |
| `usageMeter(label, used, { resets })` · `percent(used)` · `whenWords(at, now, tz)` | the usage meter: "This month · 64% used · Resets Sun 1 Nov" (section 12) |
| `timeline(items)` | bead timeline: each row's bead is its status mark |
| `table(columns, rows)` | the window's tables |
| `needsCard(item, { layout })` · `needsLabel` · `choiceRow` | a decision, one tap |
| `askBar(client)` · `askAction(client)` · `keptOffline(client, o, send)` | "Ask any bot…": sends to POST /v1/shell/ask (POST /v1/ask, bot "any", written down for Activity), opens bots.ask with the answer and its hand-off; offline, keeps the ask in the outbox instead. A phone page's footer stays above the keyboard while its field has it (`keyboard: "above"`) |
| `emptyState({ pose, title, body, action })` · `blip(pose, height)` · `notice(text, { ink, mark })` · `infoChip(text)` | moments and states |
| `icon(name, { size, color, weight })` · `shapes(list)` · `tailzuMark(size)` · `tabGlyph(tab, active, live.tab)` | glyphs (ICONS lists the names) |
| `tabBar(active, live, { motion })` · `sidebar(ctx, active)` | the frames' chrome (page() adds them). The phone's bar is a white pill raised off the page, centred, with the tabs' icons close together (28) and no words; each cell is announced by its title. The Activities icon is an open book in lines only: a working bot colours and breathes the middle line of the right page, and a needs-you ribbon hangs from its foot. A phone that declares the `motion` block (`canTabMotion`: phone client, never the window) gets its idle tabs' icons moving, baked from physics in `bots/tabMotion.ts` (balloons sway and lift off, bricks re-stack, the book writes and turns its page; the tab you are on stays the still glyph) and the page is a vocabulary-2 page that `needs` motion; every other client gets the still glyphs unchanged |
| `duration(minutes)` | "2 h". There is no money helper: no screen shows an amount (section 12) |
| `C` · `PALETTE_HEX` · `botLook(slug, colour)` · `FACE` · `SPACE` · `RADIUS` · `BOTS_THEME` | tokens |

Bot colours are by slug for the built-ins (Code moss, Keybot clay, Plan ochre, Travel sea, per the design) and by palette name for a
person's own. Note `src/bots/builtin.ts` gives the built-ins other palette names; the app follows the design.

Missing a primitive? Write it in your screen file first. If two areas need it, add it to kit.ts **additively** (a new export; never
change what an existing helper draws) and run the kit tests.

## 6. Tests

`tulmi/tests/bots-app-kit.test.ts`, `bots-app-home.test.ts`, `bots-app-boot.test.ts` are the pattern. For a screen:

```ts
import { buildBotsScreen } from "../src/experience/bots/index.js";
import { fakeDeps, IST } from "../src/experience/bots/fixtures.js";
import { lintTree, walk } from "../src/experience/bots/lint.js";

const s = await buildBotsScreen({ screenId: "bots.usage", client: "phone", tzOffsetMinutes: IST, user: { id: "u" },
  can: new Set(["BotsKit"]), desk: { pages: false, notes: false } }, fakeDeps({ api: { "GET /v1/you/usage?tz=330": { usage, near: null, out: null, how: "" } } }));
expect(lintTree(s.root!)).toEqual([]);
expect(walk(s.root!).some((n) => n.props?.content === "Usage")).toBe(true);
```

`fakeDeps({ bots, jobs, tasks, minutesSaved, budgetPaise, now, api, calls })` answers from memory (`calls` records every api call);
`sampleLive()` and `ctxFor(id, client)` hand a builder its ctx directly. bots-app-home.test.ts already builds **every registered
screen for both clients** and lints it, so a new screen is covered the moment it is registered.

Run: `cd tulmi && npx vitest run tests/bots-app-*.test.ts && npx tsc --noEmit`. Phone: `cd TAILZU-FRONTEND/app && npx tsc --noEmit`.
Window: `cd TAILZU-DESKTOP && node --test bots.test.js sdui.test.js`. Not tulmi/e2e.

## 7. The render check

```
cd tulmi && npx tsx scripts/bots-render/render.ts bots.home --board Main --desk-board DeskHome
```

Builds the screen with the fixtures, draws it with **the apps' own renderers** (the window: app.html + sdui.js in Chromium at
1280 x 800; the phone: its sdui renderer through react-native-web at 390 x 844 with a 12 pt status bar inset) and the boards beside
them. Look at `scripts/bots-render/out/<id>.<client>.compare.png`. Options: `--client phone|desktop`, `--params '{"slug":"plan"}'`,
`--quiet` (nothing working or waiting), `--api '{"GET /v1/…": {…}}'` (answers for your `load`), `--json served.json` (draw a screen a
running server sent), `--motion` (default is Reduce Motion, so shots are stable), `--without PersonBot,FontBricolage` (draw it for a
build that lacks these names; by default both clients say what their builds say now), `--state '{"step":"check"}'` (merge this into the
screen's state before drawing: a moment that is state, not params; a sample's `state` and `without` do the same in showcase.ts),
`--design <bots-design dir>` (or `$BOTS_DESIGN`).
First run installs react-native-web, react-dom and esbuild into `scripts/bots-render/.deps` (gitignored). The phone's native-only
modules are stubbed; text is set by the browser, so a line may break a word apart from a device. Boards: `bots-design/project`.
Blip (`blip(pose)`) is an animated WebP, which Reduce Motion does not stop, so two shots of a screen with him can differ.

**The live preview**, to click through the whole app as it will look and move:

```
cd tulmi && npx tsx scripts/bots-render/preview.ts         # writes scripts/bots-render/out/preview/ (about 60 files, 12 MB)
npx tsx scripts/bots-render/preview/serve.ts               # try it: http://localhost:8787, under an Artifact's content policy
```

It builds the bootstrap and every sample screen on both clients, then every screen they link to (at most `--max`, 300, a client),
and writes them with the real renderers (the phone's through react-native-web with a navigator, `phone/preview.jsx`; the window's
src/app/app.html and its scripts) and a stand-in API (`preview/shim.js`) that answers from those files. Motions run. `index.html` has no
doctype or head: it is made to be published on a static host that wraps it in its own page, with the rest of the folder.

## 8. The node types the kit adds

**The living tiles** (a build that declares **`BotsMotion`**; `canMove(ctx)`): `botTiles(specs, { columns, height, padding, gap })`
draws Home's grid with a tiny Blip per tile playing on a faint ink fabric (Code juggles 0s and 1s, Keybot hops keycaps, Plan
stacks day tiles that topple, Travel chases a paper plane, Make a bot puts himself together from dots; anyone's own bot plays
ball); a tap makes the other bots look at it and fades their words before it opens. `botCard(steps, props)` is a card with one
such bot on top and its steps below (the permission cards). Both are physics, one core: the phone's
`src/botTiles/core.ts`, from which the window's `botTiles.js` is generated (`node src/botTiles/genDesktop.mjs`; tests on both
sides fail if they drift). Builds without it get `botTile` / `makeBotTile` and a plain card.

A tap's look never outlives its moment: leaving Home, coming back to it (`gridWorld` starts a grid released) and the
app or window coming back to the front all let it go. **`botBuddy` / `headerBuddy(ctx, slug, { lookTo, thinkWhen })`**
(component `BotBuddy`, `canBuddy`): a bot's own tiny bot on its pages, on a small stage of its own in the header (Code
bot, Keybot, Plan, Travel, a person's bot page and chat), busy when the bot works, facing you when it needs you,
glancing at the ask field (`lookTo`) and thinking while an answer comes (`thinkWhen`); kept by `life`, so the Code bot's
setup steps (bots.code.start meet, pick, read, home) are one bot in one place, waving, looking over the list, reading,
settling. **Home's header** (`writeOn`, `liveMark`, `headBar`, page `pinned`; components `WriteOn`, `LiveMark`, `HeadBar`,
`canHead`): the greeting, the old app's time-aware line written in by Keybot's caret, the living Tailzu mark (a dot lit
per working bot, a tap opens Ask) and a compact bar once the header has scrolled away. Older builds get them still.

**The moment an ask is out** (`askMoment.ts`: `askMoment`, `start`, `streamed`, `failed`; `canCarry` = BotBuddy + `BotBuddyCarry`,
`canStream` = `AskStream`), in the Code bot's project chat and task bar, every bot's chat, Ask and Home's ask bar: the words go up at
once as the person's bubble (state `sent`) and the box clears; under it a full-width lane (BotBuddy, no `width`, 68 tall) where the
chat's bot (its colour and look; Tailzu's ink in Ask) carries the ask as a bag (act `carry`): in from the right a moment later,
slowly across, out at the left, again with a heavier one (bigger, fuller, leaning, slower, a deeper bob; sweat from the fourth
trip; the heaviest from the sixth on), every trip on the act's own clock (core.ts `CARRY`). Under him what he is really doing, from
the server's own steps (`reply.step`: "Reading the project…", "Looking at cart.ts…", "Writing it up…"), and Stop. The answer is
written in as it comes (`reply.text`, callEndpoint `stream`): the first words are `doneWhen`, so he sets the bag down and walks off and
the lane folds away. What happens once the answer is whole is the chat's own, as before. Stop (POST /v1/ask/stop) keeps what was
written, marked Stopped; a failure puts the words back in the box. Reduce Motion: he stands still with the bag, "Working on it…"
beside him. A build without BotBuddyCarry gets today's "Asking…" line; without AskStream, no step line, no Stop, the answer whole.
**Since 15 Dec, a build that plays the catalog's moments (BotMoments) gets him at his corner instead of the lane** (`workLane`):
the catalog's "t.prepare" loop, on a 240 stage that starts 56 past the screen's left edge and is clipped there (on the phone the
clip reaches over the page's 20; `MomentOpts.edge` for another padding). He keeps to the left near x 0.49, types at a laptop, a hand at
his chin, an "aha", a book; about one loop in four (`chance` 0.25) he pops out past the left edge and is back. The first words are
`momentEndWhen`: a hop, a wave, and off the left edge; then he sits out of sight (act `settle`) until the lane folds. The carry above
is what a build without BotMoments still gets.
**An answer as it is written** (shared/types/sdui.ts 3f, `src/live/askStream.ts`): with a `streamId` in the body, POST /v1/ask and
POST /v1/botsapp/bots/chat/:slug stream the model's words (the gateway's `onText`) to the asker over the live channel, topic
`ask:<id>`, whole words at a time (never half a Devanagari word or an emoji), numbered; nothing more once they look like a secret.
The answer is still kept and returned exactly as before; a stopped stream is charged for what it used.


No new node types: the design is expressed with core types plus four extensions, promised by the `BotsKit` capability
(shared/types/sdui.ts, "The Bots app's kit"; phone types.ts mirror; desktop sdui.js):

* **`SVG.shapes`** (`SvgShape[]`): circles and paths with their own paint, `rotate`, and motions `breathe` (loops), `pop`, `draw`
  (once, with `delayMs`). Phone: `src/sdui/SvgShapes.tsx`; window: `.tz-work/.tz-pop/.tz-draw` in app.html. Reduce Motion stops all.
* **`SafeArea.edges` / `inset: "add" | "max"` / `barStyle`**: safe-area insets and the status bar's colour (phone; the window ignores).
* **`TextField on.onSubmit`**: return / Enter.
* **`Text bind.content`** in the window, and `numberOfLines`; **`navigate` params** resolve `$state.x` in the window.
* `ScreenResponse.look: "bots"`: the window treats a border width as a solid border on these pages (as the phone does).

**Media** (shared/types/sdui.ts section 3d; parts in `bots/media.ts`): three actions, each declared by name in
`capabilities.components`, none a node, so `lintTree` is unchanged. **FileUpload** `uploadFile` (pick a photo, a screenshot,
a video or any file, send it to POST /v1/files with progress in `up`, the answer in `sent`): Ask's Photo / File / Screen and
Add to chat's pickers. **VoiceRecord** `recordVoice` (the phone: the mic into a field through /v1/transcribe-clean, `voice`
and `level` in state): Ask's mic. **AudioPlay** `playAudio` / `stopAudio` (one sound at a time, `playing` in state, stopped
when the screen goes): the voices' samples (GET /v1/keybot/voices/:id/sample). A build without one keeps the screen as before.
A bar that follows state is plain boxes (`stateBar`): each segment's colour is `{ gte: [path, n], then, else }`.

**Live views** (shared/types/sdui.ts section 3e; kit `liveView`, `canLive`): **LiveView** is a node (in `KIT_TYPES`), a running
web page or artifact in a sandbox of its own: the phone's `LiveView.tsx` (a WebView, `incognito`), the window's `liveView.js`
(a `<webview>` in the in-memory session `tz-live`, locked down by `liveViewMain.js`; never the app's origin). From `url` (http,
https, data:, about: only) or `html` the server wrote, run as `origin`; it stays on its page, has no popups, downloads or
permissions, and offers a link that leaves only with `allowPopups` and the person's yes. Loading and error states ("Try again")
are the app's own; `{ t: "ready" }` ends the wait when `waitForReady`. What the page posts goes to `messagePath` and
`on.onResult` (untrusted data); `send`, bound to state, reaches the page's `window.tzLive`. The Code bot's Design and Live
preview (`bots.code.design`, `bots.code.preview`) run the artifact this way: GET /v1/artifacts/:id/live answers the host page
(src/artifacts/livehost.ts: the app's viewer framed, `ARTIFACT_VIEWER_URL`, run as `ARTIFACT_APP_ORIGIN`, which must be in that
viewer's VIEWER_PARENT_ORIGINS). A tap in "Point to change" picks the part into `sel` / `selName` (as the drawn parts do), "Use
it" switches that off without a reload (`liveSend.pick`), and an error the viewer reports goes to POST /v1/artifacts/:id/errors.
No viewer set, or a build without LiveView: the artifact's parts, as before.

**Offline** (section 3e; `bots/screens/outbox.ts`): a build that declares **Outbox** keeps an outbox (the phone's
`offline.tsx` + `outboxCore.ts`, the window's `outbox.js`) and puts `online`, `outbox` (each ask's `id`, `label`, `sub`, `state`,
`typedAt`) and `outboxWaiting` in every screen's state. The `outbox` action (kit `keepAsk`) keeps an ask with its own client id
and when it was typed; once online the asks go in order to POST /v1/shell/ask with `clientId` and `typedAt`, which answers an id
ONCE (src/shell/sentAsks.ts, migration 0047): a retry gets the first answer, one still out is 409. Nobody is looking when it is
answered, so what was said and its answer go into Talk's thread, and that is where the app says they are. The bootstrap's flags
(`BOTS_OFFLINE_FLAGS`) say what happens when the connection drops: Home (`offline.roots`) is shown as `bots.offline` (kept for a
day, `cacheTtlSeconds`, so it can be drawn without a connection) and comes back when it returns; any other screen gets the line
`offline.bar`; `offline.sentToast` once kept asks went. The Offline screen lists the asks with their state (Waiting to send,
Sending…, Sent, Couldn't send · Try again; the window's Edit and Cancel), and Home shows them going out once it is back. Every ask
bar keeps an ask the same way while `online` is false (kit `keptOffline`: the ask bar, Ask's own send, the Code bot's "Tell Code bot
what to do"), clears the field and says "Kept. It will send when you're back."; online, it sends as before.

**Spaces, the family redesign** (the start screen, now: a bold + at the box's top left with CREATE SPACE, a bold + at the top right
for Add a person, which grows the same box with one tiny bot in it; Call Your People shows no mail preview; Done goes straight to the
list, with no "is ready" moment) (shared/types/sdui.ts section 3i; the phone mirrors it in `app/src/sdui/types.ts`). Five nodes, each
in `KIT_TYPES`, and four names that are not nodes, each declared by name in `capabilities.components`:

* **`BotStage`** (`botStage(props, children, on)`): a full tiny bot on a stage of his own (`life` keeps him across screens and
  repaints) who roams with catalog moments (`roam`, kit `ROAM` through `roamFor(ctx)`: only moments the build plays), walks out at a side
  while `outWhen` holds, hops on `cheerWhen`, thinks, listens (`listenWhen`) and holds a **thought**: a box over him joined to his head by
  three bubbles. At rest it shows `restText` (none: no box), following him; a tap opens it (`openPath`), `fullWhen` grows it near the
  whole screen. `style` "home" is the dotted box (Home's Ask), "space" the white field (a space's composer, Spaces' top). `veil` blurs
  the page behind; `place: "low"` walks him down while it is open. `hit: "stage"` makes the whole stage his button (Spaces' top).
  `children` are the thought's content. His `on` (onPress, onDoubleTap, onDismiss) is bound to his body only, never to the box, so
  lint lets the box hold buttons (the one exemption from "pressable inside pressable"). A stage holding a rest box is at least
  `size + 18 + 82 + 48` tall: the box sits inside it, never over the page.
* **`BotCrowd`** (`botCrowd`): a box of 5 to 9 tiny bots playing, grown taller while `grownWhen` holds (Call Your People sits in it),
  all cheering on `cheerWhen`; `surprises` is kit `crowdSurprises(ctx)`.
* **`Vanish`** (`vanish`): its children vaporise while `goneWhen` holds; kept per `key`.
* **`MentionField`** (`mentionField`): the space's box. "@" picks a person, "/" one of the person's four shareable bots and then one of
  its things (GET `thingsPath`), or one of `tools`; it writes a `MentionDraft` to `draftPath`; `on.onSubmit` sends it.
* **`LiveWords`** (`liveWords`): the words a voice session hears, nothing else.
* **`VoiceLive`** (actions `voiceLive` / `voiceStop`), **`DoubleTap`** (BotStage `onDoubleTap`, BotTileSpec `doubleTap`), **`KitExtras`**
  (TextField `keyboard` / `autoFocus` / `maxLength`, `startAtEnd` on the page's scroll (page `startAtEnd`), callEndpoint `stay`, dotted
  borders with a radius, a failed call's `lastError` on the window too) and, the window only, **`DeskTalkTo`** (page `talkTo`: the one
  key, with X0 in front, talks to the bot on screen).

The gates (kit): **`canSpaces2`** (BotsMotion, BotMoments, BotStage, BotCrowd, Vanish, MentionField, KitExtras, and on the phone
ActionParams, since the new trees navigate with "$state" params) sends the new Spaces (`screens/spaces/start.ts`, `feed.ts`,
`peoplePage.ts`) and Work in space's tabs on the bot pages (`screens/work/workTab.ts`, through `BotsCtx.wrap`, which `page()` applies);
**`canHomeThought`** (BotStage, KitExtras, the moments) Home's Ask as his thought (`screens/shell/homeThought.ts`); **`canVoice`**
(VoiceLive, LiveWords, DoubleTap) every voice piece: `liveWords`, the voice actions, `onDoubleTap`, a tile's `doubleTap`, `listenWhen`,
the "double-tap me" lines and `talkTo`; **`canDeskTalk`** (the window, canVoice and DeskTalkTo) is what `response()` asks before it
sends `talkTo`. The new trees' TextField extras, `stay` and `startAtEnd` go into them only; page `dock` is the phone's footer and the
window's foot under its scrolling column. Every older build keeps today's screens, with roles gone (no Roles page, no role chips or
switches) and a code that only asks to join answered "Request sent. The space's admin will let you in." (`joined.status` "requested").
`tests/spaces-family-screens.test.ts` sweeps every screen with an old build's names and with no voice, and fails if anything of 3i,
or of voice, reaches them. The screens declare their own copy of what the spaces and work routes answer, so
`tests/spaces-boot-screens.test.ts` builds each new screen from the real routes' answers (memory tables, tests/spaces-rig.ts), on both
clients, new and old, and checks that every endpoint a new tree names is a route the server has.

**People as their own tiny bots, and the messages' face** (sdui 3j; docs/spaces.md "How people look"). One node and one name:
**`PersonBot`** (kit `personBot(ctx, look, { size, live, label })`, in `KIT_TYPES`): a person's full tiny bot standing in a size x size
box, with the look the server picked (`src/botsBots/personLook.ts`: `seed`, `avatar`, `color`); a build without it gets a plain circle
in their colour, never a letter. The Spaces screens draw people with `personMark` and `facesRow` (`screens/spaces/parts.ts`).
**`FontBricolage`**: the build has Bricolage Grotesque registered (kit `BRICOLAGE`, three families by weight); kit `messageText` sets a
message's words in it (16/23, -0.1), in Geist without it. Lint knows Bricolage's faces as the kit's. A space's feed, and a chat on a
build with the new Spaces, draw messages with no box (`screens/spaces/feed.ts` `lined`): a 2 px line down one side of each, set with
`borderLeftWidth`/`borderLeftColor` (theirs, in their colour) or `borderRightWidth`/`borderRightColor` (yours, ink), which both apps
already draw (the phone's style passes each side; the window makes a side with a width solid), so no build needed an update for it;
never `borderStyle` with them, which would make the window draw every side. `tests/spaces-person-bots.test.ts`
checks that no screen of Spaces or Work in space draws an initial, and the sweep in `tests/spaces-family-screens.test.ts` that neither
reaches a build that doesn't declare it.

## 9. Rules, and what not to touch

* **Ids** `bots.<area>[.<thing>]`, lower case, hyphens: take them from `ids.ts`. **Files**: only your `screens/<area>.ts` (and tests).
* **Design**: STYLE.md is the law. White and ink; colour only for bots; status marks by shape; one primary per screen; real numbers
  from real records; short plain words, India-first (Hinglish, Aanya); no money (section 12). Phone boards are 390 x 844, desktop 1280 x 800 fluid.
* **Both clients**: build with the kit, keep `lintTree` clean: no pressable inside a pressable (the window runs both), images as
  `{ url }` in a sized box, text through `text()`. Never `Button`, `Card`, `Row`… (they look different on each client).
* **Do not edit** without the kit owner: `kit.ts` (additive only, see section 5), `live.ts`, `deps.ts`, `registry.ts`, `index.ts`,
  `ids.ts`, `glyphs.ts`, `palette.ts`, `server.ts`, `experience/screens.ts`, `experience/bootstrap/`, `shared/types/sdui.ts`, the phone and window renderers.
  **Never touch `tulmi/e2e`.**
* Known gaps: a job's spend counts on the day it was last worked on, whole (a job that runs across two months counts in the later).
  `profileGate.screenIds` is empty in the Bots app: the name and gender are asked only by the About you card on Home.

## 10. Live updates

A change made on one device shows on the other's open screen within about a second.

* **The channel**: `WS /v1/live` (`tulmi/src/routes/app/live.ts`). Signed in by the first message `{ type: "auth", token }` (or the
  upgrade's `Authorization`), never a token in the URL; then `{ type: "event", topic, at }` for every change of that person's,
  pings both ways every 25 s, at most 8 sockets a person (the oldest goes, 4008), renewed every 30 min (4000). One process holds
  every socket; for several, give `live.setRelay` (`src/live/bus.ts`) a Postgres LISTEN/NOTIFY or Redis fan-out to `bus.deliver`.
* **An answer's words** (`ask:<id>`, `src/live/askStream.ts`): a topic whose `data` is content, not a hint: the words of an
  answer as they are written, to the person who asked, under the id their asking screen made. The apps hand it to the call that is
  listening (the phone's `askStream.ts`, the window's `askStreamTake`) and never reload for it.
* **Plan Ease's notices on a computer** (`notice`, `src/live/notices.ts`): the other topic with content: a Plan Ease push's lock-safe
  words, only to a socket that said `{ type: "notices" }` (a desktop's main process) while that computer was used in the last 10
  minutes (`{ type: "here", idleMs }` / `{ away: true }`, kept in memory per socket, never stored or logged). The phone's copy is then
  silent; `{ id, gone: true }` takes one off once it is answered anywhere (docs/plan-ease.md section 7).
* **Topics** (`src/live/topics.ts`, both tables in one place): `home`, `bots`, `bot:<slug>`, `activity`, `tasks`, `calendar`, `code`,
  `job:<id>`, `notes`, `note:<id>`, `keybot`, `you`; Spaces and messaging name their own (`space:<id>`, `thread:<id>`, `threads`), and
  the calendar publishes its own (`calendar`, `tasks`, `bot:plan`) from wherever it changes (section 11).
* **Publishing**: a 2xx write over HTTP publishes its route's topics after the response (`installLiveWrites`, an onResponse hook,
  `topicsForWrite`); writes away from a request publish where they happen: the Code bot's job store (`liveJobStore`), meeting notes
  (`notes/store.ts`), dictation history. `livePublish(userId, topics)` from anywhere else; bursts are folded into one event.
  A new write route: add it to `topicsForWrite`.
* **Screens**: every Bots app screen gets its default topics from `topicsForScreen` (added in `buildBotsScreen`); `page(ctx, { live })`
  adds more. A live session, a training run and the first run have none.
* **The apps**: the phone (`app/src/sdui/live.ts`, rules in `liveCore.ts`) and the window (`live.js`) keep one socket while signed in
  and in front, reconnect with backoff, and reload the screen on show quietly when it hears the topic: no spinner, scroll and focus
  kept, the new state written over the old except what was typed on that screen since it loaded, never while the person is typing,
  one reload per burst (300 ms). Back in front, the screen on show reloads once. Knobs: `live.enabled`, `live.path`,
  `live.debounceMs`, `live.typingQuietMs`.

## 11. The calendar and to-dos

Tailzu keeps each person's own calendar and to-do list (`tulmi/src/calendar`, migration `0054_own_calendar.sql`). Nothing is connected:
the Bots app no longer reads or offers Google Calendar or Google Tasks.

* **The store** (`calendar/store.ts`, `service.ts`): events (what, start and end or all day, place, notes, repeat daily / weekdays /
  weekly / monthly / yearly with an until and days taken out, a reminder in minutes before) and to-dos (what, notes, a list, a due day
  and time, done). Each has a `source`: the person, a bot (`"Plan bot"`), someone in a space (theirs to change: the person ticks it or
  says they can't), or a meeting's to-do. Times are on the person's clock (`tz_min`); `words.ts` reads a line ("Dentist Fri 5 pm at
  Indiranagar", "remind me to call Nani at 6", "kal subah 7 baje gym"). Memory when there is no Supabase.
* **Routes** (`routes/bots/botsCalendar.ts`, registered by botsBots.ts): `GET /v1/botsapp/calendar?from=&to=&tz=`, `…/events[/:id]` and
  `…/tasks[/:id]` (POST, PUT, DELETE; a task's `PUT { done }` ticks it), `POST …/quick { words }`, `POST …/cant/:id` (a space's), and
  `…/notes/:noteId[/:todoId]` (a meeting's to-dos on the list). `GET /v1/botsapp/bots/plan` reads the same store (`calendarPlanReader`).
* **Screens**: Plan (`bots.plan`, bots.ts) shows the person's days with nothing to connect: the phone has a week strip (`week`, `day`
  params; a reminder's tap opens its day) and the day's timeline; the window the week. Each event and to-do opens `bots.plan.item`
  (screens/planItem.ts: change, take out, a series' one day; someone else's shows Done and Can't do it), a to-do's ring ticks it. Every
  Add opens `bots.plan.make` ("Plan something", screens/bots/planMake.ts), which draws the old add form for a build that can't keep its
  drafts. A build that draws PersonBot gets the threaded home (screens/bots/planHome.ts, `PLAN_V2_HOME`; docs/plan-ease.md section 2).
  Today's calendar and Tasks' Upcoming (routes/bots/botsShell.ts) read it too; a meeting's to-do has "Add to my tasks" (screens/notes.ts).
* **Bots** (`calendar/bots.ts`): "calendar" and "tasks" are two apps every bot can be given, always on (`withOwnDays`, wired in
  bots/wire.ts over the connected apps). The Plan bot has both, so "add dentist Friday 5 pm" in Ask or its chat adds it (Ask picks the
  Plan bot by the calendar job, bots/door.ts). A bot made with the old ids (`google-calendar`, `google-tasks`) gets these.
* **Spaces** (`botsBots/spaceTasks.ts`): a task or a plan given to someone lands on their own days, "From <name>", for everyone; their
  tick there is Done in the space, "Can't do it" (there or here) takes it off, taken out of the space it goes.
* **Reminders**: every minute the due ones go through the push engine, claimed by moving the next one on, so two servers never send one
  twice (You's "What pings you": sent, quietly in quiet hours, not with Plan bot off). With `PLAN_V2_REMINDERS` (on by default) they are
  Plan Ease's own kinds, `plan_event`, `plan_todo`, `plan_leave` and `plan_many`, with Done and Later on a to-do, 10 am on a to-do's day
  and close ones merged; off, the one `plan_reminder` as before. docs/plan-ease.md has the rest: the simpler Plan page, the day notes,
  the widget line, and where the next steps plug in.
* **The work calendar and what comes in** (`PLAN_V2_LINKS`, `PLAN_V2_CAPTURE`; routes in `routes/bots/planIn.ts`): a work calendar
  linked by its secret address (read every 30 minutes, kept sealed, its meetings on the days and in the chat's list, never moved), and a
  share, a drop or pasted words read into one card ("4 things from the school circular", Add all). Bills are to-dos of kind `due` with
  Paid, and Pay only with a safe link. docs/plan-ease.md, section 6.
* **Not offered any more**: Google Calendar and Google Tasks in You › Connected apps (shown only to switch one off if it was
  connected), the Plan, Today and Tasks prompts, Make a bot's and a bot's Edit list. Their connectors (`src/connectors/google/calendar.ts`,
  `tasks.ts`) and the old app's routes are left as they were; other Google apps (Docs for meeting notes, Sheets, Forms, Classroom) are unchanged.

## 12. Usage, not money

**No screen shows money**: not what Tailzu costs to run, not a hotel's price, not a payment request's amount, not a subscription's price.
The one exception is the **purchase screen** (the Bots app's Plans, `bots.plans` in screens/firstRun.ts; the old app's paywall; the
window's `desk_plan`; the web checkout), where Apple (App Review 3.1.2) and Google Play require the price and its period before someone
buys: there the store's (or Razorpay's) price, the renewal ("Renews automatically until you cancel") and Terms and Privacy are shown.
Everything else leads there, by what a plan gives.

Instead the person sees a **usage meter**, the way other AI assistants show it. What is counted is **what each use really costs us, in US dollars**
(src/usage/cost.ts), from the records that always held it (code_jobs.spent_paise, you_spend):

| Use | Where its real cost comes from |
| --- | --- |
| Every call through the brain's gateway (the Code bot's jobs, every bot's answers and so Ask's, the front door) | what OpenRouter reports it charged for the generation (`usage: { include: true }` in the request, `usage.cost` in the answer); an estimate from the tokens it reports only when the answer lacks it, logged once an hour per model |
| Keybot's rewrites (pipeline/cleanup.ts), a note's organising (notes/organise.ts), the old Ask's planner (agent/llm.ts) | the same charge from OpenRouter, added to the request's tally (`addCostUsd`) and written with the request's usage row (`metering.recordUsage`) |
| Speech-to-text (Groq, OpenAI, Deepgram, Sarvam) | each engine's list price a minute (`STT_USD_PER_MINUTE`, `USAGE_STT_USD_PER_MINUTE` over it), for every engine that heard the audio (STT_PROVIDER=auto runs two or three at once, live dictation's dual mode two); Groq's ten-second least |
| Read aloud (TTS) | `USAGE_TTS_USD_PER_1M_CHARS` a million characters |
| Paid compute for a Code bot job | what the paid place reports (`paise` in its step result), added to the job's spend |

The records keep **paise**, as they always have: dollars are written at `CODE_USD_INR` (88), the one rate, and the plans' dollars are turned
into paise at the same rate, so it cancels and the meter counts dollars. A use that is a fraction of a paise is kept exactly per person and
written in whole paise rounded up once (never per use). Keybot's words no longer count at a rate a thousand (`USAGE_KEYBOT_PAISE_PER_1000_WORDS`
is gone): their real cost does. It stays ours, for the logs and the admin.

* **One month, one allowance, spent whenever.** A plan gives a person an amount for the month and they may use all of it on one afternoon
  or spread it over thirty days; nothing on the calendar refuses them in between. The month is the billing cycle when billing has one (the
  entitlement's period end: its day and time, month after month), else the calendar month on the person's clock.
* **The limits** are ours, per plan, in config.ts, in US dollars, validated at boot (zod: five positive amounts, or the server does not
  start). A plan's month is the **sum** of its five amounts:
  * Free, `USAGE_FREE_MONTH_USD` ($3).
  * Lite, `USAGE_LITE_STRETCHES_USD` ("4,8,6,10,7": $35 a month); while `FREE_FOR_ALL` is on, everyone without a plan has Lite's month
    and nothing is offered to buy.
  * Elite, `USAGE_ELITE_STRETCHES_USD` ("50,70,80,100,150": $450 a month), by the product bought (`PLAN_ELITE_PRODUCTS`).
  * `USAGE_TIERS` (`{"<entitlement id>": "a,b,c,d,e"}` for a paid tier's own month), `USAGE_NEAR` (0.8), `USAGE_LIMITS` (true; false shows
    the meter and refuses nothing).
  * Every line every plan sees says "this month": "This month · 64% used · Resets Sun 1 Nov", "You've reached this month's limit. It
    resets Sun."
* **The five windows, and the way back** (src/you/usage.ts): a month used to be cut into five "stretches" — days 1–4, 5–9, 10–15, 16–22
  and 23 to the end — each with its own amount from the plan. It read as a plan rule but it was really a brake on runaway spending, and it
  punished the person who did a week's work in two days. `USAGE_STRETCHES` (**off**) puts it back exactly as it was, which is why the
  amounts keep their `_STRETCHES_` names, why `stretchesOf` / `stretchAmounts` are still here and tested, and why `USAGE_CARRY_OVER`
  (false: with the windows on, what one did not use carries into the next) still exists. With the windows off there is nothing to carry.
* **The burn brake** (`Spending.burning`, src/you/limits.ts; `burnCapPaise`, usage.ts): **not a plan feature**. With one month and no
  windows, nothing on the calendar stops a loop with a bug from eating a person's month in an afternoon, so there is a ceiling on what one
  person may spend in one **hour**, worked out from their own plan's month: a month is about 720 hours and an hour may spend
  `USAGE_BURN_TIMES` (48) of those average hours — $2.33 an hour on Lite, $30 on Elite, roughly ten times a heavy real hour, so nobody
  working normally meets it. `USAGE_BURN_TIMES=0` switches it off. It is never advertised, never drawn on the Usage screen and never a
  reason to buy anything: someone who meets it gets the overload guard's own 429, `{ code: "overloaded", reason: "too_fast", message: "X0
  Bot is busy right now. Try again in a moment.", retryAfterSec: 60 }`, because that is what has happened from where they stand — their
  month is not spent, so "you've reached your limit" would be false and offering them a plan for it would be selling against our own bug.
  It is asked on a bot's answer (`gate`), on the job routes (`holdJobsToUsage`) and — since the gate stopped answering with a
  bare sentence — on everything that goes through `metering.enforceQuota` too (`Spending.quota`): Keylessbord's dictation and
  rewrites, the old Ask, notes and the front door. The month's own refusal is always asked first and keeps its own words.
* **Sharing a plan** (`PLAN_SHARE`, **off**; src/billing/planShare.ts, migration 0096, **docs/plan-share.md**): a plan is a
  month's allowance on ONE account, so sharing it means other accounts draw on that SAME allowance — one shared pot, no seat
  price and no seat count, because the allowance itself is the ceiling. `payerFor(userId)` is the one rule (their own live plan
  always wins; only someone with none draws on another's), and the whole meter is keyed on its answer at two points and no
  others: `Spending.read` for every read and `Spending.record` for every write, so a member's spend lands on the owner's month
  and the owner's plan decides what they get. Nothing here is shown as money, and nothing about it is for sale.
* **Plans' one line** (routes/bots/botsFirstRun.ts `planLine`): how many times the free month a plan's month is, from the same config: Lite
  35 / 3 → "11× more every month, for all your bots", Elite 450 / 3 → "150×".
* **Not on the meter yet**: gateway calls that belong to no job, bot answer or front-door message (a note's to-dos, `notes/extract.ts`; an
  artifact's edits and asks, held to their own daily caps, `ARTIFACT_*_DAILY_PAISE`), and an old-Ask planner stream stopped before
  OpenRouter's last chunk (its charge never arrives). They are still in OpenRouter's own records and the run ledger.
* **OpenRouter's side**: the server calls OpenRouter with one shared key (`OPENROUTER_API_KEY`); there are no per-person OpenRouter keys to
  put a ceiling on, so the backend is the ceiling: every paid call is refused before it is made once the month is used.
* **The one answer**: `Spending.usage(userId)` (src/you/limits.ts) gives the month as a fraction used, when it starts again, near (from
  80%) or out. `GET /v1/you/usage` serves it to the Usage page with the lines to show (`near`, `out`, `how`); `GET /v1/you/live`
  to every screen (`ctx.live.usage`, the You tab's ring). The answer's shape is unchanged — `usage.stretch` is the window being used,
  which is the whole month unless `USAGE_STRETCHES` — so no app needs an update.
* **Where it is kept**: a new Code bot job's budget, and "Keep going" (`/budget`, a part's `/rerun`), are held to what is left of the
  **month** (`holdJobsToUsage`); a bot's answer (`wrapBots`: Bots.ask / test / askWithKey, so Ask's too); Keybot, the old Ask and the
  front door through `metering.enforceQuota` (`setUsageGate`). Out of allowance is 429 `{ code: "quota_exceeded", reason: "usage_limit",
  message: "You've reached this month's limit. It resets Sun 1 Nov.", resetsAt, upgrade }`; the apps open the bootstrap's
  `quota.screenId`, which in the Bots app is `bots.usage`. The keyboard's stop screen (`words_out`) says the same when it was the meter.
  The burn brake is the one thing here that does NOT answer `quota_exceeded`; see its bullet above — the gate answers a whole
  429 body now (`usage/metering.ts` `Quota`, `quotaBody`, `quotaHeaders`), not a sentence, which is what lets the brake guard
  that path at all: a sentence sent down it came out wearing the quota code, sending the person to a Usage screen showing a
  meter nowhere near full. A sentence still works and still means `quota_exceeded`.
* **The screens**: Usage (`bots.usage`, and `bots.budget` for older links): "This month · 64% used · Resets Sun 1 Nov" and a line on how
  it works; near the limit a calm line ("You've used most of this month. It resets Sun."), at it the sentence and, when a plan is for
  sale, "Get more with a plan" (opens Plans, whose buttons open the store's own sheet). You, Billing and Settings show the meter's share;
  the Code bot's home the near / at line; a job asks "This job has used a lot of this month. Keep going?" and shows how much of what it
  was given it used, as a share. Project rules' "Checks with you" (Often, Sometimes, Rarely) sets how much of the month a job may use
  before it asks. Every one of these reads its word off the meter's `windows` (kit.ts `spanOf`; a job's own pause words through
  you/span.ts, and words true for every plan where the plan cannot be known, as on the Worker), so a server that sets `USAGE_STRETCHES`
  gets "this stretch" back on every one of them with no other change.
* **Payments** (a space's requests; Approve, where a bot's UPI hand-off lands): what it is for, who asks, approve or decline. The UPI link
  opens without an amount (`am` is optional, shell/parse.ts `upiOf` drops it): the person types it in their UPI app (migration 0055 lets
  a request carry none). The hand-off tool itself (connectors/handoffs) still takes the amount the person said, for the old app.
* **Travel**: stays are compared by area, distance and rating (no "Cheaper"), with a link to see prices on the booking site.
* **Per-person concurrency is the same for everyone** (`GUARD_USER_CONCURRENCY_FREE` now 3, the same as `GUARD_USER_CONCURRENCY`;
  src/guard/limiter.ts, docs/front-door.md). A non-payer is no longer held to one request at a time — while `FREE_FOR_ALL` is on nearly
  everybody is "free", and one at a time made the app feel broken. Paying still buys a place in the queue ahead of a free request. Abuse
  prevention's slowed accounts have their own cap (`perUserSlowed`, 1) so that stayed exactly as it was.

### 12a. The per-day caps that are still there, and what has to happen before they can go

The money meter is one month, one allowance. These are **separate, older caps** that count things per day or per minute instead, and
several of them are the ONLY brake on a surface whose spend does not reach the meter yet. Nothing here is a plan feature and none of it is
advertised; a person who meets one is told to try again later, not to buy anything. They stay until the surface they guard spends through
the meter, at which point the meter's month and its burn brake do the job and the cap can be deleted.

| Cap | Default | What it protects | Before it can go |
| --- | --- | --- | --- |
| `FRONT_DAILY_PAISE` | 1,500 paise | the front door's own small-model reads, replies, research and plans for one person in a day | front-door spend is on the meter (`metering.enforceQuota` gates it, but not every path records against `you_spend`); route all of it through `recordUsd` first |
| `ARTIFACT_DAILY_PAISE` | 2,000 paise | one person's artifact makings, edits and fixes in a day | artifact model spend is not on the meter at all (listed under "Not on the meter yet" above); send it through `setCostSink` first |
| `ARTIFACT_ASK_DAILY_PAISE` | 500 paise | what an artifact asking the bot may cost **the person who opened it** (never the owner) in a day | the same, plus a decision on whose month a visitor's ask should come out of — today it comes out of nobody's |
| `BOT_DAILY_PAISE` / `BOT_REQUEST_PAISE` (and their `_MAX`) | 800 / 150 paise | what ONE bot a person made may spend in a day and on a request — a per-bot budget the owner sets, not a per-person one | nothing: this is a knob the person owns on their own bot, and it stays even when everything is on the meter |
| `BOT_KEY_DAILY_PAISE` / `BOT_KEY_RATE_PER_MIN` | 500 paise / 30 a minute | an API key handed to someone else's code, which is not a person and has no month | nothing: a key is not an account. It stays |
| `EVERYDAY_DAILY` | 40 searches | flight and hotel lookups (Kiwi, trivago), free services with their own fair-use rules | these cost us nothing and so can never be metered in money; the cap is the fair-use promise. It stays |
| `WEB_SEARCH_DAILY` / `WEB_RESEARCH_DAILY` | 200 / 30 a day | general web search and research runs against SearXNG, Brave and Stack Exchange | the searches themselves are free or flat-rate, so there is no cost to meter; the model work around a research run already is. Could go once per-run model spend covers the whole run |
| `MEET_DAILY_MINUTES` | 240 minutes | Recall bills the meeting bot by the minute | meeting minutes are a real cost and could be priced into the meter; until they are, this is the only ceiling |
| `ROOM_DAILY_MINUTES`, `ROOM_MAX_PEOPLE`, `MADE_PER_DAY` (rooms/service.ts, 100) | 600 minutes / 10 people / 100 rooms | the SFU bills by the gigabyte that leaves it | the same: price call minutes into the meter first |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` (http/plugins.ts), the guards in src/guard, `PLACES_RATE_MS` | per route / per process | requests, not money: a loop hammering a route, the process running more at once than it can, the public geocoder's fair use | nothing. These are not allowances and have nothing to do with plans |
| `FREE_DAILY_AGENT_PICTURES` | 100 | pictures an agent may make in a day | picture spend on the meter |
| Everything in src/trust | — | abuse prevention's own holds (`slowedDown`, `heldFreeUse`): not caps, and both still work exactly as before | nothing. They are the floor under all of this |

## 13. Looks and moments

What the bots look like (**avatars**) and what they do (**moments**) are data on the server, drawn and played by the apps' one
physics core (`TAILZU-FRONTEND/app/src/botTiles/core.ts`; the window's `botTiles.js` is generated from it). A new look or a new
moment needs no app update: change the catalog, and every app with the `BotMoments` capability takes it at its next start.

| | |
| --- | --- |
| `shared/bots/looks.json` | **the catalog**: `parts`, `avatars`, `moments`, `kinds` (which avatar each kind wears), `idle` (Home's surprises), `v` |
| `shared/bots/project.mjs` | **the projection**: the catalog cut down to a format, shared with the phone's release script |
| `shared/bots/engines/*.cjs` | **the real engines**, generated and frozen: every push compiles in each of them (13.1) |
| `tulmi/src/experience/bots/looks.ts` | `checkLooks` (the apps' rules), `activeLooks`, `servedLooks(f)`, `pushLooks`, `looksFlags(f)`, `momentProps`, `idleSurprises`, `offMoments` |
| `tulmi/src/experience/bots/looksEngine.ts` | compile and simulate a catalog in every engine beside this build |
| `tulmi/src/routes/bots/botLooks.ts` | `GET /v1/bots/looks[?v=N&f=F]`; `PUT` / `DELETE /v1/admin/bots/looks`, `PUT /v1/admin/bots/looks/off` (ADMIN_SECRET) |
| kit | `canMoments(ctx)`, `botMoment(ctx, id, mode?)`, `homeSurprises(ctx)`; `botTiles(…, { surprises })` |
| apps | phone `src/botTiles/looks.ts` (+ `looksStore.ts`, `starter.ts`), window `sdui.js` `btLooks()` (+ `botLooks.js`) |

**Avatars.** A look from parts, sizes in his head's radius (head, eyes, mouth, ears, antennae's places) or in bot heights (the rest):
`head` { shape round / oval / square, size, w, h, round }, `eyes` { style one / two / dots / visor / none, size, gap, pupil, y },
`mouth` { style none / line / smile / o / open, size, y }, `antennae` (up to 2: at, up, lean, len, tipLen, bend, tip ball / light /
star / none, tipSize), `ears` { style none / round / bolt / point, size }, `dots` { pattern hex / grid / none, spacing, size, alpha },
`body` { top, bottom, round }, `limbs` { arm, leg, neck, hand, antenna } (a feeler is drawn as the app icon's: one curve through its joint,
tapering from 1.4 x `antenna` at the crown to about half at the tip, with an egg-shaped tip along the stalk; its two joints are springs
that trail the head and wobble as they settle; the light on a tip has no halo at rest, only while a moment lights it), `paint` { body, dots, eye, pupil, mouth, light, ears } and
`wear` (up to 6: a part `on` an anchor, x, y, scale, rot, paint, back). `extends` another avatar; its own fields win, lists are whole.
Every kind wears its own copy of `blip`, whose values are exactly what the core drew before: the phone's tests check today's frames and
drawing are unchanged, call for call. A node takes `avatar` as an id or a spec of its own (over Blip); none: its kind's.

**Moments.** A recipe: `dur` (seconds), `mode` once / loop, `loopFrom` (what is before plays once: a yawn before the sleep), `bpm`
(`beat`), `still` (Reduce Motion's pose), `fallback` (the plain act for a build that cannot play it), `react` (only others play it),
`tracks`, and `end` { dur, tracks } (played on deliver, or a screen's `momentEndWhen`). A track has `do`, `at`, `to` (none: to the end;
an instant fires once at `at`), `after` (its times count from an event), `if` alone / paired, `chance` (per play), and its own fields.
Numbers may be expressions in the mic program's language (motionLang.ts; names `t u T D beat k side rnd rnd2 W x px`, its built-ins
and `sign tri hash`). Every track sets a goal or a force for the physics, never a pose:

* body: `walk` (x of the stage, dx from where he began, or toward peer / away / center / left / right / start), `hop` (h, dx),
  `crouch`, `sit`, `lean`, `tilt`, `spin` (rate), `shake` (amp, freq, part), `kick` (an impulse on head / body / all / hands / feet);
* hands: `arm` (front / back / l / r / both to x, y from neck / head / hip / crown / face / body; at the face it is drawn over his head);
* eyes and looks: `look` (screen, peer, away, point, around, down, up, ahead, drop, last, hand), `face`, `eyes` (rest, open, closed,
  half, squint, wide, x, happy, spiral), `mouth` (rest, none, line, smile, open, o, wide, wavy), `lid`, `blink`, `glow`;
* things: `prop` (a part on an anchor while the track lasts; it pops), `emit` (particles: part or parts, from, n, every, vx, vy,
  spread, g, drag, life, size, grow, spin, paint `$any`, floor; thrown to a hand with `aim`, `flight`, `alt`, `miss` → `onMiss` event,
  `pause`; circling with `orbit`), `fabric` (a ripple);
* others: `others` (the nearest `n` bots within `near` play a moment, with him as their partner: lean away, look, laugh, cheer, a high
  five's other hand), `event` (fires a name), `sound` (a name; the app plays it if it has it), `act` (one of today's acts inside a recipe).

**Parts.** `draw`: up to 12 shapes, each a path `d` (M, L, Q, Z and O cx cy r; bot heights, x forward, y down) with `fill` / `stroke`
(`$color` the bot's, `$paint` the wearer's or emitter's, ink, paper, #rrggbb), `width`, `alpha`.

**How it reaches the apps.** The Bots app's bootstrap carries `"bots.looks": { v, url }`; an app whose catalog is another `v` fetches
`GET /v1/bots/looks`, compiles it (one with an error is refused) and keeps it (AsyncStorage / localStorage). Both apps ship a starter
copy (phone `src/botTiles/starter.ts`, window `botLooks.js`) for the first launch and offline; the core never parses in a frame.
A node: `BotBuddy` `avatar`, `moment`, `momentMode`, `momentEndWhen`; a tile `avatar`, `moment`, `momentMode`; `BotTiles` `surprises`
{ every, chance, moments }; `BotCard` `avatar`, `moment`. Build them with `botMoment(ctx, id, mode)`: a build without `BotMoments`
gets the recipe's `fallback` act instead (and an app that cannot play a recipe, a newer `format`, plays its fallback too).

**Pushing a new avatar or moment.**

1. Edit `shared/bots/looks.json` (add a part, an avatar under `avatars`, a recipe under `moments`; point a kind at a new avatar in
   `kinds`) and raise `v` by one.
2. `npx vitest run tests/bots-looks.test.ts` (it runs `checkLooks`: every field, path, expression, reference). Look at it in the
   showcase page (the frontend's `genDesktop.mjs` builds `botTiles.js`; any page that loads it and the catalog can play it).
3. Deploy the server. Apps take it on their next start (the bootstrap's flag moved).
4. Without a deploy: `PUT /v1/admin/bots/looks` with the whole catalog (header `x-admin-secret`; `?dry=1` only checks). It must pass
   the check and have a higher `v`; it is kept on the control volume (`bot-looks.json`) until a deploy brings a higher `v`, or
   `DELETE /v1/admin/bots/looks` takes it back (the apps follow the version down).
5. At the next app release: `node src/botTiles/genStarter.mjs` in `TAILZU-FRONTEND/app` refreshes both starters (the phone's and the
   window's tests fail while they differ from the server's file).

A new **kind of track or field** is an app update: add it to `core.ts` (and `TRACK_FIELDS` in looks.ts), raise `LOOKS_FORMAT` on both
sides, have the new build declare `BotMoments2` as well, and give recipes that use it `format: 2`: the kit sends them only to builds that
declare it (`playsFormat`), and older builds get their fallback act.

### 13.1 Format 2: scenes

A **scene** is a drawn, formula-driven animation beside the rig, interpreted by the same core (`app/src/botTiles/scene.ts`). It is how a
brand-new kind of animation ships as a push rather than a release. Scenes live in the catalog's `scenes` section, and a moment plays one
with a `scene` track.

| | |
| --- | --- |
| element kinds | `shape` (the format-1 path grammar plus `C`, with `morph` targets and `m` to blend), `dots` (a hex or square grid, or `along` a shape; per-dot `r dx dy paint`), `chain` (a rope, or a closed soft ring with `floor` and `area`), `group` (`els`, and `clip` by a shape), `repeat` (`n`, one `el`, which reads `j` and `nj`, counted through nested repeats), `part` (a catalog part) |
| every value | a number, an expression, keyframes (`{ k: [[time, value, ease]…], by, loop }`) or a spring (`{ spring, k, damp }`) |
| names an expression reads | the moment's `t u T D beat k side rnd rnd2 W x px`, his speed `vx`, his voice `level` and `talk`, the last tap `tapx tapy tapt taps`, `seed`, `ev.<name>` (seconds since a moment event), each var; inside a dot field also `i col row n qx qy d ang`; inside a repeat also `j nj` |
| the bot himself | `rig: { alpha, sx, sy, rot, about, hide: [head face antennae arms legs body wear] }` while the scene is live |
| back to the moment | `emit: [[event, expression]]` fires a moment event when the expression turns true, at most once every half second |

Four things the format settles that nothing else in this page says, because once the engine is out they can never change inside
format 2 (the window has no over-the-air update, so an old engine would refuse the catalog for good):

- **A chain's `len` is the whole rope's rest length, end to end** — the perimeter when it is `closed` — not one segment's. One
  segment is `len / (n - 1)`, or `len / n` closed. So `n` is a resolution knob: lowering it to fit the budget makes a coarser
  rope, never a shorter one.
- **A `repeat` may hold a chain or a dot field.** Each copy gets its own rope, and a repeated field keeps every copy's dots in one
  buffer, so `j` is a per-dot name there, like `i`. The budgets count the copies, and their refusals say so ("3 chains counting
  repeats", "700 dots counting 7 repeats"). That is what lets a push add a second fish to the pond with no build.
- **Repeats inside repeats count through.** `j` is the copy's number among *all* the repeats around it (outer × `n` +
  inner) and `nj` is their product, so a `repeat n: 2` around a `repeat n: 3` runs `j` 0 to 5 with `nj` 6, exactly as a flat
  `repeat n: 6` would. Nothing is lost: the expression language has `%` and `floor`, so the inner copy is `j % 3` and the outer
  `floor(j / 3)`. One meaning everywhere — a shape, a chain's rope and a dot field's slice all pick their copy by the same
  number, which is what keeps the flat dot buffer and the chain slots lined up.
- **Scenes never use the host's `rotate` or `scale`.** The core works out every scene transform itself, so Skia and Canvas2D draw
  the same picture and a host without them loses nothing. Only `rig` uses them, around the bot's own drawing: a host without them
  draws him faded and hidden as asked, but not squashed or turned.

What an app does when a scene misbehaves, which is its own business and not the server's:

- **A scene that goes wrong is dead for that play.** A throw, a non-finite value, a scene that does not fit or one the governor
  gives up on frees its slot and marks its track dead until the next `playMoment`, so a scene that throws every frame is built
  once, not rebuilt from nothing 60 times a second. It is reported once (`bad: <id>:throw|nan|fit|slow`).
- **If it dies before it has finished a single frame**, the moment stops and its **fallback act** plays: nobody sees half a
  moment. If it dies part way through, the moment's rig tracks finish without it.
- **The governor times the whole frame** — the step, the evaluation and both draw passes together, one sample a frame into a
  30-frame rolling average, against `SCENE_LIMITS.ms`. Over it, the scene **freezes at its `still` frame**: its names are not
  written again, so nothing is evaluated and it draws the frame `settle()` left. Still over it, the scene is dropped and the rig
  carries on.
- **The screen's budgets are counted across surfaces** (`liveScreen`, `opsScreen`, `dotsScreen`): a scene that would take the
  screen over them does not start at all and that bot plays the rig only. Nothing is reported, because nothing is wrong with
  the scene.

Rules the server enforces, and the apps do not trust it to:

- **Every format-2 recipe declares `fallback`**, and an idle surprise also declares `still`: that is all an older build ever sees.
- A `PUT` is checked three ways: `checkLooks` on the catalog cut down to format 1; **every engine in `shared/bots/engines/`
  compiles the projection it would really be served**, with zero errors; and the format-2 engine runs every format-2 moment for its
  whole length, on three node sizes and both facings, with a level sine, a tap and each listed event, inside `SCENE_LIMITS`
  (`tulmi/src/experience/bots/looksEngine.ts`).
- `shared/bots/engines/f2.cjs` is generated with `node src/botTiles/genDesktop.mjs --server` in `TAILZU-FRONTEND/app`; the frozen
  format-1 engines are kept as the fleet really runs them (today, the released window's `botTiles.js`).
- **The projection** (`shared/bots/project.mjs`, one implementation shared with the phone's `genStarter.mjs`) cuts a catalog to a
  format: `GET /v1/bots/looks?v=N&f=F`, `f` from the query only, clamped, **missing means 1**. ETag `looks-<v>` for f=1, unchanged,
  and `looks-<v>-f<F>` above it.
- **Each (v, f) URL keeps one content forever**: a push must be above the highest `v` ever served, not only the one served now, so a
  phone that kept a copy can never be handed different pictures under the same address.
- **`off`**: `PUT /v1/admin/bots/looks/off` `{ off: [id…] }` switches format-2 moments off one by one. It rides on the bootstrap,
  which is not cached like the catalog, so it takes effect at the next start. `DELETE /v1/admin/bots/looks` still takes a whole
  pushed catalog back.
- **`BOTS_SCENES` (off by default, with `BOTS_SCENES_USERS` for the first accounts) is the switch on the whole format.** Every
  reader of the format goes through `looksCan()` in `experience/bots/looks.ts`, which drops `BotMoments<n ≥ 2>` from a build's
  capabilities while the switch is shut: the bootstrap's flag, the moments the screens send, the idle surprises and `canScenes`
  then all agree that the build plays format 1. Turning it off again needs no change on either client — a flag with no `f` reads
  as format 1, which is not the (v, 2) they kept, so they fetch the format-1 cut again. `GET …?f=2` stays open: the catalog is
  public data, and a per-account answer could not be cached.
- The bootstrap flag stays `{ v, url }` for a format-1 build, byte for byte, and becomes `{ v, f, url, off }` above it. The apps keep
  their copy under `tz.botLooks.f2` and compare **(v, f)**, not `v` alone.
- Every app reports `looks: { v, f, ok, why?, bad?, slow? }` with its capabilities, so a push is never a silent no-op. Every
  surface that plays moments feeds it: BotTiles and BotCrowd as well as BotBuddy, BotCard and BotStage.
- **Sizes are checked on a push too**: the f=2 projection against `SCENE_LIMITS.catalogBytes`, and each scene's own JSON against
  `SCENE_LIMITS.bytes`. A catalog above format 1 is refused outright (503) when no engine of that format is beside the build, so
  scenes nothing has compiled are never served.

**Writing one.** `npx tsx scripts/bots-anim/live.ts <draft.json>` opens a local page that plays the draft with the window's own
engine (`botTiles.js`): a moment picker, his voice as a slider, a button for each event the moment lists, a tap pad, facing and
Reduce Motion, the three node sizes, and a meter of ops, dots, drawing calls and milliseconds against `SCENE_LIMITS`. It re-reads
the file when it is saved. `live.ts --check <draft.json>` runs the publish gate above and prints, per build, whether a moment plays
or which act it falls back to. `npx tsx scripts/bots-render/render.ts <screen> --catalog <file> --format 2` draws a real screen
with that catalog on both clients.

**The proof: `p.pond`.** Blip crouches, a dotted pond opens on the ground, its dots swell with travelling ripples that follow his
voice on a live call, a small dotted fish with a six-point physics tail leaps out and splashes, and a tap on a stage sends a ring out
from the point it was touched. Its fallback act is `survey`, which is what every build before the engine plays.


## 14. Pull-a-bot

Pull to refresh with a bot in it (shared/types/sdui.ts 3g; the phone's `app/src/sdui/PullBot.tsx`, physics in `pullBotCore.ts`).
Pull the list down at the top and a small bot stands on its top edge, feet first in the gap; pull up at the end and he holds it up,
head first. Past the line he gets excited and the phone ticks; let go and the list springs back, he rides it and is thrown off as it
passes its rest (off the top of the screen, or down behind the bar under the list), then the screen is fetched again quietly (the
live updates' reload: no spinner, its state kept) and a pill says "Checking", then "2 new" / "You're up to date" (from the other
end: "2 new at the top", which a tap goes to). Let go early: nothing refreshes. Reduce Motion: he is never thrown.

* **On a screen**: `page(ctx, { pullBot: { top: true, bottom: true, items, newAt?, avatar? } })`. It goes out (`ScreenResponse.pullBot`)
  only to a phone whose build declares **`PullBot`** (`canPullBot`); the window and older builds get the page as before. On now:
  Home and the first-day Home (decisions, work, bots), Activity (the feed and decisions), a bot's chat (its turns, `newAt: "bottom"`),
  Spaces and one space (spaces, tasks given to you; what is shared, asked for, given out, its activity).
* **What is new** is counted on the phone: `items` are the ids of the screen's list (ids the server already has), and after the
  refresh every id that was not there before is new. A list that could not be read names no `items`, so the next one is not all
  "new"; no `items` counts none. Ids once each, at most `PULL_BOT_MAX_ITEMS`.
* **Which bot**: the approved prototype's ("x0") by default; `avatar` (an id, or colours over the default: `shellTop`, `shellBottom`,
  `body`, `limb`, `visor`, `glow`, `shine`, `accent`), knob `pullBot.avatar` (the default id), knob `pullBot.looks` (looks by id). The
  looks catalog's avatars (section 13) are Blip's body, a different drawing, so they do not dress this bot.
* **Knobs** (app-knobs.json, the prototype's values): `pullBot.threshold` 60, `pullBot.rubber` 300, `pullBot.springRate` 17,
  `pullBot.springDamping` 0.58, `pullBot.throwSpeed` 1750, `pullBot.throwBoost` 2.6, `pullBot.gravity` 2600, `pullBot.scale` 0.5,
  `pullBot.checkMinMs` 900, `pullBot.pillMs` 2200, `pullBot.giveUpMs` 15000, `pullBot.pill.*` (colours, size, inset),
  `app.haptics.pullBot` "light"; labels
  `pullBot.checking`, `pullBot.fresh` ("{n} new"), `pullBot.freshTop`, `pullBot.freshBottom`, `pullBot.upToDate`, `pullBot.failed`.

## 15. Sounds

Short sounds made for the bots (shared/types/sdui.ts 3h): Pull-a-bot throws its bot with one (a different one each time), ticks
at the line, chimes when a refresh found something new and says a small "hmm" when it did not; the bots' moments play the sound
their recipe names (`sound` tracks: sneeze, fart.small, party, hic, clap). Quiet (about -20 LUFS), mixed with other apps' audio
(ducking nothing), and never when the phone is on silent.

* **Made here**, from maths only (no samples): `python3 tulmi/scripts/make-bot-sounds.py` (numpy and ffmpeg) writes
  `shared/bots/sounds/masters/<id>.wav`, `shared/bots/sounds/<id>.m4a` (AAC, 44.1 kHz mono) and `shared/bots/sounds.json` (each
  sound's id, file, hash, kind `throw | tick | new | uptodate | moment`, weight, `rare`, ms, label), normalised by kind and
  checked (length <= 450 ms, no clipping, silent ends, no DC). `--check` only checks; `--bump` raises `v`. Same input, same files.
* **Served**: the files at `/bots/sounds/<id>.m4a?h=<hash>` (routes/bots/botSounds.ts; immutable, a year; never the masters), the
  catalog at `GET /v1/bots/sounds` (each sound's address), and the Bots app's bootstrap flag `"bots.sounds": { v, url }`.
* **A new pack** (a seasonal one): make or add the files, raise `v`, deploy; or without a deploy, put the files in the media
  store and `PUT /v1/admin/bots/sounds` a catalog whose new sounds name their `url` (https), with a higher `v`
  (`DELETE` takes it back). The phones fetch the catalog and the files they lack when `v` moves, and keep them.
* **The phone** (a build that declares **`BotSounds`**; `app/src/sdui/sounds.ts`, rules in `soundsCore.ts`): one small player
  per sound, readied when a finger comes down; the throw picked by weight, never the one before, the `rare` one about 1 in 20.
  Not while the app's own sound or microphone is on. The **Sounds** switch on the You tab (only for such a build) is kept on the
  device: action `devicePref` "sounds", and `soundsOn` in the screen's state.
* **Knobs**: `pullBot.sounds.enabled` (true), `pullBot.sounds.volume` (0.7), `pullBot.sounds.rareChance` (0.05),
  `pullBot.sounds.noRepeat` (true), `bots.sounds.moments` (true), `bots.sounds.momentVolume` (0.5), `bots.sounds.players` (8),
  `bots.sounds.sessionIdleMs` (4000).


## 15. Quick access from outside the app

Two widgets ("From your people", "Needs you" with buttons), a notification's buttons (Reply, Done, Yes / No) and the app icon's
long press (Ask, Dictate, New note, Spaces). All of it is decided on the server, and the apps keep today's values as fallbacks.
**[widgets.md](widgets.md)** has the whole of it.

* GET /v1/widgets/now builds both widgets' rows from the records Home's Needs you card and Spaces read (`src/widgets/now.ts`,
  `routes/bots/widgets.ts`).
* POST /v1/widgets/act answers from outside the app, through the same services and checks, once per key.
* A widget answers with its own narrow token (`src/widgets/token.ts`): it can only answer the person's needs-you and tick their
  tasks, it runs out in a day, and it is revoked at sign-out.
* Each push kind's category is `push.<kind>.category`.
* The config is the control plane's `widgets` surface (`src/widgets/defaults.ts`).
* Migration 0058 adds `widget_tokens` and `quick_actions`.
* The X0 widget reads GET /v1/shell/glance?v=2 and the "Bots at work" Live Activity can be pushed by the server
  ([widget-glance-v2.md](widget-glance-v2.md); `src/widgets/{glance,situation,digest,activity,apns}.ts`). Migration 0059 adds
  `widget_glance` and `widget_activity_tokens`.


## Media

A file someone shared opens in the app's own viewer (`bots.media`, `tulmi/src/experience/bots/screens/media.ts`), not the browser:

- **From** a space's chat and a conversation (`screens/spaces/feed.ts fileNode`: a photo by its picture, a video or a sound with a play
  mark, any other file as a row) and Kutt's pictures, renders and side views (`screens/bots/cinema3d.ts`).
- **A photo**: whole on a dark ground; Save to Photos, Save to Files, Share.
- **A video**: played in the app with its controls for a client with the `media` block (vocabulary 2: `SDUI_V2` on), with the frame
  that opens it as the node's fallback; without the block, that frame (a tap opens it); Save to Photos, Save to Files, Share.
- **A sound** (a voice note, a song): play and pause in the app and how far it is (AudioPlay, from its signed https address);
  Download, Share.
- **Any other file**: its name and size; Open, Download, Share. The window downloads to its folder and copies the link.
- **Saving** is download's `then` (`MediaSave`, the app's `actions.ts`): "photos" saves what came down to Photos, "files" hands it to the
  share sheet (Save to Files). A build without it is offered "Open in browser", where the file can still be kept.
- **Only this server's files**: a `/v1/...` path or https on `PUBLIC_ORIGIN`'s host (`safeMediaUrl`); any other link is "This file
  can't be opened here".
- **Mail attachments** open in it too: the worker names each attachment's file (`blob`) and hands it over as itself
  (`GET /v1/o/:owner/businesses/:id/threads/:tid/files/:eid/:blob`, only one of that message in that conversation, 40 MB at most);
  the backend gives each attachment a link signed for the viewer (`spaceLinks.ts`, an hour) and serves it from
  `GET /v1/mail/businesses/:id/threads/:tid/files/:mid/:blob`, checking again that the viewer may still see the conversation (its
  owner or admin, or a member given an address it involves).
- **On by default**: `SDUI_V2` (the player) is on unless the env says `SDUI_V2=false`.
