"""
THE BOT'S HEAD IN 3D, rendered from every angle (Blender, Cycles). Built from the 2D art's own geometry (geo.json, dumped from
TAILZU-FRONTEND tools/media/brand/visor-icon/gen.mjs), so at rest it is the picture the app already draws.

  blender -b -P head3d.py -- <geo.json> <grade.json> <colour> <out dir> [samples] [frames: all | a,b,c]

Frame i (0..251): yaw index j = i // 7 (0..35, j*10 degrees, the face turning to the screen's right), pitch index p = i % 7
(0..6, -45 + 15p degrees, the face tipping down for p > 3). Written as <out>/<i:04d>.png, RGBA on a transparent ground.
"""
import bpy, json, math, sys
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
GEO, GRADE_FILE, COLOUR, OUT = argv[0], argv[1], argv[2], argv[3]
SAMPLES = int(argv[4]) if len(argv) > 4 else 48
WHICH = argv[5] if len(argv) > 5 else "all"
SIZE = int(argv[6]) if len(argv) > 6 else 192
MODE = argv[7] if len(argv) > 7 else "beauty"   # beauty: lit, the glass a neutral grey; mask: the glass white, all else nothing

geo = json.load(open(GEO))
grade = json.load(open(GRADE_FILE))["lit" if COLOUR == "red" else COLOUR]

CX, CY = 1000.5, 1109.0            # the head's middle in the art's 2000 frame
U = 1 / 1000                       # one art unit in Blender units
def to3(x, y):                     # the art's (x right, y down) to Blender's (X right, Z up), on the plane Y = 0
    return ((x - CX) * U, -(y - CY) * U)

def srgb(h):
    h = h.lstrip("#")[:6]
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c] + [1.0]

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False
try:
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
except Exception:
    pass
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "Standard"
sc.view_settings.look = "None"
sc.cycles.max_bounces = 6
sc.cycles.glossy_bounces = 3
sc.cycles.transparent_max_bounces = 4

world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.004, 0.004, 0.005, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0

# ---------------------------------------------------------------- the head's outline, as a radius at each angle
body = np.array(geo["body"], dtype=float)
# The ears are pads of their own: their stretch of the outline is bridged, so the round body has no ridge round it.
earL = body[(body[:, 0] < 300) & (body[:, 1] > 950) & (body[:, 1] < 1320)]
earR = body[(body[:, 0] > 1701) & (body[:, 1] > 950) & (body[:, 1] < 1320)]
keep = ~(((body[:, 0] < 300) | (body[:, 0] > 1701)) & (body[:, 1] > 950) & (body[:, 1] < 1320))
pts = body[keep]
ang = np.arctan2(-(pts[:, 1] - CY), pts[:, 0] - CX)
rad = np.hypot(pts[:, 0] - CX, pts[:, 1] - CY) * U
o = np.argsort(ang); ang, rad = ang[o], rad[o]
ang = np.concatenate([ang - 2 * np.pi, ang, ang + 2 * np.pi]); rad = np.concatenate([rad, rad, rad])
def R(phi):
    return np.interp(phi, ang, rad)
# smooth the radius a little (the trace is hand-drawn): a running mean over 720 angles
PH = np.linspace(-np.pi, np.pi, 1440, endpoint=False)
RR = R(PH)
k = 9
RRs = np.convolve(np.concatenate([RR[-k:], RR, RR[:k]]), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")
def Rs(phi):
    phi = (np.asarray(phi) + np.pi) % (2 * np.pi) - np.pi
    return np.interp(phi, PH, RRs, period=2 * np.pi)

DEPTH = 0.60                       # the head's half depth, front to back
def front_y(X, Z):                 # the head's front surface (towards the camera, -Y) over a point of the plane
    rn = np.hypot(X, Z) / Rs(np.arctan2(Z, X))
    return -DEPTH * np.sqrt(np.clip(1 - rn * rn, 0, 1))

def mesh(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.update()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.data.materials.append(mat)
    return ob

# ---------------------------------------------------------------- materials
def principled(name, base, rough, coat=0.0, coat_rough=0.05, emit=None, emit_k=0.0, spec=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = base
    b.inputs["Roughness"].default_value = rough
    for key in ("Specular IOR Level", "Specular"):
        if key in b.inputs: b.inputs[key].default_value = spec; break
    for key in ("Coat Weight", "Clearcoat"):
        if key in b.inputs: b.inputs[key].default_value = coat; break
    for key in ("Coat Roughness", "Clearcoat Roughness"):
        if key in b.inputs: b.inputs[key].default_value = coat_rough; break
    if emit is not None:
        for key in ("Emission Color", "Emission"):
            if key in b.inputs: b.inputs[key].default_value = emit; break
        if "Emission Strength" in b.inputs: b.inputs["Emission Strength"].default_value = emit_k
    return m

# Matte, deep black: no gloss, no coat. Its shape reads only as the art's does, a soft edge of light round it (sheen).
M_HEAD = principled("head", (0.0012, 0.0012, 0.0014, 1), 0.92, coat=0.0, spec=0.12)
_hb = M_HEAD.node_tree.nodes["Principled BSDF"]
for _k, _v in (("Sheen Weight", 0.35), ("Sheen Roughness", 0.4), ("Sheen", 0.35)):
    if _k in _hb.inputs: _hb.inputs[_k].default_value = _v
if "Sheen Tint" in _hb.inputs and getattr(_hb.inputs["Sheen Tint"], "type", "") == "RGBA": _hb.inputs["Sheen Tint"].default_value = (0.5, 0.5, 0.52, 1)
# The glass in grey: the bots' colours are laid on it afterwards (sheets.py), each from its own stops, as the art grades them.
red = [(0.30, 0.30, 0.30, 1), (0.25, 0.25, 0.25, 1), (0.16, 0.16, 0.16, 1), (0.21, 0.21, 0.21, 1)]
glow = (0.55, 0.55, 0.55, 1)
M_GLASS = principled("glass", red[1], 0.16, coat=1.0, coat_rough=0.03, emit=glow, emit_k=0.55, spec=0.6)
# The glass is lit from inside along its middle (the art's glow band): a ramp over its height, darker at the top and bottom.
nt = M_GLASS.node_tree
tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeValToRGB")
nt.links.new(tc.outputs["Object"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], ramp.inputs[0])
cr = ramp.color_ramp
z_top, z_bot = to3(0, geo["V"]["top"])[1], to3(0, geo["V"]["bottom"])[1]
def zf(z): return (z - z_bot) / (z_top - z_bot)
cr.elements[0].position = 0.0; cr.elements[0].color = red[2]
cr.elements[1].position = 1.0; cr.elements[1].color = red[0]
e = cr.elements.new(0.55); e.color = red[3]
b = nt.nodes["Principled BSDF"]
mapr = nt.nodes.new("ShaderNodeMapRange")
mapr.inputs["From Min"].default_value = z_bot; mapr.inputs["From Max"].default_value = z_top
nt.links.new(sep.outputs["Z"], mapr.inputs["Value"]); nt.links.new(mapr.outputs["Result"], ramp.inputs[0])
nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
gl = nt.nodes.new("ShaderNodeValToRGB"); gl.color_ramp.elements[0].color = (0, 0, 0, 1); gl.color_ramp.elements[1].color = (0, 0, 0, 1)
gl.color_ramp.elements[0].position = 0.12; gl.color_ramp.elements[1].position = 0.88
mid = gl.color_ramp.elements.new(0.5); mid.color = glow
nt.links.new(mapr.outputs["Result"], gl.inputs[0])
emit_in = b.inputs["Emission Color"] if "Emission Color" in b.inputs else b.inputs["Emission"]
nt.links.new(gl.outputs["Color"], emit_in)
M_LIP = principled("lip", (0.45, 0.45, 0.45, 1), 0.22, coat=0.6, spec=0.5)
if MODE == "mask":
    def flat(name, v):
        m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree
        for n_ in list(t.nodes): t.nodes.remove(n_)
        em = t.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = (v, v, v, 1); em.inputs[1].default_value = 1.0
        out = t.nodes.new("ShaderNodeOutputMaterial"); t.links.new(em.outputs[0], out.inputs[0])
        return m
    M_HEAD, M_GLASS, M_LIP = flat("h0", 0.0), flat("g1", 1.0), flat("l1", 1.0)

# ---------------------------------------------------------------- the rig: pitch, then yaw, round the head's middle
pitch = bpy.data.objects.new("pitch", None); sc.collection.objects.link(pitch)
yaw = bpy.data.objects.new("yaw", None); sc.collection.objects.link(yaw); yaw.parent = pitch
def own(ob): ob.parent = yaw

# ---------------------------------------------------------------- the body
NA, NP = 72, 256
verts, faces = [], []
alphas = np.linspace(0, np.pi, NA + 1)
phis = np.linspace(-np.pi, np.pi, NP, endpoint=False)
verts.append((0, -DEPTH, 0))
for a in alphas[1:-1]:
    for ph in phis:
        r = Rs(ph)
        verts.append((r * math.sin(a) * math.cos(ph), -DEPTH * math.cos(a), r * math.sin(a) * math.sin(ph)))
verts.append((0, DEPTH, 0))
last = len(verts) - 1
for j in range(NP): faces.append((0, 1 + (j + 1) % NP, 1 + j))
for i in range(NA - 2):
    for j in range(NP):
        a0 = 1 + i * NP + j; a1 = 1 + i * NP + (j + 1) % NP
        b0 = a0 + NP; b1 = a1 + NP
        faces.append((a0, a1, b1, b0))
base = 1 + (NA - 2) * NP
for j in range(NP): faces.append((base + j, base + (j + 1) % NP, last))
own(mesh("body", verts, faces, M_HEAD))

# ---------------------------------------------------------------- the ears: rounded pads, sunk into the sides
for side, e in (("L", earL), ("R", earR)):
    x0, x1, y0, y1 = e[:, 0].min(), e[:, 0].max(), e[:, 1].min(), e[:, 1].max()
    outer = x0 if side == "L" else x1
    inner = 1000.5 + (outer - 1000.5) * 0.80
    X0, Z0 = to3(min(outer, inner), y1); X1, Z1 = to3(max(outer, inner), y0)
    bpy.ops.mesh.primitive_cube_add(size=1)
    ob = bpy.context.active_object; ob.name = "ear" + side
    ob.location = ((X0 + X1) / 2, 0, (Z0 + Z1) / 2)
    ob.scale = (abs(X1 - X0), 0.30, abs(Z1 - Z0))
    bpy.ops.object.transform_apply(scale=True)
    bv = ob.modifiers.new("b", "BEVEL"); bv.width = 0.07; bv.segments = 10; bv.limit_method = "NONE"
    ob.data.materials.append(M_HEAD)
    for p in ob.data.polygons: p.use_smooth = True
    own(ob)

# ---------------------------------------------------------------- the antennas: a stalk and a knob each
def resample(p, n):
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    t = np.linspace(0, d[-1], n)
    return np.stack([np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1])], 1)

for side in ("L", "R"):
    a = np.array(geo["ant" + side], dtype=float)
    kn = geo["KNOBS"][side]; kc, kr = np.array(kn["c"]), kn["r"]
    foot = (a[0] + a[-1]) / 2
    tip = int(np.argmax(np.hypot(a[:, 0] - foot[0], a[:, 1] - foot[1])))
    s1, s2 = resample(a[: tip + 1], 120), resample(a[tip:][::-1], 120)
    c = (s1 + s2) / 2
    w = np.hypot(*(s1 - s2).T) / 2
    stalk = np.median(w[10:60]) * U
    inside = np.hypot(c[:, 0] - kc[0], c[:, 1] - kc[1]) < kr * 0.85
    c = c[: int(np.argmax(inside)) if inside.any() else len(c)]
    c = np.vstack([c, kc])
    d0 = c[0] - c[6]; d0 = d0 / np.linalg.norm(d0)
    c = np.vstack([c[0] + d0 * 90, c])            # sunk into the head
    c = resample(c, 48)
    cu = bpy.data.curves.new("ant" + side, "CURVE"); cu.dimensions = "3D"
    sp = cu.splines.new("POLY"); sp.points.add(len(c) - 1)
    for i, (x, y) in enumerate(c):
        X, Z = to3(x, y); sp.points[i].co = (X, 0.0, Z, 1)
    cu.bevel_depth = stalk; cu.bevel_resolution = 6; cu.use_fill_caps = True
    ob = bpy.data.objects.new("ant" + side, cu); sc.collection.objects.link(ob); ob.data.materials.append(M_HEAD)
    own(ob)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=kr * U, segments=48, ring_count=24)
    kb = bpy.context.active_object; X, Z = to3(*kc); kb.location = (X, 0, Z)
    for p in kb.data.polygons: p.use_smooth = True
    kb.data.materials.append(M_HEAD); own(kb)

# ---------------------------------------------------------------- the visor: the art's glass, laid on the face
V = geo["V"]
def visor_outline(n=720):
    l, r, t, s, bo, rt, rx, ry = V["cx"] - V["hw"], V["cx"] + V["hw"], V["top"], V["side"], V["bottom"], V["rTop"], V["rx"], V["ry"]
    p = []
    def arc(cx, cy, ax, ay, a0, a1, m=40):
        for q in np.linspace(a0, a1, m): p.append((cx + ax * math.cos(q), cy + ay * math.sin(q)))
    arc(l + rt, t + rt, rt, rt, math.pi, 1.5 * math.pi)
    arc(r - rt, t + rt, rt, rt, 1.5 * math.pi, 2 * math.pi)
    arc(r - rx, s, rx, (bo - s), 0, 0.5 * math.pi)
    arc(l + rx, s, rx, (bo - s), 0.5 * math.pi, math.pi)
    # the straight runs between the corners too, densely, or a radius read between two corners bulges
    closed = p + [p[0]]
    dense = []
    for (x0, y0), (x1, y1) in zip(closed[:-1], closed[1:]):
        m = max(2, int(math.hypot(x1 - x0, y1 - y0) / 4))
        for u in np.linspace(0, 1, m, endpoint=False): dense.append((x0 + (x1 - x0) * u, y0 + (y1 - y0) * u))
    p = np.array(dense)
    # as a radius at each angle round the visor's middle
    vc = np.array([V["cx"], (t + bo) / 2])
    an = np.arctan2(p[:, 1] - vc[1], p[:, 0] - vc[0]); rr = np.hypot(p[:, 0] - vc[0], p[:, 1] - vc[1])
    o = np.argsort(an); an, rr = an[o], rr[o]
    q = np.linspace(-np.pi, np.pi, n, endpoint=False)
    return vc, q, np.interp(q, an, rr, period=2 * np.pi)

vc, vq, vr = visor_outline(512)
RINGS = 28
THICK = 0.020                       # how far the glass stands off the face at its edge
DOME = 0.016                        # and how much more at its middle
vv, vf = [], []
def vpoint(rho, i):
    x = vc[0] + rho * vr[i] * math.cos(vq[i]); y = vc[1] + rho * vr[i] * math.sin(vq[i])
    X, Z = to3(x, y)
    return X, Z
X0, Z0 = to3(*vc)
vv.append((X0, float(front_y(X0, Z0)) - THICK - DOME, Z0))
for k in range(1, RINGS + 1):
    rho = k / RINGS
    for i in range(len(vq)):
        X, Z = vpoint(rho, i)
        vv.append((X, float(front_y(X, Z)) - THICK - DOME * (1 - rho * rho), Z))
n = len(vq)
for i in range(n): vf.append((0, 1 + i, 1 + (i + 1) % n))
for k in range(RINGS - 1):
    for i in range(n):
        a0 = 1 + k * n + i; a1 = 1 + k * n + (i + 1) % n
        vf.append((a0, a0 + n, a1 + n, a1))
glass = mesh("glass", vv, vf, M_GLASS); own(glass)
# its edge, the lip: a wall from the glass's rim down into the face
lv, lf = [], []
for i in range(n):
    X, Z = vpoint(1.0, i); fy = float(front_y(X, Z))
    lv.append((X, fy - THICK, Z)); lv.append((X, fy + 0.02, Z))
for i in range(n):
    a, b = 2 * i, 2 * ((i + 1) % n)
    lf.append((a, b, b + 1, a + 1))
lip = mesh("lip", lv, lf, M_LIP); own(lip)

# ---------------------------------------------------------------- lights
def area(name, loc, rot, size, size_y, energy, color=(1, 1, 1), shape="RECTANGLE", camera=False):
    L = bpy.data.lights.new(name, "AREA"); L.shape = shape; L.size = size; L.size_y = size_y; L.energy = energy; L.color = color
    ob = bpy.data.objects.new(name, L); sc.collection.objects.link(ob); ob.location = loc; ob.rotation_euler = rot
    ob.visible_camera = camera
    return ob

def aim(ob, target=(0, 0, 0)):
    from mathutils import Vector
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

# Lit as the art is: from the upper left, a soft edge of light round the top, and nothing that greys the black itself.
key = area("key", (-2.6, -3.0, 2.6), (0, 0, 0), 1.2, 1.2, 55); aim(key)
fill = area("fill", (3.0, -2.4, 0.2), (0, 0, 0), 1.5, 1.5, 6); aim(fill)
rim = area("rim", (2.2, 2.8, 2.0), (0, 0, 0), 1.0, 1.0, 260); aim(rim)
rim2 = area("rim2", (-2.4, 2.6, 1.0), (0, 0, 0), 1.0, 1.0, 140); aim(rim2)
top = area("top", (0, -0.6, 3.4), (0, 0, 0), 1.2, 1.2, 22); aim(top)
# two long thin strips in front, slanting 22 degrees, which the glass shows as its two streaks of light
for i, (x, w, a) in enumerate(((-0.30, 0.20, 120), (0.09, 0.07, 110))):
    s = area("streak%d" % i, (x * 6, -6.0, -0.05), (0, 0, 0), w * 6, 5.0, a)
    aim(s, (x * 0.6, 0, -0.05))
    s.rotation_euler.rotate_axis("Z", math.radians(-22))

# ---------------------------------------------------------------- the camera: framed on the art's square
sq_l, sq_r, sq_t, sq_b = 36.7, 1964.2, -130.1, 1797.3
LENS = 135.0
SENSOR = 36.0
width = (sq_r - sq_l) * U
match_y = -0.30                       # the plane the art is matched at: the face's front, near enough
dist = width * LENS / SENSOR
cam_d = bpy.data.cameras.new("cam"); cam_d.lens = LENS; cam_d.sensor_width = SENSOR; cam_d.sensor_fit = "HORIZONTAL"
cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
cX, cZ = to3((sq_l + sq_r) / 2, (sq_t + sq_b) / 2)
cam.location = (cX, match_y - dist, cZ)
cam.rotation_euler = (math.radians(90), 0, 0)

# ---------------------------------------------------------------- frames
YAWS, PITCHES = 36, 7
frames = range(YAWS * PITCHES) if WHICH == "all" else [int(v) for v in WHICH.split(",")]
import os
os.makedirs(OUT, exist_ok=True)
if MODE == "mask":
    for o_ in list(sc.objects):
        if o_.type == "LIGHT": bpy.data.objects.remove(o_)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    sc.cycles.samples = 8
for i in frames:
    j, p = divmod(i, PITCHES)
    yaw.rotation_euler = (0, 0, math.radians(j * 10))
    pitch.rotation_euler = (math.radians(-45 + 15 * p), 0, 0)
    sc.render.filepath = os.path.join(OUT, "%04d.png" % i)
    bpy.ops.render.render(write_still=True)
