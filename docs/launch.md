# The phone's launch: from the server

## Today's launch: the glasses (`"app.splash.look"`)

The visor builds open on black. From 8.9.3 the native splash is plain black on both platforms and commits the launch
to nothing, so every launch starts from black and can be anything. Today's: the bot's red visor fading in, the light moving on its
glass while the app gets ready, then the glasses dissolving into the black and, a beat later, the app. **Everything
past the native splash is the server's: what is drawn, and how it moves.** The app is a player: it compiles the
look's formulas, samples them and plays them on the native driver. It carries a copy of `face.json`
(`app/src/launch/launchStarter.ts`, a test holds them equal) for a phone's very first start and for a look it cannot
compile, and no motion of its own.

| Piece | Where |
| --- | --- |
| The look | `shared/launch/glasses.json` (the build's own art; the light's sway; the dissolve) |
| Checks, the served look, a pushed one, the art | `tulmi/src/experience/phone/launch.ts` (`checkGlasses`, `activeGlasses`, `pushGlasses`, `launchArt`, `pushArt`) |
| Routes | `tulmi/src/routes/app/launchMotion.ts` |
| The bootstrap's word | `"app.splash.look"`: the look, whole (phones only). A flag of its own: the builds that play `"app.launch"` turn away any field they do not know |
| The app's player | TAILZU-FRONTEND `app/src/launch/launchCore.ts` `compileMotion`/`readLook`, played by `LaunchCurtain.tsx`, art kept by `launchArt.ts` |

The launch plays before anything is fetched, so the app plays the look it kept from the last bootstrap: **a change
shows from the start after the one that received it** (and new art one start later still: it is downloaded after a
launch, then drawn from the phone). A look that does not compile whole is not played; the build's copy is. Art is used
only whole.

### Format 3: the glasses fly to Xobe's header (`shared/launch/face.json`)

The look a build that declares the capability **`LaunchFace`** (8.9.3 and later, filtered by the app: `faceBuild`) is served.
Red glasses fade in on black and the light sways while the app is not ready. When it is, the glasses shrink and fly to the
header, where the face is, the black lifts while they fly, the bot's head grows round them (a small overshoot), one
glint crosses, and the launch is gone: the app's own header shows the same face in the same place and size.

Four phases: `wait` and `open` as in format 2, plus **`calm`** (the dissolve, played for Reduce Motion or when the first
screen has no face under it) and **`land`**. `open` adds the fields `fly` (0..1, how far along the flight), `size` (the
glasses' size, 1 at the start; the name `end` is the size that lands them on `land`), `ground` (the black's opacity),
`face` (the head's opacity), `faceScale`, and `handAt` (ms into `open` when the app's own face may show; at most `length`).
`land` = `{x, y, width}` in points: x from the screen's left edge, y from the safe area's top, width of the glasses' glass.

* Serving: `launchFlags(face)` serves `activeFace()` when the build declared `LaunchFace` and a face look is served, else
  `activeGlasses()` (format 2). `"app.launch"` and the 8.9.2 rule are untouched, so old builds keep getting format 2.
* **Only a BotFaces phone's header draws the face** (11 Dec): on every other build Talk's and Xode's header is the name plate
  alone (no switcher since 14 Dec: Xobe is the one door), and Activities and Wall have no mark either. The phone checks `launchFaceUnder()` and, with no face under the launch,
  plays `calm` (the dissolve) instead of the flight. So a LaunchFace-only build is still served format 3 (`launchFlags`) but has
  nothing to land on; a build that also says BotFaces flies to the face at the top centre (below). `HEAD` in `modeHead.ts`
  (padding 20/12, row 36, the face's box 30) is where that face is, and the launch knows it only from those numbers.
* Routes: `GET /v1/launch/face`, `PUT /v1/admin/launch/face[?dry=1]`, `DELETE /v1/admin/launch/face`, as for glasses.
* **BotFaces (landing from the centre).** A build that says `BotFaces` as well as `LaunchFace` is served the same look with
  `land` replaced by the file's **`center`** landing (`{x:0, y:30, width:23.5, from:"center"}`): `from: "center"` makes `x`
  points from the MIDDLE of the screen (0 = the middle, -200..200; without `from` it is from the left, 0..400). The `center`
  key itself is never sent (`faceLookFor`), so older parsers never meet it; LaunchFace-only builds keep `land {x:35,...}`.
  A LaunchFace build WITHOUT `BotFaces` (the ones in people's hands) reads `land.x` only from the left, so it is sent the same
  centre landing as points from the left of its own screen: half the `device.width` its capabilities state, plus `center.x`
  (`faceLookFor(botFaces, screenWidth)`, through the bootstrap's `screenWidth`). Told no width, or a screen too wide for the
  app's 0..400 points, it is sent the glasses look instead, which dissolves rather than flying to the wrong place. (A phone
  plays the look its last bootstrap left it, so its first start after the server changes may still fly to the old landing once.)
  The head then draws the face at the top centre of Xobe's header (`centreFace` in `modeHead.ts`), the face opens the bot
  picker, each bot's face wears its colour (assets `LaunchFace.<colour>`: moss clay ochre sea pine plum sand stone ash slate
  made; `LaunchFace` is Xobe's red; `faceAssetFor` in `shared/types/sdui.ts`), and the chat shows bots by face, not name. If a
  served look has no `center` (or there is no art geometry) the build is treated as LaunchFace only.
* Never run on a device: the flight, the insets on real phones. The maths is unit-tested on both sides.

### Format 2

Two phases. Each field is a number or a formula in the bots' motion language (the same as `"app.launch"`: arithmetic,
`sin cos clamp smooth lerp …`, the constants `pi tau e`) of **`t`**, the ms into the phase, and **`L`**, its length,
and of the phase's own `let`s, in order. A let may not be called `pi`, `tau` or `e`.

```json
{
  "v": 2,
  "format": 2,
  "enterMs": 420,                  // glasses fading in where the native splash had none (Android; any server art), 0..2000
  "wait": {                        // a loop while the app gets ready
    "length": 2800,                // one loop, 120..20000 ms
    "hold": 200,                   // still this long first, 0..5000
    "first": 1600,                 // the app opens no sooner, 0..10000 (knob app.splash.maxHoldMs caps the whole wait)
    "let": [["s", "(1 - cos(tau*t/L))/2"]],
    "light": "-44 + 120*s",        // the light's offset across the glass, picture px (the rig's), ±4096
    "scale": "1 + 0.022*s",        // the glasses' size, 0.05..20
    "shown": 1                     // their opacity, 0..1
  },
  "open": {                        // the opening, on top of where the wait left them
    "length": 700,                 // 0..5000 ms (0: a cut)
    "after": 120,                  // black alone after it, 0..2000
    "let": [["u", "clamp(t/L, 0, 1)"], ["ease", "u*u*u*(u*(u*6 - 15) + 10)"]],
    "shown": "1 - ease",           // times the wait's
    "scale": 1,                    // times the wait's
    "light": 0,                    // added px
    "curtain": 1                   // the whole launch's opacity (the app shows through as it falls)
  },
  "off": false,                    // true: no launch, the native splash goes when the app is ready
  "art": { "glass": "/v1/launch/art/glass-v2.png", "light": "/v1/launch/art/streaks-v2.png", "frame": "/v1/launch/art/frame-v2.png" },
  "rig": { "size": 1200, "points": 180, "box": {...}, "light": {...}, "glass": {..., "rTop": 36.6, "rBottom": 206.6} }
}
```

A field left out is at rest (light 0, scale 1, shown 1, curtain 1). A value past its bounds is held to them.

* `art`: three PNGs drawn the way `tools/media/brand/visor-icon/gen.mjs` draws `glass.png`, `streaks.png` and
  `frame.png` (the glass's paint, its light, and a black frame with the glass's shape cut out). https URLs, or paths on
  this server. Needs `rig`, the art's geometry (the shape of the app's `launchRig.ts`); `rig.points` is how wide the
  picture is drawn. From 8.9.3 the native splash is plain black, so any art and any size join it: the picture fades in
  from black (`enterMs`).
* The shipped art is in `shared/launch/art/*-v1.png` (the app's own, byte for byte; a test holds them together).
  **Version every art name**: a phone keeps a file by its URL, so a changed picture needs a new name.
* Builds 8.9.2 and before do not read `"app.splash.look"`: they play the launch built into them. 8.9.3 is the first
  player.

```
curl -X PUT "https://api.x0bot.com/v1/admin/launch/glasses?dry=1" -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: application/json" --data @glasses.json       # only checks it
curl -X PUT "https://api.x0bot.com/v1/admin/launch/glasses" -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: application/json" --data @glasses.json       # serves it (v above the one served)
curl -X DELETE "https://api.x0bot.com/v1/admin/launch/glasses" -H "x-admin-secret: $ADMIN_SECRET"   # back to the file's
curl -X PUT "https://api.x0bot.com/v1/admin/launch/art/glass-v2.png" -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: image/png" --data-binary @glass.png          # keep an art file (a PNG, at most 2 MB)
curl https://api.x0bot.com/v1/launch/glasses                         # what is served now
```

## The older motion (`"app.launch"`)

> **Only builds before the visor icon play this.** From the visor icon on, the launch is the glasses, above. The
> visor builds up to 8.9.2 timed theirs with the knobs `app.splash.holdMs` (still), `moveMs` (one pass of the light
> across the glass) and `openMs` (the opening); later ones take every timing from the look. The build before it (the head on white, its antennas swinging) read
> `visorMs` in place of `openMs`, and the one before that `turnMs` in place of `moveMs`: each falls back to its own
> value now that the server no longer sends those.
>
> **The build before this dissolve opened onto a colour the server decided** (this build keeps reading it but does not use it), by what the first screen says its ground
> is: the Screen node's `style.background` or `backgroundColor` (a plain opaque `#RGB`/`#RRGGBB`, or a `$color.name` from
> the theme), else the theme's `color.bg`. A ground as dark as the launch itself (every channel under 32), a
> conditional or transparent one, or no screen at all (the sign-in, the offline card) gets a plain fade.
>
> These builds neither read `"app.launch"` nor carry its compiler. The server still sends it, for the builds in the
> field: leave `shared/launch/launch.json` as it is. What follows is how those builds play it.

The launch is what plays when the app opens: the splash's bot pulls himself up over his bar and is gone, hands and all;
half a second later his hands come back and grab the bar's middle, one from above and one from below, and twist as the
bar is pulled in to them. Its motion is **data the server sends**: a change reaches every phone without an app update.

| Piece | Where |
| --- | --- |
| The launch | `shared/launch/launch.json` |
| Checks, the served launch, a pushed one | `tulmi/src/experience/phone/launch.ts` |
| Routes | `tulmi/src/routes/app/launchMotion.ts`: `GET /v1/launch`, `PUT /v1/admin/launch[?dry=1]`, `DELETE /v1/admin/launch` |
| The bootstrap's word | `"app.launch"`: the launch, whole (phones only) |
| The app's compiler, player and own copy | in the older builds only (TAILZU-FRONTEND git history: `app/src/launch/launchMotion.ts`, `launchCore.ts`, `launchStarter.ts`, `LaunchCurtain.tsx`) |

## How it flows

1. Every phone's bootstrap carries `"app.launch"`: the launch, whole (about 4 KB).
2. The app keeps it with the rest of the bootstrap. The launch plays before anything is fetched, so it plays the kept
   one: **a change shows from the start after the one that received it.**
3. A launch the app cannot compile is not played; the copy the build carries is.

## The format

```json
{
  "v": 2, "format": 1, "length": 2200, "fade": 220, "pinchAt": 1730,
  "macros": { "K": [["kv", "ka", "kb"], "clamp((kv - ka)/(kb - ka), 0, 1)"] },
  "let": [["comeL", "1400"]],
  "bar":    { "let": [], "dy": "..." },
  "head":   { "dy": "...", "sway": "...", "sq": "...", "shut": "...", "shown": "..." },
  "gloves": { "grip": "...", "dy": "...", "edge": "...", "lift": "...", "flip": "...", "gx": "...", "turn": "...", "size": "...", "shown": "..." },
  "strip":  { "dx": "...", "sx": "...", "sy": "...", "shown": "..." }
}
```

* `length` (ms): how long the motion is, then the app's white. `fade` (ms): the curtain fading onto the app.
  `pinchAt` (ms): the bar is drawn whole until then, and in strips (`strip`) from then.
* **Every field** is a number or an expression in the bots' motion language, of `t` (ms since the motion began):
  arithmetic, comparisons, `a ? b : c`, `&&`, `||`, `!`, and `sin cos tan abs sqrt floor ceil round exp log atan2 min max
  pow hypot clamp smooth lerp crest ramp run noise sign tri hash`, with `pi`, `tau` and `e`. Write `0.5`, not `.5`.
* **Names** every expression reads: `t`, and the art's geometry in points: `Z` (the art, 136), `U` (one art pixel),
  `barTop barMid barBottom barLeft barRight mid`. A glove's also read `side` (0 left, 1 right), `cx` and `half` (where the
  art has it and half its width); a strip's `i`, `n`, `x` (its middle) and `d` (0 at the bar's middle, 1 at its ends).
  The launch's `let`s are read by every part; a part's own after them. At most 32 names in one part.
* **The fields**:
  * `bar.dy`: how far the bar has dropped (points).
  * `head`: `dy` (points), `sway` (degrees), `sq` (his squash, 1 is none), `shut` (1: eyes shut), `shown` (0 to 1).
  * `gloves` (one spec, read with `side`): `grip` (a squeeze toward the bar, 0 is none), `dy` (how far it has gone up
    into the bar), `edge` (how far down the bar's face it is clipped; negative opens the clip above the bar), `lift`
    (how far it still is from the bar, screen points), `flip` (-1 turns it over about the bar's middle: grips the top),
    `gx` (from where the art has it), `turn` (degrees), `size`, `shown`.
  * `strip` (one spec, read with `i`, `x`, `d`): `dx`, `sx`, `sy`, `shown`.
  * A field left out is that part at rest.

## Pushing a new launch

```
curl -X PUT "https://api.x0bot.com/v1/admin/launch?dry=1" -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: application/json" --data @launch.json     # only checks it
curl -X PUT "https://api.x0bot.com/v1/admin/launch" -H "x-admin-secret: $ADMIN_SECRET" \
     -H "content-type: application/json" --data @launch.json     # serves it
curl -X DELETE "https://api.x0bot.com/v1/admin/launch" -H "x-admin-secret: $ADMIN_SECRET"   # back to the file's
```

Its `v` must be above the one served now. It is kept on the control volume, so a restart keeps it, until a deploy brings
a file with a higher `v`. (No build carries a copy any more: the script that wrote it is gone with the app's player.)

## What still needs an app update

The art and its layers: the head, the bar and its strips, the two gloves, and what each field does to them. A new kind
of part (a third hand, a hat) or a new field is an app release.

**Builds up to 8.9.1 turn and squeeze about the wrong point.** React Native reads a `transformOrigin` string with a
parser that takes no decimals (`"39.75px 5.49px"` reaches the phone as 75px and 49px), and those builds gave their
pivots as strings. So on a phone any squeeze (`grip`), turning over (`flip`), twist (`turn`) or shrink (`size`) of a
glove flung it far off screen, and his feelers went the same way as soon as they swung, while a browser drew all of it
right. The build after 8.9.1 gives its pivots as numbers (TAILZU-FRONTEND `LaunchCurtain.tsx` `pivot`). Launch v5 is
the original motion again (v1's, the owner's choice), so on 8.9.1 and older the gloves and feelers are not seen during
it; the next build draws all of it. A launch that only slides the gloves (`dy`, `edge`, `lift`, `gx`, `shown`, as v4
did) is what an older build can draw.
