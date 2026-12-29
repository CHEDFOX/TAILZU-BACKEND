/**
 * A 3D CREATION IS UNDERSTOOD BEFORE IT IS PLANNED, AND ITS EYE JUDGES THE PURPOSE (src/cinema/scene/treat.ts, docs/cinema-3d.md 2b).
 * Every model call here is a fake and nothing is rendered by Blender.
 *
 *   - with the setting off, a failed call or an unusable answer, every prompt of the loop is byte for byte what it was before
 *   - light and deep by the rules of the treatment, and the money rule: deep falls to light and light to none as the room shrinks
 *   - what was understood reaches the plan, the scene call and (shortly) each prop; the checks reach the eye and only the whole scene's
 *   - a missed check fails the look, and is what the next fix round is told; no new round is made for it
 *   - its call's paise are counted with the rest, and it is made at most once: kept on the row, and a next version reuses it
 *   - the page shows "How I read it" and never a model, a prompt or a number
 */
import { describe, expect, it } from "vitest";

const { make } = await import("../src/cinema/scene/make.js");
const { depthWithin, costOf, propNote, BUILD_SHARE, readOf } = await import("../src/cinema/scene/treat.js");
const { stageLine } = await import("../src/cinema/scene/plan.js");
const { SceneService } = await import("../src/cinema/scene/service.js");
const { MemorySceneStore } = await import("../src/cinema/scene/store.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { compose } = await import("../src/principles/index.js");
const { tellMaker, tellEye, treatmentFrom } = await import("../src/cinema/treatment/index.js");
const { EYE_FIELD } = await import("../src/cinema/treatment/tell.js");
const { normalize, TOKENS } = await import("../src/cinema/treatment/understand.js");
const { cleanScene } = await import("../src/experience/bots/screens/bots/cinema3dData.js");
import type { Render } from "../src/cinema/scene/ports.js";
import type { SceneRecord } from "../src/cinema/scene/store.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const SCENE = {
  look: { engine: "cycles", samples: 64, width: 1280, height: 960, sky: "studio" },
  camera: { at: [3, -3, 1.6], to: [0, 0, 0.4], lens: 85 },
  lights: [{ kind: "key", power: 300 }],
  materials: { shell: { colour: "#1b1b1b", metallic: 0.2, roughness: 0.4 } },
  objects: [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 10, shadowOnly: true },
    { id: "box", shape: "cube", at: [0, 0, 0.4], size: 0.4, material: "shell" },
  ],
};
const PROP = { object: { id: "mug", shape: "cube", at: [0, 0, 0.1], size: 0.1, material: "shell" }, materials: { shell: { colour: "#1b1b1b", roughness: 0.4 } } };
const PATCH = { set: [{ id: "box", at: [0, 0, 0.5] }] };

const IDEA = "UNIQUE-IDEA: a straight-on hero with the label facing the camera";
const TREAT = {
  craft: "product-hero", purpose: "make the label readable on a shelf", viewer: "shoppers", must: ["a matte black bottle"], assumed: ["a white sweep"],
  idea: IDEA, why: "legible at thumbnail size", hazards: [{ risk: "glare on the label", plan: "a soft key from the side" }],
  accept: ["the label can be read", "the bottle stands whole on the floor"],
};

interface Seen { purpose: string; tier: string; reasoning?: string; user: string; system: string; maxTokens: number }

/** A fake model. Plans are given, verdicts in turn; the treatment answers `treat` (undefined: nothing; "throw": an error). */
function brain(o: {
  plan?: Record<string, unknown>;
  verdicts?: Array<Record<string, unknown>>;
  treat?: unknown;
  treatPaise?: number;
} = {}) {
  const seen: Seen[] = [];
  let look = 0;
  const call = async (input: unknown): Promise<unknown> => {
    const i = input as { purpose: string; tier: string; reasoning?: string; maxTokens: number; messages: Array<{ role: string; content: unknown }> };
    const last = i.messages[i.messages.length - 1]!;
    const parts = Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }];
    const user = parts.filter((p) => (p as { type: string }).type === "text").map((p) => (p as { text: string }).text).join("\n");
    seen.push({ purpose: i.purpose, tier: i.tier, ...(i.reasoning ? { reasoning: i.reasoning } : {}), user, system: String(i.messages[0]!.content), maxTokens: i.maxTokens });
    if (i.purpose.startsWith("cinema.treatment")) {
      if (o.treat === "throw") throw new Error("down");
      return { json: o.treat, paise: o.treatPaise ?? 7, model: "fake-treat" };
    }
    if (i.purpose === "cinema.eye") return { json: (o.verdicts ?? [{ ok: true }])[Math.min(look++, (o.verdicts ?? [{ ok: true }]).length - 1)], paise: 5, model: "fake-eye" };
    if (i.purpose === "cinema.plan") return { json: o.plan ?? { weight: "simple" }, paise: 0, model: "fake-plan" };
    if (i.purpose === "cinema.scene.fix" || i.purpose === "cinema.prop.fix") return { json: PATCH, paise: 4, model: "fake-fix" };
    if (i.purpose === "cinema.prop") return { json: PROP, paise: 10, model: "fake-prop" };
    return { json: SCENE, paise: 20, model: "fake-scene" };
  };
  return { call: call as never, seen };
}

const render = (): Render => async () => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" });
const ctxWith = (call: never) => ({ call, userId: ME, budget: { kind: "request" as const, paise: 100_000 } as never });
const DETAILED = { weight: "detailed", props: [{ name: "mug", what: "a mug, 0.1 m high, of ceramic" }], mood: "studio", shot: "straight on" };
const LONG = "A matte black bottle for a shelf, label facing the camera. ".repeat(6);

const run = (b: ReturnType<typeof brain>, o: Record<string, unknown> = {}) => make(ctxWith(b.call), { ask: "a matte black bottle", creation: "bottle", render: render(), store: null, ...o });
const users = (b: ReturnType<typeof brain>, purpose: string) => b.seen.filter((s) => s.purpose === purpose).map((s) => s.user);
const treatCalls = (b: ReturnType<typeof brain>) => b.seen.filter((s) => s.purpose.startsWith("cinema.treatment"));
const WITHOUT = (b: ReturnType<typeof brain>) => b.seen.filter((s) => !s.purpose.startsWith("cinema.treatment")).map((s) => [s.purpose, s.user]);

describe("with no treatment the loop is exactly what it was", () => {
  const verdicts = [{ ok: false, issues: ["the prop floats"], fix: "put it down" }, { ok: true }, { ok: false, issues: ["it floats"], fix: "put it down" }, { ok: true }];

  it("setting off: the plan's, scene's, prop's, fix's and eye's messages are the same bytes, and nothing is asked", async () => {
    const base = brain({ plan: DETAILED, verdicts });
    await run(base);
    const off = brain({ plan: DETAILED, verdicts });
    const made = await run(off, { understand: { mode: "off" } });
    expect(treatCalls(off).length).toBe(0);
    expect(WITHOUT(off)).toEqual(WITHOUT(base));
    expect(new Set(base.seen.map((s) => s.purpose))).toEqual(new Set(["cinema.plan", "cinema.prop", "cinema.prop.fix", "cinema.eye", "cinema.scene", "cinema.scene.fix"]));
    expect(made.treatment).toBeUndefined();
    expect(made.missed).toBeUndefined();
  });

  it("a failed call, a thrown one and an unusable answer change nothing and stop nothing", async () => {
    const base = brain({ plan: DETAILED, verdicts });
    const was = await run(base);
    for (const treat of [undefined, "throw", { craft: "product-hero" }, "not json at all", []]) {
      const b = brain({ plan: DETAILED, verdicts, treat });
      const made = await run(b, { understand: { mode: "auto" } });
      expect(treatCalls(b).length).toBe(1);
      expect(WITHOUT(b)).toEqual(WITHOUT(base));
      expect(made.ok).toBe(true);
      expect(made.why).toBe(was.why);
      expect(made.treatment).toBeUndefined();
    }
  });

  it("the stage names say nothing of it until a call is made", async () => {
    const stages: string[] = [];
    await run(brain(), { understand: { mode: "off" }, onStage: (s: { stage: string }) => stages.push(s.stage) });
    expect(stages).not.toContain("understand");
    expect(stageLine({ stage: "understand" })).toBe("Working out what it is for");
  });
});

describe("how much thinking, and what the money allows", () => {
  it("a short plain ask is light, a long one or one that names their own thing is deep; all on a reasoning model at a small price, which thinks briefly or hard", async () => {
    const light = brain({ treat: TREAT });
    await run(light, { understand: { mode: "auto" } });
    expect(treatCalls(light).map((s) => [s.tier, s.reasoning, s.purpose, s.maxTokens])).toEqual([["code", "low", "cinema.treatment.scene", TOKENS.light]]);

    const deep = brain({ treat: TREAT });
    await run(deep, { ask: LONG, understand: { mode: "auto" } });
    expect(treatCalls(deep).map((s) => [s.tier, s.reasoning, s.maxTokens])).toEqual([["code", "high", TOKENS.deep]]);

    const named = brain({ treat: TREAT });
    await run(named, { ask: "my chair on a plinth", understand: { mode: "auto" }, library: { list: [{ name: "chair", note: "a chair" }], files: {} } });
    expect(treatCalls(named)[0]!.reasoning).toBe("high");

    const forced = brain({ treat: TREAT });
    await run(forced, { understand: { mode: "deep" } });
    expect(treatCalls(forced)[0]!.reasoning).toBe("high");
  });

  it("the worst cases at the tiers' listed prices, and the rule they are held to", () => {
    const user = "x".repeat(10_000);
    const flashDeep = costOf("deep", user), flashLight = costOf("light", "x".repeat(2_000)), strongDeep = costOf("deep", user, "strong");
    // at the listed prices a deep read on a reasoning model at a small price fits a whole scene's default cap (400); the strong model's does not
    expect(flashDeep).toBeLessThan(400);
    expect(flashLight).toBeLessThan(flashDeep);
    expect(strongDeep).toBeGreaterThan(400 * 2);
    expect(BUILD_SHARE).toBe(0.5);
    const cost = { deep: 310, light: 110 };
    // on the code tier a call is made when its worst case fits what is left: its listed price is far above its bill
    expect(depthWithin("deep", { room: 400, cap: 400, ...cost })).toBe("deep");
    expect(depthWithin("deep", { room: 309, cap: 400, ...cost })).toBe("light");
    expect(depthWithin("deep", { room: 109, cap: 400, ...cost })).toBe("none");
    // the strong tier's listed price is its real one, so the build keeps half the cap against it
    const strong = { deep: 1_200, light: 110, thinker: "strong" as const };
    expect(depthWithin("deep", { room: 2_400, cap: 2_400, ...strong })).toBe("deep");
    expect(depthWithin("deep", { room: 2_399, cap: 2_400, ...strong })).toBe("light");
    expect(depthWithin("deep", { room: 400, cap: 400, ...strong })).toBe("light");
    expect(depthWithin("light", { room: 300, cap: 400, ...strong })).toBe("none");
    // none stays none, and no cap holds nothing back
    expect(depthWithin("none", { room: 9_999, cap: 9_999, ...cost })).toBe("none");
    expect(depthWithin("deep", { ...cost })).toBe("deep");
  });

  it("in the loop: the default cap gets the deep read; it falls to light and then to none as the cap shrinks, and the call is the creation's own", async () => {
    const depth = async (capPaise: number) => {
      const b = brain({ treat: TREAT });
      await run(b, { ask: LONG, capPaise, understand: { mode: "auto" } });
      return treatCalls(b).map((s) => s.reasoning);
    };
    expect(await depth(400)).toEqual(["high"]);
    expect(await depth(200)).toEqual(["low"]);
    expect(await depth(90)).toEqual([]);
  });

  it("never makes the treatment the reason a scene runs out of money: a cap that cannot hold it runs as before", async () => {
    const base = brain();
    const was = await run(base, { capPaise: 90 });
    const b = brain({ treat: TREAT });
    const made = await run(b, { capPaise: 90, understand: { mode: "deep" } });
    expect(treatCalls(b).length).toBe(0);
    expect(made.paise).toBe(was.paise);
    expect(made.why).toBe(was.why);
  });
});

describe("what it is told", () => {
  it("the plan and the scene call are told how it was read; the same words, the request still first", async () => {
    const b = brain({ treat: TREAT, plan: DETAILED, verdicts: [{ ok: false, issues: ["floats"], fix: "lower it" }, { ok: true }] });
    const made = await run(b, { understand: { mode: "auto" } });
    const t = made.treatment!;
    expect(t.craft).toBe("product-hero");
    const plan = users(b, "cinema.plan")[0]!;
    expect(plan).toContain(IDEA);
    expect(plan).toContain("make the label readable on a shelf");
    expect(plan.indexOf("<request>")).toBeLessThan(plan.indexOf(IDEA));
    expect(plan).toContain(tellMaker(t));
    for (const u of users(b, "cinema.scene")) expect(u).toContain(tellMaker(t));
    // the whole scene's call has it after the cinematographer's note and before the person's things
    expect(users(b, "cinema.scene")[0]!.indexOf("The cinematographer's note")).toBeLessThan(users(b, "cinema.scene")[0]!.indexOf(IDEA));
  });

  it("a prop is told what is fixed and the approach in a few lines, and not the craft's page, the hazards or the checks", async () => {
    const b = brain({ treat: TREAT, plan: DETAILED });
    const made = await run(b, { understand: { mode: "auto" } });
    const prop = users(b, "cinema.prop")[0]!;
    expect(prop).toContain(propNote(made.treatment));
    expect(prop).toContain(IDEA);
    expect(prop).toContain("a matte black bottle");
    expect(prop).not.toContain("Ruined by");
    expect(prop).not.toContain("glare on the label");
    expect(prop).not.toContain("It has worked when");
    expect(propNote(null)).toBe("");
  });

  it("the checks reach the eye for the whole scene, numbered, and not for a prop alone", async () => {
    const b = brain({ treat: TREAT, plan: DETAILED });
    const made = await run(b, { understand: { mode: "auto" } });
    const eyes = users(b, "cinema.eye");
    const alone = eyes.filter((u) => u.includes("ONE THING built on its own"));
    const whole = eyes.filter((u) => !u.includes("ONE THING built on its own"));
    expect(alone.length).toBeGreaterThan(0);
    expect(whole.length).toBeGreaterThan(0);
    for (const u of alone) expect(u).not.toContain("the label can be read");
    for (const u of whole) expect(u).toContain(tellEye(made.treatment));
    expect(tellEye(made.treatment)).toContain("1. the label can be read");
  });

  it("the eye's contract carries the field it answers with", () => {
    const system = compose("cinema_eye", [{ role: "user", content: "x" }])[0]!.content as string;
    expect(system).toContain(EYE_FIELD);
  });

  it("the picture's reading, the given and their library go to the understanding call in words", async () => {
    const b = brain({ treat: TREAT });
    await run(b, { reference: { bytes: PNG, mime: "image/png" }, understand: { mode: "auto", given: ["A turntable was asked"] }, library: { list: [{ name: "plinth", note: "a plinth" }], files: {} } });
    const u = treatCalls(b)[0]?.user;
    // no brief could be read from the fake's answer, so there is none; the rest is there, and no link or file
    expect(u).toContain("Already settled: A turntable was asked");
    expect(u).toContain("plinth");
    expect(u).not.toMatch(/base64|https?:/);
  });
});

describe("a missed check counts against the scene", () => {
  const verdicts = [{ ok: true, missed: [1] }, { ok: true, missed: [] }];

  it("an eye that says ok but missed a check is not happy; the next fix is told which, and then it is done", async () => {
    const b = brain({ treat: TREAT, verdicts });
    const made = await run(b, { understand: { mode: "auto" } });
    expect(made.rounds.length).toBe(2);
    expect(made.rounds[0]!.verdict).toMatchObject({ ok: false, missed: ["the label can be read"] });
    const fix = users(b, "cinema.scene.fix")[0]!;
    expect(fix).toContain("The last attempt did not show: the label can be read. Make these plainly so this time.");
    expect(fix.indexOf("This is what you built")).toBeLessThan(fix.indexOf("did not show"));
    expect(made.why).toBe("done");
    expect(made.missed).toBeUndefined();
  });

  it("a number that is no check's is dropped, and a check missed at the end is kept with the creation's result", async () => {
    const b = brain({ treat: TREAT, verdicts: [{ ok: true, missed: [9, "2", "x"] }] });
    const made = await run(b, { understand: { mode: "auto" }, rounds: 2 });
    // no new round is made for it: only the rounds the loop already allows
    expect(made.rounds.length).toBe(2);
    expect(made.why).toBe("rounds");
    expect(made.missed).toEqual(["the bottle stands whole on the floor"]);
    expect(made.ok).toBe(true);
  });

  it("without a treatment, 'missed' is not read at all", async () => {
    const b = brain({ verdicts: [{ ok: true, missed: [1] }] });
    const made = await run(b);
    expect(made.rounds.length).toBe(1);
    expect(made.why).toBe("done");
    expect(users(b, "cinema.eye")[0]).not.toContain("It has worked only if");
  });
});

describe("what it costs", () => {
  it("its paise are counted with every other call's", async () => {
    const base = await run(brain());
    const b = brain({ treat: TREAT, treatPaise: 7 });
    const made = await run(b, { understand: { mode: "auto" } });
    expect(made.paise).toBe(base.paise + 7);
  });
});

describe("kept, reused and shown", () => {
  function svc(call: never) {
    const store = new MemorySceneStore();
    const done: SceneRecord[] = [];
    const waiters: Array<() => void> = [];
    const s = new SceneService({
      store, blobs: new MemoryBlobStore(), render: render(), ready: async () => ({ ok: true, version: "4" }), capPaise: 400, call, treatment: "auto",
      onDone: (r) => { done.push(r); for (const w of waiters.splice(0)) w(); },
    });
    let seen = 0;
    const settled = async (): Promise<SceneRecord> => {
      while (done.length <= seen) await new Promise<void>((go) => waiters.push(go));
      seen = done.length;
      return done[done.length - 1]!;
    };
    return { s, store, settled };
  }

  it("the row keeps the treatment and what is still missed; a next version reuses it with no new call", async () => {
    const b = brain({ treat: TREAT, verdicts: [{ ok: true, missed: [2] }] });
    const { s, store, settled } = svc(b.call);
    const first = await s.start(ME, "a matte black bottle");
    const one = await settled();
    expect(treatCalls(b).length).toBe(1);
    expect(treatmentFrom(one.kept.treatment)?.idea).toBe(IDEA);
    expect(one.kept.missed).toEqual(["the bottle stands whole on the floor"]);
    expect((await store.get(ME, first.id))!.kept.treatment).toBeTruthy();

    await s.start(ME, "the same, at dusk", { creation: first.creation });
    const two = await settled();
    expect(two.version).toBe(2);
    expect(treatCalls(b).length).toBe(1);
    expect(treatmentFrom(two.kept.treatment)?.idea).toBe(IDEA);
    // and the second version's calls were told the same reading
    expect(users(b, "cinema.scene").concat(users(b, "cinema.scene.fix")).some((u) => u.includes("dusk"))).toBe(true);
    expect(users(b, "cinema.scene")[users(b, "cinema.scene").length - 1]).toContain(IDEA);
  });

  it("a creation with no treatment keeps none and shows none", async () => {
    const b = brain({ treat: undefined });
    const { s, settled } = svc(b.call);
    await s.start(ME, "a matte black bottle");
    const row = await settled();
    expect(row.kept.treatment).toBeUndefined();
    expect(row.kept.missed).toBeUndefined();
    expect(readOf(row.kept.treatment)).toBeNull();
  });

  it("the page shows how it was read in words, and one plain line for what may not show; never a model, a prompt or a number", () => {
    const t = normalize(TREAT, "scene", "deep")!;
    const view = readOf(t)!;
    expect(view.title).toBe("How I read it");
    const shown = cleanScene({
      id: "a1", creation: "c", version: 1, ask: "a bottle", status: "done", rounds: 2, error: null, at: 1, read: view, missed: ["the label can be read"],
      // whatever else a row held is not carried
      treatment: t, kept: { script: "k" }, model: "anthropic/claude", prompt: "You are", paise: 41,
    })!;
    expect(shown.read?.lines.map((l) => l.label)).toContain("What it is for");
    expect(shown.missed).toEqual(["the label can be read"]);
    const all = JSON.stringify(shown);
    expect(all).not.toMatch(/claude|anthropic|openai|gpt|prompt|You are|paise|tokens|"model"|₹/i);
    expect(all).not.toContain('"craft"');
    // a working creation says nothing of what may not show
    expect(cleanScene({ id: "a2", status: "working", missed: ["x"] })!.missed).toBeUndefined();
  });
});
