/**
 * PROPS: ONE THING BUILT ON ITS OWN, THEN PLACED BY NAME (docs/cinema-3d.md §2).
 *
 *   buildProp(ctx, o)            one prop: build it, look at it ALONE on a neutral stage, fix it by patch, for at most the rounds its
 *                                weight allows. A prop that cannot be built is dropped, with a note, and the layout is told
 *   stageOf(prop)                the neutral stage a prop is judged on: the studio mood's light, a plain ground, the camera placed
 *                                from the prop's own bounds so it fills the frame from three-quarters
 *   withProps(layout, props)     a layout that names props → a complete scene, each placement the prop's own parts under the
 *                                placement's id. script.ts never sees a prop
 *   boundsOf(objects)            how big a tree of objects is, roughly (it is what the camera and the layout are told)
 *
 * WHY. No single answer can hold a detailed room, and a model asked for everything at once spends its care on the walls. A chair
 * built on its own, looked at as a chair, and set down six times by name is better than six chairs sketched in passing. The
 * same prop can stand in a scene many times; its materials are shared between the placements.
 *
 * What a model may WRITE in one answer stays under CAPS.objects; what a scene may HOLD once its props are in is CAPS.built.
 * A prop is built round the origin, standing on z = 0, at its real size in metres: that is what lets the layout place it by where
 * it stands and turn it about its own middle.
 *
 * Nothing here reads the environment. The model and the renderer are handed in, so tests drive all of it with fakes.
 */
import { z } from "zod";
import type { BlobStore } from "../../media/blob.js";
import { askJson, cut, fence, type Asked, type ModelCtx } from "../../code/work/model.js";
import { checkScene, nameOf } from "./check.js";
import { lookAt, type Verdict, finishFix, isPlain, isWorse, surfacesOf } from "./eye.js";
import { fixCall, applyPatch, fixUser } from "./patch.js";
import { keep, type Kept, type Render, type RenderJob, type RenderOut } from "./ports.js";
import { scriptFor } from "./script.js";
import { CAPS, type Material, type Obj, type Scene, type Vec3 } from "./types.js";

/** What the model answers for a prop. Loose on purpose, as the scene's reply is: check.ts reads the fields. */
export const PropReply = z.object({
  object: z.unknown().optional(),
  materials: z.unknown().optional(),
});

/** A prop that was built: its tree of parts, its materials, and how big it came to be. */
export interface Prop {
  name: string;
  what: string;
  /** The checked object, round the origin and standing on z = 0. Its materials are the keys of `materials`. */
  object: Obj;
  materials: Record<string, Material>;
  /** Width (x), depth (y) and height (z) in metres, as far as they can be told. */
  size: Vec3;
  /** Build-and-look rounds it took, and what the checker had to change on the way. */
  rounds: number;
  notes: string[];
  preview?: Kept;
  verdict?: Verdict;
}

/** A prop that could not be built, and why in a line: the layout is told it is not there. */
export interface Dropped { name: string; why: string }

/** What the loop has spent so far, shared by everything running: money in paise, and when the building must stop. */
export interface Spend {
  paise: number;
  /** The creation's cap times its weight's multiple. None: no cap. */
  cap?: number;
  /** Date.now() past which nothing new is started. */
  until: number;
}

/** The loop's reasons to stop starting things: the money, or the time. Counted before every call, as the loop counts its rounds. */
export const moneyOut = (s: Spend): boolean => s.cap !== undefined && s.paise >= s.cap;
export const timeOut = (s: Spend): boolean => Date.now() >= s.until;
export const over = (s: Spend): boolean => moneyOut(s) || timeOut(s);

/** Everything a prop's build needs from outside, handed down from the loop. */
export interface Rig {
  render: Render;
  store: BlobStore | null;
  /** The creation's key for a file name (ports.ts creationKey). */
  key(file: string): string;
  previewMs: number;
  assets?: Record<string, string>;
  /** The person's own files a scene names (library.ts filesFor), for every render. */
  files(scene: Scene): Promise<NonNullable<RenderJob["files"]>>;
  spend: Spend;
}

/** One small render of a scene, with what the machine needs to run it: assets and the files of the person's own library. */
export async function shoot(rig: Rig, scene: Scene, o: { frame?: number; frames?: number[]; close?: boolean } = {}): Promise<RenderOut> {
  const files = await rig.files(scene);
  return rig.render({
    script: scriptFor(scene, { preview: true, limitS: rig.previewMs / 1000 / ((o.frames?.length ?? 1) + (o.close ? 2 : 1)), ...(o.close ? { close: true } : {}), ...(o.frames ? { frames: o.frames } : o.frame !== undefined ? { frame: o.frame } : {}) }),
    move: false,
    timeoutMs: rig.previewMs,
    ...(rig.assets ? { assets: rig.assets } : {}),
    ...(Object.keys(files).length ? { files } : {}),
  });
}

// ------------------------------------------------------------------ how big it is

type M3 = [Vec3, Vec3, Vec3];

/** Blender's XYZ Euler (degrees) as a matrix: R = Rz Ry Rx. */
function matOf(t: Vec3): M3 {
  const [a, b, c] = t.map((d) => (d * Math.PI) / 180) as Vec3;
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [
    [cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa],
    [sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa],
    [-sb, cb * sa, cb * ca],
  ];
}

const mul = (p: M3, q: M3): M3 => p.map((row) => [0, 1, 2].map((j) => row[0]! * q[0]![j]! + row[1]! * q[1]![j]! + row[2]! * q[2]![j]!) as Vec3) as M3;
const apply = (m: M3, v: Vec3): Vec3 => [0, 1, 2].map((i) => m[i]![0]! * v[0] + m[i]![1]! * v[1] + m[i]![2]! * v[2]) as Vec3;

/** A matrix as Blender's XYZ Euler, in degrees. */
function eulerOf(m: M3): Vec3 {
  const b = Math.asin(Math.max(-1, Math.min(1, -m[2]![0]!)));
  const deg = (r: number): number => (r * 180) / Math.PI;
  if (Math.abs(Math.cos(b)) > 1e-6) return [deg(Math.atan2(m[2]![1]!, m[2]![2]!)), deg(b), deg(Math.atan2(m[1]![0]!, m[0]![0]!))];
  return [deg(Math.atan2(-m[1]![2]!, m[1]![1]!)), deg(b), 0];
}

const sizeOf = (o: Obj): Vec3 => (typeof o.size === "number" ? [o.size, o.size, o.size] : o.size);

/** Half of an object's own extent on each of its axes, before it is turned: the primitives are two metres across at size 1. */
function halfOf(o: Obj): Vec3 {
  const [x, y, z] = sizeOf(o);
  switch (o.shape) {
    case "torus": return [1.28 * x, 1.28 * y, 0.28 * z];
    case "plane": return [x, y, 0];
    // Text is a metre tall at size 1 and about half that wide a letter: only for framing, so rough is the right amount of care.
    case "text": return [0.28 * (o.text?.length ?? 4) * x, 0.35 * y, 0.04 * z];
    default: return [x, y, z];
  }
}

interface Box { min: Vec3; max: Vec3 }

/** The box round a tree of objects, in the world the tree is written in. An array's copies count; a mirror's do not. */
export function boundsOf(objects: readonly Obj[]): Box | null {
  let box: Box | null = null;
  const grow = (lo: Vec3, hi: Vec3): void => {
    box = box
      ? { min: [Math.min(box.min[0], lo[0]), Math.min(box.min[1], lo[1]), Math.min(box.min[2], lo[2])], max: [Math.max(box.max[0], hi[0]), Math.max(box.max[1], hi[1]), Math.max(box.max[2], hi[2])] }
      : { min: lo, max: hi };
  };
  const walk = (o: Obj): void => {
    const m = matOf(o.turn ?? [0, 0, 0]);
    const h = halfOf(o);
    // Turned, the box of an extent is the sum of what each axis reaches along each world axis.
    const reach: Vec3 = [0, 1, 2].map((i) => Math.abs(m[i]![0]!) * h[0] + Math.abs(m[i]![1]!) * h[1] + Math.abs(m[i]![2]!) * h[2]) as Vec3;
    grow([o.at[0] - reach[0], o.at[1] - reach[1], o.at[2] - reach[2]], [o.at[0] + reach[0], o.at[1] + reach[1], o.at[2] + reach[2]]);
    for (const mod of o.mods ?? []) {
      if (mod.kind !== "array" || !mod.count || mod.count < 2) continue;
      const s = sizeOf(o);
      const d = apply(m, [(mod.offset?.[0] ?? 0) * s[0], (mod.offset?.[1] ?? 0) * s[1], (mod.offset?.[2] ?? 0) * s[2]]);
      const k = mod.count - 1;
      grow([o.at[0] - reach[0] + Math.min(0, d[0] * k), o.at[1] - reach[1] + Math.min(0, d[1] * k), o.at[2] - reach[2] + Math.min(0, d[2] * k)], [o.at[0] + reach[0] + Math.max(0, d[0] * k), o.at[1] + reach[1] + Math.max(0, d[1] * k), o.at[2] + reach[2] + Math.max(0, d[2] * k)]);
    }
    for (const p of o.parts ?? []) walk(p);
  };
  for (const o of objects) walk(o);
  return box;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
/** A number as it is written into a scene: no dust from a turn's cosines, and never a minus zero. */
const tidy = (n: number): number => Math.round(n * 1e6) / 1e6 + 0;
const tidy3 = (v: Vec3): Vec3 => [tidy(v[0]), tidy(v[1]), tidy(v[2])];

/** Every `at` in a tree moved by the same amount: parts are written in the same world as the object they hang from. */
function shifted(o: Obj, by: Vec3): Obj {
  return { ...o, at: [o.at[0] + by[0], o.at[1] + by[1], o.at[2] + by[2]], ...(o.parts ? { parts: o.parts.map((p) => shifted(p, by)) } : {}) };
}

/**
 * A prop brought to where it is promised to be: its footprint centred on the origin and its lowest point on z = 0. Deterministic
 * and free, where asking the model to fix it would cost a round. Said in a note only when it had to move far.
 */
export function grounded(object: Obj): { object: Obj; size: Vec3; moved: boolean } {
  const b = boundsOf([object]);
  if (!b) return { object, size: [1, 1, 1], moved: false };
  const by: Vec3 = [-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]];
  const moved = Math.hypot(by[0], by[1], by[2]) > 0.02;
  return {
    object: moved ? shifted(object, by) : object,
    size: [round3(b.max[0] - b.min[0]), round3(b.max[1] - b.min[1]), round3(b.max[2] - b.min[2])],
    moved,
  };
}

// ------------------------------------------------------------------ the stage

const STAGE_FLOOR = "stage-floor-x";
const STAGE_ID = "stage-floor";

/**
 * A prop alone on a neutral stage, as a raw scene for the checker: a soft key, a fill and a rim, a plain grey ground, and the camera
 * placed from the prop's bounds so it fills the frame from three-quarters. The same for every prop, so the eye compares like with like.
 */
export function stageOf(object: Obj, materials: Record<string, unknown>): Record<string, unknown> {
  const b = boundsOf([object]) ?? { min: [-0.5, -0.5, 0], max: [0.5, 0.5, 1] };
  const c: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const r = Math.max(0.1, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
  const d = Math.max(0.8, 3.9 * r);
  const dir: Vec3 = [0.62, -0.72, 0.3];
  const len = Math.hypot(...dir);
  const at = (k: Vec3, far: number): Vec3 => [c[0] + k[0] * far, c[1] + k[1] * far, c[2] + k[2] * far];
  // The light is the "studio" mood's own rig (lookbook.ts), placed from the camera and the subject: a prop is judged under one neutral light.
  return {
    look: { engine: "cycles", samples: 24, width: 480, height: 360, mood: "studio" },
    // TODO(camera.fit): when the checker has `camera.fit: "<id>"`, replace this bounds-based placement with { fit: <the prop's id> }.
    camera: { at: at([dir[0] / len, dir[1] / len, dir[2] / len], d), to: c, lens: 50 },
    lights: [],
    materials: { ...materials, [STAGE_FLOOR]: { colour: "#8c8c8c", metallic: 0, roughness: 0.9 } },
    // The prop first: the checker keeps order, and the loop reads the prop back as the first object.
    objects: [object, { id: STAGE_ID, shape: "plane", at: [c[0], c[1], 0], size: Math.max(3, 8 * r), material: STAGE_FLOOR }],
  };
}

// ------------------------------------------------------------------ building one

/** What one prop's answer may write: an object with its parts and its materials. */
const PROP_TOKENS = 3_000;
/** The most materials one prop may bring: they are prefixed and joined to the scene's own, and the scene's cap is a cap. */
const PROP_MATERIALS = 6;

/** What the model reads to build one prop. */
export function propUser(o: { ask: string; name: string; what: string; note?: string; treatment?: string }): string {
  return [
    "<request>", fence(cut(o.ask, 700)), "</request>",
    "",
    `Build ONE thing for it, on its own, to be placed in the scene later: ${o.name}.`,
    "<data>", fence(cut(o.what, 300)), "</data>",
    ...(o.note ? ["", cut(o.note, 400)] : []),
    ...(o.treatment ? ["", cut(o.treatment, 900)] : []),
    "",
    `At most: ${CAPS.objects} objects counting parts, ${PROP_MATERIALS} materials.`,
  ].join("\n");
}

/** The first object that is the prop, its extras folded in as parts, from a patched mini-scene. Null when nothing is left of it. */
function rootOf(objects: unknown): Record<string, unknown> | null {
  if (!Array.isArray(objects) || !objects.length || !objects[0] || typeof objects[0] !== "object") return null;
  const [first, ...rest] = objects as Record<string, unknown>[];
  if (!rest.length) return first!;
  return { ...first!, parts: [...(Array.isArray(first!.parts) ? first!.parts : []), ...rest] };
}

export type PropBuilt = { ok: true; prop: Prop; paise: number } | { ok: false; dropped: Dropped; paise: number };

/**
 * Build one prop. Round 1 is a whole answer; from round 2 on it is shown what it built and what the eye said and answers with a patch.
 * The eye looks at the thing alone on its stage. A prop that never rendered, or never came out of the checker, is dropped.
 */
export async function buildProp(ctx: ModelCtx, o: {
  rig: Rig;
  ask: string;
  entry: { name: string; what: string };
  rounds: number;
  note?: string;
  /** What this one thing is told of how the request was read (treat.ts propNote). */
  treatment?: string;
  /** Told as the prop is built: its own rounds. */
  onRound?: (n: number) => void;
}): Promise<PropBuilt> {
  const { rig, entry } = o;
  const drop = (why: string, paise: number): PropBuilt => ({ ok: false, dropped: { name: entry.name, why }, paise });
  const rounds = Math.max(1, Math.min(3, o.rounds));
  let paise = 0;
  let raw: { object: unknown; materials: unknown } | null = null;
  let good: { object: Obj; materials: Record<string, Material>; size: Vec3 } | null = null;
  let notes: string[] = [];
  let verdict: Verdict | null = null;
  let renderError: string | undefined;
  let preview: Kept | undefined;
  let rendered = false;
  let best: { object: Obj; materials: Record<string, Material>; size: Vec3; preview?: Kept; verdict: Verdict } | null = null;

  const spent = (p: number): void => { paise += p; rig.spend.paise += p; };

  for (let n = 1; n <= rounds; n++) {
    if (over(rig.spend)) return rendered && good ? finish(n - 1) : drop("the money or the time ran out", paise);
    o.onRound?.(n);

    // ---- build it, or put right what was seen, by patch
    let got = false;
    if (n > 1 && raw) {
      const fixed = await fixCall(ctx, {
        purpose: "cinema.prop.fix", step: n,
        user: fixUser({
          ask: entry.what, lines: [`This is one thing built on its own: ${entry.name}.`], built: raw, notes, verdict, ...(renderError ? { renderError } : {}),
        }),
      });
      spent(fixed.paise);
      if (!fixed.ok && fixed.reason === "budget") return rendered && good ? finish(n - 1) : drop("the money ran out", paise);
      if (fixed.ok) {
        const applied = applyPatch({ objects: [raw.object], materials: raw.materials ?? {} } as unknown as Scene, fixed.patch);
        const root = rootOf((applied.scene as unknown as { objects?: unknown }).objects);
        if (root && applied.changed > 0) {
          raw = { object: root, materials: (applied.scene as unknown as { materials?: unknown }).materials ?? {} };
          got = true;
        }
      }
    }
    if (!got) {
      const asked: Asked<z.infer<typeof PropReply>> = await askJson<z.infer<typeof PropReply>>(ctx, {
        tier: "code", purpose: "cinema.prop", role: "cinema_prop", step: n, schema: PropReply, maxTokens: PROP_TOKENS,
        user: propUser({ ask: o.ask, name: entry.name, what: entry.what, ...(o.note ? { note: o.note } : {}), ...(o.treatment ? { treatment: o.treatment } : {}) })
          + (n > 1 && raw ? `\n\nYou built this last time:\n<data>\n${fence(JSON.stringify(raw))}\n</data>\n${verdict?.fix ? `The one change to make: ${cut(verdict.fix, 200)}\n` : ""}Answer with the whole thing again, that put right.` : ""),
      });
      if (!asked.ok) return rendered && good ? finish(n - 1) : drop(asked.reason === "budget" ? "the money ran out" : "no model answered", paise);
      spent(asked.paise);
      raw = { object: asked.value.object, materials: asked.value.materials ?? {} };
    }

    // ---- check it, alone, bring it to the origin and the floor, and put it on its stage
    const checked = checkAlone(raw!);
    if (!checked) {
      renderError = "nothing in it could be used";
      notes = ["nothing in the answer could be used as an object"];
      if (n === rounds) return rendered && good ? finish(n) : drop("nothing in its answer could be used", paise);
      continue;
    }
    notes = checked.notes;
    const g = grounded(checked.object);
    if (g.moved) notes = [...notes, "it was moved to stand on z = 0 with its middle on the origin"];
    raw = { object: g.object, materials: checked.materials };

    const shot = await shoot(rig, stageScene(g.object, checked.materials));
    if (!shot.ok) {
      renderError = shot.error;
      if (n === rounds) return rendered && good ? finish(n) : drop("it would not render", paise);
      continue;
    }
    renderError = undefined;
    good = { object: g.object, materials: checked.materials, size: g.size };
    rendered = true;
    const png = shot.shots[0]?.bytes;
    if (png && rig.store) {
      const k = await keep(rig.store, rig.key(`prop-${entry.name}.png`), png, "image/png");
      if (k) preview = k;
    }

    // ---- look at it, alone
    if (png) {
      const seen = await lookAt(ctx, { ask: `${entry.name}: ${entry.what}`, png, round: n, alone: `${entry.name}, ${entry.what}`, made: surfacesOf(g.object, checked.materials) });
      spent(seen.paise);
      verdict = seen.verdict;
      if (!verdict) return finish(n);
      // The best of what was built is what is kept: a round spent on the finish that came out worse is not.
      if (!best || !isWorse(verdict, best.verdict)) best = { ...good, ...(preview ? { preview } : {}), verdict };
      if (verdict.ok && !isPlain(verdict)) return finish(n);
      if (verdict.ok) verdict = { ...verdict, ok: false, fix: finishFix(verdict) };
    } else return finish(n);
  }
  return finish(rounds);

  function finish(n: number): PropBuilt {
    const g = best ?? good!;
    const seen = best?.verdict ?? verdict, pic = best ? best.preview : preview;
    return {
      ok: true, paise,
      prop: { name: entry.name, what: entry.what, object: g.object, materials: g.materials, size: g.size, rounds: n, notes, ...(pic ? { preview: pic } : {}), ...(seen ? { verdict: seen } : {}) },
    };
  }
}

/** A prop's raw answer through the checker, alone: the object that survived, the materials it wears, and what the checker said. */
function checkAlone(raw: { object: unknown; materials: unknown }): { object: Obj; materials: Record<string, Material>; notes: string[] } | null {
  const object = raw.object && typeof raw.object === "object" && !Array.isArray(raw.object) ? raw.object : null;
  if (!object) return null;
  const mats = raw.materials && typeof raw.materials === "object" && !Array.isArray(raw.materials) ? Object.fromEntries(Object.entries(raw.materials as Record<string, unknown>).slice(0, PROP_MATERIALS)) : {};
  const alone = checkScene({ objects: [object], materials: mats });
  const checked = alone.scene.objects[0];
  if (!checked) return null;
  // Only the materials it wears come with it: a prop's spare ones are not the scene's to carry.
  const wears = new Set<string>();
  const walk = (o: Obj): void => { if (o.material) wears.add(o.material); for (const p of o.parts ?? []) walk(p); };
  walk(checked);
  const materials: Record<string, Material> = {};
  for (const k of Object.keys(alone.scene.materials)) if (wears.has(k)) materials[k] = alone.scene.materials[k]!;
  return { object: checked, materials, notes: alone.notes };
}

/** The neutral stage a prop is judged on, as a checked scene the renderer can run. */
const stageScene = (object: Obj, materials: Record<string, Material>): Scene => checkScene(stageOf(object, materials)).scene;

// ------------------------------------------------------------------ placing them

/** A scene's objects' own id is its root. How a prop's tree is named inside a placement: the placement's id, then the part's. */
const join = (a: string, b: string): string => nameOf(`${a}-${b}`);

/** The scale a placement asks: one number (a vector's mean, since a prop is not stretched). */
const scaleOf = (size: number | Vec3): number => (typeof size === "number" ? size : (size[0] + size[1] + size[2]) / 3);

/**
 * A layout that names props, as a complete scene: each `prop` object becomes the prop's own object tree under the placement's id,
 * moved, turned and scaled to where it was placed (the world the parts are written in is the scene's), its ids prefixed so they stay
 * unique and inside the id charset, its materials prefixed by the prop's name and shared between every placement of it. Only the
 * materials of props that are used are brought in. The result goes back through the checker with the caps of a built scene.
 */
export function withProps(layout: Scene, props: readonly Prop[]): { scene: Scene; notes: string[] } {
  const byName = new Map(props.map((p) => [p.name, p]));
  const notes: string[] = [];
  const used = new Set<string>();
  // Every id the layout already has: a prop's parts are named after their placement, and must not take one that is spoken for.
  const ids = new Set<string>();
  const collect = (o: Obj): void => { ids.add(o.id); for (const q of o.parts ?? []) collect(q); };
  for (const o of layout.objects) collect(o);
  const unique = (id: string): string => {
    let out = id; let i = 2;
    while (ids.has(out)) out = nameOf(`${id.slice(0, CAPS.name - 4)}-${i++}`);
    ids.add(out);
    return out;
  };

  const place = (at: Vec3, turn: Vec3, s: number, p: Prop, o: Obj, id: string): Obj => {
    const R = matOf(turn);
    const moved = apply(R, [o.at[0] * s, o.at[1] * s, o.at[2] * s]);
    const own = matOf(o.turn ?? [0, 0, 0]);
    const turned = turn[0] || turn[1] || turn[2];
    const size = sizeOf(o);
    return {
      ...o,
      id,
      at: tidy3([at[0] + moved[0], at[1] + moved[1], at[2] + moved[2]]),
      size: typeof o.size === "number" ? tidy(o.size * s) : tidy3([size[0] * s, size[1] * s, size[2] * s]),
      ...(turned || o.turn ? { turn: tidy3(eulerOf(mul(R, own))) } : {}),
      ...(o.material ? { material: join(p.name, o.material) } : {}),
      ...(o.parts ? { parts: o.parts.map((q) => place(at, turn, s, p, q, unique(join(id, q.id)))) } : {}),
    };
  };

  const walk = (o: Obj): Obj | null => {
    if (o.shape !== "prop") return { ...o, ...(o.parts ? { parts: o.parts.map(walk).filter((q): q is Obj => !!q) } : {}) };
    const p = byName.get(o.prop ?? "");
    if (!p) { notes.push(`${o.id}: there is no prop called ${o.prop ?? ""}, it is not there`); return null; }
    used.add(p.name);
    // The placement keeps its own id: it is how a later round points at it.
    return place(o.at, o.turn ?? [0, 0, 0], scaleOf(o.size), p, p.object, o.id);
  };
  const objects = layout.objects.map(walk).filter((o): o is Obj => !!o);

  const materials: Record<string, Material> = { ...layout.materials };
  for (const name of used) {
    const p = byName.get(name)!;
    for (const [k, m] of Object.entries(p.materials)) materials[join(p.name, k)] = m;
  }
  return { scene: { ...layout, objects, materials }, notes };
}

/** The props as the layout model reads them: what each is called, how big it came to be, and what it is. */
export function propLines(props: readonly Prop[], dropped: readonly Dropped[] = []): string[] {
  if (!props.length && !dropped.length) return [];
  const out: string[] = [];
  if (props.length) {
    out.push("Props already built, to place by name: { \"id\": \"a-name\", \"shape\": \"prop\", \"prop\": \"<name>\", \"at\", \"turn\", \"size\": a multiple of its own size, 1 by default }.",
      "Each stands on z = 0 with its middle on its own origin: `at` is where its footprint's middle goes, so on a floor at z = 0 use z = 0, and on a table use the table's top. The same prop may be placed many times.");
    for (const p of props) out.push(`- ${p.name}: ${p.size[0]} x ${p.size[1]} x ${p.size[2]} m (wide, deep, high); ${cut(p.what, 160)}`);
  }
  if (dropped.length) out.push(`Not there (could not be built, do not place): ${dropped.map((d) => d.name).join(", ")}. Build anything the scene needs of those yourself, from plain shapes.`);
  return out;
}

