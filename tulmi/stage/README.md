# The 3D stage (a draft, not in the app yet)

`src/xobe.js` builds Xobe in three dimensions in code (three.js, no model file) and acts the video call's phase: idle, connecting,
listening, thinking, speaking. `xobe.html` is the page; `xobe.js` is the bundle of the source and three.js (MIT).

It is **not served and not wired into the video call**: it is a first look, drawn here to judge. Two looks: the default (ceramic
white, light stage) and `?look=night` (graphite with lit edges, dark stage). A still of one moment: `?phase=speaking&t=5.3`.

The page takes the call's state from the screen (`window.tzLive({ phase, level })`, the app's LiveView `send`) and says
`{ t: "ready" }` or `{ t: "failed" }` back, so the screen can put the flat Blip back where a phone cannot draw 3D.

To rebuild the bundle: `npm i three@0.188.0` somewhere, then esbuild `stage/src/xobe.js` to `stage/xobe.js` (bundle, minify, esm).

What it is not: realistic. A character made of spheres, capsules and tubes in code is a clean stylised mascot at best. Realistic
characters (people, heroes) need sculpted, textured, rigged model files with animation; the stage can play those once they exist.
