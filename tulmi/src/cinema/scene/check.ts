/**
 * THE DOOR A SCENE COMES IN BY. Nothing from a model reaches the renderer without passing through here.
 *
 *   checkScene(raw)   whatever came back → a scene that is safe to render, and a note for everything changed
 *
 * It never throws and never refuses the whole thing. A field that is wrong is put back to what it should be, a thing that is
 * too big is clamped, a thing that cannot be understood is dropped, and each of those leaves one line in `notes` — which is
 * what the next round reads, so a model that asked for 400 objects is told it got 80 rather than silently losing 320.
 *
 * The rules it holds (types.ts CAPS) are about three things: that a render ends (counts, samples, frames), that it is of
 * something (a size that is not zero, a camera that is not inside the thing it looks at), and that the script it becomes holds
 * no surprises (names to a charset, colours to six hex digits, text to its length — script.ts escapes on top of that).
 *
 * Nothing here reads the environment, a store or a model.
 */
import {
  BACKDROPS, CAPS, CONTRASTS, ENGINES, FRAMES, IMAGE_FITS, LIGHTS, MODS, MOODS, MOVES, PATTERNS, SHAPES, SKIES, TINTS,
  type Checked, type Engine, type Frame, type Light, type LightKind, type Look, type Material, type Mod, type ModKind, type Mood, type Move, type MoveKind,
  type Obj, type PatternKind, type Scene, type ShapeKind, type Sky, type Vec3,
} from "./types.js";
import { frameSize, MOOD_SPECS } from "./lookbook.js";
import { checkLightKeys, checkMotion, checkObjMotion, EASES } from "./motion.js";
import { checkMany, settle } from "./many.js";
import { checkModExtra, checkShape } from "./shapes.js";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A number, or the fallback; held between lo and hi. */
const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

const int = (v: unknown, lo: number, hi: number, fallback: number): number => Math.round(num(v, lo, hi, fallback));

/** #rrggbb, lower-cased. Anything else is the fallback. */
const hex = (v: unknown, fallback: string): string => {
  if (typeof v !== "string") return fallback;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]!}${s[1]!}${s[2]!}${s[2]!}${s[3]!}${s[3]!}`;
  return fallback;
};

/** A name we are willing to write into a script: lower-case letters, digits, single hyphens. */
const name = (v: unknown): string => {
  if (typeof v !== "string") return "";
  return v.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, CAPS.name);
};

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  (typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : fallback);

/** Three angles, each brought round to 0..360. Degrees are not distances, so nothing here is clamped to the world. */
const turn3 = (v: unknown): Vec3 => {
  const one = (x: unknown): number => {
    const d = typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN;
    return Number.isFinite(d) ? ((d % 360) + 360) % 360 : 0;
  };
  return Array.isArray(v) && v.length >= 3 ? [one(v[0]), one(v[1]), one(v[2])] : [0, 0, 0];
};

/** Three numbers, each within reach of the middle of the world. */
const vec3 = (v: unknown, fallback: Vec3): Vec3 => {
  if (!Array.isArray(v) || v.length < 3) return fallback;
  const r = CAPS.reach;
  return [num(v[0], -r, r, fallback[0]), num(v[1], -r, r, fallback[1]), num(v[2], -r, r, fallback[2])];
};

/** How much relief each pattern has when the scene does not say: a brick wall has joints to catch light, a checker has none. */
export const PATTERN_BUMP: Record<PatternKind, number> = {
  noise: 0.3, wood: 0.15, planks: 0.5, marble: 0.05, brick: 0.6, tiles: 0.5, checker: 0, weave: 0.5, carbon: 0.3, brushed: 0.25, scratched: 0.3, leather: 0.5, skin: 0.3,
  terrazzo: 0, ground: 0.3, water: 0.7, rock: 0.8, concrete: 0.35, rust: 0.6,
};

/**
 * What the second colour is, of the first, when nobody chose one: how much of its brightness is left. A vein or a joint is much darker;
 * the late wood of a ring, the gap of a weave and a mottle are only a shade down, and a zebra is what the wrong number looks like.
 */
export const PATTERN_SHADE: Record<PatternKind, number> = {
  noise: 0.7, wood: 0.5, planks: 0.5, marble: 0.45, brick: 0.45, tiles: 0.6, checker: 0.45, weave: 0.5, carbon: 0.35, brushed: 0.45, scratched: 0.6, leather: 0.45, skin: 0.75,
  terrazzo: 0.5, ground: 0.6, water: 0.55, rock: 0.55, concrete: 0.72, rust: 0.45,
};

/** What a picture is when the scene does not say: sharp on a laptop's whole screen. The samples are what a denoiser needs to start from. */
const STILL = { width: 1920, height: 1440, samples: 128 } as const;
/** What a frame of a clip is: its longer side, and its samples. */
const CLIP = { long: 1280, samples: 48 } as const;

/** The most repeats a metre: the threads of a fine cloth and the cells of skin are about a millimetre. */
const PATTERN_FINEST = 2000;

/** A shade of a colour, `k` of its brightness: what the second colour is when nobody chose one. Worked out here, so the script stays plain. */
export function shade(colour: string, k: number): string {
  const c = (i: number): string => Math.round(parseInt(colour.slice(1 + i * 2, 3 + i * 2), 16) * k).toString(16).padStart(2, "0");
  return `#${c(0)}${c(1)}${c(2)}`;
}

// ------------------------------------------------------------------ the pieces

function checkMaterial(raw: unknown, notes: string[], key: string): Material | null {
  if (!isObj(raw)) { notes.push(`material ${key}: not a material, dropped`); return null; }
  const m: Material = {
    colour: hex(raw.colour ?? raw.color, "#9a9a9a"),
    metallic: num(raw.metallic, 0, 1, 0),
    roughness: num(raw.roughness, 0, 1, 0.45),
  };
  if (isObj(raw.emission)) {
    m.emission = { colour: hex(raw.emission.colour ?? raw.emission.color, m.colour), strength: num(raw.emission.strength, 0, 100, 1) };
  }
  if (isObj(raw.glass)) m.glass = { ior: num(raw.glass.ior, 1, 2.5, 1.45) };
  if (raw.translucency !== undefined) m.translucency = num(raw.translucency, 0, 1, 0);
  for (const k of ["coat", "flakes", "sheen"] as const) if (raw[k] !== undefined && raw[k] !== null) { const v = num(raw[k], 0, 1, 0); if (v > 0) m[k] = v; }
  if (isObj(raw.soft)) m.soft = { depth: num(raw.soft.depth, 0.0001, 1, 0.004), colour: hex(raw.soft.colour ?? raw.soft.color, m.colour) };
  if (raw.pattern !== undefined && raw.pattern !== null) {
    if (!isObj(raw.pattern)) notes.push(`material ${key}: the pattern was not one we can draw, dropped`);
    else {
      const kind = oneOf(raw.pattern.kind, PATTERNS, "" as PatternKind);
      if (!kind) notes.push(`material ${key}: ${String(raw.pattern.kind)} is not a pattern we have, dropped (${PATTERNS.join(", ")})`);
      else {
        const asked = typeof raw.pattern.scale === "number" ? raw.pattern.scale : typeof raw.pattern.scale === "string" ? Number(raw.pattern.scale) : NaN;
        if (Number.isFinite(asked) && (asked < 0.1 || asked > PATTERN_FINEST)) notes.push(`material ${key}: pattern scale held to 0.1 to ${PATTERN_FINEST} repeats a metre`);
        const c2raw = raw.pattern.colour2 ?? raw.pattern.color2;
        const colour2 = hex(c2raw, "");
        if (c2raw !== undefined && !colour2) notes.push(`material ${key}: the pattern's second colour was not #rrggbb; a darker shade of the first is used`);
        m.pattern = {
          kind,
          scale: num(raw.pattern.scale, 0.1, PATTERN_FINEST, 4),
          colour2: colour2 || shade(m.colour, PATTERN_SHADE[kind]),
          bump: num(raw.pattern.bump, 0, 1, PATTERN_BUMP[kind]),
        };
      }
    }
  }
  // What is never without it: skin lets light in, and carbon fibre is seen through its resin. Only when the scene did not say.
  if (m.pattern?.kind === "skin" && !m.soft && raw.soft === undefined) m.soft = { depth: 0.0035, colour: "#ff6b4a" };
  if (m.pattern?.kind === "carbon" && m.coat === undefined && raw.coat === undefined) m.coat = 1;
  if (raw.image !== undefined && raw.image !== null) {
    if (!isObj(raw.image)) notes.push(`material ${key}: the image was not one we can use, dropped`);
    else {
      const im = name(raw.image.name);
      if (!im) notes.push(`material ${key}: an image with no name, dropped`);
      else {
        const asked = typeof raw.image.fit === "string" ? raw.image.fit : "";
        const fit = oneOf(raw.image.fit, IMAGE_FITS, "box");
        if (asked && asked !== fit) notes.push(`material ${key}: ${asked} is not a way to fit an image (${IMAGE_FITS.join(", ")}); box is used`);
        m.image = { name: im, fit, scale: num(raw.image.scale, 0.01, 200, 1) };
        if (raw.image.relief !== undefined) m.image.relief = num(raw.image.relief, 0, 1, 0);
        if (raw.image.decal === true) m.image.decal = true;
        // An image is the surface: a pattern under it would only be drawn and then covered.
        if (m.pattern) { delete m.pattern; notes.push(`material ${key}: an image and a pattern on one material; the image is used`); }
      }
    }
  }
  return m;
}

function checkMod(raw: unknown, notes: string[], where: string): Mod | null {
  if (!isObj(raw)) return null;
  const kind = oneOf(raw.kind, MODS, "" as ModKind);
  if (!kind) { notes.push(`${where}: ${String(raw.kind)} is not something we can do to a shape, dropped`); return null; }
  const m: Mod = { kind };
  if (kind === "bevel") { m.width = num(raw.width, 0.0005, 1, 0.01); m.segments = int(raw.segments, 1, 8, 2); }
  if (kind === "array") {
    m.count = int(raw.count, 1, CAPS.arrayCount, 3);
    m.offset = vec3(raw.offset, [1, 0, 0]);
    if (int(raw.count, 1, 1e6, 3) > CAPS.arrayCount) notes.push(`${where}: ${CAPS.arrayCount} copies at most`);
  }
  if (kind === "mirror") m.axis = oneOf(raw.axis, ["x", "y", "z"] as const, "x");
  if (kind === "solidify" || kind === "wireframe") m.thickness = num(raw.thickness, 0.0005, 2, 0.02);
  if (kind === "subdivide") {
    m.levels = int(raw.levels, 1, CAPS.subdivide, 1);
    if (int(raw.levels, 1, 99, 1) > CAPS.subdivide) notes.push(`${where}: ${CAPS.subdivide} levels of subdivision at most`);
  }
  if (kind === "cut") {
    // Which other object is checked once every object is known (many.ts settle): it may be made earlier or later.
    m.with = name(raw.with);
    m.how = oneOf(raw.how, ["difference", "union", "intersect"] as const, "difference");
  }
  checkModExtra(kind, raw, m, notes, where);
  return m;
}

/** One object and everything under it. `budget` is how many objects are left in the whole scene. */
function checkObj(
  raw: unknown,
  notes: string[],
  ctx: { ids: Set<string>; materials: Set<string>; budget: { left: number }; depth: number; at: string; props?: ReadonlySet<string> },
): Obj | null {
  if (!isObj(raw)) return null;
  if (ctx.budget.left <= 0) return null;
  const shape = oneOf(raw.shape, SHAPES, "" as ShapeKind);
  if (!shape) { notes.push(`${ctx.at}: ${String(raw.shape)} is not a shape we have, dropped`); return null; }

  // A name of its own, and never the same as another's: a later round points at an object by its id.
  let id = name(raw.id);
  if (!id) id = `${shape}-${ctx.ids.size + 1}`;
  if (ctx.ids.has(id)) {
    let n = 2;
    while (ctx.ids.has(`${id}-${n}`)) n++;
    notes.push(`${ctx.at}: two objects called ${id}; the second is ${id}-${n}`);
    id = `${id}-${n}`;
  }
  ctx.ids.add(id);
  ctx.budget.left--;

  const o: Obj = { id, shape, at: vec3(raw.at, [0, 0, 0]), size: 1 };

  // Its size: one number for all three, or one for each. Never nothing, which renders as a point nobody can see.
  if (Array.isArray(raw.size)) o.size = vec3(raw.size, [1, 1, 1]).map((n) => Math.max(0.001, Math.abs(n))) as Vec3;
  else o.size = Math.max(0.001, Math.abs(num(raw.size, 0.001, CAPS.reach, 1)));

  if (raw.turn !== undefined) o.turn = turn3(raw.turn);
  if (raw.shadowOnly === true) o.shadowOnly = true;

  // A prop is a thing built on its own, placed by name: it stays only when that name is one that was built (props.ts withProps
  // then turns it into the prop's own parts), and it has no parts, mods or material of its own.
  if (shape === "prop") {
    const p = name(raw.prop);
    if (!p || !ctx.props?.has(p)) {
      notes.push(`${ctx.at}: ${p ? `there is no prop called ${p}` : "a prop with no name"}, dropped`);
      ctx.ids.delete(id); ctx.budget.left++;
      return null;
    }
    o.prop = p;
    return o;
  }

  if (shape === "text") {
    const t = typeof raw.text === "string" ? raw.text.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, CAPS.text) : "";
    if (!t) { notes.push(`${ctx.at}: text with nothing to say, dropped`); ctx.ids.delete(id); ctx.budget.left++; return null; }
    o.text = t;
  }
  if (shape === "asset") {
    const a = name(raw.asset);
    if (!a) { notes.push(`${ctx.at}: an asset with no name, dropped`); ctx.ids.delete(id); ctx.budget.left++; return null; }
    o.asset = a;
  }

  // The modelled shapes (lathe, extrude, pipe, blob, skin, mesh, terrain) and a text's face: scene/shapes.ts.
  if (!checkShape(shape, raw, o, notes, ctx.at)) { ctx.ids.delete(id); ctx.budget.left++; return null; }

  const mat = name(raw.material);
  if (mat) {
    if (ctx.materials.has(mat)) o.material = mat;
    else notes.push(`${ctx.at}: there is no material called ${mat}; it wears the plain one`);
  }

  if (Array.isArray(raw.mods)) {
    const mods = raw.mods.slice(0, CAPS.mods).map((m, i) => checkMod(m, notes, `${ctx.at}.mods[${i}]`)).filter((m): m is Mod => !!m);
    if (raw.mods.length > CAPS.mods) notes.push(`${ctx.at}: ${CAPS.mods} changes to a shape at most`);
    if (mods.length) o.mods = mods;
  }

  if (Array.isArray(raw.parts) && raw.parts.length) {
    if (ctx.depth >= CAPS.depth) notes.push(`${ctx.at}: parts inside parts stop at ${CAPS.depth} deep`);
    else {
      const parts = raw.parts.slice(0, CAPS.parts)
        .map((p, i) => checkObj(p, notes, { ...ctx, depth: ctx.depth + 1, at: `${ctx.at}.parts[${i}]` }))
        .filter((p): p is Obj => !!p);
      if (raw.parts.length > CAPS.parts) notes.push(`${ctx.at}: ${CAPS.parts} parts at most`);
      if (parts.length) o.parts = parts;
    }
  }
  checkMany(raw, o, notes, ctx.at);
  checkObjMotion(raw, o, notes, ctx.at, ctx.depth);
  return o;
}

function checkLight(raw: unknown, notes: string[], i: number): Light | null {
  if (!isObj(raw)) return null;
  const kind = oneOf(raw.kind, LIGHTS, "" as LightKind);
  if (!kind) { notes.push(`light ${i}: ${String(raw.kind)} is not a kind of light, dropped`); return null; }
  const sun = kind === "sun";
  const l: Light = { kind, power: num(raw.power, 0, sun ? 50 : 20_000, sun ? 3 : 200) };
  if (raw.at !== undefined) l.at = vec3(raw.at, [3, -3, 3]);
  if (raw.to !== undefined) l.to = vec3(raw.to, [0, 0, 0]);
  if (raw.colour !== undefined || raw.color !== undefined) l.colour = hex(raw.colour ?? raw.color, "#ffffff");
  if (raw.size !== undefined) l.size = num(raw.size, 0.01, 20, 1);
  if (raw.kelvin !== undefined) {
    l.kelvin = num(raw.kelvin, 1500, 15000, 5600);
    if (typeof raw.kelvin === "number" && (raw.kelvin < 1500 || raw.kelvin > 15000)) notes.push(`light ${i}: kelvin held to 1500 to 15000`);
  }
  if (kind === "spot") {
    if (raw.cone !== undefined) l.cone = num(raw.cone, 1, 170, 45);
    if (raw.soft !== undefined) l.soft = num(raw.soft, 0, 1, 0.25);
  }
  if (raw.keys !== undefined) { const keys = checkLightKeys(raw.keys, notes, `light ${i}`, kind); if (keys.length) l.keys = keys; }
  return l;
}

function checkMove(raw: unknown, notes: string[]): Move | undefined {
  if (!isObj(raw)) return undefined;
  const kind = oneOf(raw.kind, MOVES, "still" as MoveKind);
  if (kind === "still") return undefined;
  const seconds = num(raw.seconds, 0.5, CAPS.seconds, 4);
  if (num(raw.seconds, 0, 1e6, 4) > CAPS.seconds) notes.push(`move: ${CAPS.seconds} seconds at most`);
  const fps = int(raw.fps, 6, CAPS.fps, 24);
  const m: Move = { kind, seconds, fps };
  if (raw.ease !== undefined) {
    if (raw.ease === "smooth" || raw.ease === "linear") m.ease = raw.ease;
    else notes.push(`move: ${String(raw.ease)} is not an easing for a camera move (smooth or linear; the others are for keys: ${EASES.join(", ")})`);
  }
  if (kind === "hold") return m;
  if (kind === "dolly-zoom") m.amount = num(raw.amount, -50, 50, 3);
  else if (kind === "push") m.amount = num(raw.amount, -50, 50, 1);
  else if (kind === "rise" || kind === "truck") {
    // Metres, and the sign says which way (down for a rise, to its left for a truck); never nothing, which is no move at all.
    const asked = num(raw.amount, -1e6, 1e6, 1);
    const mag = Math.min(20, Math.max(0.05, Math.abs(asked)));
    if (Math.abs(asked) > 20 || Math.abs(asked) < 0.05) notes.push(`move: ${kind} is 0.05 to 20 metres; it is ${mag}`);
    m.amount = asked < 0 ? -mag : mag;
  } else m.amount = num(raw.amount, 1, 1440, 360);
  return m;
}

// ------------------------------------------------------------------ the scene

/**
 * What a call may add to the checker's rules. `props`: the names of the props that were built, the only ones a `prop` object may
 * name. `built`: this is a scene with its props already in it (props.ts withProps), so the larger caps of a built scene apply.
 */
export interface CheckOpts { props?: readonly string[]; built?: boolean }

/**
 * Whatever a model answered, as something we are willing to render. The notes are the only way it learns what it lost, so they
 * are written for a reader, not for a log.
 */
export function checkScene(raw: unknown, opts: CheckOpts = {}): Checked {
  const notes: string[] = [];
  const r = isObj(raw) ? raw : {};

  // Materials first: an object may only wear one that exists.
  const materials: Record<string, Material> = {};
  if (isObj(r.materials)) {
    for (const [k, v] of Object.entries(r.materials)) {
      const matCap = opts.built ? CAPS.builtMaterials : CAPS.materials;
      if (Object.keys(materials).length >= matCap) { notes.push(`${matCap} materials at most`); break; }
      const key = name(k);
      if (!key) { notes.push(`material "${k}": the name cannot be used, dropped`); continue; }
      const m = checkMaterial(v, notes, key);
      if (m) materials[key] = m;
    }
  }

  const rawLook = isObj(r.look) ? r.look : {};
  const engine = oneOf(rawLook.engine, ENGINES, "cycles" as Engine);
  // One word that lights the frame, and what it sets. The sky is the mood's unless the scene chose one.
  let mood: Mood | undefined = oneOf(rawLook.mood, MOODS, "" as Mood) || undefined;
  if (rawLook.mood !== undefined && rawLook.mood !== null && !mood) notes.push(`look.mood: ${String(rawLook.mood)} is not a mood we have (${MOODS.join(", ")}), dropped`);
  const frame = oneOf(rawLook.frame, FRAMES, "" as Frame) || undefined;
  if (rawLook.frame !== undefined && rawLook.frame !== null && !frame) notes.push(`look.frame: ${String(rawLook.frame)} is not a frame we have (${FRAMES.join(", ")}), dropped`);
  const asked = { w: int(rawLook.width, 64, CAPS.size, STILL.width), h: int(rawLook.height, 64, CAPS.size, STILL.height) };
  // A named frame takes the longer side of what the scene gave, and the other side follows.
  const [fw, fh] = frame ? frameSize(frame, Math.max(asked.w, asked.h)) : [asked.w, asked.h];
  const look: Look = {
    engine,
    samples: int(rawLook.samples, 1, CAPS.samples, STILL.samples),
    width: fw,
    height: fh,
    sky: oneOf(rawLook.sky, SKIES, mood ? MOOD_SPECS[mood].sky : ("studio" as Sky)),
    ...(rawLook.skyStrength !== undefined || !mood ? { skyStrength: num(rawLook.skyStrength, 0, 10, 1) } : {}),
    background: hex(rawLook.background, "#111111"),
    ...(rawLook.transparent === true ? { transparent: true } : {}),
    ...(frame ? { frame } : {}),
  };
  // A scene that nothing would light (no mood, no lamps, no sky) would render black: it is given the studio.
  const lamps = Array.isArray(r.lights) ? r.lights.length : 0;
  if (!mood && !lamps && look.sky === "none") {
    mood = "studio";
    notes.push("nothing lights the scene: no mood, no lamps and no sky, so it has the studio mood");
  }
  if (mood) look.mood = mood;
  const backdrop = oneOf(rawLook.backdrop, BACKDROPS, "" as (typeof BACKDROPS)[number]);
  if (backdrop) look.backdrop = backdrop;
  if (rawLook.backdropColour !== undefined || rawLook.backdropColor !== undefined) look.backdropColour = hex(rawLook.backdropColour ?? rawLook.backdropColor, "#808080");
  if (isObj(rawLook.sun)) look.sun = { height: num(rawLook.sun.height, -10, 90, 40), turn: ((num(rawLook.sun.turn, -3600, 3600, 35) % 360) + 360) % 360 };
  if (rawLook.exposure !== undefined && rawLook.exposure !== null) {
    look.exposure = num(rawLook.exposure, -8, 8, 0);
    if (typeof rawLook.exposure === "number" && Math.abs(rawLook.exposure) > 8) notes.push("look.exposure held to 8 stops either way");
  }
  for (const k of ["haze", "bloom", "vignette", "grain"] as const) if (rawLook[k] !== undefined && rawLook[k] !== null) look[k] = num(rawLook[k], 0, 1, 0);
  const contrast = oneOf(rawLook.contrast, CONTRASTS, "" as (typeof CONTRASTS)[number]);
  if (contrast) look.contrast = contrast;
  const tint = oneOf(rawLook.tint, TINTS, "" as (typeof TINTS)[number]);
  if (tint) look.tint = tint;
  if (int(rawLook.samples, 1, 1e6, 1) > CAPS.samples) notes.push(`${CAPS.samples} samples at most`);
  if (int(rawLook.width, 1, 1e6, 1) > CAPS.size || int(rawLook.height, 1, 1e6, 1) > CAPS.size) notes.push(`${CAPS.size} pixels at most, each way`);

  const rawCam = isObj(r.camera) ? r.camera : {};
  const camera = {
    at: vec3(rawCam.at, [4, -4, 2.4]),
    to: vec3(rawCam.to, [0, 0, 0.6]),
    lens: num(rawCam.lens, 8, 300, 50),
    ...(isObj(rawCam.blur) ? { blur: { fStop: num(rawCam.blur.fStop, 0.7, 32, 2.8) } } : {}),
  } as Scene["camera"];
  // The lens: a dutch angle, a flat (orthographic) view and how wide it sees. The object to focus on is checked once the objects are.
  const roll = num(rawCam.roll, -180, 180, 0);
  if (Math.abs(roll) >= 0.01) camera.roll = roll;
  if (rawCam.kind === "ortho") {
    camera.kind = "ortho";
    if (rawCam.scale !== undefined) camera.scale = num(rawCam.scale, 0.01, CAPS.reach * 2, 4);
  } else if (rawCam.kind !== undefined && rawCam.kind !== "persp" && rawCam.kind !== null) notes.push(`camera.kind: ${String(rawCam.kind)} is not persp or ortho; it is persp`);
  const focusId = typeof rawCam.focus === "string" ? name(rawCam.focus) : "";
  // What to frame: ids are checked once the objects are. Its share of the frame is held to 0.3 to 0.95.
  const fitIds: string[] = rawCam.fit === "all" ? ["all"] : (Array.isArray(rawCam.fit) ? rawCam.fit : typeof rawCam.fit === "string" ? [rawCam.fit] : []).filter((x): x is string => typeof x === "string").map(name).filter(Boolean).slice(0, 40);
  if (rawCam.fill !== undefined && rawCam.fill !== null) {
    camera.fill = num(rawCam.fill, 0.3, 0.95, 0.7);
    if (typeof rawCam.fill === "number" && (rawCam.fill < 0.3 || rawCam.fill > 0.95)) notes.push("camera.fill held to 0.3 to 0.95");
  }
  // A camera standing where it is looking sees nothing at all.
  if (Math.hypot(camera.at[0] - camera.to[0], camera.at[1] - camera.to[1], camera.at[2] - camera.to[2]) < 0.05) {
    notes.push("the camera was standing in what it was looking at; moved back");
    camera.at = [camera.to[0] + 4, camera.to[1] - 4, camera.to[2] + 2.4];
  }

  const lights = (Array.isArray(r.lights) ? r.lights : [])
    .slice(0, CAPS.lights)
    .map((l, i) => checkLight(l, notes, i))
    .filter((l): l is Light => !!l);
  if (Array.isArray(r.lights) && r.lights.length > CAPS.lights) notes.push(`${CAPS.lights} lights at most`);

  const cap = opts.built ? CAPS.built : CAPS.objects;
  const budget = { left: cap };
  const ids = new Set<string>();
  const propNames = new Set(opts.props ?? []);
  const objects = (Array.isArray(r.objects) ? r.objects : [])
    .map((o, i) => checkObj(o, notes, { ids, materials: new Set(Object.keys(materials)), budget, depth: 0, at: `objects[${i}]`, props: propNames }))
    .filter((o): o is Obj => !!o);
  if (budget.left <= 0) notes.push(`${cap} objects at most, parts counted`);
  settle(objects, notes);
  if (focusId) {
    if (ids.has(focusId)) camera.focus = focusId;
    else notes.push(`camera.focus: there is no object called ${focusId}; it focuses on what it looks at`);
  }

  if (fitIds.length) {
    const known = fitIds.includes("all") ? ["all"] : fitIds.filter((f) => ids.has(f));
    for (const f of fitIds) if (f !== "all" && !ids.has(f)) notes.push(`camera.fit: there is no object called ${f}; left out`);
    if (known.length) camera.fit = known.length === 1 ? known[0] : known;
  }

  const move = checkMove(r.move, notes);
  const scene: Scene = {
    look, camera, lights, objects, materials,
    ...(move ? { move } : {}),
    seed: int(r.seed, 0, 2 ** 31 - 1, 1),
  };

  checkMotion(r, scene, notes);
  // A clip is a hundred pictures: where the scene did not say how big, each is smaller and quicker than a still would be.
  if (scene.move) {
    if (rawLook.samples === undefined) look.samples = CLIP.samples;
    if (rawLook.width === undefined && rawLook.height === undefined) {
      const k = CLIP.long / Math.max(look.width, look.height);
      const even = (v: number): number => Math.max(64, 2 * Math.round((v * k) / 2));
      look.width = even(look.width); look.height = even(look.height);
    }
  }
  if (scene.camera.fit !== undefined && scene.camera.keys?.length) {
    delete scene.camera.fit;
    notes.push("camera.fit is skipped: the camera has keys of its own, which say where it stands");
  }

  // A scene with nothing in it renders as an empty room. Say so, rather than letting a picture of nothing come back.
  if (!objects.length) notes.push("the scene has nothing in it");
  return { scene, notes };
}

/** A name as the checker holds it (lower-case letters, digits, single hyphens), for whatever else has to point at an id or a material. */
export { name as nameOf };

/** How many objects a scene holds, parts and all: what a render's cost follows. */
export function sceneSize(scene: Scene): number {
  const count = (o: Obj): number => 1 + (o.parts ?? []).reduce((n, p) => n + count(p), 0);
  return scene.objects.reduce((n, o) => n + count(o), 0);
}

/** The frames a move comes to: a still is one. */
export function frameCount(scene: Scene): number {
  return scene.move ? Math.max(1, Math.round(scene.move.seconds * scene.move.fps)) : 1;
}
