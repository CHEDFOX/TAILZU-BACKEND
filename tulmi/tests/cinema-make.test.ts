/**
 * THE LOOP (src/cinema/scene/make.ts, docs/cinema-3d.md): build, look, fix, and only then render the real thing.
 *
 *   - the eye is what ends it: happy, and it goes straight to the full render
 *   - unhappy, and the NEXT build is told what was wrong, in the eye's own words
 *   - a script that will not run is handed back to the model as the thing to fix
 *   - the money runs out, and everything made up to then is still kept
 *   - what is kept is kept under this person's own keys: the script, the preview, the final
 *   - no bucket at all, and the loop still runs
 *   - the REAL render asks for the model to take away (a GLB) and keeps it as scene.glb; a preview and the side views never do,
 *     an oversized one is not kept, and a renderer that returns none changes nothing else
 */
import { describe, expect, it } from "vitest";

const { make, sceneUser } = await import("../src/cinema/scene/make.js");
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
function brain(o: { verdicts: Array<{ ok: boolean; issues?: string[]; fix?: string }>; scenes?: Array<Record<string, unknown>> }) {
  const prompts: Array<{ purpose: string; user: string; pictures: number }> = [];
  let scene = 0;
  let look = 0;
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
  it("stops when the money does, and keeps what it made", async () => {
    const b = brain({ verdicts: [{ ok: false, issues: ["too dark"] }] });
    const made = await make(ctxWith(b.call), { ask: "a speaker", creation: "s", rounds: 4, capPaise: 25, render: goodRender().render, store: new MemoryBlobStore() });
    expect(made.why).toBe("budget");
    expect(made.rounds.length).toBe(1);
    expect(made.kept.preview).toBeDefined();
    expect(made.kept.final).toBeUndefined();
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
