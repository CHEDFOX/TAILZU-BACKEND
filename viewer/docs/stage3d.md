# stage3d: good 3D on a page, from a few lines

A page a model writes with raw three.js comes out as it does everywhere: grey plastic under one lamp, no shadow, edges that crawl, blurred on a phone, hot in the
hand. `stage3d` is our own small library on the one `three` the viewer already serves. A page names what it wants to show; how a finished product would show it is the
library's job, and is done unless the page says otherwise.

```html
<div id="shoe" style="height: 80vh"></div>
<script type="module">
  import { createStage, materials, shapes, THREE } from "stage3d";
  const stage = createStage("#shoe", { label: "A gold cube" });
  stage.add(new THREE.Mesh(shapes.box(1, 1, 1, 0.08), materials.metal({ color: "gold" })));
</script>
```

The source is `viewer/stage3d/` (TypeScript). `scripts/vendor.mjs` builds it with the libraries, `three` left outside, into `public/vendor/stage3d@<three>.<hash>.js`; a
page that does not import it does not load it. What models are told is `tulmi/src/artifacts/stage3d.ts`, and a test there looks up every name it says in this source.

## What is done without being asked

| | |
|---|---|
| Light | one of five lightings (`studio`, `soft`, `daylight`, `sunset`, `night`): the surroundings that metal and glass reflect, made on the device from a few numbers, and one main light |
| Shadows | soft where the thing is far from what it falls on and sharp where they touch, fitted to the scene; a contact shadow on the floor; a little shade where surfaces meet |
| Colour | light is added up as light; the default film shows a colour as the page wrote it, bright things roll off |
| Background | the page's own shows through exactly; the picture fades out at an edge that is not the window's |
| Camera | frames what is there, on a tall phone as on a desk; dragging, pinching, arrow keys; the page still scrolls under a thumb. A page that moves `stage.camera` itself is left to it |
| The device | draws only when something changed and can be seen; steps its quality down when frames are slow and up again when they are not (`quality.ts`); at most twice the CSS pixels |
| People | with Reduce Motion time stands still and moves arrive at once; without WebGL there is a sentence in the stage's place and the rest of the page works; `label` says what is shown |
| Cleaning up | `dispose()` frees everything; a stage taken out of the page does it by itself after a second; a graphics chip that is taken away and given back is furnished again |

## What a page can ask for

`createStage(element | selector, options)`, all optional: `camera`, `target`, `fov` (of the shorter side) · `light` · `background` (any CSS, `[centre, edge]`, or
`"scene"` for the light's sky) · `ground` (`true` a shadow on the page, a material for a real floor, `false`) and `groundY` · `controls` (`"zoom"`: the wheel comes closer
too) · `autoRotate` (turns a minute) · `bloom` 0..1 · `fog: [near, far]` · `film` (`"true"`, `"filmic"`, `"soft"`) · `exposure` · `label` · `quality` (`"auto"`, or 0 best .. 5).

The stage: `add`, `remove`, `onFrame((seconds, dt) => …)`, `focus(object, blur)` (a lens: sharp on the whole of the object, soft before and behind), `view({camera, target,
fov} | object, seconds)`, `animate(seconds, k => …)`, `pick(event)`, `scroll({track, frames, onProgress})`, and `scene`, `camera`, `key`, `controls`, `renderer`, `still`,
`progress`, `quality`, `bloom`, `exposure`, `dispose()`. Anything made with three goes on it as it is.

**Scroll.** `track` holds the stage's element and the sections that pass over it (without one: the stage's parent). The stage stays; each frame says where it is
(`at: 0..1`) and only what changes there: `camera`, `target`, `fov`, `blur`, `bloom`, `exposure`, or any name of the page's own, which `onProgress(p, values)` is given eased.
The camera goes round what it looks at, not through it. It needs a frame that scrolls: in one made as tall as its content, nothing moves.

**Materials** are physical, and their patterns are worked out in the volume of the object (`surface.ts`, `noise.ts`): no pictures, nothing to unwrap, no seams, and a vein in
marble comes out on the other side. Metal, car paint, plastic, rubber, ceramic, glass, wood, marble, granite, terrazzo, concrete, brick, tiles, fabric, velvet, leather, rust,
wax, skin, earth, water, glow. Each takes `color`, `roughness`, `size` (of the pattern) and any setting of three's `MeshPhysicalMaterial`.

**Shapes**: `box` and `cylinder` with rounded edges (light needs an edge to catch), `lathe`, `extrude`, `tube`, `terrain`. **`copies(geometry, material, count, place)`** draws
thousands of one thing in one go, each with its own place and colour; `.update(place)` moves them.

## What it costs

- **To load**: 31 KB gzip (79 KB) beside three's 192 KB. Only for a page that imports it.
- **To draw**: measured on a software renderer, so only the proportions mean anything (1280 × 720 at two pixels a pixel, three objects): best quality 100 %, then 60, 30, 20,
  12 and 5 % for the levels below. Bloom adds a tenth to a fifth; the lens more than doubles a frame at the best level and adds a quarter to a half lower down.
- 5,000 copies are drawn in one go. What costs there is triangles: `copies` gives small boxes one step at the edge instead of three.

A level is changed after 24 slow frames in a row, after three when they crawl. A step up that turns out slow is not tried twice, and a screen that is held to 30 frames a
second (a phone saving power) is told from a slow one by what drawing less brings: nothing.

## Changing it

1. Edit `viewer/stage3d/*.ts`; `npm run build` builds it again when its source changed.
2. Look at it. Make a page for what changed, open it in `npm run dev` at `/__host`, and see it large, small, dark and at `quality: 3`.
3. `npm run vendor -- --update-lock`: the source is part of the lock. Then `npx tsc --noEmit`, `npx vitest run`, `npx playwright test`.
4. A new name a model should know goes in `tulmi/src/artifacts/stage3d.ts`. **The viewer is deployed first, then the server**: a page may only be told of what is there.

Tests: `unit/stage3d.test.ts` (the scroll's timeline, the quality steps, the noise), `e2e/stage3d.spec.ts` (in the real sandbox: one three, a picture by the time the viewer
says `rendered`, no drawing when nothing moves, slow frames, Reduce Motion, no WebGL, scroll, copies, a lost graphics chip, React).

## Known limits

- On a page's own background glass sees that background as one colour (the mean of a gradient).
- Glass shows what is behind it, not other glass; a label stuck on thick glass can show twice in it (give it a small `thickness`).
- `glow` shines but does not light what is near it: add a `THREE.PointLight` for that. Only the main light throws a shadow by itself.
- Without an extension for real light in buffers (rare) there is no bloom.
