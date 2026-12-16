/**
 * A BOT'S STEPS ON A SITE, DONE UNSEEN (src/bots/blueprint/actRun.ts): in stretches, the way the phone runs them, in a real
 * Chromium against a seller's pages made of fixtures, a fresh tab for every stretch. Every button reports its presses, so what
 * was pressed, and how often, is counted.
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";

const R = await import("../src/bots/blueprint/actRun.js");
const { PHONE_SCRIPT_MAX } = await import("../src/sites/history/work.js");
type SiteAct = import("../src/bots/blueprint/siteAct.js").SiteAct;
type ActRun = import("../src/bots/blueprint/actRun.js").ActRun;

function playwright(): { chromium: { launch(o?: unknown): Promise<any> } } | null {
  try { return createRequire(import.meta.url)("playwright"); } catch { return null; }
}

const ORIGIN = "https://www.sellerfixture.in";
const STEPS: SiteAct["steps"] = [
  { do: "open", target: `${ORIGIN}/listings` },
  { do: "click", target: "Edit Rice" },
  { do: "type", target: "Stock", value: "12" },
  { do: "click", target: "Save" },
];
const ACT = { id: "act-1", site: "sellerfixture.in", steps: STEPS };

describe("a run, on the server", () => {
  const run = (): ActRun => new R.ActRuns().start("u", ACT);
  const said = (x: Record<string, unknown>) => R.cleanActWork({ url: `${ORIGIN}/listings`, out: "", n: 1, ...x }, "sellerfixture.in")!;

  it("starts at the steps' first page, and a report off the site is no report", () => {
    expect(run()).toMatchObject({ state: "running", n: 0, total: 4, url: `${ORIGIN}/listings` });
    expect(R.cleanActWork({ url: "https://evil.example/x", n: 3 }, "sellerfixture.in")).toBeUndefined();
  });

  it("goes on while steps are done, is done at the last, and is stuck after a while with none done", () => {
    expect(R.afterActStretch(run(), said({ n: 2 }))).toMatchObject({ state: "running", n: 2, still: 0 });
    expect(R.afterActStretch(run(), said({ n: 4, out: "done" })).state).toBe("done");
    let r = run();
    for (let i = 0; i < 4; i++) r = R.afterActStretch(r, said({ n: 0 }));
    expect(r.state).toBe("stuck");
  });

  it("a sign-in keeps the page it was on, to carry on from", () => {
    const r = R.afterActStretch({ ...run(), url: `${ORIGIN}/edit` }, said({ url: `${ORIGIN}/login`, out: "signin", n: 2 }));
    expect(r).toMatchObject({ state: "signin", url: `${ORIGIN}/edit`, n: 2 });
  });

  it("a stretch that came back with nothing is tried again, then stuck", () => {
    let r = R.afterActFailure(run());
    expect(r).toMatchObject({ state: "running", tries: 1 });
    for (let i = 0; i < R.ACT_TRIES; i++) r = R.afterActFailure(r);
    expect(r.state).toBe("stuck");
  });

  it("each stretch fits in what a phone takes for one script", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ do: "type" as const, target: `A field with a long label number ${i}`, value: "x".repeat(200) }));
    const js = R.actRead({ id: "0123456789abcdef0123456789abcdef", steps: many }, 3);
    expect(js.length).toBeLessThan(PHONE_SCRIPT_MAX);
    expect(() => new Function(`return ${js}`)).not.toThrow();
  });
});

function pages(o: { signIn?: boolean; noRice?: boolean }): Record<string, string> {
  const head = (t: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title>
<script>function hit(x){ if (window.x0hit) window.x0hit(x); } function go(p){ setTimeout(function(){ location.href = p; }, 60); }</script></head><body>`;
  return {
    "/listings": o.signIn
      ? `${head("Log in | Seller")}<h1>Log in</h1><input type="email"><input type="password"><button>Log in</button></body></html>`
      : `${head("Listings | Seller")}<h1>Your listings</h1>${o.noRice ? "" : `<div><p>Rice 5kg</p><button onclick="hit('edit'); go('/edit')">Edit Rice</button></div>`}<div><p>Dal</p><button onclick="hit('editdal')">Edit Dal</button></div></body></html>`,
    "/edit": `${head("Edit Rice | Seller")}<h1>Edit Rice</h1><label>Stock <input id="s" name="stock" value="3"></label>
<button onclick="hit('save:' + document.getElementById('s').value); go('/listings?saved=1')">Save</button></body></html>`,
  };
}

describe.skipIf(!playwright())("a bot's steps done unseen, in stretches, the way the phone runs them", () => {
  let browser: any;
  beforeAll(async () => { browser = await playwright()!.chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  async function act(o: { signIn?: boolean; noRice?: boolean; noLoad?: (n: number) => boolean } = {}) {
    const hits: string[] = [];
    let run = new R.ActRuns().start("u", ACT);
    let stretches = 0;
    while (run.state === "running" && stretches < 20) {
      stretches++;
      if (o.noLoad?.(stretches)) { run = R.afterActFailure(run); continue; }
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      let got: any;
      try {
        const page = await ctx.newPage();
        await page.exposeFunction("x0hit", (x: string) => { hits.push(x); });
        await page.route(`${ORIGIN}/**`, (route: any) => {
          const html = pages(o), path = new URL(route.request().url()).pathname;
          return route.fulfill({ status: html[path] ? 200 : 404, contentType: "text/html; charset=utf-8", body: html[path] ?? "<h1>Not found</h1>" });
        });
        await page.goto(run.url);
        const js = R.actRead(ACT, run.n, 5_000);
        const end = Date.now() + 24_000;
        await page.waitForTimeout(800);
        while (Date.now() < end) {
          try { got = await page.evaluate(js); } catch { await page.waitForLoadState("load").catch(() => undefined); await page.waitForTimeout(400); continue; }
          if (got && !got.wait) break;
          got = undefined;
          await page.waitForTimeout(700);
        }
      } finally { await ctx.close(); }
      const w = got ? R.cleanActWork(got, "sellerfixture.in") : undefined;
      run = w ? R.afterActStretch(run, w) : R.afterActFailure(run);
    }
    return { run, hits };
  }

  it("every step done once, in order, and it is done: nobody tapped anything", async () => {
    const r = await act();
    expect(r.run).toMatchObject({ state: "done", n: 4 });
    expect(r.hits).toEqual(["edit", "save:12"]);
  }, 180_000);

  it("a page that would not load is tried again, and the steps still go through once", async () => {
    const r = await act({ noLoad: (n) => n === 2 });
    expect(r.run.state).toBe("done");
    expect(r.hits).toEqual(["edit", "save:12"]);
  }, 180_000);

  it("a button that is not there: it keeps looking for a while, then stops, and nothing else is pressed", async () => {
    const r = await act({ noRice: true });
    expect(r.run.state).toBe("stuck");
    expect(r.hits).toEqual([]);
  }, 240_000);

  it("signed out: it says so instead of working on a sign-in page", async () => {
    const r = await act({ signIn: true });
    expect(r.run.state).toBe("signin");
    expect(r.hits).toEqual([]);
  }, 120_000);
});
