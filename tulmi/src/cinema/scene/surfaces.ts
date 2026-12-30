/**
 * WHAT A THING IS MADE OF, AS BLENDER BUILDS IT. The story is in docs/cinema-3d.md, sections 4b and 4g.
 *
 *   MATERIAL_PY     mat(): the physical surface (colour, metal, rough, glass, light, coat, flakes, sheen, soft) on either Blender's names
 *   PATTERN_PY      pattern(): a surface that is not flat, drawn by Blender's own nodes in the object's own space
 *   materialArgs    a material as the call that makes it
 *
 * THREE THINGS EVERY PATTERN HAS, because a real surface has them and a flat one gives a render away: a colour that varies, a roughness
 * that varies with it, and relief of a real depth. `scale` is repeats across a metre, whichever pattern it is; what is far finer than
 * that (the fibres of wood, the pores of concrete) is drawn at its own real size, in metres.
 *
 * Whatever a build lacks leaves the plain colour behind and prints a line: a scene that still renders. Nothing here reads the
 * environment, a store or a model.
 */
import { n, py, rgb } from "./script.js";
import { PATTERN_BUMP, PATTERN_SHADE, shade } from "./check.js";
import type { Material, PatternKind } from "./types.js";

/** Written into every script: the material itself, on the names of 3.x and of 4.x and later. */
export const MATERIAL_PY = `def put(b, keys, v):
    """The first of these inputs this Blender has, set. 4.0 renamed half of the surface's inputs."""
    for k in keys:
        if k in b.inputs:
            b.inputs[k].default_value = v
            return True
    return False

def mat(name, colour, metallic, roughness, emit, emit_strength, ior, transmission, translucency, pat=None, coat=0.0, flakes=0.0, sheen=0.0, soft=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = colour
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if put(b, ("Emission Color", "Emission"), emit):
        b.inputs["Emission Strength"].default_value = emit_strength
    if transmission > 0:
        put(b, ("Transmission Weight", "Transmission"), transmission)
        b.inputs["IOR"].default_value = ior
    if translucency > 0:
        put(b, ("Subsurface Weight", "Subsurface"), translucency)
    if coat > 0:
        # A clear lacquer over everything else: car paint, a varnished table, a glazed pot.
        put(b, ("Coat Weight", "Clearcoat"), coat)
        put(b, ("Coat Roughness", "Clearcoat Roughness"), 0.03)
    if sheen > 0:
        # The fuzz on cloth, felt and velvet: light caught at a grazing angle.
        put(b, ("Sheen Weight", "Sheen"), sheen)
        put(b, ("Sheen Roughness",), 0.4)
        if "Sheen Tint" in b.inputs:
            try:
                b.inputs["Sheen Tint"].default_value = (min(1.0, colour[0] * 0.5 + 0.5), min(1.0, colour[1] * 0.5 + 0.5), min(1.0, colour[2] * 0.5 + 0.5), 1.0)
            except Exception:
                b.inputs["Sheen Tint"].default_value = 0.5
    if soft:
        # Light goes in, travels this many metres, and comes out tinted: skin, wax, milk, marble.
        depth, through = soft
        top = max(through[0], through[1], through[2], 1e-3)
        way = (through[0] / top, max(through[1] / top, 0.05), max(through[2] / top, 0.05))
        put(b, ("Subsurface Weight", "Subsurface"), 1.0 if "Subsurface Scale" in b.inputs else 0.6)
        if "Subsurface Scale" in b.inputs:
            b.inputs["Subsurface Radius"].default_value = way
            b.inputs["Subsurface Scale"].default_value = depth
        else:
            b.inputs["Subsurface Radius"].default_value = tuple(c * depth for c in way)
            put(b, ("Subsurface Color",), colour)
    if pat:
        pattern(m, b, roughness, **pat)
    if flakes > 0:
        flaked(m, b, colour, flakes)
    return m

def flaked(m, b, colour, much):
    """Car paint: fine metal flakes, each lying at its own slight angle, under a lacquer that stays smooth; and the colour deepens
    towards the edges, as it does on a curved panel."""
    nt = m.node_tree
    made = []
    def node(kind_):
        x = nt.nodes.new(kind_)
        made.append(x)
        return x
    try:
        geo = node("ShaderNodeNewGeometry")
        tc = node("ShaderNodeTexCoord")
        mp = node("ShaderNodeMapping")
        mp.name = "cin_metre"
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
        v = node("ShaderNodeTexVoronoi")
        v.inputs["Scale"].default_value = 1100.0
        nt.links.new(mp.outputs["Vector"], v.inputs["Vector"])
        off = node("ShaderNodeVectorMath")
        off.operation = "SUBTRACT"
        nt.links.new(v.outputs["Color"], off.inputs[0])
        off.inputs[1].default_value = (0.5, 0.5, 0.5)
        k = node("ShaderNodeVectorMath")
        k.operation = "SCALE"
        nt.links.new(off.outputs["Vector"], k.inputs[0])
        k.inputs["Scale"].default_value = 0.34 * much
        add = node("ShaderNodeVectorMath")
        add.operation = "ADD"
        nt.links.new(geo.outputs["Normal"], add.inputs[0])
        nt.links.new(k.outputs["Vector"], add.inputs[1])
        nrm = node("ShaderNodeVectorMath")
        nrm.operation = "NORMALIZE"
        nt.links.new(add.outputs["Vector"], nrm.inputs[0])
        lw = node("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.35
        mx = node("ShaderNodeMixRGB")
        mx.inputs[1].default_value = colour
        mx.inputs[2].default_value = (colour[0] * 0.3, colour[1] * 0.3, colour[2] * 0.3, 1.0)
        nt.links.new(lw.outputs["Facing"], mx.inputs[0])
        if not b.inputs["Base Color"].is_linked:
            nt.links.new(mx.outputs["Color"], b.inputs["Base Color"])
        if not b.inputs["Normal"].is_linked:
            nt.links.new(nrm.outputs["Vector"], b.inputs["Normal"])
        for key in ("Coat Normal", "Clearcoat Normal"):
            if key in b.inputs:
                nt.links.new(geo.outputs["Normal"], b.inputs[key])
        b.inputs["Metallic"].default_value = max(b.inputs["Metallic"].default_value, 0.75 * much)
        m["cin_flakes"] = 1
        if "cin_scale" not in m:
            m["cin_scale"] = [1.0, 1.0, 1.0]
    except Exception as e:
        for x in made:
            nt.nodes.remove(x)
        print("cinema: no flakes on", m.name, "(", e, ")")
`;

/** Written only into a script whose scene has a pattern, so a scene without one does not carry it. */
export const PATTERN_PY = `def pattern(m, b, roughness, kind, scale, colour, colour2, bump, relief):
    """A surface that is not flat, from Blender's own nodes and the object's own space: no image, no UVs. P runs in repeats (so "scale" is
    repeats across a metre, whichever pattern it is), Q runs in metres, for what is finer than the pattern and has a size of its own.
    Each kind ends as three things: how far the colour has gone to colour2, how rough it is there, and how high it stands."""
    nt = m.node_tree
    made = []
    def node(kind_):
        x = nt.nodes.new(kind_)
        made.append(x)
        return x
    def give(x, key, v):
        if key in x.inputs:
            x.inputs[key].default_value = v
    def is_num(v):
        return isinstance(v, (int, float))
    def join(v, sock):
        if is_num(v):
            sock.default_value = float(v)
        else:
            nt.links.new(v, sock)
    def calc(op, a_, b_=0.0, clamp=False):
        x = node("ShaderNodeMath")
        x.operation = op
        x.use_clamp = clamp
        join(a_, x.inputs[0])
        if op not in ("ABSOLUTE", "FLOOR", "FRACT", "SINE", "SQRT"):
            join(b_, x.inputs[1])
        return x.outputs["Value"]
    def add(*vs):
        t = vs[0]
        for v in vs[1:]:
            t = calc("ADD", t, v)
        return t
    def mul(a_, b_):
        return calc("MULTIPLY", a_, b_)
    def sub(a_, b_):
        return calc("SUBTRACT", a_, b_)
    def step(v, lo, hi):
        """0 below lo, 1 above hi, a smooth way between."""
        x = node("ShaderNodeMapRange")
        x.interpolation_type = "SMOOTHSTEP"
        x.clamp = True
        join(v, x.inputs[0])
        x.inputs[1].default_value = lo
        x.inputs[2].default_value = hi
        x.inputs[3].default_value = 0.0
        x.inputs[4].default_value = 1.0
        return x.outputs[0]
    def around(v, amount):
        """A texture's 0 to 1 as -amount to amount."""
        return mul(sub(v, 0.5), 2.0 * amount)
    def times(vec, k):
        x = node("ShaderNodeVectorMath")
        x.operation = "MULTIPLY"
        nt.links.new(vec, x.inputs[0])
        x.inputs[1].default_value = k if isinstance(k, tuple) else (k, k, k)
        return x.outputs["Vector"]
    def plus(vec, w):
        x = node("ShaderNodeVectorMath")
        x.operation = "ADD"
        nt.links.new(vec, x.inputs[0])
        if isinstance(w, tuple):
            x.inputs[1].default_value = w
        else:
            nt.links.new(w, x.inputs[1])
        return x.outputs["Vector"]
    def turned(vec, deg):
        x = node("ShaderNodeMapping")
        x.inputs["Rotation"].default_value = tuple(math.radians(a) for a in deg)
        nt.links.new(vec, x.inputs["Vector"])
        return x.outputs["Vector"]
    def split(vec):
        x = node("ShaderNodeSeparateXYZ")
        nt.links.new(vec, x.inputs["Vector"])
        return x.outputs["X"], x.outputs["Y"], x.outputs["Z"]
    def vec3(x_, y_, z_):
        x = node("ShaderNodeCombineXYZ")
        for v, key in ((x_, "X"), (y_, "Y"), (z_, "Z")):
            join(v, x.inputs[key])
        return x.outputs["Vector"]
    def noise(vec, sc, detail=4.0, rough_=0.55, colour_=False):
        t = node("ShaderNodeTexNoise")
        give(t, "Scale", sc)
        give(t, "Detail", detail)
        give(t, "Roughness", rough_)
        nt.links.new(vec, t.inputs["Vector"])
        return t.outputs["Color" if colour_ else "Fac"]
    def warp(vec, sc, much):
        """The same place, pushed about by noise: what stops a repeat looking ruled."""
        w = node("ShaderNodeVectorMath")
        w.operation = "SUBTRACT"
        nt.links.new(noise(vec, sc, 2.0, 0.5, True), w.inputs[0])
        w.inputs[1].default_value = (0.5, 0.5, 0.5)
        return plus(vec, times(w.outputs["Vector"], 2.0 * much))
    def cells(vec, sc, feature="F1", out="Distance"):
        t = node("ShaderNodeTexVoronoi")
        t.feature = feature
        give(t, "Scale", sc)
        nt.links.new(vec, t.inputs["Vector"])
        return t.outputs[out]
    def bricks(vec, wide, high, joint, shift):
        t = node("ShaderNodeTexBrick")
        t.offset = shift
        t.inputs["Color1"].default_value = (0.0, 0.0, 0.0, 1.0)
        t.inputs["Color2"].default_value = (1.0, 1.0, 1.0, 1.0)
        t.inputs["Mortar"].default_value = (0.5, 0.5, 0.5, 1.0)
        give(t, "Scale", 1.0)
        give(t, "Mortar Size", joint)
        give(t, "Mortar Smooth", 0.25)
        give(t, "Brick Width", wide)
        give(t, "Row Height", high)
        nt.links.new(vec, t.inputs["Vector"])
        g = node("ShaderNodeRGBToBW")
        nt.links.new(t.outputs["Color"], g.inputs["Color"])
        return t.outputs["Fac"], g.outputs["Val"]
    def faces(draw):
        """Something flat, drawn on all three planes of the object's own space, each face taking the one it lies in, so nothing is a
        streak on a face edge-on to it. draw(flat place) gives a list of values; the same list comes back, chosen."""
        x_, y_, z_ = split(P)
        nx, ny, nz = split(tc.outputs["Normal"])
        ax, ay, az = calc("ABSOLUTE", nx), calc("ABSOLUTE", ny), calc("ABSOLUTE", nz)
        # The largest part of the normal says which plane: up first, then front, then side, and never two at once.
        up = calc("MULTIPLY", calc("GREATER_THAN", az, calc("SUBTRACT", ax, 1e-4)), calc("GREATER_THAN", az, calc("SUBTRACT", ay, 1e-4)))
        front = calc("MULTIPLY", calc("SUBTRACT", 1.0, up), calc("GREATER_THAN", ay, calc("SUBTRACT", ax, 1e-4)))
        side = calc("SUBTRACT", calc("SUBTRACT", 1.0, up), front)
        got = None
        for (u, v), w in (((x_, y_), up), ((x_, z_), front), ((y_, z_), side)):
            vals = [mul(q, w) for q in draw(vec3(u, v, 0.0))]
            got = vals if got is None else [add(g, q) for g, q in zip(got, vals)]
        return got
    def timber(p, q, along=0.05):
        """Grain along x: growth rings about a heart that is off the board, bent and uneven, fibres and pores at their own size."""
        g = warp(times(p, (along, 1.0, 1.0)), 0.55, 0.42)
        _, gy, gz = split(g)
        far = calc("SQRT", add(mul(gy, gy), calc("POWER", add(gz, 1.7), 2.0)))
        # Good years and bad ones: the rings are never evenly spaced, nor equally dark.
        years = add(mul(far, 3.4), mul(noise(vec3(mul(far, 1.9), 0.0, 0.0), 1.0, 2.0), 1.6))
        ring = calc("FRACT", years)
        late = mul(step(ring, 0.2, 0.92), sub(1.0, step(ring, 0.92, 1.0)))
        late = mul(late, step(noise(vec3(years, mul(split(p)[0], along), 0.0), 0.9, 2.0), 0.28, 0.72))
        fibre = noise(times(q, (7.0, 420.0, 420.0)), 1.0, 3.0, 0.6)
        pore = step(noise(times(q, (22.0, 900.0, 900.0)), 1.0, 1.0, 0.5), 0.63, 0.74)
        tone = noise(times(p, (along * 0.6, 0.5, 0.5)), 1.0, 2.0)
        fac = calc("ADD", add(mul(late, 0.5), around(fibre, 0.36), around(tone, 0.45), mul(pore, 0.25)), 0.2, True)
        return fac, late, fibre, pore
    try:
        tc = node("ShaderNodeTexCoord")
        mp = node("ShaderNodeMapping")
        mp.name = "cin_map"
        mp.inputs["Scale"].default_value = (scale, scale, scale)
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
        mq = node("ShaderNodeMapping")
        mq.name = "cin_metre"
        nt.links.new(tc.outputs["Object"], mq.inputs["Vector"])
        # Two things of one material are never the same piece of it: each starts somewhere else in the pattern.
        info = node("ShaderNodeObjectInfo")
        P = mp.outputs["Vector"]
        Q = mq.outputs["Vector"]
        own = vec3(mul(info.outputs["Random"], 31.0), mul(info.outputs["Random"], 17.0), mul(info.outputs["Random"], 23.0))
        F = plus(P, own)
        rough = roughness
        metal = None
        tint = None
        slant = None
        height = None
        if kind == "wood":
            fac, late, fibre, pore = timber(F, Q)
            rough = add(roughness, mul(pore, 0.18), around(fibre, 0.07))
            height = sub(mul(fibre, 0.35), add(pore, mul(late, 0.1)))
        elif kind == "planks":
            # Boards along x, each its own piece of timber: scale is how many lie side by side in a metre.
            def draw(v):
                j, t = bricks(v, 9.0, 1.0, 0.012, 0.37)
                return [j, t]
            joint, one = faces(draw)
            away = vec3(mul(one, 41.0), mul(one, 13.0), mul(one, 7.0))
            fac, late, fibre, pore = timber(plus(times(P, (1.0, 1.6, 1.6)), away), Q, 0.06)
            fac = calc("ADD", mul(fac, 0.8), around(one, 0.22), True)
            tint = add(1.0, around(one, 0.14))
            rough = add(roughness, mul(pore, 0.15), around(one, 0.06))
            height = sub(mul(fibre, 0.12), add(mul(joint, 1.6), mul(pore, 0.2)))
            fac = calc("MAXIMUM", fac, joint)
            tint = mul(tint, sub(1.0, mul(joint, 0.75)))
        elif kind == "marble":
            bent = warp(warp(F, 0.8, 0.55), 2.6, 0.16)
            a_ = calc("ABSOLUTE", sub(noise(bent, 0.75, 6.0, 0.6), 0.5))
            c_ = calc("ABSOLUTE", sub(noise(plus(bent, (7.3, 2.1, 5.7)), 1.9, 5.0, 0.62), 0.5))
            vein = sub(1.0, step(a_, 0.0, 0.055))
            fine = mul(sub(1.0, step(c_, 0.0, 0.022)), 0.5)
            cloud = step(noise(bent, 0.6, 5.0, 0.6), 0.42, 0.8)
            fac = calc("ADD", mul(calc("MAXIMUM", vein, fine), add(0.35, mul(cloud, 0.65))), mul(cloud, 0.22), True)
            rough = add(roughness, mul(fac, 0.06))
            height = mul(fac, -1.0)
        elif kind == "brick":
            wob = warp(P, 5.0, 0.012)
            def draw(v):
                j, t = bricks(warp(v, 5.0, 0.012), 1.0, 0.33, 0.028, 0.5)
                return [j, t]
            joint, one = faces(draw)
            grit = noise(Q, 260.0, 4.0, 0.7)
            patch = noise(F, 2.4, 5.0, 0.6)
            fac = joint
            tint = mul(add(1.0, around(one, 0.22), around(patch, 0.16)), add(1.0, around(grit, 0.14)))
            rough = calc("MAXIMUM", roughness, add(0.78, around(grit, 0.1)))
            height = add(sub(1.0, joint), mul(patch, 0.18), mul(grit, 0.16))
        elif kind == "tiles":
            def draw(v):
                j, t = bricks(v, 1.0, 1.0, 0.016, 0.0)
                return [j, t]
            joint, one = faces(draw)
            wave = noise(F, 0.9, 1.0)
            fac = joint
            tint = add(1.0, around(one, 0.07))
            rough = add(mul(sub(1.0, joint), add(roughness, around(one, 0.04))), mul(joint, 0.85))
            height = add(sub(1.0, joint), mul(wave, 0.12))
        elif kind == "checker":
            t = node("ShaderNodeTexChecker")
            give(t, "Scale", 0.5)
            nt.links.new(P, t.inputs["Vector"])
            fac = t.outputs["Fac"]
            rough = add(roughness, around(noise(F, 1.7, 4.0, 0.6), 0.05))
            height = fac
        elif kind in ("weave", "carbon"):
            twill = kind == "carbon"
            def draw(v):
                u, w, _ = split(v)
                iu, iw = calc("FLOOR", u), calc("FLOOR", w)
                if twill:
                    over = calc("LESS_THAN", calc("FLOORED_MODULO", add(iu, iw), 4.0), 2.0)
                else:
                    over = calc("LESS_THAN", calc("FLOORED_MODULO", add(iu, iw), 2.0), 1.0)
                # Each thread is round across, and dips where it goes under.
                ru = calc("SINE", mul(calc("FRACT", u), math.pi))
                rw = calc("SINE", mul(calc("FRACT", w), math.pi))
                ha = mul(calc("SQRT", ru), add(0.55, mul(rw, 0.45)))
                hb = mul(calc("SQRT", rw), add(0.55, mul(ru, 0.45)))
                h = add(mul(over, ha), mul(sub(1.0, over), hb))
                # A thread's own shade, all along its length.
                own_ = add(mul(over, iu), mul(sub(1.0, over), add(iw, 0.5)))
                return [h, over, own_]
            h, over, line = faces(draw)
            shade_ = noise(vec3(line, 0.0, 0.0), 0.73, 1.0)
            if twill:
                fac = calc("ADD", mul(over, 0.55), mul(sub(1.0, h), 0.45), True)
                rough = add(roughness, mul(over, 0.06))
            else:
                fuzz = noise(Q, 1500.0, 2.0, 0.6)
                fac = calc("ADD", mul(sub(1.0, step(h, 0.1, 0.75)), 0.75), add(around(shade_, 0.22), around(fuzz, 0.12)), True)
                rough = calc("MAXIMUM", roughness, add(0.75, around(fuzz, 0.12)))
            height = h
        elif kind == "brushed":
            # Brushed metal is not a colour: the grain is in how rough it is, and in the way light is drawn out across it.
            grain = noise(times(F, (0.03, 1.0, 1.0)), 1.0, 3.0, 0.55)
            hair = noise(times(Q, (9.0, 1400.0, 1400.0)), 1.0, 2.0, 0.6)
            fac = None
            rough = calc("ADD", mul(add(0.62, mul(grain, 0.5), mul(hair, 0.3)), roughness), 0.03, True)
            height = add(mul(grain, 0.5), mul(hair, 0.5))
            give(b, "Anisotropic", 0.6)
        elif kind == "scratched":
            # Handled for years: fine lines every way, and smears where hands have been.
            marks = None
            for deg, k, long_ in ((14.0, 900.0, 5.0), (68.0, 760.0, 8.0), (121.0, 1050.0, 4.0), (163.0, 640.0, 11.0)):
                line = step(noise(times(turned(Q, (deg * 0.3, deg * 0.7, deg)), (long_, k, k)), 1.0, 0.0, 0.5), 0.76, 0.8)
                marks = line if marks is None else calc("MAXIMUM", marks, line)
            smear = noise(warp(F, 1.0, 0.4), 1.4, 5.0, 0.62)
            fac = mul(marks, 0.75)
            rough = calc("ADD", add(roughness, mul(marks, 0.25)), around(smear, 0.16), True)
            height = mul(marks, -1.0)
        elif kind == "leather":
            # Cells with creases between them, at two sizes, and pores.
            p1 = warp(F, 1.2, 0.18)
            edge = cells(p1, 1.0, "DISTANCE_TO_EDGE")
            edge2 = cells(plus(p1, (3.1, 8.7, 1.9)), 2.6, "DISTANCE_TO_EDGE")
            crease = sub(1.0, step(edge, 0.0, 0.16))
            tiny = sub(1.0, step(edge2, 0.0, 0.14))
            tone = noise(F, 0.05, 3.0)
            fac = calc("ADD", add(mul(crease, 0.55), mul(tiny, 0.2)), around(tone, 0.22), True)
            rough = calc("ADD", add(roughness, mul(crease, 0.2)), around(tone, 0.08), True)
            height = add(step(edge, 0.0, 0.22), mul(step(edge2, 0.0, 0.2), 0.35))
        elif kind == "skin":
            # Fine cells and pores, and blood under the surface in soft patches.
            net = cells(warp(F, 1.5, 0.15), 1.0, "DISTANCE_TO_EDGE")
            pore = sub(1.0, step(cells(F, 0.55), 0.05, 0.2))
            flush = noise(Q, 26.0, 3.0, 0.55)
            fac = calc("ADD", add(mul(step(flush, 0.4, 0.75), 0.4), mul(pore, 0.18)), around(noise(Q, 320.0, 3.0), 0.08), True)
            rough = calc("ADD", add(roughness, around(flush, 0.09)), mul(pore, 0.15), True)
            height = sub(mul(step(net, 0.0, 0.25), 0.55), mul(pore, 0.8))
        elif kind == "terrazzo":
            # Chips of stone in a ground: scale is chips across a metre, each its own shade between the two colours and black or white.
            p1 = warp(P, 1.6, 0.1)
            edge = cells(p1, 1.0, "DISTANCE_TO_EDGE")
            pick = node("ShaderNodeSeparateXYZ")
            nt.links.new(cells(p1, 1.0, "F1", "Color"), pick.inputs["Vector"])
            there = calc("GREATER_THAN", pick.outputs["X"], 0.34)
            chip = mul(step(edge, 0.05, 0.09), there)
            fac = mul(chip, add(0.4, mul(pick.outputs["Y"], 0.6)))
            tint = add(1.0, mul(chip, around(pick.outputs["Z"], 0.35)), around(noise(Q, 220.0, 3.0), 0.05))
            rough = add(roughness, mul(chip, -0.04))
        elif kind == "ground":
            # Colour where it is flat, colour2 where it is steep by the surface's own normal (world space), the edge broken up by noise
            # so it is never a line: grass and rock, sand and stone, snow and scree.
            gn = node("ShaderNodeNewGeometry")
            _, _, nz = split(gn.outputs["Normal"])
            n1 = noise(P, 1.0, 5.0, 0.55)
            fine = noise(P, 14.0, 4.0, 0.6)
            steep = add(mul(sub(1.0, nz), 2.6), around(n1, 0.45))
            fac = step(steep, 0.45, 0.62)
            tint = add(1.0, around(fine, 0.2), around(noise(P, 0.23, 3.0), 0.14))
            rough = calc("MAXIMUM", roughness, 0.7)
            height = add(mul(n1, 0.6), mul(fine, 0.4))
        elif kind == "water":
            # Dark and glossy (the material says how), fine ripples in the relief and a faint shift of colour with them.
            wave = add(mul(noise(P, 1.0, 8.0, 0.6), 0.6), mul(noise(P, 3.7, 4.0, 0.5), 0.4))
            fac = step(wave, 0.3, 0.7)
            height = wave
        elif kind == "rock":
            # Strata across the height of the object (z), bent by noise, with craggy noise over them, cracks, and dust that settles.
            _, _, z_ = split(warp(P, 0.8, 0.5))
            strata = noise(vec3(0.0, 0.0, z_), 2.2, 4.0, 0.65)
            crag = noise(P, 1.0, 9.0, 0.66)
            crack = sub(1.0, step(cells(warp(P, 1.4, 0.35), 0.9, "DISTANCE_TO_EDGE"), 0.0, 0.05))
            fac = calc("ADD", add(mul(step(strata, 0.35, 0.65), 0.45), mul(step(crag, 0.35, 0.7), 0.45)), mul(crack, 0.35), True)
            tint = add(1.0, around(noise(P, 6.0, 5.0, 0.7), 0.2))
            rough = calc("MAXIMUM", roughness, 0.75)
            height = sub(add(mul(crag, 1.0), mul(strata, 0.35)), mul(crack, 0.35))
        elif kind == "concrete":
            # Cast, not painted: clouds of tone, a fine tooth, and the holes the air left.
            cloud = noise(warp(F, 0.7, 0.3), 1.0, 6.0, 0.62)
            tooth = noise(Q, 340.0, 4.0, 0.7)
            hole = mul(sub(1.0, step(cells(Q, 46.0), 0.07, 0.13)), step(noise(Q, 9.0, 2.0), 0.5, 0.62))
            fac = calc("ADD", add(mul(step(cloud, 0.3, 0.75), 0.55), around(tooth, 0.13)), mul(hole, 0.6), True)
            rough = calc("ADD", add(roughness, around(cloud, 0.12)), mul(hole, 0.2), True)
            height = sub(add(mul(tooth, 0.22), mul(cloud, 0.25)), hole)
        elif kind == "rust":
            # colour is the sound metal and colour2 the rust, which eats in from patches, is not metal, and is never shiny.
            eat = add(mul(noise(warp(F, 1.2, 0.3), 1.0, 7.0, 0.66), 0.7), mul(noise(F, 7.0, 5.0, 0.7), 0.3))
            fac = step(eat, 0.47, 0.57)
            tint = add(1.0, mul(fac, around(noise(F, 11.0, 6.0, 0.72), 0.5)))
            rough = calc("ADD", mul(sub(1.0, fac), add(roughness, around(eat, 0.2))), mul(fac, 0.9), True)
            metal = mul(sub(1.0, fac), b.inputs["Metallic"].default_value)
            height = mul(fac, add(0.5, mul(noise(F, 16.0, 6.0, 0.7), 0.9)))
        else:
            # noise: mottled, at two sizes.
            big = noise(F, 1.0, 6.0, 0.55)
            fine = noise(F, 6.5, 5.0, 0.65)
            both = add(mul(big, 0.72), mul(fine, 0.28))
            fac = step(both, 0.36, 0.64)
            rough = calc("ADD", roughness, around(fine, 0.1), True)
            height = both
        paint = None
        if fac is not None:
            mx = node("ShaderNodeMixRGB")
            mx.inputs[1].default_value = colour
            mx.inputs[2].default_value = colour2
            join(fac, mx.inputs[0])
            paint = mx.outputs["Color"]
        if tint is not None and paint is not None:
            hs = node("ShaderNodeHueSaturation")
            nt.links.new(paint, hs.inputs["Color"])
            join(tint, hs.inputs["Value"])
            paint = hs.outputs["Color"]
        bp = None
        if bump > 0 and height is not None:
            bp = node("ShaderNodeBump")
            give(bp, "Strength", min(1.0, 0.55 + bump * 0.6))
            give(bp, "Distance", relief)
            join(height, bp.inputs["Height"])
        # Joined to the surface last, so a build that fails half way has joined nothing.
        if paint is not None:
            nt.links.new(paint, b.inputs["Base Color"])
        if not is_num(rough):
            nt.links.new(rough, b.inputs["Roughness"])
        if metal is not None:
            nt.links.new(metal, b.inputs["Metallic"])
        if bp is not None:
            nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
        m["cin_scale"] = [scale, scale, scale]
        m["cin_pat"] = kind
    except Exception as e:
        for x in made:
            nt.nodes.remove(x)
        print("cinema: no pattern on", m.name, "(", e, ")")
`;

/**
 * How deep each pattern's relief really is. `of` is a share of one repeat (a brick's joint is as deep as the brick is big), `m` is
 * metres (the pores of wood are the size they are however wide the board). At the relief a kind has by default; `bump` scales it.
 */
const RELIEF: Record<PatternKind, { of?: number; m?: number }> = {
  noise: { of: 0.05 }, wood: { m: 0.0006 }, planks: { m: 0.0022 }, marble: { m: 0.0002 }, brick: { of: 0.035 }, tiles: { of: 0.012 }, checker: { of: 0.01 },
  weave: { of: 0.3 }, carbon: { of: 0.05 }, brushed: { m: 0.00012 }, scratched: { m: 0.00012 }, leather: { of: 0.12 }, skin: { of: 0.1 }, terrazzo: { m: 0.0001 },
  ground: { m: 0.12 }, water: { m: 0.012 }, rock: { of: 0.14 }, concrete: { m: 0.0016 }, rust: { m: 0.0016 },
};

/** The pattern of a material as the dictionary pattern() is called with, or nothing. */
function patternArg(m: Material): string {
  const p = m.pattern;
  if (!p) return "None";
  const r = RELIEF[p.kind];
  const usual = PATTERN_BUMP[p.kind] || 0.3;
  const depth = (r.m ?? (r.of ?? 0.05) / p.scale) * ((p.bump ?? usual) / usual);
  return `{"kind": ${py(p.kind)}, "scale": ${n(p.scale)}, "colour": ${rgb(m.colour)}, "colour2": ${rgb(p.colour2 ?? shade(m.colour, PATTERN_SHADE[p.kind]))}, "bump": ${n(p.bump ?? 0)}, "relief": ${n(Math.min(0.5, depth))}}`;
}

/** What mat() is called with after the name: only what the material has, so a plain one reads as a plain one. */
export function materialArgs(m: Material): string {
  const args = [
    rgb(m.colour), n(m.metallic), n(m.roughness),
    m.emission ? rgb(m.emission.colour) : "(0.0, 0.0, 0.0, 1.0)", m.emission ? n(m.emission.strength) : "0",
    m.glass ? n(m.glass.ior) : "1.45", m.glass ? "1.0" : "0", n(m.translucency ?? 0),
  ];
  if (m.pattern) args.push(patternArg(m));
  if (m.coat) args.push(`coat=${n(m.coat)}`);
  if (m.flakes) args.push(`flakes=${n(m.flakes)}`);
  if (m.sheen) args.push(`sheen=${n(m.sheen)}`);
  if (m.soft) args.push(`soft=(${n(m.soft.depth)}, ${rgb(m.soft.colour)})`);
  return args.join(", ");
}
