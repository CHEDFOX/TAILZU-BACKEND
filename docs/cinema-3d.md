# The cinema bot's 3D: a scene is data, and the loop looks at its own work

A person asks for a thing in three dimensions — a product shot, a turntable, a title, a room — and the cinema bot builds it, renders it, **looks at what came out**, fixes what is wrong, and renders the real one. The loop is whole on its own: it is handed a way to run Blender and a way to keep bytes, and it hands back a scene, the script that makes it again, and the pictures.

**It is connected.** Three doors under the cinema bot's own path, a row a person comes back to, and Blender in the image:

```
GET    /v1/cinema/scenes          { render: { ok, version }, scenes: [...] }   what this machine can do, and their list
POST   /v1/cinema/scenes          { ask, creation?, keepBlend?, keepPasses? } -> 202        the row is written, then the loop runs
GET    /v1/cinema/scenes/:id      the creation, with signed links              asked again until the status stops being `working`
                                  (preview, picture, views, script, glb, blend: each a link of ours, only for what was kept)
```

A CREATION, NOT A JOB. The loop runs for a minute or two and is gone; what a person comes back to is the thing it made and the
version they are on. So the row is `(creation, version)` and it is written BEFORE the loop starts — ask and close the app, and it is
still there. Asking again with the same `creation` is its next version, under its own keys, never over the one before. A restart
fails what it stranded, once, so nothing says it is building when nothing is.

ONE AT A TIME, TWICE OVER. `blenderRunner` queues renders on one lane, because two on one box share the cores and take the app down
with them; and a person may have one creation going, so a second ask is refused in words rather than queued where nobody can see it.
Both are the point, not an apology: this is a box that also serves the app.

`CINEMA` is still off, so none of it is reachable until it is switched on. Whether this machine can render at all is a question it
answers for itself (`ready()`): with no Blender here the doors exist and say so, which is what a build can show a person.

Code: `tulmi/src/cinema/scene/` (`service.ts` and `store.ts` are the connection; the loop and the renderer are the rest).

* [1. The one decision: a scene is data](#1-the-one-decision-a-scene-is-data)
* [2. The loop](#2-the-loop)
* [2b. Understood before it is planned](#2b-understood-before-it-is-planned)
* [2a. From a picture of the idea, and in the app](#2a-from-a-picture-of-the-idea-and-in-the-app)
* [3. Where it renders](#3-where-it-renders)
* [3a. With no app anywhere: the backend on its own](#3a-with-no-app-anywhere-the-backend-on-its-own)
* [4. What is kept, and what is not](#4-what-is-kept-and-what-is-not)
* [4a. The model to take away](#4a-the-model-to-take-away)
* [4b. Surfaces that are not flat](#4b-surfaces-that-are-not-flat)
* [4c. Shapes that are modelled, and many from one](#4c-shapes-that-are-modelled-and-many-from-one)
* [4d. Things that move, fall and drape](#4d-things-that-move-fall-and-drape)
* [4e. The cinematographer](#4e-the-cinematographer)
* [4f. Things brought in](#4f-things-brought-in)
* [5. What it costs](#5-what-it-costs)
* [6. Settings](#6-settings)
* [7. Fitting it to the bot, later](#7-fitting-it-to-the-bot-later)
* [8. What it does not do yet](#8-what-it-does-not-do-yet)

## 1. The one decision: a scene is data

A model never writes Blender code. It answers with a **scene** — shapes, materials, lights, a camera, a move — as plain data (`types.ts`); the checker reads every field and drops or clamps what it cannot have (`check.ts`); and we write the Python (`script.ts`).

That single decision is what makes the rest work:

* **Nothing a model writes is executed.** It chooses from eight shapes (one of them an asset's name), seven kinds of light, seven modifiers, nineteen surface patterns and six camera moves; names are held to a charset, colours to six hex digits, text is escaped, and an asset is a NAME the runner looks up — a scene can never reach a path, a flag or a line of its own.
* **The same scene is the same picture.** The script is written to the same bytes every time, with a fixed seed, so a render can be cached and "the same, but at dusk" is a diff.
* **It is small.** A scene is kilobytes. It travels to whatever machine is going to render it, and it is the thing worth keeping forever.
* **A fix is three lines.** The eye says the box is sinking through the floor; the next round changes that object's `at` and leaves everything else alone, because objects have names.

**Camera moves** are `turntable` and `orbit` (round it, in degrees), `push` (in, in metres), and `rise` and `truck`: a crane straight up, and a slide to the camera's own right (negative: left), in metres (0.05 to 20). In those two the camera keeps a Track To on a point at `camera.to`, so only where it stands moves, on Blender's own eased keyframes.

The caps (`CAPS`) are clamps, never refusals: 80 objects, 8 lights, 24 materials, 512 samples, 1920 px, 20 seconds. A scene asking for 400 objects comes back with 80 and a note, because half a scene a person can look at beats an error they cannot.

## 2. The loop

A professional does not start by modelling. They decide what the job is, build each prop on its own, lay the set out, light it, and only then animate. The loop works that way, **sized to the job**: a mug is one scene in the loop as it always was, and a furnished room is a plan, a handful of props built one at a time, and a layout that places them by name.

```
ask ─► PLAN (one cheap call) ─┬─ simple ───────────────────────────────────────────────┐
                              │                                                        ▼
                              └─ detailed / complex ─► PROPS, each on its own:    LAYOUT rounds:
                                    build ► look at it alone ► patch               build ► render a PREVIEW (480×360) and a CLOSE LOOK
                                    (≤ 2 rounds, three at a time)                  ► look ► fix by PATCH ► …
                                    then place them by name ───────────────────────►     │
                                                                                          │ correct, but flat or plain? ONE round
                                                                                          ▼
                                                                          render the REAL one (and keep it)
```

**The plan** (`scene/plan.ts`, role `cinema_plan3d`, the `cheap` tier: a short structured answer, and `tiny`'s 600-token, 15-second ceiling is too tight for eight props). It reads the ask, and the brief of the picture when there is one, and answers `kind`, `weight` (simple, detailed, complex), the `props` worth building on their own (name, and what it is, its parts, its real size in metres and its materials), a `mood`, a `shot` (angle, how close, lens, the move) and the `motion`. The mood and the shot are **the cinematographer's note**: they are handed to every later call, so even a mug is told how it should look. A plan that cannot be had is not a failure: the job runs as simple, with no note.

**What each weight may spend** is one table, `WEIGHTS` in `plan.ts`:

| weight | layout rounds | props | rounds each | money (× `CINEMA_CAP_PAISE`) | time to build |
| --- | --- | --- | --- | --- | --- |
| simple | 3 | none | – | ×1 | 12 min |
| detailed | 3 | 4 | 2 | ×2 | 25 min |
| complex | 4 | 8 | 2 | ×4 | 45 min |

Money is counted exactly as it always was: the paise of every model call added up, checked before each call (a call the budget cannot cover ends the loop) and again by the gateway on each. The cap is the weight's multiple of the creation's. The time is the same idea for the clock: past it nothing new is started, and what exists is rendered.

**Props** (`scene/props.ts`, role `cinema_prop`). A prop is ONE thing: the model answers an object made of parts and the materials it wears, built round the origin, standing on z = 0, at its real size. It is brought exactly there if it is not (free, no round spent), checked by the same checker, put on a neutral stage (a soft key, fill and rim, a plain ground, the camera placed from its own bounds, three-quarters), previewed, and judged by the eye **as that thing alone** ("is this a convincing chair"), without the look. Model calls for different props run together, three at a time; the renders queue on the runner's one lane anyway. A prop that cannot be built (no answer, nothing usable, it will not render) is dropped with a note, and the layout is told it is not there.

**The layout** places props by name: `{ "id": "chair-1", "shape": "prop", "prop": "chair", "at", "turn", "size" }`, where `size` multiplies the prop's own. The same prop can stand in the scene many times. The checker keeps a `prop` object only when its name is on the list of what was built. Before the script is written, `withProps(layout, props)` expands the layout into a complete scene: each placement becomes the prop's own parts under the placement's id (moved, turned and scaled to where it stands, the part ids prefixed so they stay unique), the materials prefixed by the prop's name and shared between placements. `script.ts` never sees a prop. What a model may write in one answer stays under `CAPS.objects` (80); what a scene may hold once its props are in is `CAPS.built` (600, and 96 materials). The scene and script that are kept are the expanded ones, so they make the picture again on their own; the layout (`layout.json`), the props (`props.json`) and the plan (`plan.json`) are kept beside them, because those are what the next version starts from.

**A fix is a patch** (`scene/patch.ts`, role `cinema_scene_fix`). From the second round on, for the layout and for a prop alike, the model is shown what it built and what the eye said, and answers with ONLY what changes: `set` (objects by id, parts too, any fields), `add`, `remove`, `materials` (a material, or null to take it away), `camera` and `look` (partial), `lights` (the whole list), `move`. `applyPatch` is pure and total (an id that is not there is a note, not a throw) and its result goes through the checker again like any answer. An empty or unreadable patch falls back, once, to asking for the whole scene. On a 40-object room, moving one chair and warming the wood is 38 tokens as a patch and 1,612 as the whole scene (42 times fewer), and the call is allowed 1,800 tokens against the whole scene's 7,000.

**The eye judges as a cinematographer** (`scene/eye.ts`, role `cinema_eye`). Correctness first, as it always was. Then, once it is correct: does this frame belong in a film? Light with direction and shape rather than flat; the subject clear and well placed with room round it; depth between near and far; nothing clipped to black or blown to white. The verdict carries `look: { score 1 to 5, note }`. And **is the thing in it finished** (`finish: { score 1 to 5, note }`): are the surfaces the materials they should be, with the detail those have up close; do edges catch the light; are the parts modelled or only blocked in. This is asked on **every** run, and of every prop on its own. Two things make it a judgement and not a guess. The preview brings a **close look** with it (`ScriptOpts.close`): one more picture in the same Blender run, 640 pixels, sharp all through, of the part of the subject nearest to where the camera looks, found by casting rays out through the frame. And the eye is told what every surface is made of (`surfacesOf`: "oak (wood pattern, coat) on top; grey (one even colour) on leg"), so its note names the thing to change. A thing that is plain by design counts as finished; nothing requires a technique to be used.

A frame that is correct but scores 2 or less for its look, or 3 or less for its finish, gets **one** more round, told both changes at once, never more: taste must not burn the budget (and with nothing left to spend on it, the frame that was correct is rendered, not abandoned). **It is kept only if it came out better** (`isWorse`): a finishing round that breaks the render, comes back wrong or scores lower is undone, with its preview. A plain prop takes the next of the rounds it already had, and the best of its rounds is the one placed. For a complex layout the eye is shown two pictures, the camera's view and one from straight above (one extra small render), so it can see things standing inside each other. For a scene that moves it is shown the first, middle and last frames, rendered in ONE Blender run (`ScriptOpts.frames`).

The looking is the part that matters. A model that never sees its render will hand back a black frame with confidence; a model shown a 480-pixel preview says "it is sinking through the floor" and fixes it. The expensive render happens once, at the end.

It stops for one of five reasons and always says which: `done` (the eye was happy), `rounds`, `budget` (the money, or the time), `render` (the script would not run) or `model`. Whatever the reason, **everything made up to then is kept** — a scene that is nearly right is worth more than an error. A script that will not run is not a failure either: the error goes back to the model as the thing to fix, in the next round.

**What a person is told while it builds** (`onStage`, written to the creation's row by the service, shown on the 3D screens): "Planning the shot", "Building the chair, 2 of 5", "Laying it out, round 2", "Getting the light and the frame right", "Rendering the final picture". Plain words; never a model's name, a cost or a count of tokens. The line rides in `kept.stage` (that column is JSON, so it needed no migration) and is taken off when the creation is done.

**The plan's mood** is kept only when it is one of the scene's moods (`MOODS`, types.ts); a made-up word is dropped without a word to the person. A scene the model answers without a `look.mood` gets the plan's before it is checked (the model's own mood wins). A prop's stage is judged under `mood: "studio"`, its camera still placed from its own bounds (a one-line comment in `stageOf` marks where `camera.fit` replaces it).

**A next version starts from what was kept.** Asking again with the same `creation` reads the last version's `layout.json` and `props.json` (`resumeFrom`, make.ts; each kept for every job, whatever its weight). With both there, the plan and the prop builds are skipped and the first layout round is a patch (`cinema.scene.fix`) whose one change to make is the new words, so "the same, but at dusk and from lower" costs one small call and one preview (plus the eye). The model is told the old words and then the change. Without them (a creation made before they were kept, a blob lost, a file that will not read), it runs as a new job does. The moving scene's eye is shown `lookFrames` (motion.ts): the first, two between, the last.

**Their own things** (`MakeOpts.library`): the scene model is told what may be named (each name with its note) in place of `assets`' names, and the files a scene names go with EVERY render, previews, the stage of a prop and the side views included. `assets` keeps working as it did.

**Time.** A complex job is many small renders on one lane, one after the other: the service's one-creation-at-a-time rule and the runner's one lane both still hold, and each render keeps its own timeout (a preview 3 minutes, the real one 30). A preview is about 12 to 14 seconds on this machine at its busiest (four cores shared by five workers, load above 20) and a few seconds on a quiet one. At most 16 previews of props, 8 of the layout (the camera and the view from above, four rounds), 2 for the look round, then the real render and two side views: 26 small renders, so between five and six minutes of rendering for the previews at that busy speed, and the real frame on top. The models take longer than the renders: the waiting is mostly for them. The clock in the table (45 minutes for a complex job) is only the safety.

## 2b. Understood before it is planned

The plan decides how big a job is; it does not decide what the piece is FOR. A film crew works that out first, and every department then works from it. The bot does the same (`scene/treat.ts`, with the treatment of `src/cinema/treatment`, `docs/cinema-treatment.md`): one call, before the plan, writes what it is for, who sees it, what their words fix, the approach and why, what will go wrong and the checks that show it worked. The treatment's craft (`product-hero`, `turntable`, `simulation`, `previs`...) is the trade it belongs to and is not the plan's `kind`; the two are never merged.

```
ask (+ the picture's brief) ─► UNDERSTAND (none | light | deep) ─► PLAN ─► props ─► layout rounds ─► real render
                                   │ the treatment                  │       │            │  eye judges the checks too
                                   └─ told to: the plan, the scene call, each prop (shortly), the eye, and the fix (what was missed)
```

**How much thinking.** `depthFor({ kind: "scene", chars, refs, mode: CINEMA_TREATMENT })`: refs is the picture's brief (one) and each of their own library things the ask names. Off or none: nothing is asked and every prompt is what it was. A short plain ask is light (a reasoning model at a small price, the code tier, thinking briefly, 2,000 tokens out); one of 280 characters or more, or with a picture or one of their things named, is deep (the same tier thinking hard, with every craft page, 6,000 out); `CINEMA_TREATMENT=deep` makes every ask deep.

**What it costs, and the rule.** A scene's whole cap is `CINEMA_CAP_PAISE` (400), raised for a complex job only after the plan, so the treatment cannot count on that. A scene is thought through by the code tier's reasoning models (docs/cinema-treatment.md §2, "Who thinks"), and its worst case is worked the way the gateway works it before a call (`treatment/hold.ts`, at the tier's listed price, 88 rupees to the dollar): about 310 paise for a deep read, about 107 for a light one. The rule: a call on the code tier is made when its worst case fits in what is left of the cap; deep that does not fit becomes light, light that does not fit becomes none. So at the default cap a scene gets the deep read whenever one is wanted. The build's half of the cap (`BUILD_SHARE`) is kept only against the strong tier, whose listed price is its real one; the code tier's listed price is about ten times what its models bill, so its hold leaves the build almost all of the cap once the call has been charged what it really cost. The call is held by its own worst case (the gateway holds a call to the base cap otherwise), its paise are added to the creation's spend like every other call's, and the plan, the props and the rounds see the money as it is after it.

**Told to.** `planOf` adds `tellMaker(t)` to the plan's message (`cinema_plan3d`: carry out the approach, make its checks possible, so a check that a label must be read means the shot faces the label); the scene call adds it (`cinema_scene`); a prop is told only what the piece is for, what is fixed and the approach (`propNote`), never the craft's page; a fix is told `tellRetry(missed)`, the checks the eye said were missed (`cinema_scene_fix`). Each role gained one sentence. All of it rides in the user message; none of it in a role's stable text.

**The eye judges the purpose.** For the whole scene (never a prop alone) `lookAt` adds `tellEye(t)`, and `cinema_eye`'s contract gains `EYE_FIELD`. A check read back through `missedOf` as missed makes the look not ok even when the eye said it was, so it counts against the scene passing and is what the next fix round is told, inside the rounds and money the loop allows. No round is added for it: out of rounds, the checks still missed are what the page says.

**Kept, reused, shown.** The treatment and the checks still missed are kept in the row's `kept` JSON (`treatment`, `missed`; no migration) as soon as the treatment is made, so a creation that stopped still has it. A next version, a retake and the page read it back through `treatmentFrom` and do not ask again; a version that resumes the last one's layout never asks at all. The page shows a quiet "How I read it" below the render (what it is for, the idea, what was assumed, what it was not sure of, what it will check) and, when checks are still missed, one line, "It may not show: ...". While it is being understood the page says "Working out what it is for". Never a model, a prompt, a number or a cost.

Failure never stops a creation: no setting, no room, a refused or unusable answer is no treatment and the loop runs as it did.

## 2a. From a picture of the idea, and in the app

**Films are off for now** (`CINEMA_FILMS`, off by default; `tulmi/src/cinema/films.ts`). The cinema bot is pictures and 3D:

```
an idea, in their words  ─►  a picture of it (the picture engine, docs/cinema.md §7)  ─►  they look at it
      ─►  Make it 3D  ─►  the picture read into a brief (brief.ts)  ─►  the loop builds from it
      ─►  every preview judged AGAINST THE PICTURE (eye.ts)  ─►  the real render  ─►  two more sides of it
```

* **Why the picture first.** Words are a poor way to agree on a shape and a picture is a good one. The person keeps the
  picture they like, and only that is built, so what comes out looks like what they chose.
* **The brief** (`brief.ts`, role `cinema_brief`, the vision tier): the picture read once into what a modeller needs —
  each thing's shape out of simple parts, its size beside the others, its colour as hex, its material, where it stands;
  the camera; the light; the ground. The scene model builds from the brief and their words (it runs on text models that
  do not see). A brief that cannot be had means building from the words, as before.
* **The eye sees both** (`eye.ts`): the idea's picture first and the render second, and judges likeness — the same
  things, shapes, colours and angle — not photographic detail. What it saw is what the next round puts right.
* **From every side** (`make.ts VIEWS`, `sideOf`): after the real render, a still is rendered twice more with the camera
  walked round it and once raised to look down, at a middle quality and in the same shape of frame. One angle is a
  picture; three of the same thing read as an object. A moving scene needs none: its clip already goes round.
* **Progress as it builds** (`onRound`): each round's preview goes on the row as it is made and the screens are told
  (the cinema bot's live topic), so the page shows the thing getting better rather than a spinner.
* **The doors**: `POST /v1/cinema/scenes { picture }` builds one of their own pictures (`pictureFile`; another person's is
  not there); its words are the ask when none is typed; a next version (`creation`) is built from the same picture
  again. A creation's view carries `reference` and `from` (the picture) and `views`. The row keeps the picture's key
  (`ref_key`, migration 0118).
* **In the app** (`screens/bots/cinema3d.ts`): the cinema page becomes An idea and Show me, the ideas as large pictures
  each with **Make it 3D** (or See it in 3D once built), and Your 3D; what is building sits over the page with its
  latest preview. A creation's page (`bots.cinema.scene`) shows the idea above the 3D, the thing from every side,
  another version in their words, and what to take away: the Blender script, the 3D model (GLB, §4a) and, when it was kept, the .blend. A server with no Blender says so and offers no
  button that would fail.
* **The script renders on any Blender**: it asks for the denoiser only where the build has it
  (`bpy.app.build_options.openimagedenoise`, §4g); a build without it used to refuse every frame.

## 3. Where it renders

The loop knows nothing about where Blender is. It is handed a `Render` (`ports.ts`) — a script in, pictures out — so the same loop runs against:

| Where | What it is for |
| --- | --- |
| **The person's own computer** | the fast path: their card, their files, nothing to pay. The desktop app already runs commands there |
| **A container on the VPS** | small previews when no computer is attached. `blender.ts` is exactly this |
| **A rented GPU box** | long animations and heavy frames: the same container image, a different machine |
| **A fake** | the tests. 36 of them, and not a frame rendered |

`blender.ts` is the reference runner: a folder of its own per render, the script written into it, `blender --background --factory-startup --python`, no shell anywhere. Where it writes and where the assets are come from the environment (`CINEMA_OUT`, `CINEMA_ASSETS`), never from the scene. Past its time it is killed and what it had written is still read.

## 3a. With no app anywhere: the backend on its own

Blender is a command-line program that happens to ship with a window. `--background` opens no window, needs no screen, no X, no desktop session: it reads a Python file, writes pictures, and exits. On a server it is a binary like any other, and this is the whole of it:

```bash
tar -xJf blender-4.5.18-linux-x64.tar.xz    # Blender's own build: Debian's is 3.4 and has no denoiser
blender --version                   # what `ready()` asks before anything is sent here
```

This is in the image already, behind a build flag: `WITH_BLENDER=1` in `docker-compose.yml` puts Blender and a font package in for a
deploy, and CI builds without it, because it is the largest thing in the image and CI builds on every push. It is Blender's own 4.5.18,
downloaded in a stage of its own from one of four mirrors and checked against its SHA-256 (a build that cannot get it stops, and the server
that is running keeps running), less about 200 MB that only a graphics card, a screen or a compiler would use: 934 MB, some 400 MB more than
Debian's package was. A machine that is not x86 has Debian's instead. With it off, nothing breaks
— `ready()` says there is no Blender here and the doors say so.

Then `CINEMA_BLENDER` names it and `renderHere()` is the renderer. Nobody's computer is involved: a person on a phone asks, the backend builds the scene, renders it, puts it in the bucket, and the phone is handed a URL. The desktop app is an **optimisation** — their card, their files, free — not a requirement.

Four things are true of a server that are not true of a laptop:

* **No graphics card, so no Eevee.** Eevee draws with a card; without one there is nothing for it to draw with. The script asks the machine at run time and falls to Cycles, which renders on cores and runs anywhere (`script.ts`). Nothing upstream has to know.
* **Cores decide the wait, not money.** A 480×360 preview at 24 samples is seconds. A 1920×1440 frame at 128 samples, cleaned, is about four minutes on four cores — ten to thirty times what a card would take (§4g). Animation on CPU is where this stops being sensible: four seconds at 24fps is 96 of those frames.
* **One at a time.** Two renders on one box do not go twice as fast; they share the cores and take the app down with them. `blenderRunner` queues them, one lane by default.
* **Fonts and memory.** A bare container has no fonts, so a `text` object renders as boxes — install a font package with Blender. Subdivision is the thing that eats memory; the checker caps it at three levels.

Deployed the way the media worker is (its own container, started by a profile, no route to the internet, a memory and CPU limit, a health check), it is the same shape the backend already knows: see DEPLOY.md.

## 4. What is kept, and what is not

Keys are `c/<user>/<creation>/v<n>/<name>` in the bucket we already have (`media/blob.ts`): one person's key can never name another's, a version never writes over the one before it, and a creation survives the job that made it.

| Kept | Why |
| --- | --- |
| **the script** and the scene as data | kilobytes, and enough to make everything else again. The asset |
| **the preview** of each round | it is what a person sees in a list, and what the eye judged |
| **the final render** | a picture, or ONE clip |
| **the 3D model** (`scene.glb`) | with every real render: the scene as one binary glTF any 3D program opens (§4a). Kilobytes to a few megabytes; one over 40 MB is not kept |
| the .blend | only when asked for (`keepBlend`): it is the big one |
| the passes (`passes.exr`) | only when asked for (`keepPasses`), for a still: one multilayer EXR for compositing; only the real render writes it, no preview does. The view carries it as `exr`, a signed link, and the creation's page shows "Passes for compositing (EXR)" beside the model |

The row holds these as keys in its `kept` column (JSON), so a new file needs no migration; the view turns each into a signed link of ours, and only for what was kept.

**A move comes back as one video, not as frames.** Blender's own encoder writes an H.264 file, so a four-second turntable is a few megabytes instead of ninety-six PNGs nobody will ever clean up. That one rule removes most of what a 3D product would otherwise accumulate.

## 4a. The model to take away

A picture and a clip are the end of the road for a person who is not in the app: a 3D artist, or a film's previs department, wants the scene itself. So **every real render also exports it**: after the render, the script writes `scene.glb` into the same folder with Blender's own glTF exporter (`bpy.ops.export_scene.gltf`, binary, modifiers applied, cameras and lights included). It is kept beside the picture as `c/<user>/<creation>/v<n>/scene.glb` (mime `model/gltf-binary`), carried on the row as `kept.glb`, offered by the view as `glb` (a signed link, like the script's), and on the creation's page as **The 3D model (GLB)**: opens in Blender, Maya, Cinema 4D, Unreal, Unity and on the web.

* **It can never cost a render.** The export is the last thing the script does, inside a `try/except` that prints `cinema: no glb (<reason>)` and carries on. A preview never exports one, nor do the extra side views (the loop asks for it only on the real render, `RenderJob.wantGlb`).
* **What comes through** (checked in Blender 4.5.18, the server's, and in 3.4.1): text, bevel, array, mirror and subdivide (applied), parts as parented groups, and a turntable's animation. What does not: the exporter has no area light (it warns and leaves it out; point, sun and spot are kept), and car paint's flakes, which stay its plain colour under its lacquer.
* **It wears its surfaces** (`scene/bake.ts`). A pattern is arithmetic only Blender can do and glTF holds pictures, so a wooden table used to open elsewhere as plain brown. After the render and before the export each thing that wears a pattern (or a projected image) is unwrapped at its real proportions and three pictures of its surface are made: colour, roughness with metal (one picture, the way glTF packs them), and relief. The relief is worked out from the heights rather than baked as normals, which took a minute for one block and now takes a moment. They are JPEG, 512 to 2,048 pixels by how fine the pattern is over how big the thing is; copies of one mesh share one set. The biggest things go first, and at the end of the time (`BAKE.seconds`, 150, less when the render has less) or after 40 surfaces what is left goes out in its own middle colour. The log says how many: `cinema: baked 4 surfaces for the model, 0 left plain, in 6.2 s`. It cannot cost the picture, which is already written.
* **How it is kept honest.** The script asks the exporter which arguments this Blender has and passes only those, so a version that names one differently still exports; it enables the add-on if the build left it off. A GLB over 40 MB (`GLB_MAX_BYTES`, a subdivision on a lot of objects) is not kept, and the loop's `notes` say so.
* **It needs numpy.** Blender's exporter imports it. Blender's own build brings it; the Debian/Ubuntu package only *recommends* it, so where the image has that one it installs `python3-numpy` too (`Dockerfile`). Without it the render is whole and the log says `no glb`.

## 4b. Surfaces that are not flat

The code is `scene/surfaces.ts`. A material may carry a **pattern**: `{ kind, scale, colour2?, bump? }`, one of nineteen kinds: `noise`, `wood`, `planks`, `marble`, `brick`, `tiles`, `checker`, `weave`, `carbon`, `brushed`, `scratched`, `leather`, `skin`, `terrazzo`, `ground`, `water`, `rock`, `concrete`, `rust`.

* `scale` is how many repeats across a metre (clamped 0.1 to 2,000, which is the pores of skin); `colour2` is the second colour (default a darker shade of the first, worked out in TypeScript when the scene is checked); `bump` is 0 to 1 of relief (default by kind: brick has joints, a checker none).
* **Each kind drives colour, polish and relief together**, because that is what makes a surface read as a material: mortar is rougher than brick as well as lighter and lower, rust is not metal where it has eaten the metal, the late rings of wood are a little shinier. Relief is in real metres (`RELIEF`), so a pore is as deep as a pore however wide the board. Fine detail lives in a second space that is always metres, so wood's fibres are the same size on a spoon and a floor, and each object starts at its own place in the pattern: two boards are never the same board.
* **Four things a material may have besides**: `coat` (0 to 1, a clear lacquer), `flakes` (0 to 1, the metal in car paint, each flake tilted its own way, the colour deepening as the surface turns away), `sheen` (0 to 1, the soft edge of velvet and cloth) and `soft: { depth, colour }` (light that goes in and comes out again: skin, wax, milk; depth in metres). `skin` brings its own softness and `carbon` its lacquer unless the scene says otherwise.
* It is **drawn by Blender's own shader nodes and nothing else**, on the object's own space. No image and no UVs, so it is still a scene made of data and the same scene is still the same script byte for byte.
* **Edges are never perfectly sharp.** A cube, cylinder, cone or extrusion with no modifier of its own gets an edge a hair wide (`soft_edge`), so it catches the light as a made thing does; a `bevel` that is asked for is as wide as it says, whatever the object's scale. A shape that is about to cut another is left sharp.
* **A scaled cube is not stretched.** The pattern lives in the object's own space, so each object that wears one gets its own copy of the material with its size folded into the mapping. Brick and weave are flat patterns, so they are drawn on all three planes and each face takes the one it lies in.
* **It cannot cost a render.** The whole graph is built inside a `try/except` in the script; a build that lacks a node takes back what it made, prints `cinema: no pattern on <material>`, and the surface is its plain colour. Only nodes that exist in Blender 3.x and 4.x are used (not the new Mix node, and no Musgrave, which 4.1 removed), and a scene with no pattern has none of it in its script.

## 4c. Shapes that are modelled, and many from one

A scene could be built from seven primitives, which cannot make a vase, a logo, a cable, a creature, a hillside or a forest. The shapes a modeller reaches for are now values of `shape`, still as plain data. The code is `scene/shapes.ts` (the shapes, their checks and their Python), `scene/many.ts` (cuts, sit, repeat, scatter), `scene/formula.ts` (the formula language of a repeat). Every point below is in the object's **own space, in metres, before `size` scales it and `turn` turns it**; `at` is where its origin goes. They are made in Python from numbers (`from_pydata`, `bmesh`, and the evaluated result of a curve or a metaball), which are the same on 3.4 and 4.0, and what a build lacks is a printed line, never a lost render.

**The shapes.** A field that is wrong is clamped with a note; a shape with nothing left to make is dropped with a note (and the checker never refuses the scene).

| `shape` | fields | what it is |
| --- | --- | --- |
| `lathe` | `profile: [r, z][]` (2 to 64, r >= 0), `segments` 8 to 128 (48), `arc` 1 to 360 (360) | a profile revolved about z, smooth, sharp where the profile is sharp (smoothing by angle). Points on the axis are one vertex, a part-turn is closed at both ends with the profile itself, and the faces are turned outward whichever way the profile was drawn. A bottle, a bowl, a column, a wheel, a chess piece. **A profile that starts and ends on the axis is a closed solid** (what a boolean wants); one that does not is a shell |
| `extrude` | `outline: [x, y][]` (3 to 256), `holes: [x, y][][]` (8), `depth` (0.1), `curved` | a flat outline with holes, filled and extruded **from z 0 up** by `depth` (so a wall from a floor plan stands on its floor). It is a 2D curve with fill, evaluated to a mesh, which is the dependable way to get holes right; each hole is turned to run opposite the outline. `curved` goes smoothly through the points (Bezier, auto handles) instead of by straight edges |
| `pipe` | `path: [x, y, z][]` (2 to 256), `radius` (0.001 to 5; 0.05), `radii` (one per point: a taper), `curved` (true), `closed`, `section: "round" \| "square" \| "flat"` | a path with a thickness and capped ends: cables, rails, handles, neon, branches. `flat` is a ribbon one seventh as thick as it is wide; `radii` are absolute metres |
| `blob` | `balls: { at, r }[]` (1 to 64) | metaballs fused and made a mesh; `r` is where a lone ball's own surface is. The voxel size follows the smallest ball and the whole's size, so a small ball is not lost and a big one is not a million faces |
| `skin` | `joints: { at, r }[]` (2 to 96), `bones: [i, j][]` (128) | a skeleton given flesh: Blender's Skin modifier with a radius at each joint, then subdivided twice and applied so it is a plain mesh. **One root is marked in every connected piece (its thickest joint)**, a joint no bone reaches is a blob of its own, symmetry is off, and with no bones at all the joints are joined in the order given (with a note). Creatures, figures, trees, antlers, hands |
| `mesh` | `verts: [x, y, z][]` (4096), `faces: number[][]` (8192, each 3 to 8 indices), `smooth` | vertex by vertex. Every face is checked; one with an index that is not there, a repeated index or the wrong length is dropped, and one note says how many |
| `terrain` | `height` (0 to 50 m), `rough` (feature size in metres), `detail` (16 to 256 a side), `seed`, `kind: "hills" \| "dunes" \| "mountains" \| "plateau"`, `flat` (0 to 0.95) | a displaced grid as wide as a plane of the same `size` (`size` is the half-width) and exactly `height` metres from its lowest point to its highest. **It is made at its real size and is not scaled again**, so a modifier on it (a solidify to make it a block) works in metres. Blender's own Perlin noise offset by the seed, so a seed is the same ground on every Blender (checked: 3.4.1 and 4.0.2). `mountains` are ridged (sharp crests, a broad swell mask so there are lowlands between). `flat` is the share of the height below which the land lies down into a plain within 3% of the height: a valley floor where things stand and a lake can lie (water at about `flat`-level, a few centimetres up). Features scale with `rough`, so give it about a third of the footprint for hills and a sixth for dunes, at 10 m or at 100 m |
| `text` | `font: "sans" \| "serif" \| "mono"`, `bold`, `depth` (m) | the face is DejaVu where the machine has it (`/usr/share/fonts/truetype/dejavu`, which the server image installs) and Blender's own where it does not (bold is then faked with a bevel), with `cinema: no font` in the log. A text that asks for none of them is the script it always was |

**The modifiers.** `cut`: `{ kind: "cut", with: "<id>", how: "difference" | "union" | "intersect" }`; `displace`: `{ strength, scale, seed }`; `twist` and `bend`: `{ angle (degrees), axis }`; `taper`: `{ factor, axis }`; `decimate`: `{ ratio }`; `remesh`: `{ size }`. The old seven are exactly what they were.

* **A cut is a pass after every object exists**, so the cutter may be made earlier or later (`BY`). The boolean (exact solver) is moved to the front of the object's own modifiers and **applied to its mesh**, so a bevel or an array after it works on the cut shape. After a difference or an intersect the cutter, **and the parts under it**, are taken out: not in the picture, not in `ALL` or `BY`, not in the exported GLB (checked: the bench's GLB holds its nine shapes and not the sphere that was cut from the cube). A union leaves the cutter where it is. Both objects must be meshes (a text cannot be cut: a printed line). A cut that cannot be applied is left as a live boolean with the cutter hidden, so the render is still right. A cut that names an object that is not there, or the object itself, is dropped with a note.
* **Displace is done in numbers, not as a modifier**: the object's modifiers so far are applied and each vertex moves along its normal by Blender's Perlin noise (three octaves; `seed` moves where in the noise it looks). It is in the object's own units (a sphere of `size` 0.4 and a `strength` of 0.35 is lumps of 14 cm). The reason: a Displace modifier cannot take a seed, and reads the noise in world space, so moving a rock would re-roll it and a copy of it would not be the same rock.
* **Twist, bend and taper** are Simple Deform. A deform moves vertices and a cube or a plain cylinder has none between its ends, so a shape with few is first cut finer by a subdivision that rounds nothing (up to 4 levels, to about 4000 vertices; none when the object already has a subdivision). `angle` is held to -3600..3600 degrees, `factor` to -5..5 (1 narrows to a point).
* **Remesh** is a voxel remesh, never finer than 300 cells along the longest side. **Decimate** keeps `ratio` of the faces (0.01 to 1).

**Many from one.**

* `repeat: { count, at?, turn?, size? }` on an object: each of `at`, `turn` (degrees) and `size` (one value, or three) is a number or a **formula**. Copy i is placed at the formulas' values, **absolute and in the same space as the object's own `at`**; the object itself is copy 0 and is not moved. Omit a field and the copies keep the object's own. The copies are linked duplicates (one mesh) named `<id>.<i>`, with the object's parts copied under each; they are in `BY` by that name and in `COPIES[id]`. **`COPIES[id]` holds the copies that were made, not the object**: all of them are `[BY[id]] + COPIES.get(id, [])`. A repeat inside a repeated object is made first, so the outer copies take it with them.
* A formula is over `i` (0-based), `n` (how many) and `t` (`i/(n-1)`, 0 to 1), with `+ - * / % ^`, brackets, `pi`, `tau` and `sin cos tan asin acos atan2 sqrt abs min max floor ceil round pow mod rand(k)`. **Trig takes radians; a `turn` result is degrees**, like every turn. `rand(k)` is a repeatable 0 to 1 from the scene's `seed`, the copy and `k`. It is our own parser and evaluator (`formula.ts`): no `eval`, no `Function`, no lookup on any object; a name not in the grammar (`constructor`, `__proto__`) is refused when the formula is read; the text is held to 200 characters, 120 nodes and 16 deep. **The checker works the formulas out for every copy**, and a repeat that gives anything that is not a finite number for some copy is dropped whole with a note that names the copy. The checked scene keeps the formulas as written, so it stays small when it is shown back to the model; `script.ts` works them out again (same seed, same numbers) and writes a compact list and one loop. A spiral staircase of 28 steps is one object.
* `scatter: { on, count (1 to 3000), seed, size?: [min, max], spin? (true), tilt?, upright?, keep?: { above?, below?, slope? } }`: copies over **another object's surface**, chosen in Python by area over its evaluated triangles with `random.Random(seed)`, as linked duplicates in `COPIES[id]`. `size` is a random multiple of the object's own size; `spin` turns each about its up; `tilt` leans each over by up to that many degrees; `upright` stands them along z instead of the surface's normal; `keep` limits where (world height, and the steepest slope in degrees from flat). **The object itself is moved onto the first spot, so `count` is how many there are in all**; its own `at` only says where it was written. Every random number is drawn whether a spot is kept or not, so tightening `keep` does not reshuffle the others; a surface with room for fewer says so in the log. A tree is a root with parts, copied as a whole. An object repeats or scatters, not both.
* **Caps** (`CAPS`): 1000 copies a repeat, 3000 a scatter, 6000 copies in a scene **with a copy's parts counted** (a tree of three objects scattered 3000 times is 9000, so it gets 2000), all clamps with a note.
* `sit: true` on any object (the old shapes, the new ones and `asset`): after it is built, **modifiers and parts counted**, it is moved straight up or down so its **lowest point is at `at[2]`**. A model is bad at working out where a lathe's or a creature's base is; this is what keeps things on the floor, so give the floor's height as `at[2]` (0 for the ground). The copies of a repeat each sit at their own height. It is done once the cuts have (a cut at the base changes the lowest point), parents before parts.

* `on: "<id of a surface>"` on any object: after the cuts, it is dropped straight down at its x, y onto the surface and stands with its lowest point on it (parts and modifiers counted). It is a ray cast from above, a 5 by 5 grid over the object's footprint, onto the surface's **evaluated** mesh (modifiers and cuts applied), so it works for a terrain, a plane, a table top, an asset; the highest hit under the footprint is the ground. It wins over `sit`. Things that stand on things that stand come in order. On a `repeat`, each copy is dropped at its own x, y. No hit prints `cinema: nothing under <id> on <surface>` and the object stays.
* Round things (sphere, cylinder, cone, torus) are smooth-shaded with a 50 degree angle limit (auto smooth on 3.x, shade by angle on 4.1+, in a try), so a cylinder's cap and a cone's base stay crisp. The `smooth` modifier is still valid.

**What a script does with it.** The Python helpers are written into a script only when the scene uses them (`helpersPy`, `manyPy`), so a scene of the old shapes gets the script it had. The order after the objects: cuts, sit, on, repeats (the deepest first), scatters. New surface kinds `ground` (colour where flat, colour2 where steep by the world normal, noise-broken), `water` (dark glossy, ripples in the bump; scale is the ripple size), `rock` (strata bands plus noise bump), `concrete` and `rust` (colour sound metal, colour2 rust) are nodes only, in the pattern's own try.

**Checked** (a proof on both Blenders): the bench (a lathe vase, an extruded star with a round hole, a curved tapering pipe, a blob, a four-legged skin creature, a hand-made gem, a twisted column, a cube with a sphere cut out of it, a bold serif title with depth), a hill (a terrain with 260 cones-and-cylinders scattered off its steep parts, and displaced-sphere rocks), a spiral staircase and a ring of columns by `repeat`, a window cut in a brick wall and a hole through a spool, the four kinds of ground, and a bare tree made with `skin`. A scatter of 500 trees with parts and a repeat of 1000 sitting copies are seconds of Python, not minutes.

**Not here:** the surface is a mesh with no UVs, so an image on a modelled shape is the `box` or `wrap` fit only; a lathe's `smooth` is by angle (55 degrees), not per edge; a boolean needs closed meshes (an open lathe profile is a shell and a cut through it can leave a hole); `blob` and `skin` are meshes once made (no more fusing with another blob); a modifier on a copy is the original's.

## 4d. Things that move, fall and drape

Until now the only motion in a scene was the camera's. A scene can now have things that move on their own, a camera with a path of its own, things that fall and a cloth that drapes. All of it is data like the rest: `check.ts` reads it (and clamps with a note, never refuses), `script.ts` writes the Python, a model never writes a line of it. The code is `scene/motion.ts` (keys, paths, camera, lights, the checks), `scene/bodies.ts` (physics, and the stepping), `scene/weather.ts`.

**Keys.** `Obj.keys: [{ t, at?, turn?, size?, show?, ease? }]`: `t` is seconds from the start, the values are absolute and in the object's own units (`at` as it would be written, `turn` in degrees, so 720 is two turns, `size` as `size`), `show: false` hides it from that moment. 16 keys an object, 400 in a scene, one to a moment. **The `ease` of a key is how the thing arrives at it from the key before**: `smooth` (the default, Blender's Bezier), `linear`, `hold` (stay, then jump), `bounce`, `elastic`, `back` (these three are Blender's own interpolations, eased out, so a ball that arrives at the floor with `bounce` rebounds). Keys on an object with parts move its parts with it. A squashed ball is a key with `size: [0.5, 0.5, 0.3]` at the moment it touches the floor; a falling one wants a key or two on the way down as well, since a bezier flattens at every key that is a high or a low point.

**A path.** `Obj.along: { path: [[x,y,z], ...] (2 to 64), from, to, face? }`: the object travels the path between those seconds, smoothly (a Catmull-Rom curve walked by arc length, with a gentle start and stop), and with `face` it turns to the way it goes (its **+y side leads**, the way Blender's own Follow Path has it). It is written as one key a frame, computed in the script, not a Follow Path constraint, so it is the same on every Blender and survives the GLB export. A path takes over `at` (and, with `face`, `turn`) from the object's keys; `size` and `show` keys still work beside it.

**The camera.** `Camera.keys: [{ t, at?, to?, lens?, fStop? }]` keys where it stands, where it looks (the aim, which the Track To follows), its lens and its f-stop (16 keys; it also takes `ease`). `Camera.follow: "<id>"` parents the aim to that object, keeping the offset `camera.to` had at the first frame, so the camera keeps a moving thing in frame; with `blur`, the focus rides on the aim too. `Camera.shake: { amount 0..1, speed }` is a hand-held camera: Noise modifiers on the camera's location curves, which the Track To turns into a small wander of where it points (0.3 is believable). `Light.keys: [{ t, power?, colour? }]`. A keyed camera path and an `orbit`, `push`, `rise`, `truck` or `dolly-zoom` would steer the same camera twice, so the keys win and the move becomes a `hold`, with a note.

**Moves.** Two new kinds. `hold`: the camera stands still, or does what its own keys say, for `seconds`; it is the move for a scene whose objects move. `dolly-zoom`: the camera pushes in by `amount` metres while the lens widens in step, so what is at `camera.to` keeps its size and everything behind it swells away (the vertigo shot; the amount is held to where the lens stays between 8 and 300 mm and the camera outside the subject, with a note). Lens and position are keyed with the same easing, which keeps size on the frame (lens over distance) constant all the way. Existing moves keep working and take `ease: "smooth" | "linear"` (a turntable and an orbit are steady unless told). **A scene that has keys, a path, bodies or weather and no `move` is given `hold`**, for the time of its last key (4 seconds when nothing says), with a note; unless it asks for a still with `physics.settle`. `Look.motionBlur: 0..1` is the shutter (`use_motion_blur`, `motion_blur_shutter`), off when absent. `lookFrames(scene)` returns the frames worth looking at to judge the motion: the first, two between, the last (one for a still).

**Bodies.** `Obj.body: { kind: "rigid" | "fixed" | "cloth", mass?, bounce?, friction?, shape?: "box" | "sphere" | "hull" | "mesh", pin?: "top" | "corners" | "none" }`. `rigid` falls and collides; `fixed` is something to land on (a floor, a table), and rides its own keys if it has them (kinematic); `cloth` is a plane that drapes: the script cuts it to a grid (up to 48 a side, finer for a bigger sheet), adds Blender's Cloth modifier, and gives a Collision modifier to every `fixed` and `rigid` thing. `pin` holds the sheet's own far (+y) edge (`top`: stand it up with `turn: [90,0,0]` and that is its top) or its four corners; a cloth's `mass` is Blender's mass for the stuff (silk 0.15, cotton 0.3, denim 1). A rigid thing's collision shape is by default what suits the shape it is (a coin, a cylinder, collides as one; a fixed thing follows its own surface), and its margin is set to half a millimetre, since Blender's four centimetres is thicker than a coin. A body goes on a whole object, not on a part; a thing the physics moves cannot also be keyed to move (only `show` stays), and cannot have a path.

**A body on something with copies is on every copy**: the script reads `COPIES[id]`, the list the modelling worker's `repeat` and `scatter` fill, so "two hundred coins poured on a table" is one object with a repeat and a rigid body. Caps: 300 rigid bodies counting the copies (the checker counts objects, the script trims the copies and prints it), 2 cloths, 10 seconds of settling.

**Physics.** `Scene.physics: { settle?: 0.5..10 seconds, gravity?: m/s² }`. For a STILL, the simulation is run for `settle` seconds (3 when any body exists) and the frame after it is rendered: a pile that really fell, a cloth that really draped. For a move, the simulation plays during the clip. **A simulation only advances when frames are made in order, and Blender's render makes none of its own** (it reads a cache; an unbaked rigid body world in `--background` just sits where it started). So before the render the script makes the whole range once with `bpy.ops.ptcache.bake_all`, and where a build will not bake it steps `S.frame_set` from the first frame to the last, which fills the same cache; it then goes to the frame to draw. A still of a simulated scene is taken at its settled frame whatever frame the build loop asks for, so a preview is of the settled thing, not of its first frame. A scene with no body and no weather writes none of this and is the script it always was.

**Weather.** `Scene.weather: { kind: "rain" | "snow" | "dust" | "embers" | "leaves", amount: 0..1, wind?: [x,y,z] }`: a particle emitter (a plane) above what the camera sees that instances one small shape (a streak, a ball, a leaf), stepped and baked with the bodies. Each kind is a few numbers of ours (how fast it falls or rises, how long it lives, how thick, how big, how much it glows), the sky is sized from the camera's distance, and the count follows its area so a wide shot is as thick as a close one (5000 particles at most). The sky is filled before the first frame (the stepping starts at negative frames), so the clip begins already in the weather. Embers are let go from z = 0; `wind` is a speed in metres a second every particle is carried at, on top of its own fall (the sky is let go upwind of the shot to make up for it). Rain, snow and the rest are placed in the sky and sized by distance, not simulated: a particle moves at a constant velocity (Blender's time step is set to the frame rate, so metres a second are metres a second at 12 or 30 frames).

**Not here:** fluids, smoke, soft bodies, armatures (a figure that bends). A cloth is the only thing that deforms. Bodies are not exported to the GLB with their simulation (only the objects as they stand at frame 1 and the keys); the clip is the product of a simulation.

**It cannot cost a render.** Everything this section adds is written in `try/except` where a build might lack it and prints `cinema: no <thing> (<why>)`: no rigid body world, a body on something that is not a mesh, a cloth that will not set up, no bake, no motion blur.

## 4e. The cinematographer

A model guesses watts, and the commonest ways a frame goes wrong are black, blown out and flat. So a good picture does not depend on the model getting numbers right: it is built into named looks and defaults, and proved with real renders. Code: `lookbook.ts` (the moods, the sky, the rig), `expose.ts` (the exposure and the view transform), `finish.ts` (the compositor).

**A mood is one word that lights the whole frame**: `look.mood`, one of `studio`, `high-key`, `low-key`, `golden-hour`, `noon`, `overcast`, `blue-hour`, `night`, `noir`, `neon`, `dramatic`, `candle`. A mood decides, together, the sky or backdrop, a rig of lamps, where the exposure should land, the grade (contrast, tint), haze, bloom, vignette and grain. Any number the scene gives overrides the mood's, and the scene's own `lights` are added on top (a lamp in the room, a screen's glow). A scene with no mood, no lamps and `sky: "none"` would render black, so the checker gives it the studio and says so.

* **The rig is placed from the camera and the subject, in Python, at build time.** Where a lamp goes depends on how big the thing is, and that is only known once its objects exist. The script measures what stands at `camera.to` (the bounds of every object, modifiers applied; anything far bigger than the camera's distance is the room or the ground and is left out, and a wide flat one is noted as a floor), then puts each lamp at an angle from the camera (`az` from straight behind it towards its right, `el` above the horizon) at a distance that is a multiple of the subject's size. Power follows distance squared, so a thimble and a cathedral are lit the same. A lamp's brightness is stated as how bright a plain white surface looks facing it, and turned into watts for its kind (an area lamp, a point and a sun give different light for the same watts: measured, 100 W at 4 m is 0.62, 0.16 and, for a sun of 1.0, 0.32). A wall between a lamp and the subject pulls the lamp in (a ray is cast), so a room does not shut the key out.
* **Backdrop.** `look.backdrop` is `sweep` (a curved studio cyclorama: floor, a curve, a wall), `floor` (a wide plane) or `none`, with `backdropColour`; each is sized from the subject and put under its lowest point. Left unsaid, a mood brings its own, but only when the scene has no ground of its own: a `terrain`, a wide flat thing under everything, or something big that reaches below the subject's lowest point. A sweep with a wall or a tree line behind it becomes a floor, so the backdrop never cuts through what is there. The backdrop and the rig are not parented to a turntable's spin, so the subject turns and the light does not.
* **A sky that needs no files.** The named skies still use `ASSETS["sky-<name>"]` when the runner has one. Without it: Blender's own physical sky (Nishita, Cycles) for the skies with a sun, a gradient world for the others and for Eevee or a build without it. `look.sun: { height, turn }` steers the sun (turn is measured from straight behind the camera towards its right, so 180 is backlit, whichever way the camera happens to face). A mood with a sun also gets a real sun lamp in the sky's direction and the sky's own disc is turned off, so the sun is one thing and the shadows are crisp.

**Exposure that cannot fail.** The view transform is AgX on 4.x and Filmic on 3.x (asked of the build, never assumed), and `look.contrast` (`soft`, `medium`, `punchy`) picks the build's look for it (on AgX `punchy` is its High Contrast, not the look called Punchy, which darkens the middle of the picture by most of a stop). Before the real frame the script renders a probe, 96 pixels wide, four samples, no denoiser, no compositor, to a linear EXR; takes the centre-weighted average of the log of the luminance (a bright wall at the edge cannot darken the subject, a few very bright pixels cannot either); and sets `view_settings.exposure` so that lands on the mood's target (darker for low-key, night and noir, brighter for high-key). The probe is of scene-linear light, which exposure does not change, so one is enough; a second with more samples runs only when the first asked for more than three and a half stops. The result is clamped to seven stops, the brightest two per cent are never taken past 3 (a pool of light on a dark floor is not blown out to raise the average), and a probe that finds the frame black leaves it alone. `look.exposure: <number>` turns it off and sets it by hand. A failure prints `cinema: no probe (<why>)` and leaves the exposure at 0.

**The lens.** `camera.focus: "<object id>"` focuses on that object (the distance, along the way the camera looks, to the middle of its bounds). A mood gives a gentle depth of field when `blur` is absent, and the stop follows the lens because blur grows with the square of the focal length: 50 mm f/3.5, 85 f/4.5, 135 f/6.3, 200 and over f/8; a lens wider than 50 gets none (a room shot wants everything sharp). `camera.roll` is a dutch angle in degrees (positive: the camera leans right, so the horizon tilts counter-clockwise; it turns AIM about the view axis, and the Track To takes its up from AIM, so `CAM` and `AIM` are as they always were). `camera.kind: "ortho"` with `scale` (metres across; absent, sized from the subject) is the isometric picture. The sensor is 36 mm, always. `look.frame` (`16:9`, `2.39:1`, `1.85:1`, `4:3`, `1:1`, `9:16`, `4:5`) sets width and height from the scene's longer side; a preview keeps the frame's shape. `light.kelvin` (1500 to 15000) gives a lamp a colour (converted in TypeScript), and a `spot` has `cone` (degrees) and `soft`.

**Atmosphere and finishing.** `look.haze` (0 to 1) is a bounded volume of scatter, sized from how far the farthest thing is from the camera (not from the subject), so a given number reads the same in a room and in a valley. Only hard light shows it, as on a set: indoors the air exists only inside a spot's cone and in a pool round a point lamp or a small tube, the rig's soft lamps and a studio sky are told not to scatter into it, and it scatters forward; so it is seen in beams and the rest keeps its blacks. (A sun or an outdoor sky lights all of it: then it is aerial perspective, near things clear, far ones paler and a little bluer, and held thinner.) The exposure probe does not meter the air, so haze never dims the picture it is laid over. With no hard lamp at all a faint even veil is all it can be. A spot in a hazy scene is a hard source (a centimetre or so across) unless the scene gave it a `size`, so blinds throw stripes. It is the dearest thing here: a visible beam costs several times a frame without it, so only a mood that wants one (noir, golden-hour, neon...) has any by default, and it is the first thing to lower. The compositor (`finish.ts`) does `bloom` (a fog glow starting where the display would look bright, so it does not move with exposure), `tint` (`neutral`, `warm`, `cool`, `teal-orange`, `mono`, a lift-gamma-gain balance), `vignette` and `grain` (a noise overlay: real renders only, a preview is a look and not the picture). Each part is its own try: a build that lacks a node loses that effect and prints `cinema: no <part>`. It works in `--background`, for stills and for the frames of a clip. Quality is set for light that is cheap and clean: indirect samples clamped, caustics off, bounces as many as glass needs, persistent data for a clip, and a final clip encoded at H.264 `HIGH` where a preview's is `MEDIUM`.

**For finishing elsewhere.** `ScriptOpts.passes` (a real still only) also writes `passes.exr`, a multilayer EXR of the combined light (before the finishing), depth, normal and the object matte (cryptomatte), so a compositor can relight and isolate. `RenderJob.wantPasses` asks for it and `RenderOut.exr` carries it back, read like the GLB. Nothing yet asks for it.

**What it does not do yet.** The lamps `key`, `fill` and `rim` of a scene that has no mood still stand where they always did (a fixed place in the room); only a mood's rig is placed from the camera. The physical sky cannot be drawn by Eevee, which gets the gradient. Grain is a speckle overlay, not a film-grain model.

**Framing.** `camera.fit` is an object id, a list of ids or `"all"`, and `camera.fill` (0.3 to 0.95, 0.7 if absent) is the share of the frame they should take. The camera moves along its own view line until the bounds of those things (parts and copies counted, roll allowed for) fit that share in width and height; with `kind: "ortho"` it sets the view's scale instead. It happens before the focus distance, the rig, the backdrop and the probe are worked out from the camera, so everything follows it. A canned move starts from where the fit put the camera; a camera with keys of its own skips the fit and says so.

**Outdoors.** Golden hour is a low warm sun as the strong key (long, readable shadows), the shade filled weakly and cool from overhead, a punchy contrast. A landscape (a `terrain`) seen from above its horizon shows sky, not Blender's dark ground, below the horizon. `sunset` skies blend towards a bluer sky overhead.

**What it costs.** The exposure probe is a 96-pixel, 4-sample render: about 0.6 s on a preview (up to 2.7 s when a Nishita sky has to compile). Haze is the dear part: a visible beam makes a frame several times dearer, so a mood keeps it at 0 to 0.1 and a scene asks for more only when the beam is the picture. Neither build here has a denoiser, so previews are grainy by nature; finals are cleaner.

## 4f. Things brought in

A professional arrives with their own model of the product, the set, the character, and their own artwork. A person's **library** holds them, and a scene names them. Nothing about the rule changes: a scene is still data and holds only a **name**, never a path or a file.

**The library.** A row in `cinema_assets` (migration `0136`, RLS on with no policy, service role only): `name` (the scene's charset, unique for one person), `kind` (`model` or `image`), the blob keys, `bytes`, and for a model its `tris` and `bounds` (its size in metres as brought in, x y z). The files sit in the bucket under the person's own prefix, `c/<person>/lib/<id>/model.glb`, `thumb.png` or `image.<ext>` (`libraryKey`, in the style of `creationKey`), so the same signed link that serves a creation's picture serves a thumbnail, by the same owner check. The code is `scene/assets.ts` (the store), `scene/things.ts` (the service: add, rename, remove, and `libraryFor`, the `Library` the build loop is handed), `scene/intake.ts` (taking a file in), `scene/imagePy.ts` (the Python). Limits are settings: `CINEMA_LIB_MODEL_MB` (50), `CINEMA_LIB_IMAGE_MB` (20), `CINEMA_LIB_MAX` (200 things a person). A refusal is a sentence a person reads, never a code: `{ code: "library", message }`. Things go with the account: `SceneService.forAccountDelete` removes the rows and every blob they name (and the scene rows, as before).

**The doors** (`routes/bots/cinema.ts`, all the signed-in person's own):

```
GET    /v1/cinema/library                  { limits: { modelMb, imageMb, most }, things: [{ id, name, kind, detail, note, bytes, at, triangles?, size?, picture? }] }
POST   /v1/cinema/library/models           multipart, one `file` part (and an optional `name` field before it) -> 201 thing
POST   /v1/cinema/library/images           multipart, one `file` part -> 201 thing
POST   /v1/cinema/library/from-picture     { picture, name? }    one of their own cinema pictures, kept as an image
POST   /v1/cinema/library/from-creation    { scene, name? }      a finished creation's GLB, kept as a model: "keep this as a prop"
POST   /v1/cinema/library/:id/rename       { name }
DELETE /v1/cinema/library/:id
```

**How a file comes in.** The subtitle and dubbing features take a video as multipart `file` part sent by the app's `uploadFile` action, read by the media service (`POST /v1/files`), and the cinema door is then given the upload's id. That reader does not read 3D files (a `.glb` is "a kind of file I don't read"), so a model cannot go that way; the library's doors take the **same multipart `file` part** themselves, and the app's screen sends to them with `uploadFile`'s `path` (the action already carries one) and `pick: "file"`. The 3D page's **Your things** card (`screens/bots/cinemaThings.ts`) is that: the list, a Remove for each, **Add a model** (the file picker) and **Add an image** (the photo picker). It needs a build that declares `FileUpload` and sends to the `path` it is given. A model is limited by the multipart plugin's own ceiling too (`http/plugins.ts`, 50 MB): a `CINEMA_LIB_MODEL_MB` above that needs that raised as well.

**Taking a model in (`scene/intake.ts`).** `.glb`, `.gltf` (only the self-contained kind: every buffer and image a `data:` uri), `.obj`, `.stl`, `.ply`, `.fbx`. Before Blender ever sees it the first bytes are held against the kind the name claims (a `.glb` that is text, an `.stl` of the wrong length, a `.fbx` without its header: refused in words). A `.blend` is refused in words, by its name and by its bytes under any other name: it can carry scripts. Then **one Blender run**, through the same queued runner, with `--factory-startup` and `--disable-autoexec` and a bare environment (below): import it, drop any camera or light that came inside the file, count the triangles (over 2 million, or over 2,000 separate parts: refused in words, nothing exported), measure its bounds in world space, **re-export it as one GLB of ours** with its textures packed in, and render a small picture of it on a neutral ground for the list (a model with no material of its own is a mid grey; if this build cannot draw one the model is kept without a picture). The library keeps the GLB the run wrote and never the file that was sent, and every later render imports that GLB: **a render only ever opens files we wrote ourselves.** The intake script is ours and fixed, written the way `script.ts` writes scenes: only the kind of file (from the list) and our limits are put in, and the file is always called `upload` to the script. Both ways Blender names its importers are tried (`wm.obj_import` and `import_scene.obj`, `wm.stl_import` and `import_mesh.stl`, and so on), so one script serves 3.4 and 4.0. Axes are whatever the importer makes of the format (an `.obj` is Y-up and comes in Z-up); the size in the library is as measured after that.

**The runner is hardened first (`blender.ts`).** It used to start Blender with the server's whole environment, secrets included, which was tolerable while Blender only read our own script. It is not now that Blender parses what people upload. `runnerEnv` builds the environment from nothing: `PATH` (a fixed one), `HOME` and `TMPDIR` inside the render's own folder, `LANG`, `CINEMA_OUT`, `CINEMA_ASSETS`, `PYTHONUNBUFFERED`; the binary is resolved to a full path first so no `PATH` of ours is needed. `--disable-autoexec` is on every run. `RenderJob.files` are written into the render's folder (`in/NN-<name>.<ext>`, the name made of letters, digits and dashes, the kind from a short list: glb, gltf, obj, stl, ply, fbx, png, jpg, jpeg, webp, anything else not written) and merged into `CINEMA_ASSETS`; our own assets (a sky) win a clash of names. A test starts a "Blender" that prints its environment with secrets set in the server's, and finds none of them.

**A model in a scene.** `shape: "asset"`, `asset: "<name>"` (already in the shape). `scriptFor` writes `bring(...)` (written into the script only when a scene has an asset): import our GLB; take away any camera or light; put the imported hierarchy, **with its own materials, unjoined**, under **one empty named by the object's id** at the middle of the model's bounds. `size` as a number is the **longest side in metres** (a model arrives in any unit, so "a chair 0.9 m tall" is one number); as three numbers it is the size of each side. The bounds' middle is placed at `at`, so a model of height `h` at `at[2] = h / 2` stands on the floor, and `turn` is about that middle. It wears the scene's `material` only when the object names one (on every mesh under it); otherwise it keeps its own. The empty is registered in `ALL` and `BY` like any object, with its children under it, which is what `sit` and a physics body read bounds from. A name the runner does not have leaves an empty and `cinema: no asset called <name>`, as before. `Library.list`'s `note` for a model is `name: x x y x z m` (for example `chair: 0.52 x 0.55 x 0.91 m`), for an image `name: image 512 x 256 px, transparent`.

**An image as a surface.** `Material.image: { name, fit?, scale?, relief?, decal? }`:

* `fit: "box"` (default) projects it from three sides in the object's own space, no UVs needed; `scale` is repeats a metre, like patterns, with the object's own size folded in so a stretched cube is not stretched picture. `fit: "flat"` puts it **once** across the object's largest face (the front pair of axes first when two are alike, z up the picture); it writes a real UV map (`cin_flat`) on the mesh to do that. `fit: "wrap"` goes round the object's z axis (a cylinder, a bottle, a sphere), the middle of the picture facing front (-y), the height of the picture along the height of the object; `scale` repeats it. For `flat` and `wrap`, `scale` is repeats of the whole picture.
* `relief: 0..1` takes the picture's brightness as bump. `decal: true` mixes the picture over the material's own `colour` by its alpha: a logo on a box, a label on a bottle, a poster on a wall.
* The image is made by the person's library name; `namesIn` fetches images as well as models, and `RenderJob.files` carries them. **An image the runner does not have is the plain colour** with `cinema: no image called <name>`. An image and a `pattern` on one material: the image is used, with a note. Each object that wears an image gets its own copy of the material, built for it (its size, its bounds), the way a pattern does.

**What survives into the exported GLB** (§4a), checked in Blender 4.0.2: every image is packed into the file, and `flat` carries its placement, because that is a real UV map (an image on real UVs is what glTF holds). **`box` and `wrap` do not carry their projection**: the picture arrives, but on the mesh's own UVs (a cube's default unfolding, say), not where the projection put it. `decal`'s mix over the base colour and `relief`'s bump from the picture are not kept either. A model brought in keeps all of its own: its hierarchy, materials and textures go out as they came in.

**Not here yet:** `.blend` (refused on purpose), a model with files beside it (`.gltf` that points outside itself), animation of an imported model (stripped at intake), a person's picked image on a text or a curve, an image as a light's cookie or as the sky.

## 4g. A clean picture

A picture made on processor cores is grainy until a great many samples have been taken, or until the grain is taken out of a few. Debian's Blender is built without the denoiser, so every picture the server made had whatever grain 64 samples leave. The image now has Blender's own build (§3a), and:

* **The size** of a still that does not say is 1920×1440 at 128 samples (it was 1280×960 at 64), up to 2,560 a side; a clip that does not say is 1280 on its longer side at 48. The other sides of a still are 1080 pixels at 64 samples (they were 720 at 48).
* **`denoise(w, h, quick)`** asks for Intel's denoiser at its best quality with the colour and normals to guide it, looks at how much memory is free first (`free_gb`, the container's own limit counted; a full-size picture was made in a container of 1.2 GB), and asks for less where there is not enough: quality costs about 2.6 GB at full size, 1.4 GB at 1280. With no room at all it is off, and the picture is grainy rather than missing. Previews use the quick one.
* **A frame has a time to end by** (`finalOf`, `ScriptOpts.limitS`). A still stops after half the time a render is given, a quarter of an hour at most, with what it has, and is cleaned from there. A clip shares its time between its frames, and one with too many of them for its size is made smaller first.
* **A picture that could not be made at its size is made once more, smaller** (1280, 64 samples), when the first try failed early, which is what running out of memory looks like. The loop's `notes` say so.
* **The dark line round every picture is gone.** The vignette was a small picture scaled up by the compositor, whose Scale node fades to nothing over the last pixels. It is drawn at the frame's own size now.

On four shared cores: 1920×1440 takes about 250 s and 1536×1920 about 190 s, where 1280×960 with its grain took 35 to 60. A preview with its close look is about 25 s.

## 5. What it costs

**A simple ask** is what it was plus one cheap call: the plan (the `cheap` tier, a short answer), then the scene (the code tier, a long answer) and the eye (the vision tier, a short one) a round, with the second round on a patch of about a fortieth of the whole scene's answer. A correct but dull frame may cost one more round, once.

**A complex ask** is more calls, each smaller, and none that rewrites everything. At most: the plan (1), the picture's brief (1, only when there is a picture), eight props at two rounds each (a build, a look, a patch, and a whole-answer fallback if the patch said nothing, a look: 5 a prop, 40 in all), four layout rounds (a whole layout and a look, then a patch, a fallback and a look for each of the three more: 11), and the look round (a patch, a fallback, a look: 3). That is 56 model calls as the very worst, 55 with no picture. When everything is right first time it is 19: the plan, eight props built and looked at, a layout and its look, and the look. Detailed is 33 at worst, simple 12.

The money is held as it always was, to the cap, now **times the weight's multiple**: `CINEMA_CAP_PAISE` for a simple creation, twice that for a detailed one and four times for a complex one, summed over every model call, checked before each, and the loop stops the moment it is reached rather than halfway through a render. Each call is also held by the gateway to the base cap by itself.

The renders themselves cost what the machine costs — nothing on the person's own computer, a few paise on a container, more on a card. The preview being deliberately tiny is what keeps the iteration honest: three rounds of 480×360 at 24 samples costs less than one real frame, and a patch costs a fraction of a scene.

## 6. Settings

| Switch | Default | What it does |
| --- | --- | --- |
| `CINEMA` | off | the whole thing. Off, nothing reads it and nothing can reach it |
| `CINEMA_USERS` | empty | comma-separated account ids: while it names anyone, only they get it |
| `CINEMA_BLENDER` | `blender` | the binary on this machine; none, and this machine renders nothing |
| `CINEMA_WORK` | empty | where a render's folder goes (a disk with room beats the system's temporary place) |
| `CINEMA_CAP_PAISE` | 400 | the most the models may spend on one creation, over all its rounds |
| `CINEMA_LIB_MODEL_MB` | 50 | the biggest model a person may bring (§4f) |
| `CINEMA_LIB_IMAGE_MB` | 20 | the biggest image a person may bring |
| `CINEMA_LIB_MAX` | 200 | how many things one person may keep |

## 7. Fitting it to the bot, later

What is missing is the part that belongs to the bot, not to the 3D:

* **A job with stages**, so a long render is progress on a screen rather than a wait: gather, build, look, ask, render. The pieces map one-to-one onto the rounds this loop already reports.
* **A creations index** — owner, bot, job, version, parent, what is kept, what it cost. A creation is not an attachment and should not be bent into the attachment tables; it is also what a gallery of a person's work would read.
* **Decision cards** for the moments that are taste rather than correctness: two camera angles, pick one. The loop already stops with a preview in hand, which is the natural place for it.
* **Picking the machine**: the runner the desktop app already provides, the container, the rented card. The loop takes whichever it is handed.

## 8. What it does not do yet

* **No in-app 3D viewer.** A person sees renders and a clip, not something they can spin with a finger. That needs a new drawing surface in both apps, and it is not where the value is first.
* **No generated meshes.** A picture is now built in 3D out of the scene vocabulary's parts (§2a), which is a likeness, not
  a scan. An image-to-mesh service would give a detailed prop to import; `asset` is ready for it, and nothing behind it is wired.
* **Surfaces are procedural, or the person's own images.** Materials are colour, metal, roughness, glass, glow, lacquer, flakes, sheen, softness, nineteen patterns (§4b) and an image from their library (§4f). The **GLB carries the patterns as pictures** (§4a), and an image too; softness (skin, wax) has no place in glTF and is left behind.
* **No fluids, smoke, soft bodies or rigged characters.** Things fall, pile and drape (§4d) and a creature can be given flesh on a skeleton (§4c), but it stands still: nothing here walks, pours or burns.
* **No model has built a scene with the new vocabulary yet.** Every shape, move, mood and prop path was rendered from scenes written by hand and judged by eye on Blender 3.4.1 and 4.0.2; the roles (`cinema_scene`, `cinema_prop`, `cinema_scene_fix`, `cinema_plan3d`) carry the vocabulary, and the first real jobs are what will show which sentences of theirs need work.
* **A dark mood with haze still lifts its blacks a little** (§4e): the air a window's spot lights is a veil over most of the frame. A black point in the finishing would force it; nothing sets one yet.
* **A generated texture.** A surface can wear the person's own image, not one made for it on the spot: the picture engine (docs/cinema.md §7) could paint "worn red brick, seamless" for a material, and nothing asks it to yet.
* **The library is the person's own things, and nothing more.** A model or image they brought (§4f); skies still come from whatever the runner is given, and nothing ships a stock library of props.
