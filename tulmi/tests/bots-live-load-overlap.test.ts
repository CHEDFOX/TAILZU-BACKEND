/**
 * A screen's live reads and its own `load` run at the same time (experience/bots/index.ts buildBotsScreen), and the screen drawn
 * is the one the old one-after-the-other order drew. A `load` that reads ctx.live says so (`usesLive`) and still waits.
 */
import { describe, expect, it } from "vitest";
import { BOTS_SCREENS, buildBotsScreen, type BotsTiming } from "../src/experience/bots/index.js";
import { loadLive, type BotsDeps } from "../src/experience/bots/live.js";
import { fakeDeps, ctxFor, FIXED_NOW } from "../src/experience/bots/fixtures.js";
import type { BotsCtx } from "../src/experience/bots/kit.js";

const REQ = { client: "phone" as const, can: new Set(["BotsKit"]), desk: { pages: false, notes: false }, tzOffsetMinutes: 330, spaces: true, files: true };
const USER = { id: "00000000-0000-4000-8000-00000000aaaa", name: "Aanya" };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

/** The order it was drawn in before (the live reads, then the load, then the builder): the same function with the screen marked usesLive. */
async function serialReference(screenId: string, params: Record<string, string>, deps: BotsDeps) {
  const def = BOTS_SCREENS.get(screenId)!;
  const was = def.usesLive;
  def.usesLive = true;
  try {
    return await buildBotsScreen({ screenId, ...REQ, user: USER, params }, deps);
  } finally {
    if (was === undefined) delete def.usesLive; else def.usesLive = was;
  }
}

/** Deps whose reads all wait for `gate`, noting what has started. */
function gatedDeps(api: Record<string, unknown>, started: string[], gate: Promise<void>): BotsDeps {
  const base = fakeDeps({ api });
  const hold = <T>(name: string, f: () => Promise<T>) => async (): Promise<T> => { started.push(name); await gate; return f(); };
  return {
    ...base,
    bots: hold("live:bots", base.bots), jobs: hold("live:jobs", base.jobs), tasks: hold("live:tasks", base.tasks),
    api: (async (method: string, path: string, body?: unknown) => { started.push(`load:${path}`); await gate; return base.api(method as "GET", path, body); }) as BotsDeps["api"],
  };
}

describe("buildBotsScreen overlaps the live reads with the screen's load", () => {
  it("starts both before either finishes, and draws the same screen", async () => {
    const path = `/v1/botsapp/activities?tz=${REQ.tzOffsetMinutes}`;
    const api = { [`GET ${path}`]: { needs: [], doing: [], coming: [], earlier: [], missing: [] } };
    const started: string[] = [];
    const g = deferred<void>();
    const timing: BotsTiming = {};
    const p = buildBotsScreen({ screenId: "bots.activities", ...REQ, user: USER }, gatedDeps(api, started, g.promise), timing);
    await tick();
    expect(started).toContain("live:bots");
    expect(started).toContain(`load:${path}`); // the load began while every live read was still waiting
    g.resolve();
    const built = await p;
    expect(built).toEqual(await serialReference("bots.activities", {}, fakeDeps({ api })));
    expect(timing.overlapped).toBe(true);
    expect(timing.live).toBeGreaterThanOrEqual(0);
    expect(timing.load).toBeGreaterThanOrEqual(0);
    expect(timing.build).toBeGreaterThanOrEqual(0);
  });

  it("a screen that reads ctx.live in its load still waits for the live reads", async () => {
    expect(BOTS_SCREENS.get("bots.plan")?.usesLive).toBe(true);
    const started: string[] = [];
    const g = deferred<void>();
    const timing: BotsTiming = {};
    const p = buildBotsScreen({ screenId: "bots.plan", ...REQ, user: USER, params: { day: "2030-01-01" } }, gatedDeps({}, started, g.promise), timing);
    await tick();
    expect(started.some((s) => s.startsWith("load:"))).toBe(false);
    g.resolve();
    await p;
    expect(timing.overlapped).toBe(false);
    expect(started.some((s) => s.startsWith("load:"))).toBe(true);
  });

  it("Talk read down names the chosen bot from the live bots, as before", async () => {
    // The chat read fails (no answer for it): the head still says who you were talking to, by the live list's own name.
    const started: string[] = [];
    const g = deferred<void>();
    const params = { in: "plan" };
    const p = buildBotsScreen({ screenId: "bots.talk", ...REQ, user: USER, params }, gatedDeps({}, started, g.promise));
    await tick();
    expect(started).toContain("live:bots");
    expect(started.some((s) => s.startsWith("load:"))).toBe(true);
    g.resolve();
    const built = await p;
    expect(built).toEqual(await serialReference("bots.talk", params, fakeDeps()));
  });

  it("a failed live read still draws the screen without it, and one that throws still throws", async () => {
    const base = fakeDeps({ api: { [`GET /v1/botsapp/activities?tz=330`]: { needs: [], doing: [], coming: [], earlier: [], missing: [] } } });
    const bad: BotsDeps = { ...base, now: () => { throw new Error("clock"); } };
    await expect(buildBotsScreen({ screenId: "bots.activities", ...REQ, user: USER }, bad)).rejects.toThrow("clock");
    const failing: BotsDeps = { ...base, bots: () => Promise.reject(new Error("x")) };
    const s = await buildBotsScreen({ screenId: "bots.activities", ...REQ, user: USER }, failing);
    expect(s.screenId).toBe("bots.activities");
  });

  it("a load that reads ctx.live too early (even one that catches the throw) runs again after the live reads, never drawn without it", async () => {
    const def = BOTS_SCREENS.get("bots.activities")!;
    const was = def.load!;
    let runs = 0;
    // Stands in for a screen someone forgot to mark usesLive: it swallows the early read's throw and would have answered nothing.
    def.load = (async (ctx: BotsCtx, deps: BotsDeps) => {
      runs++;
      let now: number | undefined;
      try { now = ctx.live.now; } catch { now = undefined; }
      return now === undefined ? undefined : was(ctx, deps);
    }) as typeof def.load;
    try {
      const api = { [`GET /v1/botsapp/activities?tz=330`]: { needs: [], doing: [], coming: [], earlier: [], missing: [] } };
      const timing: BotsTiming = {};
      const built = await buildBotsScreen({ screenId: "bots.activities", ...REQ, user: USER }, fakeDeps({ api }), timing);
      def.load = was;
      expect(runs).toBe(2);
      expect(timing.rerun).toBe(true);
      expect(built).toEqual(await serialReference("bots.activities", {}, fakeDeps({ api })));
    } finally {
      def.load = was;
    }
  });

  it("no load that runs beside the live reads touches ctx.live (a screen that does is marked usesLive)", async () => {
    const touched: string[] = [];
    for (const [id, def] of BOTS_SCREENS) {
      if (!def.load || def.usesLive) continue;
      for (const [apiMode, params] of [["reject", {}], ["list", { id: "x", in: "plan", day: "2030-01-01", q: "a", kind: "task" }]] as const) {
        {
          const base = ctxFor(id, "phone");
          const ctx = { ...base, params } as BotsCtx;
          delete (ctx as { live?: unknown }).live;
          Object.defineProperty(ctx, "live", { enumerable: false, get: () => { touched.push(id); return base.live; } });
          if (id === "bots.talk") ctx.liveLater = Promise.resolve(base.live); // Talk waits for it, by design
          const deps = fakeDeps({ now: FIXED_NOW });
          const answer = apiMode === "empty" ? {} : apiMode === "list" ? { turns: [], jobs: [], items: [], rows: [] } : undefined;
          const probe: BotsDeps = { ...deps, api: (async () => { if (answer === undefined) throw Object.assign(new Error("404"), { status: 404 }); return answer; }) as BotsDeps["api"] };
          await def.load(ctx, probe).catch(() => undefined);
        }
      }
    }
    expect([...new Set(touched)]).toEqual([]);
  }, 120_000);
});
