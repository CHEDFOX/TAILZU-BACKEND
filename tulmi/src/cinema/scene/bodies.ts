/**
 * THINGS THAT FALL AND DRAPE. A body is a word on an object (`rigid`, `fixed`, `cloth`); this file turns those words into Blender's
 * own physics, and steps the frames so the physics has really happened by the time a picture is taken.
 *
 *   bodiesPy(scene)        the physics set-up, written only when the scene holds a body
 *   stepLines(scene, o)    what runs just before the render: stepping the frames, in order, up to the one that is looked at
 *
 * Simulations only advance when frames are visited one after another, so a still of a pile of coins is not "set the frame to 72": it
 * is frames 1 to 72, made in order and kept, and the 72nd is the picture. A clip is made the same way before it is filmed, because
 * Blender's render reads a simulation's cache and does not make one.
 *
 * Not here, and said so in the docs: fluids, smoke, soft bodies, armatures. Nothing here reads the environment, a store or a model.
 */
import { n, py } from "./script.js";
import { CAPS, type Obj, type Scene } from "./types.js";
import { weatherWarm } from "./weather.js";

/** Every object in a scene, parts and all, each with how deep it sits. */
export function walkObjs(scene: Scene): { o: Obj; depth: number }[] {
  const out: { o: Obj; depth: number }[] = [];
  const go = (o: Obj, depth: number): void => { out.push({ o, depth }); for (const p of o.parts ?? []) go(p, depth + 1); };
  for (const o of scene.objects) go(o, 0);
  return out;
}

export const hasBodies = (scene: Scene): boolean => walkObjs(scene).some(({ o }) => !!o.body);

/** Anything that only comes right when frames are visited in order: bodies, and weather's particles. */
export const hasSim = (scene: Scene): boolean => hasBodies(scene) || !!scene.weather;

/** Frames a second for what has no move of its own (a still that was settled): film's own. */
export const STILL_FPS = 24;

/** The seconds a still is left to settle: what the scene asked for, else three. */
export const settleSeconds = (scene: Scene): number => scene.physics?.settle ?? 3;

/** The frame a settled still is taken at: frame 1 is the start, so `settle` seconds later is this. */
export const settleFrame = (scene: Scene): number => 1 + Math.round(settleSeconds(scene) * (scene.move?.fps ?? STILL_FPS));

/** How many frames the simulation has to be good for: the clip, or the settling of a still. */
export const simFrames = (scene: Scene): number =>
  scene.move ? Math.max(1, Math.round(scene.move.seconds * scene.move.fps)) : settleFrame(scene);

/** A still of a simulated scene is taken at the settled frame, whatever frame anyone asked for. */
export const isSettledStill = (scene: Scene): boolean => hasSim(scene) && !scene.move;

/**
 * What runs just before the render. Without a simulation it is what it always was: set the frame a preview asked for, or nothing.
 * With one, every frame from the first is simulated, in order, and kept: Blender's render makes no simulation of its own, it reads
 * what was baked (a point cache baked here, which is the same as stepping through the frames, and the way a render finds them in
 * `--background`). Where a build will not bake, the frames are stepped instead, which fills the same cache. A still then goes to its
 * frame: the settled one for a still of something that fell, else the one asked for.
 */
export function stepLines(scene: Scene, o: { frame?: number; still: boolean }): string[] {
  if (!hasSim(scene)) return o.frame !== undefined ? [`S.frame_set(${Math.max(1, Math.round(o.frame))})`] : [];
  const first = 1 - weatherWarm(scene);
  const last = simFrames(scene);
  const out = [
    `# simulated: every frame is made once, in order, so what fell has really fallen by the time anything is drawn`,
    `try:`,
    `    S.frame_set(${first})`,
    `    bpy.ops.ptcache.bake_all(bake=True)`,
    `except Exception as e:`,
    `    print("cinema: no bake (", e, "), stepping the frames instead")`,
    `    for _f in range(${first}, ${last} + 1):`,
    `        S.frame_set(_f)`,
  ];
  const at = o.still ? (isSettledStill(scene) ? settleFrame(scene) : Math.max(1, Math.round(o.frame ?? 1))) : 1;
  out.push(`S.frame_set(${at})`);
  return out;
}

/** Taking several frames of one clip: what was simulated is baked by now, so each is just gone to. */
export function stepTo(_scene: Scene, _from: number, to: number): string[] {
  return [`S.frame_set(${to})`];
}

const KIND_OF_SHAPE: Record<string, string> = {
  sphere: "SPHERE", cube: "BOX", plane: "BOX", cylinder: "CYLINDER", cone: "CONE", torus: "CONVEX_HULL", text: "CONVEX_HULL", asset: "CONVEX_HULL",
};
const SHAPE_NAME = { box: "BOX", sphere: "SPHERE", hull: "CONVEX_HULL", mesh: "MESH" } as const;

/** Blender's name for the collision shape an object gets: what was asked, else what suits the shape it is (a coin is a cylinder). */
function collisionShape(o: Obj): string {
  const asked = o.body?.shape;
  if (asked) return SHAPE_NAME[asked];
  // Something to land on follows its own surface exactly; something that falls is better as a simple solid, which is stable.
  if (o.body?.kind === "fixed") return o.shape === "cube" ? "BOX" : "MESH";
  return KIND_OF_SHAPE[o.shape] ?? "CONVEX_HULL";
}

/** How many cells a side a cloth is cut into: fine enough for folds, never more than the cap. */
function clothCells(o: Obj): number {
  const s = typeof o.size === "number" ? [o.size, o.size] : [o.size[0], o.size[1]];
  const side = 2 * Math.max(Math.abs(s[0]!), Math.abs(s[1]!));
  return Math.min(CAPS.clothGrid, Math.max(12, Math.round(side / 0.04)));
}

/** The set-up helper, written once into a script that has a body in it. Whatever this build cannot do is a printed line, not a lost render. */
const BODIES_PY = `def add_rigid(ob, kind, mass, bounce, friction, shape, anim):
    """The rigid body world is made on the first one. A rigid thing falls and collides; a fixed thing is landed on (and, if its own
    keys move it, rides them: kinematic)."""
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.rigidbody.object_add(type="ACTIVE" if kind == "rigid" else "PASSIVE")
    rb = ob.rigid_body
    rb.collision_shape = shape
    rb.mass = mass
    rb.restitution = bounce
    rb.friction = friction
    # The default margin is four centimetres, which is more than a coin is thick.
    rb.use_margin = True
    rb.collision_margin = 0.0005
    if kind == "fixed" and anim:
        rb.kinematic = True
    if shape == "MESH":
        rb.mesh_source = "FINAL"
    ob.select_set(False)

def add_cloth(ob, mass, pin, cells, frames):
    """A sheet that drapes: the plane is cut to a grid, some of it is pinned, and the Cloth modifier does the rest."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cells - 1, use_grid_fill=True)
    bm.to_mesh(ob.data)
    bm.free()
    for p in ob.data.polygons:
        p.use_smooth = True
    mod = ob.modifiers.new("cloth", "CLOTH")
    cs = mod.settings
    cs.quality = 10
    cs.mass = mass
    cs.tension_stiffness = 15
    cs.compression_stiffness = 15
    cs.shear_stiffness = 15
    cs.bending_stiffness = 0.6
    cs.air_damping = 1.5
    mod.collision_settings.use_collision = True
    mod.collision_settings.distance_min = 0.012
    mod.collision_settings.collision_quality = 4
    mod.collision_settings.use_self_collision = True
    mod.collision_settings.self_distance_min = 0.008
    mod.point_cache.frame_start = 1
    mod.point_cache.frame_end = frames
    if pin != "none":
        vg = ob.vertex_groups.new(name="pin")
        hold = []
        for v in ob.data.vertices:
            edge = v.co.y > 0.999
            corner = abs(v.co.x) > 0.999 and abs(v.co.y) > 0.999
            if (pin == "top" and edge) or (pin == "corners" and corner):
                hold.append(v.index)
        vg.add(hold, 1.0, "REPLACE")
        cs.vertex_group_mass = "pin"
        cs.pin_stiffness = 1.0
    sub = ob.modifiers.new("smooth", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1

def physics(rows, frames, gravity, max_rigid, max_cloth):
    S.use_gravity = True
    S.gravity = (0.0, 0.0, -gravity)
    rigids, fixeds, cloths = [], [], []
    for id_, kind, mass, bounce, friction, shape, pin, cells, anim in rows:
        base = BY.get(id_)
        if base is None:
            continue
        # A body is given to every copy of the thing as well (repeat, scatter): two hundred coins are one object and one word.
        for ob in [base] + list(COPIES.get(id_, [])):
            if ob.type != "MESH":
                print("cinema: no body on", ob.name, "(it is not a mesh)")
                continue
            (cloths if kind == "cloth" else fixeds if kind == "fixed" else rigids).append((ob, mass, bounce, friction, shape, pin, cells, anim, kind))
    if len(rigids) > max_rigid:
        print("cinema: only", max_rigid, "rigid bodies, not", len(rigids))
        rigids = rigids[:max_rigid]
    if len(cloths) > max_cloth:
        print("cinema: only", max_cloth, "cloths, not", len(cloths))
        cloths = cloths[:max_cloth]
    if rigids or fixeds:
        try:
            if S.rigidbody_world is None:
                bpy.ops.rigidbody.world_add()
            rw = S.rigidbody_world
            rw.point_cache.frame_start = 1
            rw.point_cache.frame_end = frames
            rw.substeps_per_frame = 20 if len(rigids) > 40 else 10
            rw.solver_iterations = 20 if len(rigids) > 40 else 10
        except Exception as e:
            print("cinema: no rigid body world (", e, ")")
            rigids, fixeds = [], []
        for ob, mass, bounce, friction, shape, pin, cells, anim, kind in fixeds + rigids:
            try:
                add_rigid(ob, kind, mass, bounce, friction, shape, anim)
            except Exception as e:
                print("cinema: no body on", ob.name, "(", e, ")")
    for ob, mass, bounce, friction, shape, pin, cells, anim, kind in cloths:
        try:
            add_cloth(ob, mass, pin, cells, frames)
        except Exception as e:
            print("cinema: no cloth on", ob.name, "(", e, ")")
    if cloths:
        # Cloth drapes over whatever is a fixed or rigid thing: each is given the Collision modifier the cloth looks for.
        for ob, *_ in fixeds + rigids:
            try:
                ob.modifiers.new("collision", "COLLISION")
                ob.collision.thickness_outer = 0.008
            except Exception as e:
                print("cinema: no collision on", ob.name, "(", e, ")")
`;

/** The Python that gives every body its physics. Empty for a scene that holds none, so such a scene is the script it always was. */
export function bodiesPy(scene: Scene): string {
  const rows: string[] = [];
  for (const { o } of walkObjs(scene)) {
    const b = o.body;
    if (!b) continue;
    const anim = !!(o.keys?.length || o.along);
    const cells = b.kind === "cloth" ? clothCells(o) : 0;
    rows.push(`    (${py(o.id)}, ${py(b.kind)}, ${n(b.mass ?? (b.kind === "cloth" ? 0.3 : 1))}, ${n(b.bounce ?? 0.3)}, ${n(b.friction ?? 0.6)}, ${py(collisionShape(o))}, ${py(b.pin ?? "none")}, ${cells}, ${anim ? "True" : "False"}),`);
  }
  if (!rows.length) return "";
  return [
    "", "# ---- bodies: what falls, what is landed on, what drapes",
    BODIES_PY,
    "BODIES = [", ...rows, "]",
    `physics(BODIES, ${simFrames(scene)}, ${n(scene.physics?.gravity ?? 9.81)}, ${CAPS.rigid}, ${CAPS.cloths})`,
  ].join("\n");
}
