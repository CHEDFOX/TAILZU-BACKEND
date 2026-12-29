/** Whether the components take each language (docs/localize.md): in a real Chrome where there is one, through Cloudflare's call, and as findings. */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
const { fitBrief, fitLines, fitSource, misfits, placesOf, readFit, wordsFor } = await import("../src/code/localize/fit.js");
const { BrowserEngine } = await import("../src/web/browser/index.js");
const { findChrome } = await import("../src/web/browser/chrome.js");
const { cloudflareRenderer } = await import("../src/web/browser/cloudflare.js");
type Pair = import("../src/code/localize/fit.js").Pair;
type Misfit = import("../src/code/localize/fit.js").Misfit;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const pair = (key: string, source: string, de: string): Pair => ({ key, source, to: { de, ar: "نص" } });
const PAIRS = [
  pair("title", "Settings", "Einstellungen"), pair("pay", "Pay now", "Jetzt kostenpflichtig bestellen"), pair("ship", "Delivery", "Lieferungsbedingungen"), pair("hello", "Hello, {{name}}", "Hallo, {{name}}"),
  pair("orders", "Orders", "Bestellungsübersicht"), pair("find", "Search", "Alles hier durchsuchen"), pair("terms", "Terms", "Allgemeine Geschäftsbedingungen und noch sehr viel mehr Text, der nicht umbricht"), pair("rich", "Read <b>this</b>", "Lies <b>das</b>"), pair("any", "{{x}}", "{{x}}"),
];
const HTML = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"></head><body style="font:16px sans-serif;margin:8px"><h1>Settings</h1>
<button id="stiff" style="width:70px;white-space:nowrap">Pay now</button> <button id="gives" style="min-width:70px;max-width:100%">Pay now</button>
<div id="cut" style="width:90px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Delivery</div><p>Hello, <!-- -->Sam</p>
<nav style="display:flex"><a id="tab" style="width:80px;white-space:nowrap">Orders</a><a style="width:80px">Help</a></nav>
<input id="find" style="width:80px" placeholder="Search"><div id="wide" style="white-space:nowrap">Terms</div></body></html>`;

describe("in a page", () => {
  it("finds a text of the catalogs with its name in it, and nothing for one that could be anything", () => {
    expect(wordsFor(["Settings", "Hello, Sam", "Help", "Read this"], PAIRS, "de")).toEqual([{ key: "title", from: "Settings", to: "Einstellungen" }, { key: "hello", from: "Hello, Sam", to: "Hallo, Sam" }]);
    expect(wordsFor(["Settings"], PAIRS, "fr")).toEqual([]);
  });
  const chromePath = findChrome({ chromePath: process.env.CHROME_PATH });
  describe.skipIf(!chromePath)("a real one", () => {
    let server: http.Server; let engine: InstanceType<typeof BrowserEngine>; let url = "";
    beforeAll(async () => {
      server = http.createServer((_q, s) => { s.setHeader("content-type", "text/html; charset=utf-8"); s.end(HTML); });
      await new Promise<void>((r) => { server.listen(0, "127.0.0.1", r); });
      const { port } = server.address() as AddressInfo;
      url = `http://127.0.0.1:${port}/`;
      engine = new BrowserEngine({ chromePath: chromePath!, guard: { allow: (h, p) => h === "127.0.0.1" && p === port, resolve: () => [] } });
    });
    afterAll(async () => { await engine?.close(); await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }); });
    it("names each component that cannot hold the words, and none that can", async () => {
      const viewport = { width: 360, height: 780, mobile: true };
      const texts = readFit(await engine.render(url, { viewport, blockResources: false, script: fitSource({}) }))!.texts!;
      expect(texts).toEqual(["Settings", "Pay now", "Delivery", "Hello, Sam", "Orders", "Help", "Search", "Terms"]);
      const words = new Map(["de", "ar"].map((t) => [t, wordsFor(texts, PAIRS, t)]));
      const m = readFit(await engine.render(url, { viewport, blockResources: false, script: fitSource({ languages: [...words].map(([tag, w]) => ({ tag, words: w })), leave: "de" }) }))!;
      const found = misfits("/", m, words);
      expect(found.filter((f) => f.tag === "ar")).toEqual([]);
      expect(found.map((f) => `${f.at} ${f.kind}`)).toEqual(["button#stiff spill", "div#cut cut", "a#tab spill", "input#find cut", "div#wide spill", "page sideways"]);
    });
  });
});

describe("through Cloudflare", () => {
  it("runs the script at /snapshot and reads its answer and the picture from the page it left", async () => {
    const seen: Array<{ url: string; body: Record<string, any> }> = [];
    const answer = { width: 360, texts: ["Settings", "a < b"] };
    const render = cloudflareRenderer({ accountId: "a", apiToken: "t", fetchFn: async (u, init) => {
      seen.push({ url: u, body: JSON.parse(String(init.body)) });
      return Response.json({ success: true, result: { content: `<html><body>x<script id="x0-fit" type="application/json">${JSON.stringify(answer).replace(/</g, "\\u003c")}</script></body></html>`, screenshot: Buffer.from("png").toString("base64") }, meta: { finalUrl: "https://app.example/" } });
    } });
    const got = await render("https://app.example/", { viewport: { width: 360, height: 780, mobile: true }, blockResources: false, script: "1+1" });
    expect(readFit(got)).toEqual(answer);
    expect(Buffer.from(got.png!).toString()).toBe("png");
    expect(seen[0]!.url).toContain("/browser-run/snapshot?");
    expect(seen[0]!.body).toMatchObject({ addScriptTag: [{ content: "1+1" }], formats: ["content", "screenshot"], viewport: { width: 360, height: 780, isMobile: true } });
    expect(seen[0]!.body.rejectResourceTypes).toBeUndefined();
  });
  it("a page that did not answer is no measurement", () => {
    for (const x of [{}, { html: "<p>x</p>" }, { value: { width: 0, trouble: "x" } }, { html: '<script id="x0-fit">{</script>' }]) expect(readFit(x)).toBeNull();
  });
});

describe("what is said of it", () => {
  const one = (o: Partial<Misfit>): Misfit => ({ tag: "de", page: "/", width: 360, kind: "spill", at: "button.pay", key: "pay", from: "Pay now", to: "Jetzt bestellen", px: 12, ...o });
  it("a place is one finding however many languages and widths it fails in, and the brief asks for room, not for a smaller font", () => {
    const found = [one({}), one({ tag: "ru", px: 30, to: "Оплатить сейчас" }), one({ width: 1280 }), one({ kind: "sideways", at: "page", key: "", px: 40 })];
    expect(placesOf(found)).toHaveLength(2);
    const brief = fitBrief(found, 1, 2);
    expect(brief).toContain('/, 360 and 1280px wide, in German, Russian: button.pay (pay, "Pay now"): "Оплатить сейчас" sticks 30px out of it');
    expect(brief).toContain("Never a smaller font");
    expect(fitBrief([], 1, 2)).toBe("");
  });
  it("words that break onto a second line count on a button and not in a paragraph", () => {
    const row = { cutX: 0, cutY: 0, spill: 0, hit: 0, lines: 2, was: 1, at: "x", chars: 9, from: "Pay now" };
    const words = new Map([["de", [{ key: "pay", from: "Pay now", to: "Jetzt" }]]]);
    const kinds = (control: boolean) => misfits("/", { width: 360, languages: { de: { side: 0, rows: [{ ...row, control }] } } }, words).map((m) => m.kind);
    expect(kinds(true)).toEqual(["lines"]);
    expect(kinds(false)).toEqual([]);
  });
  it("the report says what was looked at, what was mended and what was not looked at", () => {
    const f = { pages: ["/"], languages: ["de"], first: 3, left: [] as Misfit[], unread: ["/me (no words)"] };
    expect(fitLines(f)).toEqual(["Each language's words (German) were put into the running app and measured on a phone and a computer: /. 3 places did not fit and were fixed.", "Not looked at: /me (no words)."]);
    expect(fitLines({ ...f, left: [one({})] })[0]).toContain("1 place does not fit yet (3 at first):");
    expect(fitLines({ ...f, pages: [] })).toEqual(["How the components take each language was not measured in the running app: /me (no words)"]);
  });
});
