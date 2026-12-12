"""
The antennas' own sheets, one for every colour: each antenna alone at every angle (head3d.py's antL and antR passes), and the
cut, the page's white over where the head's sheets have their antennas outside the head (the antennas, a little wider, less the
head itself: the head pass). Laid out as sheets.py lays the head's. Written as <dest>/antenna-l.webp, antenna-r.webp, cut.webp.

  python3 antenna_sheets.py <antL dir> <antR dir> <head dir> <dest> [frame px = 136] [quality = 80]
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

ant_l, ant_r, head, dest = sys.argv[1:5]
F = int(sys.argv[5]) if len(sys.argv) > 5 else 136
QUALITY = int(sys.argv[6]) if len(sys.argv) > 6 else 80
YAWS, PITCHES, COLS = 36, 7, 18
HALVES = (YAWS + COLS - 1) // COLS
os.makedirs(dest, exist_ok=True)
sheets = {k: Image.new("RGBA", (COLS * F, HALVES * PITCHES * F), (0, 0, 0, 0)) for k in ("antenna-l", "antenna-r", "cut")}
for i in range(YAWS * PITCHES):
    j, p = divmod(i, PITCHES); at = ((j % COLS) * F, ((j // COLS) * PITCHES + p) * F)
    l = Image.open(os.path.join(ant_l, "%04d.png" % i)).convert("RGBA"); r = Image.open(os.path.join(ant_r, "%04d.png" % i)).convert("RGBA")
    h = np.asarray(Image.open(os.path.join(head, "%04d.png" % i)).convert("RGBA"))[..., 3].astype(np.float64) / 255
    both = np.maximum(np.asarray(l)[..., 3], np.asarray(r)[..., 3])
    wide = np.asarray(Image.fromarray(both).filter(ImageFilter.MaxFilter(9))).astype(np.float64) / 255   # ~1.5 px at the frame's size
    cut = (wide * (1 - h) * 255).astype(np.uint8)
    white = np.full_like(cut, 255)
    sheets["cut"].paste(Image.fromarray(np.dstack([white, white, white, cut]), "RGBA").resize((F, F), Image.LANCZOS), at)
    sheets["antenna-l"].paste(l.resize((F, F), Image.LANCZOS), at)
    sheets["antenna-r"].paste(r.resize((F, F), Image.LANCZOS), at)
for k, im in sheets.items():
    out = os.path.join(dest, k + ".webp")
    im.save(out, "WEBP", quality=QUALITY, method=6, alpha_quality=90)
    print(k, im.size, os.path.getsize(out) // 1024, "KB")
