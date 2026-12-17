/**
 * A QR CODE WITH XOBE IN IT: the sign-in code drawn with our bot's face, the one on the app icon and at the top of Xobe's chat
 * (the phone's assets/launch/face.png): a round black head, two antennas (a short one and a long one curling out), little ears,
 * and a wide visor. Level H (shell/qr.ts), so the code still reads with the face drawn over part of it.
 *
 *   "classic"   the usual square code, with Xobe's face in a clear circle in its middle
 *   "face"      the code on Xobe's face, as the icon draws him: a glossy black dome, his wide red visor across it with
 *               its glare and fine edge, the code in a clean white window in the middle of the visor, his ears, and his
 *               thin antennas with their ball tips. The colour and gloss are layers; in one colour he is black and white.
 *
 * `path` is all of it in one colour, as the desktop draws it (src/app/linkSignIn.js: a white square, a #0a0a0a path), the
 * visor a white slot. `layers` are drawn over it by a window that knows them: the visor's red and its glare, as on the icon.
 * Every shape is a circle or a rectangle; a hole is the same shape turned the other way (the path is filled nonzero).
 */
import type { Qr } from "./qr.js";

export type QrFaceStyle = "classic" | "face";
/** A gradient for a layer, in the layer's own box (0 to 1 across and down): linear from (x1, y1) to (x2, y2), or radial. */
export interface QrGradient {
  kind: "linear" | "radial";
  x1?: number; y1?: number; x2?: number; y2?: number;   // linear
  cx?: number; cy?: number; r?: number;                  // radial
  stops: Array<{ at: number; color: string; opacity?: number }>;
}
/** One colour drawn over the one-colour code: a flat colour, or a gradient. */
export interface QrLayer { d: string; fill: string; opacity?: number; gradient?: QrGradient }
export interface QrFaceResult { size: number; path: string; layers: QrLayer[] }

/** The visor's colours, as on the icon. */
const VISOR = "#5e1720";
const GLARE = "#ffffff";

const f = (n: number) => Math.round(n * 1000) / 1000;
/** A circle; `hole` draws it the other way round, so it cuts out of what is under it. */
const circle = (cx: number, cy: number, r: number, hole = false) =>
  `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 ${hole ? 1 : 0} ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 ${hole ? 1 : 0} ${f(-2 * r)} 0z`;
/** A rectangle, turning the same way as a circle (so a hole in one is a hole in the other); `hole` the other way round. */
const rect = (x: number, y: number, w: number, h: number, hole = false) =>
  hole ? `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z` : `M${f(x)} ${f(y)}v${f(h)}h${f(w)}v${f(-h)}z`;

/** A rounded rectangle, turning as a circle does; `hole` the other way round. */
function roundRect(x: number, y: number, w: number, h: number, r: number, hole = false): string {
  const k = Math.min(r, w / 2, h / 2);
  if (hole) {
    return `M${f(x + k)} ${f(y)}h${f(w - 2 * k)}a${f(k)} ${f(k)} 0 0 1 ${f(k)} ${f(k)}v${f(h - 2 * k)}a${f(k)} ${f(k)} 0 0 1 ${f(-k)} ${f(k)}`
      + `h${f(-(w - 2 * k))}a${f(k)} ${f(k)} 0 0 1 ${f(-k)} ${f(-k)}v${f(-(h - 2 * k))}a${f(k)} ${f(k)} 0 0 1 ${f(k)} ${f(-k)}z`;
  }
  return `M${f(x + k)} ${f(y)}a${f(k)} ${f(k)} 0 0 0 ${f(-k)} ${f(k)}v${f(h - 2 * k)}a${f(k)} ${f(k)} 0 0 0 ${f(k)} ${f(k)}`
    + `h${f(w - 2 * k)}a${f(k)} ${f(k)} 0 0 0 ${f(k)} ${f(-k)}v${f(-(h - 2 * k))}a${f(k)} ${f(k)} 0 0 0 ${f(-k)} ${f(-k)}z`;
}

/** A thick curve, as a chain of dots along a quadratic from `a` through the pull of `c` to `b`, with a knob at its end. */
function wire(a: [number, number], c: [number, number], b: [number, number], width: number, knob: number): string {
  let d = "";
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]);
  const steps = Math.max(8, Math.ceil(L / (width * 0.35)));
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, v = 1 - u;
    d += circle(v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1], width / 2);
  }
  return d + circle(b[0], b[1], knob);
}



/** The visor's glare: two thin slanted streaks across its right half, as on the icon. */
function glare(x: number, y: number, w: number, h: number): string {
  const s = h * 0.55;   // how far a streak leans
  const one = (at: number, t: number) => `M${f(x + at * w)} ${f(y + h * 0.9)}l${f(s)} ${f(-h * 0.8)}h${f(t)}l${f(-s)} ${f(h * 0.8)}z`;
  return one(0.52, w * 0.035) + one(0.63, w * 0.07);
}


/** Xobe's head, in a circle of radius `room` round (cx, cy): the path, and the visor's box for its colour. */
function xobe(cx: number, cy: number, room: number): { d: string; visor: [number, number, number, number] } {
  const h = room * 0.6, hy = cy + room * 0.16;
  let d = circle(cx, hy, h);
  // Ears.
  d += roundRect(cx - h * 1.12, hy - h * 0.1, h * 0.26, h * 0.36, h * 0.06) + roundRect(cx + h * 0.86, hy - h * 0.1, h * 0.26, h * 0.36, h * 0.06);
  // The visor: a wide slot across the middle of his face.
  const vw = h * 1.5, vh = h * 0.5, vx = cx - vw / 2, vy = hy - h * 0.02;
  d += roundRect(vx, vy, vw, vh, h * 0.1, true);
  // The antennas: a short one on the left, a long one curling out to the right.
  const w = Math.max(0.35, h * 0.08);
  d += wire([cx - h * 0.42, hy - h * 0.86], [cx - h * 0.62, hy - h * 1.15], [cx - h * 0.5, hy - h * 1.42], w, w * 0.8);
  d += wire([cx + h * 0.36, hy - h * 0.88], [cx + h * 0.55, hy - h * 1.45], [cx + h * 0.95, hy - h * 1.48], w, w * 0.8);
  return { d, visor: [vx, vy, vw, vh] };
}

export interface QrFaceTune { gap?: number; dot?: number; rim?: number; plateRound?: number; ring?: number; visorWide?: number }

/** The code with Xobe in it. `quiet`: the white margin round the code, in modules (4 is the standard's). */
export function qrFace(q: Qr, style: QrFaceStyle, quiet = 4, tune: QrFaceTune = {}): QrFaceResult {
  const n = q.size;
  if (style === "classic") {
    // The usual square modules, with a clear circle in the middle for his face.
    const c = n / 2, room = n * 0.2;
    let d = "";
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!q.modules[y]![x]) continue;
        if (Math.hypot(x + 0.5 - c, y + 0.5 - c) < room + 0.6) continue;
        d += rect(x + quiet, y + quiet, 1, 1);
      }
    }
    const face = xobe(c + quiet, c + quiet, room);
    const [vx, vy, vw, vh] = face.visor;
    return {
      size: n + 2 * quiet, path: d + face.d,
      layers: [{ d: roundRect(vx, vy, vw, vh, vh * 0.2), fill: VISOR }, { d: glare(vx, vy, vw, vh), fill: GLARE, opacity: 0.55 }],
    };
  }

  // THE CODE ON HIS FACE, AS THE ICON DRAWS HIM. A glossy black dome; across it his wide visor, deep red, its glass darker at
  // the top, a fine light edge and two slanted streaks of glare; the code in a clean white window in the middle of the visor,
  // with the white a reader needs round it (m modules); his ears at his sides; his antennas, thin, with glossy ball tips.
  // In one colour (an app that cannot draw colour) the visor is the black of his head and the window its white.
  const m = tune.gap ?? 4, plate = n + 2 * m, k = tune.plateRound ?? 2.6;
  const sx = plate * (tune.visorWide ?? 0.12), sy = tune.ring ?? 2.2;
  const vw = plate + 2 * sx, vh = plate + 2 * sy, kv = Math.min(vh * 0.16, k + sy + 1.5);
  const corner = Math.hypot(vw / 2, vh / 2) - kv * (Math.SQRT2 - 1);
  const R = corner + (tune.rim ?? 2.5);
  const antenna = R * 0.6;
  const earW = R * 0.12;
  const side = Math.ceil(2 * R + 2 * earW + 3);
  const cx = side / 2, cy = antenna + R + 1.5;
  const size = Math.ceil(Math.max(side, cy + R + 2.5));
  const ox = cx - n / 2, oy = cy - n / 2;
  const px = cx - plate / 2, py = cy - plate / 2, vx = cx - vw / 2, vy = cy - vh / 2;
  // His head, and the window cut out of it.
  let d = circle(cx, cy, R) + roundRect(px, py, plate, plate, k, true);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!q.modules[y]![x]) continue;
      d += rect(ox + x, oy + y, 1, 1);
    }
  }
  // His ears, at his sides, level with the visor.
  const eh = R * 0.3;
  d += roundRect(cx - R - earW * 0.7, cy - eh / 2, earW, eh, earW * 0.4) + roundRect(cx + R - earW * 0.3, cy - eh / 2, earW, eh, earW * 0.4);
  // His antennas: a short one on the left with its ball, a long one curling out to the right with its.
  const top = cy - R, w = Math.max(0.8, R * 0.035), ball = w * 1.5;
  const leftTip: [number, number] = [cx - R * 0.5, top - antenna * 0.66], rightTip: [number, number] = [cx + R * 0.95, top - antenna * 0.86];
  d += wire([cx - R * 0.4, top + R * 0.1], [cx - R * 0.6, top - antenna * 0.35], leftTip, w, ball);
  d += wire([cx + R * 0.32, top + R * 0.07], [cx + R * 0.48, top - antenna * 0.95], rightTip, w, ball);

  const visor = roundRect(vx, vy, vw, vh, kv) + roundRect(px, py, plate, plate, k, true);
  const streak = (at: number, wd: number) => {
    // A slanted streak across the visor, from its foot to its top, in two pieces: below the code's window and above it,
    // so the code itself is never drawn over.
    const lean = vh * 0.42, x0 = vx + at * vw;
    const xAt = (y: number) => x0 + (lean * (vy + vh - y)) / vh;
    const piece = (yLow: number, yHigh: number) => `M${f(xAt(yLow))} ${f(yLow)}L${f(xAt(yHigh))} ${f(yHigh)}h${f(wd)}L${f(xAt(yLow) + wd)} ${f(yLow)}z`;
    return piece(vy + vh, py + plate + 0.6) + piece(py - 0.6, vy);
  };
  return {
    size, path: d,
    layers: [
      // The dome's gloss: a soft light from the upper left, on the black round the visor.
      { d: circle(cx, cy, R) + roundRect(vx, vy, vw, vh, kv, true), fill: "#ffffff",
        gradient: { kind: "radial", cx: 0.32, cy: 0.18, r: 0.75, stops: [{ at: 0, color: "#ffffff", opacity: 0.22 }, { at: 0.45, color: "#ffffff", opacity: 0.05 }, { at: 1, color: "#ffffff", opacity: 0 }] } },
      // The visor's glass: deep red, darker at the top, warmer towards the bottom.
      { d: visor, fill: VISOR,
        gradient: { kind: "linear", x1: 0, y1: 0, x2: 0, y2: 1, stops: [{ at: 0, color: "#3a0b10" }, { at: 0.55, color: "#541820" }, { at: 1, color: "#7a3038" }] } },
      // Its fine light edge.
      { d: roundRect(vx, vy, vw, vh, kv) + roundRect(vx + 0.45, vy + 0.45, vw - 0.9, vh - 0.9, kv - 0.45, true), fill: "#c07a80", opacity: 0.55 },
      // The window's own edge, so the code sits in the glass.
      { d: roundRect(px - 0.5, py - 0.5, plate + 1, plate + 1, k + 0.5) + roundRect(px, py, plate, plate, k, true), fill: "#24070a", opacity: 0.9 },
      // Two streaks of glare across the visor, on its glass (the window's white hides them over the code).
      { d: streak(0.62, vw * 0.025) + streak(0.7, vw * 0.06), fill: GLARE, opacity: 0.3 },
      // The balls on his antennas, catching the light.
      { d: circle(leftTip[0] - ball * 0.35, leftTip[1] - ball * 0.35, ball * 0.35) + circle(rightTip[0] - ball * 0.35, rightTip[1] - ball * 0.35, ball * 0.35), fill: "#ffffff", opacity: 0.55 },
    ],
  };
}
