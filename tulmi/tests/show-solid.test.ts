/**
 * A THING IN 3D UNDER AN ANSWER (src/show/solid, docs/show.md section 13):
 *
 *   - what a model wrote is read part by part: what is wrong goes alone, what is left works (gears that mesh, a rod that keeps its length)
 *   - what was kept with an answer is read back whole or not at all
 *   - the engine keeps it on its canvas from every side, hides what is behind, and never draws more than it has room for
 *   - the live page runs its own script and nothing else; the thing is in the part of the address that is never sent
 *   - the drawings worker may ask for one, and a bot may (draw_3d); either way another model builds it, and an answer is never lost to it
 *   - on the screen one runs at a time, the newest until another is tapped; a build with no live page gets the dots
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { ALICE, brain, def, rig, toolCall } = await import("./bots-rig.js");
const { resetConfigForTests } = await import("../src/config.js");
const { checkSolid, keptSolid } = await import("../src/show/solid/check.js");
const { pack, SOLID_LIMITS } = await import("../src/show/solid/types.js");
const { solidEngine } = await import("../src/show/solid/engine.js");
const { solidHeight, solidPic } = await import("../src/show/solid/pic.js");
const { registerSolidPage, solidPage, solidUrl } = await import("../src/show/solid/page.js");
const { buildSolid, SOLID_CAP_PAISE } = await import("../src/show/solid/build.js");
const { checkShown, keptShown } = await import("../src/show/check.js");
const { drawFor } = await import("../src/show/design.js");
const { Seen } = await import("../src/show/links.js");
const { showNodes, solidTurn } = await import("../src/experience/bots/show.js");
const { ctxFor } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");

const GEARS = { label: "Two gears", seconds: 4, view: [0, 0], parts: [
  { name: "a", shape: "gear", size: [2, 0.4], teeth: 12, axis: "z", move: { do: "spin", turns: 2 }, tag: "Small" },
  { name: "b", shape: "gear", size: [9, 0.4], teeth: 24, meshes: "a", at: [1, 0, 0] },
] };
const ENGINE = { label: "Crank and piston", seconds: 3, parts: [
  { name: "crank", shape: "cylinder", size: [2, 0.3], axis: "z", move: { do: "spin", turns: 1 } },
  { name: "pin", shape: "cylinder", size: [0.3, 0.6], axis: "z", at: [0, 0.7, 0.2], on: "crank" },
  { name: "piston", shape: "cylinder", size: [1.4, 1], at: [0, 3, 0.2], move: { do: "push", with: "pin", axis: "y" }, tag: "Piston" },
  { shape: "rod", size: 0.2, from: "pin", to: "piston" },
  { shape: "turned", tone: "glass", at: [0, 2.5, 0.2], line: [[0.8, -1], [0.8, 1.6]] },
] };
const spec = (raw: unknown) => { const s = checkSolid(raw); if (!s) throw new Error("nothing was built"); return s; };

describe("what a model wrote", () => {
  it("makes gears that mesh: one size of tooth, the right distance, the other way round in the ratio of their teeth", () => {
    const [a, b] = spec(GEARS).parts;
    expect(b!.size[0]! / 26).toBeCloseTo(a!.size[0]! / 14, 6);
    expect(Math.hypot(b!.at[0] - a!.at[0], b!.at[1] - a!.at[1])).toBeCloseTo(((2 / 14) * (12 + 24)) / 2, 6);
    expect(a!.moves).toEqual([{ do: "spin", axis: [0, 0, 1], turns: 2 }]);
    expect(b!.moves).toEqual([{ do: "spin", axis: [0, 0, 1], turns: -1 }]);
    expect(b!.axis).toBe("z");
  });

  it("drops what is wrong alone: an unknown shape, a plate with no outline, a rod that joins nothing, a formula that is not one", () => {
    const s = spec({ parts: [
      { shape: "box", size: [1, 2, 3], move: { do: "explode" }, on: "nobody", tone: "red" }, { shape: "dragon" }, { shape: "plate" }, { shape: "rod", from: "x", to: "y" },
      { shape: "sheet", size: [4, 4], height: "process.exit(1)" }, { shape: "tube", curve: { x: "fetch('x')", y: "t", z: "t" } }, "box", null, { shape: "ball", size: "oops", at: ["1", 2, null] },
    ] });
    expect(s.parts).toEqual([{ shape: "box", size: [1, 2, 3], at: [0, 0, 0] }, { shape: "ball", size: [1, 1, 1], at: [1, 2, 0] }]);
    for (const none of [null, {}, { parts: [] }, { parts: "box" }, { parts: [{ shape: "point" }] }]) expect(checkSolid(none), JSON.stringify(none)).toBeNull();
  });

  it("lets go of parts that lean on each other, so nothing is ever placed by itself", () => {
    const s = spec({ parts: [{ name: "a", shape: "box", on: "b" }, { name: "b", shape: "box", on: "c" }, { name: "c", shape: "box", on: "a", move: { do: "push", with: "b" } }, { name: "d", shape: "box", on: "d" }] });
    for (let i = 0; i < s.parts.length; i++) { const been = new Set<number>(); for (let k: number | undefined = i; k !== undefined; k = s.parts[k]!.on) { expect(been.has(k)).toBe(false); been.add(k); } }
    expect(s.parts[3]!.on).toBeUndefined();
  });

  it("holds every number, name and count to its limit, and the whole to what an address can carry", () => {
    const many = spec({ seconds: 1e9, view: [9999, -9999], parts: [
      { name: "x", shape: "box", size: [1e12, -3, 0], at: [1e12, 0, 0], tag: `<b>${"long ".repeat(20)}`, copies: { count: 9999, around: "y" }, move: Array.from({ length: 9 }, () => ({ do: "spin", turns: 1e9 })) },
      ...Array.from({ length: 200 }, (_v, i) => ({ shape: "tube", size: 0.1, tag: `t${i}`, curve: { x: `sin(t*tau*${i})`, y: "t*9", z: `cos(t*tau*${i})` } })),
    ] });
    expect(many.seconds).toBe(30);
    expect(many.parts[0]!.size.every((x) => x > 0 && x <= SOLID_LIMITS.size)).toBe(true);
    expect(many.parts[0]!.tag).not.toMatch(/[<>]/);
    expect(many.parts[0]!.copies!.n).toBe(SOLID_LIMITS.copies);
    expect(many.parts[0]!.moves).toHaveLength(SOLID_LIMITS.moves);
    expect(many.parts.filter((p) => p.tag).length).toBeLessThanOrEqual(SOLID_LIMITS.tags);
    expect(JSON.stringify(pack(many)).length).toBeLessThanOrEqual(SOLID_LIMITS.packed);
    expect(solidUrl(many).length).toBeLessThan(8_000);
  });

  it("copies a rod like any other part: spokes from a hub, rungs that wind as they climb", () => {
    const wheel = spec({ parts: [
      { name: "wheel", shape: "ring", size: [2, 0.1], axis: "z", move: { do: "spin", turns: 1, axis: "z" } }, { name: "hub", shape: "cylinder", size: [0.2, 0.2], on: "wheel", axis: "z" },
      { shape: "rod", size: [0.02], from: "hub", to: [0, 1, 0], on: "wheel", copies: { count: 12, around: "z" } }, { shape: "rod", size: [0.02], from: [0, 0, 0], to: [0, 1, 0], on: "wheel" },
    ] });
    expect(wheel.parts[2]).toEqual({ shape: "tube", size: [0.02], at: [0, 0.5, 0], on: 0, lines: [[0, -0.5, 0, 0, 0.5, 0]], copies: { n: 12, around: [0, 0, 1] } });
    expect(wheel.parts[3]!.shape).toBe("rod");
    const rungs = spec({ parts: [{ shape: "rod", size: [0.05], from: [-1, 0, 0], to: [1, 0, 0], copies: { count: 10, around: "y", degrees: 36, step: [0, 0.5, 0] } }] });
    expect(rungs.parts[0]!.copies).toEqual({ n: 10, around: [0, 1, 0], degrees: 36, step: [0, 0.5, 0] });
    expect(keptSolid(JSON.parse(JSON.stringify(rungs)))).toEqual(rungs);
    // Seen from above they fan out all round; without the winding they would lie in one line.
    const e = solidEngine(pack(rungs), 300, 300, 600), n = e.frame({ yaw: 0, pitch: Math.PI / 2, at: 0 });
    let deep = 0;
    for (let i = 0; i < n; i++) deep = Math.max(deep, Math.abs(e.out[i * 5 + 1]! - 150));
    expect(deep).toBeGreaterThan(90);
  });

  it("turns a thing round what carries it, whichever way a model says where that is", () => {
    const blades = (about: unknown): unknown => spec({ parts: [
      { name: "tower", shape: "box", size: [1, 8, 1], at: [0, 4, 0] }, { name: "nacelle", shape: "box", size: [1, 1, 2], at: [0, 4.2, 0], on: "tower" }, { name: "hub", shape: "ball", size: [0.5], at: [0, 0, 1.2], on: "nacelle" },
      { shape: "box", size: [0.3, 4, 0.1], at: [0, 2.2, 0], on: "hub", copies: { count: 3, around: "z", about }, move: { do: "spin", axis: "z", about } },
    ] }).parts[3];
    const right = blades([0, 0, 0]);
    for (const about of ["hub", [0, 0, 1.2], [0, 8.2, 1.2]]) expect(blades(about), JSON.stringify(about)).toEqual(right);
    expect(blades([0, 1, 0])).toMatchObject({ copies: { about: [0, 1, 0] } });
  });

  it("lets a rod between two things that move just follow them, and writes a name once however many parts have it", () => {
    const s = spec({ parts: [
      { name: "a", shape: "ball", size: [1], tag: "ball", move: { do: "slide", by: [0, 1, 0] } }, { name: "b", shape: "ball", size: [1], at: [3, 0, 0], tag: "Ball" },
      { shape: "rod", size: [0.1], from: "a", to: "b", copies: { count: 5, step: [0, 0, 1] } },
    ] });
    expect(s.parts[2]).toEqual({ shape: "rod", size: [0.1], at: [0, 0, 0], ends: [0, 1] });
    expect(s.parts.map((p) => p.tag)).toEqual(["ball", undefined, undefined]);
  });

  it("keeps of a curve only the points it needs", () => {
    const line = (curve: object) => spec({ parts: [{ shape: "tube", size: 0.1, curve }] }).parts[0]!.lines![0]!.length / 3;
    expect(line({ x: "t*9", y: "0", z: "0" })).toBe(2);
    expect(line({ x: "cos(t*tau)", y: "0", z: "sin(t*tau)" })).toBeLessThan(45);
  });
});

describe("what was kept with an answer", () => {
  it("comes back as it was, through the same door every drawing does", () => {
    for (const raw of [GEARS, ENGINE]) {
      const block = { type: "solid" as const, spec: spec(raw), label: raw.label };
      expect(keptShown(JSON.parse(JSON.stringify({ blocks: [block] })))).toEqual({ blocks: [block] });
    }
  });

  it("is nothing when any of it is not right: it is drawn by an engine that trusts it", () => {
    const good = (): Record<string, any> => JSON.parse(JSON.stringify(spec(ENGINE)));
    expect(keptSolid(good())).not.toBeNull();
    const bad: Array<[string, (s: Record<string, any>) => void]> = [
      ["a shape we do not have", (s) => { s.parts[0].shape = "constructor"; }], ["a place that is words", (s) => { s.parts[0].at = ["0", 0, 0]; }],
      ["a part riding on itself", (s) => { s.parts[0].on = 0; }], ["a part riding on none", (s) => { s.parts[1].on = 99; }], ["an endless line", (s) => { s.parts[4].lines = [Array(5000).fill(0)]; }],
      ["a rod with no ends", (s) => { delete s.parts[3].ends; }], ["copies without end", (s) => { s.parts[0].copies = { n: 1e9, step: [1, 0, 0] }; }], ["no parts", (s) => { s.parts = []; }],
      ["a sheet short of heights", (s) => { s.parts[0] = { shape: "sheet", size: [1, 1], at: [0, 0, 0], heights: { across: 9, y: [1] } }; }], ["a number that is none", (s) => { s.seconds = null; }],
    ];
    for (const [what, spoil] of bad) { const s = good(); spoil(s); expect(keptSolid(s), what).toBeNull(); }
  });

  it("is one an answer", () => {
    const b = { type: "solid", spec: spec(GEARS) };
    expect(checkShown({ blocks: [b, b, { type: "divider" }] }, { seen: { has: () => false } })!.blocks.map((x) => x.type)).toEqual(["solid", "divider"]);
  });
});

describe("the engine", () => {
  const inside = (raw: unknown, w = 312, h = 260): void => {
    const e = solidEngine(pack(spec(raw)), w, h, 1_200);
    for (const yaw of [-2, 0, 0.9, 3]) for (const pitch of [-1.2, 0.3, 1.3]) for (const at of [0, 0.37]) {
      const n = e.frame({ yaw, pitch, at });
      expect(n).toBeGreaterThan(20);
      expect(n).toBeLessThanOrEqual(e.dots);
      for (let i = 0; i < n * 5; i += 5) if (!(e.out[i]! > -3 && e.out[i]! < w + 3 && e.out[i + 1]! > -3 && e.out[i + 1]! < h + 3 && e.out[i + 2]! > 0 && e.out[i + 3]! <= 1.0001)) throw new Error(`a dot is off its canvas: ${[...e.out.slice(i, i + 5)]}`);
    }
  };

  it("keeps the whole thing on its canvas from every side, all through its movement", () => { inside(GEARS); inside(ENGINE); });

  it("works the piston from the crank: up at the top of the turn, down at the bottom, always as far from the pin", () => {
    const e = solidEngine(pack(spec(ENGINE)), 300, 300, 600), y = (at: number): number => { e.frame({ yaw: 0, pitch: 0, at }); return e.tags()[0]!.y; };
    expect(y(0.5) - y(0)).toBeGreaterThan(20);
    expect(Math.abs(y(1) - y(0))).toBeLessThan(0.01);
    expect(Math.abs(y(0.25) - y(0.75))).toBeLessThan(0.5);
  });

  it("does not draw what is behind", () => {
    const ball = { shape: "ball", size: 1, at: [0, 0, -3] }, wall = { shape: "box", size: [4, 4, 0.2] };
    const count = (parts: unknown[]): number => solidEngine(pack(spec({ parts })), 300, 300, 900).frame({ yaw: 0, pitch: 0, at: 0 });
    const both = solidEngine(pack(spec({ parts: [wall, { ...ball, tag: "Ball" }] })), 300, 300, 900);
    both.frame({ yaw: 0, pitch: 0, at: 0 });
    expect(both.tags()[0]!.back).toBe(true);
    both.frame({ yaw: Math.PI, pitch: 0, at: 0 });
    expect(both.tags()[0]!.back).toBe(false);
    expect(count([{ ...wall, tone: "glass" }, ball])).toBeGreaterThan(count([wall, ball]));
  });

  it("keeps a turning wheel's name where it is", () => {
    for (const [axis, turns] of [["x", 3], ["y", -2], ["z", 1]] as const) {
      const e = solidEngine(pack(spec({ parts: [{ shape: "ring", size: [2, 0.2], axis, tag: "wheel", move: { do: "spin", turns, axis } }, { shape: "box", size: [1, 1, 1], at: [3, 0, 0] }] })), 300, 300, 800);
      const at = (t: number) => { e.frame({ yaw: 0.6, pitch: 0.4, at: t }); const { x, y } = e.tags()[0]!; return { x, y }; };
      const first = at(0);
      for (const t of [0.13, 0.41, 0.77]) { expect(at(t).x).toBeCloseTo(first.x, 2); expect(at(t).y).toBeCloseTo(first.y, 2); }
    }
  });

  it("makes a still picture a chat can hold, the same one each time", () => {
    const s = spec(GEARS), h = solidHeight(s, 312), pic = solidPic(s, 312, h);
    expect(h).toBeGreaterThan(150);
    expect(h).toBeLessThanOrEqual(312);
    expect(pic.d.length % 5).toBe(0);
    expect(pic.d.length / 5).toBeGreaterThan(200);
    expect(pic.d.length / 5).toBeLessThan(1_800);
    expect(solidPic(spec(GEARS), 312, h)).toBe(pic);
    // A box of gears, nearly all of it edges, is held to the same: a chat carries every one of these dots.
    const box = spec({ parts: Array.from({ length: 12 }, (_v, i) => ({ shape: "gear", size: [3, 0.6, 1], teeth: 40, at: [(i % 4) * 3, Math.floor(i / 4) * 3, 0], axis: "z" })) });
    expect(solidPic(box, 312, 260).d.length / 5).toBeLessThanOrEqual(1_011);
    expect(solidPic(box, 312, 260, 420).d.length / 5).toBeLessThanOrEqual(559);
  });
});

describe("the live page", () => {
  it("runs its own script and nothing else, and is kept for good", async () => {
    const app = Fastify();
    registerSolidPage(app);
    const url = new URL(solidUrl(spec(ENGINE)));
    const r = await app.inject({ url: url.pathname });
    await app.close();
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.headers["cache-control"]).toContain("immutable");
    const script = /<script>([\s\S]*)<\/script>/.exec(r.body)![1]!, csp = String(r.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(`script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'`);
    expect(csp).not.toMatch(/script-src[^;]*unsafe|connect-src|img-src/);
    expect(() => new Function(script)).not.toThrow();
    // Nothing the thing says is ever written into the page.
    expect(script).not.toMatch(/innerHTML|insertAdjacent|document\.write|eval\(|new Function|fetch\(|XMLHttp|localStorage|cookie/);
  });

  it("is handed the thing after the #, which no browser sends", () => {
    const s = spec(ENGINE), url = new URL(solidUrl(s));
    expect(url.protocol).toBe("https:");
    expect(url.search).toBe("");
    expect(JSON.parse(Buffer.from(url.hash.slice(1), "base64url").toString("utf8"))).toEqual(JSON.parse(JSON.stringify(pack(s))));
    expect(solidPage()).not.toContain("Piston");
  });
});

describe("who builds it", () => {
  const long = "A piston goes up and down in its cylinder, and the crank under it turns that into a turning. ".repeat(4), seen = new Seen();
  const wants = (extra: unknown[] = []) => ({ json: { blocks: [{ type: "solid", what: "a crank pushing a piston" }, ...extra] } });

  it("the drawings worker asks for it, and a stronger model builds it: on the tier that writes code, thinking in its plan, held to its cap", async () => {
    const b = brain((s: { purpose: string }) => (s.purpose === "bot.solid" ? { json: { plan: "p", ...ENGINE } } : wants([{ type: "suggest", items: ["What about valves?"] }])) as never);
    let paid = 0;
    const shown = await drawFor({ call: b.call, userId: "u1", leftPaise: 900, solid: { leftPaise: 900, spent: (p) => { paid += p; } } }, { asked: "how does an engine work?", answer: long, seen });
    expect(shown!.blocks.map((x) => x.type)).toEqual(["solid", "suggest"]);
    expect(shown!.blocks[0]).toEqual({ type: "solid", spec: spec(ENGINE), label: "Crank and piston" });
    const sent = b.of("bot.solid")[0]!;
    expect(sent.tier).toBe("code");
    expect(sent.capPaise).toBe(SOLID_CAP_PAISE);
    expect(sent.user).toContain("a crank pushing a piston");
    expect(sent.user).toContain("how does an engine work?");
    expect(paid).toBeGreaterThan(0);
  });

  it("the rest of the drawing stands when it could not be built, was not to be, or the bot is having its own built", async () => {
    const broken = brain((s: { purpose: string }) => (s.purpose === "bot.solid" ? { json: { parts: [{ shape: "dragon" }] } } : wants([{ type: "divider" }])) as never);
    const at = { asked: "q", answer: long, seen };
    expect((await drawFor({ call: broken.call, userId: "u1", leftPaise: 900, solid: { leftPaise: 900 } }, at))!.blocks).toEqual([{ type: "divider" }]);
    const none = brain(() => wants([{ type: "divider" }]) as never);
    expect((await drawFor({ call: none.call, userId: "u1", leftPaise: 900 }, at))!.blocks).toEqual([{ type: "divider" }]);
    const own = brain(() => wants([{ type: "draw", width: 9, height: 9, shapes: [{ circle: [4, 4, 2] }] }, { type: "divider" }]) as never);
    expect((await drawFor({ call: own.call, userId: "u1", leftPaise: 900, solid: { leftPaise: 900 } }, { ...at, solid: "a crank" }))!.blocks).toEqual([{ type: "divider" }]);
    expect(own.sent[0]!.user).toContain("Already drawn, in 3D:");
    expect([...none.of("bot.solid"), ...own.of("bot.solid")]).toHaveLength(0);
  });

  it("gives up on a slow one, and never throws", async () => {
    const down = brain(() => { throw new Error("down"); });
    expect(await buildSolid({ call: down.call, userId: "u1", leftPaise: 900 }, { asked: "q", what: "a gear" })).toBeNull();
    const never = (() => new Promise(() => undefined)) as never;
    expect(await buildSolid({ call: never, userId: "u1", leftPaise: 900, waitMs: 20 }, { asked: "q", what: "a gear" })).toBeNull();
    expect(await buildSolid({ call: never, userId: "u1", leftPaise: 0 }, { asked: "q", what: "a gear" })).toBeNull();
  });
});

describe("a bot that is asked for one", () => {
  beforeEach(() => { process.env.BOT_SHOW = "true"; resetConfigForTests(); });
  afterEach(() => { delete process.env.BOT_SHOW; resetConfigForTests(); });
  type Sent = { purpose: string; tools: Array<{ name: string }>; tier: string };
  const model = (built: unknown) => (s: Sent, n: number) => (s.purpose === "bot.solid" ? { json: built } : s.purpose === "bot.show" ? { json: { blocks: [] } }
    : n === 0 ? { toolCalls: [toolCall("draw_3d", { what: "a crank pushing a piston" })] } : "There it is.") as never;
  const ask = async (built: unknown, o: Record<string, unknown> = { draw: true }) => {
    const r = await rig(model(built) as never);
    const bot = (await r.bots.create(ALICE, def({ slug: "buddy" }))).bot;
    return { r, bot, a: await r.bots.ask(ALICE, "buddy", { message: "show me a piston in 3d", ...o }) };
  };

  it("draws it under a short answer, first, and pays for it", async () => {
    const { r, a } = await ask({ plan: "p", ...ENGINE });
    expect(a.text).toBe("There it is.");
    expect(a.show!.blocks[0]).toEqual({ type: "solid", spec: spec(ENGINE), label: "Crank and piston" });
    expect(r.model.of("bot.solid")).toHaveLength(1);
    expect(a.tools).toContain("draw_3d");
    expect(a.paise).toBe(r.model.sent.length * 4);
  });

  it("says so where it would have been when it could not be built", async () => {
    const { a } = await ask({ parts: [] });
    expect(a.show!.blocks).toEqual([{ type: "text", style: "meta", text: expect.stringMatching(/3D drawing didn't come out/) }]);
  });

  it("has it only where the answer is drawn, and by itself it is no reason for a stronger model", async () => {
    const plain = await rig((() => "Hello.") as never);
    const bot = (await plain.bots.create(ALICE, def({ slug: "buddy" }))).bot;
    const { key } = await plain.bots.createKey(ALICE, bot.slug, "site");
    await plain.bots.askWithKey(`Bearer ${key}`, bot.slug, { message: "hi" });
    await plain.bots.ask(ALICE, "buddy", { message: "hi" });
    await plain.bots.ask(ALICE, "buddy", { message: "hi", draw: true });
    const [byKey, unseen, drawn] = plain.model.of("bot.run") as unknown as Sent[];
    const names = (s: Sent) => s.tools.map((t) => t.name);
    expect(names(byKey!)).not.toContain("draw_3d");
    expect(names(unseen!)).not.toContain("draw_3d");
    expect(names(drawn!)).toContain("draw_3d");
    expect(drawn!.tier).toBe(unseen!.tier);
  });
});

describe("on the screen", () => {
  const block = { type: "solid" as const, spec: spec(ENGINE), label: "Crank and piston" }, shown = { blocks: [block] };
  const turn = "44444444-4444-4444-8444-444444444444", o = { slug: "buddy", turn, live: true };
  const live = (client: "phone" | "desktop") => ctxFor("bots.chat", client, undefined, { can: new Set(["BotsKit", "BotsMotion", "LiveView"]) });
  const typeOf = (nodes: unknown[], type: string) => walk({ type: "Stack", children: nodes as never }).filter((n) => n.type === type);

  it("is live on a build with LiveView, and dots on one without; the kit's own parts on both", () => {
    for (const client of ["phone", "desktop"] as const) {
      const nodes = showNodes(live(client), shown, o), page = typeOf(nodes, "LiveView");
      expect(lintTree({ type: "Stack", children: nodes }), client).toEqual([]);
      expect(page).toHaveLength(1);
      expect(page[0]!.props!.url).toBe(solidUrl(block.spec));
      expect(page[0]!.props!.title).toBe("Crank and piston");
      const old = showNodes(ctxFor("bots.chat", client), shown, { ...o, fresh: true });
      expect(lintTree({ type: "Stack", children: old }), client).toEqual([]);
      expect(typeOf(old, "LiveView")).toHaveLength(0);
      expect(typeOf(old, "SVG").length).toBeGreaterThan(0);
    }
  });

  it("runs one in a chat: the newest until another is tapped, and the dots again when its page will not open", () => {
    const turns = [{ id: "a", show: shown }, { id: "b", show: shown }, { id: "c", show: null }];
    expect(solidTurn(turns)).toBe("b");
    const opens = (turnId: string): string => JSON.stringify(walk({ type: "Stack", children: showNodes(live("phone"), shown, { ...o, turn: turnId, live: false, solid: "b" }) as never }).filter((n) => n.visibleIf).map((n) => n.visibleIf));
    expect(opens("b")).toContain('{"falsy":"solid.open"}');
    expect(opens("a")).not.toContain('{"falsy":"solid.open"}');
    const all = JSON.stringify(showNodes(live("phone"), shown, { ...o, turn: "a", live: false, solid: "b" }));
    expect(all).toContain('"path":"solid.open","value":"a.0"');
    expect(all).toContain('"onError"');
    expect(all).toContain('"path":"solid.bad","value":"a.0"');
  });

  it("offers it by name when the screen has no dots left to give", () => {
    const nodes = showNodes(live("phone"), shown, { ...o, live: false, solid: "z", budget: { left: 5 } });
    expect(JSON.stringify(nodes)).toContain("See it in 3D: Crank and piston");
  });
});
