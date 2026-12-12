"""
THE ANTENNAS AS THEIR OWN PICTURES, so the server can move them (modeHead.ts `livelyAntennas`) on the face the app already draws.

  python3 antennas.py <head3d/geo.json> <tulmi/faces> [size px = 256]

From the art's own outline (geo.json, dumped from TAILZU-FRONTEND tools/media/brand/visor-icon/gen.mjs), on the face's square:
  antenna-l.png, antenna-r.png  each antenna (stalk, knob, and its foot down into the head), in a square centred on the point it
                                bends from, so turning the picture about its middle bends the antenna about its foot
  antenna-cut.png               the page's white over where the face picture has its antennas, outside the head: what lets the
                                moving ones leave their place without leaving a copy behind
Prints the numbers modeHead.ts's ANTENNA holds (fractions of the face's square); change them there if this changes.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

geo = json.load(open(sys.argv[1])); out = sys.argv[2]; S = int(sys.argv[3]) if len(sys.argv) > 3 else 256
SQ_L, SQ_T, SQ_W = 1000.5 - 1036.9 / 1.07589, 1102 - 1325.6 / 1.07589, 2073.7 / 1.07589
SS = 8                                                  # drawn this many times larger, then brought down: smooth edges
def fr(p): return ((p[0] - SQ_L) / SQ_W, (p[1] - SQ_T) / SQ_W)

def draw(shapes, size):
    im = Image.new("L", (size * SS, size * SS), 0); d = ImageDraw.Draw(im)
    for kind, v in shapes:
        if kind == "poly": d.polygon([(x * size * SS, y * size * SS) for x, y in v], fill=255)
        else:
            (cx, cy), r = v; d.ellipse([(cx - r) * size * SS, (cy - r) * size * SS, (cx + r) * size * SS, (cy + r) * size * SS], fill=255)
    return np.asarray(im.resize((size, size), Image.LANCZOS)).astype(np.float64) / 255

def ant_shapes(side):
    a = geo["ant" + side]; k = geo["KNOBS"][side]
    return [("poly", [fr(p) for p in a]), ("circle", (fr(k["c"]), k["r"] / SQ_W))]

numbers = {}
whole = {s: draw(ant_shapes(s), S) for s in "LR"}
body = draw([("poly", [fr(p) for p in geo["body"]])], S)
for s in "LR":
    a = geo["ant" + s]
    foot = fr(((a[0][0] + a[-1][0]) / 2, (a[0][1] + a[-1][1]) / 2))          # the outline is closed across its foot
    pts = np.array([fr(p) for p in a] + [fr(geo["KNOBS"][s]["c"])])
    R = float(np.max(np.hypot(pts[:, 0] - foot[0], pts[:, 1] - foot[1]))) + geo["KNOBS"][s]["r"] / SQ_W + 0.01
    side_px = int(round(2 * R * S))
    shapes = [(kind, [((x - foot[0] + R) / (2 * R), (y - foot[1] + R) / (2 * R)) for x, y in v]) if kind == "poly"
              else (kind, (((v[0][0] - foot[0] + R) / (2 * R), (v[0][1] - foot[1] + R) / (2 * R)), v[1] / (2 * R))) for kind, v in ant_shapes(s)]
    al = draw(shapes, side_px)
    Image.fromarray(np.dstack([np.zeros_like(al), np.zeros_like(al), np.zeros_like(al), al * 255]).astype(np.uint8), "RGBA").save(os.path.join(out, "antenna-%s.png" % s.lower()))
    numbers[s] = {"x": round(foot[0], 4), "y": round(foot[1], 4), "r": round(R, 4)}

# the cut: the antennas outside the head, a little wider than they are so no edge of them is left, never over the head itself
outside = np.maximum(whole["L"], whole["R"]) * (1 - body)
cut = np.asarray(Image.fromarray((outside * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))).astype(np.float64) / 255
cut = np.clip(cut * 1.0, 0, 1) * (1 - body)
w = np.full_like(cut, 255)
Image.fromarray(np.dstack([w, w, w, cut * 255]).astype(np.uint8), "RGBA").save(os.path.join(out, "antenna-cut.png"))
print(json.dumps(numbers))
