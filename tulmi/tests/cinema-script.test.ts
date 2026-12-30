/**
 * A SCENE AS THE SCRIPT THAT BUILDS IT (src/cinema/script.ts, docs/cinema-3d.md):
 *
 *   - the same scene is the same text, byte for byte, so a render can be cached and a change reads as a diff
 *   - nothing from the scene becomes a path, a flag or a line of its own: text is escaped, assets are looked up by name
 *   - a preview is small and cheap whatever the scene asked for; the real one is what the scene asked for
 *   - a still comes back as one picture, a move as ONE clip, never a thousand frames to clean up
 *   - it is valid Python, by Python's own reading of it
 *   - the model to take away (a GLB) is written only when asked, never for a preview, and can never cost a person their render
 *   - a pattern is written as Blender's own nodes inside a try, so a build that lacks one still renders the plain colour
 *   - rise and truck keep the camera's aim with a constraint and move only where it stands
 *   - and, where Blender is on this machine, the real thing: seven patterns, a GLB, and two moves, run for real
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { PATTERNS } = await import("../src/cinema/scene/types.js");

const SCENE = checkScene({
  look: { engine: "cycles", samples: 128, width: 1280, height: 960, sky: "studio" },
  camera: { at: [4, -4, 2], to: [0, 0, 0.5], lens: 85, blur: { fStop: 2.8 } },
  lights: [{ kind: "key", power: 300 }, { kind: "fill", power: 80 }, { kind: "rim", power: 150 }],
  materials: { shell: { colour: "#1b1b1b", metallic: 0.1, roughness: 0.4 }, brass: { colour: "#b58b3a", metallic: 1, roughness: 0.25 } },
  objects: [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 12, shadowOnly: true },
    {
      id: "speaker", shape: "cube", at: [0, 0, 0.6], size: [0.4, 0.3, 0.6], material: "shell",
      mods: [{ kind: "bevel", width: 0.01, segments: 3 }, { kind: "smooth" }],
      parts: [{ id: "cone", shape: "cylinder", at: [0, -0.3, 0.7], turn: [90, 0, 0], size: [0.18, 0.18, 0.03], material: "brass" }],
    },
  ],
  seed: 7,
}).scene;

describe("the same scene, the same script", () => {
  it("writes the same text twice", () => {
    expect(scriptFor(SCENE)).toBe(scriptFor(SCENE));
  });

  it("is Python, as Python reads it", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cinema-py-"));
    const file = path.join(dir, "scene.py");
    writeFileSync(file, scriptFor(SCENE), "utf8");
    // Compiled, not run: there is no Blender here, and bpy would be the first import to fail.
    expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
  });

  it("builds everything the scene holds, by the names it gave them", () => {
    const s = scriptFor(SCENE);
    expect(s).toContain('"floor"');
    expect(s).toContain('"speaker"');
    expect(s).toContain('"cone"');
    expect(s).toContain("primitive_cube_add");
    expect(s).toContain("primitive_plane_add");
    expect(s).toContain("primitive_cylinder_add");
    expect(s).toContain("soft_edge(");
    expect(s).toContain("is_shadow_catcher");
    // the part hangs from the whole
    expect(s).toMatch(/o\d+\.parent = o\d+/);
  });

  it("turns a colour into light, not into the six digits it was written as", () => {
    const s = scriptFor(SCENE);
    expect(s).not.toContain("#b58b3a");
    expect(s).toMatch(/M\["brass"\] = mat\("brass", \(0\.4\d+, 0\.2\d+, 0\.0\d+, 1\.0\)/); // brass, in light rather than in hex
  });
});

describe("nothing from the scene escapes into the script", () => {
  it("escapes text, however it was written", () => {
    const nasty = checkScene({ objects: [{ shape: "text", text: 'he said "stop"\\ and left', size: 1 }] }).scene;
    const s = scriptFor(nasty);
    expect(s).toContain('\\"stop\\"');
    expect(s.split("\n").filter((l) => l.includes("stop")).length).toBe(1);
  });

  it("never writes a path: an asset is a name the runner looks up", () => {
    const withAsset = checkScene({ objects: [{ shape: "asset", asset: "speaker", size: 1 }] }).scene;
    const s = scriptFor(withAsset);
    expect(s).toContain('ASSETS.get("speaker")');
    expect(s).toContain('os.environ.get("CINEMA_ASSETS"');
    expect(s).not.toMatch(/\/home\/|\/etc\/|C:\\\\/);
  });

  it("takes where it writes from the runner, never from the scene", () => {
    expect(scriptFor(SCENE)).toContain('os.environ.get("CINEMA_OUT"');
  });
});

describe("a preview, and the real thing", () => {
  it("makes a preview small and cheap whatever the scene asked for", () => {
    const p = scriptFor(SCENE, { preview: true });
    expect(p).toContain("S.render.resolution_x = 480");
    expect(p).toContain("S.cycles.samples = 24");
    expect(p).toContain("write_still=True");
  });

  it("gives the real one what the scene asked for", () => {
    const s = scriptFor(SCENE);
    expect(s).toContain("S.render.resolution_x = 1280");
    expect(s).toContain("S.cycles.samples = 128");
    expect(s).toContain("S.cycles.seed = 7");
  });

  it("a move comes back as one clip, not as frames", () => {
    const moving = checkScene({ ...SCENE, move: { kind: "turntable", seconds: 4, fps: 24 } }).scene;
    const s = scriptFor(moving);
    expect(s).toContain("FFMPEG");
    expect(s).toContain("H264");
    expect(s).toContain("animation=True");
    expect(s).toContain("S.frame_end = 96");
    expect(s).toContain("turntable");
    // and its preview is still one cheap picture, from a third of the way in
    const p = scriptFor(moving, { preview: true, frame: 32 });
    expect(p).toContain("write_still=True");
    expect(p).toContain("S.frame_set(32)");
    expect(p).not.toContain("FFMPEG");
  });

  it("saves the file a person can take elsewhere", () => {
    expect(scriptFor(SCENE)).toContain("save_as_mainfile");
  });
});

describe("a machine with no graphics card", () => {
  it("falls from Eevee to Cycles at run time, because only the machine knows what it has", async () => {
    const { checkScene: check } = await import("../src/cinema/scene/check.js");
    const { scriptFor: write } = await import("../src/cinema/scene/script.js");
    const s = write(check({ look: { engine: "eevee", samples: 64 }, objects: [{ shape: "cube", size: 1 }] }).scene);
    expect(s).toContain("backend_type_get");
    expect(s).toContain('S.render.engine = "CYCLES"');
    expect(s).toContain("BLENDER_EEVEE_NEXT");
    // and it is still Python
    const dir = mkdtempSync(path.join(tmpdir(), "cinema-py-"));
    const file = path.join(dir, "eevee.py");
    writeFileSync(file, s, "utf8");
    expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
  });
});

const py = (text: string, name: string): void => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "cinema-py-")), name);
  writeFileSync(file, text, "utf8");
  expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
};

describe("the model to take away", () => {
  it("is exported only when asked for", () => {
    expect(scriptFor(SCENE)).not.toContain("export_scene.gltf");
    const s = scriptFor(SCENE, { glb: true });
    expect(s).toContain("bpy.ops.export_scene.gltf(");
    expect(s).toContain('"scene.glb"');
    expect(s).toContain('export_format="GLB"');
    for (const arg of ["export_apply=True", "export_cameras=True", "export_lights=True"]) expect(s).toContain(arg);
  });

  it("is never exported for a preview, whatever was asked", () => {
    expect(scriptFor(SCENE, { preview: true, glb: true })).not.toContain("gltf");
    expect(scriptFor(SCENE, { preview: true, frame: 1, glb: true })).not.toContain("gltf");
  });

  it("comes after the render, inside a try that only prints, so it can never cost a person their picture", () => {
    const s = scriptFor(SCENE, { glb: true });
    expect(s.indexOf("render.render(")).toBeGreaterThan(-1);
    expect(s.indexOf("export_scene.gltf(")).toBeGreaterThan(s.indexOf("render.render("));
    const tail = s.slice(s.indexOf("try:\n    if not hasattr(bpy.ops.export_scene"));
    expect(tail).toMatch(/^try:[\s\S]*export_scene\.gltf\([\s\S]*except Exception as e:\n    print\("cinema: no glb \(", e, "\)"\)/);
    expect(s.trimEnd().endsWith('print("cinema: done")')).toBe(true);
    // the exporter is enabled if the build left it off, and an argument this version does not know is dropped, not refused
    expect(s).toContain('addon_enable(module="io_scene_gltf2")');
    expect(s).toContain("get_rna_type().properties.keys()");
  });

  it("is the same text twice, and is Python", () => {
    expect(scriptFor(SCENE, { glb: true })).toBe(scriptFor(SCENE, { glb: true }));
    py(scriptFor(SCENE, { glb: true }), "glb.py");
  });

  it("does not change the script that is kept: it is the scene, not the extras", () => {
    expect(scriptFor(SCENE, { glb: false })).toBe(scriptFor(SCENE));
  });
});

describe("surfaces that are not flat", () => {
  const PATTERNED = checkScene({
    materials: {
      oak: { colour: "#b9803f", pattern: { kind: "wood", scale: 6 } },
      steel: { colour: "#bbbbbb", metallic: 1, roughness: 0.3, pattern: { kind: "brushed", scale: 60, bump: 0.2 } },
      plain: { colour: "#222222" },
    },
    objects: [
      { id: "top", shape: "cube", size: [1, 0.5, 0.05], material: "oak" },
      { id: "plate", shape: "cube", size: 0.2, material: "steel" },
      { id: "dull", shape: "cube", size: 0.2, material: "plain" },
    ],
  }).scene;

  it("writes the pattern as Blender's own shader nodes on the object's own space, with no UVs and no files", () => {
    const s = scriptFor(PATTERNED);
    for (const node of ["ShaderNodeTexCoord", "ShaderNodeMapping", "ShaderNodeTexNoise", "ShaderNodeTexVoronoi", "ShaderNodeMapRange", "ShaderNodeBump"]) expect(s).toContain(node);
    expect(s).toContain('tc.outputs["Object"]');
    expect(s).toContain("Base Color");
    // the node that only newer builds have, and the one that was removed, are not used
    expect(s).not.toMatch(/ShaderNodeMix\b|ShaderNodeTexMusgrave/);
    expect(s).not.toMatch(/uv_layers|uv_unwrap/);
    expect(s.slice(s.indexOf("def pattern("), s.indexOf("ALL = []"))).not.toContain("images.load");
    expect(s).toContain('"kind": "wood", "scale": 6');
    expect(s).toContain('"kind": "brushed", "scale": 60');
    // the plain material is called the way it always was
    expect(s).toMatch(/M\["plain"\] = mat\("plain", [^\n]*, 0\)\n/);
  });

  it("builds it inside a try, takes the nodes back out if it fails, and leaves the plain colour", () => {
    const s = scriptFor(PATTERNED);
    const at = s.indexOf("def pattern(");
    expect(at).toBeGreaterThan(-1);
    const body = s.slice(at, s.indexOf("ALL = []"));
    expect(body).toContain("    try:");
    expect(body).toMatch(/except Exception as e:\n\s+for x in made:\n\s+nt\.nodes\.remove\(x\)\n\s+print\("cinema: no pattern/);
    // it joins the surface last, so a build that fails half way has joined nothing
    for (const k of ["Base Color", "Roughness", "Metallic", "Normal"]) {
      expect(body.split(`b.inputs["${k}"])`).length - 1, k).toBe(1);
      expect(body.indexOf(`b.inputs["${k}"])`), k).toBeGreaterThan(body.indexOf("ShaderNodeBump"));
    }
  });

  it("drives roughness for every kind that is not one even polish, brushed metal most of all", () => {
    const s = scriptFor(PATTERNED);
    const brushed = s.slice(s.indexOf('kind == "brushed"'));
    expect(brushed.slice(0, brushed.indexOf("elif", 10))).toMatch(/rough = /);
  });

  it("writes none of it for a scene without a pattern, which is the script it always was", () => {
    const s = scriptFor(SCENE);
    expect(s).not.toContain("def pattern(");
    for (const t of ["ShaderNodeTexNoise", "ShaderNodeTexWave", "ShaderNodeTexBrick", "ShaderNodeTexChecker"]) expect(s).not.toContain(t);
    expect(s).not.toContain("ShaderNodeBump");
  });

  it("is the same text twice, is Python, and every kind of it is Python", () => {
    expect(scriptFor(PATTERNED)).toBe(scriptFor(PATTERNED));
    py(scriptFor(PATTERNED), "pattern.py");
    for (const kind of PATTERNS) {
      const one = checkScene({ materials: { m: { colour: "#808080", pattern: { kind, scale: 5 } } }, objects: [{ shape: "cube", size: 1, material: "m" }] }).scene;
      py(scriptFor(one), `${kind}.py`);
    }
  });

  it("fits the pattern to each object's own size, so a squashed cube is not stretched", () => {
    expect(scriptFor(PATTERNED)).toContain("m = m.copy()");
    expect(scriptFor(PATTERNED)).toContain("abs(ob.scale[0])");
  });
});

describe("rise and truck", () => {
  const move = (kind: string, amount: number) => checkScene({ ...SCENE, move: { kind, seconds: 2, fps: 12, amount } }).scene;

  it("a rise keeps the camera's aim with a Track To, and keys only where it stands, straight up", () => {
    const s = scriptFor(move("rise", 3));
    expect(s).toContain('CAM.constraints.new("TRACK_TO")');
    expect(s).toContain('_c.track_axis = "TRACK_NEGATIVE_Z"');
    expect(s).toContain("_step = Vector((0, 0, 3))");
    expect(s).toContain('CAM.keyframe_insert("location", frame=1)');
    expect(s).toContain('CAM.keyframe_insert("location", frame=24)');
    expect(s).toContain("S.frame_end = 24");
    // Blender's own eased keyframes: nothing sets the interpolation
    expect(s).not.toContain("LINEAR");
    // and it comes back as one clip
    expect(s).toContain("FFMPEG");
  });

  it("a truck slides to the camera's own right, which a negative amount makes its left", () => {
    const s = scriptFor(move("truck", 2));
    expect(s).toContain('CAM.constraints.new("TRACK_TO")');
    expect(s).toContain("_look.cross(Vector((0, 0, 1)))");
    expect(s).toContain("_step = _right * 2");
    expect(scriptFor(move("truck", -2))).toContain("_step = _right * -2");
  });

  it("always aims the camera at AIM, an empty where it looks, by one Track To, whatever the move", () => {
    for (const kind of ["rise", "truck", "turntable", "orbit", "push"]) {
      const py = scriptFor(move(kind, 1));
      expect(py).toContain("AIM.location = (0, 0, 0.5)");
      expect(py.split('constraints.new("TRACK_TO")').length - 1).toBe(1);
    }
  });

  it("is the same text twice, and Python, and a preview of it is one picture", () => {
    for (const kind of ["rise", "truck"]) {
      expect(scriptFor(move(kind, 2))).toBe(scriptFor(move(kind, 2)));
      py(scriptFor(move(kind, 2)), `${kind}.py`);
      const p = scriptFor(move(kind, 2), { preview: true, frame: 8 });
      expect(p).toContain("write_still=True");
      expect(p).toContain("S.frame_set(8)");
    }
  });
});

// ---------------------------------------------------------------------------------- the real thing, where Blender is

/** Where this machine's Blender is, if it has one: CINEMA_BLENDER, else whatever `blender` is on the path (as the app asks). */
const BLENDER = process.env.CINEMA_BLENDER?.trim() || "blender";
const hasBlender = spawnSync(BLENDER, ["--version"], { stdio: "pipe" }).status === 0;

describe.skipIf(!hasBlender)("with Blender", () => {
  const SEVEN = checkScene({
    look: { engine: "cycles", samples: 8, width: 480, height: 360, sky: "none" },
    camera: { at: [0, -8.5, 6], to: [0, -0.9, 0.3], lens: 36 },
    lights: [{ kind: "key", power: 900, at: [3, -4, 6] }, { kind: "fill", power: 300 }],
    materials: Object.fromEntries(["noise", "wood", "marble", "brick", "checker", "weave", "brushed"].map((k) => [k, { colour: "#a08060", metallic: k === "brushed" ? 1 : 0, roughness: 0.4, pattern: { kind: k, scale: 4 } }])),
    objects: [
      { id: "floor", shape: "plane", at: [0, 0, 0], size: 12 },
      ...["noise", "wood", "marble", "brick", "checker", "weave", "brushed"].map((k, i) => ({ id: `o-${k}`, shape: i % 2 ? "cube" : "sphere", at: [(i % 4 - 1.5) * 1.9, i < 4 ? 0 : -2.2, 0.7], size: i % 2 ? [0.6, 0.6, 0.35] : 0.65, material: k })),
    ],
  }).scene;

  it("renders the seven patterns and exports a GLB, with no fallback line in the log", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(SEVEN, { glb: true }), move: false, wantGlb: true, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.log).not.toMatch(/Traceback/);
    expect(out.log).not.toContain("cinema: no pattern");
    expect(out.shots[0]!.mime).toBe("image/png");
    expect(out.shots[0]!.bytes.subarray(1, 4).toString()).toBe("PNG");
    // The exporter needs numpy, which a Blender package may not bring (the Dockerfile installs it). Without it the render is
    // still whole and the log says so; with it the file is a binary glTF.
    if (out.log.includes("cinema: no glb")) expect(out.glb).toBeUndefined();
    else {
      expect(out.glb).toBeTruthy();
      expect(out.glb!.subarray(0, 4).toString()).toBe("glTF");
      // and a scene.glb is never mistaken for a picture
      expect(out.shots.length).toBe(1);
    }
  }, 300_000);

  it.each(["rise", "truck"])("renders a one-second %s as a clip that is not empty", async (kind) => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const scene = checkScene({
      look: { engine: "cycles", samples: 4, width: 480, height: 360, sky: "none" },
      camera: { at: [0, -6, 1.5], to: [0, 0, 0.6], lens: 40 }, lights: [{ kind: "key", power: 600 }],
      move: { kind, seconds: 1, fps: 12, amount: 3 },
      objects: [{ id: "floor", shape: "plane", size: 10 }, { id: "box", shape: "cube", at: [0, 0, 0.5], size: 0.5 }],
    }).scene;
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(scene), move: true, timeoutMs: 240_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) return;
    expect(out.shots[0]!.mime).toBe("video/mp4");
    expect(out.shots[0]!.bytes.length).toBeGreaterThan(1_000);
  }, 300_000);
});
