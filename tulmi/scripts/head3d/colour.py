"""Lay a bot's glasses colour on a neutral render: the glass's lightness read through that colour's stops (the art's grade)."""
import json
import numpy as np
from PIL import Image

def hexrgb(h):
    h = h.lstrip("#")
    # The art's tint can carry a red past ff ("100D6C7": 0x100, d6, c7): read the red as what is left of the last four, clamped.
    r, g, b = int(h[:-4], 16), int(h[-4:-2], 16), int(h[-2:], 16)
    return np.array([min(255, r), g, b], dtype=float) / 255

def to_lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def to_srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, None), 1 / 2.4) - 0.055)

def stops(g):
    # lightness of the grey glass (0..1, sRGB) -> the colour the art gives that part of the glass
    return [
        (0.00, np.zeros(3)),
        (0.25, hexrgb(g["red"][2]) * 0.6),
        (0.40, hexrgb(g["red"][2])),
        (0.55, hexrgb(g["red"][1])),
        (0.66, hexrgb(g["red"][0])),
        (0.76, hexrgb(g["glow"][0])),
        (0.93, hexrgb(g["lip"])),
        (1.00, hexrgb(g["tint"])),
    ]

def colourise(neutral: Image.Image, mask: Image.Image, g: dict) -> Image.Image:
    n = np.asarray(neutral.convert("RGBA"), dtype=float) / 255
    m = np.asarray(mask.convert("L"), dtype=float)[..., None] / 255
    lum = n[..., :3] @ np.array([0.2126, 0.7152, 0.0722])
    st = stops(g)
    xs = np.array([s[0] for s in st])
    cols = np.stack([s[1] for s in st])
    out = np.stack([np.interp(lum, xs, cols[:, k]) for k in range(3)], -1)
    rgb = n[..., :3] * (1 - m) + out * m
    return Image.fromarray(np.clip(np.concatenate([rgb, n[..., 3:]], -1) * 255 + 0.5, 0, 255).astype(np.uint8), "RGBA")
