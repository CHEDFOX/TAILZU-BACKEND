/**
 * THINGS THAT MOVE. Until now the only motion in a scene was the camera's: a turntable, an orbit, a push. This is the rest: an
 * object that is keyed to be somewhere else a second later, a camera that has a path of its own and keeps a moving thing in frame,
 * a light that comes up, a thing that walks a path, and (bodies.ts) things that fall and drape. All of it is still data.
 *
 *   checkObjMotion / checkLightKeys / checkMotion   the doors: what a model wrote becomes what we are willing to animate
 *   motionPy(scene)                                 the Python that does it, written only for a scene that moves anything
 *   lookFrames(scene)                               the frames worth looking at, to judge the motion by
 *
 * A KEY IS A PLACE IN TIME. `t` is seconds from the start, the values are absolute (where it IS then, not how far it has gone), and
 * the `ease` of a key is how the thing ARRIVES at it from the key before. That reads the way a person says it ("falls, and bounces
 * on the floor") and it is why the easing is set on the segment's first key in the Python, where Blender keeps it.
 *
 * Nothing here reads the environment, a store or a model, and nothing is random: the same scene writes the same script.
 */
import { bodiesPy, walkObjs, STILL_FPS } from "./bodies.js";
import { n, py, rad, rgb, v3 } from "./script.js";
import { CAPS, type Scene, type Vec3 } from "./types.js";
import { checkWeather, weatherPy } from "./weather.js";

/** Blender's own keyframe easings, by the names a person would use. */
export const EASES = ["smooth", "linear", "hold", "bounce", "elastic", "back"] as const;
export type Ease = (typeof EASES)[number];

export interface Key {
  /** Seconds from the start. */
  t: number;
  at?: Vec3;
  /** Degrees about each axis, absolute: 720 is two full turns by then. */
  turn?: Vec3;
  size?: number | Vec3;
  /** false hides it from that moment on, true shows it again. */
  show?: boolean;
  /** How it gets here from the key before. */
  ease?: Ease;
}

export interface CamKey {
  t: number;
  /** Where the camera stands. */
  at?: Vec3;
  /** What it looks at. */
  to?: Vec3;
  lens?: number;
  fStop?: number;
  ease?: Ease;
}

export interface LightKey {
  t: number;
  power?: number;
  colour?: string;
  ease?: Ease;
}

/** A path an object travels, smoothly, between two moments; `face` turns it to the way it goes (its +y side leads). */
export interface Along {
  path: Vec3[];
  from: number;
  to: number;
  face?: boolean;
}

export const BODY_KINDS = ["rigid", "fixed", "cloth"] as const;
export type BodyKind = (typeof BODY_KINDS)[number];
export const BODY_SHAPES = ["box", "sphere", "hull", "mesh"] as const;
export type BodyShape = (typeof BODY_SHAPES)[number];
export const PINS = ["top", "corners", "none"] as const;
export type Pin = (typeof PINS)[number];

export interface Body {
  kind: BodyKind;
  /** Kilograms. For a cloth it is Blender's mass for the stuff (silk 0.15, cotton 0.3, denim 1). */
  mass?: number;
  /** 0 is a lump of clay, 1 a rubber ball. */
  bounce?: number;
  friction?: number;
  shape?: BodyShape;
  /** cloth only: which of the sheet's own edge is held. `top` is its far edge (+y); turn it up by 90 about x and that is its top. */
  pin?: Pin;
}

/** A hand-held camera: how much it wanders (0 to 1) and how quickly. */
export interface Shake {
  amount: number;
  speed: number;
}

export interface Physics {
  /** Seconds a STILL is left to settle before the picture (0.5 to 10, default 3). */
  settle?: number;
  /** Metres a second squared, downward. Default 9.81. */
  gravity?: number;
}

export const WEATHER = ["rain", "snow", "dust", "embers", "leaves"] as const;
export type WeatherKind = (typeof WEATHER)[number];

export interface Weather {
  kind: WeatherKind;
  amount: number;
  /** Metres a second every particle is carried at, on top of its own fall. */
  wind?: Vec3;
}

// ------------------------------------------------------------------ the doors

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const x = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};

const id = (v: unknown): string =>
  typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, CAPS.name) : "";

/** Three numbers within reach of the world, or nothing. */
const vec = (v: unknown): Vec3 | undefined => {
  if (!Array.isArray(v) || v.length < 3) return undefined;
  const r = CAPS.reach;
  return [num(v[0], -r, r, 0), num(v[1], -r, r, 0), num(v[2], -r, r, 0)];
};

const ease = (v: unknown, notes: string[], at: string): Ease | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string" && (EASES as readonly string[]).includes(v)) return v as Ease;
  notes.push(`${at}: ${String(v)} is not an easing we have; smooth is used (${EASES.join(", ")})`);
  return undefined;
};

const hexOf = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]!}${s[1]!}${s[2]!}${s[2]!}${s[3]!}${s[3]!}`;
  return undefined;
};

/** The keys of a list, in time order, one to each moment, at most CAPS.keys of them. `read` takes one raw key and leaves out what is not there. */
function keysOf<K extends { t: number }>(raw: unknown, notes: string[], at: string, read: (r: Record<string, unknown>) => Omit<K, "t"> | null): K[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > CAPS.keys) notes.push(`${at}: ${CAPS.keys} keys at most`);
  const out: K[] = [];
  raw.slice(0, CAPS.keys).forEach((r, i) => {
    if (!isObj(r)) return;
    const t = num(r.t, 0, CAPS.seconds, NaN);
    if (Number.isNaN(t)) { notes.push(`${at}[${i}]: a key with no time (t, in seconds), dropped`); return; }
    const body = read(r);
    if (!body) { notes.push(`${at}[${i}]: a key that changes nothing, dropped`); return; }
    const k = { t, ...body } as K;
    const same = out.findIndex((x) => x.t === t);
    if (same >= 0) { notes.push(`${at}[${i}]: two keys at ${t}s; the later one is kept`); out[same] = k; } else out.push(k);
  });
  return out.sort((a, b) => a.t - b.t);
}

/** The keys of an object. */
function checkKeys(raw: unknown, notes: string[], at: string): Key[] {
  return keysOf<Key>(raw, notes, `${at}.keys`, (r) => {
    const k: Omit<Key, "t"> = {};
    const p = vec(r.at);
    if (p) k.at = p;
    if (Array.isArray(r.turn) && r.turn.length >= 3) k.turn = [num(r.turn[0], -3600, 3600, 0), num(r.turn[1], -3600, 3600, 0), num(r.turn[2], -3600, 3600, 0)];
    if (Array.isArray(r.size)) { const s = vec(r.size); if (s) k.size = s.map((x) => Math.max(0.001, Math.abs(x))) as Vec3; }
    else if (r.size !== undefined) k.size = Math.max(0.001, Math.abs(num(r.size, 0.001, CAPS.reach, 1)));
    if (typeof r.show === "boolean") k.show = r.show;
    const e = ease(r.ease, notes, `${at}.keys`);
    if (e) k.ease = e;
    return k.at || k.turn || k.size !== undefined || k.show !== undefined ? k : null;
  });
}

function checkAlong(raw: unknown, notes: string[], at: string): Along | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw) || !Array.isArray(raw.path)) { notes.push(`${at}.along: no path, dropped`); return undefined; }
  const pts = raw.path.map(vec).filter((p): p is Vec3 => !!p);
  if (pts.length < 2) { notes.push(`${at}.along: a path needs at least two points, dropped`); return undefined; }
  if (pts.length > CAPS.alongPath) notes.push(`${at}.along: ${CAPS.alongPath} points on a path at most`);
  const path = pts.slice(0, CAPS.alongPath);
  const from = num(raw.from, 0, CAPS.seconds, 0);
  const to = Math.max(from + 0.1, num(raw.to, 0, CAPS.seconds, from + 2));
  return { path, from, to: Math.min(to, CAPS.seconds), ...(raw.face === true ? { face: true } : {}) };
}

function checkBody(raw: unknown, shape: string, notes: string[], at: string, depth: number): Body | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw)) { notes.push(`${at}.body: not a body, dropped`); return undefined; }
  const kind = (BODY_KINDS as readonly string[]).includes(raw.kind as string) ? (raw.kind as BodyKind) : undefined;
  if (!kind) { notes.push(`${at}.body: ${String(raw.kind)} is not a kind of body (${BODY_KINDS.join(", ")}), dropped`); return undefined; }
  if (depth > 0) { notes.push(`${at}.body: a body goes on a whole object, not on one of its parts, dropped`); return undefined; }
  if (kind === "cloth" && shape !== "plane") { notes.push(`${at}.body: a cloth is a plane that drapes; this is a ${shape}, so it is not a cloth`); return undefined; }
  const b: Body = { kind };
  if (raw.mass !== undefined) b.mass = num(raw.mass, 0.01, 1000, kind === "cloth" ? 0.3 : 1);
  if (raw.bounce !== undefined) b.bounce = num(raw.bounce, 0, 1, 0.3);
  if (raw.friction !== undefined) b.friction = num(raw.friction, 0, 1, 0.6);
  if (raw.shape !== undefined) {
    if ((BODY_SHAPES as readonly string[]).includes(raw.shape as string) && kind !== "cloth") b.shape = raw.shape as BodyShape;
    else notes.push(`${at}.body: ${String(raw.shape)} is not a collision shape we use here (${BODY_SHAPES.join(", ")}); the usual one is used`);
  }
  if (kind === "cloth") {
    if (raw.pin !== undefined && !(PINS as readonly string[]).includes(raw.pin as string)) notes.push(`${at}.body: ${String(raw.pin)} is not a pin (${PINS.join(", ")}); none`);
    b.pin = (PINS as readonly string[]).includes(raw.pin as string) ? (raw.pin as Pin) : "none";
  }
  return b;
}

/**
 * What an object's own motion comes to: its keys, its path and its body. Called by checkObj with the object the checker made,
 * and `depth` is how far down the parts it is (a body is only for a whole object).
 */
export function checkObjMotion(raw: Record<string, unknown>, o: { keys?: Key[]; along?: Along; body?: Body; shape: string }, notes: string[], at: string, depth: number): void {
  const body = checkBody(raw.body, o.shape, notes, at, depth);
  if (body) o.body = body;
  const keys = checkKeys(raw.keys, notes, at);
  const along = checkAlong(raw.along, notes, at);
  if (along) {
    o.along = along;
    // A path says where it is, and `face` which way it looks: a key that also says so would be fighting it.
    for (const k of keys) {
      if (k.at) { delete k.at; notes.push(`${at}.keys: the path says where it is; the key's at is dropped`); }
      if (along.face && k.turn) { delete k.turn; notes.push(`${at}.keys: it faces its way along the path; the key's turn is dropped`); }
    }
  }
  if (body && body.kind !== "fixed") {
    // Something that falls or drapes is moved by the physics. Keys that move it too would be a fight nobody can win.
    if (o.along) { delete o.along; notes.push(`${at}: a ${body.kind} body is moved by its physics, so its path is dropped`); }
    for (const k of keys) {
      if (k.at || k.turn || k.size !== undefined) { delete k.at; delete k.turn; delete k.size; notes.push(`${at}.keys: a ${body.kind} body is moved by its physics; only show/hide is kept`); }
    }
  }
  const live = keys.filter((k) => k.at || k.turn || k.size !== undefined || k.show !== undefined);
  if (live.length) o.keys = live;
}

export function checkLightKeys(raw: unknown, notes: string[], at: string, kind: string): LightKey[] {
  const top = kind === "sun" ? 50 : 20_000;
  return keysOf<LightKey>(raw, notes, `${at}.keys`, (r) => {
    const k: Omit<LightKey, "t"> = {};
    if (r.power !== undefined) k.power = num(r.power, 0, top, 0);
    const c = hexOf(r.colour ?? r.color);
    if (c) k.colour = c;
    const e = ease(r.ease, notes, `${at}.keys`);
    if (e) k.ease = e;
    return k.power !== undefined || k.colour ? k : null;
  });
}

function checkCamKeys(raw: unknown, notes: string[]): CamKey[] {
  return keysOf<CamKey>(raw, notes, "camera.keys", (r) => {
    const k: Omit<CamKey, "t"> = {};
    const a = vec(r.at);
    const b = vec(r.to);
    if (a) k.at = a;
    if (b) k.to = b;
    if (r.lens !== undefined) k.lens = num(r.lens, 8, 300, 50);
    if (r.fStop !== undefined) k.fStop = num(r.fStop, 0.7, 32, 2.8);
    const e = ease(r.ease, notes, "camera.keys");
    if (e) k.ease = e;
    return k.at || k.to || k.lens !== undefined || k.fStop !== undefined ? k : null;
  });
}

/** Every moment something in the scene is keyed to: how long a scene that moves has to run. */
function lastMoment(scene: Scene): number {
  let last = 0;
  for (const { o } of walkObjs(scene)) {
    for (const k of o.keys ?? []) last = Math.max(last, k.t);
    if (o.along) last = Math.max(last, o.along.to);
  }
  for (const k of scene.camera.keys ?? []) last = Math.max(last, k.t);
  for (const l of scene.lights) for (const k of l.keys ?? []) last = Math.max(last, k.t);
  return last;
}

const anyMotion = (scene: Scene): boolean =>
  walkObjs(scene).some(({ o }) => o.keys?.length || o.along || o.body) ||
  !!(scene.camera.keys?.length || scene.camera.follow || scene.camera.shake) ||
  scene.lights.some((l) => l.keys?.length) || !!scene.weather;

/**
 * The scene-wide part: the camera's keys, follow and shake, the physics and weather, the shutter, how many keys there are in all, and
 * what a scene that moves but asked for no move is given. Called by checkScene once the rest of the scene has been read.
 */
export function checkMotion(r: Record<string, unknown>, scene: Scene, notes: string[]): void {
  const cam = isObj(r.camera) ? r.camera : {};
  const ids = new Set(walkObjs(scene).map(({ o }) => o.id));

  const ck = checkCamKeys(cam.keys, notes);
  if (ck.length) scene.camera.keys = ck;
  if (cam.follow !== undefined && cam.follow !== null) {
    const f = id(cam.follow);
    if (ids.has(f)) scene.camera.follow = f;
    else notes.push(`camera.follow: there is no object called ${String(cam.follow)}, so the camera follows nothing`);
  }
  if (isObj(cam.shake)) scene.camera.shake = { amount: num(cam.shake.amount, 0, 1, 0.3), speed: num(cam.shake.speed, 0.1, 4, 1) };
  if (scene.camera.follow && scene.camera.keys?.some((k) => k.to)) {
    for (const k of scene.camera.keys) delete k.to;
    notes.push("camera.keys: the camera follows an object, so where it looks is not keyed too; those keys' to are dropped");
    scene.camera.keys = scene.camera.keys.filter((k) => k.at || k.lens !== undefined || k.fStop !== undefined);
    if (!scene.camera.keys.length) delete scene.camera.keys;
  }

  // At most 400 keys in a scene: the first objects keep theirs.
  let left = CAPS.sceneKeys;
  for (const { o } of walkObjs(scene)) {
    if (!o.keys) continue;
    if (o.keys.length > left) {
      notes.push(`${CAPS.sceneKeys} keys in a scene at most; ${o.id} keeps ${Math.max(0, left)}`);
      o.keys = o.keys.slice(0, Math.max(0, left));
      if (!o.keys.length) delete o.keys;
    }
    left -= o.keys?.length ?? 0;
  }

  // Cloths and rigid bodies are the dear ones.
  let cloths = 0;
  let rigid = 0;
  for (const { o } of walkObjs(scene)) {
    if (o.body?.kind === "cloth") {
      if (++cloths > CAPS.cloths) { delete o.body; notes.push(`${CAPS.cloths} cloths at most; ${o.id} is not one`); }
    } else if (o.body?.kind === "rigid") {
      if (++rigid > CAPS.rigid) { delete o.body; notes.push(`${CAPS.rigid} rigid bodies at most, copies counted; ${o.id} is not one`); }
    }
  }

  const bodies = walkObjs(scene).some(({ o }) => o.body);
  const ph = isObj(r.physics) ? r.physics : undefined;
  if (ph) {
    const p: Physics = {};
    if (ph.settle !== undefined) {
      p.settle = num(ph.settle, 0.5, CAPS.settle, 3);
      if (num(ph.settle, 0, 1e6, 3) > CAPS.settle || num(ph.settle, 0, 1e6, 3) < 0.5) notes.push(`physics: settle is 0.5 to ${CAPS.settle} seconds`);
    }
    if (ph.gravity !== undefined) p.gravity = num(ph.gravity, 0, 30, 9.81);
    if (!bodies && !scene.weather) notes.push("physics: nothing in the scene has a body, so there is nothing to settle");
    else if (p.settle !== undefined || p.gravity !== undefined) scene.physics = p;
  }

  const wx = checkWeather(r.weather, notes);
  if (wx) scene.weather = wx;

  const look = isObj(r.look) ? r.look : {};
  if (look.motionBlur !== undefined) {
    const m = num(look.motionBlur, 0, 1, 0);
    if (m > 0) scene.look.motionBlur = m;
  }

  // A keyed camera path and a camera move would both be steering the same camera: the keys win, and the move becomes a hold.
  if (scene.move && scene.camera.keys?.some((k) => k.at) && ["orbit", "push", "rise", "truck", "dolly-zoom"].includes(scene.move.kind)) {
    notes.push(`move: the camera has keys of its own, so the ${scene.move.kind} is replaced by a hold`);
    scene.move = { kind: "hold", seconds: scene.move.seconds, fps: scene.move.fps };
  }
  if (scene.move?.kind === "dolly-zoom") {
    if (scene.camera.keys?.some((k) => k.lens !== undefined)) {
      for (const k of scene.camera.keys) delete k.lens;
      scene.camera.keys = scene.camera.keys.filter((k) => k.at || k.to || k.fStop !== undefined);
      if (!scene.camera.keys.length) delete scene.camera.keys;
      notes.push("move: a dolly-zoom works the lens itself, so the camera's lens keys are dropped");
    }
    // The lens may not go outside 8 to 300 mm: that is how far the camera can be pushed in (or pulled back).
    const c = scene.camera;
    const d0 = Math.hypot(c.at[0] - c.to[0], c.at[1] - c.to[1], c.at[2] - c.to[2]);
    const asked = scene.move.amount ?? 3;
    const hi = d0 - Math.max(0.5, (d0 * 8) / c.lens);
    const lo = d0 - (d0 * 300) / c.lens;
    const amount = Math.min(hi, Math.max(lo, asked));
    if (Math.abs(amount - asked) > 1e-6) notes.push(`move: a dolly-zoom of ${asked} m would take the lens past 8 to 300 mm, or the camera into the subject; it is ${Math.round(amount * 100) / 100}`);
    scene.move.amount = Math.round(amount * 1e4) / 1e4;
  }

  // A scene that moves must have a clip to move in, unless it asked for a still by settling.
  if (!scene.move && anyMotion(scene) && !(scene.physics?.settle !== undefined && (bodies || scene.weather))) {
    const last = lastMoment(scene);
    const seconds = last > 0 ? Math.min(CAPS.seconds, Math.max(0.5, last)) : 4;
    scene.move = { kind: "hold", seconds, fps: 24 };
    notes.push(`something in the scene moves and there was no move: the camera holds for ${seconds} seconds (a still would need physics.settle)`);
  }
}

// ------------------------------------------------------------------ the script

/** The frame a moment is at: the first frame is 1, and a key at 0 seconds is on it. */
const frameAt = (t: number, fps: number): number => 1 + Math.round(t * fps);

const EASE_PY = `EASE = {"smooth": ("BEZIER", None), "linear": ("LINEAR", None), "hold": ("CONSTANT", None), "bounce": ("BOUNCE", "EASE_OUT"),
        "elastic": ("ELASTIC", "EASE_OUT"), "back": ("BACK", "EASE_OUT")}

def ease_curves(holder, eases, paths=None):
    """The easing of a key says how it ARRIVES, and Blender keeps a segment's easing on the segment's first key: so each key is given
    the easing of the one after it on the same curve."""
    ad = getattr(holder, "animation_data", None)
    if ad is None or ad.action is None:
        return
    for fc in ad.action.fcurves:
        if paths and fc.data_path not in paths:
            continue
        kp = fc.keyframe_points
        for a, b in zip(kp, kp[1:]):
            kind, easing = EASE[eases.get(int(round(b.co[0])), "smooth")]
            a.interpolation = kind
            if easing:
                a.easing = easing
        fc.update()

def key_obj(id_, rows):
    ob = BY.get(id_)
    if ob is None:
        return
    eases = {}
    for f, at, turn, size, show, ease in rows:
        if at is not None:
            ob.location = at
            ob.keyframe_insert("location", frame=f)
        if turn is not None:
            ob.rotation_euler = tuple(math.radians(a) for a in turn)
            ob.keyframe_insert("rotation_euler", frame=f)
        if size is not None:
            ob.scale = size
            ob.keyframe_insert("scale", frame=f)
        if show is not None:
            ob.hide_render = not show
            ob.keyframe_insert("hide_render", frame=f)
        eases[f] = ease
    ease_curves(ob, eases)

def key_light(i, rows):
    ob = bpy.data.objects.get("light%d" % i)
    if ob is None:
        print("cinema: no light", i, "to key")
        return
    d = ob.data
    eases = {}
    for f, power, colour, ease in rows:
        if power is not None:
            d.energy = power
            d.keyframe_insert("energy", frame=f)
        if colour is not None:
            d.color = colour
            d.keyframe_insert("color", frame=f)
        eases[f] = ease
    ease_curves(d, eases)

def key_cam(rows):
    eases = {}
    for f, at, to, lens, fstop, ease in rows:
        if at is not None:
            CAM.location = at
            CAM.keyframe_insert("location", frame=f)
        if to is not None:
            AIM.location = to
            AIM.keyframe_insert("location", frame=f)
        if lens is not None:
            CAM.data.lens = lens
            CAM.data.keyframe_insert("lens", frame=f)
        if fstop is not None:
            CAM.data.dof.use_dof = True
            CAM.data.dof.aperture_fstop = fstop
            CAM.data.keyframe_insert("dof.aperture_fstop", frame=f)
        eases[f] = ease
    for holder in (CAM, AIM, CAM.data):
        ease_curves(holder, eases)

def along(id_, path, f0, f1, face, base):
    """A path of points, smoothed (Catmull-Rom) and walked by arc length, with a gentle start and stop; one key a frame, so it is the
    same on every Blender. Facing: the +y side leads, and the angle is kept continuous so a turn never spins the long way round."""
    ob = BY.get(id_)
    if ob is None:
        return
    pts = [Vector(p) for p in path]
    last = len(pts) - 1
    def cr(i, u):
        p0 = pts[max(i - 1, 0)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(i + 2, last)]
        return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u)
    table = [(0.0, pts[0])]
    run = 0.0
    for i in range(last):
        for j in range(1, 21):
            q = cr(i, j / 20.0)
            run += (q - table[-1][1]).length
            table.append((run, q))
    total = max(run, 1e-6)
    def where(s):
        s = min(max(s, 0.0), total)
        lo, hi = 0, len(table) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if table[mid][0] <= s:
                lo = mid
            else:
                hi = mid
        a, b = table[lo], table[hi]
        k = 0.0 if b[0] - a[0] < 1e-9 else (s - a[0]) / (b[0] - a[0])
        return a[1].lerp(b[1], k)
    yaw = None
    for f in range(f0, f1 + 1):
        u = (f - f0) / float(max(1, f1 - f0))
        s = u * u * (3.0 - 2.0 * u) * total
        ob.location = where(s)
        ob.keyframe_insert("location", frame=f)
        if face:
            d = where(s + total * 0.02) - where(s - total * 0.02)
            if d.length > 1e-6:
                a = math.atan2(d.y, d.x) - math.pi / 2
                if yaw is not None:
                    a += round((yaw - a) / (2 * math.pi)) * 2 * math.pi
                yaw = a
            if yaw is not None:
                ob.rotation_euler = (base[0], base[1], base[2] + yaw)
                ob.keyframe_insert("rotation_euler", frame=f)
    ad = ob.animation_data
    if ad and ad.action:
        for fc in ad.action.fcurves:
            if fc.data_path in ("location", "rotation_euler") and not (fc.data_path == "rotation_euler" and not face):
                for k in fc.keyframe_points:
                    k.interpolation = "LINEAR"
                fc.update()

def follow(id_):
    """The camera's aim rides on the thing, at the offset it had at the first frame, so camera.to is still where it looks at first."""
    ob = BY.get(id_)
    if ob is None:
        print("cinema: nothing to follow called", id_)
        return
    S.frame_set(1)
    bpy.context.view_layer.update()
    AIM.parent = ob
    AIM.matrix_parent_inverse = ob.matrix_world.inverted()

def shake(amount, speed, fps, dist):
    """A hand-held camera: Noise modifiers on the camera's own location curves. Its Track To turns the little wander of where it
    stands into the little wander of where it points, which is what a held camera does."""
    ad = CAM.animation_data
    if ad is None or ad.action is None or not any(fc.data_path == "location" for fc in ad.action.fcurves):
        CAM.keyframe_insert("location", frame=1)
    for fc in CAM.animation_data.action.fcurves:
        if fc.data_path != "location":
            continue
        m = fc.modifiers.new("NOISE")
        m.scale = max(2.0, fps / (1.5 * speed))
        m.strength = amount * 0.06 * dist
        m.phase = 7.3 * (fc.array_index + 1)
        m.depth = 1
`;

const EASE_LINEAR_HOLDERS: Record<string, string> = { turntable: "SPIN", orbit: "PIVOT", push: "CAM", rise: "CAM", truck: "CAM", "dolly-zoom": "CAM" };

/** The whole of the motion in one block of Python: empty for a scene that moves nothing of its own, so such a scene is the script it was. */
export function motionPy(scene: Scene): string {
  const fps = scene.move?.fps ?? STILL_FPS;
  const out: string[] = [];
  const e = (k: { ease?: Ease }): string => py(k.ease ?? "smooth");
  const frame = (t: number): number => frameAt(t, fps);

  const keyed = walkObjs(scene).filter(({ o }) => o.keys?.length || o.along);
  const camKeys = scene.camera.keys ?? [];
  const lightKeys = scene.lights.map((l, i) => ({ l, i })).filter(({ l }) => l.keys?.length);
  const wanted = keyed.length || camKeys.length || lightKeys.length || scene.camera.follow || scene.camera.shake;

  // The existing moves take their easing from the scene when it says: nothing is written unless it does.
  const ease = scene.move?.ease;
  const holder = scene.move ? EASE_LINEAR_HOLDERS[scene.move.kind] : undefined;
  if (ease && holder) {
    out.push(`if ${holder}.animation_data and ${holder}.animation_data.action:`);
    out.push(`    for _fc in ${holder}.animation_data.action.fcurves:`);
    out.push(`        for _k in _fc.keyframe_points: _k.interpolation = ${py(ease === "linear" ? "LINEAR" : "BEZIER")}`);
  }

  if (wanted) {
    out.push(EASE_PY);
    for (const { o } of keyed) {
      if (o.keys?.length) {
        const rows = o.keys.map((k) => `    (${frame(k.t)}, ${k.at ? v3(k.at) : "None"}, ${k.turn ? v3(k.turn) : "None"}, ${k.size === undefined ? "None" : typeof k.size === "number" ? v3([k.size, k.size, k.size]) : v3(k.size)}, ${k.show === undefined ? "None" : k.show ? "True" : "False"}, ${e(k)}),`);
        out.push(`key_obj(${py(o.id)}, [`, ...rows, "])");
      }
      if (o.along) {
        const a = o.along;
        const base = o.turn ?? [0, 0, 0];
        out.push(`along(${py(o.id)}, [${a.path.map(v3).join(", ")}], ${frame(a.from)}, ${frame(a.to)}, ${a.face ? "True" : "False"}, (${rad(base[0])}, ${rad(base[1])}, ${rad(base[2])}))`);
      }
    }
    if (camKeys.length) {
      const rows = camKeys.map((k) => `    (${frame(k.t)}, ${k.at ? v3(k.at) : "None"}, ${k.to ? v3(k.to) : "None"}, ${k.lens === undefined ? "None" : n(k.lens)}, ${k.fStop === undefined ? "None" : n(k.fStop)}, ${e(k)}),`);
      out.push("key_cam([", ...rows, "])");
    }
    for (const { l, i } of lightKeys) {
      const rows = (l.keys ?? []).map((k) => `    (${frame(k.t)}, ${k.power === undefined ? "None" : n(k.power)}, ${k.colour ? rgb(k.colour).replace(/, 1\.0\)$/, ")") : "None"}, ${e(k)}),`);
      out.push(`key_light(${i}, [`, ...rows, "])");
    }
  }

  const body = bodiesPy(scene);
  if (body) out.push(body);

  if (scene.camera.follow) out.push(`follow(${py(scene.camera.follow)})`);
  if (scene.camera.shake) {
    const c = scene.camera;
    const dist = Math.hypot(c.at[0] - c.to[0], c.at[1] - c.to[1], c.at[2] - c.to[2]);
    out.push(`shake(${n(c.shake!.amount)}, ${n(c.shake!.speed)}, ${scene.move?.fps ?? STILL_FPS}, ${n(dist)})`);
  }
  // A lens or an aim that moves must keep what is in focus in focus: the focus rides on the aim.
  if ((camKeys.length || scene.camera.follow || scene.move?.kind === "dolly-zoom") && scene.camera.blur) {
    out.push(`try:`, `    CAM.data.dof.focus_object = AIM`, `except Exception as e:`, `    print("cinema: focus not on the aim (", e, ")")`);
  }

  if (scene.look.motionBlur) {
    const m = scene.look.motionBlur;
    out.push(`try:`, `    S.render.use_motion_blur = True`, `    S.render.motion_blur_shutter = ${n(m)}`, `except Exception as e:`, `    print("cinema: no motion blur (", e, ")")`);
    out.push(`try:`, `    S.eevee.use_motion_blur = True`, `    S.eevee.motion_blur_shutter = ${n(m)}`, `except Exception:`, `    pass`);
  }

  const wx = weatherPy(scene);
  if (wx) out.push(wx);

  return out.length ? ["", "# ---- things that move", ...out].join("\n") : "";
}

/**
 * The frames worth looking at to judge the motion: the first, two between, the last. A still is one frame (a settled still is taken
 * at its settled frame by the script itself, whatever frame is asked for).
 */
export function lookFrames(scene: Scene): number[] {
  const total = scene.move ? Math.max(1, Math.round(scene.move.seconds * scene.move.fps)) : 1;
  if (total <= 1) return [1];
  const at = (k: number): number => 1 + Math.round(((total - 1) * k) / 3);
  return [...new Set([1, at(1), at(2), total])];
}
