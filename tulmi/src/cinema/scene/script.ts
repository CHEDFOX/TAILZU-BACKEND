/**
 * A SCENE, AS THE SCRIPT THAT BUILDS IT. This is the only place Python is written, and a model never writes a line of it.
 *
 *   scriptFor(scene, o)   a checked scene → a Blender script that builds and renders it
 *
 * Why a script and not a file: it is small enough to keep forever, it reads as a diff when one thing changes, the same script
 * is the same picture on any machine, and the thing a person owns at the end is something they can take elsewhere. The .blend
 * and the frames are what it leaves behind, not what it is.
 *
 * TWO THINGS NEVER COME FROM THE SCENE. Where the frames are written (the runner sets CINEMA_OUT) and where an asset lives
 * (the runner sets CINEMA_ASSETS, a name → path map). So a scene can ask for "the speaker" by name, and nothing it says can
 * reach a path, a drive or another person's work.
 *
 * Nothing here reads the environment, a store or a model.
 */
import { hasSim, isSettledStill, settleFrame, stepLines, stepTo, STILL_FPS } from "./bodies.js";
import { darker, frameCount } from "./check.js";
import { motionPy } from "./motion.js";
import { manyPy } from "./many.js";
import { extraModPy, helpersPy, shapePy, textPy } from "./shapes.js";
import { ASSET_PY, IMAGE_PY } from "./imagePy.js";
import type { Light, Material, Mod, Obj, PatternKind, Scene, Vec3 } from "./types.js";
import { cinePy, dofStop, fitPy, kelvinHex, looksOf, skyPy } from "./lookbook.js";
import { exposurePy, viewPy } from "./expose.js";
import { finishPy, finishes, PASSES_COLLECT_PY } from "./finish.js";

/** Numbers as the script writes them: six places, no exponent, so the same scene is the same text. */
export const n = (v: number): string => {
  const x = Number.isFinite(v) ? v : 0;
  return (Math.round(x * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, "") || "0";
};
export const v3 = (v: Vec3): string => `(${n(v[0])}, ${n(v[1])}, ${n(v[2])})`;
export const rad = (deg: number): string => n((deg * Math.PI) / 180);

/** A Python string, safely. Everything that could end the quote or the line is escaped. */
export const py = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "")}"`;

/** #rrggbb as linear rgb, the way Blender wants it (sRGB is not linear, and a grey that ignores that looks washed out). */
export const rgb = (hexColour: string): string => {
  const h = /^#[0-9a-f]{6}$/i.test(hexColour) ? hexColour : "#9a9a9a";
  const to = (i: number): number => {
    const c = parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return `(${n(to(0))}, ${n(to(1))}, ${n(to(2))}, 1.0)`;
};

const HEAD = `# Written by X0 Bot's cinema bot from a checked scene. Do not edit by hand: change the scene and build it again.
import bpy, os, json, math
from mathutils import Vector, Quaternion

OUT = os.environ.get("CINEMA_OUT", "/tmp/cinema")
ASSETS = json.loads(os.environ.get("CINEMA_ASSETS", "{}"))
os.makedirs(OUT, exist_ok=True)

# A scene of our own, so nothing of Blender's start-up file is in the picture.
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def denoise():
    """The denoiser only where this Blender has one. A build without it refuses to render a frame at all when asked to denoise, and
    what a build says of itself (bpy.app.build_options) does not name it, so the one way to know is to ask for it and see."""
    try:
        S.cycles.denoiser = "OPENIMAGEDENOISE"
        S.cycles.use_denoising = True
    except Exception:
        S.cycles.use_denoising = False

def point_at(ob, target):
    """Turn ob to face target, with its up still up."""
    d = Vector(target) - ob.location
    if d.length < 1e-6:
        return
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

def mat(name, colour, metallic, roughness, emit, emit_strength, ior, transmission, translucency, pat=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = colour
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if "Emission Color" in b.inputs:
        b.inputs["Emission Color"].default_value = emit
        b.inputs["Emission Strength"].default_value = emit_strength
    elif "Emission" in b.inputs:
        b.inputs["Emission"].default_value = emit
        b.inputs["Emission Strength"].default_value = emit_strength
    if transmission > 0:
        for key in ("Transmission Weight", "Transmission"):
            if key in b.inputs:
                b.inputs[key].default_value = transmission
                break
        b.inputs["IOR"].default_value = ior
    if translucency > 0:
        for key in ("Subsurface Weight", "Subsurface"):
            if key in b.inputs:
                b.inputs[key].default_value = translucency
                break
    if pat:
        pattern(m, b, roughness, **pat)
    return m

def wear(ob, m):
    if m is None or ob.type not in {"MESH", "CURVE", "FONT"}:
        return
    if "cin_scale" in m:
        # A pattern repeats across a metre of THIS object, so its own size is folded in and a scaled cube is not stretched.
        try:
            m = m.copy()
            k = tuple(m["cin_scale"])
            m.node_tree.nodes["cin_map"].inputs["Scale"].default_value = (k[0] * abs(ob.scale[0]), k[1] * abs(ob.scale[1]), k[2] * abs(ob.scale[2]))
        except Exception as e:
            print("cinema: pattern not fitted (", e, ")")
    ob.data.materials.clear()
    ob.data.materials.append(m)
`;

/** Written only into a script whose scene has a pattern, so a scene without one is the script it always was. */
const PATTERN_PY = `def pattern(m, b, roughness, kind, scale, colour, colour2, bump, aspect, lo, hi, hard):
    """A surface that is not flat, from Blender's own nodes and the object's own space (no image, no UVs). Texture Coordinate
    (Object) -> Mapping -> the texture -> a ColorRamp between two colours -> Base Color, and the texture's factor -> Bump -> Normal.
    Blender's wave texture runs 20 times per unit and its checker's squares are a unit wide, so those are set so that "scale" means
    repeats across a metre, whichever texture it is. Whatever this build lacks leaves the plain colour behind: a scene that still renders."""
    nt = m.node_tree
    made = []
    hfac = None
    def node(kind_):
        x = nt.nodes.new(kind_)
        made.append(x)
        return x
    def give(x, key, v):
        if key in x.inputs:
            x.inputs[key].default_value = v
    try:
        tc = node("ShaderNodeTexCoord")
        mp = node("ShaderNodeMapping")
        mp.name = "cin_map"
        mp.inputs["Scale"].default_value = (scale * aspect[0], scale * aspect[1], scale * aspect[2])
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
        if kind in ("noise", "brushed"):
            t = node("ShaderNodeTexNoise")
            give(t, "Scale", 1.0)
            give(t, "Detail", 6.0 if kind == "noise" else 3.0)
            give(t, "Roughness", 0.55)
            nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
            fac = t.outputs["Fac"]
        elif kind in ("wood", "marble"):
            t = node("ShaderNodeTexWave")
            t.wave_type = "BANDS"
            t.bands_direction = "X" if kind == "wood" else "DIAGONAL"
            t.wave_profile = "SIN"
            give(t, "Scale", 0.3142)
            give(t, "Distortion", 5.0 if kind == "wood" else 9.0)
            give(t, "Detail", 3.0)
            give(t, "Detail Scale", 1.5)
            give(t, "Detail Roughness", 0.6)
            nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
            fac = t.outputs["Fac"]
        elif kind == "checker":
            t = node("ShaderNodeTexChecker")
            give(t, "Scale", 0.5)
            nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
            fac = t.outputs["Fac"]
        elif kind in ("ground", "water", "rock", "concrete", "rust"):
            # The surfaces of the outdoors and of industry, from noise and arithmetic on the nodes Blender has had since 2.8.
            def noise(sc, detail, rough_):
                t = node("ShaderNodeTexNoise")
                give(t, "Scale", sc)
                give(t, "Detail", detail)
                give(t, "Roughness", rough_)
                nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
                return t.outputs["Fac"]
            def calc(op, a, b):
                x = node("ShaderNodeMath")
                x.operation = op
                for i, v in enumerate((a, b)):
                    if isinstance(v, float) or isinstance(v, int):
                        x.inputs[i].default_value = float(v)
                    else:
                        nt.links.new(v, x.inputs[i])
                return x.outputs["Value"]
            if kind == "ground":
                # Colour where it is flat, colour2 where it is steep by the surface's own normal (world space), the edge broken up by noise
                # so it is never a line: grass and rock, sand and stone, snow and scree.
                gn = node("ShaderNodeNewGeometry")
                sep = node("ShaderNodeSeparateXYZ")
                nt.links.new(gn.outputs["Normal"], sep.inputs["Vector"])
                steep = calc("MULTIPLY", calc("SUBTRACT", 1.0, sep.outputs["Z"]), 2.6)
                n1 = noise(1.0, 5.0, 0.55)
                fac = calc("ADD", steep, calc("MULTIPLY", calc("SUBTRACT", n1, 0.5), 0.9))
                hfac = calc("ADD", calc("MULTIPLY", n1, 0.6), calc("MULTIPLY", noise(14.0, 4.0, 0.6), 0.4))
            elif kind == "water":
                # Dark and glossy (the material says how), fine ripples in the bump and a faint shift of colour with them.
                fac = calc("ADD", calc("MULTIPLY", noise(1.0, 8.0, 0.6), 0.6), calc("MULTIPLY", noise(3.7, 4.0, 0.5), 0.4))
            elif kind == "rock":
                # Strata: bands across the height of the object (z), bent by noise, with craggy noise over them.
                w = node("ShaderNodeTexWave")
                w.wave_type = "BANDS"
                w.bands_direction = "Z"
                w.wave_profile = "SAW"
                give(w, "Scale", 0.9)
                give(w, "Distortion", 3.0)
                give(w, "Detail", 3.0)
                give(w, "Detail Scale", 1.5)
                give(w, "Detail Roughness", 0.6)
                nt.links.new(mp.outputs["Vector"], w.inputs["Vector"])
                fac = calc("ADD", calc("MULTIPLY", w.outputs["Fac"], 0.5), calc("MULTIPLY", noise(1.0, 7.0, 0.65), 0.5))
            elif kind == "concrete":
                fac = calc("ADD", calc("MULTIPLY", noise(1.0, 3.0, 0.5), 0.5), calc("MULTIPLY", noise(9.0, 6.0, 0.7), 0.5))
            else:
                # colour is the sound metal and colour2 the rust, in patches with hard edges.
                fac = calc("ADD", calc("MULTIPLY", noise(1.0, 6.0, 0.65), 0.65), calc("MULTIPLY", noise(7.0, 5.0, 0.7), 0.35))
        else:
            # Brick and weave are flat patterns: drawn on one plane they would be streaks on any face edge-on to it. So they are
            # drawn on all three planes of the object's own space, and each face takes the one it lies in (by its object-space normal).
            def flat(vec):
                if kind == "brick":
                    t = node("ShaderNodeTexBrick")
                    give(t, "Scale", 1.0)
                    give(t, "Mortar Size", 0.03)
                    give(t, "Brick Width", 1.0)
                    give(t, "Row Height", 0.33)
                    nt.links.new(vec, t.inputs["Vector"])
                    return t.outputs["Fac"]
                # weave: bands one way times bands the other, which reads as threads going over and under
                ta = node("ShaderNodeTexWave")
                tb = node("ShaderNodeTexWave")
                for w, d in ((ta, "X"), (tb, "Y")):
                    w.wave_type = "BANDS"
                    w.bands_direction = d
                    w.wave_profile = "SIN"
                    give(w, "Scale", 0.3142)
                    give(w, "Distortion", 0.0)
                    nt.links.new(vec, w.inputs["Vector"])
                both = node("ShaderNodeMath")
                both.operation = "MULTIPLY"
                nt.links.new(ta.outputs["Fac"], both.inputs[0])
                nt.links.new(tb.outputs["Fac"], both.inputs[1])
                return both.outputs["Value"]
            at = node("ShaderNodeSeparateXYZ")
            nt.links.new(mp.outputs["Vector"], at.inputs["Vector"])
            nrm = node("ShaderNodeSeparateXYZ")
            nt.links.new(tc.outputs["Normal"], nrm.inputs["Vector"])
            fac = None
            for u, v, w in (("X", "Y", "Z"), ("X", "Z", "Y"), ("Y", "Z", "X")):
                flat_uv = node("ShaderNodeCombineXYZ")
                nt.links.new(at.outputs[u], flat_uv.inputs["X"])
                nt.links.new(at.outputs[v], flat_uv.inputs["Y"])
                f = flat(flat_uv.outputs["Vector"])
                side = node("ShaderNodeMath")
                side.operation = "ABSOLUTE"
                nt.links.new(nrm.outputs[w], side.inputs[0])
                faces = node("ShaderNodeMath")
                faces.operation = "GREATER_THAN"
                nt.links.new(side.outputs["Value"], faces.inputs[0])
                faces.inputs[1].default_value = 0.6
                part = node("ShaderNodeMath")
                part.operation = "MULTIPLY"
                nt.links.new(f, part.inputs[0])
                nt.links.new(faces.outputs["Value"], part.inputs[1])
                if fac is None:
                    fac = part.outputs["Value"]
                else:
                    acc = node("ShaderNodeMath")
                    acc.operation = "ADD"
                    nt.links.new(fac, acc.inputs[0])
                    nt.links.new(part.outputs["Value"], acc.inputs[1])
                    fac = acc.outputs["Value"]
        ramp = node("ShaderNodeValToRGB")
        ramp.color_ramp.interpolation = "CONSTANT" if hard else "LINEAR"
        ramp.color_ramp.elements[0].position = lo
        ramp.color_ramp.elements[1].position = hi
        if kind == "brushed":
            # Brushed metal is not a colour: the grain is in how rough it is, so the ramp goes to Roughness instead.
            a = max(0.0, roughness * 0.55)
            c = min(1.0, roughness * 1.25 + 0.1)
            ramp.color_ramp.elements[0].color = (a, a, a, 1.0)
            ramp.color_ramp.elements[1].color = (c, c, c, 1.0)
        else:
            ramp.color_ramp.elements[0].color = colour
            ramp.color_ramp.elements[1].color = colour2
        nt.links.new(fac, ramp.inputs["Fac"])
        if bump > 0:
            bp = node("ShaderNodeBump")
            give(bp, "Strength", bump)
            give(bp, "Distance", {"ground": 0.12, "rock": 0.08, "water": 0.012, "concrete": 0.03, "rust": 0.04}.get(kind, 0.02))
            nt.links.new(hfac if hfac is not None else fac, bp.inputs["Height"])
        # Joined to the surface last, so a build that fails half way has joined nothing.
        nt.links.new(ramp.outputs["Color"], b.inputs["Roughness" if kind == "brushed" else "Base Color"])
        if bump > 0:
            nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
        m["cin_scale"] = [scale * aspect[0], scale * aspect[1], scale * aspect[2]]
    except Exception as e:
        for x in made:
            nt.nodes.remove(x)
        print("cinema: no pattern on", m.name, "(", e, ")")
`;

/**
 * How each pattern is drawn, as numbers: which way its coordinates are stretched (wood runs along x, brushed grain very long
 * along x), and where the ramp between the two colours starts and ends (a hard step for a checker and for brick joints).
 */
const PATTERN_LOOK: Record<PatternKind, { aspect: Vec3; lo: number; hi: number; hard: boolean }> = {
  noise: { aspect: [1, 1, 1], lo: 0.35, hi: 0.65, hard: false },
  wood: { aspect: [1, 0.12, 0.12], lo: 0.2, hi: 0.8, hard: false },
  marble: { aspect: [1, 1, 1], lo: 0.3, hi: 0.8, hard: false },
  brick: { aspect: [1, 1, 1], lo: 0.5, hi: 0.5, hard: true },
  checker: { aspect: [1, 1, 1], lo: 0.5, hi: 0.5, hard: true },
  weave: { aspect: [1, 1, 1], lo: 0.1, hi: 0.9, hard: false },
  brushed: { aspect: [0.03, 1, 1], lo: 0.25, hi: 0.75, hard: false },
  ground: { aspect: [1, 1, 1], lo: 0.45, hi: 0.62, hard: false },
  water: { aspect: [1, 1, 1], lo: 0.3, hi: 0.7, hard: false },
  rock: { aspect: [1, 1, 1], lo: 0.3, hi: 0.75, hard: false },
  concrete: { aspect: [1, 1, 1], lo: 0.3, hi: 0.7, hard: false },
  rust: { aspect: [1, 1, 1], lo: 0.42, hi: 0.62, hard: false },
};

function patternPy(m: Material): string {
  const p = m.pattern;
  if (!p) return "";
  const look = PATTERN_LOOK[p.kind];
  return `, {"kind": ${py(p.kind)}, "scale": ${n(p.scale)}, "colour": ${rgb(m.colour)}, "colour2": ${rgb(p.colour2 ?? darker(m.colour))}, "bump": ${n(p.bump ?? 0)}, "aspect": ${v3(look.aspect)}, "lo": ${n(look.lo)}, "hi": ${n(look.hi)}, "hard": ${look.hard ? "True" : "False"}}`;
}

function materialsPy(materials: Record<string, Material>): string {
  const out: string[] = ["", "# ---- materials"];
  out.push("M = {}");
  for (const [key, m] of Object.entries(materials)) {
    const emit = m.emission ? rgb(m.emission.colour) : "(0.0, 0.0, 0.0, 1.0)";
    const strength = m.emission ? n(m.emission.strength) : "0";
    const ior = m.glass ? n(m.glass.ior) : "1.45";
    const transmission = m.glass ? "1.0" : "0";
    out.push(`M[${py(key)}] = mat(${py(key)}, ${rgb(m.colour)}, ${n(m.metallic)}, ${n(m.roughness)}, ${emit}, ${strength}, ${ior}, ${transmission}, ${n(m.translucency ?? 0)}${patternPy(m)})`);
    // A library image (imagePy.ts): noted on the material here, dressed on each object that wears it.
    if (m.image) out.push(`picture(M[${py(key)}], ${py(m.image.name)}, ${py(m.image.fit ?? "box")}, ${n(m.image.scale ?? 1)}, ${n(m.image.relief ?? 0)}, ${m.image.decal ? "True" : "False"})`);
  }
  return out.join("\n");
}

/** One shape, made where it stands. `parent` is the Python name of what it hangs from, if anything. */
function objectPy(o: Obj, parent: string | null, lines: string[], seq: { i: number }): void {
  const v = `o${seq.i++}`;
  const size: Vec3 = typeof o.size === "number" ? [o.size, o.size, o.size] : o.size;
  const at = v3(o.at);

  switch (o.shape) {
    case "cube": lines.push(`bpy.ops.mesh.primitive_cube_add(size=2, location=${at})`); break;
    case "sphere": lines.push(`bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=48, ring_count=24, location=${at})`); break;
    case "cylinder": lines.push(`bpy.ops.mesh.primitive_cylinder_add(radius=1, depth=2, vertices=48, location=${at})`); break;
    case "cone": lines.push(`bpy.ops.mesh.primitive_cone_add(radius1=1, depth=2, vertices=48, location=${at})`); break;
    case "torus": lines.push(`bpy.ops.mesh.primitive_torus_add(major_radius=1, minor_radius=0.28, major_segments=64, minor_segments=20, location=${at})`); break;
    case "plane": lines.push(`bpy.ops.mesh.primitive_plane_add(size=2, location=${at})`); break;
    // The modelled shapes are made from numbers by helpers (shapes.ts) and left as the active object, as the primitives are.
    case "lathe": case "extrude": case "pipe": case "blob": case "skin": case "mesh": case "terrain":
      lines.push(...shapePy(o, size));
      break;
    case "text":
      lines.push(`bpy.ops.object.text_add(location=${at})`);
      break;
    case "asset":
      // Only a name the runner knows (a model of ours, intake.ts wrote it); anything else leaves a note in the log and an empty.
      lines.push(`_p = ASSETS.get(${py(o.asset ?? "")})`);
      lines.push(`if _p and os.path.exists(_p):`);
      lines.push(`    bring(_p, ${at}, ${typeof o.size === "number" ? n(o.size) : v3(o.size)}, ${py(o.id)})`);
      lines.push(`else:`);
      lines.push(`    print("cinema: no asset called", ${py(o.asset ?? "")})`);
      lines.push(`    bpy.ops.object.empty_add(location=${at})`);
      break;
  }
  lines.push(`${v} = bpy.context.view_layer.objects.active`);
  lines.push(`${v}.name = ${py(o.id)}`);
  // Round things are smooth by default (a cylinder's cap and a cone's base stay crisp by an angle limit): a model forgets `smooth`.
  if (o.shape === "sphere" || o.shape === "cylinder" || o.shape === "cone" || o.shape === "torus") lines.push(`round_smooth(${v})`);

  if (o.shape === "text") {
    lines.push(`${v}.data.body = ${py(o.text ?? "")}`);
    lines.push(`${v}.data.align_x = "CENTER"`);
    lines.push(`${v}.data.align_y = "CENTER"`);
    lines.push(`${v}.data.extrude = 0.04`);
    lines.push(`${v}.data.bevel_depth = 0.004`);
    lines.push(...textPy(v, o));
  }

  // A model's scale is worked out when it is brought in (its longest side is `size`), so it is not set again here.
  // A terrain is made at its real size (shapes.ts), so it is not scaled again.
  if (o.shape !== "asset" && o.shape !== "terrain") lines.push(`${v}.scale = ${v3(size)}`);
  if (o.turn) lines.push(`${v}.rotation_euler = (${rad(o.turn[0])}, ${rad(o.turn[1])}, ${rad(o.turn[2])})`);
  if (o.material) lines.push(o.shape === "asset" ? `for _c in ${v}.children_recursive: wear(_c, M.get(${py(o.material)}))` : `wear(${v}, M.get(${py(o.material)}))`);
  if (o.shadowOnly) lines.push(`${v}.is_shadow_catcher = True`);

  for (const m of o.mods ?? []) { const line = modPy(v, m); if (line) lines.push(line); }

  if (parent) {
    lines.push(`${v}.parent = ${parent}`);
    lines.push(`${v}.matrix_parent_inverse = ${parent}.matrix_world.inverted()`);
  }
  lines.push(`ALL.append(${v})`);
  lines.push(`BY[${py(o.id)}] = ${v}`);

  for (const p of o.parts ?? []) objectPy(p, v, lines, seq);
}

function modPy(v: string, m: Mod): string {
  switch (m.kind) {
    case "bevel":
      return `_m = ${v}.modifiers.new("bevel", "BEVEL"); _m.width = ${n(m.width ?? 0.01)}; _m.segments = ${m.segments ?? 2}; _m.limit_method = "ANGLE"`;
    case "smooth":
      return `[p.__setattr__("use_smooth", True) for p in getattr(${v}.data, "polygons", [])]`;
    case "array":
      return `_m = ${v}.modifiers.new("array", "ARRAY"); _m.count = ${m.count ?? 3}; _m.use_relative_offset = False; _m.use_constant_offset = True; _m.constant_offset_displace = ${v3(m.offset ?? [1, 0, 0])}`;
    case "mirror":
      return `_m = ${v}.modifiers.new("mirror", "MIRROR"); _m.use_axis = (${m.axis === "x" ? "True, False, False" : m.axis === "y" ? "False, True, False" : "False, False, True"})`;
    case "solidify":
      return `_m = ${v}.modifiers.new("solidify", "SOLIDIFY"); _m.thickness = ${n(m.thickness ?? 0.02)}`;
    case "subdivide":
      return `_m = ${v}.modifiers.new("subdivide", "SUBSURF"); _m.levels = ${m.levels ?? 1}; _m.render_levels = ${m.levels ?? 1}`;
    case "wireframe":
      return `_m = ${v}.modifiers.new("wireframe", "WIREFRAME"); _m.thickness = ${n(m.thickness ?? 0.02)}`;
    default:
      // displace, twist, bend, taper, decimate and remesh (shapes.ts); cut waits for every object (many.ts) and is nothing here.
      return extraModPy(v, m);
  }
}

function lightPy(l: Light, i: number, hard = false): string {
  const kindOf: Record<string, string> = { key: "AREA", fill: "AREA", rim: "AREA", sun: "SUN", point: "POINT", area: "AREA", spot: "SPOT" };
  // The three a photographer sets: a big soft one in front and to the side, a weaker one opposite it, a hard one behind.
  const place: Record<string, Vec3> = { key: [4, -4, 4], fill: [-5, -3, 2], rim: [-2.5, 4.5, 3.5] };
  const at = l.at ?? place[l.kind] ?? [4, -4, 4];
  const size = l.size ?? (l.kind === "key" ? 4 : l.kind === "fill" ? 5 : l.kind === "rim" ? 2 : 1);
  const lines = [
    `_d = bpy.data.lights.new("light${i}", ${py(kindOf[l.kind] ?? "AREA")})`,
    `_d.energy = ${n(l.power)}`,
    `_d.color = ${rgb(l.colour ?? (l.kelvin !== undefined ? kelvinHex(l.kelvin) : "#ffffff")).replace(/, 1\.0\)$/, ")")}`,
  ];
  if ((kindOf[l.kind] ?? "AREA") === "AREA") lines.push(`_d.size = ${n(size)}`);
  // A point or a spot is a ball of light: `size` is its width, so a big one is soft. (Only when the scene said, as it always was.)
  if (l.size !== undefined && (l.kind === "point" || l.kind === "spot")) lines.push(`_d.shadow_soft_size = ${n(size / 2)}`);
  // In haze a spot is a hard source, as it is on a set: the default ball of a quarter metre would melt a window's blinds into one soft glow.
  else if (hard && l.kind === "spot") lines.push(`_d.shadow_soft_size = 0.01`);
  if (l.kind === "spot") {
    lines.push(`_d.spot_size = ${rad(Math.min(170, Math.max(1, l.cone ?? 45)))}`);
    lines.push(`_d.spot_blend = ${n(l.soft ?? 0.25)}`);
  }
  if ((kindOf[l.kind] ?? "AREA") === "SUN") lines.push(`_d.angle = ${n(Math.min(0.5, size / 20))}`);
  lines.push(`_o = bpy.data.objects.new("light${i}", _d)`);
  lines.push(`S.collection.objects.link(_o)`);
  lines.push(`_o.location = ${v3(at)}`);
  lines.push(`point_at(_o, ${v3(l.to ?? [0, 0, 0])})`);
  return lines.join("\n");
}

function worldPy(scene: Scene): string {
  // The sky is lookbook.ts: a file when the runner has one, Blender's own physical sky when it has none, a gradient where it cannot.
  const lines = [skyPy(scene)];
  if (scene.look.transparent) lines.push(`S.render.film_transparent = True`);
  return lines.join("\n");
}

function cameraPy(scene: Scene): string {
  const { at, to, lens, blur, focus, roll, kind, scale } = scene.camera;
  const ortho = kind === "ortho";
  const lines = [
    "",
    "# ---- the camera",
    `_cd = bpy.data.cameras.new("camera")`,
    `_cd.lens = ${n(lens)}`,
    // A full-frame sensor, always: a lens in millimetres means one thing.
    `_cd.sensor_width = 36`,
    `_cd.clip_end = 20000`,
    `CAM = bpy.data.objects.new("camera", _cd)`,
    `S.collection.objects.link(CAM)`,
    `S.camera = CAM`,
    `CAM.location = ${v3(at)}`,
    // It looks at AIM, an empty where `camera.to` is, by a Track To: so anything that moves where the camera STANDS (a move, its keys)
    // or what it looks AT (AIM's own keys, a thing it follows) never has to turn it by hand.
    `AIM = bpy.data.objects.new("aim", None)`,
    `S.collection.objects.link(AIM)`,
    `AIM.location = ${v3(to)}`,
    `_c = CAM.constraints.new("TRACK_TO")`,
    `_c.target = AIM`,
    `_c.track_axis = "TRACK_NEGATIVE_Z"`,
    `_c.up_axis = "UP_Y"`,
  ];
  if (roll) {
    // A dutch angle. The Track To takes its up from the target's own Z when asked to, so AIM is turned about the view axis and the
    // camera follows it. (It is turned once, for the camera where it stands: a move that changes the view's direction a lot drifts it.)
    lines.push(`_c.use_target_z = True`);
    lines.push(`_f = (Vector(${v3(to)}) - Vector(${v3(at)})).normalized()`);
    lines.push(`AIM.rotation_euler = Vector((0, 0, 1)).rotation_difference(Quaternion(_f, ${rad(roll)}) @ Vector((0, 0, 1))).to_euler()`);
  }
  // camera.fit: stand where those things fill the frame, before anything else (the focus, the rig, the probe) is worked out from it.
  const fit = scene.camera.fit !== undefined;
  if (ortho) {
    // A flat view: how many metres it sees across. With no scale, the script sizes it from the subject once it has measured it.
    lines.push(`_cd.type = "ORTHO"`);
    if (scale !== undefined) lines.push(`_cd.ortho_scale = ${n(scale)}`);
    if (fit) lines.push(fitPy(scene));
    return lines.join("\n");
  }
  if (fit) lines.push(fitPy(scene));
  const away = fit ? `(AIM.location - CAM.location).length` : `(Vector(${v3(to)}) - Vector(${v3(at)})).length`;
  // Depth of field: what the scene asked for; else a gentle one for a lens of 50 mm and up when it has a mood (lookbook.ts dofStop).
  const stop = blur ? blur.fStop : focus || scene.look.mood ? (dofStop(lens) ?? (focus ? 4 : null)) : null;
  if (stop !== null) {
    lines.push(`_cd.dof.use_dof = True`);
    if (focus) {
      // The distance to the middle of that object, along the way the camera looks; if there is no such thing, to what it aims at.
      lines.push(`_fo = BY.get(${py(focus)})`);
      lines.push(`_cd.dof.focus_distance = ${away}`);
      lines.push(`if _fo is not None:`);
      lines.push(`    bpy.context.view_layer.update()`);
      lines.push(`    _mid = sum((_fo.matrix_world @ Vector(_k) for _k in _fo.bound_box), Vector()) / 8`);
      lines.push(`    _cd.dof.focus_distance = max(0.05, abs((_mid - CAM.location).dot((AIM.location - CAM.location).normalized())))`);
    } else {
      lines.push(`_cd.dof.focus_distance = ${away}`);
    }
    lines.push(`_cd.dof.aperture_fstop = ${n(stop)}`);
  }
  return lines.join("\n");
}

/** Where a move starts: where the camera was put. camera.fit may have moved it, so then it is read back off the camera. */
function here(scene: Scene): string {
  return scene.camera.fit !== undefined ? "CAM.location.copy()" : `Vector(${v3(scene.camera.at)})`;
}

function movePy(scene: Scene): string {
  const move = scene.move;
  const frames = frameCount(scene);
  // A still of something that fell is taken some seconds in: the frames to step through are the ones the scene runs for.
  if (!move && isSettledStill(scene)) return ["", `# ---- one frame, taken after the simulation has run`, `S.render.fps = ${STILL_FPS}`, "S.frame_start = 1", `S.frame_end = ${settleFrame(scene)}`].join("\n");
  if (!move) return ["", "# ---- one frame", "S.frame_start = 1", "S.frame_end = 1"].join("\n");
  const lines = ["", `# ---- ${move.kind}, ${move.seconds}s at ${move.fps}fps`, `S.render.fps = ${move.fps}`, "S.frame_start = 1", `S.frame_end = ${frames}`];
  const to = v3(scene.camera.to);
  if (move.kind === "turntable") {
    // The scene turns and the lights stay put, which is what a turntable is.
    lines.push(`bpy.ops.object.empty_add(location=${to})`);
    lines.push(`SPIN = bpy.context.view_layer.objects.active`);
    lines.push(`SPIN.name = "turntable"`);
    lines.push(`for _o in ALL:`);
    lines.push(`    if _o.parent is None:`);
    lines.push(`        _o.parent = SPIN`);
    lines.push(`        _o.matrix_parent_inverse = SPIN.matrix_world.inverted()`);
    lines.push(`SPIN.rotation_euler = (0, 0, 0)`);
    lines.push(`SPIN.keyframe_insert("rotation_euler", frame=1)`);
    lines.push(`SPIN.rotation_euler = (0, 0, ${rad(move.amount ?? 360)})`);
    lines.push(`SPIN.keyframe_insert("rotation_euler", frame=${frames})`);
    lines.push(`for _fc in SPIN.animation_data.action.fcurves:`);
    lines.push(`    for _k in _fc.keyframe_points: _k.interpolation = "LINEAR"`);
  } else if (move.kind === "orbit") {
    // The camera walks round instead, so the light on the thing changes as it goes.
    lines.push(`bpy.ops.object.empty_add(location=${to})`);
    lines.push(`PIVOT = bpy.context.view_layer.objects.active`);
    lines.push(`PIVOT.name = "orbit"`);
    lines.push(`CAM.parent = PIVOT`);
    lines.push(`CAM.matrix_parent_inverse = PIVOT.matrix_world.inverted()`);
    lines.push(`PIVOT.rotation_euler = (0, 0, 0)`);
    lines.push(`PIVOT.keyframe_insert("rotation_euler", frame=1)`);
    lines.push(`PIVOT.rotation_euler = (0, 0, ${rad(move.amount ?? 360)})`);
    lines.push(`PIVOT.keyframe_insert("rotation_euler", frame=${frames})`);
    lines.push(`for _fc in PIVOT.animation_data.action.fcurves:`);
    lines.push(`    for _k in _fc.keyframe_points: _k.interpolation = "LINEAR"`);
  } else if (move.kind === "push") {
    lines.push(`_from = ${here(scene)}`);
    lines.push(`_to = Vector(${to})`);
    lines.push(`_dir = (_to - _from).normalized()`);
    lines.push(`CAM.location = _from`);
    lines.push(`CAM.keyframe_insert("location", frame=1)`);
    lines.push(`CAM.location = _from + _dir * ${n(move.amount ?? 1)}`);
    lines.push(`CAM.keyframe_insert("location", frame=${frames})`);
  } else if (move.kind === "rise" || move.kind === "truck") {
    // A crane up, or a slide to the side, and the camera never stops looking at what it looks at (AIM, cameraPy), so only where it
    // STANDS moves. Blender's own eased keyframes (no interpolation set) start and stop gently.
    lines.push(`_from = ${here(scene)}`);
    if (move.kind === "rise") {
      lines.push(`_step = Vector((0, 0, ${n(move.amount ?? 1)}))`);
    } else {
      // To its own right: the way it looks, crossed with up. Looking straight down has no right, so the world's x stands in.
      lines.push(`_look = (Vector(${to}) - _from).normalized()`);
      lines.push(`_right = _look.cross(Vector((0, 0, 1)))`);
      lines.push(`_right = _right.normalized() if _right.length > 1e-6 else Vector((1, 0, 0))`);
      lines.push(`_step = _right * ${n(move.amount ?? 1)}`);
    }
    lines.push(`CAM.location = _from`);
    lines.push(`CAM.keyframe_insert("location", frame=1)`);
    lines.push(`CAM.location = _from + _step`);
    lines.push(`CAM.keyframe_insert("location", frame=${frames})`);
  } else if (move.kind === "dolly-zoom") {
    // The vertigo shot: the camera pushes in and the lens widens in step, so what is at `camera.to` stays the same size on the frame
    // while everything behind it swells away. Size on the frame goes as lens over distance, so the lens keeps that ratio (check.ts holds
    // the amount to where the lens stays between 8 and 300 mm). Both are keyed with the same easing, which keeps the ratio all the way.
    const c = scene.camera;
    const d0 = Math.hypot(c.at[0] - c.to[0], c.at[1] - c.to[1], c.at[2] - c.to[2]);
    const amount = move.amount ?? 3;
    lines.push(`_from = ${here(scene)}`);
    lines.push(`_dir = (Vector(${to}) - _from).normalized()`);
    if (c.fit !== undefined) lines.push(`_d0 = (Vector(${to}) - _from).length`);
    lines.push(`CAM.location = _from`);
    lines.push(`CAM.keyframe_insert("location", frame=1)`);
    lines.push(`CAM.location = _from + _dir * ${n(amount)}`);
    lines.push(`CAM.keyframe_insert("location", frame=${frames})`);
    lines.push(`CAM.data.lens = ${n(c.lens)}`);
    lines.push(`CAM.data.keyframe_insert("lens", frame=1)`);
    lines.push(c.fit !== undefined ? `CAM.data.lens = ${n(c.lens)} * (_d0 - ${n(amount)}) / _d0` : `CAM.data.lens = ${n((c.lens * (d0 - amount)) / d0)}`);
    lines.push(`CAM.data.keyframe_insert("lens", frame=${frames})`);
  }
  // hold: nothing of the camera moves here. It stands, or does what its own keys say (motion.ts).
  return lines.join("\n");
}

export interface ScriptOpts {
  /** A preview overrides what the scene asked for: small, few samples, and one frame of whatever it is. */
  preview?: boolean;
  /** Render only this one frame of a move (the middle of a turntable says more than its first frame). */
  frame?: number;
  /**
   * Several stills in one Blender run (the first, middle and last frame of a move, say): each is written as f_NNNN.png in frame
   * order. Costs the scene's setup once, not once a picture. Used by the eye (make.ts); wins over `frame`.
   */
  frames?: number[];
  /**
   * Also export the scene as one binary glTF, scene.glb, after the render: the model to take away, for any 3D program. Never for a
   * preview, and the side views do not ask for it. It costs a render nothing: a build that cannot export prints a line and goes on.
   */
  glb?: boolean;
  /**
   * Also write passes.exr beside the picture, a real still only: a multilayer EXR of the combined light, depth, the normal and an
   * object matte (cryptomatte), so a compositor can relight and isolate. Never for a preview or a clip.
   */
  passes?: boolean;
}

/** A checked scene as the script that builds and renders it. The same scene gives the same text, byte for byte. */

/** Denoise where the build has the denoiser, never where it has not (see the render settings below). */
export const DENOISE = `denoise()`;

/**
 * THE MODEL TO TAKE AWAY. After the render, so it can only ever be a bonus: any failure here is a printed line, never a lost
 * picture. The exporter ships with Blender but may need enabling on a build that left it off; and an argument one version names
 * differently is dropped rather than refused, by asking the operator which ones it has.
 *
 * ONE THAT CAME OUT TOO HEAVY (GLB_MAX_BYTES: what a page, a project and a phone can take) is written again lighter, never thrown away: its
 * pictures smaller and as JPEG (those with clear parts stay PNG), its densest shapes with fewer faces, a step further each time until it fits.
 * The picture is already made by then, so nothing of this shows in it.
 */
export const GLB_MAX_BYTES = 32 * 1024 * 1024;
export const GLB_PY = [
  `try:`,
  `    if not hasattr(bpy.ops.export_scene, "gltf"):`,
  `        bpy.ops.preferences.addon_enable(module="io_scene_gltf2")`,
  `    _glb = os.path.join(OUT, "scene.glb")`,
  `    _want = dict(export_format="GLB", export_apply=True, export_cameras=True, export_lights=True)`,
  `    _have = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()`,
  `    def _write(to, **more):`,
  `        bpy.ops.export_scene.gltf(**{k: v for k, v in dict(_want, filepath=to, **more).items() if k in _have})`,
  `    _write(_glb)`,
  `    for _try, _side in enumerate((2048, 2048, 1024, 512)):`,
  `        _mb = os.path.getsize(_glb) / 1048576`,
  `        if _mb <= ${GLB_MAX_BYTES / 1048576}:`,
  `            break`,
  `        print("cinema: the model is %d MB, so it is written again lighter" % _mb)`,
  `        _big = [i for i in bpy.data.images if max(i.size) > _side or (_try == 0 and max(i.size) > 512)]`,
  `        for _im in _big:`,
  `            _w, _h = _im.size`,
  `            if max(_w, _h) > _side:`,
  `                _im.scale(max(1, _w * _side // max(_w, _h)), max(1, _h * _side // max(_w, _h)))`,
  `        if _try or not _big:`,
  // How much fewer the faces must be, from what it weighs: a smooth shape is smoothed a level or two less, which is quick and keeps its form.
  `            _part = min(0.5, 0.8 * ${GLB_MAX_BYTES / 1048576} / _mb)`,
  `            _graph = bpy.context.evaluated_depsgraph_get()`,
  `            for _ob in [o for o in bpy.context.scene.objects if o.type == "MESH" and len(o.evaluated_get(_graph).data.polygons) > 2000]:`,
  `                _less = 1 if _part >= 0.25 else 2 if _part >= 0.0625 else 3`,
  `                _smooth = [m for m in _ob.modifiers if m.type == "SUBSURF" and m.levels > 1]`,
  `                if _smooth:`,
  `                    _smooth[-1].levels = _smooth[-1].render_levels = max(1, _smooth[-1].levels - _less)`,
  `                else:`,
  `                    _cut = _ob.modifiers.get("lighter")`,
  `                    _had = _cut.ratio if _cut else 1.0`,
  `                    (_cut or _ob.modifiers.new("lighter", "DECIMATE")).ratio = _had * _part`,
  `        _lighter = os.path.join(OUT, "lighter.glb")`,
  `        _write(_lighter, export_image_format="JPEG", export_image_quality=80, export_jpeg_quality=80)`,
  `        os.replace(_lighter, _glb)`,
  `except Exception as e:`,
  `    print("cinema: no glb (", e, ")")`,
].join("\n");

/** Whether any object, at any depth, is one of the person's own models. */
const hasAsset = (os: Obj[]): boolean => os.some((o) => o.shape === "asset" || hasAsset(o.parts ?? []));

export function scriptFor(scene: Scene, o: ScriptOpts = {}): string {
  const preview = o.preview === true;
  // A preview is 480 pixels along its longer side, in the shape of the frame the scene asked for (a scope picture is judged as scope).
  const long = Math.max(scene.look.width, scene.look.height);
  const width = preview ? Math.max(2, Math.round((480 * scene.look.width) / long)) : scene.look.width;
  const height = preview ? Math.max(2, Math.round((480 * scene.look.height) / long)) : scene.look.height;
  const samples = preview ? Math.min(24, scene.look.samples) : scene.look.samples;
  const several = [...new Set((o.frames ?? []).map((f) => Math.max(1, Math.round(f))).filter(Number.isFinite))].sort((a, b) => a - b).slice(0, 6);
  const still = preview || o.frame !== undefined || several.length > 0 || !scene.move;

  const patterned = Object.values(scene.materials).some((m) => m.pattern);
  const pictured = Object.values(scene.materials).some((m) => m.image);
  const brings = hasAsset(scene.objects);
  const lines: string[] = [HEAD, ...(patterned ? [PATTERN_PY] : []), ...(pictured ? [IMAGE_PY] : []), ...(brings ? [ASSET_PY] : []), ...[helpersPy(scene)].filter(Boolean), "", "ALL = []", "# Every object by its id, and the copies made of one (repeat, scatter), for whatever comes after the building: motion, bodies, cuts.", "BY = {}", "COPIES = {}", materialsPy(scene.materials), "", "# ---- what is in it"];
  const seq = { i: 0 };
  for (const ob of scene.objects) objectPy(ob, null, lines, seq);
  lines.push(...manyPy(scene));

  lines.push("", "# ---- the lights");
  scene.lights.forEach((l, i) => lines.push(lightPy(l, i, looksOf(scene).haze > 0)));
  lines.push(worldPy(scene));
  lines.push(cameraPy(scene));
  // The subject measured, the mood's rig placed from the camera and it, the backdrop and the haze: nothing, for a scene with no mood.
  lines.push(cinePy(scene));
  lines.push(movePy(scene));
  lines.push(motionPy(scene));

  lines.push("", "# ---- how it is rendered");
  if (scene.look.engine === "cycles") {
    lines.push(`S.render.engine = "CYCLES"`);
    lines.push(`S.cycles.samples = ${samples}`);
    // The denoiser only where this Blender was built with it: a build without it (Ubuntu's own package) refuses to render a
    // frame at all when asked to denoise, so asking unconditionally turned a missing library into no picture.
    lines.push(DENOISE);
    lines.push(`S.cycles.seed = ${scene.seed ?? 1}`);
    lines.push(`S.cycles.use_adaptive_sampling = True`);
    // Whatever this machine has: a card if there is one, its cores if there is not.
    lines.push(`try:`);
    lines.push(`    _p = bpy.context.preferences.addons["cycles"].preferences`);
    lines.push(`    for _t in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):`);
    lines.push(`        _p.compute_device_type = _t`);
    lines.push(`        _p.get_devices()`);
    lines.push(`        if any(d.type == _t for d in _p.devices):`);
    lines.push(`            for d in _p.devices: d.use = d.type in (_t, "CPU")`);
    lines.push(`            S.cycles.device = "GPU"`);
    lines.push(`            break`);
    lines.push(`except Exception as e:`);
    lines.push(`    print("cinema: cpu only (", e, ")")`);
  } else {
    // Eevee draws with a graphics card. On a machine that has none — a server, a container — there is nothing for it to draw
    // with, so the render falls to Cycles, which is slower and runs anywhere. Decided here, at run time, because only the
    // machine knows what it has.
    lines.push(`try:`);
    lines.push(`    import gpu`);
    lines.push(`    _backend = str(gpu.platform.backend_type_get())`);
    lines.push(`except Exception:`);
    lines.push(`    _backend = "NONE"`);
    lines.push(`if "NONE" in _backend or "UNKNOWN" in _backend:`);
    lines.push(`    print("cinema: no graphics card here, so cycles instead of eevee")`);
    lines.push(`    S.render.engine = "CYCLES"`);
    lines.push(`    S.cycles.samples = ${Math.min(samples, 64)}`);
    lines.push(`    ${DENOISE}`);
    lines.push(`    S.cycles.seed = ${scene.seed ?? 1}`);
    lines.push(`else:`);
    lines.push(`    S.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"`);
    lines.push(`    try: S.eevee.taa_render_samples = ${samples}`);
    lines.push(`    except Exception: pass`);
    // Eevee cannot draw the physical sky: the gradient world instead.
    if (scene.look.sky !== "none") {
      lines.push(`    try: cin_world(False)`);
      lines.push(`    except Exception as e: print("cinema: gradient world not built (", e, ")")`);
    }
  }
  // Light that is cheap and clean: no fireflies from a bright bounce, no caustics, as many bounces as glass needs and no more.
  lines.push(`if S.render.engine == "CYCLES":`);
  lines.push(`    for _a, _v in (("sample_clamp_indirect", 8.0), ("max_bounces", 10), ("diffuse_bounces", 3), ("glossy_bounces", 4), ("transmission_bounces", 8), ("transparent_max_bounces", 8), ("volume_bounces", 0), ("caustics_reflective", False), ("caustics_refractive", False)):`);
  lines.push(`        try: setattr(S.cycles, _a, _v)`);
  lines.push(`        except Exception: pass`);
  if (!still) lines.push(`S.render.use_persistent_data = True`);
  lines.push(`S.render.resolution_x = ${width}`);
  lines.push(`S.render.resolution_y = ${height}`);
  lines.push(`S.render.resolution_percentage = 100`);
  // A still comes back as one picture; anything that moves comes back as ONE video, never a thousand frames to clean up
  // afterwards (Blender's own encoder, so nothing else has to be installed).
  if (still) {
    lines.push(`S.render.image_settings.file_format = "PNG"`);
    lines.push(`S.render.image_settings.color_mode = ${scene.look.transparent ? '"RGBA"' : '"RGB"'}`);
    lines.push(`S.render.filepath = os.path.join(OUT, "f_")`);
  } else {
    lines.push(`S.render.image_settings.file_format = "FFMPEG"`);
    lines.push(`S.render.ffmpeg.format = "MPEG4"`);
    lines.push(`S.render.ffmpeg.codec = "H264"`);
    // A final clip is encoded better than a preview would be.
    lines.push(`S.render.ffmpeg.constant_rate_factor = ${preview ? '"MEDIUM"' : '"HIGH"'}`);
    lines.push(`S.render.ffmpeg.ffmpeg_preset = "GOOD"`);
    lines.push(`S.render.ffmpeg.gopsize = ${Math.max(1, Math.round((scene.move?.fps ?? 24) / 2))}`);
    lines.push(`S.render.filepath = os.path.join(OUT, "clip")`);
  }
  // Tone mapping, then the exposure (a probe render, unless the scene set one), then the finishing, which needs the exposure.
  const mid = hasSim(scene) ? null : o.frame !== undefined ? o.frame : several.length ? several[Math.floor(several.length / 2)]! : still ? null : Math.round(frameCount(scene) / 2);
  const passes = o.passes === true && !preview && still;
  lines.push("", "# ---- the view, the exposure, the finishing", viewPy(scene), exposurePy(scene, mid ?? null));
  if (finishes(scene, { preview, passes })) lines.push(finishPy(scene, { preview, passes }));
  lines.push(...stepLines(scene, { frame: o.frame, still }));
  lines.push(`bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "scene.blend"))`);
  if (several.length) {
    let prevFrame = 0;
    for (const f of several) {
      lines.push(...stepTo(scene, prevFrame, f));
      prevFrame = f;
      lines.push(`S.render.filepath = os.path.join(OUT, "f_${String(f).padStart(4, "0")}")`);
      lines.push(`bpy.ops.render.render(write_still=True)`);
    }
  } else lines.push(still ? `bpy.ops.render.render(write_still=True)` : `bpy.ops.render.render(animation=True)`);
  if (passes) lines.push(PASSES_COLLECT_PY);
  if (o.glb === true && !preview) lines.push(GLB_PY);
  lines.push(`print("cinema: done")`);
  return `${lines.join("\n")}\n`;
}
