/**
 * THE DOOR A SCENE COMES IN BY (src/cinema/check.ts, docs/cinema-3d.md):
 *
 *   - nothing a model answers can throw: rubbish in, a scene that renders out, with a note for every change
 *   - the caps are clamps, never refusals: too many objects is the first eighty, not an error
 *   - an object may only wear a material that exists, and may not share another's name
 *   - a camera standing inside what it looks at is moved back; a scene with nothing in it says so
 *   - a surface's pattern is clamped, defaulted and noted like every other field; rise and truck keep their amount in metres
 */
import { describe, expect, it } from "vitest";

const { checkScene, frameCount, sceneSize } = await import("../src/cinema/scene/check.js");
const { CAPS, PATTERNS, MOVES } = await import("../src/cinema/scene/types.js");

describe("whatever came back", () => {
  it("never throws, whatever it is", () => {
    for (const raw of [null, undefined, 0, "a scene", [], { objects: "many" }, { objects: [null, 7, {}] }, { look: [] }]) {
      const { scene } = checkScene(raw);
      expect(Array.isArray(scene.objects)).toBe(true);
      expect(scene.look.width).toBeGreaterThan(0);
      expect(scene.camera.lens).toBeGreaterThan(0);
    }
  });

  it("says what it had to change, in words a model can act on", () => {
    const { notes } = checkScene({ objects: [{ shape: "dodecahedron" }], lights: [{ kind: "laser", power: 5 }] });
    expect(notes.join(" ")).toMatch(/dodecahedron/);
    expect(notes.join(" ")).toMatch(/laser/);
  });

  it("keeps an empty scene, and says it is empty", () => {
    const { scene, notes } = checkScene({ look: { sky: "none" } });
    expect(scene.objects).toEqual([]);
    expect(notes.join(" ")).toMatch(/nothing in it/);
    expect(notes.join(" ")).toMatch(/nothing lights it|nothing lights the scene/);
  });
});

describe("the caps are clamps", () => {
  it("takes the first of too many objects, and says how many it took", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ id: `box-${i}`, shape: "cube", at: [i, 0, 0], size: 1 }));
    const { scene, notes } = checkScene({ objects: many });
    expect(scene.objects.length).toBe(CAPS.objects);
    expect(notes.join(" ")).toMatch(new RegExp(`${CAPS.objects} objects`));
  });

  it("counts parts against the same eighty, and stops parts inside parts going deep", () => {
    const nest = (depth: number): unknown => (depth === 0 ? { shape: "cube", size: 1 } : { shape: "cube", size: 1, parts: [nest(depth - 1)] });
    const { scene, notes } = checkScene({ objects: [nest(9)] });
    expect(sceneSize(scene)).toBeLessThanOrEqual(CAPS.depth + 1);
    expect(notes.join(" ")).toMatch(/deep/);
  });

  it("holds samples, size, film and copies to what a render can finish", () => {
    const { scene, notes } = checkScene({
      look: { samples: 90_000, width: 8000, height: 8000 },
      move: { kind: "turntable", seconds: 600, fps: 120 },
      objects: [{ shape: "cube", size: 1, mods: [{ kind: "array", count: 5000 }, { kind: "subdivide", levels: 9 }] }],
    });
    expect(scene.look.samples).toBe(CAPS.samples);
    expect(scene.look.width).toBe(CAPS.size);
    expect(scene.move!.seconds).toBe(CAPS.seconds);
    expect(scene.move!.fps).toBe(CAPS.fps);
    expect(scene.objects[0]!.mods![0]!.count).toBe(CAPS.arrayCount);
    expect(scene.objects[0]!.mods![1]!.levels).toBe(CAPS.subdivide);
    expect(frameCount(scene)).toBe(CAPS.seconds * CAPS.fps);
    expect(notes.length).toBeGreaterThan(3);
  });

  it("gives a size that is never nothing, and a turn that is always a turn", () => {
    const { scene } = checkScene({ objects: [{ shape: "sphere", size: 0, turn: [720, -450, 90] }] });
    expect(typeof scene.objects[0]!.size === "number" && scene.objects[0]!.size > 0).toBe(true);
    expect(scene.objects[0]!.turn).toEqual([0, 270, 90]);
  });
});

describe("names and materials", () => {
  it("gives everything its own name, because the next round points by name", () => {
    const { scene, notes } = checkScene({ objects: [{ id: "lamp", shape: "cube", size: 1 }, { id: "lamp", shape: "cube", size: 1 }, { shape: "cone", size: 1 }] });
    const ids = scene.objects.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(notes.join(" ")).toMatch(/two objects called lamp/);
  });

  it("will not write a name it cannot hold to its charset", () => {
    const { scene } = checkScene({ objects: [{ id: "../../etc/passwd; rm -rf", shape: "cube", size: 1 }] });
    expect(scene.objects[0]!.id).toMatch(/^[a-z0-9-]+$/);
  });

  it("only lets an object wear a material that exists", () => {
    const { scene, notes } = checkScene({
      materials: { brass: { colour: "#b58b3a", metallic: 1, roughness: 0.3 } },
      objects: [{ shape: "cube", size: 1, material: "brass" }, { shape: "cube", at: [2, 0, 0], size: 1, material: "velvet" }],
    });
    expect(scene.objects[0]!.material).toBe("brass");
    expect(scene.objects[1]!.material).toBeUndefined();
    expect(notes.join(" ")).toMatch(/no material called velvet/);
  });

  it("takes a colour as it is written, or puts a sane one in its place", () => {
    const { scene } = checkScene({ materials: { a: { colour: "#FFF" }, b: { colour: "rgb(1,2,3)" }, c: { colour: "#00ff88" } } });
    expect(scene.materials.a!.colour).toBe("#ffffff");
    expect(scene.materials.b!.colour).toMatch(/^#[0-9a-f]{6}$/);
    expect(scene.materials.c!.colour).toBe("#00ff88");
  });
});

describe("the camera and the text", () => {
  it("moves a camera that is standing inside what it is looking at", () => {
    const { scene, notes } = checkScene({ camera: { at: [1, 1, 1], to: [1, 1, 1], lens: 50 } });
    expect(scene.camera.at).not.toEqual(scene.camera.to);
    expect(notes.join(" ")).toMatch(/camera/);
  });

  it("drops text with nothing to say, and cuts text that goes on", () => {
    const { scene } = checkScene({ objects: [{ shape: "text", text: "   ", size: 1 }, { shape: "text", text: "x".repeat(500), size: 1 }] });
    expect(scene.objects.length).toBe(1);
    expect(scene.objects[0]!.text!.length).toBe(CAPS.text);
  });

  it("an asset is a name, never a path", () => {
    const { scene } = checkScene({ objects: [{ shape: "asset", asset: "/etc/shadow", size: 1 }, { shape: "asset", asset: "speaker", size: 1 }] });
    expect(scene.objects.map((o) => o.asset)).toEqual(["etc-shadow", "speaker"]);
  });
});

describe("a surface that is not flat", () => {
  const wear = (pattern: unknown) => checkScene({ materials: { oak: { colour: "#b9803f", pattern } }, objects: [{ shape: "cube", size: 1 }] });

  it("knows its patterns, and a good one comes through with its defaults worked out", () => {
    expect([...PATTERNS]).toEqual(["noise", "wood", "planks", "marble", "brick", "tiles", "checker", "weave", "carbon", "brushed", "scratched", "leather", "skin", "terrazzo", "ground", "water", "rock", "concrete", "rust"]);
    const { scene, notes } = wear({ kind: "wood", scale: 8 });
    expect(notes).toEqual([]);
    // the second colour is a darker shade of the first, worked out here so the script stays plain; bump is what suits the kind
    expect(scene.materials.oak!.pattern).toEqual({ kind: "wood", scale: 8, colour2: "#5d4020", bump: 0.15 });
    expect(wear({ kind: "brick", scale: 3 }).scene.materials.oak!.pattern!.bump).toBe(0.6);
    expect(wear({ kind: "checker", scale: 3 }).scene.materials.oak!.pattern!.bump).toBe(0);
  });

  it("holds scale to 0.1 to 2000 repeats a metre, and bump to 0 to 1, saying so", () => {
    const big = wear({ kind: "noise", scale: 9000, bump: 7 });
    expect(big.scene.materials.oak!.pattern).toMatchObject({ scale: 2000, bump: 1 });
    expect(big.notes.join(" ")).toMatch(/scale held to 0\.1 to 2000/);
    const small = wear({ kind: "noise", scale: 0, bump: -3 });
    expect(small.scene.materials.oak!.pattern).toMatchObject({ scale: 0.1, bump: 0 });
    expect(small.notes.join(" ")).toMatch(/0\.1 to 2000/);
    // a scale that is not a number is the default, not a refusal
    expect(wear({ kind: "noise", scale: "lots" }).scene.materials.oak!.pattern!.scale).toBe(4);
  });

  it("drops a kind we do not have, keeps the plain material, and says what the kinds are", () => {
    for (const bad of [{ kind: "leopard", scale: 4 }, { scale: 4 }, "wood", 7, [] ]) {
      const { scene, notes } = wear(bad);
      expect(scene.materials.oak).toBeTruthy();
      expect(scene.materials.oak!.pattern).toBeUndefined();
      expect(notes.join(" ")).toMatch(/pattern/);
    }
    expect(wear({ kind: "leopard" }).notes.join(" ")).toContain("brushed");
  });

  it("replaces a second colour that is not a colour with a darker shade of the first, and reads three digits", () => {
    const bad = wear({ kind: "marble", scale: 2, colour2: "javascript:alert(1)" });
    expect(bad.scene.materials.oak!.pattern!.colour2).toBe("#533a1c");
    expect(bad.notes.join(" ")).toMatch(/second colour/);
    expect(wear({ kind: "marble", scale: 2, colour2: "#abc" }).scene.materials.oak!.pattern!.colour2).toBe("#aabbcc");
    expect(wear({ kind: "marble", scale: 2, colour2: "#AABBCC" }).scene.materials.oak!.pattern!.colour2).toBe("#aabbcc");
  });
});

describe("two more camera moves", () => {
  const moved = (move: unknown) => checkScene({ objects: [{ shape: "cube", size: 1 }], move });

  it("rise and truck are moves, and keep their amount in metres", () => {
    expect([...MOVES]).toContain("rise");
    expect([...MOVES]).toContain("truck");
    expect(moved({ kind: "rise", seconds: 2, amount: 3 }).scene.move).toEqual({ kind: "rise", seconds: 2, fps: 24, amount: 3 });
    expect(moved({ kind: "truck", seconds: 2, amount: -2.5 }).scene.move!.amount).toBe(-2.5);
  });

  it("clamps the amount to 0.05 to 20 metres, either way, and says so", () => {
    const far = moved({ kind: "rise", amount: 500 });
    expect(far.scene.move!.amount).toBe(20);
    expect(far.notes.join(" ")).toMatch(/0\.05 to 20/);
    expect(moved({ kind: "truck", amount: 0.001 }).scene.move!.amount).toBe(0.05);
    expect(moved({ kind: "truck", amount: -500 }).scene.move!.amount).toBe(-20);
    // and one that was not said is a metre, not a move that goes nowhere
    expect(moved({ kind: "rise" }).scene.move!.amount).toBe(1);
  });

  it("does not disturb the moves it had: a turntable is still degrees", () => {
    expect(moved({ kind: "turntable", amount: 9000 }).scene.move!.amount).toBe(1440);
  });
});
