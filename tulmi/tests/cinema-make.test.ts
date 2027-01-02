/**
 * THE LOOP (src/cinema/scene/make.ts, docs/cinema-3d.md): build, look, fix, and only then render the real thing.
 *
 *   - the eye is what ends it: happy, and it goes straight to the full render
 *   - unhappy, and the NEXT build is told what was wrong, in the eye's own words
 *   - a script that will not run is handed back to the model as the thing to fix
 *   - the money runs out, and everything made up to then is still kept, and the last version that rendered is the one they get
 *   - what is kept is kept under this person's own keys: the script, the preview, the final
 *   - no bucket at all, and the loop still runs
 *   - the REAL render asks for the model to take away (a GLB) and keeps it as scene.glb; a preview and the side views never do,
 *     an oversized one is not kept, and a renderer that returns none changes nothing else
 */
import { describe, expect, it } from "vitest";

const { make, sceneUser, resumeFrom } = await import("../src/cinema/scene/make.js");
const { ROOM } = await import("../src/cinema/scene/room.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { checkScene } = await import("../src/cinema/scene/check.js");
import type { Render, RenderJob } from "../src/cinema/scene/ports.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

/** A scene a model might answer with: a thing on a floor, lit, with a camera on it. */
const SCENE = (colour = "#1b1b1b"): Record<string, unknown> => ({
  look: { engine: "cycles", samples: 64, width: 1280, height: 960, sky: "studio" },
  camera: { at: [3, -3, 1.6], to: [0, 0, 0.4], lens: 85 },
  lights: [{ kind: "key", power: 300 }, { kind: "fill", power: 90 }],
  materials: { shell: { colour, metallic: 0.2, roughness: 0.4 } },
  objects: [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 10, shadowOnly: true },
    { id: "box", shape: "cube", at: [0, 0, 0.4], size: 0.4, material: "shell" },
  ],
});

/** A model that answers scenes and verdicts, and remembers every prompt it was given. */
function brain(o: { verdicts: Array<{ ok: boolean; issues?: string[]; fix?: string }>; scenes?: Array<Record<string, unknown>>; plan?: Record<string, unknown> | null; patches?: Array<Record<string, unknown>> }) {
  const prompts: Array<{ purpose: string; user: string; pictures: number }> = [];
  let scene = 0;
  let look = 0;
  let fix = 0;
  const call = async (input: unknown): Promise<unknown> => {
    const i = input as { purpose: string; messages: Array<{ role: string; content: unknown }> };
    const last = i.messages[i.messages.length - 1]!;
    const parts = Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }];
    const text = parts.filter((p) => (p as { type: string }).type === "text").map((p) => (p as { text: string }).text).join("\n");
    prompts.push({ purpose: i.purpose, user: text, pictures: parts.filter((p) => (p as { type: string }).type === "image_url").length });
    if (i.purpose === "cinema.eye") {
      const v = o.verdicts[Math.min(look++, o.verdicts.length - 1)]!;
      return { json: v, paise: 5, model: "fake-eye" };
    }
    // The plan is one cheap call (nothing to pay in these tests, so the sums below stay the loop's own); none of them means no plan at all.
    if (i.purpose === "cinema.plan") return o.plan === null ? { json: undefined, paise: 0, model: "fake-plan" } : { json: o.plan ?? { weight: "simple" }, paise: 0, model: "fake-plan" };
    // A patch is what round two asks for; one that says nothing sends the loop back to the whole scene.
    if (i.purpose === "cinema.scene.fix") return { json: (o.patches ?? [])[Math.min(fix++, (o.patches ?? []).length - 1)] ?? {}, paise: 4, model: "fake-fix" };
    const s = (o.scenes ?? [])[Math.min(scene, (o.scenes ?? []).length - 1)] ?? SCENE();
    scene++;
    return { json: s, paise: 20, model: "fake-scene" };
  };
  return { call: call as never, prompts };
}

/** A renderer that always works, and remembers what it was asked to run. */
function goodRender(): { render: Render; jobs: RenderJob[] } {
  const jobs: RenderJob[] = [];
  const render: Render = async (job) => {
    jobs.push(job);
    const moving = job.move;
    return { ok: true, shots: [{ frame: 1, bytes: moving ? Buffer.from("mp4") : PNG, mime: moving ? "video/mp4" : "image/png" }], ms: 10, log: "" };
  };
  return { render, jobs };
}

const ctxWith = (call: never) => ({ call, userId: ME, budget: { kind: "request" as const, paise: 10_000 } as never });

describe("the eye ends it", () => {
  it("one build, a happy eye, and straight to the real render", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    const r = goodRender();
    const store = new MemoryBlobStore();
    const made = await make(ctxWith(b.call), { ask: "a matte black speaker on concrete", creation: "speaker-1", render: r.render, store });

    expect(made.why).toBe("done");
    expect(made.ok).toBe(true);
    expect(made.rounds.length).toBe(1);
    // the cheap one first, then the real one, then two more sides of it at preview size (what makes a still read as 3D)
    expect(r.jobs.length).toBe(4);
    expect(r.jobs[0]!.script).toContain("resolution_x = 480");
    expect(r.jobs[1]!.script).toContain("resolution_x = 1280");
    expect(r.jobs[2]!.script).toContain("resolution_x = 720");
    expect(r.jobs[2]!.script).not.toBe(r.jobs[3]!.script);
    expect(made.kept.views?.map((v) => v.key.split("/").pop())).toEqual(["view-1.png", "view-2.png"]);
    // the eye was shown the picture, not told about it
    expect(b.prompts.find((p) => p.purpose === "cinema.eye")!.pictures).toBe(1);
    expect(made.paise).toBe(25);
  });

  it("keeps the script, the preview and the final under this person's own keys", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    const store = new MemoryBlobStore();
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "speaker-1", version: 2, render: goodRender().render, store });

    expect(made.kept.script?.key).toBe(`c/${ME}/speaker-1/v2/scene.py`);
    expect(made.kept.preview?.key).toBe(`c/${ME}/speaker-1/v2/preview-1.png`);
    expect(made.kept.final?.key).toBe(`c/${ME}/speaker-1/v2/final.png`);
    expect(made.kept.final?.sha256).toMatch(/^[0-9a-f]{64}$/);
    // and the script kept is the one that makes it again
    expect(made.script).toContain("primitive_cube_add");
  });

  it("a move is kept as one clip", async () => {
    const b = brain({ verdicts: [{ ok: true }], scenes: [{ ...SCENE(), move: { kind: "turntable", seconds: 3, fps: 24 } }] });
    const store = new MemoryBlobStore();
    const made = await make(ctxWith(b.call), { ask: "turn it round", creation: "spin-1", render: goodRender().render, store });
    expect(made.kept.final?.key).toMatch(/final\.mp4$/);
    expect(made.mime).toBe("video/mp4");
  });
});

describe("what it does with what it sees", () => {
  it("tells the next build what was wrong, in the eye's own words", async () => {
    const b = brain({
      verdicts: [{ ok: false, issues: ["the box is sunk through the floor"], fix: "lift the box to z = half its height" }, { ok: true }],
      scenes: [SCENE(), SCENE("#222222")],
    });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render: goodRender().render, store: new MemoryBlobStore() });

    expect(made.rounds.length).toBe(2);
    expect(made.why).toBe("done");
    const second = b.prompts.filter((p) => p.purpose === "cinema.scene")[1]!;
    expect(second.user).toContain("sunk through the floor");
    expect(second.user).toContain("lift the box");
    // and it is shown what it built last time, so it can change one thing
    expect(second.user).toContain('"id":"box"');
  });

  it("stops at the rounds it was given, and keeps what it had", async () => {
    const b = brain({ verdicts: [{ ok: false, issues: ["too dark"] }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 2, render: goodRender().render, store: new MemoryBlobStore() });
    expect(made.rounds.length).toBe(2);
    expect(made.why).toBe("rounds");
    // it still rendered the best it had
    expect(made.ok).toBe(true);
    expect(made.kept.final).toBeDefined();
  });

  it("hands a script that will not run back to the model as the thing to fix", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    let first = true;
    const render: Render = async (job) => {
      if (first) { first = false; return { ok: false, error: "AttributeError: 'NoneType' has no attribute 'name'", ms: 5, log: "" }; }
      return { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 5, log: "" };
    };
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 3, render, store: new MemoryBlobStore() });
    const second = b.prompts.filter((p) => p.purpose === "cinema.scene")[1]!;
    expect(second.user).toContain("did not render");
    expect(second.user).toContain("AttributeError");
    expect(made.rounds[0]!.renderError).toContain("AttributeError");
  });

  it("says so when it never rendered at all", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    const render: Render = async () => ({ ok: false, error: "no blender here", ms: 1, log: "" });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 2, render, store: new MemoryBlobStore() });
    expect(made.ok).toBe(false);
    expect(made.why).toBe("render");
    // the script it got to is still there, so the next attempt starts from something
    expect(made.script).toContain("primitive_cube_add");
  });
});

describe("the edges", () => {
  it("stops when the money does, and renders the last version it made: a render costs no model anything", async () => {
    const b = brain({ verdicts: [{ ok: false, issues: ["too dark"] }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 4, capPaise: 25, render: goodRender().render, store: new MemoryBlobStore() });
    expect(made.why).toBe("budget");
    expect(made.rounds.length).toBe(1);
    expect(made.kept.preview).toBeDefined();
    expect(made.ok).toBe(true);
    expect(made.kept.final).toBeDefined();
  });

  it("no money before anything was built is nothing to render", async () => {
    const r = goodRender();
    const made = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "s", capPaise: 0, render: r.render, store: new MemoryBlobStore() });
    expect([made.ok, made.why, r.jobs.length]).toEqual([false, "budget", 0]);
  });

  it("a later round that will not render leaves the one before it, and that is what they get", async () => {
    const b = brain({ verdicts: [{ ok: false, issues: ["too dark"] }], scenes: [SCENE("#aa0000"), SCENE("#00aa00")] });
    let n = 0;
    const jobs: RenderJob[] = [];
    const render: Render = async (job) => { jobs.push(job); return ++n === 2 ? { ok: false, error: "it stopped with code 9", ms: 1, log: "" } : { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" }; };
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 2, render, store: new MemoryBlobStore() });
    expect([made.ok, made.why]).toEqual([true, "rounds"]);
    expect(made.scene!.materials.shell!.colour).toBe("#aa0000");
    expect(jobs[2]!.script).toContain("resolution_x = 1280");
  });

  it("runs with no bucket at all", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render: goodRender().render, store: null });
    expect(made.ok).toBe(true);
    expect(made.kept).toEqual({});
    expect(made.scene!.objects.length).toBe(2);
  });

  it("renders what the checker allowed, not what the model asked for", async () => {
    const tooMuch = { ...SCENE(), look: { samples: 90_000, width: 9000, height: 9000, engine: "cycles", sky: "studio" } };
    const b = brain({ verdicts: [{ ok: true }], scenes: [tooMuch] });
    const r = goodRender();
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render: r.render, store: null });
    expect(made.scene!.look.samples).toBe(512);
    expect(r.jobs[1]!.script).toContain("S.cycles.samples = 512");
    expect(made.rounds[0]!.notes.length).toBeGreaterThan(0);
  });

  it("only ever names assets to the model, never where they are", () => {
    const user = sceneUser({ ask: "put the speaker on it", assets: ["speaker", "sky-studio"], round: 1 });
    expect(user).toContain("speaker");
    expect(user).not.toContain("/var/assets");
    const scene = checkScene({ objects: [{ shape: "asset", asset: "speaker", size: 1 }] }).scene;
    expect(scene.objects[0]!.asset).toBe("speaker");
  });
});

describe("the machine this backend is", () => {
  it("renders one at a time, so two jobs do not fight over the same cores", async () => {
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    // No blender here, so each run fails fast — what is being checked is that they go through in turn, not at once.
    const render = blenderRunner({ bin: "definitely-not-blender" });
    const started = Date.now();
    const out = await Promise.all([1, 2, 3].map(() => render({ script: "print(1)", move: false, timeoutMs: 5_000 })));
    expect(out.every((r) => !r.ok)).toBe(true);
    expect(render.waiting()).toBe(0);
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  it("says whether there is a Blender here at all, rather than failing a job to find out", async () => {
    const { renderHere } = await import("../src/cinema/scene/blender.js");
    const here = renderHere({ bin: "definitely-not-blender" });
    expect(await here.ready()).toEqual({ ok: false, version: null });
  });
});

describe("the model to take away", () => {
  const GLB = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(60)]);
  /** A renderer that hands back a GLB with the real render only, as the script would have written one. */
  const withGlb = (glb: Buffer | undefined): { render: Render; jobs: RenderJob[] } => {
    const jobs: RenderJob[] = [];
    const render: Render = async (job) => {
      jobs.push(job);
      return { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ...(job.wantGlb && glb ? { glb } : {}), ms: 10, log: "" };
    };
    return { render, jobs };
  };

  it("the real render asks for it, and the preview and the side views do not", async () => {
    const b = brain({ verdicts: [{ ok: true }] });
    const r = withGlb(GLB);
    await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render: r.render, store: new MemoryBlobStore() });
    // preview, the real one, two more sides
    expect(r.jobs.length).toBe(4);
    expect(r.jobs.map((j) => !!j.wantGlb)).toEqual([false, true, false, false]);
    expect(r.jobs.map((j) => j.script.includes("export_scene.gltf"))).toEqual([false, true, false, false]);
  });

  it("keeps it as scene.glb, model/gltf-binary, under the creation's own key", async () => {
    const store = new MemoryBlobStore();
    const made = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "speaker-1", version: 3, render: withGlb(GLB).render, store });
    expect(made.kept.glb?.key).toBe(`c/${ME}/speaker-1/v3/scene.glb`);
    expect(made.kept.glb?.mime).toBe("model/gltf-binary");
    expect(made.kept.glb?.bytes).toBe(GLB.length);
    expect((await store.get(made.kept.glb!.key))?.toString("latin1").slice(0, 4)).toBe("glTF");
    // the script that is kept is the scene, without the export
    expect(made.script).not.toContain("gltf");
    expect(made.notes).toBeUndefined();
  });

  it("does not keep one over 40 MB, says so, and everything else is as it was", async () => {
    const { GLB_MAX_BYTES } = await import("../src/cinema/scene/make.js");
    const big = Buffer.alloc(GLB_MAX_BYTES + 1);
    const store = new MemoryBlobStore();
    const made = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "s", render: withGlb(big).render, store });
    expect(made.kept.glb).toBeUndefined();
    expect(made.notes?.join(" ")).toMatch(/not kept/);
    expect(made.ok).toBe(true);
    expect(made.kept.final).toBeTruthy();
    expect(made.kept.script).toBeTruthy();
    expect(await store.get(`c/${ME}/s/v1/scene.glb`)).toBeNull();
  });

  it("a renderer that returns none changes nothing else", async () => {
    const withIt = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "s", render: withGlb(GLB).render, store: new MemoryBlobStore() });
    const without = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "s", render: withGlb(undefined).render, store: new MemoryBlobStore() });
    expect(without.kept.glb).toBeUndefined();
    expect(without.notes).toBeUndefined();
    expect(without.ok).toBe(true);
    expect(without.why).toBe(withIt.why);
    expect(Object.keys(without.kept).sort()).toEqual(Object.keys(withIt.kept).filter((k) => k !== "glb").sort());
    expect(without.kept.final?.sha256).toBe(withIt.kept.final?.sha256);
  });

  it("a move is kept with its GLB too (the model is the scene, not one frame)", async () => {
    const b = brain({ verdicts: [{ ok: true }], scenes: [{ ...SCENE(), move: { kind: "turntable", seconds: 3, fps: 24 } }] });
    const made = await make(ctxWith(b.call), { ask: "turn it", creation: "spin", render: withGlb(GLB).render, store: new MemoryBlobStore() });
    expect(made.kept.final?.key).toMatch(/final\.mp4$/);
    expect(made.kept.glb?.key).toMatch(/scene\.glb$/);
  });

  it("with no bucket, nothing is kept and the loop still runs", async () => {
    const made = await make(ctxWith(brain({ verdicts: [{ ok: true }] }).call), { ask: "a speaker", creation: "s", render: withGlb(GLB).render, store: null });
    expect(made.ok).toBe(true);
    expect(made.kept.glb).toBeUndefined();
  });

  it("the Blender runner reads scene.glb back when asked, and never takes it for a picture", async () => {
    const { mkdtempSync, writeFileSync, chmodSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { blenderRunner } = await import("../src/cinema/scene/blender.js");
    // A stand-in for Blender: a program that writes what a render writes into CINEMA_OUT.
    const dir = mkdtempSync(path.join(tmpdir(), "fake-blender-"));
    const bin = path.join(dir, "blender");
    writeFileSync(bin, '#!/bin/sh\nprintf "PNGDATA" > "$CINEMA_OUT/f_0001.png"\nprintf "glTFxxxx" > "$CINEMA_OUT/scene.glb"\n', "utf8");
    chmodSync(bin, 0o755);
    const run = blenderRunner({ bin });
    const asked = await run({ script: "pass", move: false, timeoutMs: 10_000, wantGlb: true });
    expect(asked.ok).toBe(true);
    if (asked.ok) {
      expect(asked.shots.length).toBe(1);
      expect(asked.shots[0]!.mime).toBe("image/png");
      expect(asked.glb?.toString()).toBe("glTFxxxx");
    }
    const notAsked = await run({ script: "pass", move: false, timeoutMs: 10_000 });
    expect(notAsked.ok && notAsked.glb).toBeFalsy();
    // and a picture that is only a scene.glb is no picture at all
    writeFileSync(bin, '#!/bin/sh\nprintf "glTFxxxx" > "$CINEMA_OUT/scene.glb"\n', "utf8");
    expect((await run({ script: "pass", move: false, timeoutMs: 10_000, wantGlb: true })).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// THE WAY OF WORKING: plan the job, build its things one at a time, fix by patch, judge it as a cinematographer (docs/cinema-3d.md 2)
// ---------------------------------------------------------------------------------------------------------------------------------

/** A prop a model might answer for the name it is asked to build. */
const propFor = (name: string): { object: Record<string, unknown>; materials: Record<string, unknown> } => ({
  object: {
    id: name, shape: "cube", at: [0, 0, 0.4], size: [0.3, 0.3, 0.4], material: "wood",
    parts: [{ id: `${name}-top`, shape: "cube", at: [0, 0, 0.82], size: [0.32, 0.32, 0.02], material: "wood" }],
  },
  materials: { wood: { colour: "#8a5a32", metallic: 0, roughness: 0.5 } },
});

const PLAN_COMPLEX = (names: string[]) => ({
  kind: "interior", weight: "complex", mood: "candle", motion: "none",
  shot: "three-quarter from the doorway at eye height, 35 mm",
  props: names.map((n) => ({ name: n, what: `a ${n}, about a metre high, of oak` })),
});

/** The room as a model lays it out once its props are built: the floor, and each prop placed by name. */
const LAYOUT = (placements: Array<[string, string, [number, number, number]]>): Record<string, unknown> => ({
  look: { engine: "cycles", samples: 64, width: 1280, height: 720, sky: "studio" },
  camera: { at: [5, -5, 2.4], to: [0, 0, 0.6], lens: 35 },
  lights: [{ kind: "key", power: 400 }, { kind: "fill", power: 100 }],
  materials: { floor: { colour: "#c9c2b6", metallic: 0, roughness: 0.8 } },
  objects: [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 8, material: "floor" },
    ...placements.map(([id, prop, at]) => ({ id, shape: "prop", prop, at, size: 1 })),
  ],
});

/** The whole crew of a complex job as fakes: plan, props, layouts, patches and the eye, each by the purpose it is asked under. */
function studio(o: {
  plan?: Record<string, unknown> | null;
  layouts?: Array<Record<string, unknown>>;
  patches?: Array<Record<string, unknown>>;
  verdicts?: Array<Record<string, unknown>>;
  failProp?: string;
  propPaise?: number;
}) {
  const calls: Array<{ purpose: string; user: string; pictures: number; maxTokens?: number }> = [];
  let layout = 0, fix = 0, look = 0;
  const call = async (input: unknown): Promise<unknown> => {
    const i = input as { purpose: string; maxTokens?: number; messages: Array<{ role: string; content: unknown }> };
    const last = i.messages[i.messages.length - 1]!;
    const parts = Array.isArray(last.content) ? (last.content as Array<{ type: string; text?: string }>) : [{ type: "text", text: String(last.content) }];
    const user = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
    calls.push({ purpose: i.purpose, user, pictures: parts.filter((p) => p.type === "image_url").length, ...(i.maxTokens ? { maxTokens: i.maxTokens } : {}) });
    switch (i.purpose) {
      case "cinema.plan": return o.plan === null ? { json: undefined, paise: 0, model: "m" } : { json: o.plan ?? { weight: "simple" }, paise: 1, model: "m" };
      case "cinema.prop": {
        const name = /on its own, to be placed in the scene later: ([a-z0-9-]+)\./.exec(user)?.[1] ?? "thing";
        if (name === o.failProp) return { json: { object: "no" }, paise: 5, model: "m" };
        return { json: propFor(name), paise: o.propPaise ?? 8, model: "m" };
      }
      case "cinema.prop.fix": return { json: {}, paise: 2, model: "m" };
      case "cinema.scene.fix": { const p = (o.patches ?? [{}]); return { json: p[Math.min(fix++, p.length - 1)], paise: 4, model: "m" }; }
      // a prop is judged alone and is always good enough here; the verdicts given are the layout's
      case "cinema.eye": { if (/ONE THING built on its own/.test(user)) return { json: { ok: true }, paise: 3, model: "m" }; const v = o.verdicts ?? [{ ok: true }]; return { json: v[Math.min(look++, v.length - 1)], paise: 3, model: "m" }; }
      default: { const l = o.layouts ?? [SCENE()]; return { json: l[Math.min(layout++, l.length - 1)], paise: 20, model: "m" }; }
    }
  };
  return { call: call as never, calls, purposes: () => calls.map((c) => c.purpose) };
}

describe("a simple ask is one scene, as it always was", () => {
  it("one plan, one scene, one look: no prop is built, and the note is handed to both", async () => {
    const b = studio({ plan: { kind: "product", weight: "simple", mood: "high-key", shot: "front, 85 mm, tight" } });
    const stages: string[] = [];
    const made = await make(ctxWith(b.call), { ask: "a matte black speaker", creation: "s", render: goodRender().render, store: null, onStage: (s) => { stages.push(s.stage); } });
    expect(b.purposes()).toEqual(["cinema.plan", "cinema.scene", "cinema.eye"]);
    expect(b.calls[1]!.user).toContain("Mood: high-key.");
    expect(b.calls[1]!.user).toContain("front, 85 mm, tight");
    expect(b.calls[2]!.user).toContain("Mood: high-key.");
    expect(made.plan?.weight).toBe("simple");
    expect(made.props).toBeUndefined();
    expect(made.layout).toBeUndefined();
    expect(stages).toEqual(["plan", "layout", "final"]);
    expect(made.ok).toBe(true);
  });

  it("a plan that cannot be had is no failure: it runs as simple with no note", async () => {
    const b = studio({ plan: null });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render: goodRender().render, store: null });
    expect(made.ok).toBe(true);
    expect(made.plan).toBeUndefined();
    expect(b.purposes()).toEqual(["cinema.plan", "cinema.scene", "cinema.eye"]);
    expect(b.calls[1]!.user).not.toContain("cinematographer");
  });
});

describe("a complex job builds each prop on its own, then lays them out by name", () => {
  const layout = LAYOUT([["chair-1", "chair", [1, 1, 0]], ["chair-2", "chair", [-1, 1, 0]], ["table-1", "table", [0, 0, 0]], ["lamp-1", "lamp", [0, 0, 0.85]]]);

  it("builds three props, places them, and the kept scene is complete and passes the checker", async () => {
    const b = studio({ plan: PLAN_COMPLEX(["chair", "table", "lamp"]), layouts: [layout] });
    const r = goodRender();
    const store = new MemoryBlobStore();
    const stages: Array<Record<string, unknown>> = [];
    const made = await make(ctxWith(b.call), { ask: "a small dining room", creation: "room", render: r.render, store, onStage: (s) => { stages.push({ ...s }); } });

    expect(b.purposes().filter((p) => p === "cinema.prop").length).toBe(3);
    expect(made.props!.map((p) => p.name)).toEqual(["chair", "table", "lamp"]);
    expect(made.dropped).toBeUndefined();
    // the layout was shown what was built, and how big it is
    const asked = b.calls.find((c) => c.purpose === "cinema.scene")!;
    expect(asked.user).toMatch(/- chair: 0\.64 x 0\.64 x 0\.84 m/);
    expect(asked.user).toContain('"shape": "prop"');
    expect(asked.maxTokens).toBe(ROOM.layout.maxTokens);

    // what is kept is the expanded scene: no prop in it, every chair its own parts, still renderable on its own
    expect(made.layout!.objects.filter((o) => o.shape === ("prop" as never)).length).toBe(4);
    const kept = made.scene!;
    expect(kept.objects.some((o) => o.shape === ("prop" as never))).toBe(false);
    expect(kept.objects.map((o) => o.id)).toEqual(["floor", "chair-1", "chair-2", "table-1", "lamp-1"]);
    expect(checkScene(kept, { built: true }).notes).toEqual([]);
    expect(checkScene(kept, { built: true }).scene).toEqual(kept);
    expect(made.script).not.toMatch(/\bprop\b/);
    expect(made.script).toContain("chair-1-chair-top");
    // the layout, the props and the plan are kept too: what the next version starts from
    expect(JSON.parse((await store.get(made.kept.layout!.key))!.toString()).objects[1].shape).toBe("prop");
    expect(JSON.parse((await store.get(made.kept.props!.key))!.toString()).props.length).toBe(3);
    expect(JSON.parse((await store.get(made.kept.plan!.key))!.toString()).weight).toBe("complex");
    expect((await store.get(made.kept.script!.key))!.toString()).toBe(made.script);

    // it says what it is building, in order, to the page
    expect(stages.map((s) => s.stage)).toEqual(["plan", "prop", "prop", "prop", "layout", "final"]);
    expect(stages.filter((s) => s.stage === "prop").map((s) => [s.name, s.i, s.of])).toEqual([["chair", 1, 3], ["table", 2, 3], ["lamp", 3, 3]]);
    expect(made.ok).toBe(true);
  });

  it("shows the eye the camera's view and one from straight above, each rendered once", async () => {
    const b = studio({ plan: PLAN_COMPLEX(["chair"]), layouts: [LAYOUT([["chair-1", "chair", [0, 0, 0]]])] });
    const r = goodRender();
    await make(ctxWith(b.call), { ask: "a room", creation: "room", render: r.render, store: null });
    const eye = b.calls.filter((c) => c.purpose === "cinema.eye");
    // the chair's own look, then the layout's: two pictures
    expect(eye.map((e) => e.pictures)).toEqual([1, 2]);
    expect(eye[1]!.user).toMatch(/a view from straight above/);
    // the view from above is a render of the same scene with the camera over the middle of it
    const previews = r.jobs.filter((j) => j.script.includes("resolution_x = 480"));
    // the chair on its stage, the layout, and the layout once more from over the middle of it: three small renders, no more
    expect(previews.length).toBe(3);
    expect(previews[2]!.script).toMatch(/CAM\.location = \(0, -0\.\d+, 9\.\d+\)/);
    expect(previews[1]!.script).toMatch(/CAM\.location = \(5, -5, 2\.4\)/);
  });

  it("drops a prop that cannot be built, tells the layout it is not there, and the layout still renders", async () => {
    const b = studio({ plan: PLAN_COMPLEX(["chair", "table", "lamp"]), layouts: [LAYOUT([["chair-1", "chair", [1, 1, 0]], ["table-1", "table", [0, 0, 0]]])], failProp: "lamp" });
    const made = await make(ctxWith(b.call), { ask: "a small dining room", creation: "room", render: goodRender().render, store: new MemoryBlobStore() });
    expect(made.props!.map((p) => p.name)).toEqual(["chair", "table"]);
    expect(made.dropped).toEqual([{ name: "lamp", why: "nothing in its answer could be used" }]);
    const asked = b.calls.find((c) => c.purpose === "cinema.scene")!;
    expect(asked.user).toMatch(/Not there .*: lamp/);
    expect(asked.user).not.toMatch(/- lamp:/);
    expect(made.ok).toBe(true);
    expect(made.scene!.objects.map((o) => o.id)).toEqual(["floor", "chair-1", "table-1"]);
  });

  it("a layout that still names a dropped prop is told it is not there by the checker, and the scene is whole without it", async () => {
    const b = studio({ plan: PLAN_COMPLEX(["chair", "lamp"]), layouts: [LAYOUT([["chair-1", "chair", [1, 1, 0]], ["lamp-1", "lamp", [0, 0, 0]]])], failProp: "lamp" });
    const made = await make(ctxWith(b.call), { ask: "a room", creation: "room", render: goodRender().render, store: null });
    expect(made.scene!.objects.map((o) => o.id)).toEqual(["floor", "chair-1"]);
    expect(made.rounds[0]!.notes.join(" ")).toMatch(/there is no prop called lamp/);
  });

  it("round two sends a patch, not the whole scene again, and the patched scene differs only where the patch said", async () => {
    const b = studio({
      plan: PLAN_COMPLEX(["chair", "table"]),
      layouts: [LAYOUT([["chair-1", "chair", [1, 1, 0]], ["table-1", "table", [0, 0, 0]]])],
      verdicts: [{ ok: false, issues: ["chair-1 is inside the table"], fix: "move chair-1 out to x = 1.6" }, { ok: true }],
      patches: [{ set: [{ id: "chair-1", at: [1.6, 1, 0] }] }],
    });
    const r = goodRender();
    const made = await make(ctxWith(b.call), { ask: "a small dining room", creation: "room", render: r.render, store: null });

    // one whole layout, one patch: no second whole-scene call
    expect(b.purposes().filter((p) => p === "cinema.scene").length).toBe(1);
    const fix = b.calls.find((c) => c.purpose === "cinema.scene.fix")!;
    expect(fix.maxTokens).toBe(ROOM.fix.maxTokens);
    expect(fix.user).toContain("move chair-1 out to x = 1.6");
    expect(fix.user).toContain('"id":"chair-1"');
    expect(fix.user).toMatch(/ONLY what changes/);
    // the fix is told the note and the props too
    expect(fix.user).toContain("Mood: candle.");
    expect(made.rounds.map((x) => x.asked)).toEqual(["whole", "patch"]);

    // the plan's mood goes on a layout that came without one
    const asLaid = LAYOUT([["chair-1", "chair", [1, 1, 0]], ["table-1", "table", [0, 0, 0]]]);
    const first = checkScene({ ...asLaid, look: { ...(asLaid.look as object), mood: "candle" } }, { props: ["chair", "table"] }).scene;
    const was = JSON.parse(JSON.stringify(first)) as typeof first;
    const now = JSON.parse(JSON.stringify(made.layout)) as typeof first;
    now.objects.find((o) => o.id === "chair-1")!.at = was.objects.find((o) => o.id === "chair-1")!.at;
    expect(now).toEqual(was);
    expect(made.layout!.objects.find((o) => o.id === "chair-1")!.at).toEqual([1.6, 1, 0]);
    // and the picture it renders has the chair in its new place
    expect(made.script).toContain("1.6");
  });

  it("an empty patch falls back, once, to asking for the whole layout", async () => {
    const b = studio({
      plan: PLAN_COMPLEX(["chair"]), layouts: [LAYOUT([["chair-1", "chair", [0, 0, 0]]]), LAYOUT([["chair-1", "chair", [2, 0, 0]]])],
      verdicts: [{ ok: false, issues: ["off to one side"], fix: "centre it" }, { ok: true }], patches: [{}],
    });
    const made = await make(ctxWith(b.call), { ask: "a room", creation: "room", render: goodRender().render, store: null });
    expect(b.purposes().filter((p) => p === "cinema.scene.fix").length).toBe(1);
    expect(b.purposes().filter((p) => p === "cinema.scene").length).toBe(2);
    expect(made.rounds.map((x) => x.asked)).toEqual(["whole", "whole"]);
    expect(made.layout!.objects.find((o) => o.id === "chair-1")!.at).toEqual([2, 0, 0]);
  });

  it("stops the layout at the weight's rounds: four for a complex one", async () => {
    const b = studio({ plan: PLAN_COMPLEX(["chair"]), layouts: [LAYOUT([["chair-1", "chair", [0, 0, 0]]])], verdicts: [{ ok: false, issues: ["x"], fix: "y" }], patches: [{ set: [{ id: "chair-1", at: [0.1, 0, 0] }] }] });
    const made = await make(ctxWith(b.call), { ask: "a room", creation: "room", render: goodRender().render, store: null });
    expect(made.rounds.length).toBe(4);
    expect(made.why).toBe("rounds");
    expect(made.ok).toBe(true);
  });

  it("the budget is the weight's multiple of the cap, counted as it always was, and stops the loop there with everything kept", async () => {
    // a complex job may spend four times the cap: 4 x 40 = 160 paise. The plan (1) and a chair (8) and a table (8) leave a layout (20)
    // and its look (3); a round of fix (4) and look (3) follows, until 160 is reached.
    const b = studio({ plan: PLAN_COMPLEX(["chair", "table"]), layouts: [LAYOUT([["chair-1", "chair", [0, 0, 0]]])], verdicts: [{ ok: false, issues: ["x"], fix: "y" }], patches: [{ set: [{ id: "chair-1", at: [0.1, 0, 0] }] }], propPaise: 60 });
    const made = await make(ctxWith(b.call), { ask: "a room", creation: "room", capPaise: 40, render: goodRender().render, store: new MemoryBlobStore() });
    // 1 (plan) + 60 + 60 (props) + 3 + 3 (their looks) = 127; the layout (20) and its look (3) reach 150; a fix and look (7) reach 157; then 160 is passed
    expect(made.paise).toBeGreaterThanOrEqual(160);
    expect(made.paise).toBeLessThan(160 + 25);
    expect(made.why).toBe("budget");
    expect(made.kept.preview).toBeDefined();
    expect(made.kept.script).toBeDefined();
    expect(made.kept.final).toBeDefined();
    expect(made.rounds.length).toBeLessThan(4);
    // a simple job is held to the cap itself, not to a multiple of it
    const simple = await make(ctxWith(studio({ plan: { weight: "simple" }, verdicts: [{ ok: false }] }).call), { ask: "x", creation: "s", rounds: 4, capPaise: 20, render: goodRender().render, store: null });
    expect(simple.why).toBe("budget");
    expect(simple.rounds.length).toBe(1);
  });

  it("builds three props at a time at most", async () => {
    let live = 0, peak = 0;
    const base = studio({ plan: PLAN_COMPLEX(["a", "b", "c", "d", "e", "f"]), layouts: [LAYOUT([["a-1", "a", [0, 0, 0]]])] });
    const slow = (async (input: { purpose: string }) => {
      if (input.purpose !== "cinema.prop") return (base.call as unknown as (i: unknown) => Promise<unknown>)(input);
      live++; peak = Math.max(peak, live);
      await new Promise((go) => setTimeout(go, 15));
      const out = await (base.call as unknown as (i: unknown) => Promise<unknown>)(input);
      live--;
      return out;
    }) as never;
    const made = await make(ctxWith(slow), { ask: "a room", creation: "room", render: goodRender().render, store: null });
    expect(made.props!.length).toBe(6);
    expect(peak).toBe(3);
  });
});

describe("the eye judges the look, once", () => {
  const dull = { ok: true, issues: [], fix: "", look: { score: 2, note: "flat light from the front; add a rim from behind" } };

  it("a correct but dull frame gets one more round, told the cinematographer's one change", async () => {
    const b = studio({ verdicts: [dull, { ok: true, look: { score: 4, note: "" } }], patches: [{ lights: [{ kind: "key", power: 500, at: [3, -2, 3] }, { kind: "rim", power: 300, at: [-2, 4, 3] }] }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 3, render: goodRender().render, store: null });
    expect(b.purposes()).toEqual(["cinema.plan", "cinema.scene", "cinema.eye", "cinema.scene.fix", "cinema.eye"]);
    expect(b.calls[3]!.user).toContain("for the look: flat light from the front; add a rim from behind");
    expect(made.rounds.map((r) => !!r.look)).toEqual([false, true]);
    expect(made.scene!.lights.map((l) => l.kind)).toEqual(["key", "rim"]);
    expect(made.why).toBe("done");
  });

  it("never more than one, however dull the frame stays", async () => {
    const b = studio({ verdicts: [dull] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 3, render: goodRender().render, store: null });
    expect(b.purposes().filter((p) => p === "cinema.eye").length).toBe(2);
    expect(made.rounds.length).toBe(2);
    expect(made.why).toBe("done");
    expect(made.ok).toBe(true);
  });

  it("is an extra round even when the rounds were used up", async () => {
    const b = studio({ verdicts: [{ ok: false, issues: ["x"], fix: "y" }, dull, { ok: true }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 2, render: goodRender().render, store: null });
    expect(made.rounds.length).toBe(3);
    expect(made.rounds[2]!.look).toBe(true);
  });

  it("is not asked for when the frame is good, or when it is not correct yet", async () => {
    const good = studio({ verdicts: [{ ok: true, look: { score: 4, note: "" } }] });
    expect((await make(ctxWith(good.call), { ask: "a speaker", creation: "s", render: goodRender().render, store: null })).rounds.length).toBe(1);
    const wrong = studio({ verdicts: [{ ok: false, issues: ["black"], fix: "light it", look: { score: 1, note: "dark" } }, { ok: true, look: { score: 4, note: "" } }] });
    const made = await make(ctxWith(wrong.call), { ask: "a speaker", creation: "s", render: goodRender().render, store: null });
    expect(made.rounds.map((r) => !!r.look)).toEqual([false, false]);
  });

  it("with nothing left to spend on it, the frame that was correct is rendered, not abandoned", async () => {
    const b = studio({ verdicts: [dull] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", capPaise: 24, render: goodRender().render, store: new MemoryBlobStore() });
    expect(made.rounds.length).toBe(1);
    expect(made.why).toBe("done");
    expect(made.kept.final).toBeDefined();
  });

  it("a look round that breaks the render is undone: what rendered is what is kept", async () => {
    const b = studio({ verdicts: [dull], patches: [{ camera: { lens: 50 } }] });
    let n = 0;
    const render: Render = async (job) => (job.script.includes("resolution_x = 480") && ++n === 2
      ? { ok: false, error: "boom", ms: 1, log: "" }
      : { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", render, store: null });
    expect(made.scene!.camera.lens).toBe(85);
    expect(made.why).toBe("done");
    expect(made.ok).toBe(true);
  });
});

describe("a scene that moves is shown the frames worth looking at, in one run", () => {
  it("asks for lookFrames (first, two between, last) in ONE render, and shows the eye all four", async () => {
    const moving = { ...SCENE(), move: { kind: "turntable", seconds: 4, fps: 24 } };
    const b = studio({ layouts: [moving] });
    const jobs: RenderJob[] = [];
    const render: Render = async (job) => {
      jobs.push(job);
      if (job.move) return { ok: true, shots: [{ frame: 1, bytes: Buffer.from("mp4"), mime: "video/mp4" }], ms: 1, log: "" };
      const n = (job.script.match(/os\.path\.join\(OUT, "f_\d{4}"\)/g) ?? []).length || 1;
      return { ok: true, shots: Array.from({ length: n }, (_, i) => ({ frame: i + 1, bytes: PNG, mime: "image/png" })), ms: 1, log: "" };
    };
    await make(ctxWith(b.call), { ask: "turn it", creation: "spin", render, store: null });
    const preview = jobs[0]!;
    expect(preview.script.match(/os\.path\.join\(OUT, "f_\d{4}"\)/g)).toEqual(['os.path.join(OUT, "f_0001")', 'os.path.join(OUT, "f_0033")', 'os.path.join(OUT, "f_0064")', 'os.path.join(OUT, "f_0096")']);
    const eye = b.calls.find((c) => c.purpose === "cinema.eye")!;
    expect(eye.pictures).toBe(4);
    expect(eye.user).toMatch(/the first frame of the move; a frame part way through the move; the last frame of the move/);
    // only one preview run for the three pictures
    expect(jobs.filter((j) => j.script.includes("resolution_x = 480")).length).toBe(1);
  });
});

describe("the person's own things", () => {
  const library = {
    list: [{ name: "speaker-model", kind: "model" as const, note: "speaker-model: a brought speaker, 0.3 x 0.3 x 0.9 m" }, { name: "wood-photo", kind: "image" as const, note: "wood-photo: an oak photo" }],
    fetch: async (name: string) => (name === "speaker-model" ? { bytes: Buffer.from("glTF"), ext: "glb" } : null),
  };
  const withAsset = { ...SCENE(), objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 10 }, { id: "spk", shape: "asset", asset: "speaker-model", at: [0, 0, 0.45], size: 1 }] };

  it("tells the scene model what may be named, with a note each, and the files reach EVERY render", async () => {
    const b = studio({ layouts: [withAsset], verdicts: [{ ok: false, issues: ["x"], fix: "y" }, { ok: true }] });
    const r = goodRender();
    const made = await make(ctxWith(b.call), { ask: "my speaker on a floor", creation: "s", library, render: r.render, store: null });
    const asked = b.calls.find((c) => c.purpose === "cinema.scene")!;
    expect(asked.user).toContain("speaker-model: speaker-model: a brought speaker, 0.3 x 0.3 x 0.9 m");
    expect(asked.user).toContain("wood-photo");
    // preview, preview, the real one, two sides: every one of them carries what the scene names
    expect(r.jobs.length).toBeGreaterThanOrEqual(5);
    for (const job of r.jobs) expect(job.files?.["speaker-model"]?.ext, job.script.slice(0, 30)).toBe("glb");
    expect(Object.keys(r.jobs[0]!.files!)).toEqual(["speaker-model"]);
    expect(made.ok).toBe(true);
  });

  it("names the library in place of the assets, and still keeps the assets working", async () => {
    const withLib = studio({});
    await make(ctxWith(withLib.call), { ask: "x", creation: "s", assets: { "sky-studio": "/var/assets/sky.exr" }, library, render: goodRender().render, store: null });
    expect(withLib.calls.find((c) => c.purpose === "cinema.scene")!.user).not.toContain("sky-studio");
    const plain = studio({});
    const r = goodRender();
    await make(ctxWith(plain.call), { ask: "x", creation: "s", assets: { "sky-studio": "/var/assets/sky.exr" }, render: r.render, store: null });
    expect(plain.calls.find((c) => c.purpose === "cinema.scene")!.user).toContain("Assets you may name: sky-studio");
    expect(r.jobs.every((j) => j.assets?.["sky-studio"] === "/var/assets/sky.exr")).toBe(true);
    // no library, no files
    expect(r.jobs.every((j) => j.files === undefined)).toBe(true);
  });

  it("the plan is told what they have, so a model of theirs is placed rather than rebuilt", async () => {
    const b = studio({});
    await make(ctxWith(b.call), { ask: "x", creation: "s", library, render: goodRender().render, store: null });
    expect(b.calls[0]!.user).toContain("speaker-model, wood-photo");
  });
});

describe("the plan's mood, the passes, and a next version that starts from what was kept", () => {
  it("puts the plan's mood on a scene that came without one, and leaves the model's own mood alone", async () => {
    const own = { ...SCENE(), look: { engine: "cycles", samples: 32, width: 640, height: 360, mood: "noir" } };
    const a = studio({ plan: { kind: "product", weight: "simple", mood: "Golden Hour" }, layouts: [SCENE()] });
    const madeA = await make(ctxWith(a.call), { ask: "a lamp", creation: "m", render: goodRender().render, store: null });
    expect(madeA.scene!.look.mood).toBe("golden-hour");
    const b = studio({ plan: { kind: "product", weight: "simple", mood: "golden hour" }, layouts: [own] });
    const madeB = await make(ctxWith(b.call), { ask: "a lamp", creation: "m", render: goodRender().render, store: null });
    expect(madeB.scene!.look.mood).toBe("noir");
    // a made-up mood never reaches the scene
    const c = studio({ plan: { kind: "product", weight: "simple", mood: "cosy" }, layouts: [SCENE()] });
    expect((await make(ctxWith(c.call), { ask: "a lamp", creation: "m", render: goodRender().render, store: null })).scene!.look.mood).toBeUndefined();
  });

  it("asks for passes only when they were asked for, on the real still, and keeps passes.exr", async () => {
    for (const keepPasses of [false, true]) {
      const jobs: RenderJob[] = [];
      const render: Render = async (job) => {
        jobs.push(job);
        return { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ...(job.wantPasses ? { exr: Buffer.from("EXR!") } : {}), ms: 1, log: "" };
      };
      const store = new MemoryBlobStore();
      const made = await make(ctxWith(studio({}).call), { ask: "a lamp", creation: "p", render, store, ...(keepPasses ? { keepPasses: true } : {}) });
      const wanting = jobs.filter((j) => j.wantPasses);
      if (!keepPasses) { expect(wanting.length).toBe(0); expect(made.kept.exr).toBeUndefined(); continue; }
      // the real still only: one job, and its script writes the passes; no preview does
      expect(wanting.length).toBe(1);
      expect(wanting[0]!.script).toContain("passes.exr");
      expect(jobs.filter((j) => j.script.includes("passes.exr") && !j.wantPasses).length).toBe(0);
      expect(made.kept.exr!.key).toMatch(/\/passes\.exr$/);
      expect((await store.get(made.kept.exr!.key))!.toString()).toBe("EXR!");
    }
  });

  it("a next version of a creation skips the plan and the prop builds, and is one patch and one preview", async () => {
    const store = new MemoryBlobStore();
    const first = studio({ plan: PLAN_COMPLEX(["chair"]), layouts: [LAYOUT([["chair-1", "chair", [1, 1, 0]]])] });
    const was = await make(ctxWith(first.call), { ask: "a small dining room", creation: "room", version: 1, render: goodRender().render, store });
    expect(was.kept.layout && was.kept.props).toBeTruthy();
    const resume = await resumeFrom(store, { layout: was.kept.layout!.key, props: was.kept.props!.key }, "a small dining room");
    expect(resume!.props.map((p) => p.name)).toEqual(["chair"]);
    expect(resume!.plan.weight).toBe("complex");

    const next = studio({ patches: [{ look: { sky: "night" }, set: [{ id: "chair-1", at: [2, 1, 0] }] }], verdicts: [{ ok: true }] });
    const r = goodRender();
    const made = await make(ctxWith(next.call), { ask: "the same, but at dusk and from lower", creation: "room", version: 2, resume: resume!, render: r.render, store });
    // no plan, no prop, no whole scene: one patch, one look
    expect(next.purposes().filter((p) => p === "cinema.plan" || p === "cinema.prop" || p === "cinema.scene")).toEqual([]);
    expect(next.purposes().filter((p) => p === "cinema.scene.fix").length).toBe(1);
    const fix = next.calls.find((c) => c.purpose === "cinema.scene.fix")!;
    expect(fix.user).toContain("a small dining room");
    expect(fix.user).toContain("the same, but at dusk and from lower");
    expect(fix.user).toContain('"id":"chair-1"');
    // the chair is still in it, the patch is in, and the plan's mood is still on it
    expect(made.layout!.objects.find((o) => o.id === "chair-1")!.at).toEqual([2, 1, 0]);
    expect(made.scene!.objects.some((o) => o.id.startsWith("chair-1"))).toBe(true);
    expect(made.layout!.look.mood).toBe("candle");
    expect(made.rounds.map((x) => x.asked)).toEqual(["patch"]);
    expect(made.ok).toBe(true);
  });

  it("without what the last version kept, it works as a new job does", async () => {
    const store = new MemoryBlobStore();
    expect(await resumeFrom(store, {}, "x")).toBeNull();
    await store.put("c/u/x/v1/layout.json", Buffer.from("{ not json"), "application/json");
    await store.put("c/u/x/v1/props.json", Buffer.from("{}"), "application/json");
    expect(await resumeFrom(store, { layout: "c/u/x/v1/layout.json", props: "c/u/x/v1/props.json" }, "x")).toBeNull();
    expect(await resumeFrom(store, { layout: "c/u/x/v1/nothing.json", props: "c/u/x/v1/props.json" }, "x")).toBeNull();
  });
});
