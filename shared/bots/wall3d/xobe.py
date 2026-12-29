"""
XOBE ON THE VIDEO CALL, PHOTOGRAPHED (docs/wall3d.md "Xobe on the call"): who the call is with, head and chest, a living
creature of another kind in each of eight colours, in a knitted jumper, on nothing: what is behind him is a picture of its own (backdrops.py), and any goes with any.
Made ahead by tulmi/scripts/call3d.ts and shipped (tulmi/faces/call), never made by the server.

  JOB: {"here": dir, "out": dir, "width": 720, "height": 1440, "samples": 16, "threads": 4,
        "colours": {"kind", "skin", "knob", "shirt", "dots"}, "eyes": 1,
        "frames": [{"id": "talk-03", ...a pose}]}      -> x-<id>.png, the frame's lower PART
"""
import os
JOB_X = JOB if "JOB" in globals() else None
if JOB_X is None:
    import json, sys
    JOB_X = json.load(open(sys.argv[-1]))
HERE = JOB_X["here"]
JOB = {"bots": []}
for part_ in ("bot.py", "alive.py"):
    exec(open(os.path.join(HERE, part_)).read())

W_, H_ = JOB_X.get("width", 720), JOB_X.get("height", 1440)
PART = JOB_X.get("part", .88)  # he is photographed in this much of the frame, from its foot: over him there is only wall
TALLX = JOB_X.get("tall", 8.2)  # the whole frame's height, in heads' radii
FOOT = JOB_X.get("foot", 3.55)  # how far under his neck the frame's foot is
SX, SY, SZ = 1.32, 1.16, 1.14  # his head
C = JOB_X["colours"]             # and "kind": which creature he is in this colour (alive.py KINDS)
ONE = JOB_X.get("eyes", 1) == 1  # one eye in the middle, as every Wall bot has; two is Xobe while you wait (waiting.py)
EX, EY, ER = (0, .20, .53) if ONE else (.49, .08, .39)  # how far out, how high, how large
SIDES = (0,) if ONE else (-1, 1)
NOSE, LIPS = (-.42, -.21) if ONE else (-.17, 0)         # how high his nose is; how much lower his mouth
LIFT = 0                       # how far off his skin on_head() is: his mouth is drawn clear of his coat


def on_head(x, y, out=0.0):
    out += LIFT
    z = SZ * math.sqrt(max(1e-4, 1 - (x / SX) ** 2 - (y / SY) ** 2))
    n = Vector((x / SX ** 2, y / SY ** 2, z / SZ ** 2)).normalized()
    return Vector((x, y, z)) + n * out, n


def lay(x, y, out=0.0):
    p, n = on_head(x, y, out)
    return facing(p, n)


class Xobe:
    def __init__(s, root):
        s.kind = C["kind"]
        s.way = KINDS[s.kind]["cover"]
        s.skin = hide(s.kind, {"axolotl": mix(C["skin"], "#ffe3e6", .4), "lamb": "#e9b9a6"}.get(s.kind, C["skin"]), False)
        s.shirt = knit(C["shirt"], 6.5)
        s.band = knit(C["dots"], 6.5)
        s.edge = rib(lin(C["shirt"]) * .93)
        s.ink = material(mix(C["skin"], "#1c0a0a", .86), rough=.5)
        s.inside = material("#5c0f1d", rough=.5, sss=.2)
        s.tongue = material("#f0647a", rough=.35, coat=.5, coat_rough=.15, sss=.4)
        s.teeth = material("#fffaf2", rough=.25, coat=.5, coat_rough=.1, sss=.2)
        s.g = group(root, None, "xobe")
        s.B = group(s.g, None, "body")
        s.H = group(s.g, None, "head")
        s.now = []
        s.torso()
        s.head()

    def torso(s):
        # Long enough that the frame's foot never comes to the end of him: he goes on under it.
        P = [(0, -6.2), (1.58, -6.1), (1.62, -4.8), (1.60, -3.6), (1.57, -2.6), (1.50, -1.9), (1.42, -1.15), (1.18, -.50), (.90, -.10), (.52, .10), (.0, .14)]
        t = np.linspace(0, 1, 66)
        xs = np.interp(t, np.linspace(0, 1, len(P)), [p[0] for p in P])
        ys = np.interp(t, np.linspace(0, 1, len(P)), [p[1] for p in P])
        k = np.ones(9) / 9
        xs, ys = (np.convolve(np.pad(a, 4, "edge"), k, "valid") for a in (xs, ys))
        xs[-1] = xs[0] = 0

        def fn(U, W, y0=None, y1=None, off=0):
            a = U * 2 * PI
            if y0 is None:
                r, y = np.interp(W, t, xs), np.interp(W, t, ys)
            else:
                y = y0 + (y1 - y0) * W
                r = np.interp(-y, -ys[::-1], xs[::-1]) + off
            return np.sin(a) * r, y, np.cos(a) * r * .86
        # a knitted jumper: two bands of his own colour round it, and a collar rolled over
        obj(grid(fn, 160, 120, True), s.shirt, s.B)
        for y0, y1 in ((-1.42, -1.12), (-1.86, -1.56)):
            obj(grid(lambda U, W: fn(U, W, y0, y1, .012 * np.sin(np.clip(W, 0, 1) * PI) ** .3), 160, 12, True), s.band, s.B)
        for y, R, q in ((-.06, .74, .150), (.10, .66, .135)):
            obj(torus(R, q, nu=120, nv=24), s.edge, s.B, xf((0, y, 0), (PI / 2, 0, 0), (1, .92, 1)), fuzz=(4000, .010))

    def head(s):
        c, kind, way, K = C["skin"], s.kind, s.way, KINDS[s.kind]
        v, f = ball(1, 100 if way == "bare" else 60)[:2]
        k = v * [SX, SY, SZ]
        inn = (k[:, 2] > 0) & (np.min([np.hypot((k[:, 0] - q * EX) / ER, (k[:, 1] - EY) / ER) for q in SIDES], axis=0) < .80)
        f = np.asarray(f)[~inn[np.asarray(f)].all(1)]
        h = obj((k, f, np.zeros((f.size, 2)), None), s.skin, s.H)

        def near(p):
            if p.z < 0:
                return 9, 9
            return (min(math.hypot((p.x - q * EX) / ER, (p.y - EY) / (ER * 1.03)) for q in SIDES), math.hypot(p.x / .36, (p.y + .45 - LIPS) / .19))

        def keep(p):
            a, b = near(p)
            if way == "wool":   # a lamb's face is bare
                return float(p.z < .25 or p.y > (.74 if ONE else .52) + .1 * math.cos(p.x * 3) or math.hypot(p.x / .98, (p.y + (.03 if ONE else .12)) / (.88 if ONE else .74)) > 1)
            return float(a > (.92 if way == "fur" else 1.02) and b > .80)

        def tall(p):
            a, b = near(p)
            return (.5 if way == "scales" else .22) + (.5 if way == "scales" else .78) * min(1, max(0, (min(a, b * 1.05) - .95) / 1.1)) ** .8
        cover(h, kind, c, "head", keep, tall if way != "wool" else None)
        soft = way in ("fur", "wool", "feathers")
        if way == "wool":   # the short velvet of its face
            grow(h, painted_hair(light=1.05), .020, 5000, .0014, lambda p: float(not keep(p) and near(p)[0] > .95 and near(p)[1] > .8), kids=5)
        if kind == "axolotl":
            red = hair_stuff("#e8506f", light=1.4, dark=.85)
            for q in (-1, 1):
                for i, (a_, ln) in enumerate(((.75, .72), (.20, .80), (-.35, .62))):
                    d = Vector((q * math.cos(a_), math.sin(a_), -.25)).normalized()
                    b = Vector((d.x * SX * .93, d.y * SY * .93, -.12))
                    P = [tuple(b + d * ln * t + Vector((0, .20 * t * t, 0))) for t in (0, .33, .66, 1)]
                    t = obj(tube(P, .062, 30, 14), hide(kind, "#ff8fa6", False), s.H)
                    grow(t, red, .115, 1100, .0036, None, comb=(q * .5, .5, 0), kids=8, clump=.6, stand=.9)
        elif soft:
            for q in (-1, 1):
                up = kind in ("fox", "tiger")
                if up:   # pricked ears
                    e = group(s.H, xf((q * .92, .66, -.02), (-.05, q * .20, -q * .58)), "ear")

                    def shape(U, W, w=.40, h=1.0, d=.19):
                        a = U * 2 * PI
                        r_ = w * np.maximum(1e-3, 1 - W) ** (.62 if kind == "fox" else .42)
                        z = r_ * np.sin(a) * (d / w)
                        return r_ * np.cos(a), W * h * (1 if kind == "fox" else .72), np.where(z > 0, z * .15, z)
                    b = obj(grid(shape, 40, 24, True, True), s.skin, e)
                    cover(b, kind, c, "ear", k=.55)
                    i_ = obj(grid(lambda U, W: tuple(a * t for a, t in zip(shape(U, W, .27, .80, .12), (1, 1, 1))), 30, 16, True, True), hide("fox", mix(c, "#ffd9c9", .75), False), e, xf((0, .02, .05)))
                    grow(i_, hair_stuff("#fff0e2"), .055, 600, .0026, lambda p: float(p.z > -.01), comb=(0, .9, .1), kids=8)
                elif kind == "lamb":   # ears that hang out sideways
                    e = group(s.H, xf((q * 1.28, .22, .16), (.1, q * .3, -q * 1.95)), "ear")
                    b = obj(ball(1, 24), s.skin, e, xf((0, .26, 0), None, (.20, .44, .08)))
                    coat(b, kind, c, "ear"); b.data.materials[0] = hide(kind, c)
                    grow(b, painted_hair(light=1.05), .035, 3000, .002, kids=8)
        # a nose, or a beak
        if kind in ("fox", "tiger", "lamb"):
            m = lay(0, NOSE, .065 if kind != "lamb" else .0)
            nose = material({"fox": "#1a0f10", "tiger": "#d9707a", "lamb": "#e58f8c"}[kind], rough=.30, coat=.7, coat_rough=.12, sss=.2, grain=.010, grain_scale=60)
            v_, f_ = ball(1, 24)[:2]
            v_ = v_ * [.125, .080, .085]
            v_[:, 0] *= 1 + 3.2 * v_[:, 1]    # broad above, narrow below
            obj((v_, f_, None, None), nose, s.H, m)
            for q in (-1, 1):
                obj(ball(1, 12), material("#12080a", rough=.6), s.H, m @ xf((q * .055, -.012, .066), (0, 0, q * .5), (.022, .015, .02)))
        elif kind == "chick":
            v_, f_ = ball(1, 24)[:2]
            v_ = v_ * [.17, .085, .20]
            t_ = np.clip(v_[:, 2] / .20, 0, 1)
            v_[:, 0] *= 1 - .62 * t_ ** 1.5
            v_[:, 1] = v_[:, 1] * (1 - .5 * t_) - .05 * t_ ** 2
            obj((v_, f_, None, None), material("#f28a1e", rough=.34, coat=.3, coat_rough=.2, sss=.25, grain=.004, grain_scale=40), s.H, lay(0, NOSE - .03, .03))
        elif kind in ("frog", "chameleon", "axolotl"):
            for q in (-1, 1):
                obj(ball(1, 12), material(lin(c) * .08, rough=.5), s.H, lay(q * .085, NOSE, .002 if way == "bare" else .03) @ xf(None, (0, 0, q * .6), (.026, .014, .008)))
        if kind == "chameleon":    # a crest of soft spines over the top of it
            for i, a_ in enumerate(np.linspace(-.62, .75, 9)):
                p_ = Vector((0, math.cos(a_) * SY, -math.sin(a_) * SZ))
                k_ = .30 * (1 - .5 * abs(a_))
                b = obj(tube([(0, -.05, 0), (0, k_ * .6, -.02), (0, k_, -.07)], .055, 10, 12), s.skin, s.H, xf(p_, (-a_, 0, 0), (.8, 1, 1.3)))
                cover(b, kind, "#e8c84a", "spine", k=.55)
        s.ants = []
        for q, P in ((-1, [(0, 0, 0), (-.04, .20, 0), (-.20, .36, .02), (-.26, .60, .03)]), (1, [(0, 0, 0), (.04, .26, 0), (.18, .56, .02), (.52, .56, .05)])):
            x = q * .46
            p = Vector((x, SY * math.sqrt(1 - (x / SX) ** 2) - .04, -.05))
            a = group(s.H, xf(p), "ant")
            t = obj(tube(P, .072, 48, 16), s.skin, a)
            if way in ("fur", "wool"):
                coat(t, kind, c, "ant"); t.data.materials[0] = hide(kind, c)
                grow(t, painted_hair(), .040, 2400, .0028, kids=16)
            elif way != "bare":
                cover(t, kind, c, "ant", k=.5)
            else:
                coat(t, kind, c, "ant"); t.data.materials[0] = hide(kind, c)
            b = obj(ball(.145, 24), hide("fox", C["knob"], False), a, xf(P[3]))
            if soft:
                grow(b, hair_stuff(C["knob"], light=1.05, dark=.85), .064, 3000, .0036, kids=16, comb=(0, 0, 0))
            else:   # a lit bead, as deep-water things carry
                b.data.materials[0] = material(C["knob"], rough=.18, coat=1, coat_rough=.03, sss=.8, emit=.25)
            s.ants.append((a, xf(p)))
        s.lash = material(lin(c) * .05, rough=.5)
        s.eyes = []
        for q in SIDES:
            m = lay(q * EX, EY, -.16 if way != "scales" else -.10) @ Matrix.Rotation(-q * .12, 4, "Y")
            e, pu, up = living_eye(s.H, m, ER, ER * 1.04, .33, s.skin, K["eye"], 7, s.lash if way in ("fur", "feathers") else None, shape=K["pupil"], coat_=lin(c) * .95 if soft and way != "wool" else None)
            s.eyes.append((e, pu, up))
        s.brow = hair_stuff(lin(c) * .16)
        s.hands = []
        for q in (-1, 1):
            h = group(s.g, None, "hand")
            s.hands.append(h)
            if kind == "octopus":     # the end of an arm, curled, its suckers inside the curl
                w_ = np.linspace(0, 1, 26)
                th = w_ * 4.6
                rr = .36 * (1 - .72 * w_)
                P_ = [(-q * (rr[i] * math.cos(th[i]) - .05), rr[i] * math.sin(th[i]) * 1.0 + .06, .10 * w_[i]) for i in range(26)]
                P_ = [(-q * .62, -.62, -.12), (-q * .42, -.32, -.06)] + P_
                m_ = tube(P_, .15, 90, 20)
                v_ = np.array(m_[0])
                c_ = np.array(P_)
                near_ = np.array([np.argmin(((c_ - p) ** 2).sum(1)) for p in v_])
                v_ = c_[near_] + (v_ - c_[near_]) * (1.15 - .78 * near_ / len(c_))[:, None]
                o = obj((v_, m_[1], None, None), s.skin, h)
                cover(o, kind, c, "hand")
                sk = material("#f7c9de", rough=.3, coat=.6, coat_rough=.1, sss=.4)
                for i in range(1, 25, 2):
                    p, n_ = Vector(P_[i + 1]), Vector((0, .03, 0)) - Vector(P_[i + 1])
                    k_ = (1.15 - .78 * i / 28)
                    f_ = (Vector((n_.x, n_.y, 0)).normalized() * .55 + Vector((0, 0, .85))).normalized()
                    obj(torus(.050 * k_, .021 * k_, nu=20, nv=8), sk, h, facing(p + f_ * .145 * k_, f_))
                continue
            if kind == "frog":        # long fingers with round pads
                o = obj(ball(1, 24), s.skin, h, xf((0, -.10, 0), None, (.23, .24, .17)))
                cover(o, kind, c, "hand")
                for a_, ln in ((-.75, .36), (-.22, .46), (.32, .46), (.95, .34)):
                    e_ = Vector((math.sin(a_) * ln, math.cos(a_) * ln - .06, .08))
                    o = obj(tube([(math.sin(a_) * .12, .0, 0), tuple(e_ * .6 + Vector((0, 0, .03))), tuple(e_)], .062, 14, 14), s.skin, h)
                    cover(o, kind, c, "finger")
                    o = obj(ball(1, 16), s.skin, h, xf(e_, (0, 0, -a_), (.105, .095, .075)))
                    cover(o, kind, mix(c, "#bfe6f5", .35), "pad")
                continue
            for i, (sc, n) in enumerate((((.35, .38, .30), 24), ((.12, .20, .12), 18))):
                b = obj(ball(1, n), s.skin, h, xf(None, None, sc) if not i else xf((-q * .27, .20, .10), (0, 0, q * .7), sc))
                cover(b, kind, c, "hand", k=.42 if way == "fur" else .5 if way == "wool" else .62)

    def line(s, pts, r, m, out=.0):
        o = obj(tube([tuple(on_head(x, y, out)[0]) for x, y in pts], r, 48, 12), m, s.H)
        s.now.append(o)
        return o

    def patch(s, fx, fy, out, m, n=40, k=10):
        """A shape laid on the front of his head: fx, fy (a, r) its edge, from the middle out."""
        V, F = [], []
        for j in range(k + 1):
            for i in range(n):
                a, r = i / n * 2 * PI, j / k
                V.append(tuple(on_head(fx(a, r), fy(a, r), out(r) if callable(out) else out)[0]))
        F = [(j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n) for j in range(k) for i in range(n)]
        o = obj((np.array(V), np.array(F), None, None), m, s.H)
        s.now.append(o)
        return o

    def mouth(s, smile, o, w, y=-.40):
        """smile: -1 to 1, the corners. o: how far open, 0 to 1. w: how wide, 0 (an "oo") to 1 (an "ee")."""
        global LIFT
        LIFT = {"fur": .044, "feathers": .050, "scales": .030}.get(s.way, .004)
        try:
            s.lips(smile, o, min(1.35, w * 1.12 + .12), y - .03 + LIPS)
        finally:
            LIFT = 0

    def lips(s, smile, o, w, y):
        W = .13 + .17 * w
        if o < .06:
            s.line([(q * W, y + (q * q - .4) * .13 * smile) for q in np.linspace(-1, 1, 11)], .036, s.ink, .004)
            return
        up, dn = .03 + .05 * o * (1 - max(0, smile) * .8), .05 + .27 * o
        cy = lambda x: y + .05 + (x / W) ** 2 * .10 * smile
        ex = lambda a: math.copysign(abs(math.cos(a)) ** .8, math.cos(a))
        fx = lambda a, r: ex(a) * W * r
        fy = lambda a, r: cy(ex(a) * W * r) + (up if math.sin(a) > 0 else dn) * math.sin(a) * r
        s.patch(fx, fy, lambda r: .006 - .0 * r, s.inside)
        n = 60
        E = [on_head(fx(a, 1), fy(a, 1), .004)[0] for a in np.linspace(0, 2 * PI, n + 1)[:-1]]
        s.now.append(obj(tube([tuple(p) for p in E], .018, 120, 12, True), s.skin, s.H))
        if o > .30:
            t = min(1, (o - .30) / .4)
            s.patch(lambda a, r: math.cos(a) * W * .56 * r, lambda a, r: y + .05 - dn * .72 + math.sin(a) * dn * .30 * t * r, lambda r: .010 + .022 * (1 - r * r), s.tongue)
        if o > .45 and smile > .3:
            s.patch(lambda a, r: ex(a) * W * .70 * r, lambda a, r: cy(ex(a) * W * .7 * r) + up * .2 + math.sin(a) * .030 * r, lambda r: .010 + .008 * (1 - r * r), s.teeth)

    def pose(s, id="", mouth=(.7, 0, .6), blink=0, happy=0, look=(0, 0), brow=(0, 0), nod=0, turn=0, tilt=0, hop=0, lean=0, l=None, r=None, perk=0, breath=0, lag=0):
        """look: where he looks. brow: up, and the inner ends up (worry). l, r: his hands, (x, y, turned, z), away when None. breath: 0 to 1.
        lag: how far his antennae trail behind his head."""
        for o in s.now:
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        s.now = []
        s.g.matrix_basis = xf((0, hop * .10, 0), (0, 0, lean * .03))
        s.B.matrix_basis = xf((0, 0, 0), (0, turn * .16, 0), (1 + .012 * hop + .012 * breath, 1 + .02 * hop + .006 * breath, 1 + .022 * breath))
        s.H.matrix_basis = xf((turn * .06 - tilt * .05, 1.16 + .022 * breath, .10 + max(0, nod) * .06), (nod * .20, turn * .36, tilt * .13))
        for i, (e, pu, up) in enumerate(s.eyes):
            q = SIDES[i]
            pu.matrix_basis = xf(None, (-look[1] * .30, look[0] * .42 - q * .05, 0))
            # One eye shut for a whole laugh is a face with nothing on it: it stays open and bright, and only a blink shuts it.
            lid_turn(up, max(blink, happy * .20 if ONE else happy))
            if s.way in ("fur", "wool"):
                u, v = brow
                if ONE:   # one brow over it: up with surprise, its middle up and its ends down with worry
                    P_ = [(t * .27, min(.86, EY + ER + .09 + u * .04) - t * t * (.05 + v * .05)) for t in np.linspace(-1, 1, 11)]
                else:
                    P_ = [(q * (EX + .02) + t * .17, EY + .53 + u * .07 + (1 - t * t) * .05 - q * t * v * .06) for t in np.linspace(-1, 1, 9)]
                o = s.line(P_, .020, s.ink, .02)
                grow(o, s.brow, .034, 700, .0030, comb=(q * .9, .25, 0), kids=6, stand=.4)
        s.mouth(*mouth)
        for i, (a, m) in enumerate(s.ants):
            a.matrix_basis = m @ xf(None, (nod * -.12 - lag * .10, 0, -tilt * .16 + lag * (.20 if i else .16) - (1 if i else -1) * perk * .12))
        for h, at_ in ((s.hands[0], l), (s.hands[1], r)):
            for o in h.children_recursive:
                o.hide_render = at_ is None
            if at_ is not None:
                h.matrix_basis = xf((at_[0], at_[1], at_[3] if len(at_) > 3 else 1.25), (0, 0, at_[2]))


def frame_camera(part=1):
    """The camera over the whole tall frame, or over the lower part of it that he is in. (backdrops.py looks from the same place.)"""
    S = bpy.context.scene
    cam = S.camera
    mid = Vector((0, 0, TALLX / 2 - FOOT))
    dist = TALLX / 2 / math.tan(math.atan(12 / 85))
    cam.location = mid + Vector((0, -math.cos(.05), math.sin(.05))) * dist
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit, cam.data.clip_end = "VERTICAL", 200
    S.render.resolution_x, S.render.resolution_y = W_, H_
    S.render.use_border = S.render.use_crop_to_border = part < 1
    S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = 0, 1, 0, part


def pixels(path):
    im = bpy.data.images.load(path)
    im.alpha_mode = "STRAIGHT"
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(h, w, 4)


def soft_edge(px):
    """A coat's edge is half-seen hairs, and at so few samples each point of it is there or not: evened out with the points beside it, and what
    is laid round it takes the colour of the coat, not the black of nothing."""
    def even(x):
        for ax in (0, 1):
            p = np.pad(x, [(1, 1) if i == ax else (0, 0) for i in range(3)], "edge")
            cut = lambda a, b: tuple(slice(a, b) if i == ax else slice(None) for i in range(3))
            x = .25 * p[cut(0, -2)] + .5 * p[cut(1, -1)] + .25 * p[cut(2, None)]
        return x
    a = px[..., 3:]
    near, there = even(px[..., :3] * a), even(a)
    far, thin = even(near), even(there)
    c = np.where(a > .02, px[..., :3], np.where(there > 1e-3, near / np.maximum(there, 1e-3), far / np.maximum(thin, 1e-3)))
    return np.concatenate([np.clip(c, 0, 1), there], -1).astype(np.float32)


def main_xobe():
    out = JOB_X["out"]
    if JOB_X.get("nice"):
        os.nice(int(JOB_X["nice"]))
    if not JOB_X.get("frames"):
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _tile.clear()
    studio(W_, H_, JOB_X.get("samples", 16))
    S = bpy.context.scene
    S.cycles.max_bounces, S.cycles.adaptive_threshold, S.cycles.transparent_max_bounces = 6, .04, 8
    S.render.threads_mode, S.render.threads = "FIXED", int(JOB_X.get("threads", 4))
    frame_camera(PART)
    window()
    root = group(None, Matrix.Rotation(PI / 2, 4, "X"), "root")
    bot = Xobe(root)
    for f in JOB_X["frames"]:
        t0 = time.time()
        bot.pose(**f)
        p = os.path.join(out, "x-%s.png" % f["id"])
        S.render.filepath = p
        bpy.ops.render.render(write_still=True)
        a = pixels(p)
        grey = a[..., :3] @ np.array([.3, .55, .15], np.float32)
        a[..., :3] = np.clip(grey[..., None] + (a[..., :3] - grey[..., None]) * 1.06, 0, 1)
        if JOB_X.get("soft"):
            a = soft_edge(a)
        h, w = a.shape[:2]
        im = bpy.data.images.new("o", w, h, alpha=True)
        im.alpha_mode = "STRAIGHT"
        im.pixels.foreach_set(a.ravel())
        im.filepath_raw, im.file_format = p, "PNG"
        im.save()
        bpy.data.images.remove(im)
        print("call3d: %s in %.1fs" % (f["id"], time.time() - t0), flush=True)


main_xobe()
