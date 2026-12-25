"""
A WALL BOT, PHOTOGRAPHED (docs/wall3d.md): one look (tulmi/src/wall/look.ts, nine choices) built as a real toy in Blender and
rendered with Cycles on nothing, with its own soft shadow on the ground.

It runs inside Blender and nowhere else, in 3.4 (the server's) and in 4.x. The caller puts JOB in front of it, or gives a JSON file
as the last argument:

  {"out": "/dir", "width": 720, "height": 960, "samples": 48,
   "bots": [{"id": "milo", "look": {"colour": "moss", ...}, "frames": [{"wave": 0, "blink": 0}]}]}

"threads", "nice": how much of the machine it may have. "face": a square of the head is wanted too, cut from the first frame.

and gets <out>/<id>-<n>.png, one for each frame asked for (and <id>-face.png). Lengths: the head's radius is about 1 and the feet stand on y = 0; x is
to the viewer's right, y up, z towards the viewer (the root turns that into Blender's own axes).
"""
import bpy, json, math, os, sys, time, zlib
import numpy as np
from mathutils import Matrix, Vector

PI = math.pi
if "JOB" not in globals():
    JOB = json.load(open(sys.argv[-1]))
OUT = JOB.get("out") or os.environ.get("CINEMA_OUT") or "."

COLOURS = dict(moss="#5fa03c", clay="#d9562a", ochre="#e09a12", sea="#2f86c6", pine="#1f8568", plum="#a0489a", sand="#c39243", stone="#7b929b",
               coral="#f2543c", rose="#e34d85", teal="#12a8a4", navy="#3355b4", lilac="#9a7bf0", mint="#3cc48c", olive="#93a82a", night="#44445a")
# face: head, eyes, mouth, ears, antennae
FACE = dict(classic=("round", "one", "smile", "", "bl"), happy=("round", "two", "smile", "", "bl"), cutie=("square", "two", "smile", "round", "s"),
            chill=("round", "dots", "smile", "", ""), speedy=("oval", "visor", "line", "bolt", "bb"), cyclops=("round", "big", "o", "point", "l"),
            owl=("round", "owl", "o", "point", ""), robo=("square", "visor", "line", "bolt", "m"), grin=("round", "two", "open", "round", "bl"),
            shy=("oval", "dots", "smile", "", "l"), star=("round", "one", "smile", "", "ss"), boxy=("square", "two", "line", "", "bl"))
# body: neck radius, base radius, dots, dot size, dot strength
BODY = dict(classic=(.46, .74, "hex", .085, .95), smooth=(.46, .76, "", 0, 0), slim=(.40, .60, "grid", .07, .9), chunky=(.56, .86, "hex", .095, .95),
            round=(.52, .92, "hex", .075, .95), grid=(.46, .74, "grid", .08, .95), speckled=(.46, .74, "hex", .045, .95), spotted=(.46, .76, "ink", .11, .5))
HEM, NECK = .72, 2.02


# ------------------------------------------------------------------------------------------------ colour and matrices
def lin(h):
    if not isinstance(h, str):
        return np.array(h[:3], float)
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def mix(a, b, k):
    return lin(a) * (1 - k) + lin(b) * k


def xf(p=None, r=None, s=None):
    m = Matrix.Translation(p or (0, 0, 0))
    if r:
        m = m @ Matrix.Rotation(r[0], 4, "X") @ Matrix.Rotation(r[1], 4, "Y") @ Matrix.Rotation(r[2], 4, "Z")
    if s is not None:
        s = (s, s, s) if isinstance(s, (int, float)) else s
        m = m @ Matrix.Diagonal((s[0], s[1], s[2], 1))
    return m


def facing(p, d):
    """Standing at p, its own z along d, its own y as near up as it can be."""
    z = Vector(d).normalized()
    x = Vector((0, 1, 0)).cross(z).normalized()
    y = z.cross(x)
    m = Matrix.Identity(4)
    for i in range(3):
        m[i][0], m[i][1], m[i][2], m[i][3] = x[i], y[i], z[i], p[i]
    return m


# ------------------------------------------------------------------------------------------------ objects
def link(o, parent, m):
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.matrix_basis = m if m is not None else Matrix.Identity(4)
    return o


def group(parent=None, m=None, name="g"):
    return link(bpy.data.objects.new(name, None), parent, m)


def obj(mesh, material, parent, m=None, thick=0, fuzz=None):
    v, f, uv, wuv = mesh
    me = bpy.data.meshes.new("m")
    me.from_pydata([tuple(p) for p in v], [], [tuple(q) for q in f])
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    for name, a in (("uv", uv), ("w", wuv)):
        if a is not None:
            me.uv_layers.new(name=name).data.foreach_set("uv", np.asarray(a, np.float32).ravel())
    me.materials.append(material)
    me.update()
    o = link(bpy.data.objects.new("o", me), parent, m)
    if thick:
        mod = o.modifiers.new("t", "SOLIDIFY")
        mod.thickness, mod.offset, mod.use_even_offset = thick, 0, False
        b = o.modifiers.new("b", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = thick * .45, 3, "ANGLE", 1.0
    if fuzz:
        nap(o, *fuzz)
    return o


def nap(o, count, length, radius=.0022):
    """The fine loose fibres of a woollen thing, standing off it: what the eye reads as wool and not as plastic."""
    ps = o.modifiers.new("nap", "PARTICLE_SYSTEM").particle_system.settings
    ps.type, ps.count, ps.hair_step, ps.render_step, ps.display_step = "HAIR", count, 3, 3, 2
    ps.use_advanced_hair = True
    ps.normal_factor, ps.factor_random, ps.brownian_factor = length, length * .7, length * .25
    ps.root_radius, ps.tip_radius, ps.radius_scale = 1, .3, radius
    ps.use_modifier_stack = True
    ps.hair_length = length


def grid(fn, nu, nv, wrap=False, flip=False):
    """A surface from fn(u, v), both 0 to 1. `wrap`: u closes on itself. Two sets of UVs: 0 to 1, and in lengths (for the weave)."""
    cols = nu if wrap else nu + 1
    U, W = np.meshgrid(np.arange(cols) / nu, np.arange(nv + 1) / nv)
    P = np.stack([np.broadcast_to(np.asarray(a, float), U.shape) for a in fn(U, W)], -1)
    i, j = np.meshgrid(np.arange(nu), np.arange(nv))
    i, j = i.ravel(), j.ravel()
    c = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
    if flip:
        c = c[::-1]
    F = np.stack([(a % cols) + b * cols for a, b in c], -1)
    uv = np.stack([np.stack([a / nu, b / nv], -1) for a, b in c], 1)
    # how long it is each way, measured at its widest
    lu = np.linalg.norm(np.diff(np.concatenate([P, P[:, :1]], 1) if wrap else P, axis=1), axis=-1).sum(1).max()
    lv = np.linalg.norm(np.diff(P, axis=0), axis=-1).sum(0).max()
    return P.reshape(-1, 3), F, uv.reshape(-1, 2), (uv * [lu, lv]).reshape(-1, 2)


def cube(n, coords=None):
    """A cube's skin, its points shared at the edges: what every ball here is blown out of, so none has a pole."""
    V, F, base = [], [], 0
    ax = coords or [np.linspace(-1, 1, n + 1)] * 3
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for s in (-1, 1):
            X, Y = np.meshgrid(ax[b], ax[c])
            p = np.zeros(X.shape + (3,))
            p[..., a], p[..., b], p[..., c] = (ax[a][0] if s < 0 else ax[a][-1]), X, Y
            q = [base + j * X.shape[1] + i for j in range(X.shape[0] - 1) for i in range(X.shape[1] - 1)]
            w = X.shape[1]
            F += [(k, k + 1, k + w + 1, k + w) if s > 0 else (k, k + w, k + w + 1, k + 1) for k in q]
            V.append(p.reshape(-1, 3))
            base += X.size
    V = np.concatenate(V)
    _, first, inv = np.unique(np.round(V, 5), axis=0, return_index=True, return_inverse=True)
    return V[first], inv.reshape(-1)[np.array(F)]


_ball = {}


def ball(r=1, n=14):
    if n not in _ball:
        v, f = cube(n)
        v = np.tan(v * PI / 4)
        _ball[n] = (v / np.linalg.norm(v, axis=1, keepdims=True), f)
    v, f = _ball[n]
    return v * r, f, None, None


def rbox(w, h, d, r):
    half = np.array([w, h, d]) / 2
    r = min(r, half.min() * .98)
    e = 1 - np.cos(np.linspace(0, PI / 2, 6))
    ax = [np.concatenate([-h1 + r * e, np.linspace(-h1 + r, h1 - r, 5)[1:-1], (h1 - r * e)[::-1]]) for h1 in half]
    v, f = cube(0, ax)
    inn = np.clip(v, -half + r, half - r)
    q = v - inn
    ln = np.linalg.norm(q, axis=1, keepdims=True)
    return inn + q / np.maximum(ln, 1e-9) * r, f, None, None


def lathe(pts, n=72):
    """Turned about y. u = .5 is the front."""
    p = np.asarray(pts, float)

    def fn(U, W):
        k = W * (len(p) - 1)
        i = np.minimum(k.astype(int), len(p) - 2)
        q = p[i] + (p[i + 1] - p[i]) * (k - i)[..., None]
        a = PI + U * 2 * PI
        return q[..., 0] * np.sin(a), q[..., 1], q[..., 0] * np.cos(a)
    return grid(fn, n, len(p) - 1, True)


def torus(R, r, arc=2 * PI, nu=64, nv=14, wob=0):
    full = arc > 6.28

    def fn(U, W):
        a, b = U * arc, W * 2 * PI
        q = R + r * np.cos(b)
        return q * np.cos(a), q * np.sin(a), r * np.sin(b)
    return grid(fn, nu, nv, full)


def tube(pts, r, seg=40, nv=12, close=False, round_ends=True, curve=True):
    """A cord through the points; its ends are rounded over."""
    p = np.asarray(pts, float)
    if curve:
        q = np.concatenate([p[-1:], p, p[:2]]) if close else np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]])
        spans = len(p) if close else len(p) - 1
        t = np.linspace(0, spans, seg + 1)
        i = np.minimum(t.astype(int), spans - 1)
        f = (t - i)[:, None]
        a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
        c_ = .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)
    else:
        c_ = p
        seg = len(p) - 1
    rad = np.full(len(c_), float(r))
    if not close and round_ends:
        # two more rings at each end close it like the end of a finger
        T0, T1 = c_[0] - c_[1], c_[-1] - c_[-2]
        T0, T1 = T0 / np.linalg.norm(T0), T1 / np.linalg.norm(T1)
        th = np.linspace(PI / 2, 0, 6)[:-1]
        c_ = np.concatenate([[c_[0] + T0 * r * math.sin(x) for x in th], c_, [c_[-1] + T1 * r * math.sin(x) for x in th[::-1]]])
        rad = np.concatenate([[max(1e-4, r * math.cos(x)) for x in th], rad, [max(1e-4, r * math.cos(x)) for x in th[::-1]]])
    n = len(c_)
    if close:
        c_, rad, n = c_[:-1], rad[:-1], n - 1
        tan = np.roll(c_, -1, 0) - np.roll(c_, 1, 0)
    else:
        tan = np.gradient(c_, axis=0)
    tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-9)
    up = np.array([0, 0, 1.0]) if abs(tan[0][2]) < .9 else np.array([1.0, 0, 0])
    N = np.zeros_like(c_)
    for k in range(n):
        up = up - tan[k] * up.dot(tan[k])
        up /= max(np.linalg.norm(up), 1e-9)
        N[k] = up
    B = np.cross(tan, N)

    def fn(U, W):
        k = np.round(W * (n if close else n - 1)).astype(int) % n
        a = U * 2 * PI
        d = N[k] * np.cos(a)[..., None] + B[k] * np.sin(a)[..., None]
        P = c_[k] + d * rad[k][..., None]
        return P[..., 0], P[..., 1], P[..., 2]
    return grid(fn, nv, n if close else n - 1, True)


def cyl(r0, r1, h, n=48, edge=.02, cap=True):
    """Upright; r0 at the top. Its edges are eased."""
    e = min(edge, h * .45)
    a = np.linspace(0, PI / 2, 5)
    lo = [(max(1e-4, r1 - e + e * math.sin(x)), -h / 2 + e - e * math.cos(x)) for x in a]
    hi = [(max(1e-4, r0 - e + e * math.cos(x)), h / 2 - e + e * math.sin(x)) for x in a]
    p = lo + hi
    if cap:
        p = [(1e-4, -h / 2), (max(1e-4, (r1 - e) * .5), -h / 2)] + p + [(max(1e-4, (r0 - e) * .5), h / 2), (1e-4, h / 2)]
    return lathe(p, n)


def flat(points, material, parent, m=None, depth=.05, bevel=.02):
    """A flat shape cut out of something `depth` thick, its edges rounded."""
    cu = bpy.data.curves.new("c", "CURVE")
    cu.dimensions, cu.fill_mode, cu.extrude, cu.bevel_depth, cu.bevel_resolution = "2D", "BOTH", depth / 2, bevel, 4
    sp = cu.splines.new("POLY")
    sp.points.add(len(points) - 1)
    for q, (x, y) in zip(sp.points, points):
        q.co = (x, y, 0, 1)
    sp.use_cyclic_u = True
    cu.materials.append(material)
    return link(bpy.data.objects.new("c", cu), parent, (m or Matrix.Identity(4)) @ Matrix.Translation((0, 0, depth / 2)))


def bez(a, b, c, d, n=14):
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    a, b, c, d = (np.array(q, float) for q in (a, b, c, d))
    return [tuple(q) for q in a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3]


def star_pts(R, q):
    P = [(math.cos(PI / 2 + i * PI / 5) * (q if i % 2 else R), math.sin(PI / 2 + i * PI / 5) * (q if i % 2 else R)) for i in range(10)]
    # each point eased, as a moulded star's are
    out = []
    for i, p in enumerate(P):
        a, b = np.array(P[i - 1]), np.array(P[(i + 1) % 10])
        p = np.array(p)
        k = .22
        s, e = p + (a - p) * k, p + (b - p) * k
        out += [tuple(s * (1 - t) ** 2 + 2 * p * t * (1 - t) + e * t * t) for t in np.linspace(0, 1, 6)]
    return out


HEART = bez((0, -.27), (-.42, .02), (-.30, .34), (0, .14)) + bez((0, .14), (.30, .34), (.42, .02), (0, -.27))


# ------------------------------------------------------------------------------------------------ pictures painted on things
class Canvas:
    """A small paint box: coordinates as on a 1024 x 512 sheet, (0, 0) at the top left, drawn at twice that. RGB is linear."""

    def __init__(s, base, w=1024, h=512, k=2):
        s.w, s.h, s.k = w, h, k
        s.a = np.ones((h * k, w * k, 3), np.float32) * lin(base).astype(np.float32)

    def put(s, x0, y0, x1, y1, dist, colour, alpha=1):
        k = s.k
        i0, i1 = max(0, int((x0 - 2) * k)), min(s.w * k, int((x1 + 2) * k) + 1)
        j0, j1 = max(0, int((y0 - 2) * k)), min(s.h * k, int((y1 + 2) * k) + 1)
        if i1 <= i0 or j1 <= j0:
            return
        X, Y = np.meshgrid((np.arange(i0, i1) + .5) / k, (np.arange(j0, j1) + .5) / k)
        c = (np.clip(.5 - dist(X, Y) * k, 0, 1) * alpha)[..., None]
        s.a[j0:j1, i0:i1] = s.a[j0:j1, i0:i1] * (1 - c) + lin(colour) * c

    def rect(s, x, y, w, h, c, a=1, r=0):
        def d(X, Y):
            qx, qy = np.abs(X - x - w / 2) - w / 2 + r, np.abs(Y - y - h / 2) - h / 2 + r
            return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
        s.put(x, y, x + w, y + h, d, c, a)

    def oval(s, x, y, rx, ry, c, a=1):
        s.put(x - rx, y - ry, x + rx, y + ry, lambda X, Y: (np.hypot((X - x) / rx, (Y - y) / ry) - 1) * min(rx, ry), c, a)

    def ring(s, x, y, r, w, c, a=1):
        s.put(x - r - w, y - r - w, x + r + w, y + r + w, lambda X, Y: np.abs(np.hypot(X - x, Y - y) - r) - w / 2, c, a)

    def image(s, data=False):
        h, w = s.a.shape[:2]
        im = bpy.data.images.new("t", w, h, float_buffer=True)
        im.colorspace_settings.name = "Non-Color" if data else "Linear" if "Linear" in SPACES else "Linear Rec.709"
        px = np.ones((h, w, 4), np.float32)
        px[..., :3] = s.a[::-1]
        im.pixels.foreach_set(px.ravel())
        im.pack()
        return im


SPACES = [e.identifier for e in bpy.types.ColorManagedInputColorspaceSettings.bl_rna.properties["name"].enum_items]


def tile(kind, n=96):
    """One repeat of a cloth's surface, as a height: a knit's V, a twill's diagonal, a plain weave's over and under, a rib."""
    u, v = np.meshgrid((np.arange(n) + .5) / n, (np.arange(n) + .5) / n)
    if kind == "knit":
        x = np.abs(u - .5) * 2
        t = (v + .85 * x) % 1
        h = np.sqrt(np.clip(1 - ((x - .5) / .5) ** 2, 0, 1)) * np.sqrt(np.clip(np.sin(PI * t), 0, 1)) * (.86 + .14 * np.sin(18 * PI * (t + u * .6)))
    elif kind == "twill":
        h = .5 + .5 * np.sin(2 * PI * (u + v))
        h = h * (.75 + .25 * np.sin(2 * PI * v * 2) ** 2)
    elif kind == "weave":
        a, b = np.abs(np.sin(2 * PI * u)), np.abs(np.sin(2 * PI * v))
        over = np.sin(2 * PI * u) * np.sin(2 * PI * v) > 0
        h = np.where(over, np.sqrt(a) * (.55 + .45 * b), np.sqrt(b) * (.55 + .45 * a))
    else:
        h = np.sqrt(np.abs(np.sin(PI * u)))
    c = Canvas.__new__(Canvas)
    c.a = np.repeat(h[..., None], 3, -1).astype(np.float32)
    return c.image(True)


_tile = {}


# ------------------------------------------------------------------------------------------------ what things are made of
def put(bsdf, value, *names):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return bsdf.inputs[n]


def material(colour="#ffffff", rough=.4, coat=0, coat_rough=.1, sss=0, sheen=0, metal=0, glass=0, alpha=1, tex=None, weave=None, grain=0, grain_scale=60,
             emit=0, blush=None, mottle=0, spec=.5, ior=1.45):
    """One material. `weave`: (kind, repeats in a length of 1, depth). `grain`: a fine unevenness, as moulded and handled things have."""
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    nt = m.node_tree
    L = nt.links.new
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    c = tuple(lin(colour)) + (1,)
    base = put(b, c, "Base Color")
    put(b, rough, "Roughness")
    put(b, metal, "Metallic")
    put(b, spec, "Specular", "Specular IOR Level")
    put(b, ior, "IOR")
    put(b, coat, "Clearcoat", "Coat Weight")
    put(b, coat_rough, "Clearcoat Roughness", "Coat Roughness")
    put(b, glass, "Transmission", "Transmission Weight")
    put(b, alpha, "Alpha")
    src = None
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image, t.interpolation, t.extension = tex, "Cubic", "EXTEND"
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "uv"
        L(uv.outputs[0], t.inputs[0])
        src = t.outputs[0]
    if blush:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image, t.extension = blush[0], "EXTEND"
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "uv"
        L(uv.outputs[0], t.inputs[0])
        x = nt.nodes.new("ShaderNodeMixRGB")
        x.inputs[1].default_value, x.inputs[2].default_value = c, tuple(lin(blush[1])) + (1,)
        L(t.outputs[0], x.inputs[0])
        src = x.outputs[0]
    if mottle or grain:
        co = nt.nodes.new("ShaderNodeTexCoord")
        no = nt.nodes.new("ShaderNodeTexNoise")
        L(co.outputs["Object"], no.inputs["Vector"])
    if mottle:
        no.inputs["Scale"].default_value = 9
        no.inputs["Detail"].default_value = 8
        x = nt.nodes.new("ShaderNodeMixRGB")
        x.blend_type = "MULTIPLY"
        x.inputs[0].default_value = mottle
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = .3, .7
        r.color_ramp.elements[0].color = (.45, .45, .5, 1)
        L(no.outputs["Fac"], r.inputs[0])
        L(r.outputs[0], x.inputs[2])
        if src:
            L(src, x.inputs[1])
        else:
            x.inputs[1].default_value = c
        src = x.outputs[0]
    if src:
        L(src, base)
    if sss:
        put(b, sss, "Subsurface", "Subsurface Weight")
        r = put(b, (.16, .10, .08), "Subsurface Radius")
        if "Subsurface Color" in b.inputs:
            if src:
                L(src, b.inputs["Subsurface Color"])
            else:
                b.inputs["Subsurface Color"].default_value = c
        if "Subsurface Scale" in b.inputs:
            b.inputs["Subsurface Scale"].default_value = 1
    if sheen:
        put(b, sheen, "Sheen", "Sheen Weight")
        if "Sheen Tint" in b.inputs and b.inputs["Sheen Tint"].type == "VALUE":
            b.inputs["Sheen Tint"].default_value = .5
    if emit:
        put(b, c, "Emission", "Emission Color")
        put(b, emit, "Emission Strength")
    last = None
    if weave:
        kind, scale, depth = weave
        if kind not in _tile:
            _tile[kind] = tile(kind)
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "w"
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale * (1.25 if kind == "knit" else 1), 1)
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _tile[kind]
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = 1, depth
        L(uv.outputs[0], mp.inputs[0])
        L(mp.outputs[0], t.inputs[0])
        L(t.outputs[0], bp.inputs["Height"])
        last = bp
        # the hollows of the cloth are darker than its threads
        x = nt.nodes.new("ShaderNodeMixRGB")
        x.blend_type = "MULTIPLY"
        x.inputs[0].default_value = {"knit": .55, "twill": .35, "weave": .28}.get(kind, .4)
        cr = nt.nodes.new("ShaderNodeValToRGB")
        cr.color_ramp.elements[0].color, cr.color_ramp.elements[1].color = (.25, .25, .25, 1), (1.0, 1.0, 1.0, 1)
        cr.color_ramp.elements[1].position = .7
        L(t.outputs[0], cr.inputs[0])
        L(cr.outputs[0], x.inputs[2])
        if src:
            L(src, x.inputs[1])
        else:
            x.inputs[1].default_value = c
        L(x.outputs[0], base)
    if grain:
        n2 = nt.nodes.new("ShaderNodeTexNoise")
        n2.inputs["Scale"].default_value, n2.inputs["Detail"].default_value = grain_scale, 4
        L(co.outputs["Object"], n2.inputs["Vector"])
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = 1, grain
        L(n2.outputs["Fac"], bp.inputs["Height"])
        if last:
            L(last.outputs[0], bp.inputs["Normal"])
        last = bp
    if last:
        L(last.outputs[0], b.inputs["Normal"])
    return m


def skin_of(c, **o):
    """Soft vinyl: the light goes a little way in, and there is a satin skin over it."""
    return material(c, **{**dict(rough=.36, coat=.25, coat_rough=.22, sss=.10, grain=.0011, grain_scale=34), **o})


def plastic(c, **o):
    return material(c, **{**dict(rough=.22, coat=.6, coat_rough=.06), **o})


def rubber(c, **o):
    return material(c, **{**dict(rough=.55, sss=.03, grain=.0015, grain_scale=70), **o})


def metal(c, **o):
    return material(c, **{**dict(rough=.2, metal=1, grain=.0008, grain_scale=40), **o})


def cotton(c="#ffffff", **o):
    return material(c, **{**dict(rough=.9, sheen=.35, weave=("weave", 26, .0035), grain=.003, grain_scale=14, spec=.2), **o})


def denim(c, **o):
    return material(c, **{**dict(rough=.86, sheen=.2, weave=("twill", 34, .004), grain=.004, grain_scale=12, mottle=.35, spec=.2), **o})


def knit(c="#ffffff", scale=11, **o):
    return material(c, **{**dict(rough=.95, sheen=.6, weave=("knit", scale, .022), spec=.12), **o})


def rib(c, **o):
    return material(c, **{**dict(rough=.95, sheen=.5, weave=("rib", 14, .022), spec=.12), **o})


def felt(c, **o):
    return material(c, **{**dict(rough=1, sheen=.9, grain=.010, grain_scale=46, mottle=.10, spec=.1), **o})


def leather(c, **o):
    return material(c, **{**dict(rough=.48, coat=.12, coat_rough=.3, grain=.007, grain_scale=30, mottle=.25), **o})


# ------------------------------------------------------------------------------------------------ the bot
class Bot:
    def __init__(s, look, root):
        s.look, s.g = look, group(root, None, "bot")
        s.col = lin(COLOURS[look["colour"]])
        s.seed = zlib.crc32("".join(look.values()).encode()) % 1000
        s.skin = skin_of(s.col)
        s.deep = skin_of(s.col * .62)
        s.paper = mix(s.col, "#fff6e6", .74)
        s.bt, s.bb, s.dots, s.ds, s.da = BODY[look["body"]]
        s.hs, s.es, s.ms, s.er, s.an = FACE[look["face"]]
        s.lids, s.eyes, s.pupils, s.ants, s.sparks, s.shut = [], [], [], [], [], []
        s.body()
        s.clothes()
        s.limbs()
        s.head()
        s.hat()
        s.specs()
        s.extra()

    def M(s, mesh, m, p=None, r=None, k=None, parent=None, **o):
        return obj(mesh, m, parent or s.g, xf(p, r, k), **o)

    # ---- the body: a soft pear, its dots painted on it
    def rad(s, y, under=.55):
        u = np.clip((np.asarray(y, float) - .5) / (NECK - .5), 0, 1)
        r = s.bb + (s.bt - s.bb) * u ** 1.25
        r = r * np.sqrt(np.maximum(0, 1 - (1 - np.minimum(1, u / .16)) ** 2 * under))
        return np.where(u > .86, r * (1 - .30 * ((u - .86) / .14) ** 2), r)

    def fold(s, a, y):
        """How far a cloth stands off its own smooth shape there: slow creases, deeper towards the hem."""
        k, q = np.clip((1.75 - y) / 1.1, 0, 1), s.seed
        return s.crease * ((np.sin(a * 5 + q + y * 2.1) * .5 + np.sin(a * 9 - q * 2 + y * 4) * .3) * k * .030
                           + np.sin(y * 13 + np.sin(a * 2 + q) * 2.2) * .010 * np.clip(np.abs(np.sin(a)) * 1.3 - .2, 0, 1))

    crease = 1

    def over(s, a, y, off):
        """A point on what covers the body, `a` round from the front, at height y, off it."""
        a, y = np.asarray(a, float), np.asarray(y, float)
        r = s.rad(y, .05) + off + s.flare * np.clip((NECK - y) / 1.6, 0, 1) + s.fold(a, y)
        return r * np.sin(a), y, r * np.cos(a)

    flare = 0

    def shell(s, off, y0, y1, a0=-PI, a1=PI, nu=140, nv=56, puff=0):
        full = a1 - a0 > 6.28

        def fn(U, W):
            a, y = a0 + U * (a1 - a0), y0 + W * (y1 - y0)
            o = off + (puff * np.abs(np.sin(W * PI * 5)) ** .6 * (1 + .12 * np.sin(a * 11 + np.floor(W * 5) * 2)) if puff else 0)
            return s.over(a, y, o)
        return grid(fn, nu, nv, full)

    def patch(s, a0, a1, y0, y1, off, lift=.028, taper=0, n=26, rnd=.18):
        """A piece sewn on over the cloth: raised, its edge turned under."""
        def fn(U, W):
            # a square eased at its corners
            u, w = U * 2 - 1, W * 2 - 1
            x, y = u * np.sqrt(1 - rnd * w ** 2 * u ** 2 * .9), w * np.sqrt(1 - rnd * u ** 2 * w ** 2 * .9)
            e = np.minimum(1, (1 - np.maximum(np.abs(u), np.abs(w))) * n / 4)
            am, ah = (a0 + a1) / 2, (a1 - a0) / 2
            return s.over(am + x * ah * (1 - taper * W), (y0 + y1) / 2 + y * (y1 - y0) / 2, off - .012 + (lift + .012) * np.sqrt(np.maximum(0, 1 - (1 - e) ** 2)))
        return grid(fn, n * 2, n * 2)

    def body(s):
        y = np.linspace(.50, NECK, 60)
        r = s.rad(y)
        m = s.skin
        if s.look["top"] in ("none", "jacket", "overalls") and s.dots:
            c = Canvas(s.col)
            step = 92 if s.dots == "ink" else 84 if s.look["body"] == "speckled" else 66 if s.dots == "grid" else 70
            q = s.ds * 180
            ink = s.dots == "ink"
            for j in range(1, 9):
                if j * step * .9 >= 492:
                    break
                for i in range(-9, 10):
                    off = 0 if s.dots == "grid" else (j % 2) * .5
                    c.oval(512 + (i + off) * step * .82, j * step * .9, q * .82, q, s.col * .35 if ink else s.paper, .5 if ink else s.da)
            m = skin_of("#ffffff", tex=c.image())
        s.M(lathe(np.stack([r, y], -1), 96), m)
        s.M(ball(1, 20), s.skin, (0, .56, 0), None, (s.bb * .93, .13, s.bb * .93))
        s.M(cyl(.27, .33, .34), s.skin, (0, NECK + .02, 0))

    # ---- what is over it
    def clothes(s):
        top = s.look["top"]
        s.sleeve, s.sleeve_m, s.cuff_m, s.off = 0, None, None, 0
        if top == "none":
            return
        c0 = dict(tee="#f4ecd9", blacktee="#25252b", stripes="#f6efe0", hoodie="#2f2f37", pinkhoodie="#ee93b3", jacket="#35629f", puffer="#f0701c",
                  sweater="#d9921a", greensweater="#2f7a48", kurta="#f8efdc", saffron="#f09a1e", overalls="#3d70b8")[top]
        c1 = lin(c0)
        ink = lin("#16161a")
        G, M = s.g, s.M
        if top in ("sweater", "greensweater"):
            s.off, s.crease = .085, .75
            cv = Canvas(c0)
            for y in (150, 250):
                cv.rect(0, y, 1024, 40, "#fff1d4")
            wool, edge = knit("#ffffff", tex=cv.image()), rib(c1 * .92)
            M(s.shell(s.off, HEM + .06, NECK - .05), wool, thick=.05, fuzz=(13500, 0.010))
            M(torus(s.bb + s.off + .0, .062, nu=110), edge, (0, HEM + .05, 0), (PI / 2, 0, 0), (1, 1, 1.25), fuzz=(3750, 0.008))
            M(torus(s.bt * .84, .085), edge, (0, NECK - .06, 0), (PI / 2, 0, 0), fuzz=(2250, 0.008))
            s.sleeve, s.sleeve_m, s.cuff_m = .86, knit(c0), edge
        elif top in ("hoodie", "pinkhoodie"):
            s.off = .08
            fleece = cotton(c0, weave=("knit", 30, .006), sheen=.7, grain=.006, grain_scale=10)
            edge = rib(c1 * .9)
            M(s.shell(s.off, HEM + .05, NECK - .05), fleece, thick=.05)
            M(torus(s.bb + s.off, .055, nu=110), edge, (0, HEM + .04, 0), (PI / 2, 0, 0), (1, 1, 1.3))
            M(s.patch(-.62, .62, HEM + .17, HEM + .55, s.off + .02, .035, .30), fleece)
            # the hood, lying on the shoulders
            def hood(U, W):
                a, b = U * 2 * PI, W * 2 * PI
                k = .5 - .5 * np.cos(a)  # 0 at the front, 1 at the back
                R, r = .50 + .05 * k, .125 + .10 * k + .012 * np.sin(a * 7 + s.seed)
                q = R + r * np.cos(b)
                return q * np.sin(a), NECK - .10 + .06 * k + r * .95 * np.sin(b) - .10 * (1 - k), q * np.cos(a) * .96 - .05
            M(grid(hood, 110, 22, True), fleece)
            for x in (-1, 1):
                P = [s.over(x * .26, y, s.off + o) for y, o in ((1.84, .07), (1.70, .055), (1.55, .05), (1.42, .05))]
                M(tube(P, .021), cotton("#f7f2e8", weave=("rib", 60, .004)))
                M(tube([P[-1], s.over(x * .26, 1.36, s.off + .05)], .026, 4), metal("#d8d2c4"))
                M(torus(.032, .012), metal("#d8d2c4"), None, None, None).matrix_basis = facing(s.over(x * .26, 1.80, s.off + .075), (x * .26, .1, 1))
            s.sleeve, s.sleeve_m, s.cuff_m = .86, fleece, edge
        elif top == "puffer":
            s.off, s.crease = .05, .4
            shine = material(c0, rough=.34, coat=.35, coat_rough=.25, sheen=.2, grain=.012, grain_scale=9)
            M(s.shell(s.off, HEM, NECK - .05, puff=.095, nv=110), shine, thick=.03)
            M(torus(.42, .14), shine, (0, NECK - .05, 0), (PI / 2, 0, 0))
            zz = [s.over(0, y, s.off + .085) for y in np.linspace(HEM + .04, NECK - .1, 14)]
            if s.look["extra"] not in ("tie", "camera"):
                M(tube(zz, .022), metal("#d9d4c8", rough=.3))
                M(rbox(.05, .12, .03, .012), metal("#d9d4c8"), tuple(np.array(zz[-1]) + (0, -.02, .03)))
            s.sleeve, s.sleeve_m, s.cuff_m = .86, shine, shine
        elif top in ("kurta", "saffron"):
            s.off, s.flare, s.crease = .055, .12, 1.35
            y0, y1 = .38, NECK - .05
            thread = lin("#c98f2c" if top == "kurta" else "#fff0cc")
            cv = Canvas(c0)
            cv.rect(490, -6, 44, 218, thread, .9, 6)
            cv.rect(496, -6, 32, 212, c1 * 1.02, 1, 4)
            for yy, h in ((470, 9), (489, 5)):
                cv.rect(0, yy, 1024, h, thread, .95)
            for i in range(0, 1024, 16):
                cv.oval(i + 8, 482, 2.6, 2.6, thread)
            linen = cotton("#ffffff", tex=cv.image(), weave=("weave", 22, .005))
            M(s.shell(s.off, y0, y1), linen, thick=.03)
            for i in range(4):
                y = y1 - .13 - i * .15
                M(ball(.028, 8), plastic("#f3e3bd" if top == "kurta" else "#b8641a"), tuple(np.array(s.over(0, y, s.off + .025))))
            M(torus(s.bt * .80, .05), cotton(c1 * .97), (0, NECK - .05, 0), (PI / 2, 0, 0), (1, 1, 1.5))
            s.sleeve, s.sleeve_m, s.cuff_m = .86, cotton(c0, weave=("weave", 22, .005)), cotton(c1 * .95)
        elif top == "jacket":
            s.off = .075
            dn = denim(c0)
            gap = .22
            M(s.shell(s.off, HEM, NECK - .05, gap, 2 * PI - gap), dn, thick=.045)
            for y in (HEM + .02,):
                M(tube([s.over(a, y, s.off) for a in np.linspace(gap, 2 * PI - gap, 60)], .05, 120), denim(c1 * .9))
            for x in (-1, 1):
                M(tube([s.over(x * gap, y, s.off + .005) for y in np.linspace(HEM, NECK - .08, 12)], .036, 40), denim(c1 * .92))
                M(s.patch(x * .72 - .24, x * .72 + .24, 1.30, 1.56, s.off + .02, .03), dn)
                s.stitch([s.over(x * .72 + q, y, s.off + .056) for q, y in ((-.20, 1.33), (.20, 1.33), (.20, 1.53), (-.20, 1.53), (-.20, 1.33))])
                s.stitch([s.over(x * (gap + .085), y, s.off + .03) for y in np.linspace(HEM + .06, NECK - .2, 8)])
                M(cyl(.034, .034, .03), metal("#c98a4a"), None, None, None).matrix_basis = facing(s.over(x * .72, 1.545, s.off + .06), (x * .66, 0, 1)) @ xf(None, (PI / 2, 0, 0))
                for y in (1.05, 1.35, 1.65):
                    M(cyl(.036, .036, .03), metal("#c98a4a"), None, None, None).matrix_basis = facing(s.over(x * (gap + .035), y, s.off + .045), (x * .22, 0, 1)) @ xf(None, (PI / 2, 0, 0))
            # its collar, turned down and open at the front
            def collar(U, W):
                a = .42 + U * (2 * PI - .84)
                r = .40 + W * .17 + .02 * np.sin(a * 3)
                return r * np.sin(a), NECK + .06 - W ** 1.6 * .20, r * np.cos(a) * .98
            M(grid(collar, 70, 12), denim(c1 * .95), thick=.05)
            s.sleeve, s.sleeve_m, s.cuff_m = .86, dn, denim(c1 * .9)
        elif top == "overalls":
            s.off = .06
            dn = denim(c0)
            waist, dn_plain = 1.26, felt(c0, grain=.004)
            M(s.shell(s.off, .55, waist), dn, thick=.045)
            M(ball(1, 20), dn_plain, (0, .60, 0), None, (s.bb + s.off - .01, .20, s.bb + s.off - .01))
            M(torus(s.rad(waist) + s.off, .042, nu=100), denim(c1 * .92), (0, waist, 0), (PI / 2, 0, 0))
            s.stitch([s.over(a, waist - .075, s.off + .028) for a in np.linspace(-1.5, 1.5, 24)])
            M(s.patch(-.74, .74, waist - .06, 1.74, s.off - .02, .05, .16, rnd=.06), dn)
            M(s.patch(-.34, .34, 1.36, 1.60, s.off + .03, .03), denim(c1 * .95))
            s.stitch([s.over(a, y, s.off + .066) for a, y in ((-.29, 1.585), (-.29, 1.385), (.29, 1.385), (.29, 1.585))])
            for x in (-1, 1):
                b0 = s.over(x * .50, 1.66, s.off + .045)
                P = [b0, s.over(x * .52, 1.80, s.off + .03), s.over(x * .62, 1.95, s.off + .03), (x * (s.bt * .78), NECK + .02, 0), s.over(x * .62 + x * 1.9, 1.90, s.off + .02), s.over(x * 2.7, waist, s.off)]
                M(s.ribbon(P, .15, .035), dn)
                M(cyl(.055, .055, .04), metal("#e0b45c"), None, None, None).matrix_basis = facing(np.array(b0) + (0, .0, .03), (x * .4, .1, 1)) @ xf(None, (PI / 2, 0, 0))
        else:
            s.off = .05
            cv = Canvas(c0)
            if top == "stripes":
                for y in range(40, 512, 88):
                    cv.rect(0, y, 1024, 36, "#22356a")
            if top == "blacktee":
                cv.ring(512, 215, 26, 9, s.paper)
                cv.oval(512, 215, 11, 11, s.col)
            M(s.shell(s.off, HEM, NECK - .05), cotton("#ffffff", tex=cv.image()), thick=.032)
            M(torus(s.bt * .82, .042), rib("#22356a" if top == "stripes" else mix(c1, ink, .10)), (0, NECK - .08, 0), (PI / 2, 0, 0), (1, 1, 1.4))
            s.stitch([s.over(a, HEM + .055, s.off + .020) for a in np.linspace(-1.7, 1.7, 30)], mix(c1, ink, .25) if top != "blacktee" else "#55555e", .006)
            s.sleeve, s.sleeve_m, s.cuff_m = .5, cotton(c0), cotton("#22356a" if top == "stripes" else mix(c1, ink, .08))

    def ribbon(s, pts, w, t):
        """A strap through the points, flat against the body."""
        base = tube(pts, 1, 60, 16, round_ends=False)[0].reshape(-1, 16, 3)
        c = base.mean(1)
        d = np.gradient(c, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        out = c * [1, 0, 1] + [0, .25, 0] * (c[:, 1:2] > 1.95)
        out -= d * (out * d).sum(1, keepdims=True)
        out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
        side = np.cross(d, out)
        n = len(c)

        def fn(U, W):
            k = np.round(W * (n - 1)).astype(int)
            a = U * 2 * PI
            x, z = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .35 * w / 2, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .5 * t / 2
            P = c[k] + side[k] * x[..., None] + out[k] * z[..., None]
            return P[..., 0], P[..., 1], P[..., 2]
        return grid(fn, 28, n - 1, True)

    def stitch(s, pts, colour="#e8ad4e", r=.0095):
        """A line of sewing: short threads with gaps, as many as fit."""
        p = np.asarray(pts, float)
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        th = cotton(colour, weave=None, grain=0)
        V, F, n = [], [], 0
        for a in np.arange(.01, d[-1] - .035, .062):
            q = [[np.interp(t, d, p[:, i]) for i in range(3)] for t in (a, a + .02, a + .04)]
            v, f, _, _ = tube(q, r, 4, 6)
            V.append(v)
            F.append(np.asarray(f) + n)
            n += len(v)
        if V:
            s.M((np.concatenate(V), np.concatenate(F), None, None), th)

    # ---- arms, each turning at its shoulder; legs and shoes
    def limbs(s):
        s.arms, L, top = [], .80, s.look["top"]
        fat = {"puffer": .225, "sweater": .205, "greensweater": .205, "hoodie": .21, "pinkhoodie": .21}.get(top, .195)
        for x in (-1, 1):
            a = group(s.g, xf((x * (s.bt + .05), 1.74, .04)), "arm")
            bend = lambda t: (x * .075 * math.sin(t * PI) * 1.0, -t, .05 * t * t)
            s.M(tube([bend(t) for t in np.linspace(0, L, 6)], .132, 24, 20), s.skin, parent=a)
            hx, hy, hz = bend(L)
            s.M(ball(1, 14), s.skin, (hx, -L - .08, hz + .02), None, (.195, .225, .175), a)
            s.M(tube([(hx - x * .10, -L + .02, hz + .08), (hx - x * .19, -L - .01, hz + .13), (hx - x * .215, -L - .09, hz + .15)], .068, 10, 14), s.skin, parent=a)
            if s.sleeve:
                l, q = L * s.sleeve, s.seed + x
                P = np.array([bend(t) for t in np.linspace(-.05, l, 30)])

                def fn(U, W, P=P, l=l, q=q):
                    k = W * 29
                    i = np.minimum(k.astype(int), 28)
                    c = P[i] + (P[i + 1] - P[i]) * (k - i)[..., None]
                    b = U * 2 * PI
                    r = fat * (1.02 - .10 * W) * np.sqrt(np.clip(1 - (1 - np.minimum(1, W / .14)) ** 2, .02, 1))
                    if top == "puffer":
                        r = r * (.90 + .17 * np.abs(np.sin(W * PI * 4)) ** .6)
                    else:
                        r = r + .011 * np.sin(W * 21 + np.sin(b + q) * 2) * np.sin(W * PI) + (.03 * W if s.sleeve < .6 else 0)
                    return c[..., 0] + r * np.cos(b), c[..., 1], c[..., 2] - r * np.sin(b)
                s.M(grid(fn, 48, 60, True), s.sleeve_m, parent=a, thick=.035 if s.sleeve < .6 else 0, fuzz=(3750, 0.010) if top in ("sweater", "greensweater") else None)
                e = P[-1]
                if s.sleeve > .6:
                    s.M(torus(.145, .055), s.cuff_m, tuple(e), (PI / 2, 0, 0), (1, 1, 1.35), a)
                else:
                    s.M(torus(fat * .92 + .03, .022), s.cuff_m, tuple(e), (PI / 2, 0, 0), None, a)
                if top == "stripes":
                    s.M(torus(fat * .975 + .012, .03), cotton("#22356a"), tuple(bend(.22)), (PI / 2, 0, 0), (1, 1, 1.5), a)
            s.arms.append(a)
        lx = s.bb * .44
        for x in (-1, 1):
            if top == "overalls":
                # trousers: wide in the leg, turned up at the foot
                w = s.bb * .39
                s.M(tube([(x * lx, .72, 0), (x * lx * 1.03, .27, .01)], w, 14, 40, round_ends=False), denim("#3d70b8"))
                s.M(torus(w - .005, .034), denim(mix("#3d70b8", "#ffffff", .22)), (x * lx * 1.03, .30, .01), (PI / 2, 0, 0), (1, 1, 2.0))
            else:
                s.M(tube([(x * lx, .72, 0), (x * lx, .15, .01)], .178, 8, 28), s.skin)
            s.shoe(group(s.g, xf((x * lx, 0, 0), (0, x * .17, 0))), x)

    def shoe(s, f, x):
        k = s.look["shoes"]
        M = lambda *a, **o: s.M(*a, parent=f, **o)

        def last(W, H, D, zc, toe=.12):
            """The shape a shoe is made on: broad and high at the toe, flat underneath."""
            v, fa, _, _ = ball(1, 18)
            z = v[:, 2]
            p = np.stack([v[:, 0] * W * (1 + toe * z), np.where(v[:, 1] < 0, v[:, 1] * .35, v[:, 1]) * H * (1 - .22 * z), z * D + zc], -1)
            return p, fa, None, None

        def sole(c, h=.10, w=.265, d=.40, m=None):
            pts = []
            v = lambda a: (np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .85 * w * (1 + .10 * np.sin(a)), np.sin(a) * d + .11)

            def fn(U, W):
                a = U * 2 * PI
                X, Z = v(a)
                t = np.interp(W, [0, .12, .3, .7, .88, 1], [0, .93, 1, 1, .95, 0])
                y = np.interp(W, [0, .12, .3, .7, .88, 1], [0, 0, .25, .75, 1, 1]) * h
                return X * t, y, (Z - .11) * t + .11
            return M(grid(fn, 72, 40, True, True), m or rubber(c))
        if k == "none":
            M(last(.225, .20, .32, .09), s.skin, (0, .06, 0))
            return
        if k == "sandals":
            sole("#7a4a2a", .075, .25, .37, leather("#8a5732"))
            M(last(.20, .17, .30, .09), s.skin, (0, .11, 0))
            for z in (.0, .22):
                M(s.arch(.222, .20, z, .12), leather("#cf4b30"))
            M(rbox(.07, .06, .03, .01), metal("#d8b05a"), (x * .16, .235, .06), (0, 0, -x * .8))
            return
        if k == "boots":
            m = leather("#7c4a28", grain=.010)
            sole("#2c1c12", .12, .27, .41)
            M(last(.235, .27, .36, .11), m, (0, .14, 0))
            M(cyl(.215, .205, .42, edge=.05), m, (0, .40, -.02))
            M(torus(.195, .045), leather("#a5703f"), (0, .60, -.02), (PI / 2, 0, 0), (1, 1, 1.3))
            s.laces(f, "#e6c892", .50, .21)
            return
        if k == "rainboots":
            m = material("#ffbe14", rough=.10, coat=1, coat_rough=.03, sss=.06)
            sole("#e09a06", .10, .27, .41, material("#dd9a08", rough=.35, coat=.4))
            M(last(.24, .28, .365, .11), m, (0, .12, 0))
            M(cyl(.225, .205, .46, edge=.03), m, (0, .40, -.02))
            M(torus(.215, .034), material("#f0a90a", rough=.15, coat=1), (0, .62, -.02), (PI / 2, 0, 0))
            return
        c = dict(sneakers="#f6f0e4", blacksneakers="#26262c", hightops="#cf4527", bluetops="#2c6fc8")[k]
        high = k in ("hightops", "bluetops")
        up = cotton(c, weave=("weave", 34, .005)) if high else leather(c, grain=.003, mottle=.05)
        sole("#f7f4ec", .115, .262, .40)
        M(s.arch_line(.268, .405, .066), rubber(c if k != "sneakers" else s.col))
        M(last(.232, .25, .35, .10), up, (0, .13, 0))
        if high:
            M(cyl(.205, .20, .36, edge=.03), up, (0, .38, -.02))
            M(torus(.198, .032), cotton(lin(c) * .75), (0, .555, -.02), (PI / 2, 0, 0))
            # the rubber toe
            M(last(.20, .15, .16, .33, 0), rubber("#f7f4ec"), (0, .10, 0))
            M(cyl(.062, .062, .02), rubber("#f7f4ec"), (x * .205, .40, .02), (0, 0, PI / 2))
        else:
            M(torus(.185, .045), leather(lin(c) * .82), (0, .345, -.05), (PI / 2 - .12, 0, 0), (1, 1.05, 1.2))
        s.laces(f, "#ffffff" if k != "sneakers" else s.col, .50 if high else .36, .22 if high else .19)

    def arch(s, w, h, z, wide):
        def fn(U, W):
            a, b = U * PI, W * 2 * PI
            cx, cy = np.cos(a), np.sin(a)
            r = .022 * np.sign(np.sin(b)) * np.abs(np.sin(b)) ** .6
            return cx * (w + r), .06 + cy * (h + r), z + np.sign(np.cos(b)) * np.abs(np.cos(b)) ** .5 * wide / 2
        return grid(fn, 40, 20)

    def arch_line(s, w, d, y):
        P = [(np.sign(math.cos(a)) * abs(math.cos(a)) ** .85 * w * (1 + .10 * math.sin(a)), y, math.sin(a) * d + .11) for a in np.linspace(0, 2 * PI, 60)[:-1]]
        return tube(P, .012, 120, 8, True)

    def laces(s, f, c, top, z0):
        m = cotton(c, weave=("rib", 90, .003))
        n = 4 if top > .4 else 3
        for i in range(n):
            y = top - i * (.075 if top > .4 else .045)
            z = z0 + (max(0, i - 1) * .05 if top > .4 else i * .075 + .02) - (0 if top > .4 else 0)
            s.M(tube([(-.10, y - .012, z - .035), (0, y + .012, z + .012), (.10, y - .012, z - .035)], .021, 12, 10), m, parent=f)
        y, z = top + .03, z0 + .02
        for q in (-1, 1):
            s.M(tube([(0, y, z), (q * .09, y + .055, z + .03), (q * .15, y + .01, z + .05), (q * .08, y - .03, z + .04), (0, y, z + .01)], .016, 20, 8), m, parent=f)

    # ---- the head, one formula for round, oval and square: |x|^n + |y|^n + |z|^n = 1
    def su(s, x, y, o=0):
        k = 1 - abs(x / s.sx) ** s.n - abs(y / s.sy) ** s.n
        return max(k, .0001) ** (1 / s.n) * s.sz + o

    def nrm(s, x, y):
        z = s.su(x, y)
        q = lambda v, k: math.copysign(abs(v / k) ** (s.n - 1), v) / k
        return Vector((q(x, s.sx), q(y, s.sy), q(z, s.sz))).normalized()

    def lay(s, x, y, out=0):
        d = s.nrm(x, y)
        return facing(Vector((x, y, s.su(x, y))) + d * out, d)

    def on(s, pts, r, m, out=.004):
        return s.M(tube([(x, y, s.su(x, y, out)) for x, y in pts], r, 32, 12), m, parent=s.H)

    def ringat(s, y, k):
        P = []
        for a in np.linspace(0, 2 * PI, 97)[:-1]:
            c, q = math.cos(a), math.sin(a)
            lv = max(0, 1 - abs(y / (s.sy * k)) ** s.n) ** (1 / s.n)
            r = (abs(c) ** s.n + abs(q) ** s.n) ** (-1 / s.n)
            P.append((c * r * lv * s.sx * k, y, q * r * lv * s.sz * k))
        return P

    def dome(s, y0, k, squash=1, wob=0):
        """The head's own shape above y0, k times as big: what a cap is made on."""
        def fn(U, W):
            a = U * 2 * PI
            top = s.sy * k
            y = y0 + (top - y0) * np.sin(W * PI / 2)
            c, q = np.cos(a), np.sin(a)
            lv = np.clip(1 - np.abs(y / top) ** s.n, 0, 1) ** (1 / s.n)
            r = (np.abs(c) ** s.n + np.abs(q) ** s.n) ** (-1 / s.n) * lv
            r = r * (1 + wob * np.sin(a * 5 + s.seed) * np.sin(W * PI))
            return -c * r * s.sx * k, y0 + (y - y0) * squash, q * r * s.sz * k
        return grid(fn, 120, 40, True)

    def head(s):
        hs, es, ms = s.hs, s.es, s.ms
        s.H = group(s.g, xf((0, 2.92, 0)), "head")
        s.n = 4.6 if hs == "square" else 2.15
        s.sx, s.sy, s.sz = {"oval": (.90, 1.05, .92), "square": (.95, .86, .84)}.get(hs, (1, .94, .92))
        H, M, sx, sy = s.H, s.M, s.sx, s.sy
        my = {"big": -.56, "one": -.50, "owl": -.42, "visor": -.44}.get(es, -.36)
        s.my = my
        # the head, its cheeks warmed
        v, f = ball(1, 72)[:2]
        if hs == "square":
            c, f = cube(72)
            c = np.tan(c * PI / 4)
            v = c / np.linalg.norm(c, axis=1, keepdims=True)
        r = (np.abs(v) ** s.n).sum(1) ** (-1 / s.n)
        v = v * r[:, None] * [s.sx, s.sy, s.sz]
        uv = np.where(v[:, 2:3] > .02, v[:, :2] * [.45, .45] + .5, 0)[np.asarray(f)].reshape(-1, 2)
        k = 256
        X, Y = np.meshgrid(((np.arange(k) + .5) / k - .5) / .45, (.5 - (np.arange(k) + .5) / k) / .45)
        cx, cy = (.66 if es == "owl" else .60) * sx, my + (.08 if es in ("two", "dots") else .13)
        c = Canvas.__new__(Canvas)
        warm = sum(np.exp(-(((X - q * cx) / .17) ** 2 + ((Y - cy) / .14) ** 2)) for q in (-1, 1)) * .55
        warm[0, :] = warm[-1, :] = warm[:, 0] = warm[:, -1] = 0
        c.a = np.repeat(warm[..., None], 3, -1).astype(np.float32)
        s.M((v, f, uv, None), skin_of(s.col, blush=(c.image(True), "#ff4f68")), parent=H)
        s.dark = material("#0d0508", rough=.03, coat=1, coat_rough=.0, spec=.8)
        s.white = material("#fbf8f4", rough=.08, coat=1, coat_rough=.01, sss=.08)
        s.spark = material("#ffffff", rough=1, emit=2.2)
        ex = .36 if hs == "square" else .345
        if es in ("one", "big"):
            s.eye(0, .10 if es == "big" else .12, .50 if es == "big" else .44, .50 if es == "big" else .45, True)
        elif es == "two":
            for q in (-1, 1):
                s.eye(q * ex, .06, .165, .215)
        elif es == "owl":
            for q in (-1, 1):
                s.eye(q * .37, .10, .315, .325, True)
        elif es == "dots":
            shy = s.look["face"] == "shy"
            for q in (-1, 1):
                s.eye(q * .33, .04, .10 if shy else .12, .125 if shy else .15)
        else:
            s.visor()
        lip = material(s.col * .10, rough=.45)
        inside = material("#4a0a18", rough=.25, coat=.6)
        if ms == "smile":
            w = .13 if es == "dots" else .17
            s.on([(q * w, my + q * q * .075 - .03) for q in np.linspace(-1, 1, 9)], .025, lip, -.004)
        elif ms == "line":
            s.on([(-.17, my), (0, my - .012), (.17, my)], .026, lip, -.004)
        elif ms == "o":
            obj(ball(1, 14), inside, H, s.lay(0, my) @ xf(None, None, (.072, .085, .025)))
            obj(torus(1, .22), s.skin, H, s.lay(0, my) @ xf(None, None, (.082, .096, .10)))
        else:
            P = bez((-.24, .09), (-.10, .035), (.10, .035), (.24, .09)) + bez((.24, .09), (.22, -.20), (-.22, -.20), (-.24, .09), 24)
            flat(P, inside, H, s.lay(0, my, -.02), .015, .012)
            obj(ball(1, 14), material("#f0606e", rough=.35, coat=.5, sss=.1), H, s.lay(0, my) @ xf((0, -.062, .012), None, (.115, .052, .030)))
            obj(rbox(.27, .055, .03, .02), s.white, H, s.lay(0, my) @ xf((0, .045, .015)))
        if es in ("two", "dots"):
            t = .03 if s.look["face"] == "shy" else 0
            for q in (-1, 1):
                s.on([(q * ex - .085, .385 + q * t), (q * ex, .41), (q * ex + .085, .385 - q * t)], .021, lip, 0)
        s.phones = s.look["hat"] == "headphones"
        inner = skin_of(mix(s.col, "#ff9aa2", .55))
        if not s.phones:
            for q in (-1, 1):
                if s.er == "round":
                    y = (1.0 if hs == "square" else .62) * sy
                    v, f = ball(1, 18)[:2]
                    cup = np.where((v[:, 2:3] > 0) & (np.hypot(v[:, 0:1], v[:, 1:2]) < .72), .35, 1.0)
                    M((v * np.concatenate([np.ones((len(v), 2)), cup], 1), f, None, None), s.skin, (q * .80 * sx, y, -.05), None, (.28, .28, .17), H)
                    M(ball(), inner, (q * .80 * sx, y, -.02), None, (.185, .185, .085), H)
                elif s.er == "point":
                    for m, w, h, z, o in ((s.skin, .27, .62, -.02, 0), (inner, .165, .44, .075, -.03)):
                        def ear(U, W, w=w, h=h):
                            a = U * 2 * PI
                            r = w * (1 - W) ** .72 * (1 - .0 * W)
                            return r * np.cos(a), (W - .5) * h, r * np.sin(a) * .62
                        M(grid(ear, 40, 24, True, True), m, (q * .60 * sx, (.93 + o) * sy, z), (0, 0, -q * .42), None, H)
                else:
                    M(cyl(.175, .175, .20, edge=.045), s.deep, (q * (sx + .05), 0, 0), (0, 0, PI / 2), None, H)
                    M(cyl(.115, .115, .06, edge=.02), s.skin if s.er != "bolt" else metal("#d5d2c8"), (q * (sx + .155), 0, 0), (0, 0, PI / 2), None, H)
                    if s.er == "bolt":
                        M(rbox(.03, .15, .03, .008), rubber("#2a2a30"), (q * (sx + .188), 0, 0), None, None, H)
        s.antennae()

    def eye(s, x, y, rx, ry, big=False):
        """An eye set in the head: a ball under a clear skin, an iris with a grain to it, and lids of its own that close."""
        m = s.lay(x, y)
        if big:
            z = .17
            e = group(s.H, m @ xf(None, None, (rx, ry, z)), "eye")
            obj(ball(1, 26), s.white, e)
            p = group(e, None, "pupil")
            # the iris and the pupil are laid on the ball as caps of it, so they turn with a look
            c = Canvas("#000000", 256, 256, 2)
            X, Y = np.meshgrid(np.linspace(-1, 1, 512), np.linspace(-1, 1, 512))
            R, A = np.hypot(X, Y), np.arctan2(Y, X)
            rng = np.random.RandomState(s.seed)
            ray = sum(rng.rand() * np.cos(A * int(rng.randint(8, 60)) + rng.rand() * 6) for _ in range(14)) / 5
            hue, k = mix(s.col, "#5a2c12", .45), np.clip((R - .70) / .28, 0, 1)
            iris = (hue[None, None] * (.45 + 1.1 * k[..., None])) * (1 + .35 * ray[..., None])
            iris *= np.clip((1.02 - R) / .10, .12, 1)[..., None]
            c.a = np.where(R[..., None] < .72, .0035, np.clip(iris, 0, 1)).astype(np.float32)

            def cap(U, W, A0=.62):
                a, t = U * 2 * PI, W * A0
                return np.sin(t) * np.cos(a) * 1.012, np.sin(t) * np.sin(a) * 1.012, np.cos(t) * 1.012
            g = grid(cap, 64, 14, True)
            v = g[0][np.asarray(g[1])].reshape(-1, 3)
            q = math.sin(.62) * 1.012 * 2
            obj((g[0], g[1], v[:, :2] / q + .5, None), material("#ffffff", rough=.04, coat=1, coat_rough=0, tex=c.image(), spec=.7), p)
            for a, b, r in ((-.24, .27, .115), (.20, -.22, .055)):
                s.sparks.append(obj(ball(1, 10), s.spark, p, xf((a, b, math.sqrt(1 - a * a - b * b) * 1.01), None, (r, r, .10))))
            s.pupils.append(p)

            def lid(U, W, a0, a1, k):
                b, f = (U - .5) * PI * .985, a0 + W * (a1 - a0)
                return np.sin(b) * k, np.cos(b) * np.sin(f) * k, np.cos(b) * np.cos(f) * k
            obj(grid(lambda U, W: lid(U, W, .92, 2.0, 1.075), 48, 16), s.skin, e, thick=.05)
            up = obj(grid(lambda U, W: lid(U, W, .92, 3.0, 1.055), 48, 16), s.skin, e, thick=.045)
            s.lids.append(up)
            f = -.62
            lash = [(math.sin(b) * 1.10, math.cos(b) * math.sin(f) * 1.10, math.cos(b) * math.cos(f) * 1.10) for b in np.linspace(-1.12, 1.12, 13)]
            c = obj(tube(lash, .050, 40, 12), material(s.col * .10, rough=.45), e)
            c.hide_render = True
            s.shut.append(c)
            # the rim it sits in
            obj(torus(1.0, .062, nu=80), s.skin, s.H, m @ xf((0, 0, .0), None, (rx * 1.0, ry * 1.0, .55)))
        else:
            e = group(s.H, m, "eye")
            obj(ball(1, 20), s.dark, e, xf(None, None, (rx, ry, .078)))
            obj(ball(1, 10), s.spark, e, xf((-rx * .28, ry * .36, .066), None, (rx * .27, ry * .21, .020)))
            if rx > .13:
                obj(ball(1, 10), s.spark, e, xf((rx * .32, -ry * .36, .062), None, (rx * .13, ry * .11, .016)))
            s.eyes.append((e, m))
            # closed: a soft curve in place of the eye
            c = s.on([(x + q * rx * 1.05, y - .02 + (1 - q * q) * ry * .42) for q in np.linspace(-1, 1, 9)], .024, material(s.col * .10, rough=.45), 0)
            c.hide_render = True
            s.shut.append(c)

    def visor(s):
        sup = lambda a, w, h: (math.copysign(abs(math.cos(a)) ** (1 / 3), math.cos(a)) * w, .09 + math.copysign(abs(math.sin(a)) ** (1 / 3), math.sin(a)) * h)
        n, R = 96, 18
        V, F = [], []
        for j in range(R + 1):
            for i in range(n):
                x, y = sup(i / n * 2 * PI, s.sx * .785 * j / R, .27 * j / R)
                y = .09 + (y - .09)
                V.append((x, y, s.su(x, y, .035)))
        F = [(j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n) for j in range(R) for i in range(n)]
        s.M((np.array(V), np.array(F), None, None), material("#0b0710", rough=.04, coat=1, coat_rough=0, spec=.8), parent=s.H)
        P = [sup(a, s.sx * .79, .285) for a in np.linspace(0, 2 * PI, 97)[:-1]]
        s.M(tube([(x, y, s.su(x, y, .025)) for x, y in P], .04, 200, 14, True), s.deep, parent=s.H)
        glow = material(mix(s.col, "#fffaf0", .80), rough=1, emit=2.4)
        for q in (-1, 1):
            m = s.lay(q * .29, .09, .040)
            e = group(s.H, m, "eye")
            obj(tube([(0, -.05, 0), (0, .05, 0)], .072, 6, 24), glow, e, xf(None, None, (1, 1, .25)))
            s.eyes.append((e, m))

    def antennae(s):
        hat, n, sx, sy = s.look["hat"], s.n, s.sx, s.sy
        out = hat not in ("none", "halo", "flower")
        tip = plastic(mix(s.paper, "#ffc94a", .6), sss=.1)

        def ant(x, kind):
            q = 1 if x > 0 else -1
            X = q * .62 * sx if out and x else x * sx
            y0 = sy * max(.05, 1 - abs(X / sx) ** n) ** (1 / n)
            m = xf((X, y0 - .04, -.02))
            a = group(s.H, m, "ant")
            P = [(0, 0, 0), (q * .03, .30, 0), (q * .20, .52, .02), (q * .44, .48, .04)] if kind == "l" else [(0, 0, 0), (q * -.03, .22, 0), (q * .07, .40, 0), (q * .05, .60, .02)]
            if not x:
                P = [(0, p[1], p[2]) for p in P]
            s.M(tube(P, .050, 40, 16), s.skin, parent=a)
            s.M(torus(.062, .032), s.skin, (0, .035, 0), (PI / 2, 0, 0), None, a)
            e = P[3]
            if kind == "s":
                flat(star_pts(.18, .085), tip, a, xf((e[0], e[1] + .04, e[2] - .04)), .05, .024)
            else:
                s.M(ball(.108, 14), tip, e, parent=a)
            s.ants.append((a, m))
        if s.phones:
            return
        if s.an == "bl":
            ant(-.36, "b"), ant(.34, "l")
        elif s.an == "l":
            ant(.30, "l")
        elif s.an == "ss":
            ant(-.32, "s"), ant(.32, "s")
        elif s.an == "bb":
            ant(-.34, "b"), ant(.34, "b")
        elif s.an in ("s", "m") and not out:
            ant(0, "s" if s.an == "s" else "b")

    # ---- hats
    def fit(s, mesh, n=3.4):
        """A round hat eased to the head under it: a square head's hat is square too."""
        if s.hs != "square":
            return mesh
        v = np.array(mesh[0], float)
        r = np.maximum(np.hypot(v[:, 0], v[:, 2]), 1e-6)
        k = ((np.abs(v[:, 0]) / r) ** n + (np.abs(v[:, 2]) / r) ** n) ** (-1 / n)
        v[:, 0] *= k * 1.03
        v[:, 2] *= k * .98
        return (v,) + tuple(mesh[1:])

    def hat(s):
        hat, H, ty = s.look["hat"], s.H, s.sy
        M = lambda *a, **o: s.M(*a, parent=o.pop("parent", H), **o)
        if hat in ("cap", "redcap"):
            c = "#24242a" if hat == "cap" else "#d8321f"
            m = cotton(c, weave=("twill", 30, .004))
            M(s.dome(.46, 1.05, 1.16), m)
            # its seams, over the crown
            for a in np.linspace(0, PI, 4)[:-1]:
                P = []
                for t in np.linspace(.04, PI - .04, 40):
                    y, r = math.sin(t), math.cos(t)
                    c_, q = math.cos(a) * r, math.sin(a) * r
                    k = (abs(c_) ** s.n + abs(y) ** s.n + abs(q) ** s.n) ** (-1 / s.n)
                    y1 = y * k * ty * 1.052
                    if y1 > .47:
                        P.append((c_ * k * s.sx * 1.052, .46 + (y1 - .46) * 1.16, q * k * s.sz * 1.052))
                if len(P) > 3:
                    M(tube(P, .012, 60, 8), cotton(lin(c) * .7, weave=None))
            big = s.es in ("one", "big")
            y0, z0 = (.70 if big else .56), None

            def brim(U, W):
                a = (U - .5) * PI * .86
                r = .60 * s.sx + 0 * a
                x = np.sin(a) * (.80 * s.sx + .02 * W)
                base = np.array([[s.su(float(q), y0) * 1.04 for q in row] for row in np.clip(x, -.93 * s.sx, .93 * s.sx)])
                z = base + W * .56 * np.cos(a) ** .7
                y = y0 - .02 - (x / s.sx) ** 2 * .16 - W * .17 * np.cos(a) ** .5
                return x, y, z
            M(grid(brim, 60, 18), m, thick=.05)
            M(ball(.06, 10), m, (0, .46 + (ty * 1.05 - .46) * 1.16, 0), None, (1, .6, 1))
            if hat == "cap":
                obj(cyl(.13, .13, .03), felt(s.paper), H, facing((0, .84 * ty + .10, s.su(0, .74 * ty) * 1.13), (0, .75, 1)) @ xf(None, (PI / 2, 0, 0)))
        elif hat == "beanie":
            m, e = knit("#d8472c", 9), knit("#c23a22", 9)
            M(s.dome(.50, 1.055, 1.32, .012), m, fuzz=(7500, 0.011))
            P = s.ringat(.56, 1.05)
            M(tube(P, .125, 160, 20, True), e, fuzz=(6000, 0.010))
            pom = M(ball(.15, 14), knit("#fff0dc", 20, weave=None), (0, .50 + (ty * 1.055 - .50) * 1.32 + .10, 0))
            nap(pom, 16000, .055, .0035)
        elif hat == "bucket":
            m = cotton("#ead7a6", weave=("twill", 26, .005))
            P = [(.0005, .54), (.40, .545), (.58, .53), (.66, .46), (.76, .10), (.80, .02), (.98, -.10), (1.14, -.21)]
            t = np.linspace(0, len(P) - 1, 60)
            q = np.stack([np.interp(t, range(len(P)), [p[i] for p in P]) for i in (0, 1)], -1)
            up = .10 if s.hs == "square" else 0
            M(s.fit(lathe(q, 120)), m, (0, ty * .72 + up, 0), None, (1.02, 1, 1), thick=.04)
            for r, y in ((.80, .02), (.95, -.08), (1.07, -.165)):
                ring_ = torus(r, .009, nu=120, nv=6)[:2]
                M(s.fit((ring_[0][:, [0, 2, 1]] * [1, -1, 1], ring_[1], None, None)), cotton("#c9ae72", weave=None), (0, ty * .72 + up + y + .028, 0))
        elif hat == "beret":
            m = felt("#25252f")
            v, f = ball(1, 26)[:2]
            v = v * (1 + .035 * np.sin(np.arctan2(v[:, 2:3], v[:, 0:1]) * 4 + s.seed))
            M((v, f, None, None), m, (.10, ty * .94, 0), (0, 0, -.20), (.90, .24, .86), fuzz=(6000, 0.006))
            M(tube([(.14, ty * .94 + .20, 0), (.17, ty * .94 + .33, 0)], .028, 6), m)
            M(tube(s.ringat(.62, 1.03), .05, 120, 12, True), leather("#1c1c22"))
        elif hat == "cowboy":
            m = felt("#b5733a")

            def brim(U, W):
                a, r = U * 2 * PI, .55 + W * .77
                x, z = r * np.cos(a), r * np.sin(a)
                return x * .98, .135 * x ** 4 - .06 * z * z, z * 1.02
            up = .19 if s.hs == "square" else 0
            M(s.fit(grid(brim, 120, 24, True)), m, (0, ty * .74 + up, 0), thick=.045)

            def crown(U, W):
                a = U * 2 * PI
                r = np.interp(W, [0, .55, .8, .92, 1], [.655, .56, .46, .28, .0005])
                y = np.interp(W, [0, .55, .8, .92, 1], [0, .44, .60, .62, .57])
                y = y - .12 * np.exp(-(r * np.cos(a) / .17) ** 2) * np.clip((W - .5) * 2, 0, 1)
                pin = 1 - .14 * np.clip((W - .35) * 2, 0, 1) * np.exp(-((np.abs(np.cos(a)) - .55) / .3) ** 2) * (np.sin(a) > 0)
                return r * np.cos(a) * 1.05, y, r * np.sin(a) * pin * .97
            M(s.fit(grid(crown, 110, 50, True, True)), m, (0, ty * .74 + up, 0))
            b = torus(.665, .035, nu=90)[:2]
            M(s.fit((b[0][:, [0, 2, 1]] * [1.04, -1.7, .97], b[1], None, None)), leather("#4c2a16"), (0, ty * .74 + up + .06, 0))
            M(rbox(.12, .11, .03, .02), metal("#e0b868"), (0, ty * .74 + up + .06, .685))
        elif hat == "tophat":
            m = material("#17171c", rough=.42, sheen=.8, grain=.003, grain_scale=60, coat=.15)
            o = group(H, xf((.06, ty * .80, 0), (0, 0, -.13)))
            t = np.linspace(0, 1, 30)
            M(lathe(np.stack([.545 + .075 * np.abs(t * 2 - .8) ** 1.6, .02 + t * .80], -1), 90), m, parent=o)
            M(cyl(.625, .625, .05, 90, .024), m, (0, .81, 0), parent=o)

            def brim(U, W):
                a, r = U * 2 * PI, .52 + W * .40
                return r * np.cos(a), .02 + .10 * np.cos(a) ** 2 * W ** 2, r * np.sin(a) * .97
            M(grid(brim, 110, 16, True), m, parent=o, thick=.045)
            M(lathe([(.558, .04), (.572, .05), (.575, .11), (.572, .19), (.555, .20)], 90), material("#c62a1c", rough=.35, sheen=.5, weave=("rib", 40, .004)), parent=o)
        elif hat == "partyhat":
            w = 1024
            c = Canvas("#2f78e6")
            for i in range(-2, 22):
                c.put(0, 0, 1024, 512, lambda X, Y, i=i: np.abs(((X + Y * .5) - i * 102.4 + 20) * .9) - 15, "#ffcf38")
            o = group(H, xf((.08, ty * .86, 0), (0, 0, -.14)))
            M(lathe([(.45 * (1 - k) + .012, k * .95) for k in np.linspace(0, 1, 30)], 90), material("#ffffff", rough=.35, coat=.3, tex=c.image()), parent=o, thick=.015)
            pom = M(ball(.07, 10), felt("#ff6f9c"), (0, .97, 0), parent=o)
            nap(pom, 12000, .05, .0035)
            M(torus(.45, .02), metal("#ffd36a"), (0, .01, 0), (PI / 2, 0, 0), parent=o)
        elif hat == "headphones":
            m, pad = plastic("#23232b", rough=.3), leather("#33333d")

            def band(U, W):
                a, b = U * PI, W * 2 * PI
                w, t = np.sign(np.cos(b)) * np.abs(np.cos(b)) ** .5 * .115, np.sign(np.sin(b)) * np.abs(np.sin(b)) ** .6 * .042
                r = (np.abs(np.cos(a)) ** s.n + np.abs(np.sin(a)) ** s.n) ** (-1 / s.n)
                return np.cos(a) * (s.sx * 1.09 * r + t), np.sin(a) * (s.sy * 1.10 * r + t), w
            M(grid(band, 80, 24), m)
            for q in (-1, 1):
                M(cyl(.33, .33, .17, 60, .06), m, (q * (s.sx + .10), 0, 0), (0, 0, PI / 2))
                M(cyl(.20, .20, .03, 60, .012), metal(mix(s.col, "#ffffff", .25), rough=.28), (q * (s.sx + .19), 0, 0), (0, 0, PI / 2))
                M(torus(.235, .10), pad, (q * (s.sx + .01), 0, 0), (0, PI / 2, 0))
        elif hat == "crown":
            m = metal("#f7b52c", rough=.16)
            o = group(H, xf((0, ty * .80, 0), (.03, 0, -.05)))

            def band(U, W):
                a = U * 2 * PI
                pk = np.abs(((U * 7 + .75) % 1) - .5) * 2
                h = .20 + .34 * (1 - pk) ** 1.15
                r = .50 + .10 * W * h / .5
                return r * np.sin(a), W * h, r * np.cos(a)
            M(grid(band, 252, 14, True), m, parent=o, thick=.035)
            for y in (.015, .15):
                M(torus(.505 + y * .15, .028, nu=100), m, (0, y, 0), (PI / 2, 0, 0), parent=o)
            for i in range(7):
                a = (i + .75) / 7 * 2 * PI
                M(ball(.05, 12), m, (math.sin(a) * .61, .56, math.cos(a) * .61), parent=o)
                jewel = material(["#e8183f", "#1d8fe8", "#17a862"][i % 3], rough=.02, glass=.65, coat=1, coat_rough=0, ior=1.7)
                M(ball(1, 12), jewel, (math.sin(a) * .545, .085, math.cos(a) * .545), (0, a, 0), (.052, .052, .035), parent=o)
        elif hat == "halo":
            M(torus(.56, .055, nu=100), material("#ffd45e", rough=.25, metal=.3, emit=1.1), (0, ty + .62, 0), (PI / 2 - .22, 0, 0))
        elif hat == "flower":
            o = group(H, s.lay(.56 * s.sx, .62 * ty, .06) @ xf(None, None, 1.12))
            for ring_, n, r0, k in ((0, 6, .185, 1), (1, 5, .10, .66)):
                for i in range(n):
                    a = i / n * 2 * PI + ring_ * .5

                    def petal(U, W, k=k):
                        b = (U - .5) * 2
                        w = np.sin(np.clip(W, 0, 1) * PI) ** .55 * .135 * k
                        return b * w, (W - .4) * .33 * k, .035 * W + .05 * b * b * k - .10 * (W - .55) ** 2 + .006 * np.cos(b * 9)
                    obj(grid(petal, 20, 16), material("#f7719f" if ring_ == 0 else "#ff9dbd", rough=.6, sss=.15, sheen=.4), o, xf((0, 0, ring_ * .05), (0, 0, a - PI / 2)) @ xf((0, r0, 0)), thick=.016)
            c = obj(ball(.085, 12), felt("#ffc21f"), o, xf((0, 0, .09), None, (1, 1, .7)))
            nap(c, 1500, .010, .005)

    # ---- glasses
    def specs(s):
        k = s.look["specs"]
        if k == "none":
            return
        es, H, sx = s.es, s.H, s.sx
        one, owl = es in ("one", "big"), es == "owl"
        gy = .10 if es == "big" or owl else .12 if one else .07
        gx, R = (.40, .36) if one else (.40, .37) if owl else (.36, .29)
        zf = s.su(gx, gy) + (.20 if one else .19 if owl else .11)
        M = lambda *a, **o: s.M(*a, parent=o.pop("parent", H), **o)
        sides = [(q, group(H, xf((q * gx, gy, zf), (0, q * .26, 0)))) for q in (-1, 1)]

        def arms(m, r=.026):
            for q in (-1, 1):
                M(tube([(q * (gx + R * .9), gy + .05, zf - .06), (q * sx * .99, gy + .07, .45), (q * (sx + .03), gy + .03, 0)], r), m)

        def bridge(m, r=.028):
            M(tube([(-(gx - R * .93), gy + .05, zf + .03), (0, gy + .10, zf + .09), (gx - R * .93, gy + .05, zf + .03)], r), m)
        # a lens lets light straight through and only shines, so an eye behind it is seen as it is
        clear = lens_glass("#ffffff", .03)
        disc = lambda r: grid(lambda U, W: (np.cos(U * 2 * PI) * W * r, np.sin(U * 2 * PI) * W * r, .05 * (1 - W * W)), 60, 10, True)
        if k in ("glasses", "round"):
            m = plastic("#15151b", rough=.16) if k == "glasses" else material("#8a4614", rough=.14, coat=1, coat_rough=.03, mottle=.75)
            if one:
                z = s.su(0, gy) + .17
                M(torus(.55, .042, nu=90), m, (0, gy, z))
                M(disc(.55), clear, (0, gy, z + .02))
                for q in (-1, 1):
                    M(tube([(q * .55, gy, z - .02), (q * sx * .97, gy + .03, .45), (q * (sx + .03), gy, 0)], .026), m)
            else:
                for q, o in sides:
                    if k == "glasses":
                        sq = [(math.copysign(abs(math.cos(a)) ** .62, math.cos(a)) * R * 1.04, math.copysign(abs(math.sin(a)) ** .62, math.sin(a)) * R * .92, 0) for a in np.linspace(0, 2 * PI, 61)[:-1]]
                        M(tube(sq, .045, 120, 14, True), m, parent=o)
                    else:
                        M(torus(R, .036, nu=80), m, parent=o)
                    M(disc(R), clear, (0, 0, 0), parent=o)
                bridge(m), arms(m)
        elif k == "shades":
            m = material("#0c0c11", rough=.05, coat=1, coat_rough=0, spec=.8)
            for q, o in sides:
                P = [(-R * 1.05, .17), (R * 1.05, .17)] + bez((R * 1.05, .17), (R * 1.02, -.32), (-R * 1.02, -.32), (-R * 1.05, .17), 30)
                flat(P, m, o, xf((0, 0, -.03)), .03, .024)
            M(tube([(-gx * .9, gy + .15, zf + .045), (gx * .9, gy + .15, zf + .045)], .038, 6), m)
            arms(m)
        elif k == "aviators":
            m = metal("#e2ab35", rough=.12)
            tint = lens_glass("#2a1408", .80)
            for q, o in sides:
                P = [(math.cos(a) * R * 1.08 * (1 - .10 * math.sin(a) * (1 if q * math.cos(a) < 0 else 0)), math.sin(a) * R * (1.02 if math.sin(a) < 0 else .82), 0) for a in np.linspace(0, 2 * PI, 61)[:-1]]
                M(tube(P, .022, 120, 12, True), m, parent=o)
                e = np.array(P)
                M(grid(lambda U, W: (np.interp(U * 60, range(61), np.append(e[:, 0], e[0, 0])) * W, np.interp(U * 60, range(61), np.append(e[:, 1], e[0, 1])) * W, .06 * (1 - W * W)), 60, 12, True), tint, parent=o)
            bridge(m, .02), arms(m, .02)
            M(tube([(-gx * .72, gy + R * .74, zf + .03), (0, gy + R * .80, zf + .08), (gx * .72, gy + R * .74, zf + .03)], .018), m)
        elif k in ("hearts", "stars"):
            c = "#ef1f56" if k == "hearts" else "#ffb80f"
            m, f = R / .29 * 1.1, plastic(c, rough=.12)
            t = lens_glass(c, .88)
            for q, o in sides:
                P = HEART if k == "hearts" else star_pts(.36, .19)
                P = [(x * m, y * m) for x, y in P]
                M(tube([(x, y, 0) for x, y in P], .032, 200, 12, True), f, parent=o)
                flat(P, t, o, xf((0, 0, -.012)), .008, .006)
            bridge(f), arms(f)
        elif k == "monocle":
            m = metal("#f0b22e", rough=.12)
            x, r = (0, .55) if one else (gx, R * 1.02)
            z = s.su(x, gy) + (.17 if one else .11)
            o = group(H, xf((x, gy, z), (0, 0 if one else .26, 0)))
            M(torus(r, .032, nu=90), m, parent=o)
            M(disc(r), clear, parent=o)
            P = tube([(x + r * .92, gy - .16, z - .02), (x + r * 1.28, gy - .6, z - .16), (x + r * 1.05, gy - 1.02, z - .25)], 1, 26, 4, round_ends=False)[0].reshape(-1, 4, 3).mean(1)
            for i, c in enumerate(P):
                M(torus(.024, .008, nu=16, nv=6), m, tuple(c), (0, (i % 2) * PI / 2, .3))
        elif k == "goggles":
            m, br = leather("#4a2f1c"), metal("#c07a34", rough=.24)
            for q, o in sides:
                M(cyl(R * 1.02, R * 1.10, .16, 70, .03, False), br, (0, 0, .0), (PI / 2, 0, 0), parent=o, thick=.05)
                M(torus(R * 1.0, .05, nu=80), br, (0, 0, .07), parent=o)
                M(disc(R), lens_glass("#59c9e8", .42), (0, 0, .05), parent=o)
                for i in range(6):
                    a = i / 6 * 2 * PI
                    M(ball(.018, 6), metal("#7a4a1c"), (math.cos(a) * R, math.sin(a) * R, .12), parent=o)
            bridge(br, .04)
            M(tube(s.ringat(gy, 1.03), .065, 160, 12, True), m)
        elif k == "threed":
            w = material("#f7f4ea", rough=.8, grain=.002)
            for q, o in sides:
                P = [(x * R * 1.10, y * .24) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                M(tube([(math.copysign(abs(math.cos(a)) ** .35, math.cos(a)) * R * .98, math.copysign(abs(math.sin(a)) ** .35, math.sin(a)) * .20, 0) for a in np.linspace(0, 2 * PI, 61)[:-1]], .065, 140, 10, True), w, None, None, (1, 1, .5), parent=o)
                M(rbox(R * 1.94, .38, .015, .007), lens_glass("#e0101c" if q < 0 else "#0c50e8", .86), parent=o)
            M(rbox(.24, .15, .05, .02), w, (0, gy + .08, zf + .05))
            arms(w)

    # ---- the extra
    def extra(s):
        k, G, M = s.look["extra"], s.g, s.M
        if k == "none":
            return
        s.crease = 0
        o0 = max(s.off, .02) + (.09 if s.look["top"] == "puffer" else 0)
        at = lambda a, y, o=0: np.array(s.over(a, y, o0 + o), float)
        if k == "scarf":
            m = knit("#cf2f2a", 10)
            for y, R, r, t in ((1.99, .44, .125, .06), (1.86, .52, .135, .13)):
                P = [(math.sin(a) * R * 1.02, y - t * math.cos(a) + .02 * math.sin(a * 3 + y), math.cos(a) * R) for a in np.linspace(0, 2 * PI, 25)[:-1]]
                M(tube(P, r, 120, 20, True), m, fuzz=(6000, 0.010))
            for a, y1, w in ((.36, 1.02, .30), (.10, 1.18, .28)):
                P = [at(a * .8, 1.84, .10)] + [at(a, y, .07) for y in np.linspace(1.66, y1, 6)]
                M(s.ribbon(P, w, .09), m, fuzz=(2700, 0.008))
                e = P[-1]
                for i in range(7):
                    x = (i / 6 - .5) * w * .86
                    M(tube([e + (x, .0, 0), e + (x * 1.05, -.06, .01), e + (x * 1.1, -.12, .0)], .017, 6, 7), knit("#cf2f2a", weave=None))
                for y in (y1 + .10, y1 + .19):
                    M(s.ribbon([at(a, y + .022, .073), at(a, y, .073), at(a, y - .022, .073)], w * 1.02, .10), knit("#fff0dc", 10))
        elif k == "chain":
            m = metal("#f5b52e", rough=.14)
            P = [at(a, 1.86 - .30 * math.cos(a / 2) ** 6, .035) if abs(a) < 2.2 else at(a, 1.90, .03) for a in np.linspace(-PI, PI, 63)[:-1]]
            for i, p in enumerate(P):
                d = P[(i + 1) % len(P)] - P[i - 1]
                q = facing(p, d) @ xf(None, (0, 0, (i % 2) * PI / 2))
                obj(torus(.044, .0155, nu=20, nv=8), m, G, q @ xf(None, (PI / 2, 0, 0), (1, 1.3, 1)))
            p = at(0, 1.44, .06)
            obj(cyl(.15, .15, .05, 60, .02), m, G, xf(tuple(p), (PI / 2 - .2, 0, 0)))
            obj(torus(.115, .012), m, G, xf(tuple(p + (0, .006, .03)), (-.2, 0, 0)))
            flat(star_pts(.075, .035), m, G, xf(tuple(p + (0, .005, .024)), (-.2, 0, 0)), .012, .006)
        elif k == "tie":
            silk = material("#c0201f", rough=.38, sheen=.5, weave=("twill", 40, .004), coat=.08)
            M(rbox(.18, .16, .13, .055), silk, tuple(at(0, 1.86, .06)))

            def blade(U, W):
                x, y = (U - .5) * 2, 1.82 - W * .78
                w = np.interp(W, [0, .12, .80, 1], [.055, .07, .155, .0])
                X, Y, Z = s.over(x * w / .6, y, o0 + .045 + .02 * np.sqrt(np.clip(1 - x * x, 0, 1)))
                return x * w, Y, Z
            M(grid(blade, 20, 60), silk, thick=.035)
        elif k == "bowtie":
            silk = material("#1b1b22", rough=.4, sheen=.5, weave=("twill", 40, .004))
            p = at(0, 1.85, .09)
            for q in (-1, 1):
                def wing(U, W):
                    a = U * 2 * PI
                    h = .06 + .13 * W ** .8
                    t = np.interp(W, [0, .3, .85, 1], [.035, .075, .06, .004])
                    y = np.sin(a)
                    return q * (.03 + W * .27), y * h * (1 if True else 1), np.cos(a) * t * (1 + .35 * np.cos(y * 5))
                M(grid(wing, 40, 20, True, q < 0), silk, tuple(p), (0, q * .22, 0))
            M(rbox(.12, .14, .13, .045), silk, tuple(p + (0, 0, .01)))
        elif k == "lei":
            cs = ["#ff4770", "#ffc728", "#ff8a24", "#fffaf2"]
            ms = [material(c, rough=.65, sss=.2, sheen=.3) for c in cs]
            hearts = [felt("#ff7424"), felt("#ffc21f")]
            for i in range(19):
                a = i / 19 * 2 * PI
                p = at(a if a < PI else a - 2 * PI, 1.86 - .20 * math.cos(a), .06)
                f = group(G, facing(p, (math.sin(a), .10, math.cos(a))) @ xf(None, (0, 0, i * 1.3), 1.05))
                for j in range(5):
                    b = j / 5 * 2 * PI

                    def petal(U, W):
                        x = (U - .5) * 2
                        w = np.sin(W * PI) ** .5 * .062
                        return x * w, W * .125, .03 * W + .025 * x * x - .03 * W * W
                    obj(grid(petal, 10, 9), ms[i % 4], f, xf(None, (0, 0, b)), thick=.010)
                obj(ball(.030, 8), hearts[0 if i % 4 == 1 else 1], f, xf((0, 0, .022)))
        elif k == "camera":
            y = 1.24
            p = at(0, y, .13)
            c = group(G, xf(tuple(p), (-.12, 0, 0)))
            body, silver = leather("#26262c", grain=.012, grain_scale=45), metal("#cfd0d2", rough=.25)
            obj(rbox(.56, .26, .20, .05), body, c, xf((0, -.03, 0)))
            obj(rbox(.56, .10, .19, .035), silver, c, xf((0, .135, 0)))
            obj(rbox(.18, .10, .17, .03), silver, c, xf((0, .205, 0)))
            for r, h, z, m in ((.155, .06, .11, silver), (.135, .12, .17, plastic("#17171b", rough=.35)), (.145, .035, .19, silver)):
                obj(cyl(r, r, h, 64, .012), m, c, xf((0, -.03, z), (PI / 2, 0, 0)))
            obj(ball(1, 18), material("#0a1430", rough=.0, coat=1, coat_rough=0, spec=1), c, xf((0, -.03, .222), None, (.10, .10, .035)))
            for x, m in ((-.19, silver), (.19, plastic("#d8281c"))):
                obj(cyl(.04, .04, .05, 30, .01), m, c, xf((x, .20, 0)))
            for q in (-1, 1):
                P = [p + (q * .27, .13, -.02), at(q * .52, 1.60, .04), at(q * .66, 1.84, .03), (q * .42, NECK + .0, .05), (q * .30, NECK + .02, -.28)]
                M(s.ribbon(P, .07, .022), leather("#6a3f22"))
        elif k == "backpack":
            m, d = cotton("#eba21c", weave=("weave", 20, .006)), leather("#8c5528")
            z = -float(s.rad(1.3)) - o0 - .20
            M(rbox(1.50, 1.12, .52, .22), m, (0, 1.36, z))
            M(rbox(1.0, .50, .22, .10), m, (0, 1.10, z - .28))
            M(tube([(-.16, 1.92, z), (0, 2.06, z), (.16, 1.92, z)], .035), d)
            for q in (-1, 1):
                P = [(q * .36, 1.97, -.36), (q * .40, NECK + .03, -.05), at(q * .72, 1.92, .035), at(q * .62, 1.62, .035), at(q * .70, 1.32, .035), at(q * 1.1, 1.04, .03), at(q * 1.8, .92, .02)]
                M(s.ribbon(P, .15, .055), m)
                M(rbox(.17, .07, .05, .015), d, tuple(at(q * .63, 1.50, .07)), (0, q * .62, 0))
        elif k in ("satchel", "guitar"):
            def strap(w, m):
                P = []
                for t in np.linspace(0, 2 * PI, 33)[:-1]:
                    y = 1.42 + .52 * math.cos(t - .75)
                    P.append(at(t if t < PI else t - 2 * PI, min(y, 1.90), .03) + (0, max(0, y - 1.90), 0))
                P.append(P[0])
                M(s.ribbon(P, w, .032), m)
            if k == "satchel":
                m = leather("#92582a")
                strap(.10, leather("#6d3f1e"))
                f = group(G, xf(tuple(at(-1.15, .98, .13)), (0, -1.0, 0)))
                obj(rbox(.56, .44, .20, .06), m, f)
                obj(rbox(.575, .26, .225, .05), leather("#7b4821"), f, xf((0, .105, 0)))
                for x in (-.15, .15):
                    obj(rbox(.05, .28, .03, .01), leather("#5b3216"), f, xf((x, .02, .118)))
                    obj(rbox(.075, .06, .035, .012), metal("#d9ab52"), f, xf((x, -.06, .125)))
            else:
                strap(.075, leather("#5b3216"))
                wood = material("#c8752c", rough=.12, coat=1, coat_rough=.03, mottle=.5)
                f = group(G, xf((0, 1.28, -float(s.rad(1.2)) - o0 - .20), (0, 0, -.78)))
                v, fa = ball(1, 26)[:2]
                th = np.clip(np.abs(v[:, 2:3]) * 3, 0, 1) * np.sign(v[:, 2:3])
                for y, a, b in ((-.62, .48, .44), (-.16, .36, .34)):
                    obj((np.concatenate([v[:, :1] * a, v[:, 1:2] * b, th * .12], 1), fa, None, None), wood, f, xf((0, y, 0)))
                obj(rbox(.13, 1.40, .09, .03), material("#4a2a16", rough=.3, coat=.5), f, xf((0, .72, .03)))
                obj(rbox(.22, .34, .08, .04), material("#2c1a10", rough=.25, coat=.8), f, xf((0, 1.52, .02)))
                for x in (-1, 1):
                    for i in range(3):
                        obj(cyl(.024, .024, .09, 16, .008), metal("#e2ddd0"), f, xf((x * .14, 1.42 + i * .10, .02), (0, 0, PI / 2)))
                for i in range(4):
                    obj(cyl(.004, .004, 1.9, 8, .001), metal("#e8e4d8"), f, xf(((i - 1.5) * .024, .70, .085)))

    # ---- how it stands in one frame: each 0 to 1 but where it says
    def pose(s, wave=0, sway=0, blink=0, look=0, nod=0, tilt=0, both=None, hop=0, shrug=0, hold=0):
        """wave: an arm up. sway, look, nod, tilt: -1 to 1. both: the other arm up too. shrug: both hands out. hold: a hand to the face."""
        mv = s.look["move"]
        both = wave if both is None else both
        s.g.matrix_basis = xf((0, hop * .16, 0), (0, sway * .05, sway * .035))
        la, ra = -.34 - (.24 if s.look["extra"] == "satchel" else 0) * (1 - both) - both * 2.0 - shrug * .75, .34 + wave * 2.0 + shrug * .75
        s.arms[0].matrix_basis = xf((-(s.bt + .05), 1.74 + shrug * .05, .04), (-.10 - shrug * .55, 0, la))
        s.arms[1].matrix_basis = xf((s.bt + .05, 1.74 + shrug * .05, .04), (-.10 - shrug * .55 - hold * 1.95, 0, ra - hold * .72))
        s.H.matrix_basis = xf((0, 2.92, 0), (nod * .16, look * .30, tilt * .10))
        closed = blink > .85 and bool(s.shut)
        for c in s.shut:
            c.hide_render = not closed
        for e, m in s.eyes:
            e.matrix_basis = m @ xf(None, None, (1 + .12 * blink, 0.0001 if closed else max(.07, 1 - blink), 1))
        for l in s.lids:
            l.matrix_basis = xf(None, (blink * 2.05, 0, 0))
        for o in s.sparks:
            o.hide_render = blink > .4
        for p in s.pupils:
            p.matrix_basis = xf(None, (nod * .22 + .02, look * .34, 0))
        for i, (a, m) in enumerate(s.ants):
            a.matrix_basis = m @ xf(None, (0, 0, -tilt * .10 + sway * .06 * (1 if i else -1)))


def lens_glass(colour, alpha):
    """A lens: it shines like glass and what is behind it is seen through it, tinted by as much as `alpha`."""
    m = bpy.data.materials.new("lens")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, add, fr, tr, gl, mx = N("ShaderNodeOutputMaterial"), N("ShaderNodeMixShader"), N("ShaderNodeFresnel"), N("ShaderNodeBsdfTransparent"), N("ShaderNodeBsdfGlossy"), N("ShaderNodeMixShader")
    pb = N("ShaderNodeBsdfDiffuse")
    c = lin(colour)
    pb.inputs[0].default_value = tuple(c) + (1,)
    tr.inputs[0].default_value = tuple(1 - alpha * (1 - c)) + (1,)
    gl.inputs["Roughness"].default_value = .02
    fr.inputs[0].default_value = 1.5
    mx.inputs[0].default_value = alpha * .55
    L(tr.outputs[0], mx.inputs[1])
    L(pb.outputs[0], mx.inputs[2])
    L(fr.outputs[0], add.inputs[0])
    L(mx.outputs[0], add.inputs[1])
    L(gl.outputs[0], add.inputs[2])
    L(add.outputs[0], out.inputs[0])
    return m


# ------------------------------------------------------------------------------------------------ the studio
def studio(w, h, samples):
    S = bpy.context.scene
    S.render.engine = "CYCLES"
    S.cycles.device, S.cycles.samples = "CPU", samples
    S.cycles.use_adaptive_sampling, S.cycles.adaptive_threshold = True, .02
    S.cycles.max_bounces, S.cycles.transparent_max_bounces, S.cycles.caustics_reflective, S.cycles.caustics_refractive = 4, 12, False, False
    S.cycles.sample_clamp_indirect = 4
    try:  # a build without the denoiser refuses to render at all when asked for it (cinema/scene/script.ts)
        S.cycles.denoiser = "OPENIMAGEDENOISE"
        S.cycles.use_denoising = True
    except Exception:
        S.cycles.use_denoising = False
        S.cycles.samples = samples * 5
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
    S.render.film_transparent = True
    S.render.image_settings.file_format, S.render.image_settings.color_mode = "PNG", "RGBA"
    S.render.use_persistent_data = True
    S.view_settings.view_transform = "Filmic"
    try:
        S.view_settings.look = "High Contrast"
    except Exception:
        S.view_settings.look = "None"
    S.view_settings.exposure = .12
    W = bpy.data.worlds.new("w")
    S.world = W
    W.use_nodes = True
    bg = W.node_tree.nodes["Background"]
    # the room: warm paper overhead, cooler low down
    N, L = W.node_tree.nodes.new, W.node_tree.links.new
    co, sep, ramp = N("ShaderNodeTexCoord"), N("ShaderNodeSeparateXYZ"), N("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = .30, .85
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (.42, .40, .46, 1), (1, .97, .92, 1)
    mr = N("ShaderNodeMapRange")
    mr.inputs[1].default_value, mr.inputs[2].default_value = -1, 1
    L(co.outputs["Generated"], sep.inputs[0])
    L(sep.outputs[2], mr.inputs[0])
    L(mr.outputs[0], ramp.inputs[0])
    L(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = .40

    def lamp(p, to, size, power, colour):
        d = bpy.data.lights.new("l", "AREA")
        d.shape, d.size, d.energy, d.color = "DISK", size, power, tuple(lin(colour))
        o = bpy.data.objects.new("l", d)
        S.collection.objects.link(o)
        o.location = p
        o.rotation_euler = (Vector(to) - Vector(p)).to_track_quat("-Z", "Y").to_euler()
    lamp((-4.4, -5.2, 6.6), (0, 0, 2.2), 3.2, 760, "#fff3e2")   # the key: a big soft window, up and to the left
    lamp((5.4, -4.0, 3.0), (0, 0, 2.0), 4.0, 150, "#dfe9ff")    # what fills the other side
    lamp((3.6, 4.6, 5.6), (0, 0, 2.8), 2.2, 620, "#ffffff")     # two from behind, that draw the edge
    lamp((-4.2, 4.2, 4.2), (0, 0, 2.6), 2.0, 300, "#ffe6d0")
    cam = bpy.data.cameras.new("c")
    cam.lens = 85
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24
    o = bpy.data.objects.new("c", cam)
    S.collection.objects.link(o)
    tall = 5.25
    dist = tall / 2 / math.tan(math.atan(12 / 85))
    mid = Vector((0, 0, 2.42))
    o.location = mid + Vector((0, -math.cos(.10), math.sin(.10))) * dist
    o.rotation_euler = (mid - o.location).to_track_quat("-Z", "Y").to_euler()
    S.camera = o


def ground(path, bot, hop, face=None):
    """His shadow on the ground, laid in under him: dark where each foot meets it, wide and faint under the whole of him."""
    im = bpy.data.images.load(path)
    im.alpha_mode = "STRAIGHT"
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    # the film look dulls a toy's colours a little: given back
    grey = px[..., :3] @ np.array([.3, .55, .15], np.float32)
    px[..., :3] = np.clip(grey[..., None] + (px[..., :3] - grey[..., None]) * 1.2, 0, 1)
    u = h / 5.25
    if face:
        # his head and shoulders: from the chest up to the top of what he wears, or as much of it as fits
        rows = np.nonzero(px[..., 3].max(1) > .1)[0]
        hi = min(rows.max() / u + 2.42 - h / 2 / u + .10, 4.62)
        lo = 1.60
        n = int(min((hi - lo) * u, w))
        y0_, x0_ = int((lo - 2.42) * u + h / 2), (w - n) // 2
        cut = bpy.data.images.new("f", n, n, alpha=True)
        cut.pixels.foreach_set(px[y0_:y0_ + n, x0_:x0_ + n].copy().ravel())
        cut.filepath_raw, cut.file_format = face, "PNG"
        cut.save()
        bpy.data.images.remove(cut)
    X, Y = np.meshgrid((np.arange(w) + .5 - w / 2) / u, (np.arange(h) + .5 - h / 2) / u + 2.42)
    y0, lx = .035, bot.bb * .44
    far = 1 + hop * .5
    sh = .34 * np.exp(-((X - .06) / (bot.bb * 1.25 * far)) ** 2 - ((Y - y0) / (.135 * far)) ** 2)
    for q in (-1, 1):
        sh = 1 - (1 - sh) * (1 - .62 * (1 - .75 * hop) * np.exp(-(np.abs(X - q * lx) / .30) ** 3 - (np.abs(Y - y0 + .01) / .070) ** 2))
    a = px[..., 3]
    A = a + sh * (1 - a)
    ink = lin("#3a1f1a") ** (1 / 2.2)
    px[..., :3] = (px[..., :3] * a[..., None] + ink * (sh * (1 - a))[..., None]) / np.maximum(A, 1e-5)[..., None]
    px[..., 3] = A
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw, im.file_format = path, "PNG"
    im.save()
    bpy.data.images.remove(im)


def main():
    if JOB.get("nice"):
        os.nice(int(JOB["nice"]))
    for b in JOB["bots"]:
        t0 = time.time()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _tile.clear()
        studio(JOB.get("width", 720), JOB.get("height", 960), JOB.get("samples", 48))
        if JOB.get("threads"):
            bpy.context.scene.render.threads_mode, bpy.context.scene.render.threads = "FIXED", int(JOB["threads"])
        root = group(None, Matrix.Rotation(PI / 2, 4, "X"), "root")
        bot = Bot(b["look"], root)
        t1 = time.time()
        for i, f in enumerate(b.get("frames") or [{}]):
            bot.pose(**f)
            bpy.context.scene.render.filepath = os.path.join(OUT, "%s-%02d.png" % (b["id"], i))
            bpy.ops.render.render(write_still=True)
            ground(bpy.context.scene.render.filepath, bot, f.get("hop", 0), os.path.join(OUT, b["id"] + "-face.png") if JOB.get("face") and i == 0 else None)
        print("wall3d: %s built in %.1fs, %d frames in %.1fs" % (b["id"], t1 - t0, len(b.get("frames") or [1]), time.time() - t1), flush=True)


main()
