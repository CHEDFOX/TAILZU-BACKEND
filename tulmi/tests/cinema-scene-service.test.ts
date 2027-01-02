/**
 * THE 3D HALF, CONNECTED (src/cinema/scene/service.ts, store.ts, docs/cinema-3d.md). The loop itself is tested in
 * cinema-make.test.ts; what is tested here is everything around it, which is what was missing before:
 *
 *   - a creation's row is written BEFORE the loop runs, so asking and closing the app still leaves the thing behind
 *   - when the loop ends, the row holds what it made: the keys kept, the rounds, the objects and the money
 *   - one at a time per person: a second ask is refused in words, not queued where nobody can see it
 *   - asking again for the same creation is the NEXT VERSION of it, and never writes over the one before
 *   - a loop that throws leaves a failed row with the reason, not a row that says it is still building
 *   - a restart's stranded rows are failed once, so nothing says it is building when nothing is
 *   - the signed link that serves the film half's files serves a creation's too, and no one else's
 *   - the model to take away (the GLB) is carried onto the row beside the script and the final, and only when one was kept
 */
import { describe, expect, it } from "vitest";

const { SceneService } = await import("../src/cinema/scene/service.js");
const { MemorySceneStore } = await import("../src/cinema/scene/store.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { signMedia, verifyMedia, isCinemaKey, ownerOfKey } = await import("../src/cinema/media.js");
const { creationKey } = await import("../src/cinema/scene/ports.js");
import type { Render } from "../src/cinema/scene/ports.js";
import type { SceneRecord } from "../src/cinema/scene/store.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";
const YOU = "00000000-0000-4000-8000-00000000bbbb";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const SCENE = {
  look: { engine: "cycles", samples: 64, width: 1280, height: 960, sky: "studio" },
  camera: { at: [3, -3, 1.6], to: [0, 0, 0.4], lens: 85 },
  lights: [{ kind: "key", power: 300 }],
  materials: { shell: { colour: "#1b1b1b", roughness: 0.4 } },
  objects: [
    { id: "floor", shape: "plane", at: [0, 0, 0], size: 10, shadowOnly: true },
    { id: "lamp", shape: "cube", at: [0, 0, 0.4], size: 0.4, material: "shell" },
  ],
};

/** A model that answers one scene and a happy eye. */
const brain = () => (async (input: unknown) => {
  const i = input as { purpose: string };
  if (i.purpose === "cinema.eye") return { json: { ok: true, issues: [] }, paise: 5, model: "fake-eye" };
  if (i.purpose === "cinema.plan" || i.purpose === "cinema.scene.fix") return { json: {}, paise: 0, model: "fake-plan" };
  return { json: SCENE, paise: 20, model: "fake-scene" };
}) as never;

const goodRender = (): Render => async () => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 10, log: "" });

/** A service whose finished creations can be waited on instead of slept over. */
function svcWith(o: { render?: Render; call?: never; ready?: boolean; log?: (line: string) => void } = {}) {
  const store = new MemorySceneStore();
  const done: SceneRecord[] = [];
  const waiters: Array<() => void> = [];
  const s = new SceneService({
    store,
    blobs: new MemoryBlobStore(),
    render: o.render ?? goodRender(),
    ready: async () => ({ ok: o.ready !== false, version: o.ready === false ? null : "4.0.2" }),
    capPaise: 400,
    call: o.call ?? brain(),
    ...(o.log ? { log: o.log } : {}),
    onDone: (r) => { done.push(r); for (const w of waiters.splice(0)) w(); },
  });
  // Each call waits for the NEXT creation to finish, not the last one that did: a second version has its own wait.
  let seen = 0;
  const settled = async (): Promise<SceneRecord> => {
    while (done.length <= seen) await new Promise<void>((go) => waiters.push(go));
    seen = done.length;
    return done[done.length - 1]!;
  };
  return { s, store, settled, done };
}

describe("a creation, start to finish", () => {
  it("writes the row before it builds, and fills it in when it is done", async () => {
    const { s, store, settled } = svcWith();
    const started = await s.start(ME, "a brass desk lamp on an oak table");

    // Before anything has rendered, the thing a person asked for is already theirs to come back to.
    const early = await store.get(ME, started.id);
    expect(early?.status).toBe("working");
    expect(early?.ask).toBe("a brass desk lamp on an oak table");
    expect(early?.version).toBe(1);

    const r = await settled();
    expect(r.status).toBe("done");
    expect(r.why).toBe("done");
    expect(r.rounds).toBeGreaterThan(0);
    expect(r.objects).toBe(2);
    expect(r.paise).toBeGreaterThan(0);
    // The script is the asset, and the preview is what a list shows.
    expect(r.kept.script).toBeTruthy();
    expect(r.kept.preview).toBeTruthy();
    expect(r.mime).toBe("image/png");
    // And it is on the person's own list.
    expect((await s.list(ME)).map((x) => x.id)).toContain(started.id);
  });

  it("one that could not be finished says why in the log, and not a word of what they asked for", async () => {
    const lines: string[] = [];
    const { s, settled } = svcWith({ log: (l) => lines.push(l), render: async () => ({ ok: false, error: "it stopped with code 9: KeyError: 'Base Color'", ms: 1, log: "" }) });
    const { id } = await s.start(ME, "a brass desk lamp for Asha");
    expect((await settled()).status).toBe("failed");
    expect(lines.join("\n")).toMatch(new RegExp(`${id} failed: render after 3 round\\(s\\), \\d+ paise: it stopped with code 9: KeyError: 'Base Color'`));
    expect(lines.join("\n")).not.toMatch(/Asha|lamp/);
  });

  it("keeps every file under this person's own keys, and nobody can name another's", async () => {
    const { s, settled } = svcWith();
    await s.start(ME, "a steel kettle");
    const r = await settled();
    for (const key of Object.values(r.kept).flat()) {
      expect(key.startsWith(`c/${ME}/`), key).toBe(true);
      expect(ownerOfKey(key)).toBe(ME);
      expect(isCinemaKey(key)).toBe(true);
    }
    expect(ownerOfKey(creationKey(YOU, r.creation, 1, "preview.png"))).toBe(YOU);
  });

  it("writes what is being built on the row in plain words while it builds, and takes it off when it is done", async () => {
    const plan = { kind: "interior", weight: "complex", mood: "warm", shot: "wide", props: [{ name: "armchair", what: "an armchair" }, { name: "lamp", what: "a lamp" }] };
    const call = (async (input: { purpose: string; messages: Array<{ content: unknown }> }) => {
      if (input.purpose === "cinema.eye") return { json: { ok: true, issues: [] }, paise: 3, model: "e" };
      if (input.purpose === "cinema.plan") return { json: plan, paise: 1, model: "p" };
      if (input.purpose === "cinema.prop") return { json: { object: { id: "thing", shape: "cube", at: [0, 0, 0.4], size: 0.3 }, materials: {} }, paise: 5, model: "m" };
      return { json: { ...SCENE, objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 8 }, { id: "armchair-1", shape: "prop", prop: "armchair", at: [0, 0, 0], size: 1 }, { id: "lamp-1", shape: "prop", prop: "lamp", at: [1, 0, 0], size: 1 }] }, paise: 20, model: "m" };
    }) as never;
    const { s, store, settled } = svcWith({ call });
    const saved: string[] = [];
    const orig = store.save.bind(store);
    store.save = async (r) => { if (r.kept.stage) saved.push(r.kept.stage); return orig(r); };
    await s.start(ME, "a reading room");
    const r = await settled();
    expect(saved).toContain("Planning the shot");
    expect(saved).toContain("Building the armchair, 1 of 2");
    expect(saved).toContain("Building the lamp, 2 of 2");
    expect(saved).toContain("Laying it out");
    expect(saved).toContain("Rendering the final picture");
    for (const line of saved) expect(line).not.toMatch(/token|paise|model|claude|gpt/i);
    // done is not building: no stage, and the plan, the layout and the props are kept by key, with the rest
    expect(r.kept.stage).toBeUndefined();
    expect(r.status).toBe("done");
    for (const k of ["plan", "layout", "props", "script", "final"] as const) expect(r.kept[k], k).toMatch(new RegExp(`^c/${ME}/`));
  });

  it("refuses a second scene while one is building, in words", async () => {
    const { s, settled } = svcWith();
    await s.start(ME, "a lamp");
    await expect(s.start(ME, "another lamp")).rejects.toThrow("one at a time");
    // Someone else is not held up by them.
    await expect(s.start(YOU, "a bowl")).resolves.toBeTruthy();
    await settled();
  });

  it("asks nothing of a machine with no words to build from", async () => {
    const { s } = svcWith();
    await expect(s.start(ME, "   ")).rejects.toThrow("say what to build");
  });

  it("makes the next version of a creation it is given, and never writes over the one before", async () => {
    const { s, store, settled } = svcWith();
    const first = await s.start(ME, "a brass lamp");
    const a = await settled();
    expect(a.version).toBe(1);

    const again = await s.start(ME, "the same lamp, but taller", { creation: first.creation });
    expect(again.creation).toBe(first.creation);
    expect(again.version).toBe(2);
    const b = await settled();
    expect(b.version).toBe(2);
    // Two rows, two sets of keys, and v1's are still there.
    expect(await store.get(ME, first.id)).toBeTruthy();
    expect(a.kept.script).not.toBe(b.kept.script);
    expect(a.kept.script).toContain("/v1/");
    expect(b.kept.script).toContain("/v2/");
    expect((await store.latest(ME, first.creation))?.version).toBe(2);
  });

  it("leaves a failed row with the reason when the loop itself throws", async () => {
    const { s, settled } = svcWith({ call: (async () => { throw new Error("the model is down"); }) as never });
    await s.start(ME, "a lamp");
    const r = await settled();
    expect(r.status).toBe("failed");
    expect(r.error).toBeTruthy();
  });

  it("says a render that will not run is a failure, and keeps what it knows", async () => {
    const render: Render = async () => ({ ok: false, error: "blender: not found", ms: 1, log: "" });
    const { s, settled } = svcWith({ render });
    await s.start(ME, "a lamp");
    const r = await settled();
    expect(r.status).toBe("failed");
    expect(r.rounds).toBeGreaterThan(0);
  });

  it("fails what a restart stranded, once, so nothing says it is building when nothing is", async () => {
    const { s, store } = svcWith();
    const at = Date.now();
    const stuck: SceneRecord = {
      id: "11111111-1111-4111-8111-111111111111", ownerId: ME, creation: "abc", version: 1, ask: "a lamp",
      status: "working", why: null, rounds: 0, objects: 0, kept: {}, mime: null, paise: 0, error: null, createdAt: at, updatedAt: at,
    };
    await store.create(stuck);
    expect(await s.sweep()).toBe(1);
    const after = await store.get(ME, stuck.id);
    expect(after?.status).toBe("failed");
    expect(after?.error).toContain("restarted");
    // And again is a no-op: there is nothing left saying it is building.
    expect(await s.sweep()).toBe(0);
  });

  it("goes with the account", async () => {
    const { s, store, settled } = svcWith();
    const mine = await s.start(ME, "a lamp");
    await settled();
    await s.forAccountDelete(ME);
    expect(await store.get(ME, mine.id)).toBeNull();
  });

  it("says so when this machine has no Blender, instead of taking the work", async () => {
    const { s } = svcWith({ ready: false });
    expect(await s.ready()).toEqual({ ok: false, version: null });
  });
});

describe("a creation's files go out by the same signed link as a film's", () => {
  it("signs and verifies a c/ key, and a tampered one fails", () => {
    const key = creationKey(ME, "abc12345", 2, "preview.png");
    const link = signMedia(key, { secret: "s3cret" });
    const url = new URL(`https://x${link}`);
    expect(verifyMedia(key, url.searchParams.get("exp") ?? undefined, url.searchParams.get("sig") ?? undefined, { secret: "s3cret" })).toBe(true);
    // Another person's key with this signature is not served.
    expect(verifyMedia(creationKey(YOU, "abc12345", 2, "preview.png"), url.searchParams.get("exp") ?? undefined, url.searchParams.get("sig") ?? undefined, { secret: "s3cret" })).toBe(false);
  });

  it("will not serve a key that climbs out of a folder", () => {
    expect(isCinemaKey("c/me/../../etc/passwd")).toBe(false);
    expect(isCinemaKey("c/me/ok/v1/preview.png")).toBe(true);
  });
});

describe("the model to take away, on the row", () => {
  const GLB = Buffer.from("glTF-bytes");
  const glbRender = (): Render => async (job) => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ...(job.wantGlb ? { glb: GLB } : {}), ms: 10, log: "" });

  it("names it under the creation's own key, and the signed link serves it", async () => {
    const { s, settled } = svcWith({ render: glbRender() });
    await s.start(ME, "a steel kettle");
    const r = await settled();
    expect(r.status).toBe("done");
    expect(r.kept.glb).toMatch(new RegExp(`^c/${ME}/[^/]+/v1/scene\\.glb$`));
    expect(ownerOfKey(r.kept.glb!)).toBe(ME);
    const url = new URL(`https://x${signMedia(r.kept.glb!, { secret: "s3cret" })}`);
    expect(verifyMedia(r.kept.glb!, url.searchParams.get("exp") ?? undefined, url.searchParams.get("sig") ?? undefined, { secret: "s3cret" })).toBe(true);
  });

  it("is not on the row when none was kept, and nothing else about the row changes", async () => {
    const { s, settled } = svcWith();
    await s.start(ME, "a steel kettle");
    const r = await settled();
    expect(r.status).toBe("done");
    expect(r.kept.glb).toBeUndefined();
    expect(r.kept.script).toBeTruthy();
    expect(r.kept.final).toBeTruthy();
  });
});

describe("the passes for compositing, and a next version that starts from what was kept", () => {
  const exrRender = (jobs: Array<{ wantPasses?: boolean; script: string }> = []): Render => async (job) => {
    jobs.push(job);
    return { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ...(job.wantPasses ? { exr: Buffer.from("EXR-bytes") } : {}), ms: 10, log: "" };
  };

  it("keeps passes.exr under the creation's own key only when asked, and the link is signed", async () => {
    const a = svcWith({ render: exrRender() });
    await a.s.start(ME, "a steel kettle", { keepPasses: true });
    const r = await a.settled();
    expect(r.kept.exr).toMatch(new RegExp(`^c/${ME}/[^/]+/v1/passes\\.exr$`));
    expect(ownerOfKey(r.kept.exr!)).toBe(ME);
    expect(signMedia(r.kept.exr!, { secret: "s3cret" })).toMatch(/passes\.exr\?exp=/);
    const b = svcWith({ render: exrRender() });
    await b.s.start(ME, "a steel kettle");
    expect((await b.settled()).kept.exr).toBeUndefined();
  });

  it("asking again for the same creation loads its layout and props: no plan, no prop, one patch", async () => {
    const calls: string[] = [];
    const chair = { object: { id: "chair", shape: "cube", at: [0, 0, 0.4], size: [0.3, 0.3, 0.4], material: "wood" }, materials: { wood: { colour: "#8a5a32", metallic: 0, roughness: 0.5 } } };
    const room = { ...SCENE, objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 10 }, { id: "chair-1", shape: "prop", prop: "chair", at: [1, 0, 0], size: 1 }] };
    const call = (async (input: unknown) => {
      const i = input as { purpose: string };
      calls.push(i.purpose);
      switch (i.purpose) {
        case "cinema.plan": return { json: { weight: "detailed", kind: "interior", mood: "candle", props: [{ name: "chair", what: "a wooden chair" }] }, paise: 1, model: "m" };
        case "cinema.prop": return { json: chair, paise: 5, model: "m" };
        case "cinema.eye": return { json: { ok: true, issues: [] }, paise: 3, model: "m" };
        case "cinema.scene.fix": return { json: { set: [{ id: "chair-1", at: [2, 0, 0] }] }, paise: 2, model: "m" };
        default: return { json: room, paise: 10, model: "m" };
      }
    }) as never;
    const { s, settled } = svcWith({ call });
    const first = await s.start(ME, "a room with a chair");
    const one = await settled();
    expect(one.kept.layout && one.kept.props).toBeTruthy();
    expect(calls).toContain("cinema.plan");
    calls.length = 0;

    await s.start(ME, "the same, but at dusk", { creation: first.creation });
    const two = await settled();
    expect(two.version).toBe(2);
    expect(two.status).toBe("done");
    expect(calls.filter((c) => c === "cinema.plan" || c === "cinema.prop" || c === "cinema.scene")).toEqual([]);
    expect(calls.filter((c) => c === "cinema.scene.fix").length).toBe(1);
    expect(two.kept.layout && two.kept.props).toBeTruthy();
  });

  it("a next version whose last one kept nothing to start from runs as a new job", async () => {
    const calls: string[] = [];
    const call = (async (input: unknown) => {
      const i = input as { purpose: string };
      calls.push(i.purpose);
      if (i.purpose === "cinema.eye") return { json: { ok: true, issues: [] }, paise: 5, model: "m" };
      if (i.purpose === "cinema.plan" || i.purpose === "cinema.scene.fix") return { json: {}, paise: 0, model: "m" };
      return { json: SCENE, paise: 20, model: "m" };
    }) as never;
    const { s, store, settled } = svcWith({ call });
    const first = await s.start(ME, "a lamp");
    const one = await settled();
    // the old row loses its layout (as one made before these were kept would have none)
    await store.save({ ...one, kept: { ...one.kept, layout: undefined, props: undefined } });
    calls.length = 0;
    await s.start(ME, "a lamp, taller", { creation: first.creation });
    await settled();
    expect(calls).toContain("cinema.plan");
    expect(calls).toContain("cinema.scene");
  });
});
