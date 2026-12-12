"""
Paint the 3D head's glass with the art itself.

  python3 compose.py <beauty dir> <uv dir> <art png> <out dir> [frames: all | a,b,c]

For every frame: the uv pass says, for each pixel, how much of it is glass and where on the art's square that glass is; the
art (that colour's own picture, rendered from its SVG on the same square, see artpng.cjs) is looked up there, so the glass
shows the art's colours, glow, lip and streaks as the head turns. Everything that is not glass is the beauty pass, as lit.
Written as <out dir>/<i:04d>.png, 8-bit RGBA, at the render's size.
"""
import os, sys
import numpy as np
from PIL import Image


def read(p):
    return np.asarray(Image.open(p).convert("RGBA")).astype(np.float64) / 255

def bilinear(img, u, v):
    h, w = img.shape[:2]
    x = np.clip(u * w - 0.5, 0, w - 1.001); y = np.clip(v * h - 0.5, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy)
            + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)

def paint(beauty, uv, art_rgb):
    """One frame: the beauty pass (8-bit RGBA, 0..1) with its glass painted from the art (premultiplied RGB, 0..1) where the
    uv pass (float RGBA) puts it. Returns 8-bit RGBA."""
    b, g = beauty, uv
    glass = np.clip(g[..., 2], 0, 1) * g[..., 3]          # how much of each pixel is glass
    safe = np.maximum(g[..., 2], 1e-6)
    col = bilinear(art_rgb, g[..., 0] / safe, g[..., 1] / safe)
    ba = b[..., 3]; brgb = b[..., :3] * ba[..., None]
    rgb = brgb * (1 - glass[..., None]) + col * glass[..., None]
    a = np.clip(np.maximum(ba, glass), 0, 1)
    out = np.dstack([rgb / np.maximum(a, 1e-6)[..., None], a])
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")

def art_for(path, side):
    """The art at twice the frame's size (fine enough to sample, smooth enough not to sparkle), premultiplied."""
    art = np.asarray(Image.open(path).convert("RGBA").resize((side * 2, side * 2), Image.LANCZOS)).astype(np.float64) / 255
    return art[..., :3] * art[..., 3:4]

if __name__ == "__main__":
    BEAUTY, UV, ART, OUT = sys.argv[1:5]
    WHICH = sys.argv[5] if len(sys.argv) > 5 else "all"
    frames = sorted(int(f[:4]) for f in os.listdir(BEAUTY) if f.endswith(".png")) if WHICH == "all" else [int(v) for v in WHICH.split(",")]
    os.makedirs(OUT, exist_ok=True)
    art = None
    for i in frames:
        b = read(os.path.join(BEAUTY, "%04d.png" % i)); g = np.load(os.path.join(UV, "%04d.npy" % i)).astype(np.float64)
        if art is None: art = art_for(ART, b.shape[0])
        paint(b, g, art).save(os.path.join(OUT, "%04d.png" % i))
