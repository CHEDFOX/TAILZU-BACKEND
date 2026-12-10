/**
 * THE PYTHON FOR THE PERSON'S OWN THINGS IN A SCENE (docs/cinema-3d.md 4f): an image as a surface, and a model they brought. Fixed text,
 * ours; script.ts writes it into a script only when the scene uses it (the way PATTERN_PY is), and the only things that ever reach it
 * from a scene are the checked values script.ts puts in a call.
 *
 * AN IMAGE is looked up by name in ASSETS (the runner put the file there; a name it does not have is a printed line and the plain colour).
 * A material that has one is given the image when it is worn, not when it is made, because three of the ways to fit an image need to
 * know the object it is on (its size, its bounds), so each object gets a copy of the material built for it:
 *
 *   box    Texture Coordinate (Object) -> Mapping -> Image (box projection): no UVs needed. Scale is repeats a metre, with the object's own size
 *          folded in so a stretched cube does not stretch the picture.
 *   flat   real UVs, written onto the mesh across its largest face (front first when two are alike), so it is one picture once. These are
 *          the only ones the glTF exporter can carry out of Blender.
 *   wrap   round the object's own z axis, once, from the angle about it and the height along it; the middle of the picture faces front (-y).
 *
 * `decal` mixes the image over the material's own colour by its alpha; `relief` takes its brightness as bump.
 *
 * A MODEL is brought in by `bring`: our own GLB (intake.ts wrote it), its hierarchy and materials kept, under one empty at the middle of its
 * bounds. The empty carries the scale, so "a chair 0.9 m tall" is one number and a turn is about the middle of the thing.
 */
export const IMAGE_PY = `IMGS = {}

def load_image(name):
    if name in IMGS:
        return IMGS[name]
    p = ASSETS.get(name)
    img = None
    if p and os.path.exists(p):
        try:
            img = bpy.data.images.load(p)
            img.pack()
        except Exception as e:
            print("cinema: image not read (", e, ")")
            img = None
    IMGS[name] = img
    return img

def picture(m, name, fit, scale, relief, decal):
    """Note on the material that it wears an image. Built per object, in wear()."""
    if load_image(name) is None:
        print("cinema: no image called", name)
        return
    m["cin_img"] = {"name": name, "fit": fit, "scale": scale, "relief": relief, "decal": decal}

def _world_scale(ob):
    sc = [abs(x) for x in ob.scale]
    p = ob.parent
    while p is not None:
        sc = [sc[i] * abs(p.scale[i]) for i in range(3)]
        p = p.parent
    return sc

def _local_bounds(ob):
    me = ob.data
    n = len(me.vertices)
    co = [0.0] * (n * 3)
    me.vertices.foreach_get("co", co)
    lo = [min(co[i::3]) for i in range(3)] if n else [0.0, 0.0, 0.0]
    hi = [max(co[i::3]) for i in range(3)] if n else [0.0, 0.0, 0.0]
    return co, lo, hi

def _flat_uv(ob, sc):
    """UVs across the largest face: the pair of axes with the most area, the front pair (x, z) first when two are alike. z is up the picture."""
    me = ob.data
    co, lo, hi = _local_bounds(ob)
    dim = [(hi[i] - lo[i]) * sc[i] for i in range(3)]
    best = None
    for a, b in ((0, 2), (1, 2), (0, 1)):
        area = dim[a] * dim[b]
        if best is None or area > best[0] * 1.001:
            best = (area, a, b)
    _, a, b = best
    u_ax, v_ax = a, b
    ru = max(hi[u_ax] - lo[u_ax], 1e-6)
    rv = max(hi[v_ax] - lo[v_ax], 1e-6)
    lay = me.uv_layers.get("cin_flat") or me.uv_layers.new(name="cin_flat")
    nl = len(me.loops)
    vi = [0] * nl
    me.loops.foreach_get("vertex_index", vi)
    uv = [0.0] * (nl * 2)
    for k in range(nl):
        v = vi[k] * 3
        uv[k * 2] = (co[v + u_ax] - lo[u_ax]) / ru
        uv[k * 2 + 1] = (co[v + v_ax] - lo[v_ax]) / rv
    lay.data.foreach_set("uv", uv)

def _dress(m, ob, spec, sc):
    nt = m.node_tree
    nodes = nt.nodes
    links = nt.links
    b = nodes["Principled BSDF"]
    fit = spec["fit"]
    scale = float(spec["scale"])
    relief = float(spec["relief"])
    decal = bool(spec["decal"])
    base = tuple(b.inputs["Base Color"].default_value)
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = load_image(spec["name"])
    tex.interpolation = "Linear"
    if fit == "box":
        tc = nodes.new("ShaderNodeTexCoord")
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale * sc[0], scale * sc[1], scale * sc[2])
        links.new(tc.outputs["Object"], mp.inputs["Vector"])
        links.new(mp.outputs["Vector"], tex.inputs["Vector"])
        tex.projection = "BOX"
        tex.projection_blend = 0.2
        tex.extension = "REPEAT"
    elif fit == "flat":
        _flat_uv(ob, sc)
        uvn = nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "cin_flat"
        if abs(scale - 1.0) > 1e-6:
            mp = nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (scale, scale, 1.0)
            links.new(uvn.outputs["UV"], mp.inputs["Vector"])
            links.new(mp.outputs["Vector"], tex.inputs["Vector"])
        else:
            links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        tex.extension = "REPEAT" if scale > 1.0 else ("CLIP" if decal else "EXTEND")
    else:
        co, lo, hi = _local_bounds(ob)
        tc = nodes.new("ShaderNodeTexCoord")
        sep = nodes.new("ShaderNodeSeparateXYZ")
        links.new(tc.outputs["Object"], sep.inputs["Vector"])
        def mth(op, a=None, b_=None):
            x = nodes.new("ShaderNodeMath")
            x.operation = op
            if a is not None:
                x.inputs[0].default_value = a
            if b_ is not None:
                x.inputs[1].default_value = b_
            return x
        ang = mth("ARCTAN2")
        links.new(sep.outputs["Y"], ang.inputs[0])
        links.new(sep.outputs["X"], ang.inputs[1])
        turns = mth("DIVIDE", None, 2.0 * math.pi)
        links.new(ang.outputs["Value"], turns.inputs[0])
        u = mth("ADD", None, 0.75)
        links.new(turns.outputs["Value"], u.inputs[0])
        low = mth("SUBTRACT", None, lo[2])
        links.new(sep.outputs["Z"], low.inputs[0])
        v = mth("DIVIDE", None, max(hi[2] - lo[2], 1e-6))
        links.new(low.outputs["Value"], v.inputs[0])
        us = mth("MULTIPLY", None, scale)
        vs = mth("MULTIPLY", None, scale)
        links.new(u.outputs["Value"], us.inputs[0])
        links.new(v.outputs["Value"], vs.inputs[0])
        cb = nodes.new("ShaderNodeCombineXYZ")
        links.new(us.outputs["Value"], cb.inputs["X"])
        links.new(vs.outputs["Value"], cb.inputs["Y"])
        links.new(cb.outputs["Vector"], tex.inputs["Vector"])
        tex.extension = "REPEAT"
    if decal:
        mix = nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MIX"
        mix.inputs["Color1"].default_value = base
        links.new(tex.outputs["Alpha"], mix.inputs["Fac"])
        links.new(tex.outputs["Color"], mix.inputs["Color2"])
        links.new(mix.outputs["Color"], b.inputs["Base Color"])
    else:
        links.new(tex.outputs["Color"], b.inputs["Base Color"])
    if relief > 0:
        bw = nodes.new("ShaderNodeRGBToBW")
        links.new(tex.outputs["Color"], bw.inputs["Color"])
        bp = nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = relief
        if "Distance" in bp.inputs:
            bp.inputs["Distance"].default_value = 0.02
        links.new(bw.outputs["Val"], bp.inputs["Height"])
        links.new(bp.outputs["Normal"], b.inputs["Normal"])

_wear_plain = wear

def wear(ob, m, sc=None):
    if m is None or "cin_img" not in m:
        return _wear_plain(ob, m)
    if ob.type != "MESH":
        return
    m2 = m.copy()
    try:
        _dress(m2, ob, m["cin_img"], sc or _world_scale(ob))
    except Exception as e:
        bpy.data.materials.remove(m2)
        print("cinema: no image on", m["cin_img"]["name"], "(", e, ")")
        return _wear_plain(ob, m)
    ob.data.materials.clear()
    ob.data.materials.append(m2)
`;

export const ASSET_PY = `def bring(path, at, size, ident):
    """One of the person's own models (our GLB): its parts and materials as they are, under an empty at the middle of its bounds.
    A number as size is the longest side in metres; three numbers are the size of each side."""
    before = set(bpy.data.objects)
    try:
        bpy.ops.import_scene.gltf(filepath=path)
    except Exception as e:
        print("cinema: asset not read (", e, ")")
    for x in [x for x in bpy.data.objects if x not in before and x.type in ("CAMERA", "LIGHT")]:
        bpy.data.objects.remove(x, do_unlink=True)
    new = [x for x in bpy.data.objects if x not in before]
    for i, x in enumerate(new):
        x.name = ident + "." + x.name
    tops = [x for x in new if x.parent is None or x.parent not in new]
    bpy.context.view_layer.update()
    lo = [1e18, 1e18, 1e18]
    hi = [-1e18, -1e18, -1e18]
    seen = False
    for x in new:
        if x.type != "MESH":
            continue
        for c in x.bound_box:
            w = x.matrix_world @ Vector(c)
            seen = True
            for i in range(3):
                lo[i] = min(lo[i], w[i])
                hi[i] = max(hi[i], w[i])
    if not seen:
        lo = [0.0, 0.0, 0.0]
        hi = [0.0, 0.0, 0.0]
    dims = [hi[i] - lo[i] for i in range(3)]
    mid = [(hi[i] + lo[i]) / 2 for i in range(3)]
    bpy.ops.object.empty_add(location=mid)
    e = bpy.context.view_layer.objects.active
    for x in tops:
        x.parent = e
        x.matrix_parent_inverse = e.matrix_world.inverted()
    if isinstance(size, (int, float)):
        f = size / max(max(dims), 1e-6)
        fs = (f, f, f)
    else:
        fs = tuple(size[i] / max(dims[i], 1e-3) for i in range(3))
    e.location = at
    e.scale = fs
    bpy.context.view_layer.objects.active = e
    return e
`;
