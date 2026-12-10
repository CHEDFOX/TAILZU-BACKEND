# The cinema bot's 3D: a scene is data, and the loop looks at its own work

A person asks for a thing in three dimensions — a product shot, a turntable, a title, a room — and the cinema bot builds it, renders it, **looks at what came out**, fixes what is wrong, and renders the real one. The loop is whole on its own: it is handed a way to run Blender and a way to keep bytes, and it hands back a scene, the script that makes it again, and the pictures.

**It is connected.** Three doors under the cinema bot's own path, a row a person comes back to, and Blender in the image:

```
GET    /v1/cinema/scenes          { render: { ok, version }, scenes: [...] }   what this machine can do, and their list
POST   /v1/cinema/scenes          { ask, creation?, keepBlend? } -> 202        the row is written, then the loop runs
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
Tests: `tulmi/tests/cinema-scene.test.ts`, `cinema-script.test.ts`, `cinema-make.test.ts`, `cinema-scene-service.test.ts`, `cinema-3d-picture.test.ts`.
On a machine with Blender, `cinema-script.test.ts` also runs a block that really renders (seven patterns, a GLB, two moves); where there is none it is skipped.

* [1. The one decision: a scene is data](#1-the-one-decision-a-scene-is-data)
* [2. The loop](#2-the-loop)
* [2a. From a picture of the idea, and in the app](#2a-from-a-picture-of-the-idea-and-in-the-app)
* [3. Where it renders](#3-where-it-renders)
* [3a. With no app anywhere: the backend on its own](#3a-with-no-app-anywhere-the-backend-on-its-own)
* [4. What is kept, and what is not](#4-what-is-kept-and-what-is-not)
* [4a. The model to take away](#4a-the-model-to-take-away)
* [4b. Surfaces that are not flat](#4b-surfaces-that-are-not-flat)
* [5. What it costs](#5-what-it-costs)
* [6. Settings](#6-settings)
* [7. Fitting it to the bot, later](#7-fitting-it-to-the-bot-later)
* [8. What it does not do yet](#8-what-it-does-not-do-yet)

## 1. The one decision: a scene is data

A model never writes Blender code. It answers with a **scene** — shapes, materials, lights, a camera, a move — as plain data (`types.ts`); the checker reads every field and drops or clamps what it cannot have (`check.ts`); and we write the Python (`script.ts`).

That single decision is what makes the rest work:

* **Nothing a model writes is executed.** It chooses from eight shapes (one of them an asset's name), seven kinds of light, seven modifiers, seven surface patterns and six camera moves; names are held to a charset, colours to six hex digits, text is escaped, and an asset is a NAME the runner looks up — a scene can never reach a path, a flag or a line of its own.
* **The same scene is the same picture.** The script is written to the same bytes every time, with a fixed seed, so a render can be cached and "the same, but at dusk" is a diff.
* **It is small.** A scene is kilobytes. It travels to whatever machine is going to render it, and it is the thing worth keeping forever.
* **A fix is three lines.** The eye says the box is sinking through the floor; the next round changes that object's `at` and leaves everything else alone, because objects have names.

**Camera moves** are `turntable` and `orbit` (round it, in degrees), `push` (in, in metres), and `rise` and `truck`: a crane straight up, and a slide to the camera's own right (negative: left), in metres (0.05 to 20). In those two the camera keeps a Track To on a point at `camera.to`, so only where it stands moves, on Blender's own eased keyframes.

The caps (`CAPS`) are clamps, never refusals: 80 objects, 8 lights, 24 materials, 512 samples, 1920 px, 20 seconds. A scene asking for 400 objects comes back with 80 and a note, because half a scene a person can look at beats an error they cannot.

## 2. The loop

```
ask ─► build the scene ─► check ─► write the script ─► render a PREVIEW (480×360, 24 samples)
                             ▲                                        │
                             └──── what the eye saw ◄── look at it ◄──┘
                                                                      │  the eye is happy, or the rounds run out
                                                                      ▼
                                                        render the REAL one (and keep it)
```

The looking is the part that matters. A model that never sees its render will hand back a black frame with confidence; a model shown a 480-pixel preview says "it is sinking through the floor" and fixes it. Two or three rounds is usually the whole of it, and the expensive render happens once, at the end.

It stops for one of five reasons and always says which: `done` (the eye was happy), `rounds`, `budget`, `render` (the script would not run) or `model`. Whatever the reason, **everything made up to then is kept** — a scene that is nearly right is worth more than an error.

A script that will not run is not a failure either: the error goes back to the model as the thing to fix, in the next round.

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
* **The script now renders on any Blender**: it asks for the denoiser only where the build has it
  (`bpy.app.build_options.openimagedenoise`); a build without it used to refuse every frame.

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
apt-get install -y blender          # or the official tarball, which is newer
blender --version                   # what `ready()` asks before anything is sent here
```

This is in the image already, behind a build flag: `WITH_BLENDER=1` in `docker-compose.yml` installs Blender and a font package for a
deploy, and CI builds without it, because it is the largest thing in the image and CI builds on every push. With it off, nothing breaks
— `ready()` says there is no Blender here and the doors say so.

Then `CINEMA_BLENDER` names it and `renderHere()` is the renderer. Nobody's computer is involved: a person on a phone asks, the backend builds the scene, renders it, puts it in the bucket, and the phone is handed a URL. The desktop app is an **optimisation** — their card, their files, free — not a requirement.

Four things are true of a server that are not true of a laptop:

* **No graphics card, so no Eevee.** Eevee draws with a card; without one there is nothing for it to draw with. The script asks the machine at run time and falls to Cycles, which renders on cores and runs anywhere (`script.ts`). Nothing upstream has to know.
* **Cores decide the wait, not money.** A 480×360 preview at 24 samples is seconds. A 1600×1200 frame at 128 samples is minutes on a few cores — ten to thirty times what a card would take. Animation on CPU is where this stops being sensible: four seconds at 24fps is 96 of those frames.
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

The row holds these as keys in its `kept` column (JSON), so a new file needs no migration; the view turns each into a signed link of ours, and only for what was kept.

**A move comes back as one video, not as frames.** Blender's own encoder writes an H.264 file, so a four-second turntable is a few megabytes instead of ninety-six PNGs nobody will ever clean up. That one rule removes most of what a 3D product would otherwise accumulate.

## 4a. The model to take away

A picture and a clip are the end of the road for a person who is not in the app: a 3D artist, or a film's previs department, wants the scene itself. So **every real render also exports it**: after the render, the script writes `scene.glb` into the same folder with Blender's own glTF exporter (`bpy.ops.export_scene.gltf`, binary, modifiers applied, cameras and lights included). It is kept beside the picture as `c/<user>/<creation>/v<n>/scene.glb` (mime `model/gltf-binary`), carried on the row as `kept.glb`, offered by the view as `glb` (a signed link, like the script's), and on the creation's page as **The 3D model (GLB)**: opens in Blender, Maya, Cinema 4D, Unreal, Unity and on the web.

* **It can never cost a render.** The export is the last thing the script does, inside a `try/except` that prints `cinema: no glb (<reason>)` and carries on. A preview never exports one, nor do the extra side views (the loop asks for it only on the real render, `RenderJob.wantGlb`).
* **What comes through** (checked in Blender 4.0.2 and in 3.4.1, the one Debian 12 and so the server image installs): text, bevel, array, mirror and subdivide (applied), parts as parented groups, and a turntable's animation. What does not: the exporter has no area light (it warns and leaves it out; point, sun and spot are kept), and **procedural patterns are not exported**, since glTF has no node shading; the file carries each material's base colour, metal and roughness.
* **How it is kept honest.** The script asks the exporter which arguments this Blender has and passes only those, so a version that names one differently still exports; it enables the add-on if the build left it off. A GLB over 40 MB (`GLB_MAX_BYTES`, a subdivision on a lot of objects) is not kept, and the loop's `notes` say so.
* **The server needs numpy for it.** Blender's exporter imports numpy and the Debian/Ubuntu package only *recommends* it, so the image installs `python3-numpy` with Blender (`Dockerfile`). Without it the render is whole and the log says `no glb`.

## 4b. Surfaces that are not flat

Every surface used to be one colour. A material may now carry a **pattern**: `{ kind, scale, colour2?, bump? }`, with `kind` one of `noise`, `wood`, `marble`, `brick`, `checker`, `weave`, `brushed`.

* `scale` is how many repeats across a metre (clamped 0.1 to 200); `colour2` is the second colour (default a darker shade of the first, worked out in TypeScript when the scene is checked); `bump` is 0 to 1 of relief (default by kind: brick has joints, a checker none).
* It is **drawn by Blender's own shader nodes and nothing else**: Texture Coordinate (Object) → Mapping → the texture → a ColorRamp between the two colours → Base Color, and the texture's factor → Bump → the BSDF's Normal. No image and no UVs, so it is still a scene made of data and the same scene is still the same script byte for byte. `brushed` is noise stretched hard along one axis driving roughness and bump, not colour.
* **A scaled cube is not stretched.** The pattern lives in the object's own space, so each object that wears one gets its own copy of the material with its size folded into the mapping. Brick and weave are flat patterns, so they are drawn on all three planes and each face takes the one it lies in.
* **It cannot cost a render.** The whole graph is built inside a `try/except` in the script; a build that lacks a node takes back what it made, prints `cinema: no pattern on <material>`, and the surface is its plain colour. Only nodes that exist in Blender 3.x and 4.x are used (no Mix node, whose type changed, and no Musgrave, which 4.1 removed), and a scene with no pattern gets the script it always had.

## 5. What it costs

Two model calls a round: the scene (the code tier, a long answer) and the eye (the vision tier, a short one). The whole creation is held to `CINEMA_CAP_PAISE`, and the loop stops the moment it is reached rather than halfway through a render.

The renders themselves cost what the machine costs — nothing on the person's own computer, a few paise on a container, more on a card. The preview being deliberately tiny is what keeps the iteration honest: three rounds of 480×360 at 24 samples costs less than one real frame.

## 6. Settings

| Switch | Default | What it does |
| --- | --- | --- |
| `CINEMA` | off | the whole thing. Off, nothing reads it and nothing can reach it |
| `CINEMA_USERS` | empty | comma-separated account ids: while it names anyone, only they get it |
| `CINEMA_BLENDER` | `blender` | the binary on this machine; none, and this machine renders nothing |
| `CINEMA_WORK` | empty | where a render's folder goes (a disk with room beats the system's temporary place) |
| `CINEMA_CAP_PAISE` | 400 | the most the models may spend on one creation, over all its rounds |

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
* **Surfaces are procedural, not images.** Materials are colour, metal, roughness, glass, glow and seven patterns (§4b). There are no image textures and no UVs: a logo on a box, a photograph on a wall and a pattern the seven do not cover are still not possible. And the **GLB does not carry the patterns** (glTF has no procedural shading): it has the base colour, so a wooden table opens elsewhere as a plain brown one; baking a pattern to an image is the way to carry it, and nothing does that yet.
* **No library of its own.** Assets and skies come from whatever the runner is given.
