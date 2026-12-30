/**
 * THE SURFACES OF THE MODEL A PERSON TAKES AWAY. The story is in docs/cinema-3d.md, section 4a.
 *
 *   BAKE_PY          bake_all(): every surface drawn by Blender's nodes, made into pictures any 3D program can read
 *   needsBake(scene) whether a scene has any
 *
 * A pattern is arithmetic only Blender can do, and a .glb holds pictures. So before the export, and after the real render (it can never
 * cost the picture), each thing that wears one is unwrapped and three pictures of its surface are made: its colour, how rough and how
 * metal it is (one picture, the way glTF packs them), and its relief. A wooden table opens elsewhere as a wooden table.
 *
 * KEPT SMALL AND QUICK. Things that are copies of one mesh share one set of pictures. The biggest things are done first, each picture is
 * as large as its pattern needs and no larger, and at the end of the time what is left goes out in its own middle colour, with a line
 * that says so. The pictures are JPEG, because a page of noise as PNG is ten times the size and no better to look at.
 *
 * Nothing here reads the environment, a store or a model.
 */
import type { Obj, Scene } from "./types.js";

/** How long the baking may take, in seconds, and the most different surfaces it makes pictures of. */
export const BAKE = { seconds: 150, things: 40 } as const;

/** Whether anything in the scene wears a surface the exporter cannot carry by itself. */
export function needsBake(scene: Scene): boolean {
  const worn = new Set<string>();
  const walk = (o: Obj): void => { if (o.material) worn.add(o.material); o.parts?.forEach(walk); };
  scene.objects.forEach(walk);
  return [...worn].some((k) => { const m = scene.materials[k]; return !!m && !!(m.pattern || m.flakes || (m.image && m.image.fit !== "flat")); });
}

export const BAKE_PY = `def bake_all(seconds, things):
    """Every surface that Blender's nodes draw, as pictures on the mesh itself: colour, roughness with metal, relief."""
    import time
    import numpy as np
    from mathutils import Matrix
    t0 = time.perf_counter()
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()

    def drawn(m):
        if m is None or not m.use_nodes:
            return False
        img = m.get("cin_img")
        return "cin_pat" in m or (img is not None and img["fit"] != "flat")

    def principled(m):
        return next((x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"), None)

    def plain(m):
        """The nodes taken off a surface, and its middle colour left on it."""
        b = principled(m)
        if b is None:
            return
        for k in ("Base Color", "Roughness", "Metallic", "Normal", "Coat Normal", "Clearcoat Normal"):
            if k in b.inputs:
                for l in list(b.inputs[k].links):
                    if k == "Base Color" and l.from_node.type in ("MIX_RGB", "HUE_SAT"):
                        src = l.from_node
                        while src.type == "HUE_SAT" and src.inputs["Color"].links:
                            src = src.inputs["Color"].links[0].from_node
                        if src.type == "MIX_RGB" and "cin_flakes" not in m:
                            a, c = src.inputs[1].default_value, src.inputs[2].default_value
                            b.inputs[k].default_value = tuple(a[i] * 0.65 + c[i] * 0.35 for i in range(4))
                    m.node_tree.links.remove(l)

    S.render.engine = "CYCLES"
    S.cycles.device = "CPU"
    S.cycles.samples = 2
    S.cycles.use_denoising = False
    S.cycles.use_adaptive_sampling = False
    try: S.cycles.time_limit = 0
    except Exception: pass
    S.render.use_motion_blur = False
    S.render.image_settings.quality = 88
    S.render.bake.margin = 6

    # Alike: the same mesh, changed the same way, in the same material. The biggest first.
    groups = {}
    for ob in list(S.objects):
        if ob.type not in {"MESH", "CURVE", "FONT"} or ob.hide_render or not ob.material_slots or not drawn(ob.material_slots[0].material):
            continue
        # A curve or a title becomes a new thing when it is made a mesh, and its own movement would be lost with the old one.
        if ob.type != "MESH" and ob.animation_data:
            continue
        key = (ob.data.name, ob.material_slots[0].material.name, tuple((x.type, getattr(x, "count", 0)) for x in ob.modifiers))
        groups.setdefault(key, []).append(ob)
    order = sorted(groups.values(), key=lambda g: -max(g[0].dimensions))
    hidden = [(o, o.hide_render) for o in S.objects]
    for o, _h in hidden:
        o.hide_render = True
    done = 0
    made = 0
    for group in order:
        if made >= things or time.perf_counter() - t0 > seconds:
            break
        ob = group[0]
        m = ob.material_slots[0].material
        try:
            size = [abs(s) for s in ob.matrix_world.to_scale()]
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
            if not me.polygons or len(me.polygons) > 60000:
                bpy.data.meshes.remove(me)
                continue
            me.materials.clear()
            mine = m.copy()
            me.materials.append(mine)
            swapped = []
            for g in group:
                if g.type == "MESH":
                    g.modifiers.clear()
                    g.data = me
                    swapped.append(g)
                else:
                    new = bpy.data.objects.new(g.name + ".mesh", me)
                    S.collection.objects.link(new)
                    new.parent = g.parent
                    new.matrix_world = g.matrix_world.copy()
                    for c in list(g.children):
                        w = c.matrix_world.copy()
                        c.parent = new
                        c.matrix_world = w
                    hidden = [(o, h) for (o, h) in hidden if o != g] + [(new, False)]
                    bpy.data.objects.remove(g, do_unlink=True)
                    swapped.append(new)
            ob = swapped[0]
            bpy.context.view_layer.update()
            # Unwrapped at its real proportions, so a long board's grain is as fine along it as across it.
            grow = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
            me.transform(grow)
            me.update()
            sides = [max(v.co[i] for v in me.vertices) - min(v.co[i] for v in me.vertices) for i in range(3)]
            for o in list(bpy.context.selected_objects):
                o.select_set(False)
            ob.hide_render = False
            ob.hide_set(False)
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
            while me.uv_layers:
                me.uv_layers.remove(me.uv_layers[0])
            me.uv_layers.new(name="UVMap")
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
            bpy.ops.object.mode_set(mode="OBJECT")
            # How many metres the whole of the picture is across, from the area of the thing and of its unwrap.
            loops = np.empty(len(me.loops) * 2, dtype=np.float32)
            me.uv_layers[0].data.foreach_get("uv", loops)
            loops = loops.reshape(-1, 2)
            flat = 0.0
            real = 0.0
            for p in me.polygons:
                q = loops[p.loop_start:p.loop_start + p.loop_total]
                flat += abs(float(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))) * 0.5
                real += p.area
            across = math.sqrt(max(real, 1e-12) / max(flat, 1e-9))
            me.transform(grow.inverted())
            me.update()
            fine = max(tuple(m["cin_scale"])) if "cin_scale" in m else 8.0
            want = across * max(fine, 6.0) * 10.0
            px = 512 if want <= 512 else 1024 if want <= 1600 or made >= 6 else 2048

            nt = mine.node_tree
            b = principled(mine)
            out = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL")
            em = nt.nodes.new("ShaderNodeEmission")
            tex = nt.nodes.new("ShaderNodeTexImage")
            nt.nodes.active = tex
            def feed(sock, to):
                """Whatever goes into a socket of the surface, joined to somewhere else too."""
                if sock.links:
                    nt.links.new(sock.links[0].from_socket, to)
                elif to.type == "RGBA":
                    v = sock.default_value
                    to.default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1.0)
                else:
                    to.default_value = sock.default_value
            def bake_to(im):
                tex.image = im
                nt.nodes.active = tex
                bpy.ops.object.bake(type="EMIT", margin=6, use_clear=True)
            def kept(im, what, data):
                p = os.path.join(bpy.app.tempdir, "bake_" + str(made) + "_" + what + ".jpg")
                im.filepath_raw = p
                im.file_format = "JPEG"
                im.save()
                bpy.data.images.remove(im)
                got = bpy.data.images.load(p)
                got.pack()
                os.remove(p)
                if data:
                    got.colorspace_settings.name = "Non-Color"
                return got
            def drawn_from(px_, what):
                im = bpy.data.images.new("bake_" + what, px, px, alpha=False)
                im.colorspace_settings.name = "Non-Color"
                im.pixels.foreach_set(px_.ravel())
                return kept(im, what, True)
            nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
            feed(b.inputs["Base Color"], em.inputs["Color"])
            im = bpy.data.images.new("bake_colour", px, px, alpha=False)
            bake_to(im)
            colour = kept(im, "colour", False)
            for l in list(em.inputs["Color"].links):
                nt.links.remove(l)
            # How high, how rough and how metal, in one go and with no rounding. The relief is worked out from the heights, which takes a
            # moment where baking normals takes a minute: glTF's tangents are the picture's own axes, so the slope along them is the relief.
            pack = nt.nodes.new("ShaderNodeCombineRGB")
            bump = b.inputs["Normal"].links[0].from_node if b.inputs["Normal"].links else None
            if bump is not None and (bump.type != "BUMP" or not bump.inputs["Height"].links):
                bump = None
            if bump is not None:
                feed(bump.inputs["Height"], pack.inputs[0])
            feed(b.inputs["Roughness"], pack.inputs[1])
            feed(b.inputs["Metallic"], pack.inputs[2])
            nt.links.new(pack.outputs[0], em.inputs["Color"])
            im = bpy.data.images.new("bake_data", px, px, alpha=False, float_buffer=True)
            im.colorspace_settings.name = "Non-Color"
            bake_to(im)
            raw = np.empty(px * px * 4, dtype=np.float32)
            im.pixels.foreach_get(raw)
            bpy.data.images.remove(im)
            raw = raw.reshape(px, px, 4)
            packed = np.ones((px, px, 4), dtype=np.float32)
            packed[:, :, 1:3] = np.clip(raw[:, :, 1:3], 0.0, 1.0)
            orm = drawn_from(packed, "rough")
            relief = None
            if bump is not None:
                deep = bump.inputs["Distance"].default_value * bump.inputs["Strength"].default_value
                h = raw[:, :, 0] * deep
                g = 1.0 / max(across / px, 1e-9)
                dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * g
                dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * g
                # A step between two islands of the unwrap is not a cliff on the thing.
                steep = np.maximum(np.abs(dx), np.abs(dy))
                calm = np.minimum(1.0, 3.0 / np.maximum(steep, 1e-6))
                dx, dy = dx * calm, dy * calm
                ln = np.sqrt(dx * dx + dy * dy + 1.0)
                nrm = np.ones((px, px, 4), dtype=np.float32)
                nrm[:, :, 0] = -dx / ln * 0.5 + 0.5
                nrm[:, :, 1] = -dy / ln * 0.5 + 0.5
                nrm[:, :, 2] = 1.0 / ln * 0.5 + 0.5
                relief = drawn_from(nrm, "relief")
            nt.links.new(b.outputs[0], out.inputs["Surface"])

            # The same surface, wearing the pictures in place of the nodes.
            for k in ("Base Color", "Roughness", "Metallic", "Normal", "Coat Normal", "Clearcoat Normal"):
                if k in b.inputs:
                    for l in list(b.inputs[k].links):
                        nt.links.remove(l)
            for x in list(nt.nodes):
                if x not in (b, out):
                    nt.nodes.remove(x)
            t1 = nt.nodes.new("ShaderNodeTexImage")
            t1.image = colour
            nt.links.new(t1.outputs["Color"], b.inputs["Base Color"])
            t2 = nt.nodes.new("ShaderNodeTexImage")
            t2.image = orm
            sep = nt.nodes.new("ShaderNodeSeparateRGB")
            nt.links.new(t2.outputs["Color"], sep.inputs[0])
            nt.links.new(sep.outputs[1], b.inputs["Roughness"])
            nt.links.new(sep.outputs[2], b.inputs["Metallic"])
            if relief is not None:
                t3 = nt.nodes.new("ShaderNodeTexImage")
                t3.image = relief
                nm = nt.nodes.new("ShaderNodeNormalMap")
                nt.links.new(t3.outputs["Color"], nm.inputs["Color"])
                nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
            # Which way a brushed surface draws the light out is told by the unwrap elsewhere, and turns at every seam of it: left out.
            if "Anisotropic" in b.inputs:
                b.inputs["Anisotropic"].default_value = 0.0
            for k in ("cin_pat", "cin_img", "cin_scale", "cin_flakes"):
                if k in mine:
                    del mine[k]
            made += 1
            done += len(swapped)
            ob.hide_render = True
        except Exception as e:
            print("cinema: not baked,", ob.name, "(", e, ")")
            try: bpy.ops.object.mode_set(mode="OBJECT")
            except Exception: pass
    for o, h in hidden:
        try: o.hide_render = h
        except ReferenceError: pass
    left = len({x.material.name for o in S.objects if not o.hide_render for x in o.material_slots if drawn(x.material)})
    for m in bpy.data.materials:
        if m.use_nodes and (drawn(m) or "cin_flakes" in m):
            plain(m)
    print("cinema: baked", made, "surfaces for the model,", left, "left plain, in", round(time.perf_counter() - t0, 1), "s")

`;
