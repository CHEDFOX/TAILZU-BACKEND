"""
WHAT IS BEHIND A BOT (docs/wall3d.md "Backdrops"): rooms, photographed on their own and shipped (tulmi/faces/backdrops), so any bot can stand
in front of any of them: Xobe on a call, a Wall bot on its page. Each is made twice: `tall`, for a call (looked at from where xobe.py looks),
and `square`, with a floor, for the Wall (the bot is laid over it 82% as tall, its bottom edge 8.5% up). Run by tulmi/scripts/backdrops.ts.

  A SCENE is a function here: scene(root, colours, V). V says what is seen of it: `floor` (its height, or None), `half` and `top` (how far the
  picture goes to the side and up, at the wall), `mid` (the height the bot's head is at). Add one to SCENES, and its colours to backdrops.ts.

  JOB: {"here": dir, "out": dir, "threads": 4, "samples": 40, "size": 1080, "shape": "tall" | "square", "shots": [{"name", "scene", "colours"}]}
"""
import os
JOB_B = JOB if "JOB" in globals() else None
if JOB_B is None:
    import json, sys
    JOB_B = json.load(open(sys.argv[-1]))
JOB = {"bots": []}
exec(open(os.path.join(JOB_B["here"], "bot.py")).read())

DEEP = -4.6   # where the wall is


def niche(x, y, half, top, soft):
    """How far into the arch a place on the wall is: 0 on the wall, 1 inside. The arch is two uprights and half a circle over them."""
    spring = top - half
    d = np.where(y > spring, np.hypot(x, y - spring), np.abs(x)) - half
    k = np.clip(.5 - d / soft, 0, 1)
    return k * k * (3 - 2 * k)


def leafy(root, m, turn):
    """A palm's leaf, for the shadow it throws."""
    g = group(root, turn, "leaf")
    obj(tube([(0, 0, 0), (.25, 1.3, 0), (.95, 2.5, 0)], .022, 24, 8), m, g)
    for i in range(13):
        t = .16 + i / 12 * .84
        x, y = .95 * t ** 1.9, 2.5 * t
        for q in (-1, 1):
            n = .95 * math.sin(PI * (.18 + .74 * t))
            a = -.36 * t + q * (1.02 - .42 * t)
            obj(ball(1, 10), m, g, xf((x - math.sin(a) * -n * .5, y + math.cos(a) * n * .5, 0), (0, 0, -a), (.062, n * .55, .01)))


def quieter(k):
    """The bots' own lamps, turned down; the two that stand behind a bot would shine on the wall, so they are off."""
    for o in bpy.context.scene.collection.objects:
        if o.type == "LIGHT":
            o.data.energy *= k * 1.5 if o.location.y < 0 else 0


def plaster(c, **o):
    return material(c, **{**dict(rough=.95, grain=.016, grain_scale=5, mottle=.05, spec=.15), **o})


def floor(root, c, V):
    if V["floor"] is not None:
        obj(grid(lambda U, W: ((U - .5) * 24, V["floor"] + 0 * U, 9 - W * 18), 4, 4), material(c, rough=.42, coat=.12, coat_rough=.35, grain=.004, grain_scale=6, mottle=.05), root)


def wall(root, m, V, fn=None, nu=8, nv=8, z=DEEP):
    lo = (V["floor"] if V["floor"] is not None else -5.5) - .2
    return obj(grid(lambda U, W: ((U - .5) * 17, lo + W * 12.5, z + (fn((U - .5) * 17, lo + W * 12.5) if fn else 0 * U)), nu, nv), m, root)


def painted(px, emit=0.0):
    """A surface with a picture on it, `px` linear colours, some of it lit from itself."""
    c = Canvas("#ffffff", 8, 8, 1)
    c.a = px.astype(np.float32)
    m = bpy.data.materials.new("painted")
    m.use_nodes = True
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex, uv = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeUVMap")
    tex.image, tex.extension, uv.uv_map = c.image(), "EXTEND", "uv"
    nt.links.new(uv.outputs[0], tex.inputs[0]), nt.links.new(tex.outputs[0], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = .95
    if emit:
        em, add = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeAddShader")
        em.inputs[1].default_value = emit
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        nt.links.new(tex.outputs[0], em.inputs[0]), nt.links.new(p.outputs[0], add.inputs[0]), nt.links.new(em.outputs[0], add.inputs[1]), nt.links.new(add.outputs[0], out.inputs[0])
    return m


def sunshine(root, V, energy=3.4, panes=True, leaves=True):
    """The sun through a window that is not in the picture, past a plant that is not in it either: only their shadow is."""
    way = Vector((-.62, .50, .74)).normalized()
    d = bpy.data.lights.new("sun", "SUN")
    d.energy, d.angle, d.color = energy, .034, tuple(lin("#ffe9cc"))
    o = bpy.data.objects.new("sun", d)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = (root.matrix_world.to_3x3() @ -way).to_track_quat("-Z", "Y").to_euler()
    g = group(root, facing(Vector((.05, V["mid"] + .5, DEEP)) + way * 11, way), "window")
    dark = material("#201a18", rough=1)
    w, h = 2.0, 2.9
    if panes:
        for x, y, a, b in ((-w - 5, 0, 5, 14), (w + 5, 0, 5, 14), (0, h + 5, w, 5), (0, -h - 5, w, 5), (0, 0, .075, h), (0, .95, w, .075), (0, -.95, w, .075)):
            obj((*cube(1), None, None), dark, g, xf((x, y, 0), None, (a, b, .03)))
    if leaves:
        leafy(g, dark, xf((-2.1, -2.7, -1.2), (0, 0, -.30), 1.15))
        leafy(g, dark, xf((-1.5, -3.0, -1.0), (0, 0, -.75), 1.0))
        leafy(g, dark, xf((2.3, 1.2, -1.3), (0, 0, .95), .9))
    for o in g.children_recursive:
        o.visible_camera = o.visible_diffuse = o.visible_glossy = o.visible_transmission = False


# ------------------------------------------------------------------------------------------------ the scenes
def arch(root, c, V):
    """A plaster wall with a tall arch let into it. Colours: wall, floor."""
    half = V["half"] * (.78 if V["floor"] is None else .53)
    top = V["mid"] + 2.85 if V["floor"] is not None else 4.3
    quieter(.55)
    wall(root, plaster(c[0]), V, lambda x, y: -1.15 * niche(x, y, half, top, .16), 640, 480)
    floor(root, c[1], V)
    sunshine(root, V)


def curtain(root, c, V):
    """A long linen curtain with the day behind it. Colours: linen, floor."""
    quieter(.60)
    f = lambda x, y: .20 * np.sin(x * 5.1 + .55 * np.sin(x * 1.3 + 1) + .05 * y) + .07 * np.sin(x * 11.3 + 2 + .12 * y) + .05 * np.sin(x * 2.1 + y * .16)
    wall(root, material(c[0], rough=1, sheen=.35, weave=("weave", 20, .003), emit=.07, sss=.10, spec=.1), V, f, 900, 60)
    floor(root, c[1], V)
    sunshine(root, V, 2.7)


def halo(root, c, V):
    """A wall with the round light of a sunset lamp on it, behind the head. Colours: wall, floor, the light's heart, its middle, its edge."""
    quieter(.50)
    n = 1400
    lo = (V["floor"] if V["floor"] is not None else -5.5) - .2
    X, Y = np.meshgrid((np.arange(n) + .5) / n * 17 - 8.5, lo + 12.5 * (1 - (np.arange(n) + .5) / n))
    R = V["half"] * (.86 if V["floor"] is None else .60)
    cy = V["mid"] + (.35 if V["floor"] is None else .15)
    r = np.hypot(X, Y - cy) / R
    px = np.broadcast_to(lin(c[0]), (n, n, 3)).copy()
    k = np.clip(r, 0, 1)[..., None]
    disc = np.where(k < .55, lin(c[2]) * (1 - k / .55) + lin(c[3]) * (k / .55), lin(c[3]) * (1 - (k - .55) / .45) + lin(c[4]) * ((k - .55) / .45))
    e = np.clip((1.012 - r) / .024, 0, 1)[..., None]
    spill = np.exp(-np.clip(r - 1, 0, None) * 2.6)[..., None] * .42
    px = px * (1 - spill) + lin(c[4]) * spill
    px = px * (1 - e) + disc * e
    wall(root, painted(px, .30), V, None, 2, 2)
    floor(root, mix(c[1], c[4], .12), V)


def shelf(root, c, V):
    """Shelves of books and pots, far out of focus, a lamp lit among them. Colours: wall, floor, wood."""
    quieter(.62)
    rng = np.random.RandomState(7)
    lo = V["floor"] if V["floor"] is not None else -5.5
    wall(root, plaster(c[0]), V, None, 2, 2, DEEP - .9)
    wood = material(c[2], rough=.55, grain=.004, grain_scale=9, mottle=.25)
    floor(root, c[1], V)
    ink = [material(x, rough=.8) for x in ("#c96f4a", "#e4d3b0", "#4b6a78", "#8a9a72", "#d9a441", "#a8514b", "#efe6d4", "#2f4858", "#c7a58c")]
    pots = [material(x, rough=.6, grain=.004) for x in ("#e9dccb", "#b9654a", "#6f8a86", "#2f3f4a")]
    leaf = material("#55764f", rough=.6, sss=.1)
    lamp = material("#ffdca6", rough=1, emit=5.0)
    W = 4.7
    for u in (-W, -W / 3, W / 3, W):
        obj(rbox(.10, 12.5, .95, .02), wood, root, xf((u, lo + 6.2, DEEP - .4)))
    lit = 0
    for j in range(8):
        y = lo + .55 + j * 1.42
        obj(rbox(W * 2, .09, .95, .02), wood, root, xf((0, y, DEEP - .4)))
        for i in range(3):
            x0, x1 = -W + i * W * 2 / 3 + .15, -W + (i + 1) * W * 2 / 3 - .15
            x, kind = x0, (i * 2 + j) % 4
            stop = x1 if kind == 1 else x0 + (x1 - x0) * (.45 + rng.rand() * .25)
            while x < stop - .25:
                w, h = .10 + rng.rand() * .13, .68 + rng.rand() * .42
                t = 0 if rng.rand() < .9 else -.14
                obj(rbox(w, h, .62, .01), ink[rng.randint(len(ink))], root, xf((x + w / 2, y + .05 + h / 2, DEEP - .32), (0, 0, t)))
                x += w + .012 + abs(t) * .6
            if kind != 1:
                m = (stop + x1) / 2 + .05
                if kind == 3 and abs(m) > .9 and lit < 3:
                    obj(ball(.27, 16), lamp, root, xf((m, y + .36, DEEP - .2)))
                    lit += 1
                else:
                    k = .8 + rng.rand() * .4
                    obj(lathe([(0, 0), (.17 * k, 0), (.27 * k, .20 * k), (.24 * k, .42 * k), (.12 * k, .56 * k), (.14 * k, .62 * k)], 32), pots[rng.randint(4)], root, xf((m, y + .05, DEEP - .28)))
                    if kind == 2:
                        for q in range(9):
                            a = rng.rand() * 6.28
                            obj(ball(1, 8), leaf, root, xf((m + math.sin(a) * .22, y + .05 + .62 * k + .14 + rng.rand() * .22, DEEP - .25 + math.cos(a) * .12), (0, 0, -math.sin(a) * .9), (.055, .19, .03)))


def garden(root, c, V):
    """A light wall between big house plants. Colours: wall, floor, leaf, a second leaf."""
    quieter(.60)
    wall(root, plaster(c[0]), V, None, 2, 2)
    floor(root, c[1], V)
    greens = [material(x, rough=.45, coat=.15, coat_rough=.3, sss=.12, mottle=.25) for x in (c[2], c[3], mix(c[2], c[3], .5))]
    lo = V["floor"] if V["floor"] is not None else -5.0
    H = V["half"]
    k = 1.75 if V["floor"] is not None else 1.45
    for i, (x, y, z, a, q) in enumerate(((-H * .98, lo + .5, -3.3, .20, 1.25), (-H * 1.02, lo + .3, -3.7, -.18, 1.55), (-H * .80, lo + .2, -3.9, .55, 1.0), (H * .98, lo + .5, -3.4, -.95, 1.2),
                                        (H * 1.05, lo + .3, -3.8, -.55, 1.6), (H * .82, lo + .2, -4.0, -1.25, 1.0), (-H * 1.10, V["mid"] - .6, -3.5, -.10, 1.15), (H * 1.12, V["mid"] - .3, -3.6, -.62, 1.2))):
        leafy(root, greens[i % 3], xf((x, y, z), (.12, (-.25 if x < 0 else .25), a), k * q))
    for s_, y in ((-1, lo + .1), (1, lo + .1), (1, V["mid"] - 1.2)):
        for i in range(5):       # broad leaves, low down
            a = s_ * (.15 + i * .30)
            n = 1.0 + (i % 2) * .35
            X = s_ * H * .92
            obj(ball(1, 18), greens[(i + 1) % 3], root, xf((X - math.sin(a) * n * .8, y + .5 + math.cos(a) * n * .8, -3.0 - i * .12), (-.25, s_ * .5, a), (.36 * k * .6, n * .8, .03)))
    sunshine(root, V, 3.2, leaves=False)


def window(root, c, V):
    """A tall window, and the hills a long way off in it. Colours: wall, floor, the sky's top, its foot, the far hills, the near ones."""
    quieter(.60)
    tall = V["floor"] is None
    lo = V["floor"] if not tall else -5.5
    a, y0, y1 = V["half"] * (.80 if tall else .66), (lo + 1.25 if not tall else -2.6), V["top"] - .75
    n = 900
    Y = np.linspace(1, 0, n)[:, None]
    X = np.linspace(-1, 1, n)[None, :]
    k = np.clip((Y - .30) / .62, 0, 1)[..., None]
    px = lin(c[3]) * (1 - k) + lin(c[2]) * k
    px = np.broadcast_to(px, (n, n, 3)).copy()
    glow = np.exp(-(((X - .35) / .55) ** 2 + ((Y - .46) / .22) ** 2))[..., None] * .55
    px = px * (1 - glow) + lin("#fff4de") * glow
    for h, amp, f, ph, col in ((.40, .050, 3.1, .4, mix(c[4], c[3], .45)), (.33, .045, 4.3, 2.1, lin(c[4])), (.25, .040, 3.6, 4.0, mix(c[4], c[5], .55)), (.16, .030, 5.0, 1.0, lin(c[5]))):
        ridge = h + amp * np.sin(X * f + ph) + amp * .4 * np.sin(X * f * 2.7 + ph * 2)
        e = np.clip((ridge - Y) / .004, 0, 1)[..., None]
        px = px * (1 - e) + col * e
    sky = painted(px * .0 + px, 1.0)
    p = next(q for q in sky.node_tree.nodes if q.type == "BSDF_PRINCIPLED")
    for l in list(p.inputs["Base Color"].links):
        sky.node_tree.links.remove(l)
    p.inputs["Base Color"].default_value = (0, 0, 0, 1)
    obj(grid(lambda U, W: ((U - .5) * 15, y0 - 2 + W * (y1 - y0 + 4), DEEP - 4 + 0 * U), 2, 2), sky, root)
    m = plaster(c[0])
    L = 9.0
    for x, y, w, h in ((-(a + L) / 2 - 0, 0, L - a, 26), ((a + L) / 2, 0, L - a, 26), (0, y1 + 5, 2 * a, 10), (0, y0 - 5, 2 * a, 10)):
        obj(rbox(w, h, .5, .03), m, root, xf((x, y, DEEP - .25)))
    white = material("#f6f0e6", rough=.5, coat=.1)
    t = .10
    for x, y, w, h in ((-a, (y0 + y1) / 2, t * 1.6, y1 - y0), (a, (y0 + y1) / 2, t * 1.6, y1 - y0), (0, y1, 2 * a, t * 1.6), (0, y0, 2 * a + .5, t * 2.2), (0, (y0 + y1) / 2, t, y1 - y0), (0, y0 + (y1 - y0) * .68, 2 * a, t)):
        obj(rbox(w, h, .34, .015), white, root, xf((x, y, DEEP + .02)))
    floor(root, c[1], V)
    linen = material("#f3e9da", rough=1, emit=.10, sss=.15, weave=("weave", 22, .003))
    for q in (-1, 1):
        def fold(U, W, q=q):
            x = q * (a + .55 - U * 1.0)
            return x, -6 + W * 14, DEEP + .42 + .13 * np.sin(x * 13 + .4 * np.sin(W * 5)) + .05 * np.sin(x * 23)
        obj(grid(fold, 160, 40), linen, root)


SCENES = dict(arch=arch, curtain=curtain, halo=halo, shelf=shelf, garden=garden, window=window)


def main_backdrops():
    tall = JOB_B.get("shape") == "tall"
    size = JOB_B.get("size", 1080)
    w, h = (size // 2, size) if tall else (size, size)
    T = 8.2 if tall else 6.4                       # how much is seen from top to bottom, where the bot stands
    for q in JOB_B["shots"]:
        t0 = time.time()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _tile.clear()
        studio(w, h, JOB_B.get("samples", 40))
        S = bpy.context.scene
        S.render.threads_mode, S.render.threads = "FIXED", int(JOB_B.get("threads", 4))
        S.render.film_transparent = False
        S.view_settings.view_transform, S.view_settings.look, S.view_settings.exposure = "Standard", "None", 0
        up = .05 if tall else .10
        mid = Vector((0, 0, T / 2 - 3.55 if tall else T / 2 - .75))
        dist = T / 2 / math.tan(math.atan(12 / 85))
        cam = S.camera
        cam.location = mid + Vector((0, -math.cos(up), math.sin(up))) * dist
        cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
        d = cam.data.dof
        d.use_dof, d.focus_distance, d.aperture_fstop, cam.data.clip_end = True, dist, dict(shelf=.045, garden=.10, window=.10).get(q["scene"], .16), 200
        root = group(None, Matrix.Rotation(PI / 2, 4, "X"), "root")
        bpy.context.view_layer.update()
        far = (dist - DEEP) / dist
        V = dict(floor=None if tall else -.03, half=T / 2 * far * (.5 if tall else 1), top=mid.z + T / 2 * far, mid=1.2 if tall else 2.95)
        SCENES[q["scene"]](root, q["colours"], V)
        S.render.image_settings.color_mode = "RGB"
        S.render.filepath = os.path.join(JOB_B.get("out", "."), "%s-%s.png" % (q["name"], JOB_B.get("shape", "square")))
        bpy.ops.render.render(write_still=True)
        print("backdrops: %s in %.1fs" % (q["name"], time.time() - t0), flush=True)


main_backdrops()
