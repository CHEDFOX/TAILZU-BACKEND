"""
THE BOT'S HEAD IN 3D, THE EXACT FIGURE, rendered from every angle (Blender, Cycles).

Everything is the art's own (geo.json, dumped from TAILZU-FRONTEND tools/media/brand/visor-icon/gen.mjs): the body is the art's
outline given depth, the ears and the antennas are the art's own outlines given a rounded thickness, and the visor sits on the
face where the art has it. The camera looks straight on without perspective, framed on the art's square, so the head facing
you IS the picture. The glass is not shaded here: it is painted afterwards with the art itself (compose.py), every colour's
own picture, through the texture coordinates the `uv` pass writes, so its colours, glow, lip and streaks are the art's.

  blender -b -P head3d.py -- <geo.json> <out dir> <samples> <frames: all | a,b,c> <size px> <mode: beauty | uv>

  beauty  the head lit as the art is (matte, deep black, a faint edge of light), the glass black
  uv      where each pixel of glass is in the art (R = across, G = down, B = how much of the pixel is glass), all else nothing
  antL    the left antenna alone, lit as in beauty, where the head does not hide it (antR: the right)
  head    the head without its antennas (only its coverage is used: what the antennas' cut must leave alone)

Frame i (0..251): yaw index j = i // 7 (0..35, j*10 degrees, the face turning to the screen's right), pitch index p = i % 7
(0..6, -45 + 15p degrees, the face tipping down for p > 3). Written as <out>/<i:04d>.png (and, for uv, <i:04d>.npy).
"""
import bpy, json, math, os, sys
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
GEO, OUT, SAMPLES, WHICH, SIZE, MODE = argv[0], argv[1], int(argv[2]), argv[3], int(argv[4]), argv[5]
geo = json.load(open(GEO))

CX, CY = 1000.5, 1109.0            # the head's middle in the art's 2000 frame
U = 1 / 1000                       # one art unit in Blender units
def to3(x, y): return ((x - CX) * U, -(y - CY) * U)
# The art's square (header-face.svg's viewBox, back in the 2000 frame): left, top and side.
SQ_L, SQ_T, SQ_W = 1000.5 - 1036.9 / 1.07589, 1102 - 1325.6 / 1.07589, 2073.7 / 1.07589

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.color_depth = "16" if MODE == "uv" else "8"
sc.view_settings.view_transform = "Raw" if MODE == "uv" else "Standard"
sc.view_settings.look = "None"
if MODE == "uv":
    sc.cycles.max_bounces = 0
    sc.cycles.filter_width = 0.01   # one coordinate per pixel, not a blend across the glass's edge
world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.0

# ---------------------------------------------------------------- the rig: pitch, then yaw, round the head's middle
pitch = bpy.data.objects.new("pitch", None); sc.collection.objects.link(pitch)
yaw = bpy.data.objects.new("yaw", None); sc.collection.objects.link(yaw); yaw.parent = pitch
def own(ob): ob.parent = yaw

# ---------------------------------------------------------------- materials
def emission(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree
    for n_ in list(t.nodes): t.nodes.remove(n_)
    em = t.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = (*rgb, 1); em.inputs[1].default_value = 1.0
    out = t.nodes.new("ShaderNodeOutputMaterial"); t.links.new(em.outputs[0], out.inputs[0])
    return m

def matte_black():
    # The art's black: no gloss, no coat; its shape shows only as a faint edge of light (sheen), as the art's rim does.
    m = bpy.data.materials.new("head"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1)
    b.inputs["Roughness"].default_value = 1.0
    for k, v in (("Specular IOR Level", 0.0), ("Specular", 0.0), ("Sheen Weight", 0.30), ("Sheen", 0.30), ("Sheen Roughness", 0.22)):
        if k in b.inputs: b.inputs[k].default_value = v
    return m

def glass_uv():
    m = bpy.data.materials.new("uv"); m.use_nodes = True; t = m.node_tree
    for n_ in list(t.nodes): t.nodes.remove(n_)
    tc = t.nodes.new("ShaderNodeTexCoord"); tc.object = yaw
    sep = t.nodes.new("ShaderNodeSeparateXYZ"); t.links.new(tc.outputs["Object"], sep.inputs[0])
    def lin(src, a, b):
        mul = t.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY_ADD"
        t.links.new(src, mul.inputs[0]); mul.inputs[1].default_value = a; mul.inputs[2].default_value = b
        return mul.outputs[0]
    u = lin(sep.outputs["X"], 1 / (U * SQ_W), (CX - SQ_L) / SQ_W)
    v = lin(sep.outputs["Z"], -1 / (U * SQ_W), (CY - SQ_T) / SQ_W)
    comb = t.nodes.new("ShaderNodeCombineXYZ"); t.links.new(u, comb.inputs[0]); t.links.new(v, comb.inputs[1]); comb.inputs[2].default_value = 1.0
    em = t.nodes.new("ShaderNodeEmission"); t.links.new(comb.outputs[0], em.inputs[0]); em.inputs[1].default_value = 1.0
    out = t.nodes.new("ShaderNodeOutputMaterial"); t.links.new(em.outputs[0], out.inputs[0])
    return m

if MODE == "uv":
    M_HEAD, M_GLASS = emission("none", (0, 0, 0)), glass_uv()
else:
    M_HEAD, M_GLASS = matte_black(), emission("glass0", (0, 0, 0))

def mesh(name, verts, faces, mat):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.update()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.data.materials.append(mat); own(ob)
    return ob

def slab(name, pts2d, half, round_, mat):
    """The art's outline (2000-frame points) as a solid `half` deep each way, its edges rounded by `round_`, upright on Y = 0."""
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "2D"; cu.fill_mode = "BOTH"
    sp = cu.splines.new("POLY"); sp.points.add(len(pts2d) - 1); sp.use_cyclic_u = True
    for i, (x, y) in enumerate(pts2d):
        X, Z = to3(x, y); sp.points[i].co = (X, Z, 0, 1)
    cu.extrude = max(0.0, half - round_); cu.bevel_depth = round_; cu.bevel_resolution = 6; cu.offset = -round_
    ob = bpy.data.objects.new(name, cu); sc.collection.objects.link(ob); ob.data.materials.append(mat)
    ob.rotation_euler = (math.radians(90), 0, 0); own(ob)
    return ob

def cut(name, pts2d, thick, mat):
    """The art's outline cut out as it is, `thick` deep, upright on Y = 0 (no rounding: a thin stalk's rounded edge folds over)."""
    vs = [(X, 0.0, Z) for X, Z in (to3(x, y) for x, y in pts2d)]
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], [list(range(len(vs)))]); me.update()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.data.materials.append(mat); own(ob)
    so = ob.modifiers.new("solid", "SOLIDIFY"); so.thickness = thick; so.offset = 0.0
    return ob

# ---------------------------------------------------------------- the body: the art's outline, round in depth
body = np.array(geo["body"], dtype=float)
EAR = lambda p: ((p[:, 0] < 300) | (p[:, 0] > 1701)) & (p[:, 1] > 950) & (p[:, 1] < 1320)
pts = body[~EAR(body)]
ang = np.arctan2(-(pts[:, 1] - CY), pts[:, 0] - CX)
rad = np.hypot(pts[:, 0] - CX, pts[:, 1] - CY) * U
o = np.argsort(ang); ang, rad = ang[o], rad[o]
def Rs(phi): return np.interp((np.asarray(phi) + np.pi) % (2 * np.pi) - np.pi, ang, rad, period=2 * np.pi)

DEPTH = 0.68                          # half the depth: the head seen side on is as round as it is tall
def front_y(X, Z):
    rn = np.hypot(X, Z) / Rs(np.arctan2(Z, X))
    return -DEPTH * np.sqrt(np.clip(1 - rn * rn, 0, 1))

NA, NP = 80, 320
verts, faces = [(0, -DEPTH, 0)], []
alphas = np.linspace(0, np.pi, NA + 1)
phis = np.linspace(-np.pi, np.pi, NP, endpoint=False)
for a in alphas[1:-1]:
    for ph in phis:
        r = float(Rs(ph)); verts.append((r * math.sin(a) * math.cos(ph), -DEPTH * math.cos(a), r * math.sin(a) * math.sin(ph)))
verts.append((0, DEPTH, 0)); last = len(verts) - 1
for j in range(NP): faces.append((0, 1 + (j + 1) % NP, 1 + j))
for i in range(NA - 2):
    for j in range(NP):
        a0 = 1 + i * NP + j; a1 = 1 + i * NP + (j + 1) % NP; faces.append((a0, a1, a1 + NP, a0 + NP))
base = 1 + (NA - 2) * NP
for j in range(NP): faces.append((base + j, base + (j + 1) % NP, last))
mesh("body", verts, faces, M_HEAD)

# ---------------------------------------------------------------- the ears: the art's own, a rounded tab each side
idx = np.nonzero(EAR(body))[0]
runs = np.split(idx, np.nonzero(np.diff(idx) != 1)[0] + 1)
if len(runs) > 2 and runs[0][0] == 0 and runs[-1][-1] == len(body) - 1:   # a run across the outline's start is one ear
    runs = [np.concatenate([runs[-1], runs[0]])] + runs[1:-1]
for k, run in enumerate(runs):
    e = body[run]
    if len(e) < 3: continue
    left = e[:, 0].mean() < CX
    inner = CX - 560 if left else CX + 560          # closed well inside the head
    poly = [tuple(p) for p in e] + [(inner, e[-1, 1]), (inner, e[0, 1])]
    ear = cut("ear%d" % k, poly, 0.26, M_HEAD)          # a solid tab of the exact outline, its edges then rounded
    bv = ear.modifiers.new("round", "BEVEL"); bv.width = 0.045; bv.segments = 6; bv.limit_method = "ANGLE"
    for p in ear.data.polygons: p.use_smooth = True

# ---------------------------------------------------------------- the antennas: the art's own outline, stalk and knob, round
for side in ("L", "R"):
    cut("ant" + side, [tuple(p) for p in geo["ant" + side]], 0.040, M_HEAD)
    kn = geo["KNOBS"][side]
    bpy.ops.mesh.primitive_uv_sphere_add(radius=kn["r"] * U, segments=48, ring_count=24)
    kb = bpy.context.active_object; kb.name = "knob" + side; X, Z = to3(*kn["c"]); kb.location = (X, 0, Z)
    for p in kb.data.polygons: p.use_smooth = True
    kb.data.materials.append(M_HEAD); own(kb)

# ---------------------------------------------------------------- the visor: the art's glass, laid on the face
V = geo["V"]
def visor_outline(n):
    l, r, t, s, bo, rt, rx = V["cx"] - V["hw"], V["cx"] + V["hw"], V["top"], V["side"], V["bottom"], V["rTop"], V["rx"]
    p = []
    def arc(cx, cy, ax, ay, a0, a1, m=40):
        for q in np.linspace(a0, a1, m): p.append((cx + ax * math.cos(q), cy + ay * math.sin(q)))
    arc(l + rt, t + rt, rt, rt, math.pi, 1.5 * math.pi)
    arc(r - rt, t + rt, rt, rt, 1.5 * math.pi, 2 * math.pi)
    arc(r - rx, s, rx, bo - s, 0, 0.5 * math.pi)
    arc(l + rx, s, rx, bo - s, 0.5 * math.pi, math.pi)
    closed = p + [p[0]]; dense = []
    for (x0, y0), (x1, y1) in zip(closed[:-1], closed[1:]):
        m = max(2, int(math.hypot(x1 - x0, y1 - y0) / 4))
        for u_ in np.linspace(0, 1, m, endpoint=False): dense.append((x0 + (x1 - x0) * u_, y0 + (y1 - y0) * u_))
    p = np.array(dense)
    vc = np.array([V["cx"], (t + bo) / 2])
    an = np.arctan2(p[:, 1] - vc[1], p[:, 0] - vc[0]); rr = np.hypot(p[:, 0] - vc[0], p[:, 1] - vc[1])
    o_ = np.argsort(an)
    q = np.linspace(-np.pi, np.pi, n, endpoint=False)
    return vc, q, np.interp(q, an[o_], rr[o_], period=2 * np.pi)

vc, vq, vr = visor_outline(640)
RINGS, THICK, DOME = 30, 0.014, 0.010
def vpoint(rho, i): return to3(vc[0] + rho * vr[i] * math.cos(vq[i]), vc[1] + rho * vr[i] * math.sin(vq[i]))
X0, Z0 = to3(*vc)
vv, vf = [(X0, float(front_y(X0, Z0)) - THICK - DOME, Z0)], []
for k in range(1, RINGS + 1):
    rho = k / RINGS
    for i in range(len(vq)):
        X, Z = vpoint(rho, i); vv.append((X, float(front_y(X, Z)) - THICK - DOME * (1 - rho * rho), Z))
n = len(vq)
for i in range(n): vf.append((0, 1 + i, 1 + (i + 1) % n))
for k in range(RINGS - 1):
    for i in range(n):
        a0 = 1 + k * n + i; a1 = 1 + k * n + (i + 1) % n; vf.append((a0, a0 + n, a1 + n, a1))
mesh("glass", vv, vf, M_GLASS)
lv, lf = [], []
for i in range(n):
    X, Z = vpoint(1.0, i); fy = float(front_y(X, Z)); lv += [(X, fy - THICK, Z), (X, fy + 0.02, Z)]
for i in range(n):
    a_, b_ = 2 * i, 2 * ((i + 1) % n); lf.append((a_, b_, b_ + 1, a_ + 1))
mesh("lip", lv, lf, M_GLASS)

# ---------------------------------------------------------------- one antenna alone, or the head alone
if MODE in ("antL", "antR"):
    keep = MODE[-1]
    for ob in sc.objects:
        if ob.name in ("ant" + keep, "knob" + keep): continue
        if ob.name.startswith(("ant", "knob")): ob.hide_render = True
        elif ob.type in ("MESH", "CURVE"): ob.is_holdout = True        # the head hides what it hides, and is not drawn
elif MODE == "head":
    for ob in sc.objects:
        if ob.name.startswith(("ant", "knob")): ob.hide_render = True

# ---------------------------------------------------------------- light (beauty only): a faint edge, from behind and above
if MODE != "uv":
    def area(name, loc, size, energy):
        L = bpy.data.lights.new(name, "AREA"); L.size = size; L.energy = energy
        ob = bpy.data.objects.new(name, L); sc.collection.objects.link(ob); ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 0)) - ob.location).to_track_quat("-Z", "Y").to_euler()
    area("key", (-2.6, -2.2, 2.8), 2.0, 30)
    area("rim", (2.4, 2.6, 2.0), 1.5, 34)
    area("rim2", (-2.4, 2.6, 0.8), 1.5, 16)

# ---------------------------------------------------------------- the camera: straight on, no perspective, the art's square
cam_d = bpy.data.cameras.new("cam"); cam_d.type = "ORTHO"; cam_d.ortho_scale = SQ_W * U
cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
cX, cZ = to3(SQ_L + SQ_W / 2, SQ_T + SQ_W / 2)
cam.location = (cX, -5.0, cZ); cam.rotation_euler = (math.radians(90), 0, 0)
cam_d.clip_start = 0.1; cam_d.clip_end = 20

# ---------------------------------------------------------------- frames
YAWS, PITCHES = 36, 7
frames = range(YAWS * PITCHES) if WHICH == "all" else [int(v) for v in WHICH.split(",")]
os.makedirs(OUT, exist_ok=True)
for i in frames:
    j, p = divmod(i, PITCHES)
    yaw.rotation_euler = (0, 0, math.radians(j * 10))
    pitch.rotation_euler = (math.radians(-45 + 15 * p), 0, 0)
    sc.render.filepath = os.path.join(OUT, "%04d.png" % i)
    bpy.ops.render.render(write_still=True)
    if MODE == "uv":                 # the 16-bit coordinates as floats too (<i>.npy, top row first): plain Python reads no 16-bit RGBA
        im = bpy.data.images.load(sc.render.filepath); im.colorspace_settings.name = "Non-Color"
        px = np.empty(SIZE * SIZE * 4, dtype=np.float32); im.pixels.foreach_get(px)
        np.save(os.path.join(OUT, "%04d.npy" % i), px.reshape(SIZE, SIZE, 4)[::-1].astype(np.float32))
        bpy.data.images.remove(im)
