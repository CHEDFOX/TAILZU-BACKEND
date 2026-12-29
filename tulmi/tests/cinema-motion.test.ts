/**
 * THINGS THAT MOVE, FALL AND DRAPE (src/cinema/scene/motion.ts, bodies.ts, weather.ts; docs/cinema-3d.md 4d):
 *
 *   - keys, a path, a body and weather are read like everything else: clamped with a note, never a refusal
 *   - a scene that moves and asked for no move is given a hold; a still that asks to settle stays a still
 *   - the script for them is written only for a scene that has them, is Python, and is the same text twice
 *   - a simulated scene is baked, and a still of one is taken at its settled frame whatever frame is asked for
 *   - and, where Blender is on this machine, the real thing: a ball that is keyed, cubes that fall onto a table
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { lookFrames } = await import("../src/cinema/scene/motion.js");

const BASE = {
  look: { engine: "cycles", samples: 8, width: 160, height: 90, sky: "none" },
  camera: { at: [4, -4, 2], to: [0, 0, 0.5], lens: 50 },
  lights: [{ kind: "key", power: 300 }],
  materials: { m: { colour: "#cc4422", metallic: 0, roughness: 0.4 } },
  objects: [{ id: "floor", shape: "plane", size: 8 }, { id: "ball", shape: "sphere", at: [0, 0, 1], size: 0.4, material: "m" }],
};
const withObj = (extra: Record<string, unknown>, more: Record<string, unknown> = {}) =>
  checkScene({ ...BASE, ...more, objects: [BASE.objects[0], { ...BASE.objects[1], ...extra }] });
const compiles = (src: string): void => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinema-motion-"));
  const file = path.join(dir, "scene.py");
  writeFileSync(file, src, "utf8");
  execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" });
};

describe("keys on an object", () => {
  it("puts them in time order, one to a moment, and drops one that changes nothing", () => {
    const { scene, notes } = withObj({ keys: [{ t: 2, at: [3, 0, 1] }, { t: 0, at: [0, 0, 1] }, { t: 2, size: 2 }, { t: 1 }, { at: [1, 1, 1] }] });
    expect(scene.objects[1]!.keys!.map((k) => k.t)).toEqual([0, 2]);
    expect(scene.objects[1]!.keys![1]).toEqual({ t: 2, size: 2 });
    expect(notes.join("\n")).toMatch(/two keys at 2s/);
    expect(notes.join("\n")).toMatch(/changes nothing/);
    expect(notes.join("\n")).toMatch(/no time/);
  });

  it("holds an object to 16 keys and a scene to 400, with a note", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ t: i * 0.1, at: [i, 0, 0] }));
    expect(withObj({ keys: many(30) }).scene.objects[1]!.keys!.length).toBe(16);
    const objects = Array.from({ length: 30 }, (_, i) => ({ id: `b${i}`, shape: "cube", keys: many(16) }));
    const { scene, notes } = checkScene({ ...BASE, objects });
    expect(scene.objects.reduce((n, o) => n + (o.keys?.length ?? 0), 0)).toBe(400);
    expect(notes.join("\n")).toMatch(/400 keys in a scene at most/);
  });

  it("knows its easings, and says when it does not", () => {
    const { scene, notes } = withObj({ keys: [{ t: 0, at: [0, 0, 1] }, { t: 1, at: [1, 0, 1], ease: "bounce" }, { t: 2, at: [2, 0, 1], ease: "wobble" }] });
    expect(scene.objects[1]!.keys!.map((k) => k.ease)).toEqual([undefined, "bounce", undefined]);
    expect(notes.join("\n")).toMatch(/wobble is not an easing/);
  });

  it("lets a path decide where it is, and which way it faces", () => {
    const { scene, notes } = withObj({ along: { path: [[0, 0, 0], [3, 0, 0], [3, 3, 0]], from: 0.5, to: 3, face: true }, keys: [{ t: 0, at: [9, 9, 9], turn: [0, 0, 90], size: 2 }] });
    expect(scene.objects[1]!.along).toMatchObject({ from: 0.5, to: 3, face: true });
    expect(scene.objects[1]!.keys).toEqual([{ t: 0, size: 2 }]);
    expect(notes.join("\n")).toMatch(/the path says where it is/);
  });

  it("drops a path with fewer than two points, and holds one to 64", () => {
    expect(withObj({ along: { path: [[0, 0, 0]], from: 0, to: 1 } }).scene.objects[1]!.along).toBeUndefined();
    const pts = Array.from({ length: 90 }, (_, i) => [i, 0, 0]);
    expect(withObj({ along: { path: pts, from: 0, to: 4 } }).scene.objects[1]!.along!.path.length).toBe(64);
  });
});

describe("bodies and the physics around them", () => {
  it("reads a body, and drops one that is not a kind", () => {
    expect(withObj({ body: { kind: "rigid", mass: 2, bounce: 0.5 } }).scene.objects[1]!.body).toEqual({ kind: "rigid", mass: 2, bounce: 0.5 });
    const { scene, notes } = withObj({ body: { kind: "liquid" } });
    expect(scene.objects[1]!.body).toBeUndefined();
    expect(notes.join("\n")).toMatch(/liquid is not a kind of body/);
  });

  it("makes a cloth only of a plane, and pins only a cloth", () => {
    const cloth = checkScene({ ...BASE, objects: [{ id: "sheet", shape: "plane", at: [0, 0, 2], size: 1.5, body: { kind: "cloth", pin: "corners" } }] });
    expect(cloth.scene.objects[0]!.body).toEqual({ kind: "cloth", pin: "corners" });
    const wrong = withObj({ body: { kind: "cloth" } });
    expect(wrong.scene.objects[1]!.body).toBeUndefined();
    expect(wrong.notes.join("\n")).toMatch(/a cloth is a plane/);
  });

  it("leaves the moving of a falling thing to its physics", () => {
    const { scene, notes } = withObj({ body: { kind: "rigid" }, keys: [{ t: 0, at: [0, 0, 1], size: 2 }, { t: 1, show: false }], along: { path: [[0, 0, 0], [1, 0, 0]], from: 0, to: 1 } });
    const o = scene.objects[1]!;
    expect(o.along).toBeUndefined();
    expect(o.keys).toEqual([{ t: 1, show: false }]);
    expect(notes.join("\n")).toMatch(/moved by its physics/);
  });

  it("does not give a body to a part, only to a whole object", () => {
    const { scene, notes } = checkScene({ ...BASE, objects: [{ id: "box", shape: "cube", parts: [{ id: "lid", shape: "cube", body: { kind: "rigid" } }] }] });
    expect(scene.objects[0]!.parts![0]!.body).toBeUndefined();
    expect(notes.join("\n")).toMatch(/not on one of its parts/);
  });

  it("holds cloths to two and rigid bodies to 300", () => {
    const sheets = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, shape: "plane", body: { kind: "cloth" } }));
    expect(checkScene({ ...BASE, objects: sheets }).scene.objects.filter((o) => o.body).length).toBe(2);
    const cubes = Array.from({ length: 80 }, (_, i) => ({ id: `c${i}`, shape: "cube", body: { kind: "rigid" } }));
    expect(checkScene({ ...BASE, objects: cubes }).scene.objects.filter((o) => o.body).length).toBe(80);
  });

  it("keeps settle between 0.5 and 10 seconds, and only where something can settle", () => {
    expect(withObj({ body: { kind: "rigid" } }, { physics: { settle: 99, gravity: 3 } }).scene.physics).toEqual({ settle: 10, gravity: 3 });
    expect(withObj({ body: { kind: "rigid" } }, { physics: { settle: 0.01 } }).scene.physics).toEqual({ settle: 0.5 });
    const none = withObj({}, { physics: { settle: 3 } });
    expect(none.scene.physics).toBeUndefined();
    expect(none.notes.join("\n")).toMatch(/nothing in the scene has a body/);
  });
});

describe("the camera, the lights, the shutter", () => {
  it("keys the camera, and follows only what exists", () => {
    const ok = withObj({}, { camera: { ...BASE.camera, follow: "ball", keys: [{ t: 0, at: [4, -4, 2], lens: 35 }, { t: 2, at: [0, -6, 2], fStop: 2 }], shake: { amount: 3, speed: 0.01 } } });
    expect(ok.scene.camera.follow).toBe("ball");
    expect(ok.scene.camera.keys!.length).toBe(2);
    expect(ok.scene.camera.shake).toEqual({ amount: 1, speed: 0.1 });
    const gone = withObj({}, { camera: { ...BASE.camera, follow: "ghost" } });
    expect(gone.scene.camera.follow).toBeUndefined();
    expect(gone.notes.join("\n")).toMatch(/there is no object called ghost/);
  });

  it("does not key where the camera looks when it follows something", () => {
    const { scene, notes } = withObj({}, { camera: { ...BASE.camera, follow: "ball", keys: [{ t: 0, to: [1, 1, 1] }, { t: 1, lens: 80 }] } });
    expect(scene.camera.keys).toEqual([{ t: 1, lens: 80 }]);
    expect(notes.join("\n")).toMatch(/follows an object/);
  });

  it("keys a light's power and colour, in the right range for its kind", () => {
    const { scene } = checkScene({ ...BASE, lights: [{ kind: "sun", power: 3, keys: [{ t: 0, power: 3 }, { t: 2, power: 500, colour: "#f80" }] }] });
    expect(scene.lights[0]!.keys).toEqual([{ t: 0, power: 3 }, { t: 2, power: 50, colour: "#ff8800" }]);
  });

  it("keeps the shutter between 0 and 1, and none at all when it is not asked for", () => {
    expect(withObj({}, { look: { ...BASE.look, motionBlur: 7 } }).scene.look.motionBlur).toBe(1);
    expect(withObj({}).scene.look.motionBlur).toBeUndefined();
  });

  it("gives a keyed camera the hold, not a second path to steer by", () => {
    const { scene, notes } = withObj({}, { camera: { ...BASE.camera, keys: [{ t: 0, at: [4, -4, 2] }, { t: 2, at: [0, -6, 2] }] }, move: { kind: "orbit", seconds: 3, fps: 12 } });
    expect(scene.move).toMatchObject({ kind: "hold", seconds: 3, fps: 12 });
    expect(notes.join("\n")).toMatch(/replaced by a hold/);
  });
});

describe("the moves: hold, dolly-zoom, ease", () => {
  const dolly = (amount: number, lens = 50) => checkScene({ ...BASE, camera: { ...BASE.camera, lens }, move: { kind: "dolly-zoom", seconds: 2, fps: 12, amount } });

  it("reads a hold, with an ease on any move", () => {
    expect(checkScene({ ...BASE, move: { kind: "hold", seconds: 2, fps: 12 } }).scene.move).toEqual({ kind: "hold", seconds: 2, fps: 12 });
    expect(checkScene({ ...BASE, move: { kind: "push", seconds: 2, fps: 12, amount: 1, ease: "linear" } }).scene.move!.ease).toBe("linear");
    const bad = checkScene({ ...BASE, move: { kind: "push", seconds: 2, fps: 12, ease: "bounce" } });
    expect(bad.scene.move!.ease).toBeUndefined();
    expect(bad.notes.join("\n")).toMatch(/not an easing for a camera move/);
  });

  it("keeps a dolly-zoom where the lens stays between 8 and 300 mm and the camera outside the subject", () => {
    expect(dolly(2).scene.move!.amount).toBe(2);
    const far = dolly(500);
    const d0 = Math.hypot(4, 4, 1.5);
    expect(d0 - far.scene.move!.amount!).toBeGreaterThan(0.49);
    expect(far.notes.join("\n")).toMatch(/dolly-zoom of 50 m/);
  });

  it("writes a dolly-zoom whose lens goes as the distance does, so the subject keeps its size", () => {
    const s = scriptFor(dolly(2, 40).scene);
    const d0 = Math.hypot(4, 4, 1.5);
    expect(s).toContain("CAM.data.lens = 40");
    expect(s).toContain(`CAM.data.lens = ${Math.round((40 * (d0 - 2)) / d0 * 1e6) / 1e6}`);
    expect(s).toContain("CAM.data.keyframe_insert(\"lens\", frame=1)");
    compiles(s);
  });
});

describe("a scene that moves and asked for no move", () => {
  it("holds the camera for as long as the last key", () => {
    const { scene, notes } = withObj({ keys: [{ t: 0, at: [0, 0, 1] }, { t: 2.5, at: [3, 0, 1] }] });
    expect(scene.move).toEqual({ kind: "hold", seconds: 2.5, fps: 24 });
    expect(notes.join("\n")).toMatch(/there was no move: the camera holds for 2.5 seconds/);
  });

  it("holds for 4 seconds when nothing says how long (a body, weather)", () => {
    expect(withObj({ body: { kind: "rigid" } }).scene.move).toEqual({ kind: "hold", seconds: 4, fps: 24 });
    expect(checkScene({ ...BASE, weather: { kind: "snow", amount: 0.5 } }).scene.move).toEqual({ kind: "hold", seconds: 4, fps: 24 });
  });

  it("stays a still when it asks to settle", () => {
    expect(withObj({ body: { kind: "rigid" } }, { physics: { settle: 2 } }).scene.move).toBeUndefined();
  });

  it("is left alone when it has its own move, and a scene with nothing moving gets none", () => {
    expect(withObj({ body: { kind: "rigid" } }, { move: { kind: "turntable", seconds: 3, fps: 12 } }).scene.move!.kind).toBe("turntable");
    expect(checkScene(BASE).scene.move).toBeUndefined();
  });
});

describe("the frames worth looking at", () => {
  it("is the first, two between and the last of a clip, and one for a still", () => {
    expect(lookFrames(checkScene({ ...BASE, move: { kind: "hold", seconds: 3, fps: 12 } }).scene)).toEqual([1, 13, 24, 36]);
    expect(lookFrames(checkScene(BASE).scene)).toEqual([1]);
    expect(lookFrames(withObj({ body: { kind: "rigid" } }, { physics: { settle: 2 } }).scene)).toEqual([1]);
  });
});

describe("the script", () => {
  const ball = withObj({ keys: [{ t: 0, at: [0, 0, 2], size: 0.4 }, { t: 1, at: [1, 0, 0.4], size: [0.5, 0.5, 0.3], ease: "bounce" }, { t: 2, show: false }] }, { camera: { ...BASE.camera, follow: "ball", shake: { amount: 0.3, speed: 1 } } }).scene;

  it("writes nothing of it for a scene that moves nothing of its own", () => {
    const s = scriptFor(checkScene(BASE).scene);
    expect(s).not.toContain("things that move");
    expect(s).not.toContain("key_obj");
    expect(s).not.toContain("bake_all");
  });

  it("keys in frames, easing the way a key arrives, and is Python", () => {
    const s = scriptFor(ball);
    expect(s).toContain('key_obj("ball", [');
    expect(s).toContain("(1, (0, 0, 2), None, (0.4, 0.4, 0.4), None, \"smooth\"),");
    expect(s).toContain("(25, (1, 0, 0.4), None, (0.5, 0.5, 0.3), None, \"bounce\"),");
    expect(s).toContain("(49, None, None, None, False, \"smooth\"),");
    expect(s).toContain('follow("ball")');
    expect(s).toContain("shake(0.3, 1, 24,");
    compiles(s);
    expect(scriptFor(ball)).toBe(scriptFor(ball));
  });

  it("walks a path with one key a frame, and faces its way when asked", () => {
    const s = scriptFor(withObj({ along: { path: [[0, 0, 0], [2, 0, 0], [2, 2, 0]], from: 0, to: 2, face: true }, turn: [0, 0, 10] }).scene);
    expect(s).toContain('along("ball", [(0, 0, 0), (2, 0, 0), (2, 2, 0)], 1, 49, True, (0, 0, 0.174533))');
    compiles(s);
  });

  it("keys a light by the name the script gave it", () => {
    const s = scriptFor(checkScene({ ...BASE, lights: [{ kind: "key", power: 100, keys: [{ t: 0, power: 0 }, { t: 1, power: 800 }] }] }).scene);
    expect(s).toContain("key_light(0, [");
    expect(s).toContain("(25, 800, None, \"smooth\"),");
    compiles(s);
  });

  it("writes a motion blur, and a move's own easing, only when asked", () => {
    const s = scriptFor(checkScene({ ...BASE, look: { ...BASE.look, motionBlur: 0.5 }, move: { kind: "push", seconds: 2, fps: 12, amount: 1, ease: "linear" } }).scene);
    expect(s).toContain("S.render.motion_blur_shutter = 0.5");
    expect(s).toContain('_k.interpolation = "LINEAR"');
    expect(scriptFor(checkScene({ ...BASE, move: { kind: "push", seconds: 2, fps: 12, amount: 1 } }).scene)).not.toContain("motion_blur_shutter");
  });
});

describe("bodies in the script", () => {
  const pour = checkScene({
    ...BASE,
    objects: [
      { id: "floor", shape: "plane", size: 8, body: { kind: "fixed" } },
      { id: "coin", shape: "cylinder", at: [0, 0, 2], size: [0.1, 0.1, 0.01], body: { kind: "rigid", mass: 0.1 } },
      { id: "sheet", shape: "plane", at: [0, 0, 3], size: 1.5, body: { kind: "cloth", pin: "top" } },
    ],
    physics: { settle: 2 },
  }).scene;

  it("gives a body to every copy, caps the counts at run time, and gives a coin the shape of a coin", () => {
    const s = scriptFor(pour);
    expect(s).toContain("for ob in [base] + list(COPIES.get(id_, [])):");
    expect(s).toContain("physics(BODIES, 49, 9.81, 300, 2)");
    expect(s).toContain('("coin", "rigid", 0.1, 0.3, 0.6, "CYLINDER", "none", 0, False),');
    expect(s).toContain('("floor", "fixed", 1, 0.3, 0.6, "MESH", "none", 0, False),');
    expect(s).toContain('("sheet", "cloth", 0.3, 0.3, 0.6, "BOX", "top", 48, False),');
    compiles(s);
  });

  it("makes a cloth a grid of at most 48, and collides it with what is landed on", () => {
    const s = scriptFor(checkScene({ ...BASE, objects: [{ id: "sheet", shape: "plane", at: [0, 0, 3], size: 9, body: { kind: "cloth" } }] }).scene);
    expect(s).toMatch(/\("sheet", "cloth", 0\.3, 0\.3, 0\.6, "[A-Z_]+", "none", 48, False\)/);
    expect(scriptFor(pour)).toContain('ob.modifiers.new("collision", "COLLISION")');
  });

  it("bakes before anything is drawn and takes a still at the settled frame, whatever frame is asked for", () => {
    const s = scriptFor(pour, { preview: true, frame: 1 });
    expect(s).toContain("bpy.ops.ptcache.bake_all(bake=True)");
    expect(s.indexOf("bake_all")).toBeLessThan(s.lastIndexOf("render.render"));
    expect(s).toContain("S.frame_end = 49");
    expect(s).toContain("S.frame_set(49)");
    expect(s).not.toContain("S.frame_set(1)\nbpy.ops.wm.save");
  });

  it("bakes a clip too, and comes back to its first frame", () => {
    const s = scriptFor(checkScene({ ...BASE, objects: [{ id: "floor", shape: "plane", size: 8, body: { kind: "fixed" } }, { id: "cube", shape: "cube", at: [0, 0, 2], size: 0.3, body: { kind: "rigid" } }], move: { kind: "hold", seconds: 2, fps: 12 } }).scene);
    expect(s).toContain("bpy.ops.ptcache.bake_all(bake=True)");
    expect(s).toContain("S.frame_set(1)");
    expect(s).toContain("render.render(animation=True)");
  });

  it("leaves a plain preview exactly as it was: the frame it asked for, nothing stepped", () => {
    const s = scriptFor(checkScene(BASE).scene, { preview: true, frame: 5 });
    expect(s).toContain("S.frame_set(5)");
    expect(s).not.toContain("bake_all");
  });
});

describe("weather", () => {
  it("reads a kind, an amount and a wind, and drops what is not weather", () => {
    expect(checkScene({ ...BASE, weather: { kind: "rain", amount: 4, wind: [2, 0, 0] } }).scene.weather).toEqual({ kind: "rain", amount: 1, wind: [2, 0, 0] });
    const none = checkScene({ ...BASE, weather: { kind: "hail", amount: 1 } });
    expect(none.scene.weather).toBeUndefined();
    expect(none.notes.join("\n")).toMatch(/hail is not weather/);
  });

  it.each(["rain", "snow", "dust", "embers", "leaves"])("writes %s as an emitter that instances a small shape, inside the script's own tail", (kind) => {
    const s = scriptFor(checkScene({ ...BASE, weather: { kind, amount: 0.5 } }).scene);
    expect(s).toContain(`weather(24, "${kind}",`);
    expect(s).toContain("bake_all");
    compiles(s);
    expect(scriptFor(checkScene({ ...BASE, weather: { kind, amount: 0.5 } }).scene)).toBe(s);
  });
});

// ---------------------------------------------------------------------------------- the real thing, where Blender is

const BLENDER = process.env.CINEMA_BLENDER?.trim() || "blender";
const hasBlender = spawnSync(BLENDER, ["--version"], { stdio: "pipe" }).status === 0;

describe.skipIf(!hasBlender)("with Blender", () => {
  it("lets cubes fall onto a table and settle, and renders the still", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const scene = checkScene({
      look: { engine: "cycles", samples: 2, width: 160, height: 90, sky: "none" },
      camera: { at: [3, -3, 2], to: [0, 0, 0.4], lens: 40 }, lights: [{ kind: "key", power: 800 }],
      objects: [
        { id: "floor", shape: "plane", size: 8, body: { kind: "fixed" } },
        { id: "box", shape: "cube", at: [0, 0, 1.2], size: 0.15, body: { kind: "rigid" } },
        { id: "sheet", shape: "plane", at: [0, 0, 2.2], size: 0.6, body: { kind: "cloth", pin: "none" } },
      ],
      physics: { settle: 1.5 },
    }).scene;
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(scene), move: false, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback/);
    expect(out.log).not.toContain("cinema: no body");
    expect(out.log).not.toContain("cinema: no cloth");
    expect(out.log).not.toContain("cinema: no bake");
    expect(out.shots[0]!.mime).toBe("image/png");
  }, 300_000);

  it("keys a ball, follows it with the camera, and films it", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const scene = withObj({ keys: [{ t: 0, at: [-1, 0, 1.5] }, { t: 1, at: [1, 0, 0.4], size: [0.5, 0.5, 0.3], ease: "bounce" }] }, { camera: { ...BASE.camera, follow: "ball", shake: { amount: 0.3, speed: 1 } }, look: { ...BASE.look, samples: 2, motionBlur: 0.4 } }).scene;
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(scene), move: true, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback/);
    expect(out.shots[0]!.bytes.length).toBeGreaterThan(1_000);
  }, 300_000);
});
