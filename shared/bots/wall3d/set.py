"""
THE LITTLE WORLD A WALL BOT STANDS IN (docs/wall3d.md): one for each palette, a miniature set of felt hills, cotton clouds and a soft
sun, rendered once and shipped (tulmi/faces/wall/set-<name>.webp). Square; the bot's own picture is laid over it, 82% as tall, its
bottom edge 8.5% up (experience/bots/screens/bots/wall3d.ts). Run by tulmi/scripts/wall3d.ts, never by the server.

  JOB: {"out": dir, "size": 1080, "samples": 48, "sets": [{"name": "sky", "colours": [sky, low sky, sun, far hill, near hill]}]}
"""
import os
JOB_SETS = JOB if "JOB" in globals() else None
if JOB_SETS is None:
    import json, sys
    JOB_SETS = json.load(open(sys.argv[-1]))
JOB = {"bots": []}
exec(open(os.path.join(JOB_SETS.get("here") or os.path.dirname(os.path.abspath(__file__)), "bot.py")).read())

TALL = 6.4


def at(o, x, y, z, k=1):
    o.matrix_basis = Matrix.Translation((x, y, z)) @ Matrix.Scale(k, 4)


def cloud(root, x, y, z, k, seed, warm):
    rng = np.random.RandomState(seed)
    m = material(mix("#ffffff", warm, .07), rough=1, sss=.2, sheen=.4, grain=.05, grain_scale=7, emit=.55)
    for i in range(11):
        t = i / 10 * 2 - 1
        r = (.50 - .26 * abs(t)) * (.85 + rng.rand() * .4)
        obj(ball(1, 16), m, root, xf((x + t * .95 * k, y + r * .75 * k, z + (rng.rand() - .5) * .3 * k), None, (r * k, r * k, r * .9 * k)), fuzz=(1600, .05 * k))


def hill(root, colour, front, back, top, seed, amp, y0=0.0, blades=0, shade=1.0):
    """A felt hill: rising from `front` (z) to its brow at `back`, then away."""
    def fn(U, W):
        x = (U - .5) * 17
        z = front + (back - 3 - front) * W
        k = np.clip((front - z) / (front - back), 0, 1)
        brow = top + amp * np.sin(x * .55 + seed) + amp * .45 * np.sin(x * 1.13 + seed * 2.3)
        y = y0 + brow * (3 * k ** 2 - 2 * k ** 3) - np.clip(back - z, 0, None) ** 1.6 * .4
        return x, y, z
    m = material(lin(colour) * shade, rough=1, sheen=.8, grain=.02, grain_scale=22, mottle=.10, spec=.1)
    o = obj(grid(fn, 160, 70, False, False), m, root)
    if blades:
        nap(o, blades, .085, .010)
        o.particle_systems[0].settings.brownian_factor = .05
    return lambda x, z: [float(a) for a in fn(np.array([[x / 17 + .5]]), np.array([[(z - front) / (back - 3 - front)]]))[1].ravel()][0]


def main_sets():
    for q in JOB_SETS["sets"]:
        sky, low, sun, far, near = q["colours"]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _tile.clear()
        size = JOB_SETS.get("size", 1080)
        studio(size, size, JOB_SETS.get("samples", 48))
        S = bpy.context.scene
        S.render.film_transparent = False
        S.view_settings.view_transform, S.view_settings.look, S.view_settings.exposure = "Standard", "None", 0
        for o in list(S.collection.objects):
            if o.type == "LIGHT":
                o.data.energy *= .86
        cam = S.camera
        mid = Vector((0, 0, -.75 + TALL / 2))
        dist = TALL / 2 / math.tan(math.atan(12 / 85))
        cam.location = mid + Vector((0, -math.cos(.10), math.sin(.10))) * dist
        cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam.data.dof.use_dof, cam.data.dof.focus_distance, cam.data.dof.aperture_fstop = True, dist, .10
        cam.data.clip_end = 200
        root = group(None, Matrix.Rotation(PI / 2, 4, "X"), "root")
        # the sky: a painted cloth a long way back, lit from itself
        c = Canvas("#ffffff", 64, 512, 1)
        t = np.linspace(0, 1, 512)[:, None, None]
        c.a = np.broadcast_to(lin(sky) * (1 - t) + lin(low) * t, (512, 64, 3)).astype(np.float32).copy()
        m = bpy.data.materials.new("sky")
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        tex, em, out, uv = (nt.nodes.new(n) for n in ("ShaderNodeTexImage", "ShaderNodeEmission", "ShaderNodeOutputMaterial", "ShaderNodeUVMap"))
        tex.image, tex.extension, uv.uv_map = c.image(), "EXTEND", "uv"
        nt.links.new(uv.outputs[0], tex.inputs[0]), nt.links.new(tex.outputs[0], em.inputs[0]), nt.links.new(em.outputs[0], out.inputs[0])
        em.inputs[1].default_value = 1
        obj(grid(lambda U, W: ((U - .5) * 30, -1.5 + W * 8.6, -13 + 0 * U), 2, 24), m, root)
        for r, k, z in ((3.05, .22, -12.6), (2.35, 1.0, -12.2)):
            g = material(mix(low, sun, .35 + .65 * k), rough=1, emit=1)
            put(next(n for n in g.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), (0, 0, 0, 1), "Base Color")
            obj(cyl(r * 1.25, r * 1.25, .05, 120, .01), g, root, xf((0, 3.35, z), (PI / 2, 0, 0)))
        cloud(root, -3.0, 4.35, -6.5, 1.0, 3, sun)
        cloud(root, 3.35, 3.35, -7.5, .85, 8, sun)
        cloud(root, 2.2, 5.6, -9, .6, 5, sun)
        hill(root, far, -4.2, -7.4, 1.35, 1.3, .30, -.10, 26000)
        hill(root, mix(far, near, .55), -2.0, -4.6, .62, 4.4, .20, -.08, 26000)
        y = hill(root, near, 4.5, -2.0, .10, 0.3, .05, -.03, 60000)
        # a few flowers and pebbles, small, off to the sides
        rng = np.random.RandomState(len(q["name"]) * 7 + 1)
        petal = [material(mix(c, "#ffffff", w), rough=.7, sss=.2) for c, w in ((sun, .25), ("#ffffff", 0), (sky, .35))]
        for i in range(17):
            s = -1 if i % 2 else 1
            x, z = s * (1.45 + rng.rand() * 2.0), 1.3 - rng.rand() * 3.0
            k = .75 + rng.rand() * .5
            y0 = y(x, z)
            h = .13 * k
            obj(tube([(0, 0, 0), (.01, h * .6, 0), (0, h, .01)], .009, 8, 6), material(lin(near) * .45, rough=.8), root, xf((x, y0, z)))
            f = group(root, xf((x, y0 + h, z + .01), (-.9 + rng.rand() * .5, 0, rng.rand() * 6), k))
            for j in range(5):
                a = j / 5 * 2 * PI
                obj(ball(1, 8), petal[i % 3], f, xf((math.cos(a) * .045, math.sin(a) * .045, 0), (0, 0, a), (.040, .027, .012)))
            obj(ball(.022, 8), material("#ffb52e" if i % 3 else "#ff8a3d", rough=.8), f, xf((0, 0, .012)))
        for i in range(7):
            x, z, k = (-1 if i % 2 else 1) * (1.7 + rng.rand() * 1.6), 1.6 - rng.rand() * 2.4, .05 + rng.rand() * .07
            obj(ball(1, 12), material(mix(near, "#ffffff", .55), rough=.75, grain=.01, grain_scale=9), root, xf((x, y(x, z) + k * .3, z), (0, rng.rand() * 3, 0), (k * 1.3, k * .7, k)))
        S.render.image_settings.color_mode = "RGB"
        S.render.filepath = os.path.join(JOB_SETS.get("out", "."), "set-%s.png" % q["name"])
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        print("wall3d: set %s in %.1fs" % (q["name"], time.time() - t0), flush=True)


main_sets()
