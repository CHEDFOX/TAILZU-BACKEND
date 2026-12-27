"""
WHAT MAKES A BOT ALIVE (docs/wall3d.md "Living skin"): the coat it has, the pattern in it, its eyes, and the light in them. Read after
bot.py, whose materials and shapes it uses, and before main() is called; xobe.py reads both.

  KINDS             the twelve creatures: what covers each, the colour of its eye, the shape of its pupil
  kind_of(look)     which a Wall bot is. Its face and its body say so, and nothing else does: a new hat or colour never makes it another animal
  paint(...)        the pattern of a kind, in any colour, different for every bot (its seed)
  cover(o, ...)     dresses one shape in its coat: strands of hair, laid feathers or scales, or painted skin
  living_eye(...)   an iris sunk under a wet dome, and lids that slide over it
  dress(bot)        all of a Wall bot's bare parts covered, but for what is under its clothes
"""
from mathutils import kdtree, noise as MN

KINDS = {
    "fox":       dict(cover="fur", ln=.085, eye="#a8641c", pupil=(1, 1)),
    "tiger":     dict(cover="fur", ln=.058, eye="#7f9a2c", pupil=(1, 1)),
    "chick":     dict(cover="feathers", size=.135, eye="#3a2010", pupil=(1, 1)),
    "chameleon": dict(cover="scales", size=.062, eye="#d8902a", pupil=(.46, 1.10)),
    "frog":      dict(cover="bare", eye="#c8801c", pupil=(1.14, .92), wet=1),
    "octopus":   dict(cover="bare", eye="#e0b040", pupil=(1.16, .84), wet=.6),
    "axolotl":   dict(cover="bare", eye="#5a2a4c", pupil=(1, 1), wet=.8),
    "leopard":   dict(cover="fur", ln=.050, eye="#7f9a2c", pupil=(1, 1)),
    "patches":   dict(cover="fur", ln=.080, eye="#4f86b8", pupil=(1, 1)),
    "owl":       dict(cover="feathers", size=.150, eye="#f0a020", pupil=(1, 1)),
    "fish":      dict(cover="scales", size=.120, eye="#d8b040", pupil=(1, 1), sheen=1),
    "lamb":      dict(cover="wool", ln=.10, eye="#7a5a2a", pupil=(1.10, .92)),
}


# by face, then by which of three sorts of body it has
KIND_OF = dict(
    classic=("fox", "leopard", "octopus"), happy=("patches", "chick", "frog"), cutie=("lamb", "patches", "axolotl"), chill=("frog", "chameleon", "lamb"),
    speedy=("fish", "chameleon", "tiger"), cyclops=("tiger", "leopard", "fox"), owl=("owl", "owl", "patches"), robo=("chameleon", "fish", "octopus"),
    grin=("leopard", "frog", "tiger"), shy=("axolotl", "chick", "lamb"), star=("octopus", "axolotl", "owl"), boxy=("fish", "lamb", "octopus"))


def kind_of(look):
    return KIND_OF[look["face"]][list(BODY).index(look["body"]) % 3]


def nodes(m):
    nt = m.node_tree
    return nt, nt.nodes.new, nt.links.new, next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)


def colour_of(m):
    return np.array(m["c"])


def fbm(P, k, seed=0, o=3):
    return np.array([MN.fractal(Vector(p) * k + Vector((seed, seed * 1.7, -seed)), 1.0, 2.0, o) for p in P])


def cells(P, k, seed=0):
    """How far each point is from the nearest of some scattered middles, and which it is."""
    d, n = [], []
    for p in P:
        a, b = MN.voronoi(Vector(p) * k + Vector((seed, 0, seed * 2.3)))
        d.append(a[0]); n.append(MN.cell(Vector(b[0]) * 7.3))
    return np.array(d), np.array(n)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return (t * t * (3 - 2 * t))[:, None]


def paint(kind, c, P, part, seed=0):
    """The colour of the coat at points P. A head's are put on a ball of radius 1; anything else's are in its own box, -1 to 1."""
    c, n = lin(c), len(P)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    a = np.ones((n, 1)) * c[None]
    head = part == "head"
    w = fbm(P, 2.2, seed)
    if kind == "fox":
        a *= 1 + .16 * w[:, None]
        cream = lin("#fbeedd")
        if head:
            m = step(-.02, -.34, y + np.abs(x) * -.42 + .10 * w + .16 * (np.abs(x) < .16)) * step(-.1, .25, z)
            a += (cream - a) * m
            a *= 1 - .45 * step(.55, 1.0, y + .1 * w)
        elif part == "hand":
            a = a * .16
    elif kind == "tiger":
        cream = lin("#fff1df")
        a *= 1.05 + .12 * w[:, None]
        if head:
            a += (cream - a) * step(-.10, -.42, y + .1 * w) * step(0, .3, z) * .9
            s_ = np.sin(y * 15 + 3.2 * np.abs(x) + 2.4 * w)
            band = step(.28, .60, s_) * step(.42, .70, np.abs(x) + .10 * w)
            top = step(.25, .55, np.sin(x * 17 + 1.6 * w)) * step(.50, .66, y) * step(.62, .42, np.abs(x))
            a *= 1 - .93 * np.maximum(band, top)
        else:
            a *= 1 - .93 * step(.25, .6, np.sin(y * 8 + 2.5 * w + x))
    elif kind == "leopard":
        a = a * (1.05 + .14 * w[:, None])
        a += (lin("#fff1df") - a) * step(-.25, -.65, y) * .8
        d, k = cells(P, 4.6 if head else 2.6, seed + 2)
        gap = fbm(P, 7, seed + 8)
        ring = np.exp(-((d - .30) / .085) ** 2) * (gap > -.22)
        a *= 1 - .55 * step(.30, .16, d)
        a *= 1 - .93 * np.clip(ring * 1.35, 0, 1)[:, None]
    elif kind == "patches":
        a *= 1 + .12 * w[:, None]
        q_ = fbm(P, 1.5, seed + 11, 2) + .22 * x * (1 if seed % 2 else -1)
        a += (lin("#fff6ea") - a) * step(.02, .07, q_)
    elif kind == "owl":
        a *= .85 + .25 * w[:, None]
        a += (lin("#fff0d8") - a) * step(.35, .75, np.sin(y * (17 if head else 13) + 1.2 * w)) * .62
        if head:
            r_ = np.hypot(x, y - .02)
            a += (lin("#fff3e0") - a) * step(.80, .60, r_) * (z > 0)[:, None] * .75
            a *= 1 - .75 * np.exp(-((r_ - .80) / .07) ** 2)[:, None] * (z > 0)[:, None]
    elif kind == "fish":
        a *= 1 + .18 * w[:, None]
        a += (lin("#fff3e0") - a) * step(-.15, -.75, y) * .8
        band = step(.55, .85, np.sin(x * 5.2 + .9 * w + seed)) if not head else step(.60, .74, np.abs(x) + .06 * w) * step(1.0, .86, np.abs(x))
        a += (lin("#fffaf0") - a) * band * .85
    elif kind == "chick":
        a *= 1 + .14 * w[:, None]
        if head:
            a += (lin("#fff3c0") - a) * step(-.05, -.5, y + .1 * w) * .75
            a += (lin("#f08a1a") - a) * step(.55, 1.05, y + .12 * w) * .7
            a += (lin("#f4743a") - a) * np.exp(-((np.abs(x) - .66) / .17) ** 2 - ((y + .27) / .15) ** 2)[:, None] * (z > 0)[:, None] * .9
        else:
            a += (lin("#f08a1a") - a) * step(-.2, .9, y) * .5
    elif kind == "chameleon":
        a *= 1 + .25 * w[:, None]
        d, k = cells(P, 3.2, seed)
        a += (lin("#e8f27a") - a) * step(.16, .05, d * .5 + .02) * .8
        if head:
            a += (lin("#0f7f86") - a) * step(.45, .75, np.sin(np.arctan2(y - .05, np.abs(x) + 1e-3) * 5 + 1.6 * w)) * step(.35, .62, np.abs(x)) * .85
            a += (lin("#fbe9a0") - a) * step(-.30, -.62, y) * .8
        else:
            a += (lin("#0f7f86") - a) * step(.2, .6, np.sin(y * 7 + 2 * w)) * .8
    elif kind == "frog":
        a *= 1 + .30 * w[:, None]
        if head:
            a += (lin("#bfe6f5") - a) * step(-.22, -.60, y + .08 * w) * .75
        d, k = cells(P, 2.5 if head else 1.5, seed + 4)
        r = .42 + .12 * k
        spot = step(1, .78, d / np.clip(r, .2, .56)) * (step(-.38, -.12, y) if head else 1)
        a += (lin("#0a1440") - a) * spot * .95
    elif kind == "octopus":
        a *= .75 + .45 * step(-.6, .6, w)
        f = fbm(P, 9, seed + 3)
        a += (lin("#f6b9d8") - a) * step(.05, .55, f) * .50
        d, k = cells(P, 2.1 if head else 1.3, seed + 9)
        ring = np.exp(-((d - .24) / .055) ** 2)[:, None] * (k > -.35)[:, None]
        a += (lin("#38d6f0") - a) * ring * .80 * ((np.abs(x) > .42) | (y > .45) | (not head))[:, None]
        a += (lin("#2a0a50") - a) * step(.20, .10, d) * .75 * ((np.abs(x) > .42) | (y > .45) | (not head))[:, None]
        if head:
            a += (lin("#f3cfe6") - a) * step(-.35, -.75, y) * .7
    elif kind == "axolotl":
        a += (lin("#ffe3e6") - a) * (.32 + .25 * w[:, None])
        if head:
            a += (lin("#ff6f8e") - a) * np.exp(-((np.abs(x) - .66) / .22) ** 2 - ((y + .24) / .18) ** 2)[:, None] * (z > 0)[:, None] * .75
        d, k = cells(P, 7, seed)
        a += (lin("#8a3a5a") - a) * step(.075, .035, d) * step(-.1, .25, y + .2 * w) * .8
    elif kind == "lamb":
        a += (lin("#fff6ea") - a) * .35
        a *= 1 + .10 * w[:, None]
    return np.clip(a, 0, 1)


def coat(o, kind, c, part, seed=0):
    """Paints a thing: each point of it carries its colour, for its skin and for whatever grows there."""
    t, q, k = o.matrix_basis.decompose()
    o.data.transform(Matrix.Diagonal(k).to_4x4())
    o.matrix_basis = Matrix.LocRotScale(t, q, None)
    me = o.data
    V = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", V)
    V = V.reshape(-1, 3)
    lo, hi = V.min(0), V.max(0)
    col = paint(kind, c, (V - (lo + hi) / 2) / np.maximum((hi - lo) / 2, 1e-6), part, seed)
    vi = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", vi)
    layer = me.vertex_colors.new(name="paint")
    s = np.where(col < .0031308, col * 12.92, 1.055 * np.maximum(col, 1e-6) ** (1 / 2.4) - .055)
    layer.data.foreach_set("color", np.concatenate([s, np.ones((len(s), 1))], 1)[vi].astype(np.float32).ravel())
    return V, col


def from_paint(nt, mul=1):
    a = nt.nodes.new("ShaderNodeVertexColor")
    a.layer_name = "paint"
    if mul == 1:
        return a.outputs[0]
    x = nt.nodes.new("ShaderNodeMixRGB")
    x.blend_type, x.inputs[0].default_value, x.inputs[2].default_value = "MULTIPLY", 1, (mul, mul, mul, 1)
    nt.links.new(a.outputs[0], x.inputs[1])
    return x.outputs[0]


def hide(kind, c, painted=True):
    """The skin itself: what shows on a bare one, and between the hairs of the rest."""
    K = KINDS[kind]
    cover, wetness = K["cover"], K.get("wet", 0)
    m = material(c, rough=.5, sss={"bare": .32, "wool": .3}.get(cover, .14), spec=.4, coat=wetness, coat_rough=.09)
    m.name = "skin"          # how dress() knows what is bare
    m["c"] = [float(a) for a in lin(c)]
    nt, N, L, p = nodes(m)
    if painted:
        src = from_paint(nt, 1 if cover in ("bare", "wool") else .7)
        L(src, p.inputs["Base Color"])
        if "Subsurface Color" in p.inputs:
            L(src, p.inputs["Subsurface Color"])
    put(p, {"axolotl": (.55, .20, .16), "octopus": (.30, .12, .22)}.get(kind, (.26, .12, .09)), "Subsurface Radius")
    co, last = N("ShaderNodeTexCoord"), None
    # its own surface: warts, fine folds, pores
    B = {"frog": (("cell", 13, .060), ("cell", 38, .020), ("noise", 5, .030)),
         "octopus": (("cell", 9, .070), ("noise", 14, .050), ("cell", 40, .018)),
         "axolotl": (("noise", 6, .035), ("noise", 40, .008)),
         "chameleon": (("cell", 26, .022),)}.get(kind, (("cell", 30, .005), ("noise", 9, .008)))
    for t_, scale, d in B:
        t = N("ShaderNodeTexVoronoi" if t_ == "cell" else "ShaderNodeTexNoise")
        t.inputs["Scale"].default_value = scale
        L(co.outputs["Object"], t.inputs["Vector"])
        b = N("ShaderNodeBump")
        b.invert = t_ == "cell"
        b.inputs["Distance"].default_value = d
        if t_ == "cell":
            t.feature = "SMOOTH_F1"
        L(t.outputs["Distance" if t_ == "cell" else "Fac"], b.inputs["Height"])
        if last:
            L(last.outputs[0], b.inputs["Normal"])
        last = b
    L(last.outputs[0], p.inputs["Normal"])
    return m


def painted_hair(**o):
    m = hair_stuff("#808080", **o)
    nt = m.node_tree
    r = next(n for n in nt.nodes if n.type == "VALTORGB")
    d, l = o.get("dark", .80), o.get("light", 1.25)
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (d * .5,) * 3 + (1,), (min(1, l * .5),) * 3 + (1,)
    x = nt.nodes.new("ShaderNodeMixRGB")
    x.blend_type, x.inputs[0].default_value = "MULTIPLY", 1
    hue = next(n for n in nt.nodes if n.type == "HUE_SAT")
    nt.links.new(r.outputs[0], x.inputs[1])
    nt.links.new(from_paint(nt), x.inputs[2])
    g = nt.nodes.new("ShaderNodeMixRGB")   # the ramp is halved to fit 0 to 1: given back here
    g.blend_type, g.inputs[0].default_value, g.inputs[2].default_value = "ADD", 1, (.012, .012, .012, 1)
    y = nt.nodes.new("ShaderNodeMixRGB")
    y.blend_type, y.inputs[0].default_value, y.inputs[2].default_value, y.use_clamp = "MULTIPLY", 1, (2, 2, 2, 1), False
    nt.links.new(x.outputs[0], y.inputs[1])
    nt.links.new(y.outputs[0], g.inputs[1])
    nt.links.new(g.outputs[0], hue.inputs["Color"])
    return m


def scatter(o, V, d, seed=1):
    """Points over a thing, none nearer another than d: (place, which way is out, the nearest point of the mesh)."""
    me = o.data
    me.calc_loop_triangles()
    T = np.array([t.vertices for t in me.loop_triangles])
    A, B, C_ = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    X = np.cross(B - A, C_ - A)
    ar = np.linalg.norm(X, axis=1) / 2
    g = np.random.RandomState(seed)
    n = int(ar.sum() / (d * d) * 7)
    i = g.choice(len(T), n, p=ar / ar.sum())
    u, v = g.rand(2, n)
    f = u + v > 1
    u, v = np.where(f, 1 - u, u), np.where(f, 1 - v, v)
    P = A[i] + (B - A)[i] * u[:, None] + (C_ - A)[i] * v[:, None]
    N = X[i] / np.maximum(ar[i] * 2, 1e-12)[:, None]
    q, near, out = np.floor(P / d).astype(int), {}, []
    for k in range(n):
        a, b, c = q[k]
        if any(np.sum((P[j] - P[k]) ** 2) < d * d for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) for j in near.get((a + x, b + y, c + z), ())):
            continue
        near.setdefault((a, b, c), []).append(k)
        out.append(k)
    return P[out], N[out], T[i[out], 0]


def shingle(o, V, col, kind, size, keep=None, tall=None, seed=1):
    """Scales, or feathers: laid over one another like tiles, each from its root up, its end hanging."""
    feather = KINDS[kind]["cover"] == "feathers"
    P, N, at_ = scatter(o, V, size * (.50 if feather else .80), seed)
    g = np.random.RandomState(seed)
    nu, nv = (5, 7) if feather else (4, 5)
    U, W = np.meshgrid(np.linspace(-1, 1, nu), np.linspace(0, 1, nv))
    if feather:
        wide = .52 * np.sin(np.clip(W * .92 + .08, 0, 1) * PI) ** .62
        X, Y, Z = U * wide, W * 1.75, .10 * (1 - U ** 2) + .02 + .34 * W ** 2
    else:
        wide = .60 * np.sqrt(np.clip(1 - (W * 2 - 1) ** 2 * .96, 0, 1))
        X, Y, Z = U * wide, (W - .35) * 1.28, .20 * (1 - U ** 2) * np.sin(W * PI) ** .6 + .10 * W
    base = np.stack([X, Y, Z], -1).reshape(-1, 3)
    uv0 = np.stack([U * .5 + .5, W], -1).reshape(-1, 2)
    quads = np.array([(j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i) for j in range(nv - 1) for i in range(nu - 1)])
    VV, FF, CC = [], [], []
    for p, n, a in zip(P, N, at_):
        if keep and not keep(Vector(p)):
            continue
        s = size * (tall(Vector(p)) ** .7 if tall else 1) * (.85 + .3 * g.rand())
        down = np.array([p[0] * .35, -1.0, .15]) if feather else np.array([p[0] * .5, -.6 + p[1] * .3, -.5])
        down = down + g.randn(3) * (.13 if feather else .05)
        down -= n * down.dot(n)
        ln = np.linalg.norm(down)
        if ln < 1e-3:
            down, ln = np.array([1.0, 0, 0]), 1
        down /= ln
        side = np.cross(down, n)
        lift = (.8 + .7 * g.rand()) if feather else 1
        FF.append(quads + len(VV) * len(base))
        VV.append(p + (base[:, :1] * side + base[:, 1:2] * down + base[:, 2:3] * n * lift) * s)
        sh = (.62 + .55 * W.reshape(-1, 1)) if feather else (.80 + .35 * np.sin(W * PI).reshape(-1, 1))
        CC.append(np.clip(col[a][None] * sh * (1 + .16 * g.randn()), 0, 1))
    if not VV:
        return
    F = np.concatenate(FF)
    vv, cc = np.concatenate(VV), np.concatenate(CC)
    uv = np.tile(uv0, (len(VV), 1))[F].reshape(-1, 2)
    if feather:
        m = material("#ffffff", rough=.62, sheen=.5, spec=.25)
    else:
        fish = KINDS[kind].get("sheen", 0)
        m = material("#ffffff", rough=.24 if fish else .34, coat=.8 if fish else .35, coat_rough=.10 if fish else .18, spec=.7 if fish else .5, sss=.05, metal=.30 if fish else 0)
    nt, NN, L, p_ = nodes(m)
    L(from_paint(nt), p_.inputs["Base Color"])
    if feather:   # the fine ribs of a feather, slanting from its quill
        u, sep, ab, mx, sn, bp = NN("ShaderNodeUVMap"), NN("ShaderNodeSeparateXYZ"), NN("ShaderNodeMath"), NN("ShaderNodeMath"), NN("ShaderNodeMath"), NN("ShaderNodeBump")
        u.uv_map = "uv"
        L(u.outputs[0], sep.inputs[0])
        sb = NN("ShaderNodeMath"); sb.operation = "SUBTRACT"; sb.inputs[1].default_value = .5
        L(sep.outputs[0], sb.inputs[0]); ab.operation = "ABSOLUTE"; L(sb.outputs[0], ab.inputs[0])
        mx.operation = "MULTIPLY_ADD"; mx.inputs[1].default_value = -1.0
        L(ab.outputs[0], mx.inputs[0]); L(sep.outputs[1], mx.inputs[2])
        k = NN("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = 70
        L(mx.outputs[0], k.inputs[0]); sn.operation = "SINE"; L(k.outputs[0], sn.inputs[0])
        bp.inputs["Distance"].default_value = .006
        L(sn.outputs[0], bp.inputs["Height"]); L(bp.outputs[0], p_.inputs["Normal"])
        tr, mix_ = NN("ShaderNodeBsdfTranslucent"), NN("ShaderNodeMixShader")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        mix_.inputs[0].default_value = .30
        L(from_paint(nt), tr.inputs[0]); L(p_.outputs[0], mix_.inputs[1]); L(tr.outputs[0], mix_.inputs[2]); L(mix_.outputs[0], out.inputs[0])
    n = obj((vv, F, uv, None), m, o.parent)
    n.matrix_basis = o.matrix_basis.copy()
    s_ = np.where(cc < .0031308, cc * 12.92, 1.055 * np.maximum(cc, 1e-6) ** (1 / 2.4) - .055)
    lay_ = n.data.vertex_colors.new(name="paint")
    lay_.data.foreach_set("color", np.concatenate([s_, np.ones((len(s_), 1))], 1)[F.ravel()].astype(np.float32).ravel())
    return n


def cover(o, kind, c, part, keep=None, tall=None, k=1, seed=0):
    """Dresses a thing in what its kind is covered in. k: how long or large, against the head's."""
    K = KINDS[kind]
    V, col = coat(o, kind, c, part, seed)
    o.data.materials[0] = hide(kind, c)
    w = K["cover"]
    if w == "fur":
        ln = K["ln"] * k
        grow(o, painted_hair(), ln, 1500 * max(1, (.085 / K["ln"])) * (1 if k > .8 else 1.6), .0036 * (1 if k > .8 else .8), keep, kids=16, tall=tall)
    elif w == "wool":
        grow(o, painted_hair(light=1.45, dark=.95), K["ln"] * k, 900 * (1 if k > .8 else 1.8), .0040, keep, kids=26, tall=tall, comb=(0, -.15, 0), clump=.82, rnd=.2)
        s = o.particle_systems[0].settings
        s.kink, s.kink_amplitude, s.kink_frequency, s.kink_shape, s.kink_flat = "CURL", .030 * max(.6, k), 3.4, .1, 0
        s.child_radius, s.render_step = .06, 4
    elif w in ("feathers", "scales"):
        shingle(o, V, col, kind, K["size"] * k, keep, tall, seed + 1)
        if w == "feathers":
            grow(o, painted_hair(), .05 * k, 700, .0028, keep, kids=10, tall=tall)


# ---- hair
def hair_stuff(c, light=1.25, dark=.80, rough=.30):
    m = bpy.data.materials.new("hair")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, K = nt.nodes.new, nt.links.new
    out, h, info, r = N("ShaderNodeOutputMaterial"), N("ShaderNodeBsdfHair"), N("ShaderNodeHairInfo"), N("ShaderNodeValToRGB")
    c = lin(c)
    r.color_ramp.elements[0].color = tuple(np.clip(c * dark, 0, 1)) + (1,)
    r.color_ramp.elements[1].color = tuple(np.clip(c * light + .10, 0, .95)) + (1,)
    K(info.outputs["Intercept"], r.inputs[0])
    src = r.outputs[0]
    # a strand is its own colour, lit through as well as on, with a thin shine along it
    d, t, a, b = N("ShaderNodeBsdfDiffuse"), N("ShaderNodeBsdfTranslucent"), N("ShaderNodeMixShader"), N("ShaderNodeMixShader")
    v, x = N("ShaderNodeHueSaturation"), N("ShaderNodeMapRange")
    x.inputs[3].default_value, x.inputs[4].default_value = .82, 1.15
    K(info.outputs["Random"], x.inputs[0]); K(x.outputs[0], v.inputs["Value"]); K(src, v.inputs["Color"])
    K(v.outputs[0], d.inputs[0]); K(v.outputs[0], t.inputs[0])
    a.inputs[0].default_value, b.inputs[0].default_value = .38, .055
    K(d.outputs[0], a.inputs[1]); K(t.outputs[0], a.inputs[2])
    h.component = "Reflection"
    h.inputs["RoughnessU"].default_value, h.inputs["RoughnessV"].default_value = .25, .5
    K(a.outputs[0], b.inputs[1]); K(h.outputs[0], b.inputs[2]); K(b.outputs[0], out.inputs[0])
    return m


def grow(o, mat, length, dense, thick, keep=None, comb=(0, -.35, 0), kids=9, clump=.35, rnd=.35, tall=None, stand=.75):
    """Fur on a thing. dense: guide hairs to a unit of area. keep(p): 0 to 1, how much grows at a point of it (its own space)."""
    # its own stretch goes into its shape, or the fur would be stretched with it
    t, q, k = o.matrix_basis.decompose()
    o.data.transform(Matrix.Diagonal(k).to_4x4())
    o.matrix_basis = Matrix.LocRotScale(t, q, None)
    me = o.data
    area = sum(p.area for p in me.polygons)
    o.data.materials.append(mat)
    ps = o.modifiers.new("fur", "PARTICLE_SYSTEM").particle_system
    s = ps.settings
    s.type, s.count, s.hair_step, s.render_step, s.display_step = "HAIR", max(20, int(area * dense)), 3, 2, 2
    s.use_advanced_hair, s.use_modifier_stack = True, True
    s.hair_length = length
    s.normal_factor = length * stand
    s.object_align_factor = tuple(length * a for a in comb)
    s.factor_random, s.brownian_factor = length * rnd, length * .15
    s.root_radius, s.tip_radius, s.radius_scale = 1, .12, thick
    s.child_type, s.rendered_child_count = "INTERPOLATED", kids
    s.clump_factor, s.roughness_1, s.roughness_2, s.roughness_endpoint = clump, .012, .02, .015
    s.child_length_threshold, s.child_length = .4, 1
    s.material = len(o.data.materials)
    if keep:
        for name, fn in (("grow", keep), ("tall", tall or keep)):
            g = o.vertex_groups.new(name=name)
            for v in me.vertices:
                w = float(np.clip(fn(v.co), 0, 1))
                if w > 0:
                    g.add([v.index], w, "REPLACE")
        ps.vertex_group_density, ps.vertex_group_length = "grow", "tall"


# ---- eyes
LID = .86   # how far over its middle an open eye's lid stands, in turns of the ball


def iris_image(c, seed, n=512, pupil=.40, shape=(1, 1)):
    """The coloured part of an eye: threads running in to the pupil, a paler ring round it, a dark edge."""
    X, Y = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n))
    R, A = np.hypot(X, Y), np.arctan2(Y, X)
    g = np.random.RandomState(seed)
    ray = np.zeros_like(R)
    for f in list(range(9, 40, 3)) + list(range(45, 170, 9)):
        ray += np.cos(A * f + g.rand() * 6.3 + np.sin(R * (4 + g.rand() * 9) + g.rand() * 6) * 1.1) * (.5 + .5 * g.rand()) / (1 + f / 60)
    ray = np.clip(ray / 5.0, -1, 1)
    c = lin(c)
    # the hole may be wide or tall; the rest is round whatever the hole is
    H = np.hypot(X / shape[0], Y / shape[1])
    odd = shape != (1, 1)
    t = np.clip((R - pupil * .7) if odd else (R - pupil) / (1 - pupil), 0, 1)
    ring = np.exp(-((t - .16 - .05 * ray) / .13) ** 2)
    a = c[None, None] * (.42 + .75 * (1 - np.abs(t - .45) * 1.3))[..., None] * (1 + .75 * ray[..., None])
    a = a + (lin("#e8b45a")[None, None] * .55 - a * .3) * ring[..., None]
    edge = np.clip((1.0 - R) / .20, 0, 1) ** .8
    a = a * (.06 + .94 * edge[..., None])
    hole = np.clip((H - pupil + .018 * ray) / .025, 0, 1)[..., None]
    cv = Canvas("#000000", n // 2, n // 2, 2)
    cv.a = np.clip(a * hole + .001, 0, 1).astype(np.float32)
    return cv.image()


def white_image(seed, n=512):
    """The white of an eye, looked at from the front: warmer to its rim, a few threads of red there."""
    X, Y = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n))
    R = np.hypot(X, Y)
    a = lin("#f6efe6")[None, None] * np.ones((n, n, 1))
    a = a + (lin("#e2a596") - a) * (np.clip((R - .58) / .42, 0, 1) ** 1.6 * .62)[..., None]
    g = np.random.RandomState(seed + 5)
    V = np.zeros((n, n))
    for _ in range(26):
        th, r, d = g.rand() * 6.3, 1.0, 0
        w = .9 + g.rand()
        while r > .60 + g.rand() * .05:
            x, y = int((r * math.cos(th) + 1) / 2 * (n - 1)), int((r * math.sin(th) + 1) / 2 * (n - 1))
            V[max(0, y - 1):y + 1, max(0, x - 1):x + 1] = max(.15, (r - .55) * w)
            d = d * .85 + g.randn() * .012
            th, r = th + d, r - .0028
    a = a + (lin("#c8503f") - a) * (np.clip(V, 0, 1) * .55)[..., None]
    cv = Canvas("#ffffff", n // 2, n // 2, 2)
    cv.a = np.clip(a, 0, 1).astype(np.float32)
    return cv.image()


def wet():
    m = lens_glass("#ffffff", 0)
    f = next(n for n in m.node_tree.nodes if n.type == "FRESNEL")
    f.inputs[0].default_value = 1.5
    next(n for n in m.node_tree.nodes if n.type == "BSDF_GLOSSY").inputs["Roughness"].default_value = .025
    # it shines where it faces the light, and does not turn to glass at its rim
    nt = m.node_tree
    x = nt.nodes.new("ShaderNodeMath")
    x.operation, x.inputs[1].default_value = "MINIMUM", .09
    to = f.outputs[0].links[0].to_socket
    nt.links.new(f.outputs[0], x.inputs[0])
    nt.links.new(x.outputs[0], to)
    return m


def lids_of(U, W, a0, a1, k):
    b, f = (U - .5) * PI * .985, a0 + W * (a1 - a0)
    return np.sin(b) * k, np.cos(b) * np.sin(f) * k, np.cos(b) * np.cos(f) * k


def living_eye(parent, at_, rx, ry, rz, skin, colour, seed, lash, A0=.92, pupil=.62, shape=(1, 1), coat_=None):
    """An eye: a white ball, a coloured iris sunk in it, a clear wet dome over that, and lids that slide over it."""
    e = group(parent, at_ @ xf(None, None, (rx, ry, rz)), "eye")
    p = group(e, None, "turn")

    def seat(U, W):
        a, t = U * 2 * PI, A0 + W * (PI * .62 - A0)
        return np.sin(t) * np.cos(a), np.sin(t) * np.sin(a), np.cos(t)
    g = grid(seat, 96, 30, True)
    v = g[0][np.asarray(g[1])].reshape(-1, 3)
    obj((g[0], g[1], v[:, :2] * .5 + .5, None), material("#ffffff", rough=.28, sss=.12, tex=white_image(seed), spec=.4), p)
    q = math.sin(A0)

    def dish(U, W):
        a, r = U * 2 * PI, W * q
        return r * np.cos(a), r * np.sin(a), math.cos(A0) - .012 - .09 * (1 - W ** 2)
    g = grid(dish, 96, 24, True)
    v = g[0][np.asarray(g[1])].reshape(-1, 3)
    obj((g[0], g[1], v[:, :2] / q * .5 + .5, None), material("#ffffff", rough=.6, tex=iris_image(colour, seed, pupil=pupil, shape=shape), spec=.1, emit=0), p)

    def dome(U, W):
        a, t = U * 2 * PI, W * PI * .55
        k = 1.006 + .075 * np.clip(1 - (t / (A0 * 1.12)) ** 2, 0, 1) ** 1.2
        return np.sin(t) * np.cos(a) * k, np.sin(t) * np.sin(a) * k, np.cos(t) * k
    d = obj(grid(dome, 96, 40, True), wet(), p)
    d.visible_shadow = False
    obj(grid(lambda U, W: lids_of(U, W, .97, 2.1, 1.08), 64, 18), skin, e, thick=.06)
    obj(torus(1.03, .085, nu=96), skin, e, xf((0, 0, .12)))
    up = group(e, None, "lid")
    # the part of the lid that a blink brings out has the same fur, very short, laid downwards
    lo = grid(lambda U, W: lids_of(U, W, LID, 2.7, 1.105), 64, 30)
    obj(lo, skin, up, thick=.07)
    if coat_ is not None:              # closed, the lid is as furry as the rest
        K = (rx + ry) / 2
        f_ = obj(grid(lambda U, W: lids_of(U * .94 + .03, W, LID + .24, 2.6, 1.13), 64, 30), skin, up)
        f_.parent, f_.matrix_basis = up, Matrix()
        grow(f_, hair_stuff(coat_, light=1.5, dark=1.1), .012 / K, 9000 * K * K, .0022 / K, None, comb=(0, 0, 0), kids=14, stand=.8)
    # the wet line where the lower lid meets the eye
    pts = [(math.sin(b) * 1.03, -math.cos(b) * math.sin(.93) * 1.03, math.cos(b) * math.cos(.93) * 1.03) for b in np.linspace(-1.25, 1.25, 15)]
    obj(tube(pts, .014, 40, 10), material("#e9a99a", rough=.05, coat=1, coat_rough=0, sss=.2), e)
    # the dark line of its edge: all there is of an eye that is shut
    pts = [(math.sin(b) * 1.17, math.cos(b) * math.sin(LID - .02) * 1.17, math.cos(b) * math.cos(LID - .02) * 1.17) for b in np.linspace(-1.2, 1.2, 15)]
    obj(tube(pts, .034, 40, 10), lash or material(colour_of(skin) * .10, rough=.5), up)
    # lashes: along the edge of the upper lid, longer to the outside
    R = np.random.RandomState(seed)
    for b in np.linspace(-1.15, 1.15, 26) if lash else ():
        b += R.randn() * .02
        k = 1.14
        a = Vector((math.sin(b) * k, math.cos(b) * math.sin(LID) * k, math.cos(b) * math.cos(LID) * k))
        n = a.normalized()
        ln = (.17 + .10 * abs(b)) * (.85 + .3 * R.rand())
        tip = a + Vector((n.x * 1.2 + b * .15, .55, .75)).normalized() * ln
        mid = a + Vector((n.x, .05, 1)).normalized() * ln * .55
        obj(tube([tuple(a), tuple(mid), tuple(tip)], .011, 6, 5), lash, up)
    return e, p, up


def lid_turn(up, blink, rest=0):
    """Lids: 0 open, 1 shut."""
    up.matrix_basis = xf(None, ((rest + (1 - rest) * blink) * (LID + .72), 0, 0))


def window():
    """A tall window, seen only as its light in a wet eye."""
    d = bpy.data.lights.new("w", "AREA")
    d.shape, d.size, d.size_y, d.energy = "RECTANGLE", 2.6, 3.4, 420
    o = bpy.data.objects.new("w", d)
    bpy.context.scene.collection.objects.link(o)
    o.location = (-3.4, -7.5, 6.4)
    o.rotation_euler = (Vector((0, 0, 1.6)) - o.location).to_track_quat("-Z", "Y").to_euler()
    o.visible_diffuse = o.visible_transmission = o.visible_camera = False


# ---- a Wall bot, dressed
def dress(s):
    """Everything of a Wall bot that is bare gets its coat, except where something lies on it."""
    s.pose()
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    S = bpy.context.scene
    kind, way, seed = s.kind, s.way, s.seed
    todo = [o for o in s.g.children_recursive if o.type == "MESH" and o not in s.own and o not in s.lips and o.data.materials[0].name.startswith("skin")]
    dressed = s.look["top"] not in ("none", "jacket", "overalls")
    soft = way in ("fur", "wool", "feathers")
    reach = {"fur": .06, "wool": .07, "feathers": .06, "scales": .035, "bare": 0}[way]
    jobs = []
    for o in todo:
        head = o.parent == s.H and len(o.data.vertices) > 8000
        size = max(o.dimensions)
        if size < .12 or (dressed and o.parent == s.g and size > .8 and o.location.y < .1):
            continue      # its body, under its clothes
        k = min(1, max(.30, size / 1.5)) * (.78 if way in ("fur", "wool") else .85)
        ok = None
        if reach:
            W = o.matrix_world
            N3 = W.to_3x3().inverted().transposed()
            sc = o.matrix_basis.to_scale()
            ok = kdtree.KDTree(len(o.data.vertices))
            free = []
            for v in o.data.vertices:
                p, n = W @ v.co, (N3 @ v.normal).normalized()
                f = p.z > .34 or head     # and none in its shoes
                for d in (n, (n + Vector((.6, 0, 0))).normalized(), (n - Vector((.6, 0, 0))).normalized(), (n - Vector((0, 0, .7))).normalized(), (n + Vector((0, 0, .7))).normalized()):
                    hit, q, _, _, w, _ = S.ray_cast(dg, p + n * .004, d, distance=reach * k * 2 if head else max(.11, reach * k * 1.5))
                    if not f or (hit and w.original not in todo and w.original not in s.own):
                        f = False
                        break
                free.append(f)
                ok.insert(Vector((v.co.x * sc.x, v.co.y * sc.y, v.co.z * sc.z)), v.index)
            ok.balance()
        jobs.append((o, head, k, (lambda p, ok=ok, free=free: float(free[ok.find(p)[1]])) if ok else None))
    x, y, rx, ry = s.at
    near = lambda p: (math.hypot((p.x - x) / (rx * 1.04), (p.y - y) / (ry * 1.07)), math.hypot(p.x / .24, (p.y - s.my) / .13)) if p.z > 0 else (9, 9)
    low = .5 if way == "scales" else .25
    for o, head, k, keep in jobs:
        tall = None
        if head:
            k = .9 if way != "fur" else .80
            k0 = keep or (lambda p: 1.0)
            keep = lambda p, k0=k0: k0(p) * float(near(p)[0] > (.92 if way == "fur" else 1.04) and near(p)[1] > .9)
            tall = lambda p: low + (1 - low) * min(1, max(0, (min(near(p)) - .95) / .9)) ** .8
        if way == "wool" and s.phones:
            k *= .5
        cover(o, kind, s.col, "head" if head else "part", keep, tall, k, seed)
    for o in [o for a, _ in s.ants for o in a.children]:
        if o not in todo and o.type == "MESH" and .12 < max(o.dimensions) < .5 and "paint" not in o.data.vertex_colors:
            c = mix(s.paper, "#ffc94a", .6)
            if soft:
                grow(o, hair_stuff(c, light=1.05, dark=.85), .045, 5200, .0027, kids=14, comb=(0, 0, 0))
            else:
                o.data.materials[0] = material(c, rough=.18, coat=1, coat_rough=.03, sss=.8, emit=.2)
    if kind == "axolotl" and not s.phones:
        red = hair_stuff("#e8506f", light=1.4, dark=.85)
        for q in (-1, 1):
            for a_, ln in ((.62, .50), (.12, .56), (-.38, .42)):
                d = Vector((q * math.cos(a_), math.sin(a_), -.25)).normalized()
                b = Vector((d.x * s.sx * .93, d.y * s.sy * .93, -.10))
                P = [tuple(b + d * ln * t + Vector((0, .16 * t * t, 0))) for t in (0, .33, .66, 1)]
                t = obj(tube(P, .046, 30, 14), hide(kind, "#ff8fa6", False), s.H)
                grow(t, red, .080, 1900, .0027, None, comb=(q * .5, .5, 0), kids=8, clump=.6, stand=.9)


if "JOB_X" not in globals():
    main()
