import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { liveHostHtml } from "../../tulmi/src/artifacts/livehost.js";
import { boxGlb } from "./glb";

// The page the apps open (tulmi/src/artifacts/livehost.ts) in front of the real viewer, as the origin the viewer is set up for, with its 3D model at another address, as in the apps.
const VIEWER = "http://127.0.0.1:8799/";
const APP = 8801, FILES = 8805;
const AT = `http://127.0.0.1:${FILES}/v1/artifacts/files/a/`;
// The box, heavier than the 2 MB a page itself may weigh: what comes after a binary glTF's own length is not read.
const glb = Buffer.concat([Buffer.from(boxGlb(), "base64"), Buffer.alloc(11 * 1024 * 1024)]);

let html = "";
const servers: Server[] = [];
const serve = (port: number, on: Parameters<typeof createServer>[1]) => new Promise<void>((ok) => { const s = createServer(on as never); servers.push(s); s.listen(port, "127.0.0.1", () => ok()); });
test.beforeAll(async () => {
  await serve(APP, (_q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(html); });
  await serve(FILES, (q, r) => { r.setHeader("access-control-allow-origin", "*"); if (q.url?.includes("box.glb")) { r.setHeader("content-type", "model/gltf-binary"); r.end(glb); } else { r.statusCode = 404; r.end(); } });
});
test.afterAll(async () => { await Promise.all(servers.map((s) => new Promise((r) => s.close(() => r(undefined))))); });

test("a page with an 11 MB model opens in the app's own page, which stays small and reaches only its files", async ({ page }) => {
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
