/**
 * THE MODELLER'S SHAPES: what a lathe, an extrusion, a pipe, a blob, a skeleton with flesh, a hand-made mesh and a piece of
 * ground are as DATA, how the checker reads them, and the Python that makes each one (docs/cinema-3d.md 4c).
 *
 *   checkShape(...)    one object's modelled fields, read and clamped, or the object dropped with a note
 *   shapePy(o, size)   the lines that make the shape and leave it as the active object, as the primitives' own add does
 *   textPy(...)        a text's face, weight and thickness
 *   extraModPy(...)    displace, twist, bend, taper, decimate and remesh (cut is in many.ts: it waits for every object)
 *   helpersPy(scene)   the Python helpers these need, written into a script only when the scene uses one
 *
 * Every point is in the object's own space, in metres, BEFORE `size` scales it and `turn` turns it; `at` is where its origin goes.
 * The meshes are made in Python from numbers (from_pydata, bmesh, the evaluated result of a curve or a metaball), which are the
 * same on every Blender, and any build step a Blender lacks is the plain thing and a printed line, never a lost render.
 *
 * Nothing here reads the environment, a store or a model. The numbers that reach Python go through script.ts's own n().
 */
import { n, v3 } from "./script.js";
import { CAPS, type Mod, type Obj, type Scene, type Vec3 } from "./types.js";

export const MODELLED = ["lathe", "extrude", "pipe", "blob", "skin", "mesh", "terrain"] as const;
export const isModelled = (shape: string): boolean => (MODELLED as readonly string[]).includes(shape);

// ------------------------------------------------------------------ reading what a model wrote

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fin = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const x = fin(v);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};
const whole = (v: unknown, lo: number, hi: number, fallback: number): number => Math.round(clamp(v, lo, hi, fallback));

/** [a, b] from whatever came, or null: both must be finite numbers. Held within reach of the middle of the world. */
function pair(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const a = fin(v[0]), b = fin(v[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const r = CAPS.reach;
  return [Math.min(r, Math.max(-r, a)), Math.min(r, Math.max(-r, b))];
}

function triple(v: unknown): Vec3 | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const a = fin(v[0]), b = fin(v[1]), c = fin(v[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
  const r = CAPS.reach;
  const k = (x: number): number => Math.min(r, Math.max(-r, x));
  return [k(a), k(b), k(c)];
}

/** A list of points of one kind: how many it may have, what was dropped. */
function points<T>(raw: unknown, read: (v: unknown) => T | null, max: number, notes: string[], at: string, what: string): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  let bad = 0;
  for (const p of raw.slice(0, max)) {
    const r = read(p);
    if (r) out.push(r); else bad++;
  }
  if (raw.length > max) notes.push(`${at}: ${max} ${what} at most`);
  if (bad) notes.push(`${at}: ${bad} of the ${what} were not numbers and are gone`);
  return out;
}

/**
 * Read the fields a shape needs. Returns false when there is nothing left to make (no profile, no path, no faces) and the object
 * is dropped, with the reason in `notes`. Only the fields of the shape are kept, so a cube with a profile is a cube.
 */
export function checkShape(shape: string, raw: Record<string, unknown>, o: Obj, notes: string[], at: string): boolean {
  switch (shape) {
    case "lathe": {
      const profile = points(raw.profile, (p) => { const q = pair(p); return q ? [Math.max(0, q[0]), q[1]] as [number, number] : null; }, CAPS.profile, notes, at, "profile points");
      if (profile.length < 2) { notes.push(`${at}: a lathe needs a profile of at least 2 [radius, height] points, dropped`); return false; }
      o.profile = profile;
      if (raw.segments !== undefined) { o.segments = whole(raw.segments, 8, CAPS.segments, 48); if (fin(raw.segments) > CAPS.segments) notes.push(`${at}: ${CAPS.segments} segments at most`); }
      if (raw.arc !== undefined) o.arc = clamp(raw.arc, 1, 360, 360);
      return true;
    }
    case "extrude": {
      const outline = points(raw.outline, pair, CAPS.outline, notes, at, "outline points");
      if (outline.length < 3) { notes.push(`${at}: an extrusion needs an outline of at least 3 [x, y] points, dropped`); return false; }
      o.outline = outline;
      if (Array.isArray(raw.holes)) {
        const holes: [number, number][][] = [];
        for (const h of raw.holes.slice(0, CAPS.holes)) {
          const pts = points(h, pair, CAPS.outline, notes, at, "hole points");
          if (pts.length >= 3) holes.push(pts); else notes.push(`${at}: a hole with fewer than 3 points is gone`);
        }
        if (raw.holes.length > CAPS.holes) notes.push(`${at}: ${CAPS.holes} holes at most`);
        if (holes.length) o.holes = holes;
      }
      o.depth = clamp(raw.depth, 0.001, CAPS.reach, 0.1);
      o.curved = raw.curved === true;
      return true;
    }
    case "pipe": {
      const path = points(raw.path, triple, CAPS.path, notes, at, "path points");
      if (path.length < 2) { notes.push(`${at}: a pipe needs a path of at least 2 [x, y, z] points, dropped`); return false; }
      o.path = path;
      o.radius = clamp(raw.radius, 0.001, 5, 0.05);
      if (Array.isArray(raw.radii) && raw.radii.length) {
        const rs = raw.radii.slice(0, path.length).map((r) => clamp(r, 0.001, 5, o.radius!));
        while (rs.length < path.length) rs.push(rs[rs.length - 1]!);
        if (raw.radii.length !== path.length) notes.push(`${at}: radii wants one for each of the ${path.length} path points; the last is held for the rest`);
        o.radii = rs;
      }
      o.curved = raw.curved !== false;
      if (raw.closed === true) o.closed = true;
      o.section = raw.section === "square" || raw.section === "flat" ? raw.section : "round";
      return true;
    }
    case "blob": {
      const balls = points(raw.balls, (b) => {
        if (!isRec(b)) return null;
        const p = triple(b.at), r = fin(b.r ?? b.radius);
        if (!p || !Number.isFinite(r)) return null;
        return { at: p, r: Math.min(CAPS.reach, Math.max(0.001, Math.abs(r))) };
      }, CAPS.balls, notes, at, "balls");
      if (!balls.length) { notes.push(`${at}: a blob needs balls [{ at, r }], dropped`); return false; }
      o.balls = balls;
      return true;
    }
    case "skin": {
      const joints = points(raw.joints, (b) => {
        if (!isRec(b)) return null;
        const p = triple(b.at), r = fin(b.r ?? b.radius);
        if (!p || !Number.isFinite(r)) return null;
        return { at: p, r: Math.min(CAPS.reach, Math.max(0.001, Math.abs(r))) };
      }, CAPS.joints, notes, at, "joints");
      if (joints.length < 2) { notes.push(`${at}: a skin needs at least 2 joints [{ at, r }], dropped`); return false; }
      o.joints = joints;
      const seen = new Set<string>();
      const bones: [number, number][] = [];
      let bad = 0;
      const rawBones = Array.isArray(raw.bones) ? raw.bones : [];
      for (const b of rawBones.slice(0, CAPS.bones)) {
        const i = Array.isArray(b) ? fin(b[0]) : NaN, j = Array.isArray(b) ? fin(b[1]) : NaN;
        if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= joints.length || j >= joints.length || i === j) { bad++; continue; }
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bones.push([i, j]);
      }
      if (rawBones.length > CAPS.bones) notes.push(`${at}: ${CAPS.bones} bones at most`);
      if (bad) notes.push(`${at}: ${bad} bones named a joint that is not there and are gone`);
      if (!rawBones.length) {
        // No bones at all is a skeleton of loose joints; a spine in the order given is the likelier thing meant.
        for (let i = 0; i + 1 < joints.length; i++) bones.push([i, i + 1]);
        notes.push(`${at}: no bones were given, so each joint is joined to the next in order`);
      }
      o.bones = bones;
      return true;
    }
    case "mesh": {
      let fixed = 0;
      const verts = (Array.isArray(raw.verts) ? raw.verts : []).slice(0, CAPS.verts).map((p): Vec3 => {
        const t = triple(p);
        if (!t) fixed++;
        return t ?? [0, 0, 0];
      });
      if (Array.isArray(raw.verts) && raw.verts.length > CAPS.verts) notes.push(`${at}: ${CAPS.verts} vertices at most`);
      if (fixed) notes.push(`${at}: ${fixed} vertices were not numbers and sit at the origin`);
      if (verts.length < 3) { notes.push(`${at}: a mesh needs at least 3 verts, dropped`); return false; }
      const faces: number[][] = [];
      let drop = 0;
      const rawFaces = Array.isArray(raw.faces) ? raw.faces : [];
      for (const f of rawFaces.slice(0, CAPS.faces)) {
        const ok = Array.isArray(f) && f.length >= 3 && f.length <= 8
          && f.every((i) => Number.isInteger(i) && i >= 0 && i < verts.length)
          && new Set(f as number[]).size === f.length;
        if (ok) faces.push(f as number[]); else drop++;
      }
      if (rawFaces.length > CAPS.faces) notes.push(`${at}: ${CAPS.faces} faces at most`);
      if (drop) notes.push(`${at}: ${drop} faces were dropped (3 to 8 different indices into verts, 0 to ${verts.length - 1})`);
      if (!faces.length) { notes.push(`${at}: a mesh with no faces, dropped`); return false; }
      o.verts = verts;
      o.faces = faces;
      if (raw.smooth === true) o.smooth = true;
      return true;
    }
    case "terrain": {
      o.height = clamp(raw.height, 0, 50, 3);
      o.rough = clamp(raw.rough, 0.05, CAPS.reach, 4);
      o.detail = whole(raw.detail, 16, 256, 96);
      o.seed = whole(raw.seed, 0, 2 ** 31 - 1, 1);
      if (raw.flat !== undefined && clamp(raw.flat, 0, 0.95, 0) > 0) o.flat = clamp(raw.flat, 0, 0.95, 0);
      o.kind = raw.kind === "dunes" || raw.kind === "mountains" || raw.kind === "plateau" ? raw.kind : "hills";
      return true;
    }
    case "text": {
      if (raw.font !== undefined) o.font = raw.font === "serif" || raw.font === "mono" ? raw.font : "sans";
      if (raw.bold === true) o.bold = true;
      if (raw.depth !== undefined) o.depth = clamp(raw.depth, 0.001, 5, 0.08);
      return true;
    }
    default:
      return true;
  }
}

// ------------------------------------------------------------------ the modifiers that are not the first seven

/** Read the fields of displace, twist, bend, taper, decimate and remesh. cut is read in many.ts. */
export function checkModExtra(kind: string, raw: Record<string, unknown>, m: Mod, notes: string[], where: string): void {
  switch (kind) {
    case "displace":
      m.strength = clamp(raw.strength, -CAPS.reach, CAPS.reach, 0.1);
      m.scale = clamp(raw.scale, 0.001, CAPS.reach, 0.5);
      m.seed = whole(raw.seed, 0, 2 ** 31 - 1, 1);
      break;
    case "twist":
    case "bend":
      m.angle = clamp(raw.angle, -3600, 3600, kind === "twist" ? 90 : 45);
      m.axis = raw.axis === "x" || raw.axis === "y" ? raw.axis : "z";
      break;
    case "taper":
      m.factor = clamp(raw.factor, -5, 5, 0.5);
      m.axis = raw.axis === "x" || raw.axis === "y" ? raw.axis : "z";
      break;
    case "decimate":
      m.ratio = clamp(raw.ratio, 0.01, 1, 0.5);
      break;
    case "remesh":
      m.size = clamp(raw.size, 0.002, CAPS.reach, 0.05);
      break;
    default:
      void notes; void where;
  }
}

// ------------------------------------------------------------------ the Python

const pts2 = (a: readonly (readonly number[])[]): string => `[${a.map((p) => `(${n(p[0]!)}, ${n(p[1]!)})`).join(", ")}]`;
const pts3 = (a: readonly (readonly number[])[]): string => `[${a.map((p) => v3(p as Vec3)).join(", ")}]`;
const q = (s: string): string => JSON.stringify(s);

/** The lines that make one modelled shape and leave it the active object. `size` is already a vector. */
export function shapePy(o: Obj, size: Vec3): string[] {
  const at = v3(o.at);
  const name = q(o.id);
  switch (o.shape) {
    case "lathe":
      return [`place(bpy.data.objects.new(${name}, lathe_mesh(${name}, ${pts2(o.profile ?? [])}, ${o.segments ?? 48}, ${n(o.arc ?? 360)})), ${at})`];
    case "extrude": {
      const loops = [o.outline ?? [], ...(o.holes ?? [])];
      return [`place(bpy.data.objects.new(${name}, extrude_mesh(${name}, [${loops.map(pts2).join(", ")}], ${n(o.depth ?? 0.1)}, ${o.curved ? "True" : "False"})), ${at})`];
    }
    case "pipe": {
      const radii = o.radii ? `[${o.radii.map(n).join(", ")}]` : "None";
      return [`place(bpy.data.objects.new(${name}, pipe_mesh(${name}, ${pts3(o.path ?? [])}, ${n(o.radius ?? 0.05)}, ${radii}, ${o.curved === false ? "False" : "True"}, ${o.closed ? "True" : "False"}, ${q(o.section ?? "round")})), ${at})`];
    }
    case "blob":
      return [`place(bpy.data.objects.new(${name}, blob_mesh(${name}, [${(o.balls ?? []).map((b) => `(${n(b.at[0])}, ${n(b.at[1])}, ${n(b.at[2])}, ${n(b.r)})`).join(", ")}])), ${at})`];
    case "skin":
      return [`place(bpy.data.objects.new(${name}, skin_mesh(${name}, [${(o.joints ?? []).map((b) => `(${n(b.at[0])}, ${n(b.at[1])}, ${n(b.at[2])}, ${n(b.r)})`).join(", ")}], [${(o.bones ?? []).map((b) => `(${b[0]}, ${b[1]})`).join(", ")}])), ${at})`];
    case "mesh":
      return [`place(bpy.data.objects.new(${name}, mesh_mesh(${name}, ${pts3(o.verts ?? [])}, [${(o.faces ?? []).map((f) => `(${f.join(", ")})`).join(", ")}], ${o.smooth ? "True" : "False"})), ${at})`];
    case "terrain":
      return [`place(bpy.data.objects.new(${name}, terrain_mesh(${name}, ${q(o.kind ?? "hills")}, ${n(o.height ?? 3)}, ${n(o.rough ?? 4)}, ${o.detail ?? 96}, ${o.seed ?? 1}, ${v3(size)}, ${n(o.flat ?? 0)})), ${at})`];
    default:
      return [];
  }
}

/** A text's face, weight and thickness. Nothing is written for a text that asks for none of them (it is the script it always was). */
export function textPy(v: string, o: Obj): string[] {
  if (o.font === undefined && !o.bold && o.depth === undefined) return [];
  const lines: string[] = [];
  if (o.font !== undefined || o.bold) lines.push(`text_face(${v}, ${q(o.font ?? "sans")}, ${o.bold ? "True" : "False"})`);
  if (o.depth !== undefined) {
    lines.push(`${v}.data.extrude = ${n(o.depth / 2)}`);
    lines.push(`${v}.data.bevel_depth = ${n(Math.min(0.004, o.depth / 10))}`);
  }
  return lines;
}

/** The modifiers that are applied by a helper or added with a few numbers. `cut` is not here: it waits for every object (many.ts). */
export function extraModPy(v: string, m: Mod): string {
  const axis = q((m.axis ?? "z").toUpperCase());
  switch (m.kind) {
    case "displace":
      return `displace_mesh(${v}, ${n(m.strength ?? 0.1)}, ${n(m.scale ?? 0.5)}, ${m.seed ?? 1})`;
    case "twist":
      return `deform(${v}, "TWIST", ${n(((m.angle ?? 90) * Math.PI) / 180)}, ${axis})`;
    case "bend":
      return `deform(${v}, "BEND", ${n(((m.angle ?? 45) * Math.PI) / 180)}, ${axis})`;
    case "taper":
      return `deform(${v}, "TAPER", ${n(m.factor ?? 0.5)}, ${axis})`;
    case "decimate":
      return `_m = ${v}.modifiers.new("decimate", "DECIMATE"); _m.ratio = ${n(m.ratio ?? 0.5)}`;
    case "remesh":
      return `remesh_mod(${v}, ${n(m.size ?? 0.05)})`;
    default:
      return "";
  }
}

// ---- the helpers, in pieces, so a scene gets only what it uses

const BASE_PY = `import bmesh
from mathutils import Matrix, noise

def place(ob, at):
    """Link a made object into the scene at \`at\` and make it the one in hand, as the primitives' own add does."""
    S.collection.objects.link(ob)
    ob.location = at
    for _x in list(bpy.context.selected_objects):
        _x.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    return ob

def finish_mesh(me, smooth=True, angle=60.0):
    me.validate()
    me.update()
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        try:
            # Smooth, but a sharp rim or a base edge stays sharp (3.x and 4.0; later builds smooth by angle another way).
            me.use_auto_smooth = True
            me.auto_smooth_angle = math.radians(angle)
        except Exception:
            pass
    return me

def solid_clean(me):
    """Weld what a curve or a conversion left doubled, and turn every face outward: a closed shape a boolean can read."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return me
`;

const ROUND_PY = `def round_smooth(ob):
    """A sphere, cylinder, cone or torus is smooth by default, with an angle limit so a cylinder's cap and a cone's base stay crisp."""
    me = ob.data
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    try:
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(50)
    except Exception:
        # 4.1 and later have no auto smooth on the mesh: the operator that smooths by angle does the same.
        try:
            with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
                bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
        except Exception as e:
            print("cinema: no smoothing by angle (", e, ")")
`

const LATHE_PY = `def lathe_mesh(name, prof, seg, arc):
    """A profile of [radius, height] revolved about z. Points on the axis are one vertex, so nothing is pinched; a part-turn is
    closed at both ends with the profile itself; faces are turned so the outside looks out whichever way the profile was drawn."""
    full = arc >= 359.999
    rings = seg if full else seg + 1
    span = math.radians(min(arc, 360.0))
    area = 0.0
    for k in range(len(prof)):
        r0, z0 = prof[k]
        r1, z1 = prof[(k + 1) % len(prof)]
        area += r0 * z1 - r1 * z0
    flip = area < -1e-12 if abs(area) > 1e-12 else prof[-1][1] < prof[0][1]
    verts = []
    vid = []
    for r, z in prof:
        if r < 1e-9:
            verts.append((0.0, 0.0, z))
            vid.append([len(verts) - 1] * rings)
        else:
            row = []
            for j in range(rings):
                th = span * j / seg
                verts.append((r * math.cos(th), r * math.sin(th), z))
                row.append(len(verts) - 1)
            vid.append(row)
    def tidy(f):
        g = [x for i, x in enumerate(f) if x != f[i - 1]]
        return g if len(g) >= 3 else None
    faces = []
    for j in range(seg):
        j2 = (j + 1) % rings if full else j + 1
        for k in range(len(prof) - 1):
            f = tidy([vid[k][j], vid[k][j2], vid[k + 1][j2], vid[k + 1][j]])
            if f:
                faces.append(f[::-1] if flip else f)
    if not full:
        for j, back in ((0, False), (seg, True)):
            f = tidy([vid[k][j] for k in range(len(prof))])
            if f:
                faces.append(f if (back == flip) else f[::-1])
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    return finish_mesh(me, True, 55.0)
`;

const CURVE_PY = `def curve_to_mesh(cu, name, extra=()):
    """A curve as the mesh Blender evaluates it to (its fill, its extrusion, its bevel and caps), by way of a throwaway object."""
    tmp = bpy.data.objects.new(name + "-tmp", cu)
    S.collection.objects.link(tmp)
    for _x in extra:
        S.collection.objects.link(_x)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for _x in extra:
        S.collection.objects.unlink(_x)
        bpy.data.objects.remove(_x)
    S.collection.objects.unlink(tmp)
    bpy.data.objects.remove(tmp)
    bpy.data.curves.remove(cu)
    me.name = name
    return me
`;

const EXTRUDE_PY = `def extrude_mesh(name, loops, depth, curved):
    """A flat outline (and holes) filled and extruded from z 0 up by depth. A 2D curve is what gets holes right."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = depth / 2.0
    cu.resolution_u = 12
    for idx, pts in enumerate(loops):
        # Each hole runs the other way round to the outline, so the fill treats it as a hole whichever rule a build uses.
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
        if (area < 0) == (idx == 0):
            pts = pts[::-1]
        if curved:
            sp = cu.splines.new("BEZIER")
            sp.bezier_points.add(len(pts) - 1)
            for b, (x, y) in zip(sp.bezier_points, pts):
                b.co = (x, y, 0.0)
                b.handle_left_type = "AUTO"
                b.handle_right_type = "AUTO"
        else:
            sp = cu.splines.new("POLY")
            sp.points.add(len(pts) - 1)
            for p, (x, y) in zip(sp.points, pts):
                p.co = (x, y, 0.0, 1.0)
        sp.use_cyclic_u = True
    me = curve_to_mesh(cu, name)
    me.transform(Matrix.Translation((0.0, 0.0, depth / 2.0)))
    solid_clean(me)
    return finish_mesh(me, True, 35.0)
`;

const PIPE_PY = `def pipe_mesh(name, path, radius, radii, curved, closed, section):
    """A path with a thickness: round, square or a flat ribbon, tapering if there is a radius for each point, capped at the ends."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 12 if curved else 1
    base = max(radii) if radii else radius
    extra = []
    if section == "round":
        cu.bevel_depth = base
        cu.bevel_resolution = 5
    else:
        pc = bpy.data.curves.new(name + "-profile", "CURVE")
        pc.dimensions = "2D"
        ps = pc.splines.new("POLY")
        h = base if section == "square" else base * 0.15
        ps.points.add(3)
        for p, (x, y) in zip(ps.points, ((-base, -h), (base, -h), (base, h), (-base, h))):
            p.co = (x, y, 0.0, 1.0)
        ps.use_cyclic_u = True
        po = bpy.data.objects.new(name + "-profile", pc)
        cu.bevel_mode = "OBJECT"
        cu.bevel_object = po
        extra.append(po)
    cu.use_fill_caps = True
    if curved:
        sp = cu.splines.new("BEZIER")
        sp.bezier_points.add(len(path) - 1)
        for i, (b, p) in enumerate(zip(sp.bezier_points, path)):
            b.co = p
            b.handle_left_type = "AUTO"
            b.handle_right_type = "AUTO"
            b.radius = (radii[i] / base) if radii else 1.0
    else:
        sp = cu.splines.new("POLY")
        sp.points.add(len(path) - 1)
        for i, (b, p) in enumerate(zip(sp.points, path)):
            b.co = (p[0], p[1], p[2], 1.0)
            b.radius = (radii[i] / base) if radii else 1.0
    sp.use_cyclic_u = closed
    me = curve_to_mesh(cu, name, extra)
    solid_clean(me)
    return finish_mesh(me, True, 40.0)
`;

const BLOB_PY = `def blob_mesh(name, balls):
    """Balls fused as metaballs and made a mesh. A ball's r is where its own surface is (Blender's influence radius is wider)."""
    lo = [min(b[i] - b[3] for b in balls) for i in range(3)]
    hi = [max(b[i] + b[3] for b in balls) for i in range(3)]
    longest = max(hi[i] - lo[i] for i in range(3))
    res = min(max(min(b[3] for b in balls) / 5.0, longest / 180.0), longest / 60.0)
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    for x, y, z, r in balls:
        e = mb.elements.new(type="BALL")
        e.co = (x, y, z)
        e.radius = r * 1.74
    # A metaball joins every metaball whose object has the same name before the numbers, so this one's is its own.
    tmp = bpy.data.objects.new("cinblob" + str(len(bpy.data.metaballs)), mb)
    S.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    S.collection.objects.unlink(tmp)
    bpy.data.objects.remove(tmp)
    bpy.data.metaballs.remove(mb)
    me.name = name
    solid_clean(me)
    return finish_mesh(me, True, 80.0)
`;

const SKIN_PY = `def skin_mesh(name, joints, bones):
    """A skeleton given flesh: the Skin modifier with a radius at each joint, one root marked in every connected piece (the
    thickest joint), a joint with no bone left as a blob of its own, then subdivided and applied so it is a plain mesh."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([j[:3] for j in joints], [tuple(b) for b in bones], [])
    ob = bpy.data.objects.new(name + "-skin", me)
    S.collection.objects.link(ob)
    md = ob.modifiers.new("skin", "SKIN")
    for _a in ("use_x_symmetry", "use_y_symmetry", "use_z_symmetry"):
        setattr(md, _a, False)
    md.use_smooth_shade = True
    layer = me.skin_vertices[0].data
    for i, j in enumerate(joints):
        layer[i].radius = (j[3], j[3])
    adj = [[] for _ in joints]
    for a, b in bones:
        adj[a].append(b)
        adj[b].append(a)
    seen = [False] * len(joints)
    for s in range(len(joints)):
        if seen[s]:
            continue
        comp = [s]
        seen[s] = True
        for c in comp:
            for d in adj[c]:
                if not seen[d]:
                    seen[d] = True
                    comp.append(d)
        layer[max(comp, key=lambda k: (joints[k][3], -k))].use_root = True
    sub = ob.modifiers.new("subdivide", "SUBSURF")
    sub.levels = 2
    sub.render_levels = 2
    bpy.context.view_layer.update()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    S.collection.objects.unlink(ob)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    out.name = name
    return finish_mesh(out, True, 80.0)
`;

const MESH_PY = `def mesh_mesh(name, verts, faces, smooth):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    return finish_mesh(me, smooth, 40.0)
`;

const TERRAIN_PY = `def terrain_mesh(name, kind, height, rough, detail, seed, size, flat=0.0):
    """A displaced grid as wide as a plane of the same size (size is its half-width, in metres) and \`height\` metres high, made at its
    real size so the object itself is not scaled and a modifier on it (solidify, bevel) works in metres. Blender's own Perlin noise, offset by the seed, so the same seed is the same ground on every Blender."""
    ox = (seed * 37.719) % 997.0 + 11.3
    oy = (seed * 91.337) % 991.0 + 7.9
    def nz(u, v, o):
        return noise.noise(Vector((u + ox + o * 17.3, v + oy + o * 31.7, 0.37 + o * 1.3)))
    def fbm(u, v, octs):
        tot = 0.0
        amp = 1.0
        norm = 0.0
        f = 1.0
        for o in range(octs):
            tot += amp * nz(u * f, v * f, o)
            norm += amp
            amp *= 0.5
            f *= 2.0
        return tot / norm
    def smooth(a, b, x):
        t = min(1.0, max(0.0, (x - a) / (b - a)))
        return t * t * (3.0 - 2.0 * t)
    n = detail
    raw = []
    for iy in range(n + 1):
        for ix in range(n + 1):
            u = (-1.0 + 2.0 * ix / n) * size[0] / rough
            v = (-1.0 + 2.0 * iy / n) * size[1] / rough
            if kind == "dunes":
                s = u * 1.5 + 0.9 * fbm(u * 0.6, v * 0.6, 2) * 2.0 + 0.2 * v
                h = (1.0 - abs(math.sin(s))) ** 1.4 * (0.65 + 0.35 * fbm(u * 0.5, v * 0.5, 2))
            elif kind == "mountains":
                # Ridged multifractal: sharp crests where the noise crosses zero, the finer ranges only on the ridges already
                # there, and a broad swell so the peaks gather in ranges instead of crumpling the whole sheet.
                h = 0.0
                amp = 1.0
                f = 1.0
                w = 1.0
                for o in range(5):
                    sig = (1.0 - abs(nz(u * f, v * f, o))) ** 3
                    sig *= w
                    w = min(1.0, max(0.0, sig * 2.0))
                    h += sig * amp
                    amp *= 0.45
                    f *= 2.1
                h *= 0.25 + 0.75 * smooth(-0.35, 0.45, fbm(u * 0.4, v * 0.4, 2))
            elif kind == "plateau":
                q = (0.5 + 0.5 * fbm(u, v, 4) * 1.6) * 3.0
                fl = math.floor(q)
                h = (fl + smooth(0.35, 0.65, q - fl)) / 3.0
            else:
                h = 0.5 + 0.5 * fbm(u, v, 4) * 1.6
            raw.append(h)
    lo = min(raw)
    span = max(raw) - lo
    if span > 1e-9 and flat > 0.0:
        # A floor: everything under the lowest \`flat\` of the height lies down into a plain within 3% of the height, and the land
        # above it rises out of that smoothly, so there is flat ground to build on and a level for a lake.
        raw = [0.03 * min((h - lo) / span / flat, 1.0) + 0.97 * (max(0.0, ((h - lo) / span - flat) / (1.0 - flat)) ** 1.4) for h in raw]
        lo = min(raw)
        span = max(raw) - lo
    verts = []
    k = 0
    for iy in range(n + 1):
        for ix in range(n + 1):
            hz = (raw[k] - lo) / span if span > 1e-9 else 0.0
            verts.append((size[0] * (-1.0 + 2.0 * ix / n), size[1] * (-1.0 + 2.0 * iy / n), hz * height))
            k += 1
    faces = []
    for iy in range(n):
        for ix in range(n):
            a = iy * (n + 1) + ix
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    return finish_mesh(me, True, 80.0)
`;

const TEXT_PY = `def text_face(ob, kind, bold):
    """A face for a text: DejaVu where this machine has it (the server image installs it), Blender's own where it does not."""
    stem = {"sans": "DejaVuSans", "serif": "DejaVuSerif", "mono": "DejaVuSansMono"}.get(kind, "DejaVuSans") + ("-Bold" if bold else "")
    for d in ("/usr/share/fonts/truetype/dejavu/", "/usr/share/fonts/dejavu/", "/usr/share/fonts/TTF/", "/Library/Fonts/"):
        p = d + stem + ".ttf"
        if os.path.exists(p):
            try:
                ob.data.font = bpy.data.fonts.load(p)
                return
            except Exception as e:
                print("cinema: font not read (", e, ")")
    print("cinema: no font", stem, "(Blender's own is used)")
    if bold:
        ob.data.bevel_depth = max(ob.data.bevel_depth, 0.012)
`;

const DISPLACE_PY = `def displace_mesh(ob, strength, scale, seed):
    """Roughen a surface: its own modifiers so far are applied, then each vertex goes out or in along its normal by Blender's Perlin
    noise (the seed moves where in the noise it looks). Done in numbers, not as a modifier, so every copy is the same rock and
    moving it never re-rolls it."""
    if ob.type != "MESH":
        print("cinema: displace needs a mesh,", ob.name, "is not one")
        return
    if len(ob.modifiers):
        bpy.context.view_layer.update()
        old = ob.data
        ob.data = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        ob.modifiers.clear()
        if old.users == 0:
            bpy.data.meshes.remove(old)
    me = ob.data
    ox = (seed * 53.137) % 977.0 + 3.1
    oy = (seed * 17.771) % 983.0 + 5.7
    oz = (seed * 29.419) % 971.0 + 9.3
    me.calc_normals() if hasattr(me, "calc_normals") else None
    out = []
    for v in me.vertices:
        p = Vector((v.co.x / scale + ox, v.co.y / scale + oy, v.co.z / scale + oz))
        d = 0.6 * noise.noise(p) + 0.3 * noise.noise(p * 2.1 + Vector((5.2, 1.3, 9.7))) + 0.1 * noise.noise(p * 4.3 + Vector((1.7, 8.1, 3.3)))
        out.append(v.co + v.normal * (d * strength))
    for v, c in zip(me.vertices, out):
        v.co = c
    me.update()
`;

const DEFORM_PY = `def deform(ob, method, amount, axis):
    """Twist, bend or taper. A deform moves vertices, so a shape with few of them (a cube, a plain cylinder) is first cut finer, with
    a subdivision that does not round anything, or there would be nothing between the ends to turn."""
    if ob.type == "MESH" and not any(x.type == "SUBSURF" for x in ob.modifiers):
        k = 0
        nv = max(1, len(ob.data.vertices))
        while nv * 4 ** k < 4000 and k < 4:
            k += 1
        if k:
            f = ob.modifiers.new("fine", "SUBSURF")
            f.subdivision_type = "SIMPLE"
            f.levels = k
            f.render_levels = k
    m = ob.modifiers.new(method.lower(), "SIMPLE_DEFORM")
    m.deform_method = method
    m.deform_axis = axis
    if method == "TAPER":
        m.factor = amount
    else:
        m.angle = amount
`;

const REMESH_PY = `def remesh_mod(ob, size):
    """A voxel remesh, never finer than 300 cells along the longest side, so a small size on a big thing cannot swallow the machine."""
    ext = max(max(c[i] for c in ob.bound_box) - min(c[i] for c in ob.bound_box) for i in range(3)) if ob.type == "MESH" else 0.0
    m = ob.modifiers.new("remesh", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = max(size, ext / 300.0)
`;

/** The helper Python a scene needs: nothing for a scene of the old shapes, so those scripts are the scripts they were. */
export function helpersPy(scene: Scene): string {
  const shapes = new Set<string>();
  const mods = new Set<string>();
  const walk = (o: Obj): void => {
    shapes.add(o.shape);
    for (const m of o.mods ?? []) mods.add(m.kind);
    for (const p of o.parts ?? []) walk(p);
    if (o.shape === "text" && (o.font !== undefined || o.bold || o.depth !== undefined)) shapes.add("text-face");
  };
  scene.objects.forEach(walk);
  const out: string[] = [];
  if (["sphere", "cylinder", "cone", "torus"].some((k) => shapes.has(k))) out.push(ROUND_PY);
  const modelled = [...shapes].some(isModelled);
  if (modelled) out.push(BASE_PY);
  if (shapes.has("lathe")) out.push(LATHE_PY);
  if (shapes.has("extrude") || shapes.has("pipe")) out.push(CURVE_PY);
  if (shapes.has("extrude")) out.push(EXTRUDE_PY);
  if (shapes.has("pipe")) out.push(PIPE_PY);
  if (shapes.has("blob")) out.push(BLOB_PY);
  if (shapes.has("skin")) out.push(SKIN_PY);
  if (shapes.has("mesh")) out.push(MESH_PY);
  if (shapes.has("terrain")) out.push(TERRAIN_PY);
  if (shapes.has("text-face")) out.push(TEXT_PY);
  if (mods.has("displace")) out.push(`from mathutils import noise\n\n${DISPLACE_PY}`);
  if (mods.has("twist") || mods.has("bend") || mods.has("taper")) out.push(DEFORM_PY);
  if (mods.has("remesh")) out.push(REMESH_PY);
  return out.join("\n");
}
