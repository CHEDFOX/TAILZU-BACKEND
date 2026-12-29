/**
 * THE 3D ENGINE: A THING'S PARTS (types.ts) AS DOTS, FROM ANY SIDE, AT ANY MOMENT.
 *
 *   solidEngine(packed, w, h, want) -> { frame(o) -> n, out, tags(), pitchPx, dots }
 *
 * ONE PIECE OF CODE, RUN IN TWO PLACES. The server runs it for the still picture (pic.ts), and its own compiled text is what the live
 * page runs (page.ts), so the two can never disagree. That is why `solidEngine` holds everything it needs inside itself and imports
 * nothing but types: whatever is outside its braces does not reach the page.
 *
 * WHAT IT DOES. Every shape is dotted once, at an even pitch, along the lines of its own form (rings round what is round, rows on what is
 * flat), each dot with the way its surface faces; edges are dotted closer and always in ink. A frame moves the parts to where they are at
 * that moment, turns the whole to the eye with a little perspective, and drops every dot that something nearer covers: the surfaces that
 * face the eye are laid into a coarse depth grid first, and a dot is drawn only if nothing there is in front of it. What is left is
 * shaded the way a printed picture is, by the size of its dots: small and pale where the light falls, big and black where it does not.
 *
 * It is quick because nothing is made in a frame: the dots, the grid and the answer are arrays set out at the start.
 */
import type { Packed, V3 } from "./types.js";

export interface SolidFrame {
  /** Radians: turned to the side, tipped towards the eye. */
  yaw: number;
  pitch: number;
  /** Where the movement is, in rounds. */
  at: number;
  zoom?: number;
  /** Seconds since it came in: its dots gather. Absent: they are home. */
  born?: number;
  /** A tap: where on the canvas, and how many seconds ago. The dots spring away from it and back. */
  tap?: { x: number; y: number; ago: number };
}

export interface SolidEngine {
  /** Works out one moment and answers how many dots `out` holds. */
  frame(o: SolidFrame): number;
  /** x, y, radius, how much ink (0 to 1), and how far from the middle (0 to 1): five numbers a dot. */
  out: Float32Array;
  /** Where the named parts were in the last frame, how big each is on the canvas, and whether something hides it. */
  tags(): Array<{ text: string; x: number; y: number; r: number; back: boolean }>;
  /** How far apart the dots are, in the canvas's points. */
  pitchPx: number;
  /** Every dot there is, seen or not. */
  dots: number;
  moves: boolean;
}

export function solidEngine(spec: Packed, W: number, H: number, want: number): SolidEngine {
  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const BOX = 0, BALL = 1, CONE = 2, RING = 3, GEAR = 4, PLATE = 5, TURNED = 6, TUBE = 7, SHEET = 8, ROD = 9, BEADS = 10, POINT = 11;
  /** What a dot is: on a closed surface, on an edge, on a surface with two sides, a ball of its own. */
  const SURFACE = 0, EDGE = 1, OPEN = 2, DISC = 3;
  const parts = spec.p;

  // ------------------------------------------------------------ places: twelve numbers, three rows of four
  type Mat = number[];
  const ONE: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const mul = (a: Mat, b: Mat): Mat => {
    const o: Mat = new Array<number>(12);
    for (let r = 0; r < 3; r++) {
      const a0 = a[r * 4]!, a1 = a[r * 4 + 1]!, a2 = a[r * 4 + 2]!;
      for (let c = 0; c < 4; c++) o[r * 4 + c] = a0 * b[c]! + a1 * b[4 + c]! + a2 * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0);
    }
    return o;
  };
  const move = (v: readonly number[]): Mat => [1, 0, 0, v[0]!, 0, 1, 0, v[1]!, 0, 0, 1, v[2]!];
  const unit = (v: readonly number[]): V3 => { const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1; return [v[0]! / l, v[1]! / l, v[2]! / l]; };
  const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const round = (axis: readonly number[], by: number): Mat => {
    const [x, y, z] = unit(axis), c = Math.cos(by), s = Math.sin(by), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0, t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0, t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0];
  };
  const about = (p: readonly number[], m: Mat): Mat => mul(mul(move(p), m), move([-p[0]!, -p[1]!, -p[2]!]));
  const turned = (t: V3 | 0): Mat => (t ? mul(mul(round([0, 0, 1], t[2] * RAD), round([0, 1, 0], t[1] * RAD)), round([1, 0, 0], t[0] * RAD)) : ONE);
  const TURN = parts.map((p) => turned(p[3]));
  const LIE = parts.map((p) => (p[4] === 1 ? round([0, 0, 1], -Math.PI / 2) : p[4] === 2 ? round([1, 0, 0], Math.PI / 2) : ONE));

  // ------------------------------------------------------------ where each part is at a moment
  let now = 0, stamp = 0;
  const frames: Mat[] = parts.map(() => ONE);
  const framed = new Int32Array(parts.length);
  /** What pushes a part, at rest: how far it is, and which side of it the part is on. */
  const pushes: Array<{ far: number; side: number } | null> = parts.map(() => null);

  function placed(i: number, copy: number): Mat {
    const p = parts[i]!, at = p[2], moves = p[11] || [], copies = p[12];
    let m = p[5] >= 0 ? frameOf(p[5]) : ONE;
    if (copies && copy > 0) {
      if (copies[1]) m = mul(m, about(copies[2] || [0, 0, 0], round(copies[1], copies[4] ? copies[4] * RAD * copy : (TAU * copy) / copies[0])));
      if (copies[3]) m = mul(m, move([copies[3][0] * copy, copies[3][1] * copy, copies[3][2] * copy]));
    }
    // First what carries the part (an orbit, a slide), then what it does where it stands.
    for (const v of moves) {
      if (v[0] === 2) { const f = (1 - Math.cos(TAU * (v[3] * now + v[4]))) / 2; m = mul(m, move([v[1][0] * f, v[1][1] * f, v[1][2] * f])); }
      else if (v[5] && v[0] === 0) m = mul(m, about(v[5], round(v[1], TAU * v[2] * now)));
      else if (v[5] && v[0] === 1) m = mul(m, about(v[5], round(v[1], v[2] * RAD * Math.sin(TAU * (v[3] * now + v[4])))));
    }
    const carried = m;
    m = mul(m, move(at));
    for (const v of moves) {
      if (v[0] === 4) {
        // As a crank pushes a piston: along its line, always as far from the pin as it was.
        const q = frameOf(v[2]), a = unit([carried[0]! * v[1][0] + carried[1]! * v[1][1] + carried[2]! * v[1][2], carried[4]! * v[1][0] + carried[5]! * v[1][1] + carried[6]! * v[1][2], carried[8]! * v[1][0] + carried[9]! * v[1][1] + carried[10]! * v[1][2]]);
        const d = [m[3]! - q[3]!, m[7]! - q[7]!, m[11]! - q[11]!], b = d[0]! * a[0] + d[1]! * a[1] + d[2]! * a[2], dd = d[0]! * d[0]! + d[1]! * d[1]! + d[2]! * d[2]!;
        const rest = pushes[i] ?? (pushes[i] = { far: Math.sqrt(dd), side: b >= 0 ? 1 : -1 });
        const inside = b * b - dd + rest.far * rest.far, s = inside > 0 ? -b + rest.side * Math.sqrt(inside) : 0;
        m = [m[0]!, m[1]!, m[2]!, m[3]! + a[0] * s, m[4]!, m[5]!, m[6]!, m[7]! + a[1] * s, m[8]!, m[9]!, m[10]!, m[11]! + a[2] * s];
      } else if (!v[5] && v[0] === 0) m = mul(m, round(v[1], TAU * v[2] * now));
      else if (!v[5] && v[0] === 1) m = mul(m, round(v[1], v[2] * RAD * Math.sin(TAU * (v[3] * now + v[4]))));
      else if (v[0] === 3) { const f = 1 + (v[2] * (1 - Math.cos(TAU * (v[3] * now + v[4])))) / 2; m = mul(m, [f, 0, 0, 0, 0, f, 0, 0, 0, 0, f, 0]); }
    }
    return mul(m, TURN[i]!);
  }
  function frameOf(i: number): Mat {
    if (framed[i] !== stamp) { framed[i] = stamp; frames[i] = placed(i, 0); }
    return frames[i]!;
  }
  const setNow = (t: number): void => { now = t; stamp += 1; };

  /** Along a path of x,y,z: how long it is by each point. */
  const lengths = (l: readonly number[]): number[] => {
    const out = [0];
    for (let i = 3; i < l.length; i += 3) out.push(out[out.length - 1]! + Math.hypot(l[i]! - l[i - 3]!, l[i + 1]! - l[i - 2]!, l[i + 2]! - l[i - 1]!));
    return out;
  };
  const along = (l: readonly number[], len: readonly number[], d: number): { p: V3; k: number } => {
    let k = 1;
    while (k < len.length - 1 && len[k]! < d) k += 1;
    const f = (d - len[k - 1]!) / (len[k]! - len[k - 1]! || 1), a = (k - 1) * 3, b = k * 3;
    return { p: [l[a]! + (l[b]! - l[a]!) * f, l[a + 1]! + (l[b + 1]! - l[a + 1]!) * f, l[a + 2]! + (l[b + 2]! - l[a + 2]!) * f], k };
  };

  /** The whole place of one drawn thing: its part's, its copy's, and for a rod or a bead what it joins or follows. */
  const PATHS = parts.map((p) => (p[0] === BEADS && p[8] ? lengths(p[8][0]!) : null));
  function whole(i: number, copy: number, bead: number): Mat {
    const p = parts[i]!;
    if (p[0] === ROD && p[10]) {
      const home = p[5] >= 0 ? frameOf(p[5]) : ONE;
      const end = (e: number | V3): V3 => {
        if (typeof e === "number") { const f = frameOf(e); return [f[3]!, f[7]!, f[11]!]; }
        return [home[0]! * e[0] + home[1]! * e[1] + home[2]! * e[2] + home[3]!, home[4]! * e[0] + home[5]! * e[1] + home[6]! * e[2] + home[7]!, home[8]! * e[0] + home[9]! * e[1] + home[10]! * e[2] + home[11]!];
      };
      const a = end(p[10][0]), b = end(p[10][1]), y: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], u = unit(y);
      const x = unit(cross(Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], u)), z = cross(x, u);
      return [x[0], y[0], z[0], a[0], x[1], y[1], z[1], a[1], x[2], y[2], z[2], a[2]];
    }
    const m = copy ? placed(i, copy) : frameOf(i);
    if (p[0] === BEADS && p[8]) {
      const len = PATHS[i]!, all = len[len.length - 1]!, f = bead / p[1][1]! + p[1][2]! * now;
      return mul(m, move(along(p[8][0]!, len, (f - Math.floor(f)) * all).p));
    }
    return p[4] ? mul(m, LIE[i]!) : m;
  }

  // ------------------------------------------------------------ each shape as dots, `s` apart: x, y, z, the way it faces, what it is
  type Dots = number[];
  const put = (o: Dots, x: number, y: number, z: number, nx: number, ny: number, nz: number, what: number): void => { o.push(x, y, z, nx, ny, nz, what); };

  /** A line turned round the y axis: r, y, r, y... Its corners are edges; it is closed when both its ends are on the axis. */
  function lathe(o: Dots, l: readonly number[], s: number): void {
    const n = l.length / 2;
    const shut = l[0]! < 1e-6 && l[(n - 1) * 2]! < 1e-6, what = shut ? SURFACE : OPEN;
    const rim = (r: number, y: number): void => {
      const c = Math.max(6, Math.round((TAU * r) / (s * 0.62)));
      if (r > s * 0.4) for (let j = 0; j < c; j++) put(o, r * Math.cos((TAU * j) / c), y, r * Math.sin((TAU * j) / c), Math.cos((TAU * j) / c), 0, Math.sin((TAU * j) / c), EDGE);
    };
    let from = 0;
    const way = (k: number): number => Math.atan2(l[k * 2 + 3]! - l[k * 2 + 1]!, l[k * 2 + 2]! - l[k * 2]!);
    if (!shut) { rim(l[0]!, l[1]!); rim(l[(n - 1) * 2]!, l[(n - 1) * 2 + 1]!); }
    for (let k = 1; k < n; k++) {
      let bend = k < n - 1 ? Math.abs(way(k) - way(k - 1)) : 9;
      if (k < n - 1 && bend > Math.PI) bend = TAU - bend;
      if (bend < 0.7) continue;
      // One smooth run of the line, from corner to corner: rings an even step apart along it.
      let long = 0;
      for (let q = from; q < k; q++) long += Math.hypot(l[q * 2 + 2]! - l[q * 2]!, l[q * 2 + 3]! - l[q * 2 + 1]!);
      const rows = Math.max(1, Math.round(long / s));
      let q = from, done = 0;
      for (let i = 0; i < rows; i++) {
        const d = ((i + 0.5) * long) / rows;
        let step = Math.hypot(l[q * 2 + 2]! - l[q * 2]!, l[q * 2 + 3]! - l[q * 2 + 1]!);
        while (q < k - 1 && done + step < d) { done += step; q += 1; step = Math.hypot(l[q * 2 + 2]! - l[q * 2]!, l[q * 2 + 3]! - l[q * 2 + 1]!); }
        const f = (d - done) / (step || 1), dr = l[q * 2 + 2]! - l[q * 2]!, dy = l[q * 2 + 3]! - l[q * 2 + 1]!, r = l[q * 2]! + dr * f, y = l[q * 2 + 1]! + dy * f;
        const nr = dy / (step || 1), ny = -dr / (step || 1), c = Math.max(3, Math.round((TAU * r) / s));
        for (let j = 0; j < c; j++) { const a = (TAU * (j + (i % 2) / 2)) / c; put(o, r * Math.cos(a), y, r * Math.sin(a), nr * Math.cos(a), ny, nr * Math.sin(a), what); }
      }
      if (k < n - 1) rim(l[k * 2]!, l[k * 2 + 1]!);
      from = k;
    }
  }

  /** An outline with holes, given a thickness. `up`: it lies flat and its thickness is y (a gear); else it stands and its thickness is z. */
  function slab(o: Dots, loops: readonly number[][], deep: number, up: boolean, s: number): void {
    const h = deep / 2, say = (x: number, y: number, z: number, nx: number, ny: number, nz: number, what: number): void => (up ? put(o, x, z, -y, nx, nz, -ny, what) : put(o, x, y, z, nx, ny, nz, what));
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const l of loops) for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]!); x1 = Math.max(x1, l[i]!); y0 = Math.min(y0, l[i + 1]!); y1 = Math.max(y1, l[i + 1]!); }
    const thick = deep > s * 0.2, rise = s * 0.866, rows = Math.ceil((y1 - y0) / rise);
    for (let r = 0; r <= rows; r++) {
      const y = y0 + (r + 0.5) * rise;
      for (let x = x0 + (r % 2 ? s : s / 2); x < x1; x += s) {
        let inside = false;
        for (const l of loops) for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
          if ((l[i + 1]! > y) !== (l[j + 1]! > y) && x < ((l[j]! - l[i]!) * (y - l[i + 1]!)) / (l[j + 1]! - l[i + 1]!) + l[i]!) inside = !inside;
        }
        if (!inside) continue;
        if (thick) { say(x, y, h, 0, 0, 1, SURFACE); say(x, y, -h, 0, 0, -1, SURFACE); } else say(x, y, 0, 0, 0, 1, OPEN);
      }
    }
    for (const l of loops) {
      let long = 0;
      for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) long += Math.hypot(l[i]! - l[j]!, l[i + 1]! - l[j + 1]!);
      const walk = (step: number, each: (x: number, y: number, nx: number, ny: number) => void): void => {
        const n = Math.max(3, Math.round(long / step));
        let left = 0;
        for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
          const dx = l[i]! - l[j]!, dy = l[i + 1]! - l[j + 1]!, d = Math.hypot(dx, dy);
          while (left < d) { each(l[j]! + (dx * left) / d, l[j + 1]! + (dy * left) / d, dy / d, -dx / d); left += long / n; }
          left -= d;
        }
      };
      walk(s * 0.62, (x, y, nx, ny) => { say(x, y, h, nx, ny, 0, EDGE); if (thick) say(x, y, -h, nx, ny, 0, EDGE); });
      const up1 = thick ? Math.round(deep / s) : 0;
      if (up1 > 1) walk(s, (x, y, nx, ny) => { for (let k = 0; k < up1; k++) say(x, y, -h + ((k + 0.5) * deep) / up1, nx, ny, 0, OPEN); });
    }
  }

  function dotted(i: number, s: number): Dots {
    const p = parts[i]!, z = p[1], o: Dots = [];
    switch (p[0]) {
      case BOX: {
        const h = [z[0]! / 2, z[1]! / 2, z[2]! / 2];
        for (let a = 0; a < 3; a++) {
          const b = (a + 1) % 3, c = (a + 2) % 3, nb = Math.max(1, Math.round((2 * h[b]!) / s)), nc = Math.max(1, Math.round((2 * h[c]!) / s));
          for (const side of [-1, 1]) for (let j = 0; j < nb; j++) for (let k = 0; k < nc; k++) {
            const v = [0, 0, 0], n = [0, 0, 0];
            v[a] = side * h[a]!; n[a] = side; v[b] = h[b]! * ((2 * j + 1) / nb - 1); v[c] = h[c]! * ((2 * k + 1) / nc - 1);
            put(o, v[0]!, v[1]!, v[2]!, n[0]!, n[1]!, n[2]!, SURFACE);
          }
          const ne = Math.max(1, Math.round((2 * h[a]!) / (s * 0.62)));
          for (const sb of [-1, 1]) for (const sc of [-1, 1]) for (let j = 0; j <= ne; j++) {
            const v = [0, 0, 0], n = [0, 0, 0];
            v[a] = h[a]! * ((2 * j) / ne - 1); v[b] = sb * h[b]!; v[c] = sc * h[c]!; n[b] = sb * 0.707; n[c] = sc * 0.707;
            put(o, v[0]!, v[1]!, v[2]!, n[0]!, n[1]!, n[2]!, EDGE);
          }
        }
        return o;
      }
      case BALL: {
        const a = z[0]! / 2, b = z[1]! / 2, c = z[2]! / 2;
        if (Math.max(a, b, c) < s * 1.15) { put(o, 0, 0, 0, 0, 0, 1, DISC); return o; }
        const rows = Math.max(4, Math.round((Math.PI * (b + (a + c) / 2)) / 2 / s));
        for (let r = 0; r < rows; r++) {
          const f = (Math.PI * (r + 0.5)) / rows, n = Math.max(3, Math.round((Math.PI * (a + c) * Math.sin(f)) / s));
          for (let j = 0; j < n; j++) {
            const t = (TAU * (j + (r % 2) / 2)) / n, x = a * Math.sin(f) * Math.cos(t), y = b * Math.cos(f), w = c * Math.sin(f) * Math.sin(t), q = unit([x / (a * a), y / (b * b), w / (c * c)]);
            put(o, x, y, w, q[0], q[1], q[2], SURFACE);
          }
        }
        return o;
      }
      case CONE: lathe(o, [0, -z[1]! / 2, z[0]! / 2, -z[1]! / 2, z[2]! / 2, z[1]! / 2, 0, z[1]! / 2], s); return o;
      case RING: {
        const r = z[1]! / 2, big = Math.max(r, z[0]! / 2 - r), rows = Math.max(4, Math.round((TAU * r) / s));
        for (let k = 0; k < rows; k++) {
          const f = (TAU * k) / rows, w = big + r * Math.cos(f), n = Math.max(6, Math.round((TAU * w) / s));
          for (let j = 0; j < n; j++) { const t = (TAU * (j + (k % 2) / 2)) / n; put(o, w * Math.cos(t), r * Math.sin(f), w * Math.sin(t), Math.cos(f) * Math.cos(t), Math.sin(f), Math.cos(f) * Math.sin(t), SURFACE); }
        }
        return o;
      }
      case GEAR: {
        // Teeth to the usual measure: a tooth is as high as the gear is across for each of its teeth and two more.
        const n = z[3]!, m = z[0]! / (n + 2), top = z[0]! / 2, root = top - 2.1 * m, set = z[4] || 0, l: number[] = [];
        for (let k = 0; k < n; k++) for (const [r, f] of [[root, -0.31], [top, -0.13], [top, 0.13], [root, 0.31]] as const) l.push(r * Math.cos((TAU * (k + f)) / n + set), r * Math.sin((TAU * (k + f)) / n + set));
        const loops = [l];
        if (z[2]! > 0) { const hole: number[] = []; for (let k = 0; k < 32; k++) hole.push((z[2]! / 2) * Math.cos((TAU * k) / 32), (z[2]! / 2) * Math.sin((TAU * k) / 32)); loops.push(hole); }
        slab(o, loops, z[1]!, true, s);
        return o;
      }
      case PLATE: slab(o, p[8] || [], z[0]!, false, s); return o;
      case TURNED: {
        let l = p[8] ? p[8][0]! : [];
        if (l[1]! > l[l.length - 1]!) { const b: number[] = []; for (let k = l.length - 2; k >= 0; k -= 2) b.push(l[k]!, l[k + 1]!); l = b; }
        lathe(o, l, s);
        return o;
      }
      case TUBE: {
        const l = p[8] ? p[8][0]! : [], len = lengths(l), long = len[len.length - 1]!, r = z[0]! / 2, thin = r < s * 0.4, step = thin ? s * 0.7 : s, n = Math.max(2, Math.round(long / step));
        const near = Math.hypot(l[0]! - l[l.length - 3]!, l[1]! - l[l.length - 2]!, l[2]! - l[l.length - 1]!) < r + 1e-6;
        let side: V3 = [0, 0, 0];
        for (let k = 0; k <= n; k++) {
          if (near && k === n) break;
          const { p: q, k: seg } = along(l, len, (long * k) / n), a = (seg - 1) * 3, d = unit([l[a + 3]! - l[a]!, l[a + 4]! - l[a + 1]!, l[a + 5]! - l[a + 2]!]);
          if (thin) { put(o, q[0], q[1], q[2], 0, 0, 1, EDGE); continue; }
          // The ring's own first dot is carried along the path, so the rows run straight and do not wind.
          const was = side[0] || side[1] || side[2] ? side : unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
          const off = was[0] * d[0] + was[1] * d[1] + was[2] * d[2];
          side = unit([was[0] - d[0] * off, was[1] - d[1] * off, was[2] - d[2] * off]);
          const other = cross(d, side), c = Math.max(4, Math.round((TAU * r) / s)), end = !near && (k === 0 || k === n);
          for (let j = 0; j < c; j++) {
            const t = (TAU * (j + (k % 2) / 2)) / c, u = Math.cos(t), v = Math.sin(t), nx = side[0] * u + other[0] * v, ny = side[1] * u + other[1] * v, nz = side[2] * u + other[2] * v;
            put(o, q[0] + nx * r, q[1] + ny * r, q[2] + nz * r, nx, ny, nz, end ? EDGE : SURFACE);
          }
          if (end) for (let w = r - s; w > s * 0.3; w -= s) { const m = Math.max(3, Math.round((TAU * w) / s)), to = k ? 1 : -1; for (let j = 0; j < m; j++) { const t = (TAU * j) / m, u = Math.cos(t) * w, v = Math.sin(t) * w; put(o, q[0] + side[0] * u + other[0] * v, q[1] + side[1] * u + other[1] * v, q[2] + side[2] * u + other[2] * v, d[0] * to, d[1] * to, d[2] * to, SURFACE); } }
        }
        return o;
      }
      case SHEET: {
        if (!p[9]) return o;
        const [a, ys] = p[9], b = ys.length / a, nu = Math.max(4, Math.round(z[0]! / s)), nv = Math.max(4, Math.round(z[1]! / s));
        const high = (u: number, v: number): number => {
          const x = Math.min(a - 1.0001, Math.max(0, u * (a - 1))), y = Math.min(b - 1.0001, Math.max(0, v * (b - 1))), i0 = Math.floor(x), j0 = Math.floor(y), f = x - i0, g = y - j0;
          return (ys[j0 * a + i0]! * (1 - f) + ys[j0 * a + i0 + 1]! * f) * (1 - g) + (ys[(j0 + 1) * a + i0]! * (1 - f) + ys[(j0 + 1) * a + i0 + 1]! * f) * g;
        };
        const e = 0.5 / Math.max(a, b);
        for (let j = 0; j <= nv; j++) for (let k = 0; k <= nu; k++) {
          const u = k / nu, v = j / nv, q = unit([-(high(u + e, v) - high(u - e, v)) / (2 * e * z[0]!), 1, -(high(u, v + e) - high(u, v - e)) / (2 * e * z[1]!)]);
          put(o, (u - 0.5) * z[0]!, high(u, v), (v - 0.5) * z[1]!, q[0], q[1], q[2], j === 0 || j === nv || k === 0 || k === nu ? EDGE : OPEN);
        }
        return o;
      }
      case ROD: {
        const r = z[0]! / 2, m = whole(i, 0, 0), long = Math.hypot(m[1]!, m[5]!, m[9]!), thin = r < s * 0.4, n = Math.max(2, Math.round(long / (thin ? s * 0.7 : s))), c = Math.max(4, Math.round((TAU * r) / s));
        for (let k = 0; k <= n; k++) {
          if (thin) { put(o, 0, k / n, 0, 0, 0, 1, EDGE); continue; }
          for (let j = 0; j < c; j++) { const t = (TAU * (j + (k % 2) / 2)) / c; put(o, r * Math.cos(t), k / n, r * Math.sin(t), Math.cos(t), 0, Math.sin(t), SURFACE); }
        }
        return o;
      }
      case BEADS: put(o, 0, 0, 0, 0, 0, 1, DISC); return o;
      default: return o;
    }
  }

  // ------------------------------------------------------------ everything that is drawn, and how big it is over a whole round
  const things: Array<{ i: number; copy: number; bead: number }> = [];
  parts.forEach((p, i) => {
    if (p[0] === POINT) return;
    const copies = p[12] && p[0] !== ROD ? p[12][0] : 1;
    for (let c = 0; c < copies; c++) for (let b = 0; b < (p[0] === BEADS ? p[1][1]! : 1); b++) things.push({ i, copy: c, bead: b });
  });
  const moves = parts.some((p) => (p[11] && p[11].length) || (p[0] === BEADS && p[1][2]));
  setNow(0);
  // The parts first at a rough measure: from where they go in one round, how much room the thing takes, and how much of it there is.
  let big = 0;
  for (const t of things) { const m = whole(t.i, t.copy, t.bead), z = parts[t.i]![1]; big = Math.max(big, Math.hypot(m[3]!, m[7]!, m[11]!) + Math.max(parts[t.i]![0] === ROD ? 0 : Math.max(...z.slice(0, 3)), ...(parts[t.i]![8] ? (parts[t.i]![8] as number[][]).flat().map(Math.abs) : [0]))); }
  const rough = (big || 1) / 28;
  const first = parts.map((_p, i) => dotted(i, rough));
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], reach: number[] = [];
  let area = 0;
  for (const t of things) { const d = first[t.i]!; for (let k = 6; k < d.length; k += 7) if (d[k] === SURFACE) area += 1; else if (d[k] === OPEN) area += 2; }
  area *= rough * rough;
  for (let step = 0; step < (moves ? 24 : 1); step++) {
    setNow(step / 24);
    for (const t of things) {
      const m = whole(t.i, t.copy, t.bead), d = first[t.i]!;
      for (let k = 0; k < d.length; k += 7 * Math.max(1, Math.floor(d.length / 7 / 60))) {
        const x = m[0]! * d[k]! + m[1]! * d[k + 1]! + m[2]! * d[k + 2]! + m[3]!, y = m[4]! * d[k]! + m[5]! * d[k + 1]! + m[6]! * d[k + 2]! + m[7]!, z = m[8]! * d[k]! + m[9]! * d[k + 1]! + m[10]! * d[k + 2]! + m[11]!;
        reach.push(x, y, z);
        if (x < lo[0]!) lo[0] = x; if (x > hi[0]!) hi[0] = x; if (y < lo[1]!) lo[1] = y; if (y > hi[1]!) hi[1] = y; if (z < lo[2]!) lo[2] = z; if (z > hi[2]!) hi[2] = z;
      }
    }
  }
  if (!reach.length) { lo.fill(0); hi.fill(0); }
  const mid = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2], tall = (hi[1]! - lo[1]!) / 2;
  let wide = 1e-6;
  for (let k = 0; k < reach.length; k += 3) wide = Math.max(wide, Math.hypot(reach[k]! - mid[0]!, reach[k + 2]! - mid[2]!));
  const far = Math.max(wide, tall, 1e-6), eye = far * 5.2, tagged = parts.some((p) => p[7]);
  // How many points of canvas one of its units is, from where the eye is tipped to: it always fits, whichever way it is turned.
  const fit = (pitch: number): number => {
    const c = Math.abs(Math.cos(pitch)), s = Math.abs(Math.sin(pitch)), near = 1 + wide / eye;
    return Math.min((W / 2 - (tagged ? 26 : 8)) / (wide * near), (H / 2 - 9) / ((tall * c + wide * s) * near || 1));
  };
  const home = fit(spec.v[1] * RAD);
  // Dots as close as the picture can have them: nearer on a small thing, further apart on one with a lot of surface.
  let pitchPx = Math.min(want < 1_000 ? 13 : 8.5, Math.max(3.3, Math.sqrt((area * home * home) / 2 / want)));
  if (area && area * home * home > 9_000 * pitchPx * pitchPx) pitchPx = Math.sqrt((area * home * home) / 9_000);
  const s = pitchPx / home;
  setNow(0);
  const cloud = parts.map((_p, i) => new Float32Array(dotted(i, s)));
  // Where a name points: the middle of what the part looks like, which is not always where it is said to be (a sail, a handle); on a line
  // or a ring, whose middle is empty, the nearest of it. And how far the part goes from there.
  const heart = parts.map((p, i): number[] | null => {
    const d = cloud[i]!, n = d.length / 7, h = [0, 0, 0, 0];
    if (!p[7] || !n) return null;
    for (let q = 0; q < d.length; q += 7) { h[0]! += d[q]! / n; h[1]! += d[q + 1]! / n; h[2]! += d[q + 2]! / n; }
    if (p[0] === RING || p[0] === TUBE) {
      let best = 1e18, at = 0;
      for (let q = 0; q < d.length; q += 7) { const w = Math.hypot(d[q]! - h[0]!, d[q + 1]! - h[1]!, d[q + 2]! - h[2]!); if (w < best) { best = w; at = q; } }
      h[0] = d[at]!; h[1] = d[at + 1]!; h[2] = d[at + 2]!; h[3] = p[1][p[0] === RING ? 1 : 0]! / 2;
    } else if (n === 1) h[3] = p[1][0]! / 2;
    else if (p[0] === ROD) h[3] = p[1][0]! / 2;
    else for (let q = 0; q < d.length; q += 7) h[3] = Math.max(h[3]!, Math.hypot(d[q]! - h[0]!, d[q + 1]! - h[1]!, d[q + 2]! - h[2]!));
    return h;
  });
  /** A ring looks the same however far it has turned on its own axis: its name stays put, and does not chase a place on the rim. */
  const still = (i: number): Mat => {
    const p = parts[i]!, own = mul(TURN[i]!, LIE[i]!);
    let by = 0;
    if (p[0] === RING) for (const v of p[11] || []) if (v[0] === 0 && !v[5]) {
      const a = unit(v[1]), d = a[0] * own[1]! + a[1] * own[5]! + a[2] * own[9]!;
      if (Math.abs(d) > 0.999) by -= Math.sign(d) * TAU * v[2] * now;
    }
    return by ? round([0, 1, 0], by) : ONE;
  };
  let dots = 0;
  for (const t of things) dots += cloud[t.i]!.length / 7;
  const floor: number[] = [];
  if (spec.g) for (let r = s; r < wide * 1.12; r += s) { const n = Math.round((TAU * r) / s); for (let j = 0; j < n; j++) floor.push(r * Math.cos((TAU * j) / n) + mid[0]!, r * Math.sin((TAU * j) / n) + mid[2]!, 1 - r / (wide * 1.12)); }
  dots += floor.length / 3;

  // ------------------------------------------------------------ one moment
  const out = new Float32Array(dots * 5);
  const CELL = Math.max(1.6, pitchPx * 0.45), gw = Math.ceil(W / CELL) + 2, gh = Math.ceil(H / CELL) + 2, grid = new Float32Array(gw * gh);
  // Where each dot landed, kept from the first pass (which lays the grid) for the second (which reads it).
  const seen = new Float32Array(dots * 6), kind = new Uint8Array(dots), whose = new Uint16Array(dots);
  const LIGHT = unit([-0.5, 0.78, 0.62]);
  const INK = [1, 0.62, 0.34, 0.34], GLASS = 3, rnd = (k: number): number => { const v = Math.sin(k * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const named: Array<{ text: string; x: number; y: number; r: number; back: boolean }> = [];

  function frame(o: SolidFrame): number {
    setNow(o.at);
    const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch), k = fit(o.pitch) * (o.zoom ?? 1), px = pitchPx * (k / home);
    // To the eye: turned about its upright, then tipped; the middle of the thing is the middle of the canvas.
    const view: Mat = mul([cy, 0, sy, 0, sp * sy, cp, -sp * cy, 0, -cp * sy, sp, cp * cy, 0], move([-mid[0]!, -mid[1]!, -mid[2]!]));
    grid.fill(-1e9);
    const span = Math.max(1, Math.ceil((px * 0.72) / CELL));
    let n = 0;
    for (const t of things) {
      const m = mul(view, whole(t.i, t.copy, t.bead)), d = cloud[t.i]!, clear = parts[t.i]![6] === GLASS;
      for (let q = 0; q < d.length; q += 7) {
        const x = d[q]!, y = d[q + 1]!, w = d[q + 2]!, what = d[q + 6]!;
        let nx = m[0]! * d[q + 3]! + m[1]! * d[q + 4]! + m[2]! * d[q + 5]!, ny = m[4]! * d[q + 3]! + m[5]! * d[q + 4]! + m[6]! * d[q + 5]!, nz = m[8]! * d[q + 3]! + m[9]! * d[q + 4]! + m[10]! * d[q + 5]!;
        const X = m[0]! * x + m[1]! * y + m[2]! * w + m[3]!, Y = m[4]! * x + m[5]! * y + m[6]! * w + m[7]!, Z = m[8]! * x + m[9]! * y + m[10]! * w + m[11]!;
        if (what === SURFACE || what === OPEN) {
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l; ny /= l; nz /= l;
          // Towards the eye, which is a point and not a direction: a face seen edge on goes as it should.
          const facing = nz * eye - nx * X - ny * Y - nz * Z;
          if (facing < 0) { if (what === SURFACE) continue; nx = -nx; ny = -ny; nz = -nz; }
        }
        const f = (k * eye) / (eye - Z), sx = W / 2 + X * f, y2 = H / 2 - Y * f;
        if (sx < -9 || y2 < -9 || sx > W + 9 || y2 > H + 9) continue;
        if (!clear && (what === SURFACE || what === OPEN)) {
          const gx = sx / CELL + 1, gy = y2 / CELL + 1, ix = Math.floor(gx), iy = Math.floor(gy), lean = 1 / Math.max(0.3, nz), reachOf = (px * 0.72) / CELL;
          for (let b = Math.max(0, iy - span); b <= Math.min(gh - 1, iy + span); b++) for (let a = Math.max(0, ix - span); a <= Math.min(gw - 1, ix + span); a++) {
            const dx = a + 0.5 - gx, dy = b + 0.5 - gy;
            if (dx * dx + dy * dy > reachOf * reachOf) continue;
            const deep = Z - ((nx * dx - ny * dy) * CELL * lean) / f, c = b * gw + a;
            if (deep > grid[c]!) grid[c] = deep;
          }
        }
        seen[n * 6] = sx; seen[n * 6 + 1] = y2; seen[n * 6 + 2] = Z; seen[n * 6 + 3] = nx; seen[n * 6 + 4] = ny; seen[n * 6 + 5] = nz;
        kind[n] = what; whose[n] = t.i;
        n += 1;
      }
    }
    let c = 0;
    const slack = s * 0.95, draw = (x: number, y: number, r: number, ink: number): void => {
      const away = Math.min(1, Math.hypot(x - W / 2, y - H / 2) / (Math.min(W, H) / 2));
      if (o.born !== undefined && o.born < 2) {
        // Coming in: every dot on its own spring, from near the middle and a little astray, home.
        const t = Math.max(0, o.born - rnd(c) * 0.16 - away * 0.22), g = 1 - Math.exp(-6.5 * t) * Math.cos(10 * t);
        x = W / 2 + (x - W / 2) * (0.35 + 0.65 * g) + (rnd(c + 7) - 0.5) * 70 * (1 - g); y = H / 2 + (y - H / 2) * (0.35 + 0.65 * g) + (rnd(c + 13) - 0.5) * 70 * (1 - g);
        ink *= Math.min(1, t * 9);
      }
      if (o.tap && o.tap.ago < 1.4) {
        const dx = x - o.tap.x, dy = y - o.tap.y, d = Math.hypot(dx, dy) || 1, t = o.tap.ago - d / 700;
        if (t > 0) { const g = 15 * Math.exp(-d / 95) * Math.exp(-4.6 * t) * Math.sin(17 * t); x += (dx / d) * g; y += (dy / d) * g; }
      }
      if (ink < 0.02) return;
      out[c * 5] = x; out[c * 5 + 1] = y; out[c * 5 + 2] = r; out[c * 5 + 3] = ink; out[c * 5 + 4] = away;
      c += 1;
    };
    if (floor.length && sp > 0) {
      for (let q = 0; q < floor.length; q += 3) {
        const x = floor[q]!, y = lo[1]!, w = floor[q + 1]!, X = view[0]! * x + view[2]! * w + view[3]! + view[1]! * y, Y = view[4]! * x + view[5]! * y + view[6]! * w + view[7]!, Z = view[8]! * x + view[9]! * y + view[10]! * w + view[11]!;
        const f = (k * eye) / (eye - Z), sx = W / 2 + X * f, y2 = H / 2 - Y * f, a = Math.floor(sx / CELL + 1), b = Math.floor(y2 / CELL + 1);
        if (a < 0 || b < 0 || a >= gw || b >= gh || grid[b * gw + a]! > Z + slack) continue;
        draw(sx, y2, px * 0.15, 0.34 * floor[q + 2]! * Math.min(1, sp * 4));
      }
    }
    for (let j = 0; j < n; j++) {
      const x = seen[j * 6]!, y = seen[j * 6 + 1]!, Z = seen[j * 6 + 2]!, a = Math.floor(x / CELL + 1), b = Math.floor(y / CELL + 1), what = kind[j]!, p = parts[whose[j]!]!;
      if (a >= 0 && b >= 0 && a < gw && b < gh && grid[b * gw + a]! > Z + slack) continue;
      const tone = INK[p[6]]!, back = 1 - 0.3 * Math.min(1, Math.max(0, 0.5 - Z / (2 * far))), f = eye / (eye - Z);
      if (what === EDGE) { draw(x, y, px * 0.215 * f, Math.min(1, tone * 1.05) * back); continue; }
      if (what === DISC) { draw(x, y, Math.max(2, px * 0.34, Math.min(15, (p[1][0]! / 2) * k * f)), tone * back); continue; }
      const glass = p[6] === GLASS, nx = seen[j * 6 + 3]!, ny = seen[j * 6 + 4]!, nz = seen[j * 6 + 5]!, lit = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]), rim = 1 - Math.max(0, nz);
      // Glass covers nothing and is drawn by its outline alone: faint where it is looked through, there where it turns away.
      if (glass) { draw(x, y, px * (0.11 + 0.08 * rim * rim) * f, back * (0.1 + 0.42 * rim * rim)); continue; }
      const dark = Math.min(1, Math.max(1 - 0.94 * lit, rim * rim * rim * 0.9));
      draw(x, y, px * (0.13 + 0.22 * dark) * f, tone * back * (0.4 + 0.6 * dark));
    }
    named.length = 0;
    if (tagged) for (const t of things) {
      const text = parts[t.i]![7], h = heart[t.i];
      if (!text || !h || t.copy || t.bead) continue;
      const m = mul(mul(view, whole(t.i, 0, 0)), still(t.i)), X = m[0]! * h[0]! + m[1]! * h[1]! + m[2]! * h[2]! + m[3]!, Y = m[4]! * h[0]! + m[5]! * h[1]! + m[6]! * h[2]! + m[7]!, Z = m[8]! * h[0]! + m[9]! * h[1]! + m[10]! * h[2]! + m[11]!, f = (k * eye) / (eye - Z);
      const x = W / 2 + X * f, y = H / 2 - Y * f, a = Math.floor(x / CELL + 1), b = Math.floor(y / CELL + 1);
      // Behind something: whatever is drawn there is nearer than this part's own front could be.
      named.push({ text, x, y, r: h[3]! * f, back: a >= 0 && b >= 0 && a < gw && b < gh && grid[b * gw + a]! > Z + h[3]! * 1.05 + slack });
    }
    return c;
  }
  return { frame, out, tags: () => named, pitchPx, dots, moves };
}
