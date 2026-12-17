/**
 * A QR CODE WITH BLIP IN IT: the sign-in code drawn as our bot, in one colour, as the one SVG path the desktop already draws
 * (desktop src/app/linkSignIn.js: a white square, a #0a0a0a path, viewBox 0 0 size size). Level H (shell/qr.ts), so the code
 * still reads with Blip drawn over part of it.
 *
 *   "classic"   the usual square code, with Blip's face in a clear circle in its middle
 *   "face"      the code IS Blip: its modules as the dots he is drawn in, inside his round head, his one big eye over the
 *               middle of it, and his antenna and its sprout on top. The three corner squares stay square, the dots touch,
 *               and his head keeps five modules clear of the code: rounded corners or smaller dots and a camera's reader
 *               (OpenCV's, in the test) stopped finding it.
 *
 * Every shape is a circle or a rectangle in the path; a hole is the same shape drawn the other way round (the path is filled
 * nonzero), so the eye's white and the pupil inside it need no second colour.
 */
import type { Qr } from "./qr.js";

export type QrFaceStyle = "classic" | "face";

const f = (n: number) => Math.round(n * 1000) / 1000;
/** A circle; `hole` draws it the other way round, so it cuts out of what is under it. */
const circle = (cx: number, cy: number, r: number, hole = false) =>
  `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 ${hole ? 1 : 0} ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 ${hole ? 1 : 0} ${f(-2 * r)} 0z`;
/** A rectangle, turning the same way as a circle (so a hole in one is a hole in the other); `hole` the other way round. */
const rect = (x: number, y: number, w: number, h: number, hole = false) =>
  hole ? `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z` : `M${f(x)} ${f(y)}v${f(h)}h${f(w)}v${f(-h)}z`;

/** Whether module (x, y) is part of one of the three corner squares (with its white border). */
function inFinder(size: number, x: number, y: number): boolean {
  const near = (a: number, b: number) => a >= b - 1 && a <= b + 7;
  return (near(x, 0) && near(y, 0)) || (near(x, size - 7) && near(y, 0)) || (near(x, 0) && near(y, size - 7));
}

/**
 * Blip's face, centred on (cx, cy) inside a circle of radius `room`: his round head, the big eye (white, its pupil looking a
 * little to the side), his grin, and the antenna with its sprout.
 */
function blip(cx: number, cy: number, room: number): string {
  const h = room * 0.6;            // the head's radius
  const hy = cy + room * 0.14;     // the head sits low, for the antenna above it
  const eyeR = h * 0.46, eyeY = hy - h * 0.14;
  let d = circle(cx, hy, h);
  d += circle(cx, eyeY, eyeR, true);
  d += circle(cx + eyeR * 0.28, eyeY + eyeR * 0.05, eyeR * 0.5);
  // The grin: a wide white slot, its teeth left black between three gaps.
  const mw = h * 1.05, mh = h * 0.3, my = hy + h * 0.4;
  for (let i = 0; i < 3; i++) d += rect(cx - mw / 2 + (i * mw) / 3 + mw * 0.04, my, mw / 3 - mw * 0.08, mh, true);
  // The antenna, and its sprout.
  const top = hy - h, aw = Math.max(0.35, h * 0.1), ah = room * 0.32;
  d += rect(cx - aw / 2, top - ah, aw, ah + 0.2);
  d += circle(cx + aw * 1.2, top - ah - aw * 0.4, aw * 1.15);
  return d;
}

/** The code as Blip. `quiet`: the white margin round the code, in modules (4 is the standard's). */
export interface QrFaceTune { gap?: number; dot?: number; corner?: number; eye?: number; ring?: boolean; square?: boolean }
export function qrFace(q: Qr, style: QrFaceStyle, quiet = 4, tune: QrFaceTune = {}): { size: number; path: string } {
  const n = q.size;
  if (style === "classic") {
    // The usual square modules, with a clear circle in the middle (a sixth of the code across) for Blip.
    const c = n / 2, room = n * 0.19;
    let d = "";
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!q.modules[y]![x]) continue;
        if (Math.hypot(x + 0.5 - c, y + 0.5 - c) < room + 0.6) continue;
        d += rect(x + quiet, y + quiet, 1, 1);
      }
    }
    return { size: n + 2 * quiet, path: d + blip(c + quiet, c + quiet, room) };
  }

  // THE CODE IS BLIP. His head is the circle round the code; his antenna rises above it. The view is square, the head in it.
  // The head, round the code's corners with the white a reader needs beside the corner squares (gap, in modules).
  const R = (n / 2) * Math.SQRT2 + (tune.gap ?? 5);
  const antenna = n * 0.2;
  const side = Math.ceil(2 * R + antenna + 3);
  const ox = (side - n) / 2, oy = antenna + 1.5 + (R - n / 2);   // where the code's top-left sits in the view
  const cx = ox + n / 2, cy = oy + n / 2;
  const eye = n * (tune.eye ?? 0.15);              // the big eye over the middle of the code
  let d = "";
  // The modules as dots, outside the corner squares and the eye.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!q.modules[y]![x] || inFinder(n, x, y)) continue;
      if (Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) < eye + 0.9) continue;
      d += tune.square ? rect(ox + x, oy + y, 1, 1) : circle(ox + x + 0.5, oy + y + 0.5, tune.dot ?? 0.5);
    }
  }
  // The corner squares, rounded: a ring and a heart, in the same 7-module span (the 1:1:3:1:1 a reader looks for).
  for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]] as const) {
    const x = ox + fx, y = oy + fy;
    const k = tune.corner ?? 0;
    d += roundRect(x, y, 7, 7, k) + roundRect(x + 1, y + 1, 5, 5, k * 0.7, true) + roundRect(x + 2, y + 2, 3, 3, k * 0.45);
  }
  // His head: its outline, a ring of dots round the code.
  const dots = tune.ring === false ? 0 : Math.round((2 * Math.PI * R) / 1.5);
  for (let i = 0; i < dots; i++) {
    const a = (i / dots) * 2 * Math.PI;
    d += circle(cx + R * Math.cos(a), cy + R * Math.sin(a), 0.62);
  }
  // His one big eye: a ring, the white, and the pupil looking a little to the side.
  if (eye > 1.5) d += circle(cx, cy, eye) + circle(cx, cy, eye - 0.9, true) + circle(cx + eye * 0.22, cy + eye * 0.04, eye * 0.42);
  // The antenna from the top of his head, and its sprout.
  const top = cy - R;
  d += rect(cx - 0.55, top - antenna, 1.1, antenna + 0.1);
  d += circle(cx + 1.6, top - antenna - 0.4, 1.6) + circle(cx - 0.6, top - antenna + 1.2, 1.0);
  return { size: side, path: d };
}

/** A rounded rectangle; `hole` draws it the other way round. */
function roundRect(x: number, y: number, w: number, h: number, r: number, hole = false): string {
  const k = Math.min(r, w / 2, h / 2);
  if (!hole) {
    return `M${f(x + k)} ${f(y)}h${f(w - 2 * k)}a${f(k)} ${f(k)} 0 0 1 ${f(k)} ${f(k)}v${f(h - 2 * k)}a${f(k)} ${f(k)} 0 0 1 ${f(-k)} ${f(k)}`
      + `h${f(-(w - 2 * k))}a${f(k)} ${f(k)} 0 0 1 ${f(-k)} ${f(-k)}v${f(-(h - 2 * k))}a${f(k)} ${f(k)} 0 0 1 ${f(k)} ${f(-k)}z`;
  }
  return `M${f(x + k)} ${f(y)}a${f(k)} ${f(k)} 0 0 0 ${f(-k)} ${f(k)}v${f(h - 2 * k)}a${f(k)} ${f(k)} 0 0 0 ${f(k)} ${f(k)}`
    + `h${f(w - 2 * k)}a${f(k)} ${f(k)} 0 0 0 ${f(k)} ${f(-k)}v${f(-(h - 2 * k))}a${f(k)} ${f(k)} 0 0 0 ${f(-k)} ${f(-k)}z`;
}
