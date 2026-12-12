"""
Every colour's sheet of the head in 3D: each rendered angle (out/n, the glass grey; out/m, the glass's mask) given that colour's
glass (colour.py) and laid at its place, `cols` angles across, the two halves of the turn one under the other, `pitches` rows
each. Written as <dest>/<colour>.webp.

  python3 sheets.py <render dir> <grade.json> <dest> [frame px]
"""
import json, os, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colour import colourise

src, grade_file, dest = sys.argv[1], sys.argv[2], sys.argv[3]
F = int(sys.argv[4]) if len(sys.argv) > 4 else 160
YAWS, PITCHES, COLS = 36, 7, 18
HALVES = (YAWS + COLS - 1) // COLS
G = json.load(open(grade_file))
colours = {"red": "lit", **{k: k for k in G if k not in ("lit", "deep")}}
os.makedirs(dest, exist_ok=True)
frames = {}
for i in range(YAWS * PITCHES):
    frames[i] = (Image.open(os.path.join(src, "n", "%04d.png" % i)).convert("RGBA"), Image.open(os.path.join(src, "m", "%04d.png" % i)))
for name, key in colours.items():
    sheet = Image.new("RGBA", (COLS * F, HALVES * PITCHES * F), (0, 0, 0, 0))
    for i, (n, m) in frames.items():
        j, p = divmod(i, PITCHES)
        im = colourise(n, m, G[key]).resize((F, F), Image.LANCZOS)
        sheet.paste(im, ((j % COLS) * F, ((j // COLS) * PITCHES + p) * F))
    out = os.path.join(dest, name + ".webp")
    sheet.save(out, "WEBP", quality=86, method=6, alpha_quality=90)
    print(name, sheet.size, os.path.getsize(out) // 1024, "KB")
