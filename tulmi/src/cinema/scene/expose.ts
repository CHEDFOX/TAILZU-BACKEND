/**
 * AN EXPOSURE THAT CANNOT FAIL. The story is in docs/cinema-3d.md, section 4e.
 *
 *   viewPy(scene)     the view transform (AgX on 4.x, Filmic on 3.x, whichever this build has) and its look for the contrast asked
 *   exposurePy(...)   the exposure: a number the scene gave, or one the script measures
 *
 * A model guesses watts, and the commonest ways a frame is wrong are black, blown out and flat. So before the real frame the
 * script renders a tiny probe (96 pixels wide, four samples, no denoiser, no compositor) to a linear EXR, reads its brightness
 * centre-weighted (a bright wall at the edge cannot darken the subject) as the average of the logarithm of the luminance (a few
 * very bright pixels cannot either), and sets the view transform's exposure so that average lands on the mood's target. The
 * probe is of scene-linear light, which exposure does not change, so one probe is exactly enough; a second, with more samples,
 * is rendered only when the first asked for more than three and a half stops, where four samples of a nearly black frame are
 * noisy. The result is clamped to seven stops either way, and a frame the probe finds black stays as it is. And the brightest two per cent are never taken past 3, so a pool of light on a dark floor is not blown out to bring the average up.
 *
 * Every step is in a try, and a failure prints `cinema: no probe (<why>)` and leaves exposure at 0: it can never cost the frame.
 *
 * Nothing here reads the environment, a store or a model.
 */
import { looksOf } from "./lookbook.js";
import { n } from "./script.js";
import type { Contrast, Scene } from "./types.js";

/**
 * The looks each build has, best first. A name a build lacks is skipped, never an error. AgX's own "Punchy" is not the first for
 * `punchy`: it takes most of a stop out of the middle of the picture, which the exposure above has just put where the mood wants it.
 */
const LOOKS: Record<Contrast, string[]> = {
  soft: ["AgX - Low Contrast", "Medium Low Contrast", "Low Contrast"],
  medium: ["AgX - Medium High Contrast", "None"],
  punchy: ["AgX - High Contrast", "AgX - Punchy", "High Contrast", "Medium High Contrast"],
};

/** Stops either way that exposure may move, whatever the probe says. */
export const EXPOSURE_STOPS = 7;

/** The tone mapping: AgX where there is AgX, else Filmic, else Standard; and the look for `look.contrast`. */
export function viewPy(scene: Scene): string {
  const contrast = looksOf(scene).contrast;
  const names = LOOKS[contrast].map((s) => `"${s}"`).join(", ");
  return [
    `# Tone mapping: the best this build has, so a bright light rolls off to white instead of clipping.`,
    `for _vt in ("AgX", "Filmic", "Standard"):`,
    `    try:`,
    `        S.view_settings.view_transform = _vt`,
    `        break`,
    `    except Exception:`,
    `        continue`,
    `for _lk in (${names}, "None"):`,
    `    try:`,
    `        S.view_settings.look = _lk`,
    `        break`,
    `    except Exception:`,
    `        continue`,
  ].join("\n");
}

const PROBE_PY = `def cin_probe(samples, transparent):
    """Render a tiny picture of scene-linear light and say how bright it is: the centre-weighted average of the log of the
    luminance, and the level the brightest two per cent reach. None if there is no picture to read."""
    import tempfile, shutil, time
    t0 = time.perf_counter()
    d = tempfile.mkdtemp(prefix="cinprobe")
    R = S.render
    held = []
    def hold(o, a, v):
        try:
            held.append((o, a, getattr(o, a)))
            setattr(o, a, v)
        except Exception:
            pass
    ratio = R.resolution_y / max(R.resolution_x, 1)
    hold(R.image_settings, "color_depth", R.image_settings.color_depth)
    hold(R, "resolution_x", 96)
    hold(R, "resolution_y", max(16, int(round(96 * ratio))))
    hold(R, "resolution_percentage", 100)
    hold(R, "filepath", os.path.join(d, "p"))
    hold(R.image_settings, "file_format", "OPEN_EXR")
    hold(R.image_settings, "color_mode", "RGBA")
    hold(S, "use_nodes", False)
    hold(R, "use_motion_blur", False)
    if S.render.engine == "CYCLES":
        hold(S.cycles, "samples", samples)
        hold(S.cycles, "use_denoising", False)
        hold(S.cycles, "use_adaptive_sampling", False)
    else:
        hold(S.eevee, "taa_render_samples", samples)
    out = None
    try:
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(os.path.join(d, "p.exr"))
        W, H = img.size
        px = list(img.pixels)
        ws = 0.0
        acc = 0.0
        hist = []
        for y in range(H):
            for x in range(W):
                i = (y * W + x) * 4
                L = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
                if L != L:
                    continue
                L = min(max(L, 0.0), 16.0)
                dx = (x + 0.5) / W - 0.5
                dy = (y + 0.5) / H - 0.5
                w = math.exp(-(dx * dx + dy * dy) / (2 * 0.28 * 0.28))
                if transparent:
                    w *= px[i + 3]
                if w <= 0.0:
                    continue
                ws += w
                acc += w * math.log(L + 0.002)
                hist.append((L, w))
        bpy.data.images.remove(img)
        if ws > 0.0:
            hist.sort()
            run = 0.0
            top = hist[-1][0]
            for L, w in hist:
                run += w
                if run >= 0.98 * ws:
                    top = L
                    break
            out = (max(math.exp(acc / ws) - 0.002, 0.0), top)
    except Exception as e:
        print("cinema: no probe (", e, ")")
    for o, a, v in reversed(held):
        try:
            setattr(o, a, v)
        except Exception:
            pass
    shutil.rmtree(d, ignore_errors=True)
    print("cinema: probe of", samples, "samples took", round(time.perf_counter() - t0, 2), "s")
    return out

def cin_expose(target, transparent):
    """EV of exposure that put the probe's average on the target. One probe; a second with more samples only when the first
    asked for a lot, since four samples of a very dark frame are noisy."""
    # The air is not metered: a light meter reads the things in the picture, and the haze is laid over them afterwards.
    airs = [o for o in bpy.data.objects if o.name.startswith("haze") and not o.hide_render]
    for o in airs:
        o.hide_render = True
    try:
        m = cin_probe(4, transparent)
        if m is None:
            return 0.0
        e = math.log2(target / max(m[0], 1e-6))
        if abs(e) > 3.5:
            m2 = cin_probe(12, transparent)
            if m2 is not None:
                m = m2
                e = math.log2(target / max(m[0], 1e-6))
    finally:
        for o in airs:
            o.hide_render = False
    if m[1] < 1e-5:
        print("cinema: the picture is black; exposure left alone")
        return 0.0
    # the brightest two per cent never past 3 (a white surface lit as a key lights it is 1; past 3 it reads as blown out)
    e = min(e, math.log2(3.0 / max(m[1], 1e-6)))
    e = max(-${EXPOSURE_STOPS}.0, min(${EXPOSURE_STOPS}.0, e))
    print("cinema: exposure", round(e, 2), "EV (average", round(m[0], 4), "top", round(m[1], 3), "target", target, ")")
    return e
`;

/** Auto exposure, or the number the scene gave. `mid` is the frame to probe on (the middle of a move says more than its first). */
export function exposurePy(scene: Scene, mid: number | null): string {
  const lk = looksOf(scene);
  if (scene.look.exposure !== undefined) {
    return [`CIN_EXP = ${n(scene.look.exposure)}`, `S.view_settings.exposure = CIN_EXP`].join("\n");
  }
  const lines = [PROBE_PY, `CIN_EXP = 0.0`, `try:`];
  if (mid !== null) {
    lines.push(`    _held = S.frame_current`, `    S.frame_set(${Math.max(1, Math.round(mid))})`);
  }
  lines.push(`    CIN_EXP = cin_expose(${n(lk.target)}, ${scene.look.transparent ? "True" : "False"})`);
  if (mid !== null) lines.push(`    S.frame_set(_held)`);
  lines.push(`except Exception as e:`, `    print("cinema: no exposure (", e, ")")`, `S.view_settings.exposure = CIN_EXP`);
  return lines.join("\n");
}
