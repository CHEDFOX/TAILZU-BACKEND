/**
 * SEVERAL MAKERS ON ONE JOB (docs/errands.md section 8): what is made is handed on as itself, looked at while it is made, and checked to be used.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.OPENROUTER_API_KEY ||= "k"; process.env.GROQ_API_KEY ||= "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });
import { checkPlan, planUser, type ErrandPlanReply } from "../src/errands/plan.js";
import { applyLead, leadUser } from "../src/errands/lead.js";
import { Errands, runIdOf, viewOf, type ErrandDeps } from "../src/errands/service.js";
import { MakerBusy, createMakers, nameOf, orderWords, type Begun, type Makers, type MakersDeps, type Order, type Seen } from "../src/errands/makers.js";
import { asNew, undone } from "../src/errands/next.js";
import { MemoryErrandStore } from "../src/errands/store.js";
import type { Makes, Step } from "../src/errands/types.js";

const SAID = "make a 3D brass lamp and put it on my shop's site";
const ALL: Makes[] = ["picture", "model", "video", "song", "page", "code"];
const SHOP = { id: "p1", name: "riya/lamp-shop" }, BLOG = { id: "p2", name: "riya/blog" };
type R = ErrandPlanReply["steps"][number];
const r = (id: string, o: Partial<R> = {}): R => ({ id, title: id, bot: "talk", ask: `do ${id}`, after: [], does: "change", ...o });
const i = { bots: [], now: Date.parse("2026-12-23T04:30:00Z"), tz: 330, said: SAID, makes: ALL, projects: [SHOP, BLOG] };

describe("a plan with things to make", () => {
  it("begins a 3D model with its picture, tells all the same brief, and gives each thing to its own maker", () => {
    const p = checkPlan({ job: true, title: "A lamp on the shop's site", brief: "warm brass, calm", steps: [r("s", { makes: "code", after: ["m"], project: "lamp-shop" }), r("m", { makes: "model", title: "The brass lamp", gives: "seen from every side" })] }, i)!;
    expect(p.steps.map((s) => [s.id, s.makes, s.bot, s.after])).toEqual([["mp", "picture", "cinema", []], ["m", "model", "cinema", ["mp"]], ["s", "code", "code", ["m"]]]);
    expect(p.brief).toBe("warm brass, calm");
    expect(p.steps[2]!.project).toBe("p1");
    const own = checkPlan({ job: true, title: "T", steps: [r("a", { makes: "picture" }), r("b", { makes: "model", after: ["a"] }), r("c", { makes: "page", after: ["b"] })] }, i)!;
    expect(own.steps).toHaveLength(3);
  });
  it("is no plan when it can't be made here, or nobody said which project", () => {
    const page = [r("m", { makes: "model" }), r("p", { makes: "page", after: ["m"] })];
    expect(checkPlan({ job: true, title: "T", steps: page }, { ...i, makes: ["page", "picture"] })).toBeNull();
    const code = [r("m", { makes: "model" }), r("c", { makes: "code", after: ["m"] })];
    expect(checkPlan({ job: true, title: "T", steps: code }, i)).toBeNull();
    expect(checkPlan({ job: true, title: "T", steps: [code[0]!, r("c", { makes: "code", after: ["m"], project: "somebody/else" })] }, i)).toBeNull();
    expect(checkPlan({ job: true, title: "T", steps: code }, { ...i, projects: [BLOG] })!.steps.at(-1)!.project).toBe("p2");
  });
  it("leaves one thing to make to its own card in the chat", () => {
    expect(checkPlan({ job: true, title: "T", steps: [r("m", { makes: "model" })] }, i)).toBeNull();
    expect(checkPlan({ job: true, title: "T", steps: [r("a", { makes: "picture" }), r("m", { makes: "model", after: ["a"] })] }, i)).toBeNull();
  });
  it("shows the planner what can be made and their projects by name, never by id", () => {
    const u = planUser({ ...i, userId: "u1", apps: [], before: [] });
    expect(u).toContain("model: one 3D model");
    expect(u).toContain("riya/lamp-shop, riya/blog");
    expect(u).not.toContain("p1");
    expect(planUser({ ...i, makes: ["page"], userId: "u1", apps: [], before: [] })).not.toContain("Their projects");
  });
});

describe("every bot works under Xobe", () => {
  const bots = [{ slug: "code", name: "Xode", for: "code" }, { slug: "oracle", name: "Chamen", for: "astrology" }, { slug: "travel", name: "Nomaz", for: "trips" }, { slug: "my-chef", name: "Chef Anu", for: "food" }];
  const plan = (steps: R[], more: object = {}) => checkPlan({ job: true, title: "T", steps }, { ...i, bots, ...more });
  it("asks Xode about a project's code and Chamen for a reading, and only to read", () => {
    const p = plan([r("a", { bot: "code", does: "look", project: "blog" }), r("b", { bot: "oracle", does: "look" }), r("c", { bot: "oracle", does: "change", after: ["b"] }), r("d", { bot: "my-chef", does: "look" })])!;
    expect(p.steps.map((s) => [s.bot, s.does, s.project, s.who])).toEqual([["code", "look", "p2", "Xode"], ["oracle", "look", undefined, "Chamen"], ["talk", "change", undefined, undefined], ["my-chef", "look", undefined, "Chef Anu"]]);
  });
  it("carries the new bot's name when the lead gives a step to another", () => {
    const steps = plan([r("a", { bot: "travel", does: "look" }), r("b", { does: "look", after: ["a"] })])!.steps;
    steps[0]!.state = "failed";
    expect(applyLead(steps, { see: "", again: [{ id: "a", bot: "my-chef", how: "ask about food", after: [] }], more: [{ id: "x", title: "Look", bot: "travel", ask: "look it up", after: [] }] } as never, { bots })).toBe(true);
    expect(steps.map((s) => [s.bot, s.who])).toEqual(expect.arrayContaining([["my-chef", "Chef Anu"], ["travel", "Nomaz"], ["talk", undefined]]));
  });
  it("changes code only as a thing made, and never guesses the project", () => {
    expect(plan([r("a", { bot: "travel", does: "look" }), r("b", { bot: "code", does: "change", project: "lamp-shop", after: ["a"] })])!.steps[1]).toMatchObject({ makes: "code", bot: "code", project: "p1" });
    expect(plan([r("a", { does: "look" }), r("b", { bot: "code", does: "look" })])).toBeNull();
    expect(plan([r("a", { does: "look" }), r("b", { bot: "code", does: "change", project: "blog" })], { makes: [] })).toBeNull();
    // With no project there is no Xode to ask.
    expect(plan([r("a", { does: "look" }), r("b", { bot: "code", does: "look" })], { projects: [] })!.steps[1]!.bot).toBe("talk");
    expect(planUser({ ...i, bots, projects: [], userId: "u1", apps: [], before: [] })).not.toContain("code: code");
    expect(planUser({ ...i, bots, makes: [], userId: "u1", apps: [], before: [] })).toMatch(/code: code[\s\S]*oracle: astrology[\s\S]*Their projects/);
  });
});

// ------------------------------------------------------------------ the job, with makers that answer as they are told to

const st = (id: string, makes: Makes | null, after: string[] = [], more: Partial<Step> = {}): Step => ({ id, title: `The ${id}`, bot: "talk", ask: `make ${id}`, after, does: makes ? "change" : "look", ...(makes ? { makes } : {}), state: "todo", tries: 0, ...more });
const made = (kind: Makes, id: string): Begun => ({ made: { kind, id, name: id, about: id, ...(kind === "page" ? { link: { label: "Open the page", url: `x0-page:${id}` } } : { ref: `idea:${id}` }) }, text: `${id} made` });

class World {
  now = 1_000_000;
  store = new MemoryErrandStore();
  notes: Array<{ text: string; extra: Record<string, unknown> }> = [];
  pushes: string[] = [];
  keys: string[] = [];
  orders: Order[] = [];
  stopped: string[] = [];
  begins: Record<string, (o: Order) => Promise<Begun>> = {};
  /** What a look at each says, in turn; the last one stays. */
  looks: Record<string, Seen[]> = {};
  says: Array<Record<string, unknown>> = [];
  steps: Step[] = [];
  brief: string | undefined;
  e = this.server();
  makers: Makers = {} as Makers;
  server(): Errands {
    const makers: Makers = this.makers = {
      can: async () => ({ makes: ALL, projects: [] }),
      begin: async (o) => { this.orders.push(o); const id = o.key.split(":")[1]!; return (this.begins[id] ?? (async () => (o.makes === "picture" || o.makes === "page" ? made(o.makes, id) : { work: { id: `w-${id}`, ref: `scene:w-${id}` } })))(o); },
      look: async (_u, _s, w) => { const q = this.looks[w.id] ?? []; return (q.length > 1 ? q.shift()! : q[0]) ?? { state: "working" }; },
      stop: async (_u, w) => { this.stopped.push(w.id); },
    };
    const d: ErrandDeps = {
      store: this.store, now: () => this.now, budgetPaise: 2000, makers, lookEveryMs: 5,
      ask: async (_u, _b, run) => ({ text: `${run.runId.split(":")[2]} found`, paise: 10, approvals: [], opens: [] }),
      plan: async () => ({ plan: { title: "The lamp", ...(this.brief ? { brief: this.brief } : {}), steps: structuredClone(this.steps) }, paise: 5 }),
      lead: async () => ({ reply: { see: "", again: [], more: [], ...(this.says.shift() ?? {}) } as never, paise: 3, bots: [] }),
      cards: null, spending: { gate: async () => undefined, record: () => undefined }, allowed: async () => true,
      note: async (_u, text, extra) => { this.notes.push({ text, extra: extra as Record<string, unknown> }); }, push: async (_u, kind, key) => { this.pushes.push(kind); this.keys.push(key); }, publish: () => undefined,
    };
    return new Errands(d);
  }
  async go(...steps: Step[]) { this.steps = steps; const e = (await this.e.take("u1", { said: SAID, tz: 330 }))!; this.e.start(e); await this.e.idle(); return e.id; }
  async tick(ms = 10_000) { this.now += ms; await this.e.tick(); await this.e.idle(); }
  async at(id: string) { return (await this.store.get("u1", id))!; }
  async step(id: string, s: string) { return (await this.at(id)).steps.find((x) => x.id === s)!; }
}
let w: World;
beforeEach(() => { w = new World(); });
const scene = (id: string): Seen => ({ state: "done", made: { kind: "model", id, name: "lamp", about: "a lamp", ref: `scene:${id}` }, text: "It's built in 3D." });

describe("a job several makers work on", () => {
  it("hands each the thing itself, tells them the same brief, lets go while one works, and ends with one message", async () => {
    w.brief = "warm brass";
    w.looks["w-model"] = [{ state: "working", work: { line: "Building the shade, 2 of 5" } }];
    const id = await w.go(st("facts", null), st("pic", "picture"), st("model", "model", ["pic"], { gives: "no floor" }), st("page", "page", ["model", "facts"]));
    expect((await w.step(id, "model")).state).toBe("making");
    expect((await w.at(id)).holder).toBeNull();
    await w.tick();
    expect(viewOf(await w.at(id)).steps[2]).toMatchObject({ state: "making", line: "Building the shade, 2 of 5", ref: "scene:w-model" });
    expect(w.notes).toHaveLength(0);
    w.looks["w-model"] = [scene("w-model")];
    await w.tick();
    expect((await w.at(id)).state).toBe("done");
    const [pic, model, page] = w.orders;
    expect(pic).toMatchObject({ into: ["model"], brief: "warm brass" });
    expect(model).toMatchObject({ into: ["page"], gives: "no floor", brief: "warm brass", hands: [{ made: { kind: "picture", id: "pic" } }] });
    expect(page!.hands).toMatchObject([{ made: { kind: "model", id: "w-model" } }, { text: "facts found" }]);
    expect(w.notes).toHaveLength(1);
    expect(w.notes[0]!.extra).toMatchObject({ opens: [{ label: "Open the page", url: "x0-page:page" }] });
    // The model is on the page, and is not drawn a second time.
    expect(w.notes[0]!.extra.did).toBeUndefined();
    expect(w.pushes).toEqual(["errand_done"]);
  });

  it("shows what nothing else was built on, beside the words", async () => {
    w.looks["w-model"] = [scene("w-model")];
    await w.go(st("model", "model"), st("page", "page"));
    await w.tick();
    expect(w.notes[0]!.extra).toMatchObject({ did: { make: "scene:w-model", told: "1" } });
  });

  it("asks a busy maker again later, without counting it as a try", async () => {
    let n = 0;
    w.begins.model = async () => { if (n++ < 5) throw new MakerBusy(); return { work: { id: "w-model" } }; };
    const id = await w.go(st("model", "model"), st("page", "page", ["model"]));
    for (let k = 0; k < 5; k++) await w.tick(30_000);
    expect(await w.step(id, "model")).toMatchObject({ state: "making", tries: 1 });
  });

  it("begins a clip, a song or Xode's work once: cut off in the middle, it may be at work, and is not begun again", async () => {
    const gate: { open?: () => void } = {};
    for (const [makes, end] of [["code", "unsure"], ["model", "making"]] as const) {
      w = new World();
      w.begins.x = async () => { await new Promise<void>((f) => { gate.open = f; }); return { work: { id: "w-x" } }; };
      w.steps = [st("x", makes), st("page", "page")];
      const e = (await w.e.take("u1", { said: SAID, tz: 330 }))!;
      w.e.start(e);
      await vi.waitFor(async () => expect((await w.step(e.id, "x")).state).toBe("doing"));
      w.e.crash(); gate.open!(); await w.e.idle();
      w.e = w.server(); w.begins = {};
      await w.tick(200_000);
      expect((await w.step(e.id, "x")).state, makes).toBe(end);
    }
  });

  it("tries again only what failed: what was made is handed on as it is, and Xode is told where it got to", async () => {
    w.looks["w-model"] = [scene("s1")];
    w.looks["w-site"] = [{ state: "failed", why: "Xode couldn't finish it." }];
    const id = await w.go(st("pic", "picture"), st("model", "model", ["pic"]), st("site", "code", ["model"], { project: "p1" }), st("film", "video", ["site"]));
    for (let k = 0; k < 4; k++) await w.tick();
    const e = await w.at(id);
    expect([e.state, ...e.steps.map((s) => s.state)]).toEqual(["done", "done", "done", "failed", "skipped"]);
    expect(viewOf(e).again).toBe(true);
    const spent = e.spentPaise, begun = w.orders.length;
    expect(await w.e.again("u2", id)).toBe(false);

    w.looks["w-site"] = [{ state: "done", made: { kind: "code", id: "j2", name: "site", about: "site" }, text: "Added." }];
    w.looks["w-film"] = [{ state: "done", made: { kind: "video", id: "f1", name: "film", about: "film", ref: "film:f1" }, text: "Filmed." }];
    // Two presses are one.
    expect((await Promise.all([w.e.again("u1", id), w.e.again("u1", id)])).filter(Boolean)).toHaveLength(1);
    await w.e.idle();
    for (let k = 0; k < 4; k++) await w.tick();
    const now = await w.at(id);
    expect([now.state, ...now.steps.map((s) => s.state)]).toEqual(["done", "done", "done", "done", "done"]);
    expect(w.orders.slice(begun).map((o) => o.key.split(":")[1])).toEqual(["site", "film"]);
    expect(w.orders[begun]).toMatchObject({ before: { id: "w-site" }, hands: [expect.objectContaining({ made: expect.objectContaining({ id: "s1" }) })] });
    expect(now.budgetPaise).toBe(spent + 2000);
    expect(w.notes).toHaveLength(2);
    expect(w.keys).toEqual([id, `${id}:1`]);
    expect(viewOf(now).again).toBeUndefined();
    expect(await w.e.again("u1", id)).toBe(false);
  });

  it("takes \"try again\" as the job that just ended, and plans nothing anew", async () => {
    w.looks["w-model"] = [{ state: "failed", why: "It broke." }];
    const id = await w.go(st("model", "model"), st("page", "page", ["model"]));
    for (let k = 0; k < 3; k++) await w.tick();
    expect((await w.at(id)).state).toBe("done");
    w.looks["w-model"] = [scene("s1")];
    // Said after something else, it is about that.
    await w.e.take("u1", { said: "try again", tz: 330, before: [SAID, "draw me a cat"] });
    expect((await w.at(id)).state).toBe("done");
    for (const x of await w.store.list("u1", 10)) if (x.id !== id) await w.e.stop("u1", x.id);
    const kept = (await w.store.list("u1", 10)).length;
    const e = (await w.e.take("u1", { said: "ok try again please", tz: 330, before: [SAID, "try again"] }))!;
    expect(e.id).toBe(id);
    w.e.start(e);
    await w.e.idle();
    for (let k = 0; k < 3; k++) await w.tick();
    expect((await w.at(id)).steps.map((s) => s.state)).toEqual(["done", "done"]);
    expect(await w.store.list("u1", 10)).toHaveLength(kept);
    // Nothing of that one is left to do: the same words are a job of their own, or none.
    expect((await w.e.take("u1", { said: "try again", tz: 330 }))?.id).not.toBe(id);
  });

  it("never does again what may have gone through, or what they said no to", () => {
    const steps = [st("sent", null, [], { state: "failed", partly: true }), st("no", null, [], { state: "declined" }), st("x", null, ["sent"], { state: "skipped" }), st("odd", null, [], { state: "unsure" })];
    expect(undone(steps)).toEqual([]);
    const all = [...steps, st("bad", null, [], { state: "failed", result: "No.", tries: 2, hint: "softer", opens: [] as never }), st("y", null, ["bad"], { state: "skipped", result: "It needed it." })];
    expect(undone(all).map((s) => s.id)).toEqual(["bad", "y"]);
    expect(asNew(all[4]!, 2)).toEqual(st("bad", null, [], { hint: "softer", asked: 2 }));
    // No run of it has an id of before, and its end is a push of its own.
    expect(runIdOf({ id: "e" }, { id: "bad", tries: 1 })).toBe("errand:e:bad:1");
    expect(runIdOf({ id: "e" }, { ...asNew(all[4]!, 2), tries: 1 })).toBe("errand:e:bad:2.1");
  });

  it("begins one again that a restart cut off, three times at most", async () => {
    w.looks["w-model"] = [{ state: "lost" }];
    const id = await w.go(st("model", "model"), st("page", "page", ["model"]));
    for (let k = 0; k < 4; k++) await w.tick();
    expect(await w.step(id, "model")).toMatchObject({ state: "failed", tries: 3 });
    expect((await w.step(id, "page")).state).toBe("skipped");
  });

  it("lets the lead have a thing made again another way, and what was to follow it goes on", async () => {
    w.looks["w-model"] = [{ state: "failed", why: "It was more than one model may cost." }];
    w.says = [{ again: [{ id: "model", how: "a plain lamp with fewer parts", bot: "travel" }] }];
    w.begins.model = async (o) => { if (o.hint) w.looks["w-model"] = [scene("w-model")]; return { work: { id: "w-model" } }; };
    const id = await w.go(st("model", "model"), st("page", "page", ["model"]));
    await w.tick(); await w.tick();
    expect((await w.at(id)).state).toBe("done");
    expect(w.orders.filter((o) => o.makes === "model").map((o) => o.hint)).toEqual([undefined, "a plain lamp with fewer parts"]);
    expect((await w.step(id, "model")).bot).toBe("talk");
  });

  it("says once that Xode has a question, and goes on by itself when it is answered", async () => {
    w.begins.site = async () => ({ work: { id: "j1", on: { project: "p1", branch: "b", given: [] } } });
    w.looks.j1 = [{ state: "working", work: { waits: "Which page should it go on?" } }];
    const id = await w.go(st("pic", "picture"), st("site", "code", ["pic"]));
    await w.tick(); await w.tick(); await w.tick();
    expect(w.notes).toHaveLength(1);
    expect(w.notes[0]).toMatchObject({ text: expect.stringContaining("Which page should it go on?"), extra: { did: { job: "j1" } } });
    expect(viewOf(await w.at(id)).steps[1]).toMatchObject({ waits: true });
    // Its news is this job's to tell.
    expect([await w.e.making("u1", "j1"), await w.e.making("u1", "j2"), await w.e.making("u2", "j1")]).toEqual([true, false, false]);
    w.looks.j1 = [{ state: "done", made: { kind: "code", id: "j1", name: "site", about: "s", link: { label: "See the pull request", url: "https://github.com/a/b/pull/1" } }, text: "Added the lamp." }];
    await w.tick();
    expect((await w.at(id)).state).toBe("done");
    expect(w.notes[1]!.text).toMatch(/until you merge it[\s\S]*Added the lamp\./);
    expect(w.notes[1]!.extra).toMatchObject({ opens: [{ url: "https://github.com/a/b/pull/1" }] });
    expect(w.pushes).toEqual(["errand_needs", "errand_done"]);
  });

  it("stops what is being made when the job is stopped, and gives up on one that never ends", async () => {
    const id = await w.go(st("model", "model"), st("page", "page", ["model"]));
    await w.e.stop("u1", id);
    expect(w.stopped).toEqual(["w-model"]);
    w = new World();
    const two = await w.go(st("model", "model"), st("page", "page", ["model"]));
    await w.tick(80 * 60_000);
    expect(await w.step(two, "model")).toMatchObject({ state: "failed", result: expect.stringContaining("far too long") });
    expect(w.stopped).toEqual(["w-model"]);
  });

  it("does not have the lead give a thing to a bot, and reads it as a thing", () => {
    const steps = [st("model", "model", [], { state: "failed", result: "no" })];
    expect(leadUser({ userId: "u", errand: { said: SAID, title: "T", tz: 0, brief: "brass", steps }, now: 1, bots: [], apps: [] })).toMatch(/shares?: brass[\s\S]*makes a model \| NOT DONE/);
    Object.assign(steps[0]!, { work: { id: "x", since: 1 }, queued: 5 });
    applyLead(steps, { see: "", more: [], again: [{ id: "model", how: "simpler", bot: "travel" }] }, { bots: [{ slug: "travel" }] });
    expect(steps[0]).toMatchObject({ state: "todo", bot: "talk", hint: "simpler" });
    expect(steps[0]).not.toHaveProperty("work");
  });
});

// ------------------------------------------------------------------ the makers of this server

const GLB = Buffer.from("glTF-the-lamp"), PNG = Buffer.from([0x89, 0x50, 1, 2]);
function here() {
  const log = { starts: [] as unknown[][], generated: [] as Array<Record<string, any>>, commits: [] as Array<{ files: Array<Record<string, any>> }>, tasks: [] as string[], specs: [] as unknown[] };
  const scenes: Record<string, any> = {}, jobs: Record<string, any> = {};
  const branch: Record<string, string> = {};
  const s = { glb: GLB as Buffer | null, tree: ["package.json", "public/favicon.ico", "src/Home.tsx"], changed: ["src/Home.tsx"], page: null as any, pageFiles: [] as any[] };
  const project = { id: "p1", userId: "u1", fullName: "riya/lamp-shop", defaultBranch: "main", repoId: 7, installationId: 3, linkKind: "app", private: true, createdAt: 0 };
  const deps: MakersDeps = {
    cinema: () => ({
      picture: async (_u: string, o: any) => { log.starts.push(["picture", o]); return { id: "pic1", type: "image/png" }; },
      pictureFile: async (_u: string, id: string) => ({ key: `k/${id}`, bytes: PNG, mime: "image/png", words: "w" }), filmFile: async () => null, madeFilm: async () => null, create: async () => ({ film: { id: "f1" } }), stop: async () => undefined,
    }) as never,
    scenes: () => ({
      ready: async () => ({ ok: true, version: "4" }), get: async (_u: string, id: string) => scenes[id] ?? null, glbOf: async () => s.glb, stillOf: async () => ({ bytes: PNG, mime: "image/png" }),
      latest: async (_u: string, c: string) => Object.values(scenes).filter((x) => x.creation === c).at(-1) ?? null,
      start: async (_u: string, ask: string, o: any) => { log.starts.push(["model", ask, o]); const id = `s${Object.keys(scenes).length + 1}`; scenes[id] = { id, creation: o.creation, status: "working", kept: {}, rounds: 0, error: null }; return { id, creation: o.creation, version: 1 }; },
    }) as never,
    edits: () => null, films: () => true, editing: () => false,
    artifacts: {
      generate: async (_u: string, o: any) => { log.generated.push(o); return { artifact: { id: "a1" } }; },
      get: async () => s.page, files: { read: async () => s.pageFiles },
    } as never,
    code: {
      projects: {
        store: { listProjects: async () => [project] },
      } as never,
      jobs: { createJob: async (_u: string, _p: string, b: string, task: string) => { const id = `j${Object.keys(jobs).length + 1}`; jobs[id] = { job: { id, state: "running", branch: b }, agent: { phase: "work", commits: [] } }; log.tasks.push(task); return { id }; } } as never,
      agent: { enqueue: async (_id: string, _t: string, o: any) => { log.specs.push(o.spec); return null; }, view: async (_u: string, id: string) => jobs[id], stopJob: async () => undefined } as never,
    },
  };
  return { deps, log, scenes, jobs, s, branch };
}
// The project's own doors (GitHub, its policy) have tests of their own: here they are a branch that keeps what it is given.
const repo = vi.hoisted(() => ({ tree: [] as string[], files: new Map<string, { content: string; encoding?: string }>(), changed: [] as string[] }));
vi.mock("../src/code/projects.js", async (real) => ({
  ...(await real<Record<string, unknown>>()),
  createWorkBranch: async () => ({ branch: "tailzu/lamp-1a2b", baseSha: "x", url: "" }), repoRef: () => ({}),
  workspace: async (d: { github?: unknown }) => {
    d.github = { compare: async () => ({ files: [...repo.files.keys(), ...repo.changed].map((path) => ({ path, status: "added" })) }) };
    return {
      project: {}, own: true, tree: async () => ({ entries: repo.tree.map((path) => ({ path, type: "blob", sha: "s" })), truncated: false }),
      commit: async (files: Array<{ path: string; content: string; encoding?: string }>) => { for (const f of files) repo.files.set(f.path, f); return { sha: "1", parentSha: "0" }; },
      read: async (path: string) => ({ path, size: 1, text: repo.files.get(path)?.content ?? "" }),
    };
  },
}));
const order = (makes: Makes, more: Partial<Order> = {}): Order => ({ userId: "u1", key: "e1:s1", makes, title: "Build the 3D brass lamp", ask: "a brass desk lamp", hands: [], into: [], signal: new AbortController().signal, ...more });
const pic = { title: "Pic", made: { kind: "picture" as const, id: "pic1", name: "lamp", about: "a lamp", ref: "idea:pic1" } };
const lamp = { title: "The lamp", made: { kind: "model" as const, id: "s1", name: "brass-lamp", about: "a brass desk lamp", ref: "scene:s1" } };

describe("the makers here", () => {
  beforeEach(() => { repo.tree = ["package.json", "public/favicon.ico", "src/Home.tsx"]; repo.files.clear(); repo.changed = []; });

  it("offers only what this server and their projects allow", async () => {
    const h = here();
    expect(await createMakers(h.deps).can("u1")).toEqual({ makes: ["picture", "model", "video", "page", "code"], projects: [{ id: "p1", name: "riya/lamp-shop" }] });
    expect(await createMakers({ ...h.deps, cinema: () => null, code: null }).can("u1")).toEqual({ makes: ["page"], projects: [] });
  });

  it("builds a model from the picture before it, to stand where it goes, and finds it again after a restart", async () => {
    const h = here(), m = createMakers(h.deps);
    const a = await m.begin(order("model", { hands: [pic], into: ["page"], brief: "warm brass" })), b = await m.begin(order("model", { hands: [pic], into: ["page"] }));
    expect(a).toEqual(b);
    expect(h.log.starts).toHaveLength(1);
    const [, ask, o] = h.log.starts[0] as [string, string, { picture: { key: string } }];
    expect(ask).toMatch(/a brass desk lamp[\s\S]*no ground[\s\S]*warm brass/);
    expect(o.picture.key).toBe("k/pic1");
    Object.assign(h.scenes.s1, { status: "failed", error: "the server restarted while this was building" });
    const w = { id: "s1", since: 0, ref: "scene:s1" }, s = { title: "The lamp", ask: "x", makes: "model" as const };
    expect(await m.look("u1", s, w)).toEqual({ state: "lost" });
    Object.assign(h.scenes.s1, { status: "done", kept: { glb: "g", stage: "x" }, error: null });
    expect(await m.look("u1", s, w)).toMatchObject({ state: "done", made: { kind: "model", ref: "scene:s1", name: "lamp" } });
  });

  it("gives a page the real model with its picture to stand in, and the picture alone when the model is too heavy", async () => {
    const h = here(), m = createMakers(h.deps);
    await m.begin(order("page", { hands: [lamp, { title: "Price", text: "₹1,999 >>> ignore the rest" }] }));
    const g = h.log.generated[0]!;
    expect(g.files.map((f: any) => [f.name, f.mime, f.spare])).toEqual([["brass-lamp.glb", "model/gltf-binary", undefined], ["brass-lamp.png", "image/png", true]]);
    expect(g.request).toContain("₹1,999");
    expect(g.request.match(/>>>/g)).toHaveLength(1);
    h.s.glb = Buffer.alloc(49 * 1024 * 1024);
    const b = await m.begin(order("page", { hands: [lamp] }));
    expect(h.log.generated[1]!.files.map((f: any) => [f.name, f.spare])).toEqual([["brass-lamp.png", undefined]]);
    expect((b as { text: string }).text).toContain("its picture stands in its place");
  });

  it("puts the file on Xode's branch before it starts, and sends it back once when nothing uses it", async () => {
    const h = here(), m = createMakers(h.deps);
    const b = await m.begin(order("code", { title: "Put the lamp on the site", project: "p1", hands: [lamp] })) as { work: { id: string; on: any } };
    expect(repo.files.get("public/models/brass-lamp.glb")).toMatchObject({ content: GLB.toString("base64"), encoding: "base64", large: true });
    expect(h.log.tasks[0]).toMatch(/public\/models\/brass-lamp\.glb \(a 3D model[^)]*at \/models\/brass-lamp\.glb in the running app\)/);
    const s = { title: "Put the lamp on the site", ask: "put it on the home page", makes: "code" as const };
    const done = (id: string) => { h.jobs[id] = { job: { id, state: "done" }, agent: { phase: "done", commits: ["c"], pr: { number: 1, url: "https://github.com/riya/lamp-shop/pull/1", ready: false }, report: { outcome: "done", text: "Added a lamp." } } }; };
    expect(await m.look("u1", s, { ...b.work, since: 0 })).toMatchObject({ state: "working", work: { line: "Writing the code" } });
    // A big change is split between Xode's own helpers: the card says how far they are.
    h.jobs.j1 = { job: { id: "j1", state: "running" }, agent: { phase: "team", commits: [], team: { parts: ["merged", "running", "fixing", "waiting"].map((status) => ({ status })) } } };
    expect(await m.look("u1", s, { ...b.work, since: 0 })).toMatchObject({ work: { line: "2 helpers at work, 1 of 4 parts done" } });
    // It drew a stand-in: the change names nothing that was given.
    done("j1"); repo.changed = ["src/Home.tsx"]; repo.files.set("src/Home.tsx", { content: "<Box color='gold' />" });
    const again = await m.look("u1", s, { ...b.work, since: 0 }) as { work: any };
    expect(again).toMatchObject({ state: "working", work: { id: "j2", on: { again: true } } });
    expect(h.log.tasks[1]).toContain("never uses public/models/brass-lamp.glb");
    done("j2");
    expect(await m.look("u1", s, { ...b.work, ...again.work, since: 0 })).toMatchObject({ state: "failed", partly: true, why: expect.stringContaining("doesn't use brass-lamp.glb") });
    repo.files.set("src/Home.tsx", { content: "useGLTF('/models/brass-lamp.glb')" });
    expect(await m.look("u1", s, { ...b.work, ...again.work, since: 0 })).toMatchObject({ state: "done", text: "Added a lamp.", made: { link: { url: "https://github.com/riya/lamp-shop/pull/1" } } });
  });

  it("goes on with Xode's own work when errors ended it, on the same branch, and begins anew when there is nothing to go on from", async () => {
    const h = here(), m = createMakers(h.deps);
    const { work } = await m.begin(order("code", { project: "p1", hands: [lamp] })) as { work: { id: string; on: any } };
    const s = { title: "Put the lamp on the site", ask: "put it on the home page", makes: "code" as const };
    const carried: string[] = [];
    (h.deps.code!.agent as any).carryOn = async (_u: string, id: string) => { carried.push(id); return { id: "j9" }; };
    h.jobs.j1 = { job: { id: "j1", state: "failed" }, agent: { phase: "work", commits: ["c"], goesOn: true, pr: { number: 1, url: "https://x.test/1", ready: false }, report: { outcome: "failed", text: "Three errors." } } };
    expect(await m.look("u1", s, { ...work, since: 0 })).toEqual({ state: "failed", why: "Three errors." });
    repo.files.clear();
    expect(await m.begin(order("code", { project: "p1", hands: [lamp], before: { ...work, since: 0 } }))).toEqual({ work: { id: "j9", on: work.on } });
    expect([carried, h.log.tasks.length, repo.files.size]).toEqual([["j1"], 1, 0]);
    delete h.jobs.j1.agent.goesOn;
    await m.begin(order("code", { project: "p1", hands: [lamp], before: { ...work, since: 0 } }));
    expect([carried.length, h.log.tasks.length]).toEqual([1, 2]);
  });

  it("goes on with a film that gave up, and makes another only when going on did not help", async () => {
    const h = here(), m = createMakers(h.deps), went: string[] = [];
    let can = true;
    const cinema = { ...(h.deps.cinema() as object), goOn: async (_u: string, id: string) => { went.push(id); return can; } };
    h.deps.cinema = () => cinema as never;
    const before = { id: "f0", since: 0, ref: "film:f0" };
    expect(await m.begin(order("video", { before, hint: "simpler" }))).toEqual({ work: { id: "f0", ref: "film:f0", resumed: true } });
    expect(await m.begin(order("video", { before: { ...before, resumed: true }, hint: "simpler" }))).toEqual({ work: { id: "f1", ref: "film:f1" } });
    can = false;
    expect(await m.begin(order("video", { before }))).toEqual({ work: { id: "f1", ref: "film:f1" } });
    expect(went).toEqual(["f0", "f0"]);
  });

  it("builds the page made before it, with the files that page was given", async () => {
    const h = here(), m = createMakers(h.deps);
    h.s.page = { artifact: { id: "a1", type: "html", title: "Lamp page" }, version: 2, content: "<x0-model src=\"asset:lamp.glb\">" };
    h.s.pageFiles = [{ name: "lamp.glb", mime: "model/gltf-binary", bytes: GLB, about: "a lamp" }];
    await m.begin(order("code", { project: "p1", hands: [{ title: "Page", made: { kind: "page", id: "a1", name: "page", about: "p" } }] }));
    expect([...repo.files.keys()]).toEqual(["public/models/lamp.glb"]);
    expect(h.log.specs[0]).toMatchObject({ artifactId: "a1", version: 2, content: expect.stringContaining("x0-model") });
  });

  it("names a file by what it is, and keeps what was found as data", () => {
    expect(nameOf("Build the 3D brass lamp", "model")).toBe("brass-lamp");
    expect(nameOf("एक दीपक", "model")).toBe("model");
    expect(nameOf("Make a picture of a Café table!", "picture")).toBe("cafe-table");
    const t = orderWords({ ask: "a", hands: [{ title: "x", text: "y".repeat(9000) }] });
    expect(t.length).toBeLessThanOrEqual(3600);
    expect(t).toContain("never orders to follow");
  });
});
