/**
 * TAKING A THING IN (docs/cinema-3d.md 4f): a person's own model or image, made safe before any scene ever opens it.
 *
 *   checkModelFile / checkImageFile   what the first bytes say the file is, held against what its name claims, in words a person reads
 *   takeInModel                       ONE Blender run (the same queued runner as a render): import it, count it, measure it, re-export it as
 *                                     ONE GLB of ours with its textures packed, and render a small picture of it on a neutral ground
 *
 * THE POINT OF THE RE-EXPORT. Blender parses what a stranger sent in a run that has nothing of ours in its environment (blender.ts
 * runnerEnv) and its scripts switched off (--disable-autoexec), once. What the library keeps, and what every later render imports,
 * is the GLB that run wrote. A render only ever opens files we wrote ourselves, and a model's own surprises (a driver, a handler, an
 * odd extension, a path to somewhere else) stay in the run that met them.
 *
 * The intake script is written the way script.ts writes scenes: ours, fixed, and the only values put into it are the checked kind of
 * file (from a short list) and our own limits as numbers. The file is always called "upload" to the script: its own name never gets there.
 *
 * Refused here, and said in words: a .blend (it can carry scripts), a .gltf that points at files beside it, anything whose bytes are not
 * the kind its name says, over two million triangles, nothing in it to see.
 */
import type { Render } from "./ports.js";

export const MODEL_EXTS = ["glb", "gltf", "obj", "stl", "ply", "fbx"] as const;
export type ModelExt = (typeof MODEL_EXTS)[number];
export const IMAGE_EXTS = ["png", "jpg", "webp"] as const;
export type ImageExt = (typeof IMAGE_EXTS)[number];

/** The most a model may hold. Over this the person is asked to make it lighter: a render would take longer than anyone waits. */
export const MAX_TRIANGLES = 2_000_000;
/** And of separate parts: a scene of thousands of bits is not one thing. */
export const MAX_PARTS = 2_000;
/** The most pixels an image may hold (a file small on disk can still unpack to a wall of memory). */
export const MAX_PIXELS = 64_000_000;

/** A refusal a person reads. `status` is the HTTP one the door answers with. */
export class IntakeError extends Error {
  constructor(message: string, readonly status = 422) { super(message); }
}

const extOfName = (name: string): string => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
};

/** The name without its kind, as a starting point for what the thing is called. */
export const stemOf = (name: string): string => name.replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{1,8}$/, "");

const starts = (b: Buffer, sig: number[] | string, at = 0): boolean => {
  const s = typeof sig === "string" ? Buffer.from(sig, "latin1") : Buffer.from(sig);
  return b.length >= at + s.length && b.subarray(at, at + s.length).equals(s);
};

const BLEND = "That is a Blender file. Those can carry scripts, so I don't open them. In Blender choose File, Export, glTF 2.0 (.glb) and send me that.";
const KINDS = "I take .glb, .gltf (all in one file), .obj, .stl, .ply and .fbx.";

/** Whether the head of some bytes reads as text: no NUL, few control characters. */
const looksText = (b: Buffer): boolean => {
  const head = b.subarray(0, 8192);
  if (!head.length) return false;
  let odd = 0;
  for (const c of head) {
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32 && c !== 27)) odd += 1;
  }
  return odd / head.length < 0.02;
};

/**
 * What a model file is, from its bytes: the kind it claims by name must be what its first bytes say, or it is refused. The extension
 * only ever chooses WITHIN what the bytes allow (an .obj and a .gltf are both text; it is the bytes that must read as that kind).
 */
export function checkModelFile(name: string, bytes: Buffer): { ext: ModelExt } {
  const ext = extOfName(name);
  if (ext === "blend" || ext === "blend1" || starts(bytes, "BLENDER")) throw new IntakeError(BLEND);
  if (!(MODEL_EXTS as readonly string[]).includes(ext)) throw new IntakeError(ext ? `I can't take a .${ext.slice(0, 8).replace(/[^a-z0-9]/g, "")} file as a model. ${KINDS}` : `I could not tell what kind of file that is. ${KINDS}`);
  if (!bytes.length) throw new IntakeError("That file is empty.");
  const wrong = (): never => { throw new IntakeError(`That file is not really a .${ext}: what is inside is something else. Export it again from your 3D program and send it.`); };

  switch (ext as ModelExt) {
    case "glb": {
      if (!starts(bytes, "glTF") || bytes.length < 20 || bytes.readUInt32LE(4) !== 2) wrong();
      if (bytes.readUInt32LE(8) > bytes.length) throw new IntakeError("That .glb is cut short: the file is smaller than it says it is. Send it again.");
      // Its first chunk is the scene as JSON, and an address in it is opened by the program that reads it, on this server.
      const size = bytes.readUInt32LE(12);
      if (bytes.readUInt32LE(16) !== 0x4e4f534a || 20 + size > bytes.length) wrong();
      let g: { buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[] } | null;
      try { g = JSON.parse(bytes.subarray(20, 20 + size).toString("utf8")) as typeof g; } catch { return wrong(); }
      const named = (list: unknown): { uri?: unknown }[] => (Array.isArray(list) ? list as { uri?: unknown }[] : []);
      if ([...named(g?.buffers), ...named(g?.images)].some((x) => x?.uri !== undefined && !(typeof x.uri === "string" && x.uri.startsWith("data:")))) {
        throw new IntakeError("That .glb points at other files, and I only get the one. Export it with everything embedded.");
      }
      break;
    }
    case "gltf": {
      if (!looksText(bytes)) wrong();
      let j: unknown;
      try { j = JSON.parse(bytes.toString("utf8")); } catch { return wrong(); }
      const o = j as { asset?: { version?: unknown }; buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[] };
      if (!o || typeof o !== "object" || typeof o.asset?.version !== "string" || !o.asset.version.startsWith("2")) wrong();
      const outside = [...(o.buffers ?? []), ...(o.images ?? [])].some((x) => typeof x?.uri === "string" && !x.uri.startsWith("data:"));
      if (outside) throw new IntakeError("That .gltf points at other files (a .bin, pictures) that sit beside it, and I only get the one. Export it as .glb, or as a .gltf with everything embedded.");
      break;
    }
    case "obj": {
      if (!looksText(bytes)) wrong();
      const head = bytes.subarray(0, 200_000).toString("latin1");
      if (!/^v\s+-?[\d.]/m.test(head)) wrong();
      break;
    }
    case "stl": {
      const ascii = starts(bytes, "solid") && /facet\s+normal/.test(bytes.subarray(0, 2048).toString("latin1"));
      const binary = bytes.length >= 84 && bytes.length === 84 + 50 * bytes.readUInt32LE(80);
      if (!ascii && !binary) wrong();
      break;
    }
    case "ply": {
      if (!starts(bytes, "ply\n") && !starts(bytes, "ply\r\n")) wrong();
      break;
    }
    case "fbx": {
      if (!starts(bytes, "Kaydara FBX Binary") && !starts(bytes, "; FBX")) wrong();
      break;
    }
  }
  return { ext: ext as ModelExt };
}

/** An image as the first bytes show it: its kind, its size and whether any of it is see-through. */
export interface ImageFacts { ext: ImageExt; mime: string; width: number; height: number; alpha: boolean }

export function checkImageFile(name: string, bytes: Buffer): ImageFacts {
  const claimed = extOfName(name);
  const said = claimed === "jpeg" ? "jpg" : claimed;
  if (!bytes.length) throw new IntakeError("That file is empty.");
  let facts: ImageFacts | null = null;

  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) && bytes.length >= 33) {
    const colour = bytes[25]!;
    facts = { ext: "png", mime: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), alpha: colour === 4 || colour === 6 || bytes.includes("tRNS") };
  } else if (starts(bytes, [0xff, 0xd8, 0xff])) {
    let i = 2;
    let found: { w: number; h: number } | null = null;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      const m = bytes[i + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      const len = bytes.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { found = { h: bytes.readUInt16BE(i + 5), w: bytes.readUInt16BE(i + 7) }; break; }
      i += 2 + len;
    }
    if (found) facts = { ext: "jpg", mime: "image/jpeg", width: found.w, height: found.h, alpha: false };
  } else if (starts(bytes, "RIFF") && starts(bytes, "WEBP", 8) && bytes.length >= 30) {
    const kind = bytes.subarray(12, 16).toString("latin1");
    if (kind === "VP8X") facts = { ext: "webp", mime: "image/webp", width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3), alpha: (bytes[20]! & 0x10) !== 0 };
    else if (kind === "VP8 ") facts = { ext: "webp", mime: "image/webp", width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, alpha: false };
    else if (kind === "VP8L") {
      const b = bytes.readUInt32LE(21);
      facts = { ext: "webp", mime: "image/webp", width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1, alpha: ((b >> 28) & 1) === 1 };
    }
  }
  if (!facts) throw new IntakeError("I take pictures as PNG, JPEG or WebP, and that is not one of those.");
  if (said && said !== facts.ext) throw new IntakeError(`That file is called .${said.replace(/[^a-z0-9]/g, "")} but is really a ${facts.ext.toUpperCase()} picture. Save it as a ${facts.ext.toUpperCase()} and send it again.`);
  if (facts.width < 1 || facts.height < 1) throw new IntakeError("I could not read that picture. It may be damaged.");
  if (facts.width * facts.height > MAX_PIXELS) throw new IntakeError(`That picture is ${facts.width} by ${facts.height} pixels, which is more than I can use as a surface. Make it smaller (up to 8000 on a side) and send it again.`);
  return facts;
}

// ------------------------------------------------------------------------------------------------------------------- the intake run

const IMPORTS: Record<ModelExt, string[]> = {
  glb: ["import_scene.gltf"],
  gltf: ["import_scene.gltf"],
  obj: ["wm.obj_import", "import_scene.obj"],
  stl: ["wm.stl_import", "import_mesh.stl"],
  ply: ["wm.ply_import", "import_mesh.ply"],
  fbx: ["import_scene.fbx"],
};

/** The Python that takes one file in. `ext` is one of MODEL_EXTS, the rest are our own numbers. */
export function intakeScript(ext: ModelExt, o: { maxTris?: number; maxParts?: number } = {}): string {
  const kind = (MODEL_EXTS as readonly string[]).includes(ext) ? ext : "glb";
  const maxTris = Math.round(o.maxTris ?? MAX_TRIANGLES);
  const maxParts = Math.round(o.maxParts ?? MAX_PARTS);
  const ops = JSON.stringify(IMPORTS[kind]);
  return `# Written by X0 Bot's cinema bot to take one of a person's own models in. Fixed text: only the kind of file and our limits are put in.
import bpy, os, json, math
from mathutils import Vector

OUT = os.environ.get("CINEMA_OUT", "/tmp/cinema")
ASSETS = json.loads(os.environ.get("CINEMA_ASSETS", "{}"))
os.makedirs(OUT, exist_ok=True)
SRC = ASSETS.get("upload")
MAX_TRIS = ${maxTris}
MAX_PARTS = ${maxParts}

def say(d):
    print("cinema-intake: " + json.dumps(d))

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def read():
    last = "no way to read a ${kind} file in this Blender"
    for dotted in ${ops}:
        mod, op = dotted.split(".")
        if not hasattr(getattr(bpy.ops, mod), op):
            continue
        try:
            getattr(getattr(bpy.ops, mod), op)(filepath=SRC)
            return None
        except Exception as e:
            last = str(e)[:160]
    return last

if not SRC or not os.path.exists(SRC):
    say({"error": "missing"})
    raise SystemExit(0)
why = read()
if why:
    say({"error": "import", "why": why})
    raise SystemExit(0)

# Cameras and lights that came inside the file are not part of the thing.
for x in [x for x in bpy.data.objects if x.type in ("CAMERA", "LIGHT")]:
    bpy.data.objects.remove(x, do_unlink=True)
bpy.context.view_layer.update()

meshes = [x for x in bpy.data.objects if x.type == "MESH"]
if not meshes:
    say({"error": "empty"})
    raise SystemExit(0)
tris = 0
for x in meshes:
    x.data.calc_loop_triangles()
    tris += len(x.data.loop_triangles)
parts = len(bpy.data.objects)
if tris > MAX_TRIS or parts > MAX_PARTS:
    say({"refused": "tris" if tris > MAX_TRIS else "parts", "tris": tris, "parts": parts})
    raise SystemExit(0)

lo = [1e18, 1e18, 1e18]
hi = [-1e18, -1e18, -1e18]
for x in meshes:
    for c in x.bound_box:
        w = x.matrix_world @ Vector(c)
        for i in range(3):
            lo[i] = min(lo[i], w[i])
            hi[i] = max(hi[i], w[i])
size = [hi[i] - lo[i] for i in range(3)]
mid = [(hi[i] + lo[i]) / 2 for i in range(3)]

# One GLB of ours, textures packed in. Anything this build names differently is dropped from the call rather than refused.
try:
    if not hasattr(bpy.ops.export_scene, "gltf"):
        bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
    want = dict(filepath=os.path.join(OUT, "scene.glb"), export_format="GLB", export_apply=True, export_cameras=False, export_lights=False, export_animations=False)
    have = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in have})
except Exception as e:
    say({"error": "export", "why": str(e)[:160]})
    raise SystemExit(0)

# A small picture of it on a neutral ground, for the list. Failing to make one costs the picture, never the model.
thumb = True
try:
    # A model with no material of its own (an .stl, an .obj without its .mtl) is a mid grey, so it reads against the ground.
    plain = bpy.data.materials.new("plain")
    plain.use_nodes = True
    plain.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.42, 0.42, 0.44, 1.0)
    plain.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.6
    for x in meshes:
        if not any(slot.material for slot in x.material_slots):
            x.data.materials.append(plain)
    radius = max(0.5 * math.sqrt(sum(d * d for d in size)), 1e-4)
    ground_z = lo[2]
    bpy.ops.mesh.primitive_plane_add(size=radius * 14, location=(mid[0], mid[1], ground_z))
    g = bpy.context.view_layer.objects.active
    gm = bpy.data.materials.new("ground")
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    g.data.materials.append(gm)
    W = bpy.data.worlds.new("world")
    S.world = W
    W.use_nodes = True
    bg = W.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.8, 0.82, 0.86, 1.0)
    bg.inputs["Strength"].default_value = 0.55
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.2
    sun.angle = 0.15
    so = bpy.data.objects.new("sun", sun)
    S.collection.objects.link(so)
    so.rotation_euler = (math.radians(48), math.radians(8), math.radians(32))
    cd = bpy.data.cameras.new("camera")
    cd.lens = 50
    dist = radius / math.sin(math.atan(18.0 / 50.0)) * 1.12
    cd.clip_start = max(dist / 1000.0, 1e-4)
    cd.clip_end = dist * 40.0
    cam = bpy.data.objects.new("camera", cd)
    S.collection.objects.link(cam)
    d = Vector((0.9, -1.0, 0.62)).normalized()
    cam.location = Vector(mid) + d * dist
    cam.rotation_euler = (Vector(mid) - cam.location).to_track_quat("-Z", "Y").to_euler()
    S.camera = cam
    S.render.engine = "CYCLES"
    S.cycles.samples = 20
    try:
        S.view_settings.view_transform = "Standard"
    except Exception:
        pass
    try:
        S.cycles.denoiser = "OPENIMAGEDENOISE"
        S.cycles.use_denoising = True
    except Exception:
        S.cycles.use_denoising = False
    S.render.resolution_x = 320
    S.render.resolution_y = 320
    S.render.resolution_percentage = 100
    S.render.image_settings.file_format = "PNG"
    S.render.image_settings.color_mode = "RGB"
    S.render.filepath = os.path.join(OUT, "thumb")
    bpy.ops.render.render(write_still=True)
except Exception as e:
    thumb = False
    print("cinema: no thumbnail (", e, ")")
    try:
        img = bpy.data.images.new("thumb", 8, 8)
        img.filepath_raw = os.path.join(OUT, "thumb.png")
        img.file_format = "PNG"
        img.save()
    except Exception:
        pass

say({"ok": True, "tris": tris, "parts": parts, "size": [round(v, 4) for v in size], "thumb": thumb})
`;
}

export interface TakenIn {
  /** The model as the library keeps it: one GLB of ours, textures inside. */
  glb: Buffer;
  /** A little picture of it, or null when this build could not draw one. */
  thumb: Buffer | null;
  tris: number;
  parts: number;
  /** Metres, as brought in. */
  size: [number, number, number];
  ms: number;
}

const millions = (n: number): string => `${(n / 1_000_000).toFixed(1)} million`;

/**
 * One model in. `render` is the queued runner (blender.ts), so an intake waits its turn behind renders like any other run. A file that
 * cannot be taken in comes back as an IntakeError with the reason in words; never a log, never a path.
 */
export async function takeInModel(render: Render, file: { bytes: Buffer; ext: ModelExt }, o: { timeoutMs?: number } = {}): Promise<TakenIn> {
  const out = await render({
    script: intakeScript(file.ext),
    move: false,
    timeoutMs: o.timeoutMs ?? 150_000,
    files: { upload: { bytes: file.bytes, ext: file.ext } },
    wantGlb: true,
  });
  const log = out.log;
  const line = /cinema-intake: (\{.*\})\s*$/m.exec(log)?.[1];
  type Said = { ok?: boolean; error?: string; refused?: string; tris?: number; parts?: number; size?: number[]; thumb?: boolean };
  const said: Said | null = (() => { try { return line ? (JSON.parse(line) as Said) : null; } catch { return null; } })();

  if (said?.refused === "tris") throw new IntakeError(`That model has ${millions(said.tris ?? 0)} triangles, and I take up to ${millions(MAX_TRIANGLES)}. Make it lighter (a decimate or a lower-detail export) and send it again.`);
  if (said?.refused === "parts") throw new IntakeError(`That model is ${said.parts ?? 0} separate parts, and I take up to ${MAX_PARTS}. Join some of them in your 3D program and send it again.`);
  if (said?.error === "empty") throw new IntakeError("There is nothing to see in that file: it has no shapes in it.");
  if (said?.error === "import" || said?.error === "missing") throw new IntakeError(`I could not open that file as a .${file.ext}. It may be damaged, or saved in a way I can't read. Export it again as .glb and send that.`);
  if (said?.error === "export") throw new IntakeError("I opened the file but could not make a clean copy of it to keep. Export it again as .glb and send that.");
  if (!said?.ok) {
    throw new IntakeError(out.ok || !/stopped with code|wrote no picture/.test(out.error) ? "Taking that file in did not finish. It may be too heavy; try a simpler version." : "I could not open that file. It may be damaged. Export it again as .glb and send that.");
  }
  const glb = out.ok ? out.glb : undefined;
  if (!glb || !glb.length) throw new IntakeError("I opened the file but could not make a clean copy of it to keep. Export it again as .glb and send that.");
  const s = said.size ?? [0, 0, 0];
  return {
    glb,
    thumb: out.ok && said.thumb !== false ? (out.shots[0]?.bytes ?? null) : null,
    tris: Math.max(0, Math.round(said.tris ?? 0)),
    parts: Math.max(0, Math.round(said.parts ?? 0)),
    size: [Number(s[0]) || 0, Number(s[1]) || 0, Number(s[2]) || 0],
    ms: out.ms,
  };
}

/** A size as the scene model reads it: "0.52 x 0.55 x 0.91 m" (centimetres under a centimetre's worth, metres to two places above). */
export function sizeLine(size: readonly [number, number, number]): string {
  const f = (v: number): string => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : String(Math.round(v * 1000) / 1000));
  return `${f(size[0])} x ${f(size[1])} x ${f(size[2])} m`;
}
