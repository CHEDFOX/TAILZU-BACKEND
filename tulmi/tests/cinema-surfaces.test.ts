/**
 * SURFACES, AND THE CHECK THAT THEY ARE FINISHED (src/cinema/scene/surfaces.ts, bake.ts, eye.ts; docs/cinema-3d.md 4a, 4b, 4g):
 *
 *   - lacquer, car paint, cloth and skin are read, held to their limits, and written only where a material has them
 *   - the pictures are cleaned, a frame has a time to end by, and a machine with little memory is asked for less
 *   - a preview is looked at closely in the same run, and what is found is judged for its finish: once, on every run and every prop
 *   - a finishing round is kept only when it came out better than what it started from
 *   - a clip too long for the time is made smaller, and a picture that could not be made at its size is made once more, smaller
 *   - the model to take away wears pictures of its surfaces, and none of that can cost the render
 *   - and, where Blender is on this machine, every surface there is, run for real, and the pictures counted in the file
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Render, RenderJob } from "../src/cinema/scene/render.js";
import type { Verdict } from "../src/cinema/scene/eye.js";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor, CLOSE_LONG } = await import("../src/cinema/scene/script.js");
const { needsBake, BAKE } = await import("../src/cinema/scene/bake.js");
const { PATTERNS, CAPS } = await import("../src/cinema/scene/types.js");
const { isDull, isPlain, isWorse, lookAt, surfacesOf } = await import("../src/cinema/scene/eye.js");
const { finalOf, make, shrunk } = await import("../src/cinema/scene/make.js");
const { buildProp } = await import("../src/cinema/scene/props.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const BLENDER = process.env.CINEMA_BLENDER?.trim() || "blender";
const hasBlender = spawnSync(BLENDER, ["--version"], { stdio: "ignore" }).status === 0;
const py = (script: string, name = "scene.py"): void => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "cinema-surf-")), name);
  writeFileSync(file, script, "utf8");
  expect(() => execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" })).not.toThrow();
};
const wear = (material: Record<string, unknown>) => checkScene({ materials: { m: { colour: "#a02020", ...material } }, objects: [{ id: "thing", shape: "cube", material: "m" }] });

describe("what a surface can be", () => {
  it("reads lacquer, flakes, sheen and softness, holds them to their limits, and leaves out what is nothing", () => {
    const { scene } = wear({ coat: 4, flakes: 0.5, sheen: -1, soft: { depth: 9, colour: "#abc" } });
    expect(scene.materials.m).toMatchObject({ coat: 1, flakes: 0.5, soft: { depth: 1, colour: "#aabbcc" } });
    expect(scene.materials.m).not.toHaveProperty("sheen");
    const plain = wear({}).scene.materials.m!;
    for (const k of ["coat", "flakes", "sheen", "soft"]) expect(plain, k).not.toHaveProperty(k);
  });

  it("gives skin its softness and carbon its lacquer, unless the scene says otherwise", () => {
    expect(wear({ pattern: { kind: "skin", scale: 60 } }).scene.materials.m!.soft).toMatchObject({ depth: 0.0035 });
    expect(wear({ pattern: { kind: "carbon", scale: 90 } }).scene.materials.m!.coat).toBe(1);
    expect(wear({ pattern: { kind: "carbon", scale: 90 }, coat: 0 }).scene.materials.m!.coat).toBeUndefined();
  });

  it("writes what a material has and nothing for one that has none, and every kind of it is Python", () => {
    const s = scriptFor(wear({ coat: 1, flakes: 0.6 }).scene);
    expect(s).toMatch(/M\["m"\] = mat\([^\n]*coat=1, flakes=0\.6\)/);
    expect(scriptFor(wear({}).scene)).not.toMatch(/M\["m"\] = mat\([^\n]*(?:coat|flakes|sheen|soft)=/);
    for (const kind of PATTERNS) py(scriptFor(wear({ pattern: { kind, scale: 5 }, sheen: 0.4 }).scene, { glb: true }), `${kind}.py`);
  });
});

describe("a clean, sharp picture", () => {
  it("is large when the scene does not say, and a clip is smaller and quicker; what the scene says is kept", () => {
    const still = checkScene({ objects: [{ shape: "cube" }] }).scene;
    expect([still.look.width, still.look.height, still.look.samples]).toEqual([1920, 1440, 128]);
    const clip = checkScene({ objects: [{ shape: "cube" }], move: { kind: "turntable", seconds: 3, fps: 24 } }).scene;
    expect([clip.look.width, clip.look.height, clip.look.samples]).toEqual([1280, 960, 48]);
    const asked = checkScene({ look: { width: 1600, height: 900, samples: 200 }, objects: [{ shape: "cube" }], move: { kind: "turntable", seconds: 3, fps: 24 } }).scene;
    expect([asked.look.width, asked.look.height, asked.look.samples]).toEqual([1600, 900, 200]);
    expect(CAPS.size).toBe(2560);
  });

  it("clears the noise by the memory there is, and never fails a render over it", () => {
    const s = scriptFor(checkScene({ objects: [{ shape: "cube" }] }).scene);
    expect(s).toContain("def denoise(");
    expect(s).toContain("free_gb()");
    // a container's own limit, in both the places a kernel writes it
    for (const f of ["memory.max", "memory.limit_in_bytes"]) expect(s, f).toContain(f);
    expect(s).toMatch(/denoise\(1920, 1440/);
  });

  it("a frame ends by its time with what it has", () => {
    const { scene } = checkScene({ objects: [{ shape: "cube" }] });
    expect(scriptFor(scene, { limitS: 90 })).toContain("S.cycles.time_limit = 90");
    expect(scriptFor(scene)).not.toContain("time_limit =");
  });

  it("a still has half its time, a clip shares its own out, and one too long for its size is made smaller", () => {
    const still = checkScene({ objects: [{ shape: "cube" }] }).scene;
    expect(finalOf(still, 600_000)).toEqual({ scene: still, limitS: 300 });
    expect(finalOf(still, 86_400_000).limitS).toBe(900);
    const clip = (seconds: number) => checkScene({ look: { width: 1920, height: 1080 }, objects: [{ shape: "cube" }], move: { kind: "orbit", seconds, fps: 24 } }).scene;
    expect(finalOf(clip(4), 1_800_000).scene.look).toMatchObject({ width: 1920, height: 1080 });
    const long = finalOf(clip(10), 1_800_000);
    expect(long.scene.look).toMatchObject({ width: 1280, height: 720 });
    expect(long.limitS).toBeGreaterThanOrEqual(1);
    expect(long.limitS).toBeLessThan(5);
    expect(finalOf(clip(20), 1_000_000).scene.look).toMatchObject({ width: 960, height: 540 });
    expect(shrunk(still, 4000)).toBe(still);
  });
});

describe("the close look", () => {
  const { scene } = wear({});
  it("is one more picture of a preview, in the same run, and never of the real render", () => {
    const s = scriptFor(scene, { preview: true, close: true });
    expect(s).toContain("ray_cast");
    expect(s).toContain(String(CLOSE_LONG));
    expect(s.indexOf("ray_cast")).toBeGreaterThan(s.indexOf("bpy.ops.render.render("));
    py(s);
    expect(scriptFor(scene, { close: true })).not.toContain("ray_cast");
    expect(scriptFor(scene, { preview: true })).not.toContain("ray_cast");
  });
});

// ---- the eye ---------------------------------------------------------------------------------------------------------------------

const ctx = (call: unknown) => ({ call: call as never, userId: "u", budget: { maxPaise: 10_000 } as never });
const textOf = (input: unknown): { purpose: string; user: string; pictures: number } => {
  const i = input as { purpose: string; messages: Array<{ content: unknown }> };
  const last = i.messages[i.messages.length - 1]!.content;
  const parts = Array.isArray(last) ? (last as Array<{ type: string; text?: string }>) : [{ type: "text", text: String(last) }];
  return { purpose: i.purpose, user: parts.filter((p) => p.type === "text").map((p) => p.text).join("\n"), pictures: parts.filter((p) => p.type === "image_url").length };
};

describe("the eye judges the finish", () => {
  it("is told what every surface is made of, and by which things it is worn", () => {
    const { scene } = checkScene({
      materials: { oak: { colour: "#b9803f", pattern: { kind: "wood", scale: 6 }, coat: 0.4 }, grey: { colour: "#888888" }, steel: { colour: "#cccccc", metallic: 1 } },
      objects: [{ id: "top", shape: "cube", material: "oak", parts: [{ id: "leg", shape: "cube", material: "grey" }] }, { id: "bowl", shape: "sphere", material: "steel" }],
    });
    expect(surfacesOf(scene.objects, scene.materials)).toBe("oak (wood pattern, coat) on top; grey (one even colour) on leg; steel (one even colour, metal) on bowl");
  });

  it("asks for the finish only when told what the surfaces are, and holds the score to 1 to 5", async () => {
    const seen: string[] = [];
    const call = async (i: unknown): Promise<unknown> => { seen.push(textOf(i).user); return { json: { ok: true, finish: { score: 9, note: "round the\n edges" } }, paise: 1, model: "m" }; };
    const asked = await lookAt(ctx(call), { ask: "a cup", png: PNG, round: 1, made: "clay (one even colour) on cup" });
    expect(asked.verdict!.finish).toEqual({ score: 5, note: "round the edges" });
    expect(seen[0]).toContain("clay (one even colour) on cup");
    const not = await lookAt(ctx(call), { ask: "a cup", png: PNG, round: 1 });
    expect(not.verdict!.finish).toBeUndefined();
    expect(seen[1]).not.toMatch(/finish/);
  });

  it("knows plain, dull and worse", () => {
    const v = (ok: boolean, look?: number, finish?: number): Verdict => ({ ok, issues: [], fix: "", ...(look ? { look: { score: look, note: "" } } : {}), ...(finish ? { finish: { score: finish, note: "" } } : {}) });
    expect([isPlain(v(true, 4, 3)), isPlain(v(true, 4, 4)), isPlain(v(true, 4))]).toEqual([true, false, false]);
    expect([isDull(v(true, 2)), isDull(v(true, 3))]).toEqual([true, false]);
    expect(isWorse(v(false, 5, 5), v(true, 1, 1))).toBe(true);
    expect(isWorse(v(true, 3, 3), v(true, 4, 3))).toBe(true);
    expect(isWorse(v(true, 3, 5), v(true, 4, 3))).toBe(false);
    // what only one of them was scored for says nothing about which is better
    expect(isWorse(v(true), v(true, 4, 3))).toBe(false);
  });
});

const SPEAKER = {
  look: { engine: "cycles", samples: 64, width: 1280, height: 960, sky: "studio" },
  camera: { at: [3, -3, 1.6], to: [0, 0, 0.5], lens: 85 }, lights: [{ kind: "key", power: 300 }],
  materials: { shell: { colour: "#1b1b1b" } },
  objects: [{ id: "speaker", shape: "cube", at: [0, 0, 0.5], size: [0.3, 0.25, 0.5], material: "shell" }],
};
/** A maker that answers with the speaker, then these patches, and an eye that gives these verdicts in turn. */
function room(verdicts: Array<Record<string, unknown>>, patches: Array<Record<string, unknown>> = [{ materials: { shell: { roughness: 0.2 } } }]) {
  const calls: Array<ReturnType<typeof textOf>> = [];
  let v = 0, p = 0;
  const call = async (i: unknown): Promise<unknown> => {
    const c = textOf(i); calls.push(c);
    if (c.purpose === "cinema.plan") return { json: { weight: "simple" }, paise: 1, model: "m" };
    if (c.purpose === "cinema.eye") return { json: verdicts[Math.min(v++, verdicts.length - 1)], paise: 3, model: "m" };
    if (c.purpose.endsWith(".fix")) return { json: patches[Math.min(p++, patches.length - 1)], paise: 4, model: "m" };
    if (c.purpose === "cinema.prop") return { json: { object: { id: "cup", shape: "cylinder", at: [0, 0, 0.05], size: [0.04, 0.04, 0.05], material: "clay" }, materials: { clay: { colour: "#885533" } } }, paise: 8, model: "m" };
    return { json: SPEAKER, paise: 20, model: "m" };
  };
  return { call, calls, purposes: () => calls.map((c) => c.purpose) };
}
/** A renderer that draws: a preview comes with its close look, when it was asked for one. */
const draws = (jobs: RenderJob[] = []): Render => async (job) => {
  jobs.push(job);
  const shots = [{ frame: 1, bytes: PNG, mime: "image/png" as const }];
  if (job.script.includes("ray_cast")) shots.push({ frame: 2, bytes: Buffer.concat([PNG, Buffer.from("close")]), mime: "image/png" as const });
  return { ok: true, shots, ms: 1, log: "" };
};

describe("every run is checked for its finish", () => {
  it("the eye is shown the close look beside the picture, in one call, and a finished thing goes straight to the real render", async () => {
    const r = room([{ ok: true, look: { score: 4, note: "" }, finish: { score: 4, note: "" } }]);
    const jobs: RenderJob[] = [];
    const made = await make(ctx(r.call), { ask: "a speaker", creation: "s", render: draws(jobs), store: null });
    expect(r.purposes()).toEqual(["cinema.plan", "cinema.scene", "cinema.eye"]);
    expect(r.calls[2]!.pictures).toBe(2);
    expect(r.calls[2]!.user).toContain("a close look at its surfaces and edges");
    expect(r.calls[2]!.user).toContain("shell (one even colour) on speaker");
    expect(jobs.filter((j) => j.script.includes("ray_cast")).length).toBe(1);
    expect(made.rounds[0]!.verdict!.finish!.score).toBe(4);
  });

  it("a plain one is sent back once, told what to change, and the better one is rendered", async () => {
    const r = room([{ ok: true, look: { score: 4, note: "" }, finish: { score: 2, note: "give shell a leather pattern and soften the edges" } }, { ok: true, look: { score: 4, note: "" }, finish: { score: 3, note: "still plain" } }]);
    const made = await make(ctx(r.call), { ask: "a speaker", creation: "s", render: draws(), store: null });
    expect(r.purposes()).toEqual(["cinema.plan", "cinema.scene", "cinema.eye", "cinema.scene.fix", "cinema.eye"]);
    expect(r.calls[3]!.user).toContain("for the finish: give shell a leather pattern and soften the edges");
    expect(r.calls[3]!.user).not.toContain("for the look:");
    expect(made.scene!.materials.shell!.roughness).toBe(0.2);
    expect(made.why).toBe("done");
  });

  it("dull and plain at once is one round told both", async () => {
    const r = room([{ ok: true, look: { score: 1, note: "add a rim light" }, finish: { score: 1, note: "round the edges" } }, { ok: true, look: { score: 5, note: "" }, finish: { score: 5, note: "" } }]);
    await make(ctx(r.call), { ask: "a speaker", creation: "s", render: draws(), store: null });
    const fix = r.calls.find((c) => c.purpose === "cinema.scene.fix")!.user;
    expect(fix).toContain("for the look: add a rim light");
    expect(fix).toContain("for the finish: round the edges");
    expect(r.purposes().filter((p) => p === "cinema.scene.fix").length).toBe(1);
  });

  it.each([
    ["wrong", { ok: false, issues: ["the speaker is gone"], fix: "bring it back" }],
    ["lower", { ok: true, look: { score: 2, note: "" }, finish: { score: 3, note: "" } }],
  ])("a finishing round that came out %s is not kept", async (_how, after) => {
    const r = room([{ ok: true, look: { score: 4, note: "" }, finish: { score: 3, note: "add detail" } }, after]);
    const store = new MemoryBlobStore();
    const made = await make(ctx(r.call), { ask: "a speaker", creation: "s", render: draws(), store });
    expect(made.scene!.materials.shell!.roughness).not.toBe(0.2);
    expect(made.kept.preview!.key).toMatch(/preview-1\.png$/);
    expect([made.ok, made.why]).toEqual([true, "done"]);
  });

  it("a machine that draws no close look is judged from the picture alone", async () => {
    const r = room([{ ok: true, look: { score: 4, note: "" } }]);
    const render: Render = async () => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" });
    expect((await make(ctx(r.call), { ask: "a speaker", creation: "s", render, store: null })).ok).toBe(true);
    expect(r.calls[2]!.pictures).toBe(1);
  });

  it("a picture that could not be made at its size is made once more, smaller, and it says so", async () => {
    const jobs: RenderJob[] = [];
    const drawn = draws(jobs);
    const big = room([{ ok: true, look: { score: 4, note: "" }, finish: { score: 4, note: "" } }]);
    const render: Render = async (job) => (job.wantGlb && job.script.includes("resolution_x = 1920") ? (jobs.push(job), { ok: false, error: "it stopped with code 137", ms: 5, log: "" }) : drawn(job));
    const call = async (i: unknown): Promise<unknown> => (textOf(i).purpose === "cinema.scene" ? { json: { ...SPEAKER, look: { sky: "studio" } }, paise: 20, model: "m" } : big.call(i));
    const made = await make(ctx(call), { ask: "a speaker", creation: "s", render, store: new MemoryBlobStore() });
    const real = jobs.filter((j) => j.wantGlb);
    expect(real.map((j) => /resolution_x = (\d+)/.exec(j.script)![1])).toEqual(["1920", "1280"]);
    expect(made.kept.final).toBeDefined();
    expect(made.notes!.join(" ")).toMatch(/full size could not be made here/);
  });
});

describe("a thing built on its own is finished too", () => {
  const rig = (render: Render) => ({ render, store: null, key: (f: string) => f, previewMs: 9_000, files: async () => ({}), spend: { paise: 0, until: Date.now() + 60_000 } });
  const cup = { ask: "a kitchen", entry: { name: "cup", what: "a clay cup" }, rounds: 2 };

  it("a plain one gets its next round, told what to change", async () => {
    const r = room([{ ok: true, finish: { score: 2, note: "give clay a glaze" } }, { ok: true, finish: { score: 4, note: "" } }], [{ materials: { clay: { coat: 0.8 } } }]);
    const got = await buildProp(ctx(r.call), { rig: rig(draws()) as never, ...cup });
    expect(r.purposes()).toEqual(["cinema.prop", "cinema.eye", "cinema.prop.fix", "cinema.eye"]);
    expect(r.calls[2]!.user).toContain("for the finish: give clay a glaze");
    expect(got.ok && got.prop.materials.clay!.coat).toBe(0.8);
    expect(got.ok && got.prop.verdict!.finish!.score).toBe(4);
  });

  it("the better of the two is the one kept", async () => {
    const r = room([{ ok: true, finish: { score: 3, note: "x" } }, { ok: false, issues: ["it fell over"], fix: "stand it up" }], [{ materials: { clay: { coat: 0.8 } } }]);
    const got = await buildProp(ctx(r.call), { rig: rig(draws()) as never, ...cup });
    expect(got.ok && got.prop.materials.clay!.coat).toBeUndefined();
    expect(got.ok && got.prop.verdict!.ok).toBe(true);
  });
});

// ---- the model to take away ------------------------------------------------------------------------------------------------------

describe("the model wears its surfaces", () => {
  it("is baked only for a real render that exports, and only when something wears what cannot be carried", () => {
    const { scene } = wear({ pattern: { kind: "wood", scale: 5 } });
    expect(needsBake(scene)).toBe(true);
    expect(needsBake(wear({ coat: 1 }).scene)).toBe(false);
    expect(needsBake(wear({ flakes: 0.5 }).scene)).toBe(true);
    const s = scriptFor(scene, { glb: true });
    expect(s).toContain(`bake_all(${BAKE.seconds}, ${BAKE.things})`);
    expect(s).toMatch(/try:\n {4}bake_all\([^\n]*\nexcept Exception as e:/);
    // after the picture, before the export
    expect(s.indexOf("bake_all(150")).toBeGreaterThan(s.indexOf("bpy.ops.render.render(write_still=True)"));
    expect(s.indexOf("bake_all(150")).toBeLessThan(s.indexOf("export_scene.gltf("));
    expect(scriptFor(scene, { glb: true, bakeS: 20 })).toContain("bake_all(20, ");
    for (const o of [{}, { preview: true, glb: true }]) expect(scriptFor(scene, o)).not.toContain("bake_all");
    expect(scriptFor(wear({}).scene, { glb: true })).not.toContain("bake_all");
  });
});

describe.skipIf(!hasBlender)("with Blender", () => {
  const run = async (scene: ReturnType<typeof checkScene>["scene"], o: Parameters<typeof scriptFor>[1], wantGlb = false) => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    const out = await blenderRunner({ bin: BLENDER })({ script: scriptFor(scene, o), move: false, wantGlb, timeoutMs: 280_000 });
    expect(out.ok, out.ok ? "" : out.error + out.log).toBe(true);
    if (!out.ok) throw new Error(out.error);
    expect(out.log).not.toMatch(/Traceback|cinema: no (?:pattern|flakes)|not baked/);
    return out;
  };

  it("draws every surface there is, and none of them falls back to its plain colour", async () => {
    const wears: Record<string, Record<string, unknown>> = Object.fromEntries(PATTERNS.map((k) => [k, { colour: "#a08060", metallic: k === "brushed" ? 1 : 0, pattern: { kind: k, scale: 5 } }]));
    Object.assign(wears, { paint: { colour: "#a01020", coat: 1, flakes: 0.7 }, velvet: { colour: "#602050", sheen: 1 }, wax: { colour: "#f0e0c0", soft: { depth: 0.02, colour: "#ffb070" } } });
    const names = Object.keys(wears);
    const { scene, notes } = checkScene({
      look: { samples: 2, width: 240, height: 180, sky: "studio" }, camera: { at: [0, -9, 7], to: [0, 0, 0], lens: 40 }, lights: [{ kind: "key", power: 800 }],
      materials: wears, objects: names.map((k, i) => ({ id: k, shape: i % 2 ? "cube" : "sphere", at: [(i % 6) - 2.5, Math.floor(i / 6) - 1.5, 0.3], size: 0.35, material: k })),
    });
    expect(notes).toEqual([]);
    const out = await run(scene, { preview: true });
    expect(out.shots.length).toBe(1);
  }, 300_000);

  it("looks closely at what the camera is there for, last of the pictures", async () => {
    const { scene } = checkScene({ look: { samples: 2, width: 320, height: 240, sky: "studio" }, camera: { at: [2, -3, 1.5], to: [0, 0, 0.4], lens: 50 }, objects: [{ shape: "plane", size: 8 }, { id: "ball", shape: "sphere", at: [0, 0, 0.4], size: 0.4 }] });
    const out = await run(scene, { preview: true, close: true });
    expect(out.shots.length).toBe(2);
    // a PNG's width is the four bytes after its header's name
    expect(out.shots[1]!.bytes.readUInt32BE(16)).toBe(CLOSE_LONG);
  }, 300_000);

  it("a model of a wooden thing carries its wood: colour, roughness and relief, one set for copies of one mesh", async () => {
    const { scene } = checkScene({
      look: { samples: 1, width: 64, height: 48, sky: "none" }, camera: { at: [2, -3, 1.5], to: [0, 0, 0.4] },
      materials: { oak: { colour: "#b9803f", pattern: { kind: "wood", scale: 4 } }, paint: { colour: "#ff0000", coat: 1, flakes: 0.8 } },
      objects: [{ id: "block", shape: "cube", size: 0.2, material: "oak", repeat: { count: 3, at: ["i*0.6", 0, 0.2] } }, { id: "car", shape: "sphere", at: [0, 1, 0.3], size: 0.3, material: "paint" }],
    });
    const out = await run(scene, { glb: true }, true);
    if (out.log.includes("cinema: no glb")) return; // (an exporter without numpy: cinema-script.test.ts says why)
    const glb = out.glb!;
    const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as {
      images?: Array<{ mimeType: string }>; meshes: unknown[];
      materials: Array<{ name: string; normalTexture?: unknown; pbrMetallicRoughness: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown; baseColorFactor?: number[] } }>;
    };
    const wood = gltf.materials.filter((m) => m.name.startsWith("oak"));
    expect(wood.length).toBe(1);
    expect(wood[0]!.pbrMetallicRoughness.baseColorTexture).toBeDefined();
    expect(wood[0]!.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined();
    expect(wood[0]!.normalTexture).toBeDefined();
    // (an exporter older than 4 packs the roughness again, as PNG)
    expect(gltf.images!.length).toBe(3);
    expect(gltf.images!.filter((i) => i.mimeType === "image/jpeg").length).toBeGreaterThanOrEqual(2);
    // paint's flakes are Blender's own: the model has its plain red, not black and not white
    const red = gltf.materials.find((m) => m.name.startsWith("paint"))!.pbrMetallicRoughness.baseColorFactor!;
    expect(red[0]).toBeGreaterThan(0.9);
    expect(red[1]).toBeLessThan(0.05);
  }, 300_000);
});
