/**
 * MANY FROM ONE, CUTS, AND STANDING ON THE GROUND (docs/cinema-3d.md 4c). Four things that need every object to exist first, so they
 * are a pass after the objects are made rather than a line in each one:
 *
 *   cut      a boolean with another object, made earlier or later, applied to the shape and the cutter taken out of the picture
 *   sit      moved straight up or down so its lowest point is at its `at` height (modifiers and parts counted)
 *   repeat   copy i placed at formulas over i, n and t (formula.ts): the formulas stay in the scene, the script gets the numbers
 *   scatter  copies strewn over another object's surface, chosen by area, as linked duplicates
 *
 * The copies are linked duplicates (one mesh, many objects), each named `<id>.<i>` with its parts copied under it, entered in
 * BY by that name and in COPIES[id]. COPIES holds the copies that were MADE: the object itself is copy 0 of a repeat, and the first
 * of a scatter (it is moved onto the first spot), so `[BY[id]] + COPIES.get(id, [])` is all of them.
 *
 * Caps are clamps with a note (types.ts CAPS): 1000 copies per repeat, 3000 per scatter, 6000 copies in a scene, a copy's parts
 * counted. The same scene writes the same script: the formulas are worked out here, in TypeScript, never in Python.
 */
import { evalFormula, parseFormula, varsFor, type Node } from "./formula.js";
import { n, py, rad } from "./script.js";
import { CAPS, type Formula, type Mod, type Obj, type Repeat, type Scatter, type Scene } from "./types.js";

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fin = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const x = fin(v);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};
const idOf = (v: unknown): string =>
  typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, CAPS.name) : "";

// ------------------------------------------------------------------ reading a repeat

/** A formula that parses, as a tree, or why not. A bare number is a formula too. */
function compile(f: unknown): { tree: Node; keep: Formula } | string {
  if (typeof f === "number") return Number.isFinite(f) ? { tree: { t: "num", v: f }, keep: f } : "not a finite number";
  if (typeof f !== "string") return "not a number or a formula";
  const r = parseFormula(f);
  return r.ok ? { tree: r.tree, keep: f.trim() } : r.why;
}

/** Three formulas (a number or a string each), or why not. */
function three(raw: unknown, what: string): { keep: [Formula, Formula, Formula]; trees: [Node, Node, Node] } | string {
  if (!Array.isArray(raw) || raw.length < 3) return `${what} wants three values`;
  const keep: Formula[] = [];
  const trees: Node[] = [];
  for (let k = 0; k < 3; k++) {
    const c = compile(raw[k]);
    if (typeof c === "string") return `${what}[${k}]: ${c}`;
    keep.push(c.keep);
    trees.push(c.tree);
  }
  return { keep: keep as [Formula, Formula, Formula], trees: trees as [Node, Node, Node] };
}

/**
 * Read `repeat`, `scatter` and `sit` from a raw object. A repeat whose formula cannot be read, or gives anything but a finite number
 * for some copy, is dropped whole with a note: half a staircase in the wrong places is worse than one step and an explanation.
 */
export function checkMany(raw: Record<string, unknown>, o: Obj, notes: string[], at: string): void {
  if (raw.sit === true) o.sit = true;
  const stand = idOf(raw.on);
  if (stand) o.on = stand;

  if (raw.repeat !== undefined && raw.repeat !== null) {
    const r = raw.repeat;
    if (!isRec(r)) notes.push(`${at}.repeat: not a { count, at, turn, size }, dropped`);
    else {
      const asked = clamp(r.count, 0, 1e9, 0);
      const count = Math.round(Math.min(CAPS.repeat, asked));
      if (asked > CAPS.repeat) notes.push(`${at}.repeat: ${CAPS.repeat} copies at most`);
      const rep: Repeat = { count };
      let why = "";
      const trees: Record<string, Node[]> = {};
      if (count < 2) why = "count wants 2 or more";
      for (const key of ["at", "turn"] as const) {
        if (why || r[key] === undefined) continue;
        const t = three(r[key], key);
        if (typeof t === "string") why = t; else { rep[key] = t.keep; trees[key] = t.trees; }
      }
      if (!why && r.size !== undefined) {
        if (Array.isArray(r.size)) {
          const t = three(r.size, "size");
          if (typeof t === "string") why = t; else { rep.size = t.keep; trees.size = t.trees; }
        } else {
          const c = compile(r.size);
          if (typeof c === "string") why = `size: ${c}`; else { rep.size = c.keep; trees.size = [c.tree]; }
        }
      }
      if (!why) why = trying(trees, count);
      if (why) notes.push(`${at}.repeat: ${why}, dropped`);
      else o.repeat = rep;
    }
  }

  if (raw.scatter !== undefined && raw.scatter !== null) {
    const s = raw.scatter;
    const on = isRec(s) ? idOf(s.on) : "";
    if (!isRec(s) || !on) notes.push(`${at}.scatter: it needs "on", the id of the surface, dropped`);
    else if (o.repeat) notes.push(`${at}: an object repeats or scatters, not both; the repeat is used`);
    else {
      const asked = clamp(s.count, 1, 1e9, 10);
      if (asked > CAPS.scatter) notes.push(`${at}.scatter: ${CAPS.scatter} copies at most`);
      const sc: Scatter = { on, count: Math.round(Math.min(CAPS.scatter, asked)), seed: Math.round(clamp(s.seed, 0, 2 ** 31 - 1, 1)) };
      if (Array.isArray(s.size) && s.size.length >= 2) {
        const a = clamp(s.size[0], 0.01, 100, 1), b = clamp(s.size[1], 0.01, 100, 1);
        sc.size = a <= b ? [a, b] : [b, a];
      }
      if (s.spin === false) sc.spin = false;
      if (s.tilt !== undefined) sc.tilt = clamp(s.tilt, 0, 90, 0);
      if (s.upright === true) sc.upright = true;
      if (isRec(s.keep)) {
        const keep: NonNullable<Scatter["keep"]> = {};
        if (Number.isFinite(fin(s.keep.above))) keep.above = clamp(s.keep.above, -CAPS.reach, CAPS.reach, 0);
        if (Number.isFinite(fin(s.keep.below))) keep.below = clamp(s.keep.below, -CAPS.reach, CAPS.reach, 0);
        if (Number.isFinite(fin(s.keep.slope))) keep.slope = clamp(s.keep.slope, 0, 90, 90);
        if (Object.keys(keep).length) sc.keep = keep;
      }
      o.scatter = sc;
    }
  }
}

/** Worked out for every copy, here, so a formula that gives no number is found when the scene is checked. "" when all is well. */
function trying(trees: Record<string, Node[]>, count: number): string {
  for (let i = 1; i < count; i++) {
    for (const [key, ts] of Object.entries(trees)) {
      for (let k = 0; k < ts.length; k++) {
        if (!Number.isFinite(evalFormula(ts[k]!, varsFor(i, count), 1))) return `${key}${ts.length > 1 ? `[${k}]` : ""} is not a number at copy ${i}`;
      }
    }
  }
  return "";
}

// ------------------------------------------------------------------ what only the whole scene can say

/** An object and all its parts, parents first. */
function walk(objs: Obj[], f: (o: Obj, parent: Obj | null) => void, parent: Obj | null = null): void {
  for (const o of objs) { f(o, parent); walk(o.parts ?? [], f, o); }
}

/**
 * After every object is read: a cut must name another object that exists, a scatter a surface that exists, and the copies must fit
 * the scene's budget (a copy's parts counted, the deepest first so a staircase of repeated rails is counted once).
 */
export function settle(objects: Obj[], notes: string[]): void {
  const ids = new Set<string>();
  walk(objects, (o) => ids.add(o.id));
  walk(objects, (o) => {
    if (o.mods) {
      o.mods = o.mods.filter((m) => {
        if (m.kind !== "cut") return true;
        if (!m.with || !ids.has(m.with) || m.with === o.id) {
          notes.push(`${o.id}: a cut with ${m.with ? m.with : "nothing"} has nothing to cut with (no such other object), dropped`);
          return false;
        }
        return true;
      });
      if (!o.mods.length) delete o.mods;
    }
    if (o.on && (!ids.has(o.on) || o.on === o.id)) {
      notes.push(`${o.id}: it stands on ${o.on}, which is not another object, dropped`);
      delete o.on;
    }
    if (o.scatter && (!ids.has(o.scatter.on) || o.scatter.on === o.id)) {
      notes.push(`${o.id}: it is scattered on ${o.scatter.on}, which is not another object, dropped`);
      delete o.scatter;
    }
  });

  // Copies, counted. `built(o)` is how many objects o and its parts come to once their own repeats are counted.
  let left = CAPS.copies;
  const built = (o: Obj): number => {
    const own = 1 + (o.parts ?? []).reduce((a, p) => a + built(p), 0);
    const k = o.repeat ? o.repeat.count : o.scatter ? o.scatter.count : 1;
    if (k <= 1) return own;
    const extra = Math.min(k - 1, Math.floor(left / own));
    if (extra < k - 1) {
      notes.push(`${o.id}: ${CAPS.copies} copies in a scene at most (parts counted); it gets ${extra + 1}`);
      if (o.repeat) o.repeat.count = extra + 1; else if (o.scatter) o.scatter.count = extra + 1;
    }
    left -= extra * own;
    if (extra === 0) { delete o.repeat; delete o.scatter; }
    return own * (extra + 1);
  };
  for (const o of objects) built(o);
}

// ------------------------------------------------------------------ the Python

const SIT_PY = `def lowest(ob, dg=None):
    """The lowest world z of an object and everything parented under it, its modifiers counted."""
    dg = dg or bpy.context.evaluated_depsgraph_get()
    z = None
    for o in [ob] + list(ob.children_recursive):
        if o.type not in ("MESH", "CURVE", "FONT", "META", "SURFACE"):
            continue
        ev = o.evaluated_get(dg)
        for c in ev.bound_box:
            w = (ev.matrix_world @ Vector(c)).z
            if z is None or w < z:
                z = w
    return z

def sit_many(pairs):
    """Move each object straight up or down so the lowest point of it and its parts is at its z. Worked out for all of them from one
    evaluation of the scene, then moved, so a thousand copies cost one update and not a thousand."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    moves = []
    for ob, z in pairs:
        lo = lowest(ob, dg)
        if lo is None:
            print("cinema: nothing to sit,", ob.name, "has no shape")
        else:
            moves.append((ob, z - lo))
    for ob, dz in moves:
        m = ob.matrix_world.copy()
        m.translation.z += dz
        ob.matrix_world = m
`

const SIT_COPIES_PY = `from mathutils import Matrix

def world_of(ob):
    """An object's world matrix from its own numbers and its parents', with no scene evaluation (so none for a thousand new copies)."""
    if ob.parent is None:
        return ob.matrix_basis.copy()
    return world_of(ob.parent) @ ob.matrix_parent_inverse @ ob.matrix_basis

def bbox_of(ob):
    """The evaluated local corners of an object and its parts, by the data they share: what a copy of it will have too."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    for o in [ob] + list(ob.children_recursive):
        if o.type in ("MESH", "CURVE", "FONT", "META", "SURFACE") and o.data.name not in out:
            out[o.data.name] = [Vector(c) for c in o.evaluated_get(dg).bound_box]
    return out

def sit_copies(pairs, bb):
    """Sit each copy (a root made by dup_tree) from the corners of the shape it copies, so no copy is evaluated to find its base."""
    for ob, z in pairs:
        lo = None
        for o in [ob] + list(ob.children_recursive):
            if o.type not in ("MESH", "CURVE", "FONT", "META", "SURFACE") or o.data.name not in bb:
                continue
            w = world_of(o)
            for c in bb[o.data.name]:
                h = (w @ c).z
                if lo is None or h < lo:
                    lo = h
        if lo is None:
            continue
        base = world_of(ob.parent) @ ob.matrix_parent_inverse if ob.parent else Matrix.Identity(4)
        ob.location += base.to_3x3().inverted_safe() @ Vector((0.0, 0.0, z - lo))
`

const DROP_PY = `def corners_of(ob, bb=None, dg=None):
    """World corners of the boxes of an object and its parts: evaluated, or, for a copy, from the corners of what it copies."""
    out = []
    for o in [ob] + list(ob.children_recursive):
        if o.type not in ("MESH", "CURVE", "FONT", "META", "SURFACE"):
            continue
        if bb is None:
            ev = o.evaluated_get(dg)
            m = ev.matrix_world
            cs = [Vector(c) for c in ev.bound_box]
        elif o.data.name in bb:
            m = world_of(o)
            cs = bb[o.data.name]
        else:
            continue
        out += [m @ c for c in cs]
    return out

def drop_prep():
    bpy.context.view_layer.update()
    return bpy.context.evaluated_depsgraph_get()

def drop_on(ob, surf, dg, bb=None):
    """Stand ob on another object: rays straight down onto its evaluated mesh over the footprint of ob (a grid of 5 by 5), the highest
    hit is the ground, and ob is moved straight up or down until its lowest point is on it. No hit: it stays where it was."""
    cs = corners_of(ob, bb, dg)
    sc = corners_of(surf, None, dg)
    if not cs or not sc:
        print("cinema: nothing to stand,", ob.name, "has no shape")
        return
    x0, x1 = min(c.x for c in cs), max(c.x for c in cs)
    y0, y1 = min(c.y for c in cs), max(c.y for c in cs)
    top = max(c.z for c in sc) + 1.0
    mw = surf.matrix_world
    inv = mw.inverted()
    down = (inv.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()
    best = None
    for i in range(5):
        for j in range(5):
            p = inv @ Vector((x0 + (x1 - x0) * i / 4.0, y0 + (y1 - y0) * j / 4.0, top))
            ok, loc, nrm, idx = surf.ray_cast(p, down, depsgraph=dg)
            if ok:
                z = (mw @ loc).z
                if best is None or z > best:
                    best = z
    if best is None:
        print("cinema: nothing under", ob.name, "on", surf.name, "(it stays where it was)")
        return
    dz = best - min(c.z for c in cs)
    if bb is None:
        m = ob.matrix_world.copy()
        m.translation.z += dz
        ob.matrix_world = m
    else:
        base = world_of(ob.parent) @ ob.matrix_parent_inverse if ob.parent else Matrix.Identity(4)
        ob.location += base.to_3x3().inverted_safe() @ Vector((0.0, 0.0, dz))
`

const DUP_PY = `def dup_tree(src, i, parent=None):
    """A linked duplicate of src (one mesh, shared) and of every part under it, named <name>.<i>. A copy is parented the way its
    original is, with the same parent inverse, so it follows wherever its root is put, rigidly, whatever that root's size or turn."""
    c = src.copy()
    c.name = src.name + "." + str(i)
    S.collection.objects.link(c)
    c.parent = src.parent if parent is None else parent
    c.matrix_parent_inverse = src.matrix_parent_inverse.copy()
    for ch in list(src.children):
        dup_tree(ch, i, c)
    ALL.append(c)
    BY[c.name] = c
    COPIES.setdefault(src.name, []).append(c)
    return c
`;

const CUT_PY = `def cut_pass(cuts):
    """Every boolean, once every object exists. Each is applied to the shape's own mesh before its other modifiers, and a cutter that
    took something away (difference, intersect) leaves the picture and the export, with the parts under it."""
    bpy.context.view_layer.update()
    gone = []
    live = set()
    shaped = set()
    for tid, cid, how in cuts:
        t = BY.get(tid)
        c = BY.get(cid)
        if t is None or c is None or t.type != "MESH" or c.type != "MESH":
            print("cinema: cut skipped,", tid, "and", cid, "must both be meshes")
            continue
        if t.data.users > 1:
            t.data = t.data.copy()
        m = t.modifiers.new("cut", "BOOLEAN")
        m.operation = {"difference": "DIFFERENCE", "union": "UNION", "intersect": "INTERSECT"}[how]
        m.object = c
        try:
            m.solver = "EXACT"
        except Exception:
            pass
        try:
            with bpy.context.temp_override(object=t, active_object=t):
                bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
                bpy.ops.object.modifier_apply(modifier=m.name)
            if how != "union":
                gone.append(c)
            shaped.add(t)
        except Exception as e:
            # Still a live boolean, so the render is right; the cutter is only hidden, since the boolean reads it.
            print("cinema: cut left live (", e, ")")
            c.hide_render = True
            c.hide_viewport = True
            live.add(c)
    doomed = []
    for c in gone:
        if c in live:
            continue
        tree = [c] + list(c.children_recursive)
        # A cutter that is a part of the shape it cut goes with its own parts; one that the shape hangs from must not take the shape.
        keep = set()
        for t in shaped:
            if t in tree:
                keep.add(t)
                keep.update(t.children_recursive)
        for x in tree:
            if x not in keep and x not in doomed:
                doomed.append(x)
    names = [x.name for x in doomed]
    ALL[:] = [x for x in ALL if x not in doomed]
    for nm in names:
        BY.pop(nm, None)
    for x in doomed:
        bpy.data.objects.remove(x, do_unlink=True)
`;

const SCATTER_PY = `import random, bisect
from mathutils import Matrix

def scatter(src, surf, count, seed, smin, smax, spin, tilt, upright, above, below, slope):
    """Copies of src over the surface of another object: spots chosen by AREA over its evaluated triangles with random.Random(seed),
    so the same seed is the same strew. src itself is moved onto the first spot and the rest are linked duplicates. A spot is
    kept only inside the height range and not steeper than \`slope\`; every random number is drawn whether the spot is kept or
    not, so tightening a limit does not reshuffle the others."""
    rng = random.Random(seed)
    bpy.context.view_layer.update()
    ev = surf.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    me.calc_loop_triangles()
    mw = ev.matrix_world
    nm = mw.to_3x3().inverted_safe().transposed()
    tris = []
    cum = []
    tot = 0.0
    for lt in me.loop_triangles:
        a, b, c = (mw @ me.vertices[i].co for i in lt.vertices)
        ar = (b - a).cross(c - a).length * 0.5
        if ar <= 1e-12:
            continue
        tot += ar
        tris.append((a, b, c, (nm @ Vector(lt.normal)).normalized()))
        cum.append(tot)
    ev.to_mesh_clear()
    if not tris:
        print("cinema: nothing to scatter on,", surf.name, "has no surface")
        return
    pts = []
    tries = 0
    while len(pts) < count and tries < count * 40:
        tries += 1
        a, b, c, nr = tris[min(bisect.bisect_left(cum, rng.random() * tot), len(tris) - 1)]
        u = rng.random()
        v = rng.random()
        if u + v > 1.0:
            u = 1.0 - u
            v = 1.0 - v
        p = a + (b - a) * u + (c - a) * v
        s = rng.uniform(smin, smax)
        sp = rng.uniform(0.0, math.tau) if spin else 0.0
        tl = rng.uniform(0.0, tilt)
        ta = rng.uniform(0.0, math.tau)
        if above is not None and p.z < above:
            continue
        if below is not None and p.z > below:
            continue
        if slope is not None and nr.z < math.cos(slope):
            continue
        pts.append((p, nr, s, sp, tl, ta))
    if len(pts) < count:
        print("cinema: scatter found room for", len(pts), "of", count, "on", surf.name)
    if not pts:
        return
    own = src.rotation_euler.to_matrix().to_4x4()
    size = Vector((src.scale.x, src.scale.y, src.scale.z, 1.0))
    # Copies are made from the object as it stands, then it is moved onto the first spot.
    objs = [src] + [dup_tree(src, i) for i in range(1, len(pts))]
    bpy.context.view_layer.update()
    for ob, (p, nr, s, sp, tl, ta) in zip(objs, pts):
        up = Vector((0.0, 0.0, 1.0)) if upright else nr
        r = up.to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Rotation(sp, 4, "Z")
        if tl > 0.0:
            r = r @ Matrix.Rotation(tl, 4, Vector((math.cos(ta), math.sin(ta), 0.0)))
        k = Vector((size.x * s, size.y * s, size.z * s, 1.0))
        ob.matrix_world = Matrix.Translation(p) @ r @ own @ Matrix.Diagonal(k)
`;

/** Python for the cut, sit, repeat and scatter passes: nothing at all for a scene that has none of them. */
export function manyPy(scene: Scene): string[] {
  const cuts: [string, Mod][] = [];
  const sits: Obj[] = [];
  const repeats: Obj[] = [];
  const scatters: Obj[] = [];
  const stands: Obj[] = [];
  walk(scene.objects, (o) => {
    if (o.on) stands.push(o);
    for (const m of o.mods ?? []) if (m.kind === "cut" && m.with) cuts.push([o.id, m]);
    if (o.sit && !o.on) sits.push(o);
    if (o.repeat) repeats.push(o);
    if (o.scatter) scatters.push(o);
  });
  if (!cuts.length && !sits.length && !repeats.length && !scatters.length && !stands.length) return [];

  const out: string[] = ["", "# ---- cuts, standing on the ground, many from one"];
  const seed = scene.seed ?? 1;
  const needSit = sits.length > 0;
  if (needSit) out.push(SIT_PY);
  if (repeats.some((o) => o.sit || o.on) || stands.length) out.push(SIT_COPIES_PY);
  if (stands.length) out.push(DROP_PY);
  if (repeats.length || scatters.length) out.push(DUP_PY);
  if (cuts.length) out.push(CUT_PY);
  if (scatters.length) out.push(SCATTER_PY);

  if (cuts.length) {
    out.push(`cut_pass([${cuts.map(([id, m]) => `(${py(id)}, ${py(m.with ?? "")}, ${py(m.how ?? "difference")})`).join(", ")}])`);
  }
  // One at a time, parents first: a part's lowest point is only known once what it hangs from has settled.
  if (sits.length) out.push(`for _id, _z in [${sits.map((o) => `(${py(o.id)}, ${n(o.at[2])})`).join(", ")}]:`, `    sit_many([(BY[_id], _z)])`);

  // Standing on a surface: after the cuts and the sits, before any copies. A thing that stands on a thing that stands on the
  // ground comes after it.
  if (stands.length) {
    const depth = (o: Obj, seen = 0): number => {
      const t = stands.find((x) => x.id === o.on);
      return t && seen < 8 ? 1 + depth(t, seen + 1) : 0;
    };
    const ordered = stands.map((o, i) => ({ o, i, d: depth(o) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.o);
    out.push(`for _id, _on in [${ordered.map((o) => `(${py(o.id)}, ${py(o.on ?? "")})`).join(", ")}]:`, `    drop_on(BY[_id], BY[_on], drop_prep())`);
  }

  // The deepest repeat first, so a repeated thing inside a repeated thing is copied whole with its parent.
  for (const o of [...repeats].reverse()) {
    const r = o.repeat!;
    const size3 = typeof o.size === "number" ? [o.size, o.size, o.size] : o.size;
    const rows: string[] = [];
    const one = (f: Formula | undefined, fallback: number, i: number, lo: number, hi: number): number => {
      if (f === undefined) return fallback;
      const p = parseFormula(String(f));
      const v = p.ok ? evalFormula(p.tree, varsFor(i, r.count), seed) : NaN;
      return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
    };
    for (let i = 1; i < r.count; i++) {
      const pos = [0, 1, 2].map((k) => one(r.at?.[k], o.at[k]!, i, -CAPS.reach, CAPS.reach));
      const turn = [0, 1, 2].map((k) => one(r.turn?.[k], o.turn?.[k] ?? 0, i, -1e6, 1e6));
      const sz = [0, 1, 2].map((k) => one(Array.isArray(r.size) ? r.size[k] : r.size, size3[k]!, i, 0.001, CAPS.reach));
      rows.push(`(${pos.map(n).join(", ")}, ${turn.map(rad).join(", ")}, ${sz.map(n).join(", ")})`);
    }
    if (o.sit || o.on) out.push(`_sit = []`, `_bb = bbox_of(BY[${py(o.id)}])`);
    if (o.on) out.push(`_dg = drop_prep()`);
    out.push(`for _i, _r in enumerate([${rows.join(", ")}], 1):`);
    out.push(`    _c = dup_tree(BY[${py(o.id)}], _i)`);
    out.push(`    _c.location = _r[0:3]`);
    out.push(`    _c.rotation_euler = _r[3:6]`);
    out.push(`    _c.scale = _r[6:9]`);
    if (o.on) out.push(`    _sit.append(_c)`, `for _c in _sit:`, `    drop_on(_c, BY[${py(o.on)}], _dg, _bb)`);
    else if (o.sit) out.push(`    _sit.append((_c, _r[2]))`, `sit_copies(_sit, _bb)`);
  }

  for (const o of scatters) {
    const s = o.scatter!;
    const k = s.keep ?? {};
    const num = (v: number | undefined): string => (v === undefined ? "None" : n(v));
    out.push(`scatter(BY[${py(o.id)}], BY[${py(s.on)}], ${s.count}, ${s.seed}, ${n(s.size?.[0] ?? 1)}, ${n(s.size?.[1] ?? 1)}, ${s.spin === false ? "False" : "True"}, ${rad(s.tilt ?? 0)}, ${s.upright ? "True" : "False"}, ${num(k.above)}, ${num(k.below)}, ${k.slope === undefined ? "None" : rad(k.slope)})`);
  }
  return out;
}
