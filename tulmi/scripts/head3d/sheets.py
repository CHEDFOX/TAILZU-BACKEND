"""
Every colour's sheet of the head in 3D: each rendered angle (head3d.py's beauty and uv passes) with its glass painted from that
colour's own art (compose.py), laid at its place, `cols` angles across, the two halves of the turn one under the other,
`pitches` rows each. Written as <dest>/<colour>.webp.

  python3 sheets.py <beauty dir> <uv dir> <art dir> <dest> [frame px = 136] [quality = 80]

<art dir> holds <colour>.png for every colour (artpng.cjs renders them from the app's own header faces).
"""
import os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compose import read, paint, art_for

beauty, uv, art_dir, dest = sys.argv[1:5]
F = int(sys.argv[5]) if len(sys.argv) > 5 else 136
QUALITY = int(sys.argv[6]) if len(sys.argv) > 6 else 80
YAWS, PITCHES, COLS = 36, 7, 18
HALVES = (YAWS + COLS - 1) // COLS
os.makedirs(dest, exist_ok=True)
frames = {i: (read(os.path.join(beauty, "%04d.png" % i)), np.load(os.path.join(uv, "%04d.npy" % i)).astype(np.float64))
          for i in range(YAWS * PITCHES)}
side = frames[0][0].shape[0]
for name in sorted(f[:-4] for f in os.listdir(art_dir) if f.endswith(".png")):
    art = art_for(os.path.join(art_dir, name + ".png"), side)
    sheet = Image.new("RGBA", (COLS * F, HALVES * PITCHES * F), (0, 0, 0, 0))
    for i, (b, g) in frames.items():
        j, p = divmod(i, PITCHES)
        sheet.paste(paint(b, g, art).resize((F, F), Image.LANCZOS), ((j % COLS) * F, ((j // COLS) * PITCHES + p) * F))
    out = os.path.join(dest, name + ".webp")
    sheet.save(out, "WEBP", quality=QUALITY, method=6, alpha_quality=80)
    print(name, sheet.size, os.path.getsize(out) // 1024, "KB")
