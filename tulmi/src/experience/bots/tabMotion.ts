/**
 * THE PHONE'S TAB ICONS THAT MOVE, drawn only with what the installed apps already play (the `motion` block), so no
 * app build, no OTA and no installer is needed: the server sends keyframes, the phone plays them.
 *
 * WHY KEYFRAMES BAKED HERE. The block has no physics, only tracks of keys. So the physics is run on the server, once per
 * process, at a fixed 120 Hz step, and what comes out is cut down to at most 60 keys a track. Everything is deterministic:
 * no clock and no random number goes in, so the same bytes come out every time and a test can hold them.
 *
 * WHY A SEAMLESS LOOP. A `loop` track wraps its own clock, and a node's tracks all have to end at the same second or a
 * short one would wrap early and drift out of step with the rest. So every track of one icon starts at 0, ends at the
 * icon's loop length L, and its last key equals its first. Wind is a sum of sines whose periods divide L, the sim is run
 * for several periods and only the last is kept (so the starting transient is gone), and the final half second is blended
 * into the first sample.
 *
 * WHY THE FIRST KEY IS THE REST POSE. Reduce Motion stops a loop at its first key on the phone (motionCore.forMode), and
 * the window skips a loop altogether (v2/motion.js), so key 0 of every track is where the still glyph sits.
 *
 * WHY EVERY MOVING PIECE HAS ITS OWN HOLDER. Neither client has a transform origin: both turn and scale a node about
 * the centre of its own box. And the phone wraps a node's drawing in an unstyled animated view (sdui/motion/index.ts
 * wrapMotion), which is as big as what is inside it IN FLOW. An absolutely placed moving node would make that wrapper
 * 0 x 0 and everything would pivot about the top-left of the cell. So each moving node is the only in-flow child of a
 * plain absolute "holder" with the node's exact size, and its box is drawn centred on the point it must turn about
 * (the balloons' knot, the book's spine, the left end of a line, the top of the ribbon). The holder carries no motion,
 * so `sdui.motion: "off"` leaves everything exactly where the rest pose has it.
 */
import type { MotionEase, Node, NodeMotion, SvgShape } from "../../../../shared/types/sdui.js";
import { shapes, type TabId, type TabLive } from "./glyphs.js";

const INK = "#0a0a0a";
const IDLE = "#8a8a8a";
const PAPER = "#ffffff";

/** The glyphs are drawn on a 24 grid and shown at 28, so one grid unit is this many points. */
export const S = 28 / 24;
/** The fixed step every simulation runs at. */
const HZ = 120;
const DT = 1 / HZ;
/** Keys a track may hold: the phone allows 64 (kernel/limits.ts); a little under keeps clear of it. */
export const MAX_KEYS = 60;

type Key = [number, number] | [number, number, MotionEase];

// ===================================================================== turning samples into keys

/**
 * One signal sampled every 1/120 s, and the sample numbers after which it jumps (a jump is a step key, not a fast ramp).
 * `v[0]` and the last sample are equal: that is what makes the loop seamless.
 */
interface Dense { v: Float64Array; jumps: number[] }

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const round = (x: number, d: number): number => { const p = 10 ** d; return Math.round(x * p) / p; };

/**
 * Make the end meet the start: the last half second is pulled onto the first sample, then the last sample IS the first.
 * A settled sim is nearly there already; this closes what is left without a visible hop.
 */
function closeLoop(v: Float64Array, L: number): void {
  const n = v.length - 1;
  const first = v[0];
  for (let i = 0; i <= n; i++) {
    const w = smooth((i * DT - (L - 0.5)) / 0.5);
    if (w > 0) v[i] = v[i] * (1 - w) + first * w;
  }
  v[n] = first;
}

/** What each fit left over, worst sample first-hand: the tests hold it to a tolerance, so a track that ran out of keys cannot hide. */
const fitLog: Array<{ name: string; keys: number; left: number; tol: number }> = [];
export const bakeReport = (): ReadonlyArray<{ name: string; keys: number; left: number; tol: number }> => (baked(), fitLog);

/**
 * Cut a dense signal down to keys.
 *
 * Between two keys the phone eases with a cubic Bezier `[1/3, y1, 2/3, y2]`. Its two x's sit a third of the way in, so time
 * runs straight through and the curve is exactly a cubic Hermite segment: `y1` and `y2` carry the signal's own slope at the
 * two ends. That is why 60 keys can follow a spring or a sway closely: the ends know which way the motion is heading.
 *
 * Where to put the keys: start with only the ends of each smooth piece, then keep splitting the segment the curve misses
 * most, at the sample it misses most, until every segment is within `tol` or the 60 are used. Keys therefore end up where
 * the motion changes most (the turns of a swing, the start and end of a spring) and few go to a long hold.
 */
function fit(d: Dense, tol: number, name: string, maxKeys = MAX_KEYS): Key[] {
  const { v } = d;
  const n = v.length - 1;
  // Smooth pieces: a jump after sample j ends one piece at j and starts the next at j + 1.
  const starts = [0, ...d.jumps.map((j) => j + 1)];
  const ends = [...d.jumps, n];
  const slope = new Float64Array(n + 1);
  for (let p = 0; p < starts.length; p++) {
    const a = starts[p], b = ends[p];
    for (let i = a; i <= b; i++) {
      slope[i] = b === a ? 0 : i === a ? (v[i + 1] - v[i]) / DT : i === b ? (v[i] - v[i - 1]) / DT : (v[i + 1] - v[i - 1]) / (2 * DT);
    }
  }
  const bez = (w: number, y1: number, y2: number): number => 3 * (1 - w) * (1 - w) * w * y1 + 3 * (1 - w) * w * w * y2 + w * w * w;
  const clamp = (x: number) => Math.max(-40, Math.min(40, x));
  interface Seg { a: number; b: number; err: number; at: number; y1: number; y2: number }
  /**
   * The best ease for the stretch a..b, of two tries. The Hermite one carries the signal's own slope into both ends, so
   * neighbouring segments join without a kink (what a swing needs). The least-squares one is free to bulge past 0..1, so a
   * single segment can hold a spring's whole overshoot (what a brick needs, and why a brick takes few keys).
   */
  const best = (a: number, b: number): Seg => {
    const dv = v[b] - v[a], m = b - a, span = m * DT;
    if (Math.abs(dv) < 1e-9) {
      let err = 0, at = -1;
      for (let j = a + 1; j < b; j++) { const e = Math.abs(v[j] - v[a]); if (e > err) { err = e; at = j; } }
      return { a, b, err, at, y1: 0, y2: 1 };
    }
    const tries: Array<[number, number]> = [[clamp((slope[a] * span) / dv) / 3, 1 - clamp((slope[b] * span) / dv) / 3]];
    let s11 = 0, s12 = 0, s22 = 0, r1 = 0, r2 = 0;
    for (let j = a + 1; j < b; j++) {
      const w = (j - a) / m, f1 = 3 * (1 - w) * (1 - w) * w, f2 = 3 * (1 - w) * w * w, r = (v[j] - v[a]) / dv - w * w * w;
      s11 += f1 * f1; s12 += f1 * f2; s22 += f2 * f2; r1 += f1 * r; r2 += f2 * r;
    }
    const det = s11 * s22 - s12 * s12;
    if (det > 1e-9) tries.push([Math.max(-8, Math.min(8, (r1 * s22 - r2 * s12) / det)), Math.max(-8, Math.min(8, (s11 * r2 - s12 * r1) / det))]);
    let pick: Seg | null = null;
    for (const [y1, y2] of tries) {
      // Stored to the precision they are sent at, so the error measured is the error the phone will draw.
      const q1 = round(y1, 4), q2 = round(y2, 4);
      let err = 0, at = -1;
      for (let j = a + 1; j < b; j++) { const e = Math.abs(v[a] + dv * bez((j - a) / m, q1, q2) - v[j]); if (e > err) { err = e; at = j; } }
      if (!pick || err < pick.err) pick = { a, b, err, at, y1: q1, y2: q2 };
    }
    return pick!;
  };
  const segs: Seg[] = starts.map((a, p) => best(a, ends[p]));
  let total = starts.length * 2;
  while (total < maxKeys) {
    let worst = -1;
    for (let s = 0; s < segs.length; s++) if (segs[s].at >= 0 && (worst < 0 || segs[s].err > segs[worst].err)) worst = s;
    if (worst < 0 || segs[worst].err <= tol) break;
    const g = segs[worst];
    segs.splice(worst, 1, best(g.a, g.at), best(g.at, g.b));
    total++;
  }
  fitLog.push({ name, keys: 0, left: Math.max(0, ...segs.map((g) => g.err)), tol });
  const out: Key[] = [];
  let lastEnd = -1;
  for (const g of segs) {
    // A segment that starts a new piece begins with a STEP key: the value holds, then jumps to this piece's first value.
    if (g.a !== lastEnd) out.push(out.length === 0 ? [0, round(v[g.a], 3)] : [round(g.a * DT, 3), round(v[g.a], 3), "step"]);
    const t = round(g.b * DT, 3), val = round(v[g.b], 3);
    out.push(Math.abs(v[g.b] - v[g.a]) < 1e-9 ? [t, val] : [t, val, [0.3333, g.y1, 0.6667, g.y2] as MotionEase]);
    lastEnd = g.b;
  }
  fitLog[fitLog.length - 1].keys = out.length;
  return out;
}

/**
 * Keys written by hand (a pen going across a line, a fade). Every one is in order, the first at 0 and the last at `L`, and
 * a "step" key holds the old value until its own time and then jumps.
 */
function keys(L: number, list: Key[]): Key[] {
  const out = [...list].sort((a, b) => a[0] - b[0]);
  if (out[0][0] !== 0) out.unshift([0, out[0][1]]);
  const last = out[out.length - 1];
  if (last[0] !== L) out.push([L, last[1]]);
  return out.map((k) => (k.length === 3 ? [round(k[0], 3), round(k[1], 4), k[2]] : [round(k[0], 3), round(k[1], 4)]) as Key);
}

// ===================================================================== a node with a loop

type TrackName = "translateX" | "translateY" | "scaleX" | "rotate" | "skewY" | "opacity";
/** The order the phone puts them in its transform list; the window follows the order they are written in, so the same. */
const ORDER: TrackName[] = ["translateX", "translateY", "scaleX", "rotate", "skewY", "opacity"];

/** `motion.loop` from tracks, every one marked to wrap on its own clock. */
function loopOf(tracks: Partial<Record<TrackName, Key[]>>): NodeMotion {
  const loop: Record<string, { k: Key[]; loop: true }> = {};
  for (const name of ORDER) { const k = tracks[name]; if (k) loop[name] = { k, loop: true }; }
  return { loop } as NodeMotion;
}

/**
 * A moving node: a box of `w` x `h` grid units at (`x`, `y`), drawn as an SVG whose viewBox is exactly that box, inside a
 * holder of the same size. The node turns and scales about its own centre, so the caller chooses the box to put the centre
 * on the pivot it wants.
 */
function piece(x: number, y: number, w: number, h: number, list: SvgShape[], motion?: NodeMotion): Node {
  const art = shapes(list, { viewBox: `${round(x, 3)} ${round(y, 3)} ${round(w, 3)} ${round(h, 3)}`, width: round(w * S, 3), height: round(h * S, 3) });
  return {
    type: "Stack",
    style: { position: "absolute", left: round(x * S, 3), top: round(y * S, 3), width: round(w * S, 3), height: round(h * S, 3) },
    children: [motion ? { ...art, motion } : art],
  };
}

const pen = (extra: Partial<SvgShape>): SvgShape => ({ stroke: IDLE, strokeWidth: 1.6, linecap: "round", linejoin: "round", ...extra });

/** The 28 x 28 clip every icon is drawn in: anything that leaves the cell (the balloons going up) is cut off at its edge. */
const cell = (children: Node[]): Node => ({
  type: "Stack", style: { position: "relative", width: 28, height: 28, flexShrink: 0, overflow: "hidden" }, children,
});

// ===================================================================== XOBE: helium balloons

const BALLOON_R = 2.7;
const KNOT: [number, number] = [12, 18.6];
const BALLOONS: Array<[number, number]> = [[6.4, 7.1], [17.6, 7.1], [12, 4.8]];
/** How far the farthest balloon edge is from the knot, plus the stroke: half the side of each balloon's box. */
const BALLOON_REACH = 17.4;
export const XOBE_SECONDS = 32;

/** Where the whole bunch is when it is lifted off, in grid units, and the acceleration that moved it. */
interface Gust { x: Float64Array; y: Float64Array; ax: Float64Array; ay: Float64Array; jump: number }

/**
 * THE GUST: once a loop the bunch is lifted. It accelerates up with a little drift, goes out of the top of the cell, and
 * comes back from below. The jump from above to below happens out of sight, so it is a STEP, not a fast fall that would
 * cross the cell. It then rises into place, slowed by a damped spring (about 8% overshoot) with a cap on how hard it is
 * pulled, so a long way in does not look like a snap.
 */
function gustPath(L: number): Gust {
  const n = Math.round(L * HZ);
  const x = new Float64Array(n + 1), y = new Float64Array(n + 1), ax = new Float64Array(n + 1), ay = new Float64Array(n + 1);
  const start = 13, G = 58, drift = 7, out = -26, below = 25, away = 0.4, K = 12, C = 4.4, CAP = 70;
  let px = 0, py = 0, vx = 0, vy = 0, phase = 0, jump = -1, hold = 0;
  for (let i = 0; i <= n; i++) {
    const t = i * DT;
    x[i] = px; y[i] = py;
    let a = 0, b = 0;
    if (phase === 0 && t >= start) phase = 1;
    if (phase === 1) {
      const r = smooth((t - start) / 0.5);
      a = drift * r - 0.35 * vx; b = -G * r - 0.2 * vy;
      if (py <= out) { phase = 2; jump = i; hold = away; }
    } else if (phase === 2) {
      // Out of sight: the sample after this one is below the cell. Nothing acts on the bunch while it waits there.
      if (i === jump + 1) { px = 0; py = below; vx = 0; vy = 0; x[i] = px; y[i] = py; }
      hold -= DT;
      if (hold <= 0) phase = 3;
    } else if (phase === 3) {
      b = Math.max(-CAP, Math.min(CAP, -K * py - C * vy));
      a = Math.max(-CAP, Math.min(CAP, -K * px - C * vx));
    }
    // The acceleration the balloons feel is left at zero across the jump: it is an edit, not a push.
    if (phase !== 2) { ax[i] = a; ay[i] = b; }
    vx += a * DT; vy += b * DT; px += vx * DT; py += vy * DT;
    if (phase === 2) { px = x[i]; py = y[i]; }
  }
  // The spring is settled long before the end; hold it exactly at rest so the track closes.
  const settle = n - Math.round(2 * HZ);
  for (let i = settle; i <= n; i++) { x[i] = 0; y[i] = 0; ax[i] = 0; ay[i] = 0; }
  return { x, y, ax, ay, jump };
}

/**
 * THE SWAY: each balloon is a buoyant pendulum about the knot (helium keeps it upright), pushed by a wind that is a sum
 * of three sines and calms to nothing for a few seconds at the loop's seam so every balloon is at rest there. Neighbours
 * push apart softly so a string never crosses another, and a soft wall stops any balloon swinging too far. The bunch's own
 * lift is felt as a force on each balloon (the pivot's acceleration, reversed).
 */
function simBalloons(L: number, gust: Gust): Float64Array[] {
  const n = Math.round(L * HZ);
  const arm = BALLOONS.map(([bx, by]) => [bx - KNOT[0], by - KNOT[1]] as [number, number]);
  const len = arm.map(([ax, ay]) => Math.hypot(ax, ay));
  const kappa = 1.5, damp = 1.5, wind = 2.4, soft = 0.3, wall = 45, apart = 2 * BALLOON_R + 0.25, push = 220;
  const th = [0, 0, 0], om = [0, 0, 0];
  const out = [new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1)];
  const harmonics = [[3, 0.55], [5, 0.3], [8, 0.15]];
  const calm = (t: number) => smooth((t - 1.5) / 2.5) * (1 - smooth((t - (L - 6)) / 3.5));
  const periods = 4;
  for (let step = 0; step <= periods * n; step++) {
    const i = step % n, t = i * DT;
    // Only the last period is kept: by then the start-up transient has died away.
    const k = step - (periods - 1) * n;
    if (k >= 0) for (let b = 0; b < 3; b++) out[b][k] = (th[b] * 180) / Math.PI;
    if (step === periods * n) break;
    const e = calm(t);
    const rel = th.map((a, b) => [arm[b][0] * Math.cos(a) - arm[b][1] * Math.sin(a), arm[b][0] * Math.sin(a) + arm[b][1] * Math.cos(a)]);
    const fx = [0, 0, 0], fy = [0, 0, 0];
    for (let b = 0; b < 3; b++) {
      let w = 0;
      for (const [k, wt] of harmonics) w += wt * Math.sin((2 * Math.PI * k * t) / L + 0.9 * b + 0.4 * k);
      fx[b] = wind * e * w - 0.15 * gust.ax[i];
      fy[b] = -0.15 * gust.ay[i];
    }
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
      const dx = rel[a][0] - rel[b][0], dy = rel[a][1] - rel[b][1], d = Math.hypot(dx, dy) || 1e-6, over = apart - d;
      if (over > 0) { fx[a] += (push * over * dx) / d; fy[a] += (push * over * dy) / d; fx[b] -= (push * over * dx) / d; fy[b] -= (push * over * dy) / d; }
    }
    for (let b = 0; b < 3; b++) {
      const tx = -rel[b][1] / len[b], ty = rel[b][0] / len[b];
      let acc = (fx[b] * tx + fy[b] * ty) / len[b] - kappa * Math.sin(th[b]) - damp * om[b];
      if (Math.abs(th[b]) > soft) acc -= wall * (Math.abs(th[b]) - soft) * Math.sign(th[b]);
      om[b] += acc * DT; th[b] += om[b] * DT;
    }
  }
  for (const v of out) { v[0] = 0; closeLoop(v, L); }
  return out;
}

/** A balloon and its straight string: a circle, and a line from the knot to the circle's near edge. */
function balloonShapes(i: number): SvgShape[] {
  const [cx, cy] = BALLOONS[i];
  const dx = KNOT[0] - cx, dy = KNOT[1] - cy, d = Math.hypot(dx, dy);
  const ex = round(cx + (dx / d) * BALLOON_R, 3), ey = round(cy + (dy / d) * BALLOON_R, 3);
  return [pen({ d: `M${KNOT[0]} ${KNOT[1]}L${ex} ${ey}` }), pen({ circle: [cx, cy, BALLOON_R] })];
}

function xobeIcon(): Node {
  const b = baked().xobe;
  const R = BALLOON_REACH;
  const balloons = BALLOONS.map((_, i) => piece(KNOT[0] - R, KNOT[1] - R, 2 * R, 2 * R, balloonShapes(i), loopOf({ rotate: b.sway[i] })));
  const bow = piece(10, 19.4, 4, 2.6, [pen({ d: "M10.6 20.4c1-1.4 1.8-1.4 2.8 0" })]);
  const bunch: Node = {
    type: "Stack", style: { width: 28, height: 28, flexShrink: 0 },
    motion: loopOf({ translateX: b.liftX, translateY: b.liftY }), children: [...balloons, bow],
  };
  return cell([{ type: "Stack", style: { position: "absolute", left: 0, top: 0, width: 28, height: 28 }, children: [bunch] }]);
}

// ===================================================================== WALL: bricks that re-stack

/** Long, then the two shorts, with the corner each has in the still glyph. */
const BRICKS: Array<{ w: number; x: number; y: number }> = [{ w: 17, x: 3.5, y: 4.5 }, { w: 7.5, x: 3.5, y: 13.5 }, { w: 6.5, x: 14, y: 13.5 }];
const BRICK_H = 6;
export const WALL_SECONDS = 24;
/** The bands the shorts use to pass each other, as the tops of bricks (grid units): the long one lifts to the first. */
const BAND = { lift: 2.4, mid: 9, low: 15.6, left: 3.5, right: 20.5 };
/** The wait before each move: the first before the first move, then between moves. The tail after the last is what is left. */
const WALL_RESTS = [1.8, 2.5, 2.2, 2.5];
/** Spring stiffness and damping ratio (6.3% overshoot on a full move). */
const BRICK_K = 230, BRICK_ZETA = 0.66;

type Targets = Array<[number, number]>;

/** One move of the sliding puzzle: a list of [seconds it is given, bricks that get a new target]. */
function wallMove(kind: "swap" | "swap2", p: number, q: number): Array<[number, Record<number, [number, number]>]> {
  const { lift: Yt, mid: Ym, low: Yu, left: X0, right: X1 } = BAND;
  const wp = BRICKS[p].w, wq = BRICKS[q].w;
  // The long brick can never pass a short one (17 + 6.5 is more than the 17 it has room for), so it stays on top and the two
  // shorts trade places through the free middle band, one move at a time.
  return kind === "swap" ? [
    [0.55, { 0: [X0, Yt], [p]: [X0, Yu], [q]: [X1 - wq, Yu] }],
    [0.5, { [p]: [X0, Ym] }],
    [0.55, { [q]: [X0, Yu] }],
    [0.55, { [p]: [X1 - wp, Ym] }],
    [0.5, { [p]: [X1 - wp, Yu] }],
    [0.55, { 0: [X0, 4.5], [q]: [X0, 13.5], [p]: [X1 - wp, 13.5] }],
  ] : [
    [0.55, { 0: [X0, Yt], [p]: [X0, Yu], [q]: [X1 - wq, Yu] }],
    [0.5, { [q]: [X1 - wq, Ym] }],
    [0.55, { [p]: [X1 - wp, Yu] }],
    [0.55, { [q]: [X0, Ym] }],
    [0.5, { [q]: [X0, Yu] }],
    [0.55, { 0: [X0, 4.5], [q]: [X0, 13.5], [p]: [X1 - wp, 13.5] }],
  ];
}

/** The bricks' corners at every sample, in grid units, from springs chasing the puzzle's targets. */
function simWall(L: number): Float64Array[] {
  const n = Math.round(L * HZ);
  const events: Array<{ at: number; to: Targets }> = [];
  let cur: Targets = BRICKS.map((b) => [b.x, b.y]);
  let order: [number, number] = [1, 2];
  let t = 0;
  for (let m = 0; m < WALL_RESTS.length; m++) {
    t += WALL_RESTS[m];
    for (const [d, moves] of wallMove(m % 2 === 0 ? "swap" : "swap2", order[0], order[1])) {
      cur = cur.map((c, i) => moves[i] ?? c);
      events.push({ at: t, to: cur });
      t += d;
    }
    order = [order[1], order[0]];
  }
  const c = 2 * BRICK_ZETA * Math.sqrt(BRICK_K);
  const pos = BRICKS.map((b) => [b.x, b.y]), vel = BRICKS.map(() => [0, 0]);
  let target: Targets = BRICKS.map((b) => [b.x, b.y]);
  const out = Array.from({ length: 6 }, () => new Float64Array(n + 1));
  let ev = 0;
  for (let i = 0; i <= n; i++) {
    const now = i * DT;
    while (ev < events.length && events[ev].at <= now + 1e-9) target = events[ev++].to;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 2; a++) {
      out[b * 2 + a][i] = pos[b][a] - (a === 0 ? BRICKS[b].x : BRICKS[b].y);
      vel[b][a] += (BRICK_K * (target[b][a] - pos[b][a]) - c * vel[b][a]) * DT;
      pos[b][a] += vel[b][a] * DT;
    }
  }
  for (const v of out) closeLoop(v, L);
  return out;
}

function wallIcon(): Node {
  const b = baked().wall;
  const bricks = BRICKS.map((br, i) => piece(br.x - 1, br.y - 1, br.w + 2, BRICK_H + 2, [pen({ d: `M${br.x} ${br.y}h${br.w}v${BRICK_H}h${-br.w}z` })],
    loopOf({ translateX: b.x[i], translateY: b.y[i] })));
  return cell(bricks);
}

// ===================================================================== ACTIVITIES: the book that writes itself

export const BOOK_SECONDS = 32;
/** One turn of the book takes this long, and four fit the loop. */
const CYCLE = 8;
const CYCLES = BOOK_SECONDS / CYCLE;
/**
 * Moments inside one cycle, in seconds: the page starts to turn, the left page's third line is let show under the landed page,
 * each right-page line starts being written, how long a stroke is, the landed page is put back, and the third left line is wiped.
 */
const T = { turn: 0.9, land: 2.4, write: [2.1, 3.4, 4.7], pen: 0.95, reset: 6.25, wipe: 6.3, wipeEnd: 6.8 };

const BOOK_PAGES = ["M12 7C10.2 5.6 7.3 5 3.2 5.3v12.9c4.1-.3 7 .3 8.8 1.8", "M12 7c1.8-1.4 4.7-2 8.8-1.7v12.9c-4.1-.3-7 .3-8.8 1.8", "M12 7v13"];
const BOOK_LEFT_LINES = ["M5.6 9c1.6 0 3 .3 4.2.9", "M5.6 12c1.6 0 3 .3 4.2.9"];
/** The left page's third line, which the turned page brings over; the still glyph has none, so it is covered at rest. */
const LEFT_THIRD = "M5.6 15c1.6 0 3 .3 4.2.9";
const LINE_Y = [9, 12, 15];
const lineD = (y: number): string => `M14.2 ${y + 0.9}c1.2-.6 2.6-.9 4.2-.9`;
const LINE_HALF = 5.3;
const BOOK_RIBBON = "M15.6 18h1.8v4.6l-.9-1.1-.9 1.1z";
const RIBBON_TOP: [number, number] = [16.5, 18];

/**
 * THE PAGE'S TURN as a hinged sheet: one angle about the spine, a breeze that lifts it for the first 0.9 s, gravity that
 * pulls it flat on whichever side it is past upright, air drag, and a short bounce where it lands. The picture of it is
 * `scaleX` = cos(angle) about the spine, plus a skew of the far edge that is the curl.
 */
function simPage(L: number): { scale: Float64Array; skew: Float64Array; jumps: number[] } {
  const n = Math.round(L * HZ);
  const scale = new Float64Array(n + 1), skew = new Float64Array(n + 1);
  const G = 14, windPeak = 34, windFor = 0.9, drag = 2.2, bounce = 0.18;
  const jumps: number[] = [];
  let th = 0, om = 0, c = 0, cv = 0;
  for (let i = 0; i <= n; i++) {
    const local = (i * DT) % CYCLE;
    if (local < T.turn) { th = 0; om = 0; }
    else if (local < T.reset) {
      const since = local - T.turn;
      const wind = since < windFor ? windPeak * Math.sin((Math.PI * since) / windFor) ** 2 : 0;
      om += (wind - G * Math.cos(th) - drag * om) * DT;
      th += om * DT;
      if (th < 0) { th = 0; om = Math.max(0, om); }
      if (th > Math.PI) { th = Math.PI; om = -om * bounce; }
    } else {
      // The landed page is the same drawing as the left page under it, so it can be lifted off and put back flat on the right in
      // one step (the right page, written by now, is the same drawing too): nothing changes on screen, and nothing fades.
      if (th !== 0) { th = 0; om = 0; if (i > 0) jumps.push(i - 1); }
    }
    scale[i] = Math.cos(th);
    // The curl follows the lift: the far edge is held back by the air, most when the page is upright and moving.
    const target = -(8 + 1.6 * Math.min(Math.abs(om), 6)) * Math.sin(th);
    cv += (400 * (target - c) - 22 * cv) * DT; c += cv * DT;
    skew[i] = c;
  }
  for (const v of [scale, skew]) closeLoop(v, L);
  return { scale, skew, jumps };
}

/** The ribbon: a damped pendulum about its top, knocked by each turn of the page and a faint breeze, calm at the seam. */
function simRibbon(L: number): Float64Array {
  const n = Math.round(L * HZ);
  const w0 = 4, zeta = 0.35, breeze = 0.4;
  const out = new Float64Array(n + 1);
  const kicks: Array<[number, number]> = [];
  for (let c = 0; c < CYCLES; c++) { kicks.push([c * CYCLE + T.turn + 0.25, -1.1], [c * CYCLE + T.turn + 1.45, 0.7]); }
  const calm = (t: number) => smooth((t - 1) / 2) * (1 - smooth((t - (L - 4)) / 2));
  let th = 0, om = 0;
  const periods = 3;
  for (let step = 0; step <= periods * n; step++) {
    const i = step % n, t = i * DT;
    const k = step - (periods - 1) * n;
    if (k >= 0) out[k] = (th * 180) / Math.PI;
    if (step === periods * n) break;
    for (const [at, dv] of kicks) if (Math.abs(t - at) < DT / 2) om += dv;
    const w = breeze * calm(t) * (0.6 * Math.sin((2 * Math.PI * 5 * t) / L) + 0.4 * Math.sin((2 * Math.PI * 9 * t) / L + 1));
    const a = -w0 * w0 * Math.sin(th) - 2 * zeta * w0 * om + w;
    om += a * DT; th += om * DT;
  }
  out[0] = 0; closeLoop(out, L);
  return out;
}

/**
 * WRITING WITHOUT SCALING A LINE. A thick round-capped stroke squashed in X shows as a blob, so a line is never scaled. It is
 * drawn whole and still, and a WHITE COVER over it hides it: a plain white rectangle (no stroke, inside the page's own outline,
 * about 1.2 units beyond the line for its caps) that shrinks in X about its RIGHT end, so the line is uncovered from left to
 * right with its caps intact. The cover's box is centred on that right end, which is how the pivot is chosen (no client has an
 * origin). Hiding a line again is a step of the cover back to full size, done while the turning page is over it.
 */
const COVER = { from: 13, to: 19.6, up: 1.2, down: 2.1 };
const coverShape = (y: number, from = COVER.from, to = COVER.to): SvgShape => ({ d: `M${from} ${y - COVER.up}H${to}V${y + COVER.down}H${from}z`, fill: PAPER });
/** A cover as a node: a box twice as wide as the rectangle, centred on the rectangle's right end. */
const coverPiece = (y: number, motion: NodeMotion, from = COVER.from, to = COVER.to): Node =>
  piece(from, y - COVER.up, 2 * (to - from), COVER.up + COVER.down, [coverShape(y, from, to)], motion);

/** The moving pieces of the book as keys. Steps only where something is hidden; nothing is ever half see-through. */
function bakeBook(L: number) {
  const page = simPage(L);
  const cover: Key[][] = [[], [], []];
  const third: Key[] = [], penY: Key[] = [], penCover: Key[] = [], penOn: Key[] = [[0, 0]], mark: Key[] = [[0, 1]];
  const lines = T.write;
  for (let c = 0; c < CYCLES; c++) {
    const at = (x: number) => c * CYCLE + x;
    const end = lines[2] + T.pen;
    for (let i = 0; i < 3; i++) cover[i].push([at(T.turn), 1, "step"], [at(lines[i]), 1], [at(lines[i] + T.pen), 0, "inout"]);
    third.push([at(T.land), 0, "step"], [at(T.wipe), 0], [at(T.wipeEnd), 1, "inout"]);
    // The pen: the coloured copy of each line in turn, uncovered by its own cover, hopping line to line; the middle line's colour
    // (the still glyph's rest) is put back when the last line is done.
    for (let i = 0; i < 3; i++) {
      penY.push([at(lines[i]), (LINE_Y[i] - LINE_Y[1]) * S, "step"]);
      penCover.push([at(lines[i]), 1, "step"], [at(lines[i] + T.pen), 0, "inout"]);
    }
    penY.push([at(end + 0.1), 0, "step"]);
    penOn.push([at(lines[0]), 1, "step"], [at(end), 0, "step"]);
    mark.push([at(T.turn), 0, "step"], [at(end), 1, "step"]);
  }
  return {
    pageScale: fit({ v: page.scale, jumps: page.jumps }, 0.01, "page scale"), pageSkew: fit({ v: page.skew, jumps: [] }, 0.3, "page skew"),
    ribbon: fit({ v: simRibbon(L), jumps: [] }, 0.25, "ribbon"),
    cover: cover.map((k) => keys(L, [[0, 0], ...k])), third: keys(L, [[0, 1], ...third]),
    pen: { y: keys(L, [[0, 0], ...penY]), cover: keys(L, [[0, 0], ...penCover]), on: keys(L, penOn) }, mark: keys(L, mark),
  };
}

function bookIcon(live: TabLive): Node {
  const b = baked().book;
  // Everything that is still: the page outlines, the spine, the left page's two lines and the right page's three, whole.
  const still = [...BOOK_PAGES.map((d) => pen({ d })), ...BOOK_LEFT_LINES.map((d) => pen({ d })), pen({ d: LEFT_THIRD }), ...LINE_Y.map((y) => pen({ d: lineD(y) }))];
  const layers: Node[] = [piece(0, 0, 24, 24, still)];
  LINE_Y.forEach((y, i) => layers.push(coverPiece(y, loopOf({ scaleX: b.cover[i] }))));
  layers.push(coverPiece(LINE_Y[2], loopOf({ scaleX: b.third }), 4.4, 11));
  // A working bot: its colour on the line being written, 2.0 thick, under the turning page (which hides it at rest).
  if (live.workingColor) {
    layers.push(piece(14.2 - LINE_HALF, 12 - 1.2, 2 * LINE_HALF, 3.2, [pen({ d: lineD(12), stroke: live.workingColor, strokeWidth: 2 })], loopOf({ translateY: b.pen.y, opacity: b.pen.on })));
    layers.push(coverPiece(12, loopOf({ translateY: b.pen.y, scaleX: b.pen.cover })));
  }
  // The turning page: the right page and its three lines on white, in a box centred on the spine, so that a scale of 1 to -1 swings
  // it over onto the left, where it is exactly the left page's drawing.
  const page: SvgShape[] = [pen({ d: `${BOOK_PAGES[1]}z`, fill: PAPER }), ...LINE_Y.map((y) => pen({ d: lineD(y) }))];
  layers.push(piece(12 - 9.8, 4, 19.6, 17, page, loopOf({ scaleX: b.pageScale, skewY: b.pageSkew })));
  // The middle line in the bot's colour at rest (the still glyph's), above the page; gone while the page turns and is written.
  if (live.workingColor) {
    layers.push(piece(14.2 - LINE_HALF, 12 - 1.2, 2 * LINE_HALF, 3.2, [pen({ d: lineD(12), stroke: live.workingColor, strokeWidth: 2 })], loopOf({ opacity: b.mark })));
  }
  // Something needs you: the ribbon, always ink, hanging from the foot of the page and swinging about its top.
  if (live.needs > 0) {
    const [rx, ry] = RIBBON_TOP;
    layers.push(piece(rx - 4, ry - 6, 8, 12, [{ d: BOOK_RIBBON, fill: INK }], loopOf({ rotate: b.ribbon })));
  }
  return cell(layers);
}

// ===================================================================== baking, once

interface Baked {
  xobe: { sway: Key[][]; liftX: Key[]; liftY: Key[] };
  wall: { x: Key[][]; y: Key[][] };
  book: ReturnType<typeof bakeBook>;
}

let cache: Baked | null = null;

/** Every simulation, run once per process: the same keys every time, never run again. */
export function baked(): Baked {
  if (cache) return cache;
  const gust = gustPath(XOBE_SECONDS);
  const sway = simBalloons(XOBE_SECONDS, gust).map((v) => fit({ v, jumps: [] }, 0.1, "balloon sway"));
  const lift = (v: Float64Array): Dense => {
    const px = new Float64Array(v.length);
    for (let i = 0; i < v.length; i++) px[i] = v[i] * S;
    return { v: px, jumps: gust.jump >= 0 ? [gust.jump] : [] };
  };
  const w = simWall(WALL_SECONDS);
  cache = {
    xobe: { sway, liftX: fit(lift(gust.x), 0.03, "gust x"), liftY: fit(lift(gust.y), 0.03, "gust y") },
    wall: {
      x: [0, 1, 2].map((b) => fit({ v: scaled(w[b * 2]), jumps: [] }, 0.1, `brick ${b} x`)),
      y: [0, 1, 2].map((b) => fit({ v: scaled(w[b * 2 + 1]), jumps: [] }, 0.1, `brick ${b} y`)),
    },
    book: bakeBook(BOOK_SECONDS),
  };
  return cache;
}

const scaled = (v: Float64Array): Float64Array => v.map((x) => x * S);

// ===================================================================== what the tab bar asks for

/** The loop length of each tab's icon, in seconds. */
export const LOOP_SECONDS: Record<TabId, number> = { talk: XOBE_SECONDS, wall: WALL_SECONDS, activity: BOOK_SECONDS };

/**
 * A tab's icon while it is NOT the tab you are on: 28 x 28, the still glyph's drawing with its pieces moving. The tab you
 * are on keeps the still glyph, so it never calls this.
 */
export function animatedTabIcon(tab: TabId, live: TabLive): Node {
  return tab === "talk" ? xobeIcon() : tab === "wall" ? wallIcon() : bookIcon(live);
}

/** How many nodes in a tree carry vocabulary-2 motion (the phone plays at most 64 on a screen). */
export function motionNodes(n: Node): number {
  const own = n.motion && typeof n.motion === "object" ? 1 : 0;
  return own + (n.children ?? []).reduce((sum, c) => sum + motionNodes(c), 0);
}
