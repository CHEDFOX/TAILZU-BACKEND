/**
 * THE COMPOSITOR: the finishing of a picture. The story is in docs/cinema-3d.md, section 4e.
 *
 *   finishPy(scene, o)   bloom, a colour balance, a vignette and grain, each its own optional part; and the passes
 *
 * It is built after the exposure is known, because a bloom has to start at the same place on the picture whatever the exposure
 * did: the compositor works on scene-linear light before the view transform, so its threshold is the display's threshold divided
 * by the exposure's gain. It works in `--background`, for stills and for clips (the compositor runs for each frame of an
 * animation, and the output is whatever the render's file format is).
 *
 * EACH PART IS ITS OWN TRY. A part builds its nodes into a list, joins them to the chain last, and on any failure takes its nodes
 * back out and prints `cinema: no <part> (<why>)`: a build that lacks a node loses that effect and nothing else. If the whole
 * compositor cannot be started it is turned off and the render goes ahead without it.
 *
 * THE PASSES (`passes: true`, a real still only) are written to `passes.exr`, a multilayer EXR beside the picture: the combined
 * light (before any of the finishing, so a compositor can start from the render), depth, the normal, and the object matte
 * (cryptomatte) to isolate any object. The File Output node numbers its file with the frame, so the script renames it after.
 *
 * Nothing here reads the environment, a store or a model.
 */
import { looksOf } from "./lookbook.js";
import { n } from "./script.js";
import type { Scene, Tint } from "./types.js";

export interface FinishOpts {
  /** A preview shows the bloom, the grade and the vignette, but no grain: it is a look at the picture, not the picture. */
  preview: boolean;
  /** Write passes.exr too (a real still only). */
  passes: boolean;
}

/** Lift (shadows), gamma and gain (highlights) for each colour balance: three numbers each, as red, green, blue. */
const GRADES: Record<Exclude<Tint, "neutral" | "mono">, { lift: number[]; gamma: number[]; gain: number[] }> = {
  warm: { lift: [1.02, 1.0, 0.97], gamma: [1.0, 1.0, 1.0], gain: [1.08, 1.0, 0.88] },
  cool: { lift: [0.98, 0.99, 1.03], gamma: [1.0, 1.0, 1.0], gain: [0.95, 0.99, 1.06] },
  "teal-orange": { lift: [0.88, 1.0, 1.08], gamma: [1.0, 1.0, 1.0], gain: [1.14, 1.0, 0.82] },
};

const row = (v: number[]): string => `(${v.map(n).join(", ")})`;

/** Whether this scene has anything for the compositor to do. */
export function finishes(scene: Scene, o: FinishOpts): boolean {
  const lk = looksOf(scene);
  return lk.bloom > 0 || lk.vignette > 0 || (lk.grain > 0 && !o.preview) || lk.tint !== "neutral" || o.passes;
}

export function finishPy(scene: Scene, o: FinishOpts): string {
  const lk = looksOf(scene);
  const grain = o.preview ? 0 : lk.grain;
  if (!finishes(scene, o)) return "";
  const L: string[] = [
    "",
    "# ---- the finishing: bloom, colour balance, vignette, grain, and the passes, each its own try",
    `CIN_TAKEN = []`,
    `def cin_finish():`,
    `    S.use_nodes = True`,
    `    nt = S.node_tree`,
    `    nt.nodes.clear()`,
  ];
  if (o.passes) {
    L.push(
      `    for _a in ("use_pass_z", "use_pass_normal", "use_pass_cryptomatte_object"):`,
      `        try: setattr(S.view_layers[0], _a, True)`,
      `        except Exception as e: print("cinema: no pass", _a, "(", e, ")")`,
      `    try: S.view_layers[0].pass_cryptomatte_depth = 6`,
      `    except Exception: pass`,
    );
  }
  L.push(
    `    rl = nt.nodes.new("CompositorNodeRLayers")`,
    `    comp = nt.nodes.new("CompositorNodeComposite")`,
    `    cur = [rl.outputs["Image"]]`,
    `    def part(name, build):`,
    `        made = []`,
    `        try:`,
    `            cur[0] = build(made, cur[0])`,
    `        except Exception as e:`,
    `            for x in made:`,
    `                try: nt.nodes.remove(x)`,
    `                except Exception: pass`,
    `            print("cinema: no", name, "(", e, ")")`,
    `    def node(made, kind):`,
    `        x = nt.nodes.new(kind)`,
    `        made.append(x)`,
    `        return x`,
  );
  if (o.passes) {
    L.push(
      `    def passes(made, src):`,
      `        fo = node(made, "CompositorNodeOutputFile")`,
      `        fo.base_path = os.path.join(OUT, "passes_")`,
      `        fo.format.file_format = "OPEN_EXR_MULTILAYER"`,
      `        fo.format.color_depth = "16"`,
      `        fo.layer_slots.clear()`,
      `        for want, have in (("Combined", "Image"), ("Depth", "Depth"), ("Normal", "Normal"), ("CryptoObject00", "CryptoObject00"), ("CryptoObject01", "CryptoObject01"), ("CryptoObject02", "CryptoObject02")):`,
      `            if have in rl.outputs:`,
      `                fo.layer_slots.new(want)`,
      `                nt.links.new(rl.outputs[have], fo.inputs[want])`,
      `        CIN_TAKEN.append(fo)`,
      `        return src`,
      `    part("passes", passes)`,
    );
  }
  if (lk.bloom > 0) {
    // Fog glow: the bright parts bleed. The threshold is where the DISPLAY would start to look bright, taken back through the exposure.
    // From 4.4 the node takes its numbers on its inputs and the old ones do nothing.
    L.push(
      `    def bloom(made, src):`,
      `        g = node(made, "CompositorNodeGlare")`,
      `        bright = max(0.05, 0.4 * (2.0 ** -CIN_EXP))`,
      `        if "Threshold" in g.inputs:`,
      `            g.glare_type = "BLOOM"`,
      `            for k, v in (("Threshold", bright), ("Smoothness", 0.3), ("Size", 0.55), ("Strength", ${n(0.42 * lk.bloom)}), ("Saturation", 1.0)):`,
      `                if k in g.inputs: g.inputs[k].default_value = v`,
      `        else:`,
      `            g.glare_type = "FOG_GLOW"`,
      `            g.quality = "MEDIUM"`,
      `            g.size = 9`,
      `            g.threshold = bright`,
      `            g.mix = ${n(-0.9 + 0.85 * lk.bloom)}`,
      `        nt.links.new(src, g.inputs["Image"])`,
      `        return g.outputs["Image"]`,
      `    part("bloom", bloom)`,
    );
  }
  if (lk.tint === "mono") {
    L.push(
      `    def mono(made, src):`,
      `        h = node(made, "CompositorNodeHueSat")`,
      `        h.inputs["Saturation"].default_value = 0.0`,
      `        nt.links.new(src, h.inputs["Image"])`,
      `        return h.outputs["Image"]`,
      `    part("mono", mono)`,
    );
  } else if (lk.tint !== "neutral") {
    const g = GRADES[lk.tint];
    L.push(
      `    def grade(made, src):`,
      `        c = node(made, "CompositorNodeColorBalance")`,
      `        c.correction_method = "LIFT_GAMMA_GAIN"`,
      `        want = {"Lift": ${row(g.lift)}, "Gamma": ${row(g.gamma)}, "Gain": ${row(g.gain)}}`,
      `        onIn = [i for i in c.inputs if i.name in want and i.type == "RGBA"]`,
      `        for i in onIn: i.default_value = want[i.name] + (1.0,)`,
      `        if not onIn:`,
      `            c.lift, c.gamma, c.gain = want["Lift"], want["Gamma"], want["Gain"]`,
      `        nt.links.new(src, c.inputs["Image"])`,
      `        return c.outputs["Image"]`,
      `    part("tint", grade)`,
    );
  }
  if (lk.vignette > 0) {
    // A picture of the falloff, drawn here at the size of the frame, and multiplied in. At its own size, because the compositor fades a
    // stretched picture out at its border, which was a dark line round every frame; drawn rather than masked, because its ellipse mask and
    // blur do not agree between builds on where the middle is.
    L.push(
      `    def vignette(made, src):`,
      `        import numpy as np`,
      `        k = S.render.resolution_percentage / 100.0`,
      `        W, H = max(1, int(S.render.resolution_x * k)), max(1, int(S.render.resolution_y * k))`,
      `        x = (np.arange(W, dtype=np.float32) + 0.5) / W - 0.5`,
      `        y = (np.arange(H, dtype=np.float32) + 0.5) / H - 0.5`,
      `        r = np.sqrt(x[None, :] ** 2 + y[:, None] ** 2) / 0.7071`,
      `        t = np.clip((r - 0.35) / 0.65, 0.0, 1.0)`,
      `        v = 1.0 - ${n(0.85 * lk.vignette)} * t * t * (3.0 - 2.0 * t)`,
      `        px = np.ones((H, W, 4), dtype=np.float32)`,
      `        px[:, :, 0] = px[:, :, 1] = px[:, :, 2] = v`,
      `        img = bpy.data.images.new("cin_vignette", W, H, float_buffer=True)`,
      `        img.colorspace_settings.name = "Non-Color"`,
      `        img.pixels.foreach_set(px.ravel())`,
      `        i = node(made, "CompositorNodeImage")`,
      `        i.image = img`,
      `        mul = node(made, "CompositorNodeMixRGB")`,
      `        mul.blend_type = "MULTIPLY"`,
      `        mul.inputs[0].default_value = 1.0`,
      `        nt.links.new(src, mul.inputs[1])`,
      `        nt.links.new(i.outputs["Image"], mul.inputs[2])`,
      `        return mul.outputs["Image"]`,
      `    part("vignette", vignette)`,
    );
  }
  if (grain > 0) {
    // Noise added in light (a fraction of a stop at most), from a noise texture with one speckle per pixel.
    L.push(
      `    def grain(made, src):`,
      `        tex = bpy.data.textures.new("cin_grain", "NOISE")`,
      `        t = node(made, "CompositorNodeTexture")`,
      `        t.texture = tex`,
      `        t.inputs["Scale"].default_value = (${n(S_GRAIN)}, ${n(S_GRAIN)}, ${n(S_GRAIN)})`,
      `        mix = node(made, "CompositorNodeMixRGB")`,
      `        mix.blend_type = "OVERLAY"`,
      `        mix.inputs[0].default_value = ${n(0.35 * grain)}`,
      `        nt.links.new(src, mix.inputs[1])`,
      `        nt.links.new(t.outputs["Color"], mix.inputs[2])`,
      `        return mix.outputs["Image"]`,
      `    part("grain", grain)`,
    );
  }
  L.push(
    `    nt.links.new(cur[0], comp.inputs["Image"])`,
    `try:`,
    `    cin_finish()`,
    `except Exception as e:`,
    `    print("cinema: no finish (", e, ")")`,
    `    try: S.use_nodes = False`,
    `    except Exception: pass`,
  );
  return L.join("\n");
}

/** Texture-node scale for one speckle per pixel: the node's coordinates run -1 to 1 across the picture, so about half the width. */
const S_GRAIN = 640;

/** After the render: the File Output node numbered its file with the frame; make it passes.exr. */
export const PASSES_COLLECT_PY = [
  `try:`,
  `    import glob`,
  `    for _f in sorted(glob.glob(os.path.join(OUT, "passes_*.exr"))):`,
  `        os.replace(_f, os.path.join(OUT, "passes.exr"))`,
  `        break`,
  `except Exception as e:`,
  `    print("cinema: no passes (", e, ")")`,
].join("\n");
