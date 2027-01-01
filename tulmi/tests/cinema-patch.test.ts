/**
 * A FIX IS A PATCH (src/cinema/scene/patch.ts, docs/cinema-3d.md section 2):
 *
 *   - a patch names things by id, parts too, and changes only those: the scene that comes out differs from the one that went in
 *     exactly where the patch said, and the scene that went in is never touched
 *   - an id that is not there is a note, not a throw; a patch that only names things that are not there changes nothing
 *   - materials can be replaced or taken away, the camera and the look are laid over, the lights are replaced whole, a move can go
 *   - whatever a patch says goes back through the checker, so a bad value costs a note and never a render
 *   - what the model answers is read leniently: lists held to a size, anything that is not a patch part left out
 *   - an empty answer is `empty` (the loop then asks for the whole scene once), and the patch call is allowed far fewer tokens
 *   - on a realistic 40-object scene a patch is about a fiftieth of what the whole scene costs to write again
 */
import { describe, expect, it } from "vitest";

const { applyPatch, readPatch, isEmpty, fixCall, fixUser } = await import("../src/cinema/scene/patch.js");
const { ROOM, THINKING } = await import("../src/cinema/scene/room.js");
const { checkScene } = await import("../src/cinema/scene/check.js");
const { sceneUser } = await import("../src/cinema/scene/make.js");
import type { Scene } from "../src/cinema/scene/types.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";

/** A room's worth of things as a model writes them: full-precision numbers, bevels, parts. About what 40 objects come to. */
function room(): Record<string, unknown> {
  const objects: Record<string, unknown>[] = [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 6, material: "oak" },
    { id: "wall-back", shape: "cube", at: [0, 3.05, 1.4], size: [3, 0.05, 1.4], material: "plaster" },
    { id: "wall-left", shape: "cube", at: [-3.05, 0, 1.4], size: [0.05, 3, 1.4], material: "plaster" },
    { id: "rug", shape: "cube", at: [0.2, 0.1, 0.01], size: [1.2, 0.9, 0.01], material: "wool" },
  ];
  for (let i = 1; i <= 4; i++) {
    objects.push({
      id: `chair-${i}`, shape: "cube", at: [-0.9 + i * 0.6, -0.55 + (i % 2) * 1.1, 0.46], turn: [0, 0, i * 90], size: [0.21, 0.21, 0.025], material: "oak",
      mods: [{ kind: "bevel", width: 0.008, segments: 2 }],
      parts: [
        { id: `chair-${i}-back`, shape: "cube", at: [-0.9 + i * 0.6, -0.76 + (i % 2) * 1.1, 0.74], size: [0.21, 0.02, 0.27], material: "oak" },
        { id: `chair-${i}-leg-1`, shape: "cylinder", at: [-1.08 + i * 0.6, -0.72 + (i % 2) * 1.1, 0.22], size: [0.018, 0.018, 0.22], material: "oak" },
        { id: `chair-${i}-leg-2`, shape: "cylinder", at: [-0.72 + i * 0.6, -0.72 + (i % 2) * 1.1, 0.22], size: [0.018, 0.018, 0.22], material: "oak" },
        { id: `chair-${i}-leg-3`, shape: "cylinder", at: [-1.08 + i * 0.6, -0.38 + (i % 2) * 1.1, 0.22], size: [0.018, 0.018, 0.22], material: "oak" },
        { id: `chair-${i}-leg-4`, shape: "cylinder", at: [-0.72 + i * 0.6, -0.38 + (i % 2) * 1.1, 0.22], size: [0.018, 0.018, 0.22], material: "oak" },
      ],
    });
  }
  objects.push(
    { id: "table-top", shape: "cube", at: [0.2, 0.1, 0.74], size: [0.8, 0.45, 0.02], material: "oak", mods: [{ kind: "bevel", width: 0.01, segments: 3 }] },
    { id: "lamp-base", shape: "cylinder", at: [0.7, 0.2, 0.78], size: [0.09, 0.09, 0.012], material: "brass" },
    { id: "lamp-stem", shape: "cylinder", at: [0.7, 0.2, 0.98], size: [0.008, 0.008, 0.2], material: "brass" },
    { id: "lamp-shade", shape: "cone", at: [0.7, 0.2, 1.22], size: [0.14, 0.14, 0.09], material: "shade" },
  );
  for (let i = 0; i < 8; i++) objects.push({ id: `book-${i + 1}`, shape: "cube", at: [-2.7, 1.2 + i * 0.07, 1.05], size: [0.15, 0.03, 0.2], material: i % 2 ? "cloth-red" : "cloth-blue" });
  return {
    look: { engine: "cycles", samples: 128, width: 1280, height: 960, sky: "studio", skyStrength: 0.8 },
    camera: { at: [4.2, -4.6, 1.7], to: [0, 0.2, 0.8], lens: 35 },
    lights: [{ kind: "key", at: [3, -2, 3.2], power: 420, size: 3 }, { kind: "fill", at: [-3, -3, 1.8], power: 110, size: 4 }, { kind: "rim", at: [-1, 3, 2.6], power: 260, size: 1.5 }],
    materials: {
      oak: { colour: "#8a5a32", metallic: 0, roughness: 0.55, pattern: { kind: "wood", scale: 6 } }, plaster: { colour: "#d8d2c6", metallic: 0, roughness: 0.9 },
      wool: { colour: "#7d3b3b", metallic: 0, roughness: 0.95 }, brass: { colour: "#b58b3a", metallic: 1, roughness: 0.3 }, shade: { colour: "#f1e6c8", metallic: 0, roughness: 0.7, translucency: 0.5 },
      "cloth-red": { colour: "#8f2a2a", metallic: 0, roughness: 0.8 }, "cloth-blue": { colour: "#2a4a8f", metallic: 0, roughness: 0.8 },
    },
    objects,
    seed: 3,
  };
}

const SCENE = (): Scene => checkScene(room()).scene;

describe("applying a patch", () => {
  it("changes only what it names, and leaves the scene it was given untouched", () => {
    const before = SCENE();
    const frozen = JSON.stringify(before);
    const patch = readPatch({ set: [{ id: "chair-2", at: [0.3, 0.4, 0.46], turn: [0, 0, 35] }], materials: { oak: { colour: "#7a5230", metallic: 0, roughness: 0.5 } } });
    const out = applyPatch(before, patch);
    expect(JSON.stringify(before)).toBe(frozen);
    expect(out.changed).toBe(2);

    const after = checkScene(out.scene).scene;
    // exactly the chair's place and the oak's colour differ
    const was = JSON.parse(JSON.stringify(before)) as Scene;
    const now = JSON.parse(JSON.stringify(after)) as Scene;
    const chair = now.objects.find((o) => o.id === "chair-2")!;
    expect(chair.at).toEqual([0.3, 0.4, 0.46]);
    expect(chair.turn).toEqual([0, 0, 35]);
    expect(now.materials.oak!.colour).toBe("#7a5230");
    chair.at = was.objects.find((o) => o.id === "chair-2")!.at;
    chair.turn = was.objects.find((o) => o.id === "chair-2")!.turn;
    now.materials.oak = was.materials.oak!;
    expect(now).toEqual(was);
  });

  it("reaches a part by its id, and takes a field away with null", () => {
    const out = applyPatch(SCENE(), readPatch({ set: [{ id: "chair-1-leg-3", size: [0.02, 0.02, 0.25], material: null }] }));
    expect(out.notes).toEqual([]);
    const leg = (out.scene.objects.find((o) => o.id === "chair-1")!.parts ?? []).find((p) => p.id === "chair-1-leg-3")!;
    expect(leg.size).toEqual([0.02, 0.02, 0.25]);
    expect(leg.material).toBeUndefined();
  });

  it("removes an object, or a part; adds one, alone or as a part of another", () => {
    const out = applyPatch(SCENE(), readPatch({
      remove: ["rug", "chair-3-back"],
      add: [{ id: "vase", shape: "cylinder", at: [0.2, 0.1, 0.86], size: [0.05, 0.05, 0.1] }, { id: "knob", shape: "sphere", at: [0.2, 0.1, 0.9], size: 0.01, in: "lamp-shade" }],
    }));
    expect(out.scene.objects.some((o) => o.id === "rug")).toBe(false);
    expect(out.scene.objects.find((o) => o.id === "chair-3")!.parts!.some((p) => p.id === "chair-3-back")).toBe(false);
    expect(out.scene.objects.some((o) => o.id === "vase")).toBe(true);
    expect(out.scene.objects.find((o) => o.id === "lamp-shade")!.parts![0]!.id).toBe("knob");
    expect(out.scene.objects.some((o) => o.id === "knob")).toBe(false);
    expect(out.changed).toBe(4);
  });

  it("says so when an id is not there, and a patch of nothing but such ids changes nothing", () => {
    const out = applyPatch(SCENE(), readPatch({ set: [{ id: "sofa", at: [1, 1, 1] }], remove: ["armchair"], materials: { velvet: null } }));
    expect(out.changed).toBe(0);
    expect(out.notes.join(" ")).toMatch(/no object called sofa/);
    expect(out.notes.join(" ")).toMatch(/no object called armchair/);
    expect(out.notes.join(" ")).toMatch(/no material called velvet/);
  });

  it("lays the camera and the look over what is there, replaces the lights whole, and a move can go", () => {
    const scene = { ...SCENE(), move: { kind: "orbit" as const, seconds: 4, fps: 24, amount: 90 } };
    const out = applyPatch(scene, readPatch({
      camera: { lens: 50, blur: null }, look: { sky: "sunset" }, lights: [{ kind: "sun", power: 3 }], move: { amount: 45 },
    }));
    expect(out.scene.camera.lens).toBe(50);
    expect(out.scene.camera.at).toEqual(scene.camera.at);
    expect(out.scene.look.sky).toBe("sunset");
    expect(out.scene.look.samples).toBe(scene.look.samples);
    expect(out.scene.lights).toEqual([{ kind: "sun", power: 3 }]);
    expect(out.scene.move).toEqual({ kind: "orbit", seconds: 4, fps: 24, amount: 45 });
    expect(applyPatch(scene, readPatch({ move: null })).scene.move).toBeUndefined();
  });

  it("is total: it works on something that is hardly a scene", () => {
    const out = applyPatch({} as Scene, readPatch({ add: [{ id: "a", shape: "cube", size: 1 }], camera: { lens: 85 }, materials: { x: { colour: "#fff" } } }));
    expect(out.changed).toBe(3);
    expect(checkScene(out.scene).scene.objects[0]!.id).toBe("a");
  });

  it("goes back through the checker: a bad value costs a note, not a render", () => {
    const out = applyPatch(SCENE(), readPatch({ set: [{ id: "chair-1", size: "banana", shape: "pyramid", at: [1e9, 0, 0] }, { id: "table-top", material: "velvet" }] }));
    const checked = checkScene(out.scene);
    expect(checked.scene.objects.some((o) => o.id === "chair-1")).toBe(false);
    expect(checked.notes.join(" ")).toMatch(/pyramid is not a shape/);
    expect(checked.notes.join(" ")).toMatch(/no material called velvet/);
  });
});

describe("reading what the model answered", () => {
  it("holds the lists to a size and leaves out what is not a patch", () => {
    const p = readPatch({
      set: [...Array.from({ length: 200 }, (_, i) => ({ id: `thing-${i}`, size: 1 })), "nonsense", { size: 1 }, 7],
      add: "a chair please",
      remove: ["Chair 1", 4, ""],
      materials: { Oak: { colour: "#fff" }, bad: 5, gone: null },
      camera: "closer", look: [1], lights: "dim", move: "none",
    });
    expect(p.set.length).toBe(60);
    expect(p.add).toEqual([]);
    expect(p.remove).toEqual(["chair-1"]);
    expect(Object.keys(p.materials).sort()).toEqual(["gone", "oak"]);
    expect(p.camera).toBeUndefined();
    expect(p.look).toBeUndefined();
    expect(p.lights).toBeUndefined();
    expect(p.move).toBeUndefined();
  });

  it("knows an empty patch from one that asks for something", () => {
    expect(isEmpty(readPatch({}))).toBe(true);
    expect(isEmpty(readPatch(null))).toBe(true);
    expect(isEmpty(readPatch({ set: [], add: [] }))).toBe(true);
    expect(isEmpty(readPatch({ move: null }))).toBe(false);
    expect(isEmpty(readPatch({ remove: ["a"] }))).toBe(false);
  });
});

describe("asking for one", () => {
  const ctx = (json: unknown, seen: Array<{ role?: string; maxTokens?: number; tier?: string }> = []) => ({
    userId: ME, budget: { maxPaise: 1000 } as never,
    call: (async (input: { messages: Array<{ role: string; content: unknown }>; maxTokens?: number; tier?: string }) => {
      seen.push({ maxTokens: input.maxTokens, tier: input.tier });
      return { json, paise: 6, model: "fake" };
    }) as never,
  });

  it("reads a patch, and says `empty` for one that is nothing, so the caller can ask for the whole scene once", async () => {
    const seen: Array<{ maxTokens?: number; tier?: string }> = [];
    const got = await fixCall(ctx({ set: [{ id: "chair-1", at: [1, 1, 0.46] }] }, seen), { user: "x" });
    expect(got.ok).toBe(true);
    expect(got.paise).toBe(6);
    expect(seen[0]).toEqual({ maxTokens: ROOM.fix.maxTokens, tier: "code" });
    const none = await fixCall(ctx({}), { user: "x" });
    expect(none).toEqual({ ok: false, reason: "empty", paise: 6 });
    const unreadable = await fixCall(ctx("I moved the chair"), { user: "x" }).catch(() => null);
    expect(unreadable === null || unreadable.ok === false).toBe(true);
  });

  it("shows the model what it built, what the checker changed and what the eye said, and asks for only what changes", () => {
    const user = fixUser({ ask: "a dining room", lines: ["The cinematographer's note: warm."], built: SCENE(), notes: ["2 lights dropped"], verdict: { ok: false, issues: ["chair-2 is inside the table"], fix: "move chair-2 out" } });
    expect(user).toContain('"id":"chair-2"');
    expect(user).toContain("2 lights dropped");
    expect(user).toContain("chair-2 is inside the table");
    expect(user).toContain("The one change to make: move chair-2 out");
    expect(user).toMatch(/ONLY what changes/);
  });
});

describe("what a patch saves, on a realistic 40-object scene", () => {
  /** The gateway's own rule of thumb (code/brain/money.ts): 3.5 characters a token. */
  const tokens = (s: string): number => Math.ceil(s.length / 3.5);

  it("is a small share of writing the whole scene again, in what it writes and in what it may write", () => {
    const scene = SCENE();
    const count = (o: { parts?: unknown[] }): number => 1 + (o.parts ?? []).reduce<number>((n, p) => n + count(p as { parts?: unknown[] }), 0);
    const objects = scene.objects.reduce((n, o) => n + count(o), 0);
    expect(objects).toBeGreaterThanOrEqual(40);

    // Moving one chair and warming the wood: the whole scene again, against the patch.
    const whole = JSON.stringify(room());
    const patch = JSON.stringify({ set: [{ id: "chair-2", at: [0.3, 0.4, 0.46], turn: [0, 0, 35] }], materials: { oak: { colour: "#7a5230", metallic: 0, roughness: 0.5 } } });
    const saved = tokens(whole) / tokens(patch);
    // what is written: tens of tokens against over a thousand
    expect(tokens(patch)).toBeLessThan(80);
    expect(tokens(whole)).toBeGreaterThan(1_500);
    expect(saved).toBeGreaterThan(20);
    // what each call is allowed to write, past the room to think that both have: the answer's cap
    expect(ROOM.fix.maxTokens - THINKING).toBeLessThan((ROOM.scene.maxTokens - THINKING) / 3);
    // what each reads is the same scene, so the saving is all in the answer; the prompt for a patch is the scene plus a short ask
    const whole1 = sceneUser({ ask: "a dining room", assets: [], round: 2, scene, notes: [], verdict: { ok: false, issues: ["x"], fix: "y" } });
    const fix = fixUser({ ask: "a dining room", built: scene, verdict: { ok: false, issues: ["x"], fix: "y" } });
    expect(Math.abs(tokens(whole1) - tokens(fix))).toBeLessThan(120);
    // eslint-disable-next-line no-console
    console.log(`[patch arithmetic] ${objects} objects: whole scene answer ${whole.length} chars = ${tokens(whole)} tokens; patch ${patch.length} chars = ${tokens(patch)} tokens; ${saved.toFixed(0)}x fewer; answer cap ${ROOM.fix.maxTokens - THINKING} vs ${ROOM.scene.maxTokens - THINKING}`);
  });
});
