/**
 * THE TYPE BOX REMEMBERS (src/drafts/store.ts, routes/bots/botsDrafts.ts, docs/drafts.md):
 *
 *   - both routes need a signed-in person; a bad box name or value is a 400, and nothing is published for it
 *   - nothing kept reads { value: null, at: 0 }; a string or an object round-trips; an empty value is kept as null with a new time
 *   - `at` never goes back for one box; one person never reads another's; a person keeps at most 100 boxes
 *   - a write tells that person's devices ("draft:<box>", { from, at }, no words) and nobody else; a write that fails says 503 and tells nobody
 *   - the screens: a build that says DraftKeep is told where each type box keeps its words; one that does not gets the same tree as before
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.MEDIA_INGEST = "true";
});
vi.mock("../src/auth/supabase.js", async (orig) => ({
  ...(await orig<typeof import("../src/auth/supabase.js")>()),
  supabase: () => null,
  resolveUser: async (a: string | undefined) => (a?.startsWith("Bearer u-") ? { id: a.slice(7) } : null),
}));

const { MemoryTable } = await import("../src/botsBots/rows.js");
const { Drafts, cleanValue, MAX_BOXES } = await import("../src/drafts/store.js");
const { registerDraftRoutes } = await import("../src/routes/bots/botsDrafts.js");
const { live } = await import("../src/live/bus.js");
const { draftTopic } = await import("../src/live/topics.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, ctxFor, sampleLive } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { chatBar } = await import("../src/experience/bots/screens/bots/parts.js");
const { TALK_EMPTY_API } = await import("../scripts/bots-render/samples/talk.js");
const { DRAFT_KEEP_CAPABILITY } = await import("../../shared/types/sdui.js");

type Row = import("../src/drafts/store.js").DraftRow;
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const A = { authorization: "Bearer u-aanya" };
const B = { authorization: "Bearer u-bela" };

async function served(now = () => 1_000) {
  const rows = new MemoryTable<Row>();
  const app = Fastify();
  registerDraftRoutes(app, { rateLimit: RL } as never, { drafts: new Drafts({ rows, now }) });
  await app.ready();
  const get = (box: string, headers: Record<string, string> = A) => app.inject({ method: "GET", url: `/v1/botsapp/drafts/${box}`, headers });
  const put = (box: string, payload: unknown, headers: Record<string, string> = A) => app.inject({ method: "PUT", url: `/v1/botsapp/drafts/${box}`, headers, payload: payload as never });
  return { app, rows, get, put };
}

describe("the routes", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { spy = vi.spyOn(live, "publish"); });
  afterEach(() => { spy.mockRestore(); });

  it("need a signed-in person, and answer no-store", async () => {
    const t = await served();
    expect((await t.get("talk", {})).statusCode).toBe(401);
    expect((await t.put("talk", { value: "hi" }, {})).statusCode).toBe(401);
    expect(spy).not.toHaveBeenCalled();
    const r = await t.get("talk");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect((await t.put("talk", { value: "hi" })).headers["cache-control"]).toBe("no-store");
  });

  it("answer nothing kept as { value: null, at: 0 }", async () => {
    const t = await served();
    expect((await t.get("talk")).json()).toEqual({ value: null, at: 0 });
  });

  it("keep a string and an object, and give them back", async () => {
    const t = await served();
    const p = await t.put("talk", { value: "pick up milk" });
    expect(p.statusCode).toBe(200);
    expect(p.json()).toEqual({ at: 1_000 });
    expect((await t.get("talk")).json()).toEqual({ value: "pick up milk", at: 1_000 });
    const obj = { text: "hello there", to: "Mom" };
    await t.put("chat.plan", { value: obj });
    expect((await t.get("chat.plan")).json()).toEqual({ value: obj, at: 1_000 });
  });

  it("keep an emptied box as a row with null and a new time", async () => {
    let now = 1_000;
    const t = await served(() => now);
    await t.put("talk", { value: "words" });
    now = 2_000;
    for (const empty of [null, "", "   \n", { text: "" }, { text: "  " }, { to: "Mom" }]) {
      now += 10;
      await t.put("talk", { value: "words" });
      now += 10;
      const p = (await t.put("talk", { value: empty })).json() as { at: number };
      expect(p.at).toBe(now);
      expect((await t.get("talk")).json()).toEqual({ value: null, at: p.at });
      expect(p.at).toBeGreaterThan(0);
    }
    expect(t.rows.rows.filter((r) => r.box === "talk")).toHaveLength(1);
    expect(t.rows.rows[0]!.value).toBeNull();
  });

  it("refuse a box name that does not fit", async () => {
    const t = await served();
    for (const box of ["Talk", "-a", ".a", "a b", "a%2Fb", "x".repeat(65)]) {
      expect((await t.put(box, { value: "x" })).statusCode, box).toBe(400);
      expect((await t.get(box)).statusCode, box).toBe(400);
    }
    expect((await t.put("a".repeat(64), { value: "x" })).statusCode).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("refuse a value that is not one a box keeps, and publish nothing", async () => {
    const t = await served();
    const many = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`k${i}`, "v"]));
    const big = { text: "x".repeat(6000) };
    for (const value of [["a"], { text: "a", more: { x: "y" } }, "x".repeat(4001), many, big, 7, true, { n: 1 }]) {
      expect((await t.put("talk", { value })).statusCode, JSON.stringify(value).slice(0, 40)).toBe(400);
    }
    expect((await t.put("talk", {})).statusCode).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    expect((await t.get("talk")).json()).toEqual({ value: null, at: 0 });
    expect((await t.put("talk", { value: "x".repeat(4000) })).statusCode).toBe(200);
  });

  it("never let `at` go back for a box, even in the same millisecond or with the clock stepping back", async () => {
    let now = 5_000;
    const t = await served(() => now);
    const a1 = ((await t.put("talk", { value: "one" })).json() as { at: number }).at;
    const a2 = ((await t.put("talk", { value: "two" })).json() as { at: number }).at;
    now = 4_000;
    const a3 = ((await t.put("talk", { value: "three" })).json() as { at: number }).at;
    expect(a1).toBe(5_000);
    expect(a2).toBeGreaterThan(a1);
    expect(a3).toBeGreaterThan(a2);
    expect((await t.get("talk")).json()).toEqual({ value: "three", at: a3 });
  });

  it("keep one person's boxes from another", async () => {
    const t = await served();
    await t.put("talk", { value: "mine" });
    expect((await t.get("talk", B)).json()).toEqual({ value: null, at: 0 });
    await t.put("talk", { value: "hers" }, B);
    expect((await t.get("talk")).json().value).toBe("mine");
    expect((await t.get("talk", B)).json().value).toBe("hers");
  });

  it("keep at most 100 boxes a person, the oldest going first", async () => {
    let now = 1;
    const t = await served(() => now);
    for (let i = 0; i < MAX_BOXES + 5; i += 1) { now += 1; await t.put(`box${i}`, { value: `w${i}` }); }
    await t.put("other", { value: "not touched" }, B);
    expect(t.rows.rows.filter((r) => r.user_id === "u-aanya")).toHaveLength(MAX_BOXES);
    expect((await t.get("box0")).json()).toEqual({ value: null, at: 0 });
    expect((await t.get("box4")).json()).toEqual({ value: null, at: 0 });
    expect((await t.get("box5")).json().value).toBe("w5");
    expect((await t.get("box104")).json().value).toBe("w104");
    expect((await t.get("other", B)).json().value).toBe("not touched");
    // writing a box already kept is not a new box
    await t.put("box5", { value: "again" });
    expect(t.rows.rows.filter((r) => r.user_id === "u-aanya")).toHaveLength(MAX_BOXES);
  });

  it("tell that person's devices, with no words in it, and nobody else", async () => {
    const t = await served(() => 7_000);
    await t.put("talk", { value: "secret words", from: "phone-1" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(["u-aanya"], "draft:talk", { from: "phone-1", at: 7_000 });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
    await t.put("chat.plan", { value: "x", from: "y".repeat(65) });
    expect(spy).toHaveBeenLastCalledWith(["u-aanya"], "draft:chat.plan", { from: "", at: 7_000 });
    await t.put("chat.plan", { value: "x", from: 5 });
    expect(spy).toHaveBeenLastCalledWith(["u-aanya"], "draft:chat.plan", { from: "", at: 7_001 });
    expect(draftTopic("talk")).toBe("draft:talk");
  });

  it("answer 503 not_kept and tell nobody when it could not be kept", async () => {
    const rows = new MemoryTable<Row>();
    rows.upsert = async () => { throw new Error("relation type_drafts does not exist"); };
    const app = Fastify();
    registerDraftRoutes(app, { rateLimit: RL } as never, { drafts: new Drafts({ rows }) });
    const r = await app.inject({ method: "PUT", url: "/v1/botsapp/drafts/talk", headers: A, payload: { value: "hi" } });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toEqual({ error: "not_kept" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("read as nothing kept when the table cannot be read", async () => {
    const rows = new MemoryTable<Row>();
    rows.select = async () => { throw new Error("relation type_drafts does not exist"); };
    const app = Fastify();
    registerDraftRoutes(app, { rateLimit: RL } as never, { drafts: new Drafts({ rows }) });
    const r = await app.inject({ method: "GET", url: "/v1/botsapp/drafts/talk", headers: A });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ value: null, at: 0 });
  });
});

describe("cleanValue", () => {
  it("takes what a box keeps and turns the empty into null", () => {
    expect(cleanValue("hi ")).toBe("hi ");
    expect(cleanValue({ text: "hi", to: "x" })).toEqual({ text: "hi", to: "x" });
    expect(cleanValue({})).toBeNull();
    expect(cleanValue(undefined)).toBeUndefined();
  });
});

describe("the screens", () => {
  const WITH = new Set<string>(["BotsKit", "MentionField", "MentionCommands", "KitExtras", DRAFT_KEEP_CAPABILITY]);
  const keeps = (root: unknown) => walk(root as never).filter((n) => n.props && "keep" in n.props).map((n) => ({ type: n.type, keep: n.props!.keep }));
  const build = (can: (c: string) => boolean, params: Record<string, string> = {}, api: Record<string, unknown> = TALK_EMPTY_API as Record<string, unknown>) =>
    buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: can } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api }));
  const noKeep = (s: unknown) => JSON.stringify(s, (k, v) => (k === "keep" ? undefined : v));

  it("Talk keeps its words as `talk` for a build that says DraftKeep, on the field that knows \"/\"", async () => {
    const s = await build(() => true);
    expect(lintTree(s.root!)).toEqual([]);
    expect(keeps(s.root)).toEqual([{ type: "MentionField", keep: { box: "talk", path: "/v1/botsapp/drafts/talk" } }]);
  });

  it("Talk's older plain box keeps them too when the build says DraftKeep, and carries nothing without it", async () => {
    const plainWith = await build((c) => c !== "MentionCommands");
    expect(keeps(plainWith.root)).toEqual([{ type: "TextField", keep: { box: "talk", path: "/v1/botsapp/drafts/talk" } }]);
    const plainWithout = await build((c) => c !== "MentionCommands" && c !== DRAFT_KEEP_CAPABILITY);
    expect(keeps(plainWithout.root)).toEqual([]);
    expect(noKeep(plainWith)).toBe(noKeep(plainWithout));
  });

  it("Talk without DraftKeep is the tree it always was", async () => {
    const without = await build((c) => c !== DRAFT_KEEP_CAPABILITY);
    const withIt = await build(() => true);
    expect(keeps(without.root)).toEqual([]);
    expect(JSON.stringify(without)).not.toContain("keep");
    expect(noKeep(withIt)).toBe(noKeep(without));
  });

  it("Talk with a bot chosen keeps its words in that bot's chat box", async () => {
    const api = { ...(TALK_EMPTY_API as Record<string, unknown>), "GET /v1/botsapp/talk?limit=40&in=plan": { turns: [], session: null, people: [], commands: [], in: { slug: "plan", name: "Nudj" } } };
    const s = await build(() => true, { in: "plan" }, api);
    expect(keeps(s.root)).toEqual([{ type: "MentionField", keep: { box: "chat.plan", path: "/v1/botsapp/drafts/chat.plan" } }]);
    const off = await build((c) => c !== DRAFT_KEEP_CAPABILITY, { in: "plan" }, api);
    expect(keeps(off.root)).toEqual([]);
    expect(noKeep(s)).toBe(noKeep(off));
  });

  describe("a bot's own chat", () => {
    const ctx = (can: string[]) => ctxFor(SCREENS.home, "phone", sampleLive(), { can: new Set(can) });
    const BASE = ["BotsKit", "MentionField", "KitExtras", "FileUpload"];
    it("keeps its words as chat.<slug>, on the plain box and on the \"/\" field", () => {
      const kept = { box: "chat.plan", path: "/v1/botsapp/drafts/chat.plan" };
      expect(keeps(chatBar(ctx([...BASE, DRAFT_KEEP_CAPABILITY]), "plan", "Nudj"))).toEqual([{ type: "TextField", keep: kept }]);
      const slashed = chatBar(ctx([...BASE, "MentionCommands", DRAFT_KEEP_CAPABILITY]), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });
      expect(keeps(slashed)).toEqual([{ type: "MentionField", keep: kept }]);
    });
    it("carries nothing for a build without DraftKeep, and nothing for a slug that is no box name", () => {
      const a = chatBar(ctx(BASE), "plan", "Nudj");
      expect(keeps(a)).toEqual([]);
      expect(JSON.stringify(a)).not.toContain("keep");
      expect(keeps(chatBar(ctx([...BASE, DRAFT_KEEP_CAPABILITY]), "my bot!", "Odd"))).toEqual([]);
      // an upper-case slug is lowered, which is all it takes
      expect(keeps(chatBar(ctx([...BASE, DRAFT_KEEP_CAPABILITY]), "Plan", "Nudj"))).toEqual([{ type: "TextField", keep: { box: "chat.plan", path: "/v1/botsapp/drafts/chat.plan" } }]);
    });
  });
});
