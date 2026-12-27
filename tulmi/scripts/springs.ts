/**
 * FROM POSES TO MOVEMENT, for everything of Xobe's that is made ahead (call3d.ts, wait3d.ts). What is written there are the poses he passes
 * through; here every number of them is drawn to the next as by a spring, he breathes, and his eyes are never quite still.
 */
export type Hand = [number, number, number, number?];
export interface Pose {
  /** smile (-1 to 1), how open, how wide. */ mouth?: [number, number, number];
  blink?: number; happy?: number; look?: [number, number]; brow?: [number, number]; nod?: number; turn?: number; tilt?: number;
  hop?: number; lean?: number; perk?: number; breath?: number; lag?: number; l?: Hand; r?: Hand;
}
/** His hands at rest, one on the other. */
export const LAP = { l: [-.50, -1.72, .5, 1.62] as Hand, r: [.50, -1.80, -.5, 1.66] as Hand };
export type Strip = Array<[Pose, number]>;

/** Pictures a second in a loop. The strips above are written in twelfths. */
export const FPS = 10;
/** Every number of a pose that moves, and how quickly it answers (turns a second), and how firmly it stops (1: with no swing). */
const WAYS: Array<{ of: (p: Pose) => number[]; quick: number; firm: number }> = [
  { of: (p) => p.mouth ?? [.7, 0, .6], quick: 5, firm: 1 },
  { of: (p) => p.look ?? [0, 0], quick: 6, firm: 1 },
  { of: (p) => [p.happy ?? 0], quick: 5, firm: 1 },
  { of: (p) => p.brow ?? [0, 0], quick: 3, firm: .9 },
  { of: (p) => [p.nod ?? 0, p.turn ?? 0, p.tilt ?? 0, p.lean ?? 0], quick: 2.1, firm: .72 },
  { of: (p) => [p.hop ?? 0, p.perk ?? 0], quick: 2.8, firm: .62 },
  { of: (p) => { const h = p.l ?? LAP.l; return [h[0], h[1], h[2], h[3] ?? 1.25]; }, quick: 2.2, firm: .70 },
  { of: (p) => { const h = p.r ?? LAP.r; return [h[0], h[1], h[2], h[3] ?? 1.25]; }, quick: 2.2, firm: .70 },
];
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
/** A strip as pictures: each number is drawn to its pose as by a spring, round and round until the end runs into the beginning. */
export function move(strip: Strip, seed: number): Pose[] {
  const long = strip.reduce((a, [, n]) => a + n, 0) / 12, n = Math.round(long * FPS), SUB = 24, dt = 1 / FPS / SUB;
  const key = (t: number): Pose => { let k = ((t % long) + long) % long * 12; for (const [p, d] of strip) { if (k < d) return p; k -= d; } return strip[0]![0]; };
  // Small glances: a living eye moves a little a few times a second, and holds.
  let s = seed * 7919 + 17;
  const chance = (): number => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const glances = Array.from({ length: Math.max(1, Math.round(long / .7)) }, () => [(chance() - .5) * .26, (chance() - .5) * .16] as const);
  const at = WAYS.map((w) => w.of(key(0)).map((x) => ({ x, v: 0 })));
  const out: Pose[] = [];
  for (let i = -2 * n; i < n; i += 1) {
    if (i >= 0) {
      const [mouth, look, [happy], brow, [nod, turn, tilt, lean], [hop, perk], l, r] = at.map((w) => w.map((c) => r3(c.x))) as number[][] as [number[], number[], [number], number[], number[], number[], number[], number[]];
      const swing = at[4]!, breaths = Math.round(long / 3);
      // A blink: shut quickly, opened a little slower, each on the picture nearest to where it is written.
      let blink = 0, k = 0;
      for (const [p, d] of strip) {
        if ((p.blink ?? 0) >= 1) { const c = Math.round(k / 12 * FPS), off = ((i - c) % n + n) % n; blink = Math.max(blink, off < Math.max(1, Math.round((d - 1) / 12 * FPS)) ? 1 : off === n - 1 || off === Math.max(1, Math.round((d - 1) / 12 * FPS)) ? .5 : 0); }
        k += d;
      }
      out.push({ mouth: mouth as [number, number, number], look: look as [number, number], happy: Math.min(1, Math.max(0, happy!)), brow: brow as [number, number], nod, turn, tilt, lean, hop, perk, l: l as Hand, r: r as Hand, ...(blink ? { blink } : {}),
        breath: breaths ? r3(.5 - .5 * Math.cos(2 * Math.PI * breaths * i / n)) : 0, lag: r3(Math.max(-1.4, Math.min(1.4, -(swing[2]!.v + .6 * swing[1]!.v + .8 * swing[3]!.v) * .16))) });
    }
    for (let j = 0; j < SUB; j += 1) {
      const t = (i + j / SUB) / FPS, p = key(t), g = glances[Math.floor(((t % long) + long) % long / long * glances.length)]!;
      WAYS.forEach((w, a) => w.of(p).forEach((to, b) => {
        const c = at[a]![b]!, o = 2 * Math.PI * w.quick, aim = a === 1 ? to + g[b]! : to;
        c.v += (o * o * (aim - c.x) - 2 * w.firm * o * c.v) * dt;
        c.x += c.v * dt;
      }));
    }
  }
  return out;
}
