/**
 * A 3D BUILD GOES ON FROM WHERE IT GOT TO (src/cinema/scene/progress.ts, service.ts): starting over costs a dozen model calls and as many renders.
 *
 *   - a model that stops answering costs the call it failed on: the plan and the finished props are never asked for again
 *   - a server that went away is not the end of a build: another takes it up, once, and one still at work is left alone
 *   - the same words for one that failed are the same build going on; new words are a new version
 *   - a real render that fails is tried again alone; twice, and the scene is put right first
 */
import { describe, expect, it } from "vitest";

const { SceneService, QUIET_MS } = await import("../src/cinema/scene/service.js");
const { MemorySceneStore } = await import("../src/cinema/scene/store.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { readProgress } = await import("../src/cinema/scene/progress.js");
import type { Render, RenderJob } from "../src/cinema/scene/ports.js";
import type { SceneRecord } from "../src/cinema/scene/store.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const PROPS = ["chair", "table", "lamp"];
const LAID = {
  look: { engine: "cycles", samples: 64, width: 1280, height: 960, sky: "studio" }, camera: { at: [3, -3, 1.6], to: [0, 0, 0.4], lens: 85 },
  lights: [{ kind: "key", power: 300 }], materials: { shell: { colour: "#1b1b1b", roughness: 0.4 } },
  objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 10, material: "shell" }, ...PROPS.map((p, i) => ({ id: `the-${p}`, prop: p, at: [i, 0, 0] }))],
};

/** One bucket and one table, and as many servers as a test wants. `down`: the purposes that get no answer. */
function world() {
  const store = new MemorySceneStore(), blobs = new MemoryBlobStore(), clock = { at: 1_000_000 };
  const server = (o: { down?: string[]; render?: (job: RenderJob) => ReturnType<Render> | null; ready?: boolean } = {}) => {
    const asked: string[] = [], jobs: RenderJob[] = [], ended: SceneRecord[] = [];
    const call = (async (input: { purpose: string }) => {
      asked.push(input.purpose);
      if (o.down?.includes(input.purpose)) throw new Error("the model did not answer");
      if (input.purpose === "cinema.eye") return { json: { ok: true, issues: [] }, paise: 3, model: "m" };
      if (input.purpose === "cinema.plan") return { json: { weight: "complex", kind: "room", props: PROPS.map((name) => ({ name, what: `a ${name} of oak` })) }, paise: 1, model: "m" };
      if (input.purpose === "cinema.prop") return { json: { object: { id: "it", shape: "cube", at: [0, 0, 0.5], size: 1, material: "oak" }, materials: { oak: { colour: "#885522" } } }, paise: 20, model: "m" };
      if (input.purpose === "cinema.scene.fix") return { json: {}, paise: 4, model: "m" };
      return { json: LAID, paise: 20, model: "m" };
    }) as never;
    const render: Render = async (job) => {
      jobs.push(job);
      const other = o.render?.(job);
      return other ?? { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ...(job.wantGlb ? { glb: Buffer.from("glTF") } : {}), ms: 1, log: "" };
    };
    const s = new SceneService({ store, blobs, render, ready: async () => ({ ok: o.ready !== false, version: "4" }), capPaise: 400, call, treatment: "off", now: () => clock.at, onDone: (r) => { ended.push(r); } });
    const until = async (n = 1): Promise<SceneRecord> => { while (ended.length < n) await new Promise((r) => setTimeout(r, 2)); return ended[n - 1]!; };
    return { s, asked, jobs, until, of: (p: string) => asked.filter((x) => x === p).length, finals: () => jobs.filter((j) => j.wantGlb).length };
  };
  return { store, blobs, clock, server };
}

describe("one that failed", () => {
  it("goes on with the same words: what was planned and built is not asked for again, and both goes are counted", async () => {
    const w = world(), a = w.server({ down: ["cinema.scene"] });
    const first = await a.s.start(ME, "a small dining room");
    const was = await a.until();
    expect(was).toMatchObject({ status: "failed", why: "model" });
    expect(a.of("cinema.prop")).toBe(3);
    expect(readProgress(await w.blobs.get(was.kept.progress!))).toMatchObject({ plan: { weight: "complex" }, built: false });

    const b = w.server(), again = await b.s.start(ME, "a small dining room", { creation: first.creation });
    expect(again).toEqual(first);
    expect((await w.store.get(ME, first.id))!.status).toBe("working");
    const now = await b.until();
    expect(now).toMatchObject({ id: first.id, status: "done", version: 1 });
    expect([b.of("cinema.plan"), b.of("cinema.prop"), b.of("cinema.scene")]).toEqual([0, 0, 1]);
    expect(now.paise).toBe(was.paise + 23);
    expect(now.kept.progress).toBeUndefined();
    expect(JSON.parse((await w.blobs.get(now.kept.props!))!.toString()).props.map((p: { name: string }) => p.name)).toEqual(PROPS);
  });

  it("is another version when the words are others, and begun once when pressed twice", async () => {
    const w = world(), a = w.server({ down: ["cinema.scene"] });
    const first = await a.s.start(ME, "a small dining room");
    await a.until();
    const b = w.server();
    const [x, y] = await Promise.allSettled([0, 1].map(() => b.s.start(ME, "a small dining room", { creation: first.creation })));
    expect([x!.status, y!.status].sort()).toEqual(["fulfilled", "rejected"]);
    await b.until();
    const c = w.server({ down: ["cinema.scene", "cinema.scene.fix"] });
    expect((await c.s.start(ME, "a small dining room\n\nChange: a round table", { creation: first.creation })).version).toBe(2);
    await c.until();
  });

  it("tries only the real render again; when that fails twice the scene is put right first, told what the renderer said", async () => {
    const w = world(), broken = (job: RenderJob) => (job.wantGlb ? Promise.resolve({ ok: false as const, error: "it stopped with code 9", ms: 1, log: "" }) : null);
    const a = w.server({ render: broken }), first = await a.s.start(ME, "a small dining room");
    expect(await a.until()).toMatchObject({ status: "failed", why: "render" });
    const b = w.server({ render: broken });
    await b.s.start(ME, "a small dining room", { creation: first.creation });
    await b.until();
    expect([b.asked, b.finals(), b.jobs.length]).toEqual([[], 1, 1]);
    const c = w.server();
    await c.s.start(ME, "a small dining room", { creation: first.creation });
    expect(await c.until()).toMatchObject({ id: first.id, status: "done" });
    expect(c.asked[0]).toBe("cinema.scene.fix");
    expect(c.of("cinema.prop")).toBe(0);
  });
});

describe("one whose server went away", () => {
  const hang = (job: RenderJob) => (job.wantGlb ? new Promise<never>(() => undefined) : null);

  it("is taken up by one other server, and only its real render is left to do", async () => {
    const w = world(), a = w.server({ render: hang });
    const first = await a.s.start(ME, "a small dining room");
    while (!a.finals()) await new Promise((r) => setTimeout(r, 2));
    const b = w.server(), c = w.server();
    // Still heard from a moment ago: somebody is on it.
    expect(await b.s.sweep()).toBe(0);
    w.clock.at += QUIET_MS + 1;
    expect((await Promise.all([b.s.sweep(), c.s.sweep()])).sort()).toEqual([0, 1]);
    const on = b.jobs.length || b.asked.length || (await new Promise((r) => setTimeout(r, 20)), b.jobs.length) ? b : c;
    const now = await on.until();
    expect(now).toMatchObject({ id: first.id, status: "done" });
    expect(now.kept.glb).toBeTruthy();
    expect([...b.asked, ...c.asked]).toEqual([]);
    // What it cost is what the first server spent.
    expect(now.paise).toBe(1 + 3 * 23 + 23);
  });

  it("is failed after the third server it loses, and still goes on from there when it is tried again", async () => {
    const w = world(), a = w.server({ render: hang }), first = await a.s.start(ME, "a small dining room");
    while (!a.finals()) await new Promise((r) => setTimeout(r, 2));
    for (let n = 0; n < 3; n++) {
      w.clock.at += QUIET_MS + 1;
      const s = w.server({ render: hang });
      expect(await s.s.sweep()).toBe(1);
      while (!s.finals()) await new Promise((r) => setTimeout(r, 2));
    }
    w.clock.at += QUIET_MS + 1;
    const last = w.server();
    expect(await last.s.sweep()).toBe(1);
    expect(await w.store.get(ME, first.id)).toMatchObject({ status: "failed", error: expect.stringContaining("restarted") });
    await last.s.start(ME, "a small dining room", { creation: first.creation });
    expect(await last.until()).toMatchObject({ id: first.id, status: "done" });
    expect(last.asked).toEqual([]);
  });

  it("reads a damaged file as no head start", () => {
    expect(readProgress(Buffer.from("{"))).toBeNull();
    expect(readProgress(Buffer.from(JSON.stringify({ v: 1, props: [{ name: "x" }] })))).toBeNull();
    expect(readProgress(Buffer.from(JSON.stringify({ v: 1, props: [], built: true, round: 3 })))).toMatchObject({ built: false, round: 0 });
  });
});
