"""
XOBE ON THE VIDEO CALL, PHOTOGRAPHED (docs/wall3d.md "Xobe on the call"): the soft toy the call is with, head and chest, in one of
eight colours and a knitted jumper, on nothing: what is behind him is a picture of its own (backdrops.py), and any goes with any.
Made ahead by tulmi/scripts/call3d.ts and shipped (tulmi/faces/call), never made by the server.

  JOB: {"here": dir, "out": dir, "width": 720, "height": 1440, "samples": 16, "threads": 4,
        "colours": {"skin", "knob", "shirt", "dots"},
        "frames": [{"id": "talk-03", ...a pose}]}      -> x-<id>.png, the frame's lower PART
"""
import os
JOB_X = JOB if "JOB" in globals() else None
if JOB_X is None:
    import json, sys
    JOB_X = json.load(open(sys.argv[-1]))
HERE = JOB_X["here"]
JOB = {"bots": []}
exec(open(os.path.join(HERE, "bot.py")).read())

W_, H_ = JOB_X.get("width", 720), JOB_X.get("height", 1440)
PART = .88                     # he is photographed in this much of the frame, from its foot: over him there is only wall
TALLX = 8.2                    # the whole frame's height, in heads' radii
SX, SY, SZ = 1.32, 1.16, 1.14  # his head
C = JOB_X["colours"]


def on_head(x, y, out=0.0):
    z = SZ * math.sqrt(max(1e-4, 1 - (x / SX) ** 2 - (y / SY) ** 2))
    n = Vector((x / SX ** 2, y / SY ** 2, z / SZ ** 2)).normalized()
    return Vector((x, y, z)) + n * out, n


def lay(x, y, out=0.0):
    p, n = on_head(x, y, out)
    return facing(p, n)


class Xobe:
    def __init__(s, root):
        s.skin = material(C["skin"], rough=.42, coat=.25, coat_rough=.35, sss=.28, grain=.0016, grain_scale=70)
        s.knob = material(C["knob"], rough=.35, coat=.4, coat_rough=.2, sss=.25)
        s.shirt = knit(C["shirt"], 6.5)
        s.band = knit(C["dots"], 6.5)
        s.edge = rib(lin(C["shirt"]) * .93)
        s.black = material("#140a0c", rough=.05, coat=1, coat_rough=0, spec=.8)
        s.ink = material(mix(C["skin"], "#1c0a0a", .86), rough=.5)
        s.spark = material("#ffffff", rough=.2, emit=1.6)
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
        P = [(0, -4.8), (1.50, -4.7), (1.60, -3.6), (1.57, -2.6), (1.50, -1.9), (1.42, -1.15), (1.18, -.50), (.90, -.10), (.52, .10), (.0, .14)]
        t = np.linspace(0, 1, 60)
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
        obj(ball(1, 40), s.skin_blush(), s.H, xf(None, None, (SX, SY, SZ)))
        for q in (-1, 1):
            e = group(s.H, xf((q * SX * .985, -.02, 0), (0, 0, -q * PI / 2)), "ear")
            obj(cyl(.27, .25, .20, 48, .07), s.skin, e)
            obj(cyl(.19, .18, .12, 48, .05), s.skin, e, xf((0, .13, 0)))
        s.ants = []
        for q, P in ((-1, [(0, 0, 0), (-.04, .20, 0), (-.20, .36, .02), (-.26, .60, .03)]), (1, [(0, 0, 0), (.04, .26, 0), (.18, .56, .02), (.52, .56, .05)])):
            x = q * .46
            p = Vector((x, SY * math.sqrt(1 - (x / SX) ** 2) - .04, -.05))
            a = group(s.H, xf(p), "ant")
            obj(tube(P, .078, 48, 16), s.skin, a)
            obj(torus(.10, .05), s.skin, a, xf((0, .02, 0), (PI / 2, 0, 0)))
            obj(ball(.155, 18), s.knob, a, xf(P[3]))
            s.ants.append((a, xf(p)))
        s.eyes = []
        for q in (-1, 1):
            m = lay(q * .50, .08)
            e = group(s.H, m, "eye")
            obj(ball(1, 26), s.black, e, xf(None, None, (.215, .295, .10)))
            pu = group(e, None, "sparks")
            obj(ball(1, 12), s.spark, pu, xf((-.065, .115, .092), None, (.066, .074, .016)))
            obj(ball(1, 12), s.spark, pu, xf((.075, -.120, .086), None, (.030, .034, .012)))
            s.eyes.append((e, m, pu))
        s.hands = []
        for q in (-1, 1):
            h = group(s.g, None, "hand")
            obj(ball(1, 24), s.skin, h, xf(None, None, (.37, .40, .33)))
            obj(ball(1, 18), s.skin, h, xf((-q * .27, .20, .10), (0, 0, q * .7), (.13, .21, .13)))
            s.hands.append(h)

    def skin_blush(s):
        """His skin, with the warmth in his cheeks painted into it."""
        m = s.skin.copy()
        nt = m.node_tree
        N, L = nt.nodes.new, nt.links.new
        p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        base = p.inputs["Base Color"]
        was = base.links[0].from_socket if base.links else None
        co, last = N("ShaderNodeTexCoord"), None
        for q in (-1, 1):
            at_, n = on_head(q * .80, -.30)
            d, r = N("ShaderNodeVectorMath"), N("ShaderNodeMapRange")
            d.operation = "DISTANCE"
            d.inputs[1].default_value = (at_[0] / SX, at_[1] / SY, at_[2] / SZ)
            L(co.outputs["Object"], d.inputs[0])
            L(d.outputs["Value"], r.inputs[0])
            r.interpolation_type = "SMOOTHERSTEP"
            r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = .02, .27, .62, 0
            mx = N("ShaderNodeMixRGB")
            L(r.outputs[0], mx.inputs[0])
            if last or was:
                L(last or was, mx.inputs[1])
            else:
                mx.inputs[1].default_value = tuple(base.default_value)
            mx.inputs[2].default_value = tuple(mix("#ff5470", C["skin"], .10)) + (1,)
            last = mx.outputs[0]
        L(last, base)
        return m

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
        W = .13 + .17 * w
        if o < .06:
            s.line([(q * W, y + (q * q - .4) * .13 * smile) for q in np.linspace(-1, 1, 11)], .030, s.ink, .004)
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

    def pose(s, id="", mouth=(.7, 0, .6), blink=0, happy=0, look=(0, 0), brow=(0, 0), nod=0, turn=0, tilt=0, hop=0, lean=0, l=None, r=None, perk=0):
        """look: where his eyes shine. brow: up, and the inner ends up (worry). l, r: his hands, (x, y, turned), away when None."""
        for o in s.now:
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        s.now = []
        s.g.matrix_basis = xf((0, hop * .10, 0), (0, 0, lean * .03))
        s.B.matrix_basis = xf((0, 0, 0), (0, turn * .16, 0), (1 + .012 * hop, 1 + .02 * hop, 1))
        s.H.matrix_basis = xf((turn * .06 - tilt * .05, 1.16 + SY * .0, .10 + max(0, nod) * .06), (nod * .20, turn * .36, tilt * .13))
        shut = max(blink, 1 if happy else 0)
        for i, (e, m, pu) in enumerate(s.eyes):
            q = -1 if i == 0 else 1
            hid = shut > .8
            for o in e.children_recursive:
                o.hide_render = hid
            e.matrix_basis = m @ xf((look[0] * .035, look[1] * .035, 0), None, (1 + .10 * shut, max(.08, 1 - shut), 1))
            pu.matrix_basis = xf((look[0] * .055, look[1] * .055, 0))
            if hid:
                c = 1 if happy else -.75
                s.line([(q * .50 + t * .20, .06 - .02 * c + c * (1 - t * t) * .13) for t in np.linspace(-1, 1, 13)], .033, s.ink, .006)
            u, v = brow if isinstance(brow[0], (int, float)) else brow[i]
            s.line([(q * .50 + t * .13, .53 + u * .07 + (1 - t * t) * .035 - q * t * v * .06) for t in np.linspace(-1, 1, 9)], .030, s.ink, .004)
        s.mouth(*mouth)
        for i, (a, m) in enumerate(s.ants):
            q = -1 if i == 0 else 1
            a.matrix_basis = m @ xf(None, (nod * -.12, 0, -tilt * .16 - q * perk * .12))
        for h, at_, q in ((s.hands[0], l, -1), (s.hands[1], r, 1)):
            for o in h.children_recursive:
                o.hide_render = at_ is None
            if at_ is not None:
                x, y, z = at_[0], at_[1], at_[3] if len(at_) > 3 else 1.25
                h.matrix_basis = xf((x, y, z), (0, 0, at_[2]))


def frame_camera(part=1):
    """The camera over the whole tall frame, or over the lower part of it that he is in. (backdrops.py looks from the same place.)"""
    S = bpy.context.scene
    cam = S.camera
    mid = Vector((0, 0, TALLX / 2 - 3.55))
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
    S.cycles.max_bounces, S.cycles.adaptive_threshold = 3, .05   # nothing here is seen through, and it looks the same
    S.render.threads_mode, S.render.threads = "FIXED", int(JOB_X.get("threads", 4))
    frame_camera(PART)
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
        a[..., :3] = np.clip(grey[..., None] + (a[..., :3] - grey[..., None]) * 1.18, 0, 1)
        h, w = a.shape[:2]
        im = bpy.data.images.new("o", w, h, alpha=True)
        im.alpha_mode = "STRAIGHT"
        im.pixels.foreach_set(a.ravel())
        im.filepath_raw, im.file_format = p, "PNG"
        im.save()
        bpy.data.images.remove(im)
        print("call3d: %s in %.1fs" % (f["id"], time.time() - t0), flush=True)


main_xobe()
