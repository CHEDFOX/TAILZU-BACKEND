/**
 * The portrait's service, routes and page (src/portrait/service.ts, store.ts; routes/bots/botsYouPortrait.ts; screens/you/portrait.ts):
 * nobody has one until they say yes, it is made once a day, every line is theirs to change and take out and stays out, and clearing is clearing.
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.OPENROUTER_API_KEY ??= "k";
process.env.GROQ_API_KEY ??= "k";
process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.PERSON_PORTRAIT = "true";

const ME = "11111111-1111-4111-8111-111111111111";
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => (h === `Bearer ${ME}` ? { id: ME, email: "aanya@example.in" } : null) };
});
const { Portraits } = await import("../src/portrait/service.js");
const { begin, change, claimReading, getRow } = await import("../src/portrait/store.js");
const { resetAreaTablesForTests, table } = await import("../src/botsBots/rows.js");
const { serverSources } = await import("../src/portrait/sources.js");
const { MemoryYouStore } = await import("../src/you/store.js");
const { cleanSettings } = await import("../src/you/settings.js");
const { registerYouPortraitRoutes, PORTRAIT_PATH } = await import("../src/routes/bots/botsYouPortrait.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
import type { Node } from "../../shared/types/sdui.js";
import type { Sources } from "../src/portrait/sources.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-30T10:00:00Z");
/** Three weeks of jobs and talk with Xode in the evenings. */
const jobs = (now = NOW) => Array.from({ length: 21 }, (_, i) => ({ kind: "job", group: "code", state: "done", at: now - (i + 1) * DAY + 5 * 3_600_000, title: "Fix the login page" }));
const talk = (now = NOW) => Array.from({ length: 21 }, (_, i) => ({ bot: "code", text: "make the login page faster please", at: now - (i + 1) * DAY + 5 * 3_600_000 }));

function rig(over: Partial<Sources> = {}) {
  const you = new MemoryYouStore();
  let t = NOW;
  const reads = { n: 0 };
  const sources: Sources = {
    work: async () => { reads.n += 1; return jobs(); }, said: async (_u, since) => ({ list: talk().filter((x) => x.at > since), cut: false }), meter: async () => [],
    people: async () => [{ name: "Rahul", via: "WhatsApp", count: 9, lastAt: NOW - DAY }], names: async () => new Map([["code", "Xode"]]), food: async () => [], outside: async () => [], ...over,
  };
  const p = new Portraits({ sources, you, now: () => t, tz: async () => IST });
  const on = async () => { await p.use(ME, true); await p.pass(ME); };
  return { you, p, sources, reads, on, tick: (ms: number) => { t += ms; } };
}
const texts = (v: Awaited<ReturnType<InstanceType<typeof Portraits>["view"]>>) => v.parts.flatMap((x) => x.lines.map((l) => l.text));
beforeEach(() => resetAreaTablesForTests());

describe("their yes", () => {
  it("off until they say so: nothing is read, nothing is kept", async () => {
    const { p, reads } = rig();
    await p.pass(ME);
    expect(reads.n).toBe(0);
    expect(await getRow(ME)).toBeNull();
    expect(await p.view(ME)).toMatchObject({ on: false, total: 0, parts: [] });
  });

  it("anything stored but a plain yes is a no, and the yes survives the other settings", () => {
    for (const v of ["true", 1, {}, null, undefined, false]) expect(cleanSettings({ privacy: { portrait: v } }).privacy.portrait).toBeUndefined();
    expect(cleanSettings({ privacy: { portrait: true, personalise: false } }).privacy).toMatchObject({ portrait: true, personalise: false });
  });

  it("on, it is made; off, it is kept for them and no longer changes", async () => {
    const { p, on, reads } = rig();
    await on();
    expect(texts(await p.view(ME))).toEqual(expect.arrayContaining(["Mostly does code with X0", "Talks to Xode the most", "Messages Rahul the most, on WhatsApp"]));
    await p.use(ME, false);
    const n = reads.n;
    await p.pass(ME);
    expect(reads.n).toBe(n);
    expect((await p.view(ME)).total).toBeGreaterThan(0);
  });

  it("waits while 'Use what you've told your bots' is off", async () => {
    const { p, you, reads, on } = rig();
    await on();
    const s = await you.getSettings(ME);
    await you.putSettings(ME, { ...s, privacy: { ...s.privacy, personalise: false } });
    const n = reads.n;
    await p.pass(ME);
    expect(reads.n).toBe(n);
    expect(await p.view(ME)).toMatchObject({ on: true, held: true });
  });

  it("turned off while it was being made, nothing of that is written", async () => {
    const r = rig();
    await r.on();
    await change(ME, NOW, (x) => ({ ...x, days: [], counted_day: "" }));
    r.sources.work = async () => { await r.p.use(ME, false); return jobs(); };
    await r.p.pass(ME);
    expect(await getRow(ME)).toMatchObject({ days: [], counted_day: "" });
  });
});

describe("the day's work", () => {
  it("a record that could not be read leaves the last count as it stands", async () => {
    const r = rig();
    await r.on();
    const before = (await getRow(ME))!.days;
    r.tick(DAY);
    r.sources.work = async () => { throw new Error("down"); };
    await expect(r.p.pass(ME)).rejects.toThrow("down");
    expect((await getRow(ME))!.days).toEqual(before);
  });

  it("one of two servers takes the day's reading", async () => {
    await begin(ME, NOW);
    expect(await Promise.all([claimReading(ME, NOW, "2026-12-30"), claimReading(ME, NOW, "2026-12-30")])).toEqual([true, false]);
    expect(await claimReading(ME, NOW, "2026-12-30")).toBe(false);
    expect(await claimReading("nobody", NOW, "2026-12-30")).toBe(false);
  });

  it("asked for twice at once, it is made once; and a pass never makes the row a delete took away", async () => {
    const r = rig();
    await r.on();
    const n = r.reads.n;
    await Promise.all([r.p.pass(ME), r.p.pass(ME)]);
    expect(r.reads.n).toBe(n + 1);
    const [going] = [r.p.pass(ME), await r.p.erase(ME)];
    await going;
    expect(await getRow(ME)).toBeNull();
  });

  it("two changes at once both stand", async () => {
    await begin(ME, NOW);
    await Promise.all([change(ME, NOW, (r) => ({ ...r, hidden: [...r.hidden, "a"] })), change(ME, NOW, (r) => ({ ...r, hidden: [...r.hidden, "b"] }))]);
    expect((await getRow(ME))!.hidden.sort()).toEqual(["a", "b"]);
  });

  it("deleted while it was being made, it is not made again", async () => {
    const r = rig();
    await r.on();
    r.sources.said = async () => { await r.p.erase(ME); return { list: [], cut: false }; };
    await r.p.pass(ME);
    expect(await getRow(ME)).toBeNull();
  });
});

describe("theirs to change", () => {
  it("a line of their own; what stays out is refused with a sentence", async () => {
    const { p, on } = rig();
    await on();
    await p.add(ME, "drivers", "I want to ship before March");
    expect((await p.view(ME)).parts.find((x) => x.part === "drivers")!.lines[0]).toMatchObject({ text: "I want to ship before March", mark: "said", mine: true });
    await expect(p.add(ME, "drivers", "I have asthma")).rejects.toMatchObject({ status: 400, code: "private" });
    await expect(p.add(ME, "moods", "x y z")).rejects.toMatchObject({ status: 400 });
  });

  it("a counted line taken out stays out, however often it is counted again", async () => {
    const r = rig();
    await r.on();
    await r.p.forget(ME, "doing.most");
    r.tick(DAY);
    await r.p.pass(ME);
    expect(texts(await r.p.view(ME))).not.toContain("Mostly does code with X0");
    await expect(r.p.forget(ME, "doing.most")).rejects.toMatchObject({ status: 404 });
  });

  it("one put right is theirs, and the counted one does not come back beside it", async () => {
    const r = rig();
    await r.on();
    await r.p.edit(ME, "interacting.bots", "Uses Xode for work and Nudj for home");
    r.tick(DAY);
    await r.p.pass(ME);
    const v = await r.p.view(ME);
    expect(texts(v)).toContain("Uses Xode for work and Nudj for home");
    expect(texts(v)).not.toContain("Talks to Xode the most");
  });

  it("deleted is gone, and the switch with it", async () => {
    const { p, on } = rig();
    await on();
    await p.erase(ME);
    expect(await getRow(ME)).toBeNull();
    expect(await p.view(ME)).toMatchObject({ on: false, total: 0 });
  });

  it("what they told their bots cleared: empty, still on, and nothing from before is read again", async () => {
    const r = rig();
    await r.on();
    await r.p.add(ME, "drivers", "I want to ship before March");
    r.tick(1000);
    await r.p.restart(ME);
    expect(await getRow(ME)).toMatchObject({ since: NOW + 1000, lines: [], days: [] });
    r.tick(DAY);
    await r.p.pass(ME);
    expect((await getRow(ME))!.days).toEqual([]);
    expect(await r.p.view(ME)).toMatchObject({ on: true, total: 0 });
  });

  it("someone they had X0 forget is gone from it at once", async () => {
    const r = rig();
    await r.on();
    r.sources.people = async () => [];
    expect(texts(await r.p.view(ME)).some((t) => t.includes("Rahul"))).toBe(false);
  });

  it("goes in their download, with how each line is known", async () => {
    const { p, on } = rig();
    expect(await p.exported(ME)).toBeUndefined();
    await on();
    expect(await p.exported(ME)).toMatchObject({ days: expect.any(Array), lines: expect.arrayContaining([expect.objectContaining({ text: "Mostly does code with X0", mark: "seen" })]) });
  });
});

describe("where it reads from", () => {
  it("their own messages only: never an answer, one for somebody else, their stars, their mail or a bot that knows their steps", async () => {
    const turns = table<Record<string, unknown>>("bot_chat_turns");
    const put = (id: string, bot: string, role: string, extra = {}) => turns.insert({ id, user_id: ME, bot, role, text: id, extra, at_ms: NOW });
    await put("mine", "plan", "me"); await put("answer", "plan", "bot"); await put("for mom", "talk", "me", { forName: "Mom" });
    await put("stars", "oracle", "me"); await put("mail", "mail", "me");
    await turns.insert({ id: "other", user_id: "somebody-else", bot: "plan", role: "me", text: "other", extra: {}, at_ms: NOW });
    expect((await serverSources().said(ME, NOW - DAY)).list.map((x) => x.text)).toEqual(["mine"]);
  });
});

describe("the routes", () => {
  const app = async (service: () => InstanceType<typeof Portraits> | null) => {
    const a = Fastify();
    registerYouPortraitRoutes(a, { rateLimit: {} } as never, { portraits: service });
    const go = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: object, who = ME) => {
      const r = await a.inject({ method, url, headers: { authorization: `Bearer ${who}` }, ...(body ? { payload: body } : {}) });
      return { status: r.statusCode, body: r.json() as Record<string, any> };
    };
    return { a, go };
  };

  it("need a sign-in, and are not there while the server's switch is off", async () => {
    const off = await app(() => null);
    expect((await off.go("GET", PORTRAIT_PATH)).body.code).toBe("portrait_off");
    expect((await off.go("GET", PORTRAIT_PATH, undefined, "nobody")).status).toBe(401);
  });

  it("on, a line, changed, taken out, all of it gone", async () => {
    const { p } = rig();
    const { go } = await app(() => p);
    expect((await go("PUT", `${PORTRAIT_PATH}/use`, { on: "yes" })).status).toBe(400);
    expect((await go("PUT", `${PORTRAIT_PATH}/use`, { on: true })).body).toMatchObject({ on: true });
    const added = await go("POST", `${PORTRAIT_PATH}/lines`, { part: "thinking", text: "I like to see the numbers first" });
    expect(added.body.line).toMatchObject({ mark: "said" });
    expect(added.body.line.at).toBeUndefined();
    const at = `${PORTRAIT_PATH}/lines/${added.body.line.id}`;
    expect((await go("PUT", at, { text: "I like to see a picture first" })).body.line.text).toBe("I like to see a picture first");
    expect((await go("POST", `${PORTRAIT_PATH}/lines`, { part: "thinking", text: "I am a Hindu" })).body).toMatchObject({ code: "private" });
    expect((await go("DELETE", at)).body).toEqual({ ok: true });
    expect((await go("DELETE", at)).status).toBe(404);
    expect((await go("DELETE", `${PORTRAIT_PATH}/lines/..%2F..`)).status).toBe(404);
    expect((await go("DELETE", PORTRAIT_PATH)).body).toEqual({ ok: true });
    expect((await go("GET", PORTRAIT_PATH)).body).toMatchObject({ on: false, total: 0 });
  });
});

describe("the page", () => {
  const walk = (n: Node | undefined, out: Node[] = []): Node[] => { if (!n) return out; out.push(n); for (const c of n.children ?? []) walk(c, out); return out; };
  const build = async (d: unknown, client: "phone" | "desktop" = "phone") => {
    const s = await buildBotsScreen({ screenId: SCREENS.youPortrait, client, params: {}, tzOffsetMinutes: IST, user: { id: ME }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } },
      fakeDeps({ jobs: [], tasks: [], api: { [`GET ${PORTRAIT_PATH}`]: d }, calls: [] }));
    return { s, words: walk(s.root!).map((n) => String(n.props?.content ?? "")).filter(Boolean), json: JSON.stringify(s) };
  };

  it("before their yes it says what is read, by whom, and what stays out, and has one button", async () => {
    const { words, json } = await build({ on: false, held: false, making: false, total: 0, countedAt: null, parts: [] });
    expect(words).toEqual(expect.arrayContaining(["What it reads", "What stays out", "Turn on my portrait", "What you dictate into other apps."]));
    expect(words.some((w) => w.includes("our AI partners read it"))).toBe(true);
    expect(json).not.toContain("Delete my portrait");
  });

  it("each line says how it is known; a guess is called one", async () => {
    const line = (id: string, part: string, text: string, mark: string, o = {}) => ({ id, part, text, mark, from: "chats", n: 4, first: NOW - 9 * DAY, last: NOW, mine: false, ...o });
    const { words } = await build({ on: true, held: false, making: false, total: 3, countedAt: NOW, parts: [
      { part: "thinking", lines: [line("l1abc", "thinking", "Decides fast once the options are laid out", "guess")] },
      { part: "drivers", lines: [line("l2abc", "drivers", "Wants to ship before March", "said", { mine: true, from: "you" })] },
      { part: "energy", lines: [line("energy.peak", "energy", "Most active from 9 pm to 12 am", "seen", { from: "counts" })] },
    ] });
    expect(words).toEqual(expect.arrayContaining(["A guess", "You wrote", "Seen", "How you decide", "From 4 things you said, from 21 Dec to 30 Dec. It may be wrong: fix it or delete it.", "Delete my portrait"]));
  });

  it("the way to it stands on Your space only where it is switched on here", async () => {
    const space = async () => JSON.stringify(await buildBotsScreen({ screenId: SCREENS.youSpace, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ME }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } },
      fakeDeps({ jobs: [], tasks: [], api: { "GET /v1/bots/you/space": { on: true, total: 0, sections: [] } }, calls: [] })));
    expect(await space()).toContain("Your portrait");
    const { resetConfigForTests } = await import("../src/config.js");
    process.env.PERSON_PORTRAIT = "false"; resetConfigForTests();
    try { expect(await space()).not.toContain("Your portrait"); } finally { process.env.PERSON_PORTRAIT = "true"; resetConfigForTests(); }
  });
});
afterEach(() => vi.useRealTimers());
