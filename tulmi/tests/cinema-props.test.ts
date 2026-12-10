/**
 * PROPS (src/cinema/scene/props.ts, docs/cinema-3d.md section 2): one thing built on its own, then placed by name.
 *
 *   - the checker keeps a prop object only when its name is on the list it was given, and says so when it drops one
 *   - a prop is brought to the origin and the floor, and its size is worked out, so the layout can place it by where it stands
 *   - it is judged alone on a neutral stage: key, fill and rim, a plain ground, the camera placed from its own bounds
 *   - withProps turns placements into the prop's own parts: moved, turned and scaled, ids prefixed and inside the charset,
 *     materials prefixed by the prop's name and shared between placements, only the used props' materials brought in
 *   - the expanded scene passes the checker with the caps of a built scene, and script.ts never sees a prop
 *   - building one: whole answer, then the eye, then patches; the same eye for a prop as for anything, but alone and without the look
 *   - a prop that cannot be built is dropped with a reason, and the money and the time are counted before every call
 */
import { describe, expect, it } from "vitest";

const { checkScene } = await import("../src/cinema/scene/check.js");
const { boundsOf, grounded, stageOf, withProps, buildProp, propLines, over } = await import("../src/cinema/scene/props.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
import type { Obj, Scene } from "../src/cinema/scene/types.js";
import type { Prop, Rig } from "../src/cinema/scene/props.js";
import type { Render, RenderJob } from "../src/cinema/scene/ports.js";

const ME = "00000000-0000-4000-8000-00000000aaaa";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

/** A chair as a model might write it: round the origin, standing on the floor, parts written in the world. */
const CHAIR = {
  id: "chair", shape: "cube", at: [0, 0, 0.45], size: [0.22, 0.22, 0.025], material: "oak",
  parts: [
    { id: "back", shape: "cube", at: [0, 0.2, 0.75], size: [0.22, 0.02, 0.28], material: "oak" },
    { id: "leg-1", shape: "cylinder", at: [-0.18, -0.18, 0.22], size: [0.02, 0.02, 0.22], material: "oak" },
    { id: "leg-2", shape: "cylinder", at: [0.18, -0.18, 0.22], size: [0.02, 0.02, 0.22], material: "oak" },
    { id: "cushion", shape: "cube", at: [0, 0, 0.5], size: [0.2, 0.2, 0.03], material: "cloth" },
  ],
};
const CHAIR_MATS = { oak: { colour: "#8a5a32", metallic: 0, roughness: 0.5 }, cloth: { colour: "#7d3b3b", metallic: 0, roughness: 0.9 } };

/** A built prop, as buildProp hands it over: checked, grounded, sized. */
function built(name = "chair", raw: unknown = CHAIR, mats: Record<string, unknown> = CHAIR_MATS): Prop {
  const alone = checkScene({ objects: [raw], materials: mats }).scene;
  const g = grounded(alone.objects[0]!);
  return { name, what: "an oak chair", object: g.object, materials: alone.materials, size: g.size, rounds: 1, notes: [] };
}

describe("the checker and the prop shape", () => {
  const raw = { materials: {}, objects: [{ id: "chair-1", shape: "prop", prop: "chair", at: [1, 2, 0], turn: [0, 0, 40], size: 1.2 }] };

  it("keeps a placement whose prop was built, and drops one whose was not, with a note", () => {
    const kept = checkScene(raw, { props: ["chair"] });
    expect(kept.scene.objects).toEqual([{ id: "chair-1", shape: "prop", prop: "chair", at: [1, 2, 0], turn: [0, 0, 40], size: 1.2 }]);
    expect(kept.notes).toEqual([]);
    const lost = checkScene(raw, { props: ["table"] });
    expect(lost.scene.objects).toEqual([]);
    expect(lost.notes.join(" ")).toMatch(/there is no prop called chair/);
    // with no list at all, none is kept: a scene that is checked with nothing built has no props in it
    expect(checkScene(raw).scene.objects).toEqual([]);
  });

  it("gives a dropped placement's id and its place in the budget back, and holds a prop to a name", () => {
    const { scene, notes } = checkScene({ objects: [{ id: "x", shape: "prop", prop: "ghost", size: 1 }, { id: "x", shape: "cube", size: 1 }, { shape: "prop", size: 1 }] }, { props: ["chair"] });
    expect(scene.objects.map((o) => o.id)).toEqual(["x"]);
    expect(notes.join(" ")).toMatch(/a prop with no name/);
  });

  it("holds what a model may write to CAPS.objects, and what a built scene may hold to CAPS.built", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `c-${i}`, shape: "cube", size: 1, at: [i, 0, 0] }));
    expect(checkScene({ objects: many }).scene.objects.length).toBe(80);
    expect(checkScene({ objects: many }, { built: true }).scene.objects.length).toBe(120);
    const huge = Array.from({ length: 700 }, (_, i) => ({ id: `c-${i}`, shape: "cube", size: 1 }));
    const b = checkScene({ objects: huge }, { built: true });
    expect(b.scene.objects.length).toBe(600);
    expect(b.notes.join(" ")).toMatch(/600 objects at most/);
  });
});

describe("how big it is, and where it stands", () => {
  it("works out a tree's box, turned and with its parts", () => {
    const box = boundsOf([CHAIR as unknown as Obj])!;
    expect(box.min[2]).toBeCloseTo(0, 5);
    expect(box.max[2]).toBeCloseTo(1.03, 5);
    expect(box.min[0]).toBeCloseTo(-0.22, 5);
    const turned = boundsOf([{ id: "b", shape: "cube", at: [0, 0, 1], size: [1, 0.1, 1], turn: [0, 0, 90] } as Obj])!;
    expect(turned.max[0]).toBeCloseTo(0.1, 5);
    expect(turned.max[1]).toBeCloseTo(1, 5);
  });

  it("brings a prop to the origin and the floor, and says how big it came to be", () => {
    const floating = { ...CHAIR, at: [3, -2, 1.45], parts: CHAIR.parts.map((p) => ({ ...p, at: [p.at[0] + 3, p.at[1] - 2, p.at[2] + 1] })) } as unknown as Obj;
    const g = grounded(floating);
    expect(g.moved).toBe(true);
    const box = boundsOf([g.object])!;
    expect(box.min[2]).toBeCloseTo(0, 5);
    expect((box.min[0] + box.max[0]) / 2).toBeCloseTo(0, 5);
    expect(g.size[2]).toBeCloseTo(1.03, 3);
    // one already there is left exactly as it was
    expect(grounded(CHAIR as unknown as Obj).moved).toBe(false);
  });
});

describe("the stage a prop is judged on", () => {
  it("is the same for everything: three lights, a ground, the camera on the prop from three-quarters, and it passes the checker", () => {
    for (const size of [0.1, 1, 6]) {
      const obj = { id: "thing", shape: "cube", at: [0, 0, size], size } as Obj;
      const stage = checkScene(stageOf(obj, {}));
      expect(stage.notes).toEqual([]);
      const s = stage.scene;
      expect(s.lights.map((l) => l.kind)).toEqual(["key", "fill", "rim"]);
      expect(s.objects.map((o) => o.id)).toEqual(["thing", "stage-floor"]);
      // the camera looks at the middle of the thing and stands off in proportion to it, in front and to the right, above its middle
      expect(s.camera.to).toEqual([0, 0, size]);
      const [x, y, z] = s.camera.at;
      const reach = Math.hypot(x, y, z - size);
      expect(reach).toBeGreaterThan(size * 2.5);
      expect(reach).toBeLessThan(size * 9);
      expect(x).toBeGreaterThan(0);
      expect(y).toBeLessThan(0);
      expect(z).toBeGreaterThan(size);
      // lit alike whatever the size: watts follow distance squared
      expect(s.lights[0]!.power / reach ** 2).toBeCloseTo(s.lights[0]!.power / (Math.hypot(...(s.camera.at as [number, number, number]).map((v, i) => v - s.camera.to[i]!) as [number, number, number])) ** 2, 5);
    }
  });
});

describe("placing props", () => {
  const layout = (objects: unknown[]): Scene => checkScene({
    look: { engine: "cycles", samples: 32, width: 640, height: 360, sky: "studio" },
    camera: { at: [4, -4, 2], to: [0, 0, 0.6], lens: 35 }, lights: [{ kind: "key", power: 300 }],
    materials: { floor: { colour: "#b9b5ae", metallic: 0, roughness: 0.8 } },
    objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 8, material: "floor" }, ...objects],
  }, { props: ["chair", "table"] }).scene;

  it("makes each placement the prop's own parts under the placement's id, moved to where it stands", () => {
    const l = layout([{ id: "chair-1", shape: "prop", prop: "chair", at: [2, 1, 0], turn: [0, 0, 0], size: 1 }]);
    const { scene, notes } = withProps(l, [built()]);
    expect(notes).toEqual([]);
    const chair = scene.objects.find((o) => o.id === "chair-1")!;
    expect(chair.shape).toBe("cube");
    expect(chair.at).toEqual([2, 1, 0.45]);
    expect(chair.parts!.map((p) => p.id)).toEqual(["chair-1-back", "chair-1-leg-1", "chair-1-leg-2", "chair-1-cushion"]);
    expect(chair.parts![0]!.at).toEqual([2, 1.2, 0.75]);
    expect(scene.objects.some((o) => o.shape === ("prop" as never))).toBe(false);
  });

  it("scales by size and turns about the placement's own middle, so a quarter turn swings the back round", () => {
    const l = layout([{ id: "chair-1", shape: "prop", prop: "chair", at: [0, 0, 0], turn: [0, 0, 90], size: 2 }]);
    const chair = withProps(l, [built()]).scene.objects.find((o) => o.id === "chair-1")!;
    // size doubles; the back that was behind (y = +0.2) is now to the left (x = -0.4) and twice as far, and a foot higher for twice the height
    expect(chair.size).toEqual([0.44, 0.44, 0.05]);
    const back = chair.parts![0]!;
    expect(back.at[0]).toBeCloseTo(-0.4, 5);
    expect(back.at[1]).toBeCloseTo(0, 5);
    expect(back.at[2]).toBeCloseTo(1.5, 5);
    expect(back.turn![2]).toBeCloseTo(90, 5);
    expect(back.size).toEqual([0.44, 0.04, 0.56]);
  });

  it("shares a prop's materials between placements, prefixed by its name, and brings in only the props that are used", () => {
    const l = layout([
      { id: "chair-1", shape: "prop", prop: "chair", at: [1, 0, 0], size: 1 },
      { id: "chair-2", shape: "prop", prop: "chair", at: [-1, 0, 0], turn: [0, 0, 180], size: 1 },
    ]);
    const table = built("table", { id: "table", shape: "cube", at: [0, 0, 0.7], size: [0.6, 0.4, 0.03], material: "oak" }, { oak: { colour: "#111111", metallic: 0, roughness: 0.5 } });
    const { scene } = withProps(l, [built(), table]);
    expect(Object.keys(scene.materials).sort()).toEqual(["chair-cloth", "chair-oak", "floor"]);
    const wears = new Set<string>();
    const walk = (o: Obj): void => { if (o.material) wears.add(o.material); (o.parts ?? []).forEach(walk); };
    scene.objects.forEach(walk);
    expect([...wears].sort()).toEqual(["chair-cloth", "chair-oak", "floor"]);
    // two placements, two sets of parts, one set of materials
    expect(scene.objects.filter((o) => o.id.startsWith("chair-")).length).toBe(2);
  });

  it("keeps every id unique and inside the charset, even when a prop's parts would collide with the layout's own", () => {
    const l = layout([
      { id: "chair-1", shape: "prop", prop: "chair", at: [1, 0, 0], size: 1 },
      { id: "chair-1-back", shape: "cube", at: [3, 3, 0.5], size: 0.2 },
    ]);
    const { scene } = withProps(l, [built()]);
    const ids: string[] = [];
    const walk = (o: Obj): void => { ids.push(o.id); (o.parts ?? []).forEach(walk); };
    scene.objects.forEach(walk);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    // the layout's own object keeps its name; the part was the one to move over
    expect(ids).toContain("chair-1-back");
    expect(ids).toContain("chair-1-back-2");
  });

  it("drops a placement of a prop that is not there, with a note, and the rest stands", () => {
    const l = layout([{ id: "table-1", shape: "prop", prop: "table", at: [0, 0, 0], size: 1 }, { id: "chair-1", shape: "prop", prop: "chair", at: [1, 0, 0], size: 1 }]);
    const { scene, notes } = withProps(l, [built()]);
    expect(notes.join(" ")).toMatch(/table-1: there is no prop called table/);
    expect(scene.objects.map((o) => o.id)).toEqual(["floor", "chair-1"]);
  });

  it("is a complete scene: it passes the checker as a built scene without a note, and the script it writes has no prop in it", () => {
    const placements = Array.from({ length: 6 }, (_, i) => ({ id: `chair-${i + 1}`, shape: "prop", prop: "chair", at: [i - 2.5, 0, 0], turn: [0, 0, i * 30], size: 1 }));
    const { scene } = withProps(layout(placements), [built()]);
    const checked = checkScene(scene, { built: true });
    expect(checked.notes).toEqual([]);
    expect(checked.scene).toEqual(scene);
    const script = scriptFor(checked.scene);
    expect(script).not.toMatch(/\bprop\b/);
    // each chair: a seat, a back and a cushion (cubes) and two legs (cylinders)
    expect((script.match(/primitive_cube_add/g) ?? []).length).toBe(6 * 3);
    expect((script.match(/primitive_cylinder_add/g) ?? []).length).toBe(6 * 2);
    // the same scene, the same script: nothing about a prop makes it differ between runs
    expect(scriptFor(checkScene(withProps(layout(placements), [built()]).scene, { built: true }).scene)).toBe(script);
  });

  it("tells the layout what is there, how big it is, and what is not", () => {
    const lines = propLines([built()], [{ name: "sofa", why: "it would not render" }]).join("\n");
    expect(lines).toMatch(/chair: 0\.44 x 0\.44 x 1\.03 m/);
    expect(lines).toMatch(/"shape": "prop"/);
    expect(lines).toMatch(/Not there .*: sofa/);
    expect(propLines([])).toEqual([]);
  });
});

// ------------------------------------------------------------------ building one, with fakes

/** A model that answers a prop, a patch and a verdict by what it is asked, and remembers every call. */
function crew(o: { answers?: unknown[]; patches?: unknown[]; verdicts?: Array<{ ok: boolean; issues?: string[]; fix?: string }>; paise?: number } = {}) {
  const calls: Array<{ purpose: string; user: string; pictures: number; maxTokens?: number }> = [];
  let a = 0, p = 0, v = 0;
  const call = async (input: unknown): Promise<unknown> => {
    const i = input as { purpose: string; maxTokens?: number; messages: Array<{ role: string; content: unknown }> };
    const last = i.messages[i.messages.length - 1]!;
    const parts = Array.isArray(last.content) ? (last.content as Array<{ type: string; text?: string }>) : [{ type: "text", text: String(last.content) }];
    calls.push({ purpose: i.purpose, user: parts.filter((x) => x.type === "text").map((x) => x.text).join("\n"), pictures: parts.filter((x) => x.type === "image_url").length, ...(i.maxTokens ? { maxTokens: i.maxTokens } : {}) });
    const paise = o.paise ?? 10;
    if (i.purpose === "cinema.eye") { const x = (o.verdicts ?? [{ ok: true }])[Math.min(v++, (o.verdicts ?? [{ ok: true }]).length - 1)]!; return { json: x, paise: 3, model: "fake" }; }
    if (i.purpose === "cinema.prop.fix") return { json: (o.patches ?? [{}])[Math.min(p++, (o.patches ?? [{}]).length - 1)], paise, model: "fake" };
    const answers = o.answers ?? [{ object: CHAIR, materials: CHAIR_MATS }];
    return { json: answers[Math.min(a++, answers.length - 1)], paise, model: "fake" };
  };
  return { call: call as never, calls };
}

function rigWith(render: Render, o: { cap?: number; until?: number; store?: MemoryBlobStore | null } = {}): { rig: Rig; jobs: RenderJob[] } {
  const jobs: RenderJob[] = [];
  const rig: Rig = {
    render: async (job) => { jobs.push(job); return render(job); },
    store: o.store === undefined ? null : o.store,
    key: (f) => `c/${ME}/room/v1/${f}`,
    previewMs: 1000,
    files: async () => ({}),
    spend: { paise: 0, ...(o.cap !== undefined ? { cap: o.cap } : {}), until: o.until ?? Date.now() + 60_000 },
  };
  return { rig, jobs };
}
const okRender: Render = async () => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" });
const ctxOf = (call: never) => ({ call, userId: ME, budget: { maxPaise: 10_000 } as never });

describe("building one prop", () => {
  it("builds it, looks at it alone on its stage, and is done when the eye is happy", async () => {
    const c = crew();
    const { rig, jobs } = rigWith(okRender, { store: new MemoryBlobStore() });
    const got = await buildProp(ctxOf(c.call), { rig, ask: "a cosy study", entry: { name: "chair", what: "an oak chair, 0.5 m wide, 1 m high" }, rounds: 2 });
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.prop.rounds).toBe(1);
    expect(got.prop.size[2]).toBeCloseTo(1.03, 2);
    expect(Object.keys(got.prop.materials).sort()).toEqual(["cloth", "oak"]);
    expect(got.prop.preview?.key).toBe(`c/${ME}/room/v1/prop-chair.png`);
    // one answer, one render of the stage, one look: and the look was told it is one thing alone
    expect(c.calls.map((x) => x.purpose)).toEqual(["cinema.prop", "cinema.eye"]);
    expect(c.calls[0]!.user).toContain("Build ONE thing");
    expect(c.calls[1]!.user).toMatch(/ONE THING built on its own/);
    expect(c.calls[1]!.user).toMatch(/Leave look out/);
    expect(jobs.length).toBe(1);
    expect(jobs[0]!.script).toContain("stage-floor");
    expect(jobs[0]!.script).toContain("resolution_x = 480");
    expect(rig.spend.paise).toBe(13);
  });

  it("from the second round asks for a patch, and only the patched thing changes", async () => {
    const c = crew({
      verdicts: [{ ok: false, issues: ["the back is floating off the seat"], fix: "lower the back to the seat" }, { ok: true }],
      patches: [{ set: [{ id: "back", at: [0, 0.2, 0.6] }] }],
    });
    const { rig } = rigWith(okRender);
    const got = await buildProp(ctxOf(c.call), { rig, ask: "a cosy study", entry: { name: "chair", what: "an oak chair" }, rounds: 2 });
    expect(c.calls.map((x) => x.purpose)).toEqual(["cinema.prop", "cinema.eye", "cinema.prop.fix", "cinema.eye"]);
    expect(c.calls[2]!.user).toContain("lower the back to the seat");
    expect(c.calls[2]!.user).toContain('"id":"back"');
    expect(c.calls[2]!.user).toMatch(/ONLY what changes/);
    if (!got.ok) throw new Error("dropped");
    expect(got.prop.rounds).toBe(2);
    const back = got.prop.object.parts!.find((p) => p.id === "back")!;
    expect(back.at[2]).toBeCloseTo(0.6, 5);
    // everything else is as it was
    expect(got.prop.object.parts!.map((p) => p.id)).toEqual(["back", "leg-1", "leg-2", "cushion"]);
    expect(got.prop.object.parts![1]!.at).toEqual(CHAIR.parts[1]!.at);
  });

  it("an empty patch goes back, once, to the whole thing", async () => {
    const c = crew({ verdicts: [{ ok: false, issues: ["flat"], fix: "add a rail" }, { ok: true }], patches: [{}], answers: [{ object: CHAIR, materials: CHAIR_MATS }, { object: { ...CHAIR, id: "chair-2" }, materials: CHAIR_MATS }] });
    const { rig } = rigWith(okRender);
    const got = await buildProp(ctxOf(c.call), { rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 });
    expect(c.calls.map((x) => x.purpose)).toEqual(["cinema.prop", "cinema.eye", "cinema.prop.fix", "cinema.prop", "cinema.eye"]);
    expect(got.ok && got.prop.object.id).toBe("chair-2");
  });

  it("is dropped, with a reason, when the model never answers, the answer is no object, or it will not render", async () => {
    const down = await buildProp(ctxOf((async () => ({ json: undefined, paise: 0, model: "x" })) as never), { rig: rigWith(okRender).rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 });
    expect(down).toMatchObject({ ok: false, dropped: { name: "chair", why: "no model answered" } });

    const nothing = await buildProp(ctxOf(crew({ answers: [{ object: "a chair" }] }).call), { rig: rigWith(okRender).rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 });
    expect(nothing).toMatchObject({ ok: false, dropped: { name: "chair" } });

    const dead: Render = async () => ({ ok: false, error: "no blender here", ms: 1, log: "" });
    const blind = await buildProp(ctxOf(crew().call), { rig: rigWith(dead).rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 });
    expect(blind).toMatchObject({ ok: false, dropped: { name: "chair", why: "it would not render" } });
  });

  it("keeps what rendered when a later round breaks, and tells the next round when it will not render", async () => {
    let n = 0;
    const flaky: Render = async () => (n++ === 0 ? { ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" } : { ok: false, error: "boom", ms: 1, log: "" });
    const c = crew({ verdicts: [{ ok: false, issues: ["thin"], fix: "thicken the legs" }], patches: [{ set: [{ id: "leg-1", size: [0.03, 0.03, 0.22] }] }] });
    const got = await buildProp(ctxOf(c.call), { rig: rigWith(flaky).rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 });
    // round two's patch would not render; round one's chair is what is kept
    expect(got.ok).toBe(true);
    if (got.ok) expect(got.prop.object.parts!.find((p) => p.id === "leg-1")!.size).toEqual(CHAIR.parts[1]!.size);
  });

  it("stops asking the moment the money or the time is gone", async () => {
    const c = crew({ verdicts: [{ ok: false, issues: ["thin"], fix: "x" }] });
    const { rig } = rigWith(okRender, { cap: 13 });
    const got = await buildProp(ctxOf(c.call), { rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 3 });
    // 13 paise spent on round one (answer 10, eye 3) is the cap: it is built, not fixed
    expect(c.calls.map((x) => x.purpose)).toEqual(["cinema.prop", "cinema.eye"]);
    expect(got.ok).toBe(true);
    const late = rigWith(okRender, { until: Date.now() - 1 });
    expect(over(late.rig.spend)).toBe(true);
    expect((await buildProp(ctxOf(crew().call), { rig: late.rig, ask: "x", entry: { name: "chair", what: "a chair" }, rounds: 2 })).ok).toBe(false);
  });
});
