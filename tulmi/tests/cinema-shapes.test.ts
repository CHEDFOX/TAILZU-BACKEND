/**
 * THE MODELLER'S BENCH (src/cinema/scene/shapes.ts, many.ts, docs/cinema-3d.md 4c):
 *
 *   - every new shape is read, clamped and, when there is nothing to make, dropped with a note; a bad face or a bad bone is dropped, not the object
 *   - the new modifiers, and `cut`, which names another object that may be made earlier or later
 *   - repeat, scatter and sit: what is kept, what is capped, how the copies are counted
 *   - the script: valid Python, the same twice, helpers only when used, and nothing from the scene reaches it unescaped
 *   - and, where Blender is on this machine, the real thing: every shape built, a cut that takes the cutter out, a repeat, a scatter, a sit
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { CAPS } = await import("../src/cinema/scene/types.js");

const one = (o: Record<string, unknown>) => {
  const r = checkScene({ objects: [{ id: "x", ...o }] });
  return { o: r.scene.objects[0], notes: r.notes, scene: r.scene };
};

const py = (s: string, name = "t.py"): void => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "cinema-shapes-")), name);
  writeFileSync(file, s, "utf8");
  expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
};

describe("lathe", () => {
  it("keeps a profile, clamps the sides and the arc, and never lets a radius go negative", () => {
    const { o } = one({ shape: "lathe", profile: [[-1, 0], [0.5, 1], [0.2, 2]], segments: 9999, arc: 900 });
    expect(o!.profile).toEqual([[0, 0], [0.5, 1], [0.2, 2]]);
    expect(o!.segments).toBe(128);
    expect(o!.arc).toBe(360);
    expect(one({ shape: "lathe", profile: [[1, 0], [1, 1]], segments: 1, arc: 0 }).o!.segments).toBe(8);
    expect(one({ shape: "lathe", profile: [[1, 0], [1, 1]], arc: 0 }).o!.arc).toBe(1);
  });

  it("drops a profile that is under two points or not numbers, with the reason", () => {
    const r = one({ shape: "lathe", profile: [[1, 0]] });
    expect(r.o).toBeUndefined();
    expect(r.notes.join("\n")).toMatch(/lathe needs a profile of at least 2/);
    expect(one({ shape: "lathe", profile: [["a", "b"], [1, 2]] }).o).toBeUndefined();
    expect(one({ shape: "lathe" }).o).toBeUndefined();
  });

  it("holds the profile to 64 points with a note", () => {
    const profile = Array.from({ length: 200 }, (_, i) => [1, i * 0.01]);
    const r = one({ shape: "lathe", profile });
    expect(r.o!.profile!.length).toBe(64);
    expect(r.notes.join("\n")).toContain("64 profile points at most");
  });
});

describe("extrude", () => {
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  it("keeps an outline, its holes and its depth", () => {
    const { o } = one({ shape: "extrude", outline: square, holes: [[[0.2, 0.2], [0.4, 0.2], [0.3, 0.4]]], depth: 0.3, curved: true });
    expect(o!.outline).toEqual(square);
    expect(o!.holes!.length).toBe(1);
    expect(o!.depth).toBe(0.3);
    expect(o!.curved).toBe(true);
  });

  it("drops an outline under 3 points, and a hole under 3 points, and holds 8 holes and 256 points", () => {
    expect(one({ shape: "extrude", outline: [[0, 0], [1, 1]] }).o).toBeUndefined();
    const r = one({ shape: "extrude", outline: square, holes: [[[0, 0], [1, 1]]] });
    expect(r.o!.holes).toBeUndefined();
    expect(r.notes.join("\n")).toContain("fewer than 3 points");
    const many = one({ shape: "extrude", outline: square, holes: Array.from({ length: 20 }, () => [[0, 0], [0.1, 0], [0.1, 0.1]]) });
    expect(many.o!.holes!.length).toBe(8);
    expect(one({ shape: "extrude", outline: Array.from({ length: 400 }, (_, i) => [i, i % 7]) }).o!.outline!.length).toBe(256);
  });
});

describe("pipe", () => {
  const path3 = [[0, 0, 0], [1, 0, 0], [1, 1, 0]];
  it("keeps the path, clamps the radius, and defaults to a round curved section", () => {
    const { o } = one({ shape: "pipe", path: path3, radius: 99 });
    expect(o!.radius).toBe(5);
    expect(o!.curved).toBe(true);
    expect(o!.section).toBe("round");
    expect(one({ shape: "pipe", path: path3, radius: 0 }).o!.radius).toBe(0.001);
    expect(one({ shape: "pipe", path: path3, section: "flat", closed: true, curved: false }).o).toMatchObject({ section: "flat", closed: true, curved: false });
  });

  it("wants one radius for each point and says so when it does not get it", () => {
    const r = one({ shape: "pipe", path: path3, radii: [0.1, 0.05] });
    expect(r.o!.radii).toEqual([0.1, 0.05, 0.05]);
    expect(r.notes.join("\n")).toContain("radii wants one for each of the 3 path points");
  });

  it("drops a path of one point", () => {
    expect(one({ shape: "pipe", path: [[0, 0, 0]] }).o).toBeUndefined();
  });
});

describe("blob and skin", () => {
  it("a blob keeps its balls, held to 64, and needs one", () => {
    expect(one({ shape: "blob", balls: [{ at: [0, 0, 0], r: 0.5 }] }).o!.balls).toEqual([{ at: [0, 0, 0], r: 0.5 }]);
    expect(one({ shape: "blob", balls: Array.from({ length: 100 }, () => ({ at: [0, 0, 0], r: 1 })) }).o!.balls!.length).toBe(64);
    expect(one({ shape: "blob", balls: [] }).o).toBeUndefined();
    expect(one({ shape: "blob", balls: [{ at: [0, 0], r: 1 }] }).o).toBeUndefined();
  });

  const joints = [{ at: [0, 0, 0], r: 0.2 }, { at: [0, 0, 1], r: 0.1 }, { at: [1, 0, 1], r: 0.1 }];
  it("a skin keeps joints and bones, drops a bone that names a joint that is not there, and a repeat of one", () => {
    const r = one({ shape: "skin", joints, bones: [[0, 1], [1, 0], [1, 2], [2, 9], [1, 1], ["a", 1]] });
    expect(r.o!.bones).toEqual([[0, 1], [1, 2]]);
    expect(r.notes.join("\n")).toContain("3 bones named a joint that is not there");
  });

  it("a skin with no bones is a spine in the order given, with a note", () => {
    const r = one({ shape: "skin", joints });
    expect(r.o!.bones).toEqual([[0, 1], [1, 2]]);
    expect(r.notes.join("\n")).toContain("no bones were given");
  });

  it("a skin needs two joints, and is held to 96 joints and 128 bones", () => {
    expect(one({ shape: "skin", joints: [joints[0]] }).o).toBeUndefined();
    const big = Array.from({ length: 150 }, (_, i) => ({ at: [i, 0, 0], r: 0.1 }));
    const r = one({ shape: "skin", joints: big, bones: Array.from({ length: 300 }, (_, i) => [i % 95, (i + 1) % 95]) });
    expect(r.o!.joints!.length).toBe(96);
    expect(r.o!.bones!.length).toBeLessThanOrEqual(128);
  });
});

describe("mesh", () => {
  const verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  it("validates every face and drops a bad one with a count, not the object", () => {
    const r = one({ shape: "mesh", verts, faces: [[0, 1, 2], [0, 1, 9], [0, 1], [0, 0, 1], [0, 1.5, 2], [1, 2, 3], [0, 1, 2, 3, 3]], smooth: true });
    expect(r.o!.faces).toEqual([[0, 1, 2], [1, 2, 3]]);
    expect(r.o!.smooth).toBe(true);
    expect(r.notes.join("\n")).toContain("5 faces were dropped");
  });

  it("drops a mesh with no good face, or under 3 verts", () => {
    expect(one({ shape: "mesh", verts, faces: [[0, 1, 99]] }).o).toBeUndefined();
    expect(one({ shape: "mesh", verts: [[0, 0, 0]], faces: [[0, 0, 0]] }).o).toBeUndefined();
  });

  it("holds 4096 verts and 8192 faces, with notes", () => {
    const v = Array.from({ length: 5000 }, (_, i) => [i, 0, 0]);
    const f = Array.from({ length: 9000 }, (_, i) => [i % 4000, (i + 1) % 4000, (i + 2) % 4000]);
    const r = one({ shape: "mesh", verts: v, faces: f });
    expect(r.o!.verts!.length).toBe(4096);
    expect(r.o!.faces!.length).toBe(8192);
    expect(r.notes.join("\n")).toContain("4096 vertices at most");
    expect(r.notes.join("\n")).toContain("8192 faces at most");
  });

  it("puts a vertex that is not numbers at the origin, with a note, so the indices after it still mean the same", () => {
    const r = one({ shape: "mesh", verts: [[0, 0, 0], ["x", 1, 1], [1, 1, 1], [0, 1, 0]], faces: [[0, 2, 3]] });
    expect(r.o!.verts![1]).toEqual([0, 0, 0]);
    expect(r.notes.join("\n")).toContain("1 vertices were not numbers");
  });
});

describe("terrain and text", () => {
  it("a terrain's numbers are held to what it can do", () => {
    const { o } = one({ shape: "terrain", height: 999, rough: 0, detail: 9999, seed: -4, kind: "volcano" });
    expect(o).toMatchObject({ height: 50, rough: 0.05, detail: 256, seed: 0, kind: "hills" });
    expect(one({ shape: "terrain" }).o).toMatchObject({ height: 3, detail: 96, seed: 1, kind: "hills" });
    expect(one({ shape: "terrain", detail: 2, kind: "plateau" }).o).toMatchObject({ detail: 16, kind: "plateau" });
  });

  it("a text keeps a face, a weight and a depth, and a cube keeps none of them", () => {
    expect(one({ shape: "text", text: "hi", font: "serif", bold: true, depth: 0.2 }).o).toMatchObject({ font: "serif", bold: true, depth: 0.2 });
    expect(one({ shape: "text", text: "hi", font: "comic" }).o!.font).toBe("sans");
    expect(one({ shape: "text", text: "hi" }).o!.font).toBeUndefined();
    expect(one({ shape: "cube", font: "serif", profile: [[1, 1], [1, 2]] }).o).toEqual({ id: "x", shape: "cube", at: [0, 0, 0], size: 1 });
  });
});

describe("modifiers", () => {
  const mods = (m: Record<string, unknown>[]) => one({ shape: "cube", mods: m }).o!.mods;

  it("reads displace, twist, bend, taper, decimate and remesh, and clamps them", () => {
    expect(mods([{ kind: "displace", strength: 1e9, scale: 0, seed: -1 }])![0]).toMatchObject({ kind: "displace", strength: 400, scale: 0.001, seed: 0 });
    expect(mods([{ kind: "twist", angle: 99999 }])![0]).toMatchObject({ kind: "twist", angle: 3600, axis: "z" });
    expect(mods([{ kind: "bend", angle: 30, axis: "x" }])![0]).toMatchObject({ kind: "bend", angle: 30, axis: "x" });
    expect(mods([{ kind: "taper", factor: 9, axis: "q" }])![0]).toMatchObject({ kind: "taper", factor: 5, axis: "z" });
    expect(mods([{ kind: "decimate", ratio: 0 }])![0]).toMatchObject({ kind: "decimate", ratio: 0.01 });
    expect(mods([{ kind: "remesh", size: 0 }])![0]).toMatchObject({ kind: "remesh", size: 0.002 });
  });

  it("keeps the old ones exactly as they were", () => {
    expect(mods([{ kind: "bevel", width: 0.02 }, { kind: "array", count: 3 }, { kind: "mirror" }, { kind: "subdivide", levels: 9 }])).toEqual([
      { kind: "bevel", width: 0.02, segments: 2 }, { kind: "array", count: 3, offset: [1, 0, 0] }, { kind: "mirror", axis: "x" }, { kind: "subdivide", levels: 3 },
    ]);
  });

  it("a cut may name an object made later, and drops one that is not there, or itself", () => {
    const r = checkScene({ objects: [
      { id: "wall", shape: "cube", mods: [{ kind: "cut", with: "window", how: "intersect" }, { kind: "cut", with: "nothing" }, { kind: "cut", with: "wall" }, { kind: "cut" }] },
      { id: "window", shape: "cube" },
    ] });
    expect(r.scene.objects[0]!.mods).toEqual([{ kind: "cut", with: "window", how: "intersect" }]);
    expect(r.notes.filter((n) => n.includes("nothing to cut with")).length).toBe(3);
    expect(checkScene({ objects: [{ id: "a", shape: "cube", mods: [{ kind: "cut", with: "b" }] }, { id: "b", shape: "cube" }] }).scene.objects[0]!.mods![0]).toMatchObject({ how: "difference" });
  });
});

describe("repeat, scatter and sit", () => {
  it("sit is kept for any shape", () => {
    for (const shape of ["cube", "text", "asset"]) expect(one({ shape, text: "a", asset: "a", sit: true }).o!.sit).toBe(true);
    expect(one({ shape: "cube", sit: "yes" }).o!.sit).toBeUndefined();
  });

  it("a scatter keeps its fields, held to what it can do, and needs another object's id", () => {
    const r = checkScene({ objects: [
      { id: "hill", shape: "terrain" },
      { id: "tree", shape: "cone", scatter: { on: "hill", count: 99999, seed: 3, size: [2, 0.5], spin: false, tilt: 400, upright: true, keep: { above: 1, slope: 200 } } },
    ] });
    expect(r.scene.objects[1]!.scatter).toEqual({ on: "hill", count: 3000, seed: 3, size: [0.5, 2], spin: false, tilt: 90, upright: true, keep: { above: 1, slope: 90 } });
    expect(r.notes.join("\n")).toContain("3000 copies at most");
    const lost = checkScene({ objects: [{ id: "tree", shape: "cone", scatter: { on: "tree", count: 5 } }, { id: "rock", shape: "cone", scatter: { on: "nowhere", count: 5 } }, { id: "bad", shape: "cone", scatter: { count: 5 } }] });
    expect(lost.scene.objects.some((o) => o.scatter)).toBe(false);
    expect(lost.notes.length).toBeGreaterThanOrEqual(3);
  });

  it("an object repeats or scatters, not both", () => {
    const r = checkScene({ objects: [{ id: "g", shape: "plane" }, { id: "t", shape: "cone", repeat: { count: 3, at: ["i", 0, 0] }, scatter: { on: "g", count: 4 } }] });
    expect(r.scene.objects[1]!.repeat).toBeDefined();
    expect(r.scene.objects[1]!.scatter).toBeUndefined();
  });

  it("holds the copies in a scene to 6000, a copy's parts counted, with a note", () => {
    const r = checkScene({ objects: [
      { id: "g", shape: "plane" },
      { id: "a", shape: "cone", repeat: { count: 1000, at: ["i", 0, 0] }, parts: [{ shape: "cube" }, { shape: "cube" }] },
      { id: "b", shape: "cone", repeat: { count: 1000, at: ["i", 1, 0] }, parts: [{ shape: "cube" }, { shape: "cube" }] },
      { id: "c", shape: "cone", scatter: { on: "g", count: 3000 } },
    ] });
    const total = r.scene.objects.reduce((n, o) => n + (o.repeat ? o.repeat.count : o.scatter ? o.scatter.count : 1) * (1 + (o.parts?.length ?? 0)), 0);
    expect(total - r.scene.objects.reduce((n, o) => n + 1 + (o.parts?.length ?? 0), 0)).toBeLessThanOrEqual(CAPS.copies);
    expect(r.notes.join("\n")).toContain("6000 copies in a scene at most");
  });
});

describe("the script", () => {
  const BENCH = checkScene({
    look: { samples: 4, width: 160, height: 120, sky: "none" },
    lights: [{ kind: "key", power: 300 }],
    materials: { m: { colour: "#aa8844" } },
    objects: [
      { id: "floor", shape: "terrain", size: 5, height: 1, detail: 20, material: "m", mods: [{ kind: "displace", strength: 0.1, scale: 1, seed: 3 }] },
      { id: "vase", shape: "lathe", profile: [[0, 0], [0.4, 0], [0.3, 1], [0, 1]], sit: true, mods: [{ kind: "cut", with: "hole", how: "difference" }] },
      { id: "hole", shape: "cylinder", size: 0.1 },
      { id: "star", shape: "extrude", outline: [[0, 0], [1, 0], [0.5, 1]], holes: [[[0.4, 0.2], [0.6, 0.2], [0.5, 0.3]]], depth: 0.2 },
      { id: "cable", shape: "pipe", path: [[0, 0, 0], [1, 0, 1], [2, 0, 0]], radii: [0.1, 0.05, 0.1], section: "flat" },
      { id: "lump", shape: "blob", balls: [{ at: [0, 0, 0], r: 1 }, { at: [1, 0, 0], r: 0.5 }] },
      { id: "beast", shape: "skin", joints: [{ at: [0, 0, 0], r: 0.2 }, { at: [0, 0, 1], r: 0.1 }], bones: [[0, 1]] },
      { id: "gem", shape: "mesh", verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] },
      { id: "title", shape: "text", text: 'say "hi"\n', font: "serif", bold: true, depth: 0.3, mods: [{ kind: "twist", angle: 20 }, { kind: "taper", factor: 0.3 }, { kind: "bend", angle: 10, axis: "x" }, { kind: "decimate", ratio: 0.5 }, { kind: "remesh", size: 0.1 }] },
      { id: "step", shape: "cube", repeat: { count: 5, at: ["i", "rand(1)", "t"], turn: [0, 0, "i*10"], size: "0.1+t" }, sit: true },
      { id: "tree", shape: "cone", scatter: { on: "floor", count: 20, seed: 2, keep: { slope: 30 } } },
    ],
  }).scene;

  it("is the same text twice, and Python", () => {
    expect(scriptFor(BENCH)).toBe(scriptFor(BENCH));
    py(scriptFor(BENCH), "bench.py");
  });

  it("writes helpers only for what the scene uses: an old scene's script has none of them", () => {
    const old = scriptFor(checkScene({ objects: [{ id: "a", shape: "cube" }, { id: "t", shape: "text", text: "hi" }] }).scene);
    for (const w of ["def place(", "def lathe_mesh", "def cut_pass", "def dup_tree", "def scatter", "def lowest", "def deform", "bmesh", "# ---- cuts"]) expect(old).not.toContain(w);
    const lathe = scriptFor(checkScene({ objects: [{ id: "a", shape: "lathe", profile: [[1, 0], [1, 1]] }] }).scene);
    expect(lathe).toContain("def lathe_mesh");
    expect(lathe).not.toContain("def extrude_mesh");
    expect(lathe).not.toContain("def cut_pass");
  });

  it("does the cuts after every object is made, and a cutter may be made later", () => {
    const s = scriptFor(BENCH);
    expect(s.indexOf("cut_pass([")).toBeGreaterThan(s.indexOf('BY["tree"] ='));
    expect(s).toContain('("vase", "hole", "difference")');
  });

  it("works the formulas out in TypeScript: the script has numbers, a loop and no formula text", () => {
    const s = scriptFor(BENCH);
    expect(s).toContain("for _i, _r in enumerate([");
    expect(s).toContain("dup_tree(BY[\"step\"], _i)");
    expect(s).not.toContain("rand(1)");
    expect(s).not.toContain("i*10");
  });

  it("nothing a model wrote in the scene becomes a line of its own", () => {
    const s = scriptFor(BENCH);
    expect(s.split("\n").filter((l) => l.includes('say \\"hi\\"')).length).toBe(1);
    const evil = checkScene({ objects: [{ id: 'a"; import os #', shape: "lathe", profile: [[1, 0], [1, 1]], mods: [{ kind: "cut", with: 'b"); os.system("x', how: "difference" }] }, { id: "b", shape: "cube" }] });
    const e = scriptFor(evil.scene);
    expect(e).not.toContain("os.system");
    expect(e).not.toContain("import os #");
    py(e, "evil.py");
  });

  it("the same scene with the formulas changed is a different script, and a clock or a random number is in none of them", () => {
    const a = scriptFor(checkScene({ seed: 4, objects: [{ id: "s", shape: "cube", repeat: { count: 4, at: ["rand(1)", 0, 0] } }] }).scene);
    const b = scriptFor(checkScene({ seed: 5, objects: [{ id: "s", shape: "cube", repeat: { count: 4, at: ["rand(1)", 0, 0] } }] }).scene);
    expect(a).not.toBe(b);
    expect(a).not.toMatch(/datetime|import time|Math\.random/);
  });
});

// ---------------------------------------------------------------------------------- the real thing, where Blender is

const BLENDER = process.env.CINEMA_BLENDER?.trim() || "blender";
const hasBlender = spawnSync(BLENDER, ["--version"], { stdio: "pipe" }).status === 0;

describe.skipIf(!hasBlender)("with Blender", () => {
  const SCENE = checkScene({
    look: { engine: "cycles", samples: 1, width: 64, height: 48, sky: "none" },
    camera: { at: [0, -12, 6], to: [0, 0, 1], lens: 30 },
    lights: [{ kind: "key", power: 200 }],
    objects: [
      { id: "ground", shape: "terrain", size: 4, height: 1, rough: 2, detail: 24, seed: 3 },
      { id: "vase", shape: "lathe", at: [-2, 0, 0.5], profile: [[0, 0], [0.4, 0], [0.3, 1], [0, 1]], sit: true },
      { id: "star", shape: "extrude", at: [-1, 0, 0.5], outline: [[0, 0], [1, 0], [0.5, 1]], holes: [[[0.4, 0.2], [0.6, 0.2], [0.5, 0.3]]], depth: 0.2, curved: true, sit: true },
      { id: "cable", shape: "pipe", at: [0, 0, 0.5], path: [[0, 0, 0], [1, 0, 1], [2, 0, 0]], radii: [0.1, 0.05, 0.1], section: "square", sit: true },
      { id: "lump", shape: "blob", at: [2, 0, 0.5], balls: [{ at: [0, 0, 0], r: 0.4 }, { at: [0.5, 0, 0], r: 0.3 }], sit: true },
      { id: "beast", shape: "skin", at: [3, 0, 0.5], joints: [{ at: [0, 0, 0], r: 0.2 }, { at: [0, 0, 1], r: 0.1 }, { at: [1, 0, 1], r: 0.1 }, { at: [5, 5, 5], r: 0.1 }], bones: [[0, 1], [1, 2]], sit: true },
      { id: "gem", shape: "mesh", at: [4, 0, 0.5], verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], faces: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]], sit: true },
      { id: "block", shape: "cube", at: [-3, 3, 0.3], mods: [{ kind: "cut", with: "ball", how: "difference" }], sit: true },
      { id: "ball", shape: "sphere", at: [-3, 2.8, 1], size: 0.6 },
      // a cutter that is a part of the shape it cuts goes too
      { id: "box2", shape: "cube", at: [-5, 3, 0.3], mods: [{ kind: "cut", with: "bite" }], parts: [{ id: "bite", shape: "sphere", at: [-5, 2.8, 1], size: 0.6 }] },
      { id: "rock", shape: "sphere", at: [0, 3, 0.5], size: 0.4, mods: [{ kind: "displace", strength: 0.2, scale: 0.5, seed: 2 }, { kind: "twist", angle: 30 }], sit: true },
      { id: "title", shape: "text", text: "Hi", at: [2, 3, 0.5], font: "serif", bold: true, depth: 0.2, sit: true },
      { id: "post", shape: "cylinder", at: [0, -3, 0.5], size: [0.1, 0.1, 0.5], sit: true, repeat: { count: 6, at: ["i", -3, 0.5 + "+i*0.1"] } },
      { id: "tree", shape: "cone", at: [0, 0, 0], size: 0.3, scatter: { on: "ground", count: 12, seed: 5, upright: true } },
    ],
  }).scene;

  it("builds every shape, cuts with the cutter taken out, repeats, scatters and sits, with no fallback line and no traceback", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    // After the render, print what is there: the objects by name, and how low each sat.
    const probe = [
      'print("PROBE names", sorted(o.name for o in bpy.data.objects if o.type in ("MESH", "FONT", "CURVE")))',
      'print("PROBE low", {k: round(lowest(BY[k]), 3) for k in ("vase", "star", "cable", "lump", "beast", "gem", "block", "rock", "title") if k in BY})',
      'print("PROBE copies", len(COPIES.get("post", [])), len(COPIES.get("tree", [])))',
      'print("PROBE post", [round(c.matrix_world.translation.x, 2) for c in COPIES.get("post", [])], [round(lowest(c), 2) for c in COPIES.get("post", [])])',
      'print("PROBE verts", {k: len(BY[k].data.vertices) for k in ("vase", "star", "cable", "lump", "beast", "gem", "ground") if k in BY})',
      'print("PROBE ball", "ball" in BY, "ball" in bpy.data.objects)',
      'print("PROBE bite", "bite" in BY, "bite" in bpy.data.objects, "box2" in BY)',
    ].join("\n");
    const script = scriptFor(SCENE, { preview: true }).replace('print("cinema: done")', `${probe}\nprint("cinema: done")`);
    const out = await blenderRunner({ bin: BLENDER })({ script, move: false, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback/);
    expect(out.log).not.toMatch(/cinema: (cut|no |nothing|scatter found)/);
    // the cutter is gone, and everything else is there
    expect(out.log).toContain("PROBE ball False False");
    expect(out.log).toContain("PROBE bite False False True");
    expect(out.log).toMatch(/PROBE copies 5 11/);
    // every one sat: its lowest point is at its at[2] (0.5 for most, 0.3 for the block)
    const low = /PROBE low (\{.*\})/.exec(out.log)![1]!.replace(/'/g, '"');
    const lows = JSON.parse(low) as Record<string, number>;
    for (const k of ["vase", "star", "cable", "lump", "beast", "gem", "rock", "title"]) expect(lows[k], k).toBeCloseTo(0.5, 2);
    expect(lows.block).toBeCloseTo(0.3, 2);
    // the copies of the post are linked duplicates, one per formula value, each sitting at its own height
    expect(out.log).toContain("PROBE post [1.0, 2.0, 3.0, 4.0, 5.0]");
    const verts = JSON.parse(/PROBE verts (\{.*\})/.exec(out.log)![1]!.replace(/'/g, '"')) as Record<string, number>;
    for (const k of Object.keys(verts)) expect(verts[k], k).toBeGreaterThan(3);
  }, 300_000);
});

describe("standing on a surface, a flat floor, ground patterns, round things", () => {
  it("`on` names a surface; a missing or self id is dropped with a note", () => {
    const ok = checkScene({ objects: [{ id: "g", shape: "terrain" }, { id: "a", shape: "cube", on: "g" }] });
    expect(ok.scene.objects[1]!.on).toBe("g");
    const bad = checkScene({ objects: [{ id: "a", shape: "cube", on: "nowhere" }, { id: "b", shape: "cube", on: "b" }] });
    expect(bad.scene.objects[0]!.on).toBeUndefined();
    expect(bad.scene.objects[1]!.on).toBeUndefined();
    expect(bad.notes.length).toBeGreaterThanOrEqual(2);
  });
  it("`on` wins over `sit`, a stack of them is written parents first, and the script compiles", () => {
    const { scene } = checkScene({ objects: [
      { id: "g", shape: "terrain" },
      { id: "top", shape: "cube", on: "table" },
      { id: "table", shape: "cube", on: "g", sit: true },
      { id: "post", shape: "cube", on: "g", repeat: { count: 4, at: ["i*2", 0, 0] } },
    ] });
    const s = scriptFor(scene, { preview: true });
    py(s);
    expect(s).toContain("def drop_on(");
    expect(s.indexOf('("table", "g")')).toBeLessThan(s.indexOf('("top", "table")'));
    expect(s).not.toContain("sit_many([");
    expect(s).toContain("drop_on(_c, BY[\"g\"], _dg, _bb)");
    expect(scriptFor(checkScene({ objects: [{ shape: "cube" }] }).scene, { preview: true })).not.toContain("drop_on");
  });
  it("`flat` is kept between 0 and 0.95 and only for a terrain", () => {
    expect(one({ shape: "terrain", flat: 0.4 }).o!.flat).toBe(0.4);
    expect(one({ shape: "terrain", flat: 5 }).o!.flat).toBe(0.95);
    expect(one({ shape: "terrain", flat: 0 }).o!.flat).toBeUndefined();
    expect(one({ shape: "terrain" }).o!.flat).toBeUndefined();
  });
  it("the new pattern kinds come through and write valid Python; round things are smoothed only where there are any", () => {
    for (const kind of ["ground", "water", "rock", "concrete", "rust"]) {
      const { scene, notes } = checkScene({ materials: { m: { colour: "#668844", pattern: { kind, scale: 2 } } }, objects: [{ shape: "terrain", material: "m" }, { shape: "sphere", material: "m" }] });
      expect(notes).toEqual([]);
      expect(scene.materials!.m!.pattern!.kind).toBe(kind);
      const s = scriptFor(scene, { preview: true });
      py(s);
      expect(s).toContain(`"${kind}"`);
      expect(s).toContain("round_smooth(");
    }
    expect(scriptFor(checkScene({ objects: [{ shape: "cube" }] }).scene, { preview: true })).not.toContain("round_smooth");
  });
});

describe.skipIf(!hasBlender)("on, flat and round things in Blender", () => {
  it("stands a cabin and a copy on a terrain, and a sphere's cap stays crisp", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const { scene } = checkScene({
      look: { samples: 4, width: 120, height: 90, sky: "none" },
      objects: [
        { id: "g", shape: "terrain", size: 8, height: 2, rough: 4, detail: 40, seed: 2, flat: 0.3 },
        { id: "box", shape: "cube", size: 0.5, at: [1, 1, 9], on: "g", parts: [{ id: "lid", shape: "cube", size: [0.6, 0.6, 0.1], at: [1, 1, 9.6] }], repeat: { count: 3, at: ["1+i*2", 1, 9] } },
        { id: "lost", shape: "cube", at: [50, 50, 3], on: "g" },
        { id: "ball", shape: "cylinder", at: [-3, -3, 1] },
      ],
    });
    const probe = [
      "low = lambda o: min((o.matrix_world @ Vector(c)).z for c in o.bound_box)",
      'print("PROBE low", round(low(BY["box"]), 3), [round(low(c), 3) for c in COPIES.get("box", [])])',
      'print("PROBE lost", round(BY["lost"].location.z, 2))',
      'print("PROBE smooth", all(p.use_smooth for p in BY["ball"].data.polygons))',
    ].join("\n");
    const script = scriptFor(scene, { preview: true }).replace('print("cinema: done")', `${probe}\nprint("cinema: done")`);
    const out = await blenderRunner({ bin: BLENDER })({ script, move: false, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback/);
    expect(out.log).toContain("PROBE lost 3.0");
    expect(out.log).toContain("PROBE smooth True");
    const m = /PROBE low (\S+) \[(.*)\]/.exec(out.log)!;
    // the box and its copies rest on ground that is between 0 and the terrain's height (2 m), not up at 9
    expect(Number(m[1])).toBeLessThan(2.5);
    for (const v of m[2]!.split(",")) expect(Number(v)).toBeLessThan(2.5);
  }, 300_000);
});
