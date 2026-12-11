/**
 * A PICTURE IS UNDERSTOOD BEFORE IT IS DRAWN (src/cinema/pictures.ts understandPicture, docs/cinema.md §7), every model faked:
 *
 *   - no treatment at a draft or with the setting off: the brief's call and the eye's call are exactly what they were
 *   - light at standard, deep at premium or with a photo; the treatment reaches the brief; the checks reach the eye
 *   - a picture that misses a check loses to one that does not; the retry is told what was missed
 *   - a call that fails or answers nonsense changes nothing and stops nothing; its cost is counted
 *   - what is kept reads back; the person is shown how it was read, never a model or a mark
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA_TREATMENT = "auto"; });

import { CinemaService, type CinemaDeps } from "../src/cinema/service.js";
import { MemoryCinemaStore } from "../src/cinema/store.js";
import { resetConfigForTests } from "../src/config.js";
import { makePicture, parseImageVerdict, readAsk, readKept, understandPicture, type PictureDeps } from "../src/cinema/pictures.js";
import { holdPaise } from "../src/cinema/treatment/hold.js";
import type { Think } from "../src/cinema/plan.js";
import { normalize, TOKENS } from "../src/cinema/treatment/index.js";
import { imageModels } from "./cinema-rig.js";

const ANSWER = {
  craft: "product-photograph", purpose: "make a shopper want the speaker at a glance", viewer: "people scrolling a shop page",
  must: ["matte black"], assumed: ["pale concrete floor"], idea: "one speaker on concrete, side-lit, nothing else in the frame",
  why: "the product is the whole message", accept: ["the speaker is matte black", "nothing else competes with it"],
};
const T = normalize(ANSWER, "picture", "light")!;
const READ = { kind: "product", text: null, aspect: "1:1", prompt: "A matte black speaker on pale concrete", cast: [] };
const text = (u: unknown): string => (typeof u === "string" ? u : (u as { type: string; text?: string }[]).filter((p) => p.type === "text").map((p) => p.text ?? "").join("\n"));

interface Call { purpose: string; tier: string; reasoning?: string; maxTokens: number; role: string; user: string; capPaise: number }

/** A service with a fake `think`: what each purpose answers is the test's to say. */
function rig(answer: (c: Call) => unknown, mode = "auto") {
  process.env.CINEMA_TREATMENT = mode;
  resetConfigForTests();
  const calls: Call[] = [];
  const charged: number[] = [];
  const store = new MemoryCinemaStore();
  const blobs = new Map<string, Buffer>();
  const think = (): Think => async (q) => {
    const c: Call = { purpose: q.purpose, tier: q.tier, ...(q.reasoning ? { reasoning: q.reasoning } : {}), maxTokens: q.maxTokens, role: q.role, user: text(q.user), capPaise: q.capPaise };
    calls.push(c);
    const a = answer(c);
    if (a instanceof Error) throw a;
    return { json: a, text: "", usd: q.purpose === "cinema.treatment.picture" ? 0.02 : 0.001 };
  };
  let n = 0;
  const deps = {
    store,
    blobs: { put: async (k: string, d: Buffer) => { blobs.set(k, d); }, get: async (k: string) => blobs.get(k) ?? null, delete: async (k: string) => { blobs.delete(k); } },
    think,
    models: async () => ({ video: [], image: imageModels(), jobs: [] }),
    media: { image: async () => ({ bytes: Buffer.from("png"), type: "image/png", usd: 0.04 }) },
    charge: (_u: string, usd: number) => charged.push(usd),
    aiAllowed: async () => true, allowance: async () => null, notify: async () => undefined, live: () => undefined,
    fx: 88, filmMaxPaise: 1_000_000, dailyPaise: 1_000_000, now: () => 1_800_000_000_000, log: () => undefined, id: () => `id${++n}`,
  } as unknown as CinemaDeps;
  return { svc: new CinemaService(deps), calls, charged, store };
}

const defaults = (c: Call): unknown => {
  if (c.purpose === "cinema.treatment.picture") return ANSWER;
  if (c.purpose === "cinema.picture.read") return READ;
  return { scores: { match: 9, quality: 9, text: 10, identity: 10 }, missed: [] };
};
const of = (calls: Call[], purpose: string) => calls.filter((c) => c.purpose === purpose);

describe("when a picture is understood", () => {
  it("is not at a draft, and not with the setting off: the brief and the eye are asked exactly as they were", async () => {
    const draft = rig(defaults);
    await draft.svc.picture("u1", { words: "a speaker on concrete", tier: "draft" });
    const off = rig(defaults, "off");
    await off.svc.picture("u1", { words: "a speaker on concrete", tier: "premium" });
    expect(of(draft.calls, "cinema.treatment.picture")).toHaveLength(0);
    expect(of(off.calls, "cinema.treatment.picture")).toHaveLength(0);
    const plain = [`Request: <<<a speaker on concrete>>>`, "No photos came with it."].join("\n");
    expect(of(draft.calls, "cinema.picture.read")[0]!.user).toBe(plain);
    expect(of(draft.calls, "cinema.picture.check")[0]!.user).toBe("Asked for: a speaker on concrete\nNo words were required.");
    expect(of(off.calls, "cinema.picture.read")[0]!.user).toBe(plain);
    expect(of(off.calls, "cinema.picture.check")[0]!.user).toBe("Asked for: a speaker on concrete\nNo words were required.");
    resetConfigForTests();
  });

  it("is light at standard and deep with a photo of theirs, both on a reasoning model at a small price; premium is the strong model's; each capped at its own worst case", async () => {
    const own = (c: { tier: string; maxTokens: number; user: unknown }) => holdPaise({ tier: c.tier as "code" | "strong", maxTokens: c.maxTokens, user: c.user as string });
    const std = rig(defaults);
    await std.svc.picture("u1", { words: "a speaker on concrete", tier: "standard" });
    const light = of(std.calls, "cinema.treatment.picture")[0]!;
    expect(light).toMatchObject({ tier: "code", reasoning: "low", role: "cinema_treatment", maxTokens: TOKENS.light });
    expect(light.capPaise).toBe(own(light));
    const prem = rig(defaults);
    await prem.svc.picture("u1", { words: "a speaker on concrete", tier: "premium" });
    const strong = of(prem.calls, "cinema.treatment.picture")[0]!;
    expect(strong).toMatchObject({ tier: "strong", reasoning: "high", maxTokens: TOKENS.strong });
    expect(strong.capPaise).toBe(own(strong));
    const photo = rig(defaults);
    await photo.svc.picture("u1", { words: "make it night", tier: "standard", photos: [{ url: "data:image/png;base64,AAAA", type: "image/png" }] });
    const ask = of(photo.calls, "cinema.treatment.picture")[0]!;
    expect(ask).toMatchObject({ tier: "code", reasoning: "high", maxTokens: TOKENS.deep });
    expect(ask.user).toContain("a photo they sent");
  });

  it("is told it is the first step of a 3D idea, when it is", async () => {
    const r = rig(defaults);
    await r.svc.picture("u1", { words: "a brass lamp", tier: "standard", for3d: true });
    expect(of(r.calls, "cinema.treatment.picture")[0]!.user).toContain("built in 3D afterwards");
  });
});

describe("what the treatment reaches", () => {
  it("is in the brief's call, and its checks are in the eye's call, which answers which were missed", async () => {
    const r = rig(defaults);
    await r.svc.picture("u1", { words: "a speaker on concrete", tier: "standard" });
    const read = of(r.calls, "cinema.picture.read")[0]!.user;
    expect(read).toContain("make a shopper want the speaker at a glance");
    expect(read).toContain("It has worked when: the speaker is matte black; nothing else competes with it.");
    const check = of(r.calls, "cinema.picture.check")[0]!.user;
    expect(check).toContain("1. the speaker is matte black");
    expect(check).toContain("2. nothing else competes with it");
  });

  it("is counted in the picture's cost", async () => {
    const a = rig(defaults, "off");
    await a.svc.picture("u1", { words: "a speaker on concrete" });
    const b = rig(defaults);
    await b.svc.picture("u1", { words: "a speaker on concrete" });
    expect(b.charged.reduce((x, y) => x + y, 0) - a.charged.reduce((x, y) => x + y, 0)).toBeCloseTo(0.02 + 0.001 * 0, 5);
  });

  it("is never what stops a picture: a call that fails, or answers nonsense, leaves it made as it always was", async () => {
    for (const bad of [new Error("provider down"), "no", { purpose: "" }]) {
      const r = rig((c) => (c.purpose === "cinema.treatment.picture" ? bad : defaults(c)));
      const p = await r.svc.picture("u1", { words: "a speaker on concrete" });
      expect(p.url).toMatch(/\/cinema\/pictures\//);
      expect(p.how).toBeUndefined();
      expect(of(r.calls, "cinema.picture.read")[0]!.user).toBe("Request: <<<a speaker on concrete>>>\nNo photos came with it.");
    }
  });

  it("is not asked when the day cannot hold it", async () => {
    const calls: string[] = [];
    const think: Think = async (q) => { calls.push(q.purpose); return { json: ANSWER, text: "" }; };
    const out = await understandPicture(think, { words: "x", tier: "standard", photos: 0, cast: [], mode: "auto", roomPaise: 10 });
    expect(out).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("the eye judges the purpose", () => {
  const rigM = (verdicts: unknown[]) => {
    const made: { model: string; prompt: string }[] = [];
    let v = 0;
    const deps: PictureDeps = {
      think: async () => ({ json: verdicts[Math.min(v++, verdicts.length - 1)], text: "", usd: 0.001 }),
      models: imageModels(),
      dataUrl: (b, t) => `data:${t};base64,${b.toString("base64")}`,
      make: async (o) => { made.push(o); return { bytes: Buffer.from(`img${made.length}`), type: "image/png", usd: 0.04 }; },
    };
    return { deps, made };
  };
  const scores = (m: number) => ({ match: m, quality: 9, text: 10, identity: 10 });
  const ask = { words: "a portrait", tier: "standard" as const, refs: [], ask: { kind: "portrait" as const, text: null, aspect: "1:1", prompt: "Ravi", cast: [] }, treatment: T };

  it("reads missed into the checks' own words, and a missed check is a failure however well it is made", () => {
    const v = parseImageVerdict({ scores: scores(10), missed: [2, 9, "x"] }, T)!;
    expect(v.missed).toEqual(["nothing else competes with it"]);
    expect(v.pass).toBe(false);
    expect(parseImageVerdict({ scores: scores(10), missed: [1] })!.pass).toBe(true);
    expect(parseImageVerdict({ scores: scores(10), missed: [] }, T)).toMatchObject({ pass: true, missed: [] });
  });

  it("prefers the candidate that misses fewer checks, before the scores", async () => {
    const { deps } = rigM([{ scores: scores(10), missed: [1] }, { scores: scores(7), missed: [] }]);
    const out = await makePicture(deps, ask);
    expect(out.bytes.toString()).toBe("img2");
    expect(out.missed).toEqual([]);
    expect(out.note).toBeNull();
  });

  it("tells the one more try what was missed, with the fix, and keeps what the chosen one still misses", async () => {
    const miss = { scores: scores(9), missed: [1], fix: "five fingers on each hand" };
    const { deps, made } = rigM([miss, miss, miss, miss]);
    const out = await makePicture(deps, ask);
    expect(made).toHaveLength(4);
    expect(made[2]!.prompt).toContain("five fingers on each hand");
    expect(made[2]!.prompt).toContain("The last attempt did not show: the speaker is matte black.");
    expect(made[0]!.prompt).not.toContain("did not show");
    expect(out.missed).toEqual(["the speaker is matte black"]);
  });

  it("is exactly what it was for a picture with no treatment", async () => {
    const { deps, made } = rigM([{ scores: scores(9), missed: [1] }]);
    const out = await makePicture(deps, { ...ask, treatment: null });
    expect(made).toHaveLength(2);
    expect(out.missed).toEqual([]);
    expect(out.verdict).toEqual({ scores: scores(9), issues: [], fix: null, pass: true });
  });
});

describe("what is kept and what is shown", () => {
  it("keeps the treatment and what is still missed with the picture, and reads it back", async () => {
    const r = rig((c) => (c.purpose === "cinema.picture.check" ? { scores: { match: 9, quality: 9, text: 10, identity: 10 }, missed: [2] } : defaults(c)));
    const p = await r.svc.picture("u1", { words: "a speaker on concrete", tier: "standard" });
    const row = await r.store.getPicture("u1", p.id);
    expect(row?.treatment?.purpose).toBe(ANSWER.purpose);
    expect(row?.missed).toEqual(["nothing else competes with it"]);
    expect(readKept({ t: row!.treatment, missed: row!.missed })?.treatment.idea).toBe(ANSWER.idea);
    expect(readKept("junk")).toBeNull();
    // The view carries words only.
    expect(p.how?.title).toBe("How I read it");
    expect(p.mayNotShow).toBe("It may not show: nothing else competes with it.");
    expect(JSON.stringify(p)).not.toMatch(/"model"|paise|treatment"/);
    expect((await r.svc.madeIn("u1", "none"))).toEqual([]);
  });

  it("is kept by the picture's store only as {t, missed}, and a store that cannot hold it still keeps the picture", async () => {
    const r = rig(defaults);
    const real = r.store.addPicture.bind(r.store);
    r.store.addPicture = async (p) => { if (p.treatment) throw new Error("no such column"); return real(p); };
    const p = await r.svc.picture("u1", { words: "a speaker on concrete" });
    expect(p.url).toMatch(/\/cinema\/pictures\//);
    expect(p.how).toBeUndefined();
  });

  it("reads the brief without a treatment as before, and with one adds only its text", async () => {
    const calls: string[] = [];
    const think: Think = async (q) => { calls.push(text(q.user)); return { json: READ, text: "" }; };
    await readAsk(think, "a speaker", { photos: 0, cast: [] });
    await readAsk(think, "a speaker", { photos: 0, cast: [], treatment: T });
    expect(calls[1]!.startsWith(calls[0]!)).toBe(true);
    expect(calls[1]!.length).toBeGreaterThan(calls[0]!.length);
  });
});

describe("what the person sees", () => {
  type Node = import("../../shared/types/sdui.js").Node;
  const draw = async (made: unknown[]) => {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
    const { walk, lintTree } = await import("../src/experience/bots/lint.js");
    const view = { session: { id: "s1", bot: "cinema", title: "a speaker", startedAt: 1_800_000_000_000, touchedAt: 1_800_000_000_000 }, turns: [], made };
    const deps = fakeDeps({ bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }], api: { "GET /v1/botsapp/bots/session/s1": view } });
    const built = await buildBotsScreen({ screenId: "bots.session", client: "phone", params: { s: "s1" }, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"]), desk: { pages: false, notes: false } }, deps);
    const texts = walk(built.root as Node).filter((n) => n.type === "Text").map((n) => String((n.props as { content?: unknown })?.content ?? ""));
    return { texts, lint: lintTree(built.root as Node, "phone"), all: JSON.stringify(built.root) };
  };

  it("says how it was read, quietly, and what it may not show, in plain words", async () => {
    const r = rig((c) => (c.purpose === "cinema.picture.check" ? { scores: { match: 9, quality: 9, text: 10, identity: 10 }, missed: [2] } : defaults(c)));
    const p = await r.svc.picture("u1", { words: "a speaker on concrete", session: "s1" });
    const [m] = await r.svc.madeIn("u1", "s1");
    const s = await draw([m]);
    expect(s.lint).toEqual([]);
    expect(s.texts).toContain("How I read it");
    expect(s.texts).toContain(ANSWER.purpose);
    expect(s.texts).toContain("It may not show: nothing else competes with it.");
    // Never a model, a prompt, a mark or a cost.
    expect(s.all).not.toMatch(/gemini|openai|flux|recraft|banana|paise|"scores"|prompt/i);
    expect(p.url).toBeTruthy();
  }, 30_000);

  it("draws neither for a picture that was not understood", async () => {
    const s = await draw([{ kind: "picture", id: "p1", at: 1_800_000_000_100, title: "a speaker", url: "/v1/cinema/media/p.png?exp=1&sig=x" }]);
    expect(s.lint).toEqual([]);
    expect(s.texts).not.toContain("How I read it");
    expect(s.texts.some((t) => t.startsWith("It may not show"))).toBe(false);
  });
});
