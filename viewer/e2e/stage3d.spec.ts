import { expect, test, type Page } from "@playwright/test";
import { expectNoErrors, htmlDoc, load, openHost, viewer } from "./helpers.js";

// The 3D kit (stage3d/) inside the real viewer: its sandbox, its CSP, its import map. How it looks is judged by eye (docs/stage3d.md says how to make the
// pages); here is what must hold: one three, a picture by the time the viewer says `rendered`, no work when nothing moves, less work when frames are slow,
// a sentence where there is no WebGL, and nothing left behind.

test.use({ viewport: { width: 640, height: 480 } });
const open = async (page: Page): Promise<void> => {
  await openHost(page);
  await page.evaluate(() => {
    window.host.autoResize = false;
    document.querySelector<HTMLElement>("#frame")!.style.height = "400px";
  });
};
test.beforeEach(({ page }) => open(page));

const html = (script: string, body = `<div id="s" style="height:100vh"></div>`): { type: string; content: string } => ({
  type: "html",
  content: `<!doctype html><html lang="en"><head><title>t</title><style>html,body{margin:0;background:#f4f1ec}</style></head><body>${body}
<script type="module">
import { createStage, materials, shapes, copies, THREE } from "stage3d";
${script}
</script></body></html>`,
});
const CUBE = `const cube = new THREE.Mesh(shapes.box(1, 1, 1, .1), materials.plastic({ color: "#d03020" })); cube.position.y = .5;`;

/** How many times the stage has drawn anything. */
const drawnTimes = (page: Page): Promise<number> => htmlDoc(page).locator("html").evaluate((el) => (el.ownerDocument.defaultView as any).stage.renderer.info.render.frame);

test("one three, no network, and the scene is in the picture when the viewer says rendered", async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  const out = await load(page, html(`import * as T from "three"; ${CUBE}
window.stage = createStage("#s", { quality: 3 }); stage.add(cube); window.same = T.Mesh === THREE.Mesh && stage.scene instanceof T.Scene;`));
  expect(out.errors).toEqual([]);
  expect(out.rendered).toBeTruthy();
  expect(await drawnTimes(page)).toBeGreaterThan(0);
  expect(await htmlDoc(page).locator("html").evaluate((el) => (el.ownerDocument.defaultView as any).same)).toBe(true);
  expect(asked.filter((u) => /\/vendor\/three@/.test(u)).length).toBe(1);
  expect(asked.filter((u) => !u.startsWith(baseURL!) && !/^(blob|data|about):/.test(u))).toEqual([]);

  // What is on the screen: red in the middle, the page's own colour in the corner.
  const shot = await page.locator("#frame").screenshot();
  const [middle, corner] = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/png" }));
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
    c.drawImage(img, 0, 0);
    const at = (x: number, y: number): number[] => [...c.getImageData(Math.round(img.width * x), Math.round(img.height * y), 1, 1).data];
    return [at(0.5, 0.5), at(0.03, 0.05)];
  }, shot.toString("base64"));
  expect(middle![0]! - middle![1]!).toBeGreaterThan(60);
  for (const [i, v] of [0xf4, 0xf1, 0xec].entries()) expect(Math.abs(corner![i]! - v)).toBeLessThan(5);
});

test("nothing is drawn while nothing moves, and what a page changes is drawn without being told", async ({ page }) => {
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s", { quality: 3 }); stage.add(cube); window.cube = cube;`));
  expect(out.errors).toEqual([]);
  await page.waitForTimeout(800);
  const before = await drawnTimes(page);
  await page.waitForTimeout(600);
  expect(await drawnTimes(page)).toBe(before);
  await htmlDoc(page).locator("html").evaluate((el) => void ((el.ownerDocument.defaultView as any).cube.rotation.y = 1));
  await expect.poll(() => drawnTimes(page)).toBeGreaterThan(before);
});

test("slow frames make it draw with less, by itself", async ({ page }) => {
  // The page itself is the slow part here: a test may not depend on how fast the machine draws.
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s"); stage.add(cube); window.first = stage.quality;
stage.onFrame((t) => { cube.rotation.y = t; const until = performance.now() + 110; while (performance.now() < until); });`));
  expect(out.errors).toEqual([]);
  await expect.poll(() => htmlDoc(page).locator("html").evaluate((el) => (el.ownerDocument.defaultView as any).stage.quality - (el.ownerDocument.defaultView as any).first), { timeout: 30_000 }).toBeGreaterThan(1);
  await expectNoErrors(page);
});

test("with Reduce Motion time stands still and a move arrives at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s", { quality: 4, autoRotate: 4 }); stage.add(cube); window.times = [];
stage.onFrame((t, dt) => { cube.rotation.y = t; times.push(t, dt); }); window.ks = []; stage.animate(5, (k) => ks.push(k)).then(() => (window.arrived = true));`));
  expect(out.errors).toEqual([]);
  await page.waitForTimeout(500);
  const seen = await htmlDoc(page).locator("html").evaluate((el) => {
    const w = el.ownerDocument.defaultView as any;
    return { still: w.stage.still, moved: w.times.some((t: number) => t !== 0), called: w.times.length > 0, ks: w.ks, arrived: w.arrived, drawn: w.stage.renderer.info.render.frame };
  });
  expect(seen).toMatchObject({ still: true, moved: false, called: true, ks: [1], arrived: true });
  await page.waitForTimeout(400);
  expect(await drawnTimes(page)).toBe(seen.drawn);
});

test("without WebGL there is a sentence, and the page's own code goes on", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (real as any).call(this, kind, ...rest);
    } as any;
  });
  await open(page);
  const out = await load(page, html(`${CUBE} const stage = createStage("#s", { bloom: .5 }); stage.add(cube).focus(cube).view({ camera: [2, 2, 2] }); stage.onFrame((t) => (cube.rotation.y = t));
document.querySelector("#b").onclick = () => { stage.exposure = 2; stage.dispose(); document.querySelector("#b").textContent = "done"; };`, `<div id="s" style="height:60vh"></div><button id="b">go</button>`));
  expect(out.errors).toEqual([]);
  expect(out.rendered).toBeTruthy();
  await expect(htmlDoc(page).locator("[data-stage-message]")).toHaveText(/cannot show 3D here/);
  await htmlDoc(page).locator("#b").click();
  await expect(htmlDoc(page).locator("#b")).toHaveText("done");
  await expect(htmlDoc(page).locator("[data-stage-message]")).toHaveCount(0);
  await expectNoErrors(page);
});

test("scroll: the stage stays while the page goes past it, and the frames follow the scroll both ways", async ({ page }) => {
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s", { quality: 4 }); stage.add(cube); window.seen = [];
stage.scroll({ track: "#t", frames: [{ at: 0, camera: [0, 1, 6], open: 0 }, { at: .5, camera: [6, 1, 0], open: 1 }, { at: 1, camera: [0, 4, 6], open: 0 }], onProgress: (p, v) => { window.now = { p, open: v.open, x: stage.camera.position.x }; } });`,
  `<main id="t"><div id="s"></div><section style="height:100vh">one</section><section style="height:100vh">two</section><section style="height:100vh">three</section></main><p id="after" style="height:50vh">after</p>`));
  expect(out.errors).toEqual([]);
  const at = (share: number): Promise<any> =>
    htmlDoc(page).locator("html").evaluate(async (el, share) => {
      const w = el.ownerDocument.defaultView as any, t = el.querySelector<HTMLElement>("#t")!;
      w.scrollTo(0, (t.offsetHeight - w.innerHeight) * share);
      for (let i = 0; i < 200 && (Math.abs((w.now?.p ?? -1) - share) > 0.004); i++) await new Promise((r) => setTimeout(r, 50));
      return { ...w.now, top: el.querySelector("#s")!.getBoundingClientRect().top };
    }, share);
  const start = await at(0), half = await at(0.5), end = await at(1), back = await at(0.5);
  expect(start.p).toBeLessThan(0.01);
  expect(half.open).toBeGreaterThan(0.98);
  expect(half.x).toBeGreaterThan(5.8);
  expect(end.open).toBeLessThan(0.02);
  expect(back.open).toBeGreaterThan(0.98);
  for (const s of [start, half, end]) expect(Math.abs(s.top)).toBeLessThan(1);
});

test("a page that moves the camera itself is left to it, as with three alone", async ({ page }) => {
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s", { quality: 4 }); stage.add(cube); stage.camera.position.set(0, 4, 8); window.cube = cube;`));
  expect(out.errors).toEqual([]);
  const read = (): Promise<{ at: number[]; onCube: number }> =>
    htmlDoc(page).locator("html").evaluate((el) => {
      const { stage, cube } = el.ownerDocument.defaultView as any;
      const to = cube.position.clone().sub(stage.camera.position).normalize();
      // To the hundredth. `+ 0` because a rounded -1e-19 is minus zero, which toEqual does not take for zero.
      return { at: stage.camera.position.toArray().map((v: number) => Math.round(v * 100) / 100 + 0), onCube: to.dot(stage.camera.getWorldDirection(to.clone())) };
    });
  let seen = await read();
  expect(seen.at).toEqual([0, 4, 8]);
  expect(seen.onCube).toBeGreaterThan(0.999);
  // Every frame, looking past the cube: neither the place nor the direction is taken back.
  await htmlDoc(page).locator("html").evaluate((el) => {
    const { stage } = el.ownerDocument.defaultView as any;
    stage.onFrame((t: number) => { stage.camera.position.set(6, 2 + Math.min(t, 0.5), 0); stage.camera.lookAt(0, 5, 0); });
  });
  await expect.poll(async () => (await read()).at).toEqual([6, 2.5, 0]);
  seen = await read();
  expect(seen.onCube).toBeLessThan(0.9);
});

test("thousands of copies are a handful of draws, and what is under the pointer can be found", async ({ page }) => {
  const out = await load(page, html(`window.stage = createStage("#s", { quality: 4, camera: [0, 9, 9], target: [0, 0, 0], ground: false });
window.field = copies(shapes.box(.18, .18, .18, .02), materials.plastic(), 5000, (c, i) => { c.position.set((i % 100 - 50) * .2, 0, (Math.floor(i / 100) - 25) * .2); c.color.setHSL(i / 5000, .7, .5); });
stage.add(field);`));
  expect(out.errors).toEqual([]);
  const seen = await htmlDoc(page).locator("html").evaluate((el) => {
    const w = el.ownerDocument.defaultView as any, r = el.querySelector("#s")!.getBoundingClientRect();
    const hit = w.stage.pick({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    return { count: w.field.count, children: w.stage.scene.children.length, copy: hit?.instanceId };
  });
  expect(seen.count).toBe(5000);
  expect(seen.children).toBeLessThan(6);
  expect(seen.copy).toBeGreaterThan(2000);
  expect(seen.copy).toBeLessThan(3000);
});

test("the graphics chip taken away and given back: the picture comes back", async ({ page }) => {
  const out = await load(page, html(`${CUBE} window.stage = createStage("#s", { quality: 4 }); stage.add(cube); window.cube = cube;`));
  expect(out.errors).toEqual([]);
  const after = await htmlDoc(page).locator("html").evaluate(async (el) => {
    const w = el.ownerDocument.defaultView as any, gl = w.stage.renderer.getContext(), x = gl.getExtension("WEBGL_lose_context");
    x.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    const lost = gl.isContextLost();
    x.restoreContext();
    await new Promise((r) => setTimeout(r, 200));
    const before = w.stage.renderer.info.render.frame;
    w.cube.rotation.y = 1;
    for (let i = 0; i < 100 && w.stage.renderer.info.render.frame === before; i++) await new Promise((r) => setTimeout(r, 50));
    return { lost, back: !gl.isContextLost(), drew: w.stage.renderer.info.render.frame > before };
  });
  expect(after).toEqual({ lost: true, back: true, drew: true });
  await expectNoErrors(page);
});

test("react: made in an effect, gone with the component, whether or not it says dispose", async ({ page }) => {
  const content = `import { useEffect, useRef, useState } from "react";
import { createStage, materials, shapes, THREE } from "stage3d";

function Scene({ tidy }: { tidy: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stage = createStage(el.current, { quality: 4, label: "A red cube" });
    stage.add(new THREE.Mesh(shapes.box(1, 1, 1, 0.1), materials.metal({ color: "copper" })));
    ((window as any).stages ??= []).push(stage);
    return tidy ? () => stage.dispose() : undefined;
  }, []);
  return <div ref={el} style={{ height: 300 }} />;
}
export default function App() {
  const [n, setN] = useState(0);
  return (<main>{n < 2 && <Scene key={n} tidy={n === 0} />}<button onClick={() => setN(n + 1)}>next {n}</button></main>);
}
`;
  const out = await load(page, { type: "react", content });
  expect(out.errors).toEqual([]);
  await expect(viewer(page).locator("canvas")).toHaveCount(1);
  await expect(viewer(page).locator("[aria-label='A red cube']")).toBeVisible();
  const gone = (i: number): Promise<boolean> => viewer(page).locator("html").evaluate((el, i) => (el.ownerDocument.defaultView as any).stages[i].renderer.getContext().isContextLost(), i);
  expect(await gone(0)).toBe(false);
  await viewer(page).locator("button").click();
  await expect.poll(() => gone(0)).toBe(true);
  // The second one never says dispose: out of the page is enough.
  await expect.poll(() => viewer(page).locator("html").evaluate((el) => (el.ownerDocument.defaultView as any).stages.length)).toBe(2);
  await page.waitForTimeout(500);
  await viewer(page).locator("button").click();
  await expect(viewer(page).locator("canvas")).toHaveCount(0);
  await expect.poll(() => gone(1), { timeout: 10_000 }).toBe(true);
  await expectNoErrors(page);
});

test("mistakes are said in words a model can act on", async ({ page }) => {
  const nowhere = await load(page, html(`createStage("#nowhere");`));
  expect(nowhere.errors[0]?.message).toMatch(/createStage needs an element of the page, and got "#nowhere"/);
  const wrong = await load(page, { type: "react", content: `import { createScene } from "stage3d";\nexport default () => <p>{String(createScene)}</p>;` });
  expect(wrong.errors[0]).toMatchObject({ kind: "import", line: 1 });
  expect(wrong.errors[0]?.message).toContain('"stage3d" has no export named "createScene"');
});
