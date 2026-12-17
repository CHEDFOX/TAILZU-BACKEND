/**
 * THE SIGN-IN CODE WITH XOBE'S GLASS IN IT: a clean code on white, its modules small soft squares, the middles of its three
 * corner squares in his visor's red, and in its middle his glass itself: the red visor as the brand draws it (shell/xobeGlass.ts,
 * the launch screen's glasses), with a quiet white margin round it that follows its shape. Level H (shell/qr.ts), so the code
 * reads with its middle given to the glass. Read back by two independent readers (jsQR, OpenCV) at the window's size and under
 * a phone camera's tilt and blur before it was chosen; tests/qr-face.test.ts keeps what made it readable.
 *
 * `path` is all of it in one colour, as the desktop draws it (src/app/linkSignIn.js: a white square, a #0a0a0a path): in one
 * colour the corner squares are solid and the glass a white gap. `layers` are colours drawn over it: the corner squares' red.
 * `art` are pictures drawn over those: the glass. A window draws what it knows of these and leaves the rest.
 * The corner squares stay square: rounded ones are not found by every reader.
 */
import type { Qr } from "./qr.js";
import { GLASS_ASPECT, GLASS_SVG } from "./xobeGlass.js";

export type QrFaceStyle = "glass";
/** A gradient for a layer, in the layer's own box (0 to 1 across and down): linear from (x1, y1) to (x2, y2), or radial. */
export interface QrGradient {
  kind: "linear" | "radial";
  x1?: number; y1?: number; x2?: number; y2?: number;   // linear
  cx?: number; cy?: number; r?: number;                  // radial
  stops: Array<{ at: number; color: string; opacity?: number }>;
}
/** One colour drawn over the one-colour code: a flat colour, or a gradient. */
export interface QrLayer { d: string; fill: string; opacity?: number; gradient?: QrGradient }
/** A picture drawn over the code, in the code's own units: an SVG as a data URL, stretched to its box. */
export interface QrArt { href: string; x: number; y: number; w: number; h: number }
export interface QrFaceResult { size: number; path: string; layers: QrLayer[]; art: QrArt[] }

/** The visor's red, as the brand's glass paints it, top to bottom (visor-icon/gen.mjs). */
const RED = [{ at: 0, color: "#7A212B" }, { at: 0.5, color: "#5C151D" }, { at: 1, color: "#6A1A22" }];

const f = (n: number) => Math.round(n * 1000) / 1000;
/** A square, turning the way the hole in it does not. */
const square = (x: number, y: number, s: number, hole = false) =>
  hole ? `M${f(x)} ${f(y)}h${f(s)}v${f(s)}h${f(-s)}z` : `M${f(x)} ${f(y)}v${f(s)}h${f(s)}v${f(-s)}z`;
/** A small square with soft corners: one module. */
function soft(x: number, y: number, s: number, r: number): string {
  return `M${f(x + r)} ${f(y)}h${f(s - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}v${f(s - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}`
    + `h${f(-(s - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}v${f(-(s - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}z`;
}

/** How wide the glass is, as a share of the code. */
const GLASS_WIDE = 0.4;
/** The white kept round the glass, in modules. */
const GLASS_ROOM = 0.9;

/** The code with Xobe's glass in it. `quiet`: the white margin round the code, in modules (4 is the standard's). */
export function qrFace(q: Qr, _style: QrFaceStyle = "glass", quiet = 4): QrFaceResult {
  const n = q.size, size = n + 2 * quiet;
  // The glass, in the middle. Its outline is the brand's: a box with small corners on top and his big round ones below
  // (34 and 190 in the art's 1041 across).
  const gw = n * GLASS_WIDE, gh = gw / GLASS_ASPECT, gx = quiet + (n - gw) / 2, gy = quiet + (n - gh) / 2;
  const k = gw / 1041, cx = gx + gw / 2, cy = gy + gh / 2;
  const away = (px: number, py: number) => {
    const r = (py < cy ? 34 : 190) * k, dx = Math.max(Math.abs(px - cx) - (gw / 2 - r), 0), dy = Math.max(Math.abs(py - cy) - (gh / 2 - r), 0);
    return Math.hypot(dx, dy) - r;
  };
  // A module goes when any part of it comes within the margin round the glass.
  const covered = (x: number, y: number) => {
    const mx = quiet + x, my = quiet + y;
    return away(Math.min(Math.max(cx, mx), mx + 1), Math.min(Math.max(cy, my), my + 1)) < GLASS_ROOM;
  };
  const corners: Array<[number, number]> = [[0, 0], [n - 7, 0], [0, n - 7]];
  const inCorner = (x: number, y: number) => corners.some(([x0, y0]) => x >= x0 && x < x0 + 7 && y >= y0 && y < y0 + 7);

  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!q.modules[y]![x] || inCorner(x, y) || covered(x, y)) continue;
      d += soft(quiet + x + 0.06, quiet + y + 0.06, 0.88, 0.22);
    }
  }
  // The corner squares, square: a ring, and its middle (solid here, red over it).
  for (const [x, y] of corners) d += square(quiet + x, quiet + y, 7) + square(quiet + x + 1, quiet + y + 1, 5, true) + square(quiet + x + 2, quiet + y + 2, 3);

  return {
    size, path: d,
    // One layer each, so each red runs down its own square.
    layers: corners.map(([x, y]) => ({ d: square(quiet + x + 2, quiet + y + 2, 3), fill: "#5C151D", gradient: { kind: "linear" as const, x1: 0, y1: 0, x2: 0, y2: 1, stops: RED } })),
    art: [{ href: `data:image/svg+xml;base64,${Buffer.from(GLASS_SVG).toString("base64")}`, x: f(gx), y: f(gy), w: f(gw), h: f(gh) }],
  };
}
