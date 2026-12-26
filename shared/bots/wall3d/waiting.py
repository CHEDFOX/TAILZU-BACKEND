"""
XOBE WHILE YOU WAIT, PHOTOGRAPHED (docs/wall3d.md "Xobe while you wait"): the call's Xobe (xobe.py, read first), small, with something in his hands.
Made ahead by tulmi/scripts/wait3d.ts and shipped (tulmi/faces/wait), never made by the server.

A frame is a pose of xobe.py's and, over it:
  hold     "book", "glass" or "pad": what he has in his hands. It goes where they go. "sign": only his right hand, and the stop sign it holds up
  flip     0 to 1: how far the page he is turning has turned
  tongue   0 to 1: how far his tongue is out, to his left (our right), where the message is
"""
import json, os, sys
JOB_W = json.load(open(sys.argv[-1]))
exec(open(os.path.join(JOB_W["here"], "xobe.py")).read().replace("\nmain_xobe()\n", "\n"))
CROP = (.18, .85)              # the part of the tall frame he is photographed in: from his bands to his knobs


def frame_camera_wait(part=1, plain=frame_camera):
    plain(part)
    R = bpy.context.scene.render
    R.use_border = R.use_crop_to_border = True
    R.border_min_x, R.border_max_x, R.border_min_y, R.border_max_y = 0, 1, *CROP



def grow_wait(o, mat, length, dense, thick, keep=None, comb=(0, -.35, 0), kids=9, plain=grow, **more):
    """Seen as small as he is here, a third of the strands, each thicker, are the same coat, in much less time."""
    plain(o, mat, length, dense, thick * 1.6, keep, comb, max(2, round(kids * .34)), **more)


grow = grow_wait


class Waiting(Xobe):
    def __init__(s, root):
        super().__init__(root)
        paper, cover = material("#fffaf0", rough=.8), material("#2f6d8c", rough=.45, coat=.3)
        gold, wood, steel = material("#e0a53a", rough=.25, coat=.6), material("#5a3422", rough=.4, coat=.4), material("#c9ccd2", rough=.3, coat=.5)
        s.held = {n: group(s.g, None, n) for n in ("book", "glass", "pad", "pencil", "sign")}
        s.lick = None

        def slab(size, m, to, at, turned=(0, 0, 0)):
            bpy.ops.mesh.primitive_cube_add(size=1)
            o = bpy.context.object
            o.parent, o.matrix_parent_inverse, o.matrix_basis = to, Matrix(), xf(at, turned, size)
            o.data.materials.append(m)
            b = o.modifiers.new("soft", "BEVEL")
            b.width, b.segments = .02, 3
            return o

        def rod(a, b, r, m, to, r2=None):
            a, b = Vector(a), Vector(b)
            bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length)
            o = bpy.context.object
            o.parent, o.matrix_parent_inverse = to, Matrix()
            o.matrix_basis = Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4()
            o.data.materials.append(m)
            for f in o.data.polygons:
                f.use_smooth = len(f.vertices) == 4

        g = s.held["book"]
        for q in (-1, 1):
            slab((.80, 1.02, .05), cover, g, (q * .41, 0, 0), (0, q * .42, 0))
            slab((.74, .96, .07), paper, g, (q * .41, .02, -.06), (0, q * .42, 0))
        rod((0, -.51, .17), (0, .51, .17), .05, cover, g)
        s.page = slab((.72, .94, .012), paper, g, (0, .02, -.1))
        g = s.held["glass"]
        for add, m, sc in ((lambda: bpy.ops.mesh.primitive_torus_add(major_radius=.50, minor_radius=.055, major_segments=64), gold, (1, 1, 1)),
                           (lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1), s.lens(), (.49, .49, .13))):
            add()
            o = bpy.context.object
            o.parent, o.matrix_parent_inverse, o.matrix_basis = g, Matrix(), xf((0, 0, 0), None, sc)
            o.data.materials.append(m)
            for f in o.data.polygons:
                f.use_smooth = True
        rod((.38, -.38, 0), (.86, -.86, 0), .075, wood, g)
        g = s.held["pad"]
        slab((1.02, 1.16, .06), cover, g, (0, 0, .03))
        slab((.92, 1.04, .05), paper, g, (0, -.02, -.02))
        slab((.4, .1, .1), steel, g, (0, .55, 0))
        g = s.held["pencil"]
        rod((0, 0, 0), (.42, .74, .12), .06, material("#f2b01e", rough=.4, coat=.4), g)
        rod((.42, .74, .12), (.48, .85, .137), .062, material("#ef7f86", rough=.6), g)
        rod((-.09, -.16, -.03), (0, 0, 0), .002, paper, g, .058)
        g = s.held["sign"]
        red, white = material("#e8323a", rough=.32, coat=.6), material("#fffdf8", rough=.45, coat=.3)
        rod((0, -.42, 0), (0, 1.0, 0), .075, wood, g)
        for r, z, m in ((.98, .0, white), (.86, .05, red)):
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=.14)
            o = bpy.context.object
            o.parent, o.matrix_parent_inverse, o.matrix_basis = g, Matrix(), xf((0, 1.62, .06 + z), (0, 0, PI / 8))
            o.data.materials.append(m)
            b = o.modifiers.new("soft", "BEVEL")
            b.width, b.segments = .045, 3
        slab((.62, .62, .1), white, g, (0, 1.62, .18)).modifiers["soft"].width = .1

    def lens(s):
        """Glass, bent just enough to make the eye behind it larger."""
        m = bpy.data.materials.new("lens")
        m.use_nodes = True
        n = m.node_tree.nodes
        n.clear()
        a, b = n.new("ShaderNodeBsdfGlass"), n.new("ShaderNodeOutputMaterial")
        a.inputs["IOR"].default_value, a.inputs["Roughness"].default_value = 1.22, 0
        m.node_tree.links.new(a.outputs[0], b.inputs[0])
        return m

    def pose(s, hold=None, flip=0, tongue=0, **k):
        for o in s.g.children_recursive:
            o.hide_render = False
        super().pose(**k)
        l, r = k.get("l"), k.get("r")
        at = {}
        if hold == "book":
            at["book"] = ((l[0] + r[0]) / 2, (l[1] + r[1]) / 2 + .04, 1.72), (-.35, 0, (r[1] - l[1]) * .5)
            t = PI * flip
            s.page.matrix_basis = xf((math.cos(t) * .38, .02, -.10 - math.sin(t) * .38), (0, t + .42 * math.cos(t), 0), (.72, .94, .012))
        elif hold == "glass":
            at["glass"] = (r[0] - .87, r[1] + .84, 1.80), None
        elif hold == "pad":
            at["pad"] = (l[0] + .50, l[1] + .20, 1.75), (-1.0, 0, .08)
            at["pencil"] = (r[0] - .26, r[1] - .02, 2.0), None
        elif hold == "sign":
            at["sign"] = (r[0], r[1], r[3] - .12), (0, 0, r[2])
        mine = set(s.held["sign"].children_recursive) | set(s.hands[1].children_recursive)
        if hold == "sign":
            for o in set(s.g.children_recursive) - mine:
                o.hide_render = True
        for n, g in s.held.items():
            for o in g.children_recursive:
                o.hide_render = n not in at or (o is s.page and not 0 < flip < 1)
            if n in at:
                g.matrix_basis = xf(*at[n])
        if s.lick:
            me = s.lick.data
            bpy.data.objects.remove(s.lick)
            bpy.data.meshes.remove(me)
            s.lick = None
        if tongue > .02:
            a = Vector((.42, .74, 1.12))
            s.lick = obj(tube([a, a + Vector((.62 * tongue, .10 * tongue, .24)), a + Vector((1.14 * tongue, .02, .20)), a + Vector((1.58 * tongue, .14 * tongue, .12))], .085, 40, 14), s.tongue, s.g)


frame_camera, Xobe = frame_camera_wait, Waiting
main_xobe()
