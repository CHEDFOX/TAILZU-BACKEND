import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { liveHostHtml } from "../../tulmi/src/artifacts/livehost.js";
import { boxGlb } from "./glb";

// The page the apps open (tulmi/src/artifacts/livehost.ts) in front of the real viewer, as the origin the viewer is set up for, with its 3D model at another address, as in the apps.
const VIEWER = "http://127.0.0.1:8799/";
const APP = 8801, FILES = 8805;
const AT = `http://127.0.0.1:${FILES}/v1/artifacts/files/a/`;
// The box, as heavy as a model of ours may be (cinema/scene/script.ts GLB_MAX_BYTES), where a page itself may weigh 2 MB: what comes after a binary
// glTF's own length is not read.
const glb = Buffer.concat([Buffer.from(boxGlb(), "base64"), Buffer.alloc(31 * 1024 * 1024)]);

// Five minutes of a quiet sound, and a picture as heavy as a photo: what comes after a PNG's end is not read.
const wav = Buffer.alloc(30 * 1024 * 1024);
wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(44_100, 24); wav.writeUInt32LE(88_200, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
const png = Buffer.concat([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), Buffer.alloc(3 * 1024 * 1024)]);
const sent: Record<string, [string, Buffer]> = { "box.glb": ["model/gltf-binary", glb], "song.wav": ["audio/wav", wav], "big.png": ["image/png", png] };

let html = "";
const servers: Server[] = [];
const serve = (port: number, on: Parameters<typeof createServer>[1]) => new Promise<void>((ok) => { const s = createServer(on as never); servers.push(s); s.listen(port, "127.0.0.1", () => ok()); });
test.beforeAll(async () => {
  await serve(APP, (_q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(html); });
  await serve(FILES, (q, r) => { r.setHeader("access-control-allow-origin", "*"); const f = sent[new URL(q.url!, "http://x").pathname.split("/").pop()!]; if (f) { r.setHeader("content-type", f[0]); r.end(f[1]); } else { r.statusCode = 404; r.end(); } });
});
test.afterAll(async () => { await Promise.all(servers.map((s) => new Promise((r) => s.close(() => r(undefined))))); });

test("a page with a 31 MB model opens in the app's own page, which stays small and reaches only its files", async ({ page }) => {
  html = liveHostHtml({
    viewerUrl: VIEWER, artifact: { id: "a1", version: 1, type: "html", title: "Lamp", content: '<body style="margin:0"><x0-model id="m" src="asset:box.glb" alt="A box"></x0-model><script>document.title="x"</script></body>' },
    files: [{ name: "box.glb", mime: "model/gltf-binary", url: `${AT}box.glb?sig=1` }, { name: "gone.png", mime: "image/png", url: `${AT}gone.png?sig=1` }],
  });
  expect(html.length).toBeLessThan(20_000);
  await page.addInitScript(() => { const w = window as any; if (w.top === w) { w.up = []; w.ReactNativeWebView = { postMessage: (s: string) => w.up.push(JSON.parse(s)) }; } });
  const t = Date.now();
  await page.goto(`http://127.0.0.1:${APP}/`);
  const m = page.frameLocator("#v").frameLocator("iframe").locator("#m");
  await expect(m).toHaveAttribute("data-state", "drawn", { timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => (window as any).up.map((u: { t: string }) => u.t))).toEqual(["ready"]);
  expect(Date.now() - t).toBeLessThan(15_000);
  // The app's page may fetch its files and nothing else.
  expect(await page.evaluate(() => fetch("http://127.0.0.1:8805/v1/other").then(() => "reached", () => "refused"))).toBe("refused");
});

test("a heavy sound and a heavy picture are there wherever the page names them, and nothing is said to be broken", async ({ page }) => {
  html = liveHostHtml({
    viewerUrl: VIEWER, artifact: { id: "a2", version: 1, type: "html", title: "Song", content: '<style>#b{width:9px;height:9px;background:url(asset:big.png)}</style><img id="i" src="asset:big.png"><div id="b"></div><audio id="s"><source src="asset:song.wav"></audio><p id="o"></p><script>const a = new Audio("asset:song.wav"); a.onloadedmetadata = () => { document.getElementById("o").textContent = Math.round(a.duration) + " s"; };</script>' },
    files: [{ name: "song.wav", mime: "audio/wav", url: `${AT}song.wav?sig=1` }, { name: "big.png", mime: "image/png", url: `${AT}big.png?sig=1` }],
  });
  await page.addInitScript(() => { const w = window as any; if (w.top === w) { w.up = []; w.ReactNativeWebView = { postMessage: (s: string) => w.up.push(JSON.parse(s)) }; } });
  await page.goto(`http://127.0.0.1:${APP}/`);
  const f = page.frameLocator("#v").frameLocator("iframe");
  await expect(f.locator("#o")).toHaveText("357 s", { timeout: 15_000 });
  await expect.poll(() => f.locator("#s").evaluate((el: HTMLAudioElement) => Math.round(el.duration))).toBe(357);
  await expect.poll(() => f.locator("#i").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  expect(await f.locator("#b").evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(/^url\("blob:/);
  await expect.poll(() => page.evaluate(() => (window as any).up.map((u: { t: string }) => u.t))).toEqual(["ready"]);
});
