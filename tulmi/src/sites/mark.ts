/**
 * A SITE'S OWN MARK, DRAWN, for a site with no logo to show (docs/sites.md "Logos"): its letter on its colour, as a rounded
 * tile like the logos beside it — so every site in Connected apps, on the settings card and in the search has a face of its
 * own, and none is a grey link.
 *
 *   markLetter(host)          the letter: the site's name as the catalog says it, else the first letter of its own name
 *   markColor(host, theme?)   the colour: the site's own (the theme-color its page declares, read by icon.ts), else one of a
 *                             set of colours picked by its name, so the same site is the same colour on every screen
 *   drawMark(letter, color)   the tile, as PNG bytes
 *
 * NO FONT ENGINE AND NO BROWSER AT RUN TIME. The letters were drawn once, in the app's own face (Geist SemiBold), by
 * scripts/make-letter-marks.ts, into icons/letters.bin: each letter's coverage, byte a pixel. A mark is that coverage laid
 * over a rounded square of the colour, in white (or near-black on a light colour), and written as a PNG (icon.ts encodePng).
 * Drawn tiles are kept, a few hundred at most, by letter and colour: the same "M" on the same red is drawn once.
 *
 * NOTHING HERE IS ANYBODY'S LOGO. A letter on a colour is how any list shows a name it has no picture for; it cannot be
 * mistaken for a company's mark the way a fetched or invented logo could.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { catalogFor } from "./catalog.js";
import { siteOf } from "./gate.js";
import { encodePng } from "./icon.js";

/** Colours a site with none of its own is given, by its name: each one deep enough for a white letter. */
export const MARK_COLORS = ["#E5484D", "#F76B15", "#D6409F", "#8E4EC6", "#5B5BD6", "#0090FF", "#0D74CE", "#12A594", "#30A46C", "#AD7F58", "#E54666", "#3E63DD"] as const;

const TILE = 96;
const RADIUS = Math.round(TILE * 0.22);
const MOST_KEPT = 300;

type Letters = { size: number; chars: string; masks: Buffer };
let letters: Letters | null | undefined;

/** The letters file, read once; null when this image has none (then there is no mark, and the screen draws its own). */
function lettersOf(): Letters | null {
  if (letters !== undefined) return letters;
  try {
    const dir = process.env.ICONS_DIR || path.join(process.cwd(), "icons");
    const raw = inflateSync(fs.readFileSync(path.join(dir, "letters.bin")));
    if (raw.toString("ascii", 0, 4) !== "X0LM") throw new Error("not a letters file");
    const size = raw.readUInt16BE(4), n = raw.readUInt8(6);
    const chars = raw.toString("ascii", 7, 7 + n);
    const masks = raw.subarray(7 + n);
    if (size !== TILE || masks.length !== n * size * size) throw new Error("letters file is the wrong size");
    letters = { size, chars, masks };
  } catch {
    letters = null;
  }
  return letters;
}

/** Whether marks can be drawn here at all. */
export const canDrawMarks = (): boolean => lettersOf() !== null;

/** The site's own name, as far as its address says: "myntra.com" → "myntra", "shop.example.co.in" → "example". */
function nameOf(host: string): string {
  const site = siteOf(host) || host;
  const named = catalogFor(site)?.name;
  if (named) return named;
  const parts = site.split(".");
  // The label before the suffix: a two-part suffix ("co.in", "com.au") counts as one.
  const two = parts.length >= 3 && /^(?:co|com|net|org|gov|ac|edu)$/.test(parts[parts.length - 2]!);
  return parts[Math.max(0, parts.length - (two ? 3 : 2))] ?? site;
}

/** The letter on the mark: the first letter or digit of the site's name, upper case. "#" when there is none to draw. */
export function markLetter(host: string): string {
  const name = nameOf(String(host ?? "").toLowerCase()).replace(/^xn--/, "");
  const ch = (name.match(/[a-z0-9]/i)?.[0] ?? "").toUpperCase();
  return lettersOf()?.chars.includes(ch) && ch ? ch : "#";
}

const hex = (c: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const s = m[1]!.length === 3 ? m[1]!.split("").map((x) => x + x).join("") : m[1]!;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};

/** How light a colour looks, 0 (black) to 1 (white). */
const lightness = ([r, g, b]: [number, number, number]): number => {
  const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

/**
 * The mark's colour: the site's own theme colour when it declared one that is a colour at all (not a white page's white, not
 * a grey), else one of MARK_COLORS, the same one every time for the same site.
 */
export function markColor(host: string, theme?: string): string {
  const own = theme ? hex(theme) : null;
  if (own) {
    const l = lightness(own), spread = Math.max(...own) - Math.min(...own);
    // A near-white or a plain grey is a page's background, not a brand's colour; a near-black is kept (it is a brand's).
    if (l < 0.8 && (spread > 24 || l < 0.03)) return `#${own.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }
  const n = createHash("sha256").update(siteOf(host) || host).digest().readUInt32BE(0);
  return MARK_COLORS[n % MARK_COLORS.length]!;
}

const kept = new Map<string, Buffer>();

/** The tile: the colour as a rounded square, the letter on it. Null when this image has no letters file. */
export function drawMark(letter: string, color: string): Buffer | null {
  const L = lettersOf();
  const rgb = hex(color);
  if (!L || !rgb) return null;
  const key = `${letter}${color}`;
  const had = kept.get(key);
  if (had) return had;
  const i = L.chars.indexOf(letter);
  const mask = i >= 0 ? L.masks.subarray(i * TILE * TILE, (i + 1) * TILE * TILE) : null;
  // White on a deep colour; near-black on a light one, so the letter can always be read.
  const ink: [number, number, number] = lightness(rgb) > 0.45 ? [17, 17, 17] : [255, 255, 255];
  const px = Buffer.alloc(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      // The rounded square's own coverage at this pixel: 1 inside, 0 outside, a soft pixel on the curve.
      const cx = x + 0.5, cy = y + 0.5;
      const dx = Math.max(RADIUS - cx, cx - (TILE - RADIUS), 0), dy = Math.max(RADIUS - cy, cy - (TILE - RADIUS), 0);
      const tile = Math.max(0, Math.min(1, RADIUS + 0.5 - Math.hypot(dx, dy)));
      if (!tile) continue;
      const a = mask ? mask[y * TILE + x]! / 255 : 0;
      const o = (y * TILE + x) * 4;
      px[o] = Math.round(rgb[0] + (ink[0] - rgb[0]) * a);
      px[o + 1] = Math.round(rgb[1] + (ink[1] - rgb[1]) * a);
      px[o + 2] = Math.round(rgb[2] + (ink[2] - rgb[2]) * a);
      px[o + 3] = Math.round(255 * tile);
    }
  }
  const png = encodePng(TILE, TILE, px);
  kept.set(key, png);
  while (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return png;
}
