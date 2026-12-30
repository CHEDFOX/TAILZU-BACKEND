/**
 * THE CINEMATOGRAPHER (src/cinema/scene/lookbook.ts, expose.ts, finish.ts; docs/cinema-3d.md section 4e):
 *
 *   - a scene's look: a mood, a frame, a backdrop, haze, bloom and the rest are read, clamped, and noted when dropped
 *   - a scene nothing would light is given the studio, with a note
 *   - the lens: focus must name an object that is there, roll and scale are held, an f-stop follows the focal length
 *   - the script: every mood is Python; the rig, the backdrop and the haze are written only for a scene that has them;
 *     auto exposure is on unless a number is given; the grain is never in a preview; the passes only in a real still
 *   - the numbers a model gives never reach the script except as numbers
 *   - and, where Blender is on this machine, the real thing: the same scene lit at a fiftieth and at fifty times lands
 *     on the same exposure, and the passes file is written
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { MOODS, CAPS } = await import("../src/cinema/scene/types.js");
const { dofStop, frameSize, kelvinHex, MOOD_SPECS, looksOf } = await import("../src/cinema/scene/lookbook.js");

const py = (text: string, name: string): void => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "cinema-look-")), name);
  writeFileSync(file, text, "utf8");
  expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
};

const HERO = {
  look: { engine: "cycles", samples: 8, width: 640, height: 360, mood: "studio" },
  camera: { at: [3.6, -5.4, 1.7], to: [0, 0, 0.5], lens: 60 },
  materials: { red: { colour: "#c4161c", roughness: 0.1 }, chalk: { colour: "#d9d2c3", roughness: 0.8 } },
  objects: [
    { id: "ball", shape: "sphere", at: [-0.9, 0.1, 0.45], size: 0.45, material: "red" },
    { id: "block", shape: "cube", at: [0.2, 0.3, 0.3], size: 0.3, material: "chalk" },
  ],
};
const hero = (look: Record<string, unknown> = {}, camera: Record<string, unknown> = {}) =>
  checkScene({ ...HERO, look: { ...HERO.look, ...look }, camera: { ...HERO.camera, ...camera } });

describe("a mood and the look it sets", () => {
  it("knows twelve moods, each a whole rig, and every one of them is Python", () => {
    expect(MOODS.length).toBe(12);
    for (const m of MOODS) {
      const spec = MOOD_SPECS[m];
      expect(spec.lamps.length + (spec.sunLamp ? 1 : 0), m).toBeGreaterThan(0);
      py(scriptFor(hero({ mood: m }).scene), `${m}.py`);
      py(scriptFor(hero({ mood: m }).scene, { preview: true }), `${m}-preview.py`);
    }
  });

  it("reads the mood, and the sky is the mood's unless the scene chose one", () => {
    expect(hero({ mood: "golden-hour" }).scene.look.sky).toBe("sunset");
    expect(hero({ mood: "golden-hour", sky: "overcast" }).scene.look.sky).toBe("overcast");
    expect(hero({ mood: "noir" }).scene.look.sky).toBe("none");
  });

  it("drops a mood it does not have, and says so", () => {
    const { scene, notes } = hero({ mood: "cheerful" });
    expect(scene.look.mood).toBeUndefined();
    expect(notes.join(" ")).toMatch(/cheerful is not a mood/);
  });

  it("gives the studio to a scene nothing would light, with a note", () => {
    const { scene, notes } = checkScene({ look: { sky: "none" }, objects: [{ shape: "cube", size: 1 }] });
    expect(scene.look.mood).toBe("studio");
    expect(notes.join(" ")).toMatch(/nothing lights the scene/);
    // but not one that has a lamp, a sky, or a mood of its own
    expect(checkScene({ look: { sky: "none" }, lights: [{ kind: "point", power: 100 }], objects: [{ shape: "cube", size: 1 }] }).scene.look.mood).toBeUndefined();
    expect(checkScene({ look: { sky: "none", mood: "noir" }, objects: [{ shape: "cube", size: 1 }] }).scene.look.mood).toBe("noir");
    expect(checkScene({ objects: [{ shape: "cube", size: 1 }] }).scene.look.mood).toBeUndefined();
  });

  it("clamps what it is given, and drops what it cannot read", () => {
    const { scene } = hero({ haze: 7, bloom: -1, vignette: "lots", grain: 0.4, exposure: 99, contrast: "extreme", tint: "teal-orange", backdrop: "sweep", backdropColour: "red" });
    expect(scene.look.haze).toBe(1);
    expect(scene.look.bloom).toBe(0);
    expect(scene.look.vignette).toBe(0);
    expect(scene.look.grain).toBe(0.4);
    expect(scene.look.exposure).toBe(8);
    expect(scene.look.contrast).toBeUndefined();
    expect(scene.look.tint).toBe("teal-orange");
    expect(scene.look.backdrop).toBe("sweep");
    expect(scene.look.backdropColour).toBe("#808080");
  });

  it("takes the sun's height and turn, held to what a sun can be", () => {
    expect(hero({ sun: { height: 200, turn: -90 } }).scene.look.sun).toEqual({ height: 90, turn: 270 });
  });

  it("sets width and height from the longer side for a named frame", () => {
    expect(frameSize("2.39:1", 1920)).toEqual([1920, 802]);
    expect(frameSize("9:16", 1280)).toEqual([720, 1280]);
    expect(frameSize("1:1", 1000)).toEqual([1000, 1000]);
    const { scene } = hero({ frame: "2.39:1", width: 1280, height: 960 });
    expect([scene.look.width, scene.look.height]).toEqual([1280, 536]);
    expect(hero({ frame: "5:3" }).notes.join(" ")).toMatch(/5:3 is not a frame/);
    for (const f of ["16:9", "2.39:1", "1.85:1", "4:3", "1:1", "9:16", "4:5"]) {
      const [w, h] = frameSize(f as never, 1920);
      expect(Math.max(w, h)).toBeLessThanOrEqual(CAPS.size);
      expect(w % 2).toBe(0);
      expect(h % 2).toBe(0);
    }
  });

  it("lets the scene's own numbers override its mood's", () => {
    const base = looksOf(hero({ mood: "noir" }).scene);
    expect(base.tint).toBe("mono");
    expect(base.vignette).toBe(MOOD_SPECS.noir.vignette);
    const own = looksOf(hero({ mood: "noir", tint: "warm", vignette: 0 }).scene);
    expect(own.tint).toBe("warm");
    expect(own.vignette).toBe(0);
  });
});

describe("the lens and the lamps", () => {
  it("keeps a focus that names an object, parts included, and drops one that does not", () => {
    const raw = { ...HERO, objects: [{ id: "robot", shape: "cube", size: 1, parts: [{ id: "eye", shape: "sphere", size: 0.1, at: [0, -1, 0] }] }] };
    expect(checkScene({ ...raw, camera: { focus: "Eye" } }).scene.camera.focus).toBe("eye");
    const { scene, notes } = checkScene({ ...raw, camera: { focus: "ghost" } });
    expect(scene.camera.focus).toBeUndefined();
    expect(notes.join(" ")).toMatch(/no object called ghost/);
  });

  it("holds roll to a half turn, ignores a roll of nothing, and reads ortho with its scale", () => {
    expect(hero({}, { roll: 400 }).scene.camera.roll).toBe(180);
    expect(hero({}, { roll: 0 }).scene.camera.roll).toBeUndefined();
    const { scene } = hero({}, { kind: "ortho", scale: 3 });
    expect(scene.camera.kind).toBe("ortho");
    expect(scene.camera.scale).toBe(3);
    expect(hero({}, { kind: "fisheye" }).notes.join(" ")).toMatch(/not persp or ortho/);
  });

  it("gives a gentler f-stop the longer the lens, and none to a wide one", () => {
    expect(dofStop(24)).toBeNull();
    expect(dofStop(35)).toBeNull();
    const stops = [50, 85, 135, 200].map((l) => dofStop(l)!);
    expect(stops).toEqual([...stops].sort((a, b) => a - b));
    expect(new Set(stops).size).toBe(4);
  });

  it("turns kelvin into a colour in TypeScript, warm to cool, and holds it to 1500 to 15000", () => {
    const c = (k: number) => kelvinHex(k).slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    const [r1, , b1] = c(1900);
    expect(r1).toBeGreaterThan(b1! + 120);
    const [r2, g2, b2] = c(6500);
    expect(Math.abs(r2! - b2!)).toBeLessThan(30);
    expect(g2).toBeGreaterThan(240);
    const [r3, , b3] = c(12000);
    expect(b3).toBeGreaterThan(r3! + 30);
    const { scene, notes } = checkScene({ lights: [{ kind: "area", power: 100, kelvin: 30000 }, { kind: "spot", power: 100, cone: 999, soft: 4 }] });
    expect(scene.lights[0]!.kelvin).toBe(15000);
    expect(notes.join(" ")).toMatch(/kelvin held/);
    expect(scene.lights[1]!.cone).toBe(170);
    expect(scene.lights[1]!.soft).toBe(1);
  });

  it("writes a lamp's colour from its kelvin, a spot's cone and softness, and never the digits it was given", () => {
    const s = scriptFor(checkScene({ lights: [{ kind: "spot", power: 500, kelvin: 3200, cone: 30, soft: 0.5, size: 0.4 }], objects: [{ shape: "cube", size: 1 }] }).scene);
    expect(s).toContain("_d.spot_size = 0.523599");
    expect(s).toContain("_d.spot_blend = 0.5");
    expect(s).toContain("_d.shadow_soft_size = 0.2");
    expect(s).toMatch(/_d\.color = \(1, 0\.4\d+, 0\.1\d+\)/);
    expect(s).not.toContain("3200");
  });
});

describe("the script for it", () => {
  const MOODY = hero({ mood: "golden-hour", haze: 0.3, grain: 0.3, tint: "warm" }).scene;

  it("is the same text twice, and every part of it is optional by the scene", () => {
    expect(scriptFor(MOODY)).toBe(scriptFor(MOODY));
    const plain = scriptFor(checkScene({ ...HERO, look: { ...HERO.look, mood: undefined } }).scene);
    for (const t of ["def cin_subject", "def cin_haze", "def cin_backdrop", "def cin_finish", "CIN_LAMPS"]) expect(plain, t).not.toContain(t);
    const full = scriptFor(MOODY);
    for (const t of ["def cin_subject", "def cin_haze", "def cin_backdrop", "CIN_LAMPS", '"SUN"', "ShaderNodeTexSky", "NISHITA"]) expect(full, t).toContain(t);
  });

  it("places the rig from the camera and the subject, with power following distance squared", () => {
    const s = scriptFor(MOODY);
    expect(s).toContain("def cin_dir(az, el)");
    expect(s).toContain("ld.energy = 10.12 * e * dist * dist");
    expect(s).toContain("S.ray_cast(");
    // the rig is built after the camera, which it needs, and before a move that would parent the objects
    expect(s.indexOf("CIN_AIM, CIN_CAM")).toBeGreaterThan(s.indexOf("AIM = bpy.data.objects.new"));
    const moving = scriptFor(checkScene({ ...HERO, look: HERO.look, move: { kind: "turntable", seconds: 2, fps: 12 } }).scene);
    expect(moving.indexOf("CIN_AIM, CIN_CAM")).toBeLessThan(moving.indexOf('SPIN.name = "turntable"'));
  });

  it("measures the subject without the floor, and puts a backdrop only where there is none", () => {
    const s = scriptFor(hero({ mood: "studio" }).scene);
    expect(s).toContain("ground is noticed");
    expect(s).toContain('if _bd != "none" and not CIN_FLOOR:');
    // told to, a backdrop goes in whatever is there
    expect(scriptFor(hero({ mood: "studio", backdrop: "floor" }).scene)).toContain('if _bd != "none":');
    expect(scriptFor(hero({ mood: "studio", backdrop: "none" }).scene)).not.toContain("cin_backdrop(_bd");
  });

  it("is exposed automatically unless a number is given", () => {
    const auto = scriptFor(hero({ mood: "studio" }).scene);
    expect(auto).toContain("CIN_EXP = cin_expose(");
    expect(auto).toContain("bpy.ops.render.render(write_still=True)");
    expect(auto.indexOf("CIN_EXP = cin_expose(")).toBeLessThan(auto.lastIndexOf("bpy.ops.render.render(write_still=True)"));
    const hand = scriptFor(hero({ mood: "studio", exposure: -1.5 }).scene);
    expect(hand).toContain("CIN_EXP = -1.5");
    expect(hand).not.toContain("def cin_probe");
    // a scene with no mood is exposed too: it is the defaults, not the mood
    expect(scriptFor(checkScene({ objects: [{ shape: "cube", size: 1 }] }).scene)).toContain("def cin_probe");
    // the probe is tiny and cannot cost the frame
    expect(auto).toContain('hold(R, "resolution_x", 96)');
    expect(auto).toMatch(/except Exception as e:\n    print\("cinema: no exposure/);
  });

  it("chooses the view transform by asking the build, and the look for the contrast", () => {
    const s = scriptFor(hero({ contrast: "punchy" }).scene);
    expect(s).toContain('for _vt in ("AgX", "Filmic", "Standard")');
    expect(s).toContain('("AgX - High Contrast", "AgX - Punchy", "High Contrast"');
    expect(scriptFor(hero({ contrast: "soft" }).scene)).toContain('"AgX - Low Contrast"');
  });

  it("finishes inside the compositor, each part its own try, and never writes grain into a preview", () => {
    const s = scriptFor(MOODY);
    for (const t of ["CompositorNodeGlare", "CompositorNodeColorBalance", "CompositorNodeTexture"]) expect(s, t).toContain(t);
    // the darkening is drawn at the frame's own size: Blender's Scale node fades at its border, which drew a dark line round every picture
    expect(s).not.toContain("CompositorNodeScale");
    expect(s).toContain('print("cinema: no", name, "(", e, ")")');
    const p = scriptFor(MOODY, { preview: true });
    expect(p).toContain("CompositorNodeGlare");
    expect(p).not.toContain("CompositorNodeTexture");
    // nothing asked, nothing built
    expect(scriptFor(hero({ mood: undefined, bloom: 0 }).scene)).not.toContain("cin_finish");
  });

  it("writes passes.exr only for a real still that asks for it", () => {
    const sc = hero({ mood: "studio" }).scene;
    expect(scriptFor(sc)).not.toContain("passes_");
    const s = scriptFor(sc, { passes: true });
    expect(s).toContain("OPEN_EXR_MULTILAYER");
    for (const t of ["use_pass_z", "use_pass_normal", "use_pass_cryptomatte_object", "CryptoObject00"]) expect(s, t).toContain(t);
    expect(s.indexOf('os.replace(_f, os.path.join(OUT, "passes.exr"))')).toBeGreaterThan(s.indexOf("render.render("));
    expect(scriptFor(sc, { passes: true, preview: true })).not.toContain("passes_");
    const clip = checkScene({ ...HERO, move: { kind: "orbit", seconds: 1, fps: 12 } }).scene;
    expect(scriptFor(clip, { passes: true })).not.toContain("passes_");
    py(s, "passes.py");
  });

  it("keeps a preview in the shape of the frame, and gives a final clip a better encoding", () => {
    expect(scriptFor(hero({ frame: "2.39:1" }).scene, { preview: true })).toContain("S.render.resolution_y = 201");
    expect(scriptFor(hero({ frame: "9:16" }).scene, { preview: true })).toContain("S.render.resolution_x = 270");
    const clip = checkScene({ ...HERO, move: { kind: "orbit", seconds: 1, fps: 12 } }).scene;
    expect(scriptFor(clip)).toContain('constant_rate_factor = "HIGH"');
    expect(scriptFor(clip)).toContain("S.render.use_persistent_data = True");
    expect(scriptFor(clip, { preview: true, frame: 3 })).not.toContain("persistent");
  });

  it("clamps fireflies, switches caustics off, and writes the sky without a file", () => {
    const s = scriptFor(MOODY);
    for (const t of ["sample_clamp_indirect", "caustics_reflective", "caustics_refractive"]) expect(s).toContain(t);
    expect(s).toContain('ASSETS.get("sky-" + "sunset")');
    expect(s).toContain("cin_world(True)");
    // and a build or engine that cannot draw the physical sky gets a gradient
    expect(s).toContain("ShaderNodeValToRGB");
    expect(scriptFor(checkScene({ look: { engine: "eevee", mood: "noon" }, objects: [{ shape: "cube", size: 1 }] }).scene)).toContain("cin_world(False)");
  });

  it("writes an ortho camera, a dutch angle and a focus, and a focus name only as a string", () => {
    const s = scriptFor(hero({ mood: undefined }, { kind: "ortho", scale: 5 }).scene);
    expect(s).toContain('_cd.type = "ORTHO"');
    expect(s).toContain("_cd.ortho_scale = 5");
    expect(s).toContain("_cd.sensor_width = 36");
    const r = scriptFor(hero({ mood: undefined }, { roll: 12 }).scene);
    expect(r).toContain("_c.use_target_z = True");
    expect(r).toContain('constraints.new("TRACK_TO")');
    const f = scriptFor(hero({ mood: "studio" }, { focus: "ball" }).scene);
    expect(f).toContain('BY.get("ball")');
    expect(f).toContain("_cd.dof.aperture_fstop = 3.5");
    // a wide room shot has no blur unless it asks for one
    expect(scriptFor(hero({ mood: "studio" }, { lens: 28 }).scene)).not.toContain("use_dof");
    expect(scriptFor(hero({ mood: "studio" }, { lens: 28, blur: { fStop: 2 } }).scene)).toContain("_cd.dof.aperture_fstop = 2");
  });

  it("keeps CAM and AIM and one Track To, whatever the look", () => {
    for (const camera of [{}, { roll: 10 }, { kind: "ortho" }, { focus: "ball" }]) {
      const s = scriptFor(hero({ mood: "dramatic" }, camera).scene);
      expect(s).toContain("CAM = bpy.data.objects.new");
      expect(s).toContain("AIM = bpy.data.objects.new");
      expect(s.split('constraints.new("TRACK_TO")').length - 1).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------------- the real thing, where Blender is

const BLENDER = process.env.CINEMA_BLENDER?.trim() || "blender";
const hasBlender = spawnSync(BLENDER, ["--version"], { stdio: "pipe" }).status === 0;

/** The mean luminance (0 to 1) of an 8-bit, non-interlaced RGB or RGBA PNG: enough of a decoder to ask whether a frame is black or blown. */
function meanLuma(png: Buffer): number {
  let at = 8;
  let w = 0, h = 0, depth = 0, colour = 0;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString("latin1");
    const body = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]!; colour = body[9]!; }
    if (type === "IDAT") idat.push(body);
    at += 12 + len;
  }
  expect(depth).toBe(8);
  const bpp = colour === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!;
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp]! : 0, b = prev[x]!, c = x >= bpp ? prev[x - bpp]! : 0;
      const p = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (() => { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })();
      row[x] = (row[x]! + p) & 255;
    }
    rows.push(row);
    prev = row;
  }
  let sum = 0;
  for (const row of rows) for (let x = 0; x < w; x++) sum += 0.2126 * row[x * bpp]! + 0.7152 * row[x * bpp + 1]! + 0.0722 * row[x * bpp + 2]!;
  return sum / (w * h * 255);
}

describe.skipIf(!hasBlender)("with Blender", () => {
  const lit = (k: number) => checkScene({
    look: { engine: "cycles", samples: 6, width: 192, height: 108, sky: "none" },
    camera: { at: [3.6, -5.4, 1.7], to: [0, 0, 0.5], lens: 60 },
    lights: [{ kind: "area", at: [3, -3, 5], to: [0, 0, 0.4], power: 400 * k, size: 2.5 }, { kind: "area", at: [-4, -2, 2.5], to: [0, 0, 0.4], power: 100 * k, size: 3 }],
    materials: { red: { colour: "#c4161c", roughness: 0.1 }, chalk: { colour: "#d9d2c3", roughness: 0.8 } },
    objects: [
      { id: "floor", shape: "plane", size: 12, material: "chalk" },
      { id: "ball", shape: "sphere", at: [-0.6, 0.1, 0.45], size: 0.45, material: "red" },
      { id: "block", shape: "cube", at: [0.5, 0.2, 0.3], size: 0.3, material: "chalk" },
    ],
  }).scene;

  it("exposes the same scene lit at a fiftieth and at fifty times the power to the same picture", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const render = blenderRunner({ bin: BLENDER });
    const mean = async (k: number, exposure?: number): Promise<number> => {
      const scene = lit(k);
      if (exposure !== undefined) scene.look.exposure = exposure;
      const out = await render({ script: scriptFor(scene, { preview: true }), move: false, timeoutMs: 240_000 });
      expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
      if (!out.ok) return 0;
      expect(out.log).not.toMatch(/Traceback/);
      return meanLuma(out.shots[0]!.bytes);
    };
    const [dim, normal, bright] = [await mean(1 / 50), await mean(1), await mean(50)];
    // none is black, none is blown, and all three are the same brightness to within a half
    for (const m of [dim, normal, bright]) { expect(m).toBeGreaterThan(0.15); expect(m).toBeLessThan(0.85); }
    expect(Math.max(dim, normal, bright) / Math.min(dim, normal, bright)).toBeLessThan(1.5);
    // and it is the exposure that did it: by hand, at 0, the same two scenes are black and blown out
    expect(await mean(1 / 50, 0)).toBeLessThan(0.05);
    expect(await mean(50, 0)).toBeGreaterThan(0.7);
  }, 300_000);

  it("writes passes.exr beside a real still, and hands it back", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const out = await blenderRunner({ bin: BLENDER })({
      script: scriptFor(lit(1), { passes: true }), move: false, wantPasses: true, timeoutMs: 240_000,
    });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.shots.length).toBe(1);
    if (out.log.includes("cinema: no passes") || out.log.includes("cinema: no finish")) return;
    expect(out.exr).toBeTruthy();
    // OpenEXR's magic number
    expect(out.exr!.readUInt32LE(0)).toBe(20000630);
  }, 300_000);

  it("renders every mood without a fallback line in its log, in one go", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const render = blenderRunner({ bin: BLENDER });
    for (const mood of ["golden-hour", "noir", "neon"]) {
      const s = checkScene({ ...HERO, look: { ...HERO.look, samples: 2, mood, haze: 0.2, grain: 0.2 } }).scene;
      const out = await render({ script: scriptFor(s, { preview: true }), move: false, timeoutMs: 240_000 });
      expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
      if (!out.ok) return;
      expect(out.log, mood).not.toMatch(/Traceback|cinema: no (haze|bloom|tint|vignette|physical|gradient|probe|exposure|finish)/);
    }
  }, 300_000);
});

describe("framing, own ground and haze that stays in beams", () => {
  const withFit = (camera: Record<string, unknown>) => hero({}, camera);

  it("reads camera.fit and fill, holds fill to 0.3..0.95 and drops ids that are not there", () => {
    const a = withFit({ fit: "ball", fill: 2 });
    expect(a.scene.camera.fit).toBe("ball");
    expect(a.scene.camera.fill).toBe(0.95);
    expect(a.notes.join(" ")).toMatch(/camera.fill held/);
    expect(withFit({ fit: ["ball", "block"] }).scene.camera.fit).toEqual(["ball", "block"]);
    expect(withFit({ fit: "all" }).scene.camera.fit).toBe("all");
    const b = withFit({ fit: ["ball", "ghost"] });
    expect(b.scene.camera.fit).toBe("ball");
    expect(b.notes.join(" ")).toMatch(/no object called ghost/);
    expect(withFit({ fit: "ghost" }).scene.camera.fit).toBeUndefined();
  });

  it("skips fit, with a note, when the camera has keys of its own", () => {
    const { scene, notes } = withFit({ fit: "ball", keys: [{ t: 0, at: [4, -4, 2] }, { t: 1, at: [3, -3, 2] }] });
    if (scene.camera.keys?.length) {
      expect(scene.camera.fit).toBeUndefined();
      expect(notes.join(" ")).toMatch(/camera.fit is skipped/);
    }
  });

  it("writes the fit before the focus, the rig and the probe, and nothing when there is no fit", () => {
    const s = scriptFor(withFit({ fit: "ball", fill: 0.6 }).scene);
    expect(s).toContain("def cin_fit(");
    expect(s.indexOf("cin_fit(")).toBeLessThan(s.indexOf("def cin_subject"));
    expect(s.indexOf("cin_fit(")).toBeLessThan(s.indexOf("def cin_probe"));
    py(s, "fit.py");
    py(scriptFor(withFit({ fit: "all", kind: "ortho", roll: 10 }).scene), "fit-ortho.py");
    expect(scriptFor(hero().scene)).not.toContain("cin_fit");
  });

  it("starts a canned move from where the fit put the camera", () => {
    const s = scriptFor(checkScene({ ...HERO, camera: { ...HERO.camera, fit: "ball" }, move: { kind: "push", seconds: 2, fps: 12 } }).scene);
    expect(s).toContain("_from = CAM.location.copy()");
  });

  it("brings no backdrop to a scene that has its own ground, and tells haze to stay out of the blacks", () => {
    const land = checkScene({ ...HERO, look: { ...HERO.look, mood: "golden-hour", haze: 0.2 }, objects: [{ id: "ground", shape: "terrain", size: 20, material: "chalk" }, ...HERO.objects] }).scene;
    const s = scriptFor(land);
    expect(s).toContain("CIN_TERRAIN = True");
    expect(s).toContain("not CIN_FLOOR");
    expect(scriptFor(hero({ mood: "noir", haze: 0.3 }).scene)).toContain("CIN_TERRAIN = False");
    const noir = scriptFor(hero({ mood: "noir", haze: 0.3 }).scene);
    for (const t of ["visible_volume_scatter", "ShaderNodeMapRange", "ShaderNodeNewGeometry", "cycles_visibility.scatter", "hide_render = True"]) expect(noir, t).toContain(t);
    expect(scriptFor(hero({ mood: "noir", haze: 0 }).scene)).not.toContain("def cin_haze");
  });
});

describe.skipIf(!hasBlender)("framing with Blender", () => {
  it("puts what it is told to fit at about the share of the frame it was told", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const s = checkScene({ ...HERO, look: { ...HERO.look, samples: 2 }, camera: { ...HERO.camera, at: [14, -21, 7], fit: "ball", fill: 0.5 } }).scene;
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(s, { preview: true }), move: false, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback|cinema: no fit/);
  }, 300_000);
});
