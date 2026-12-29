/**
 * THE MEASUREMENTS THAT KEEP A DUB TRUE TO ITS CLIP (src/cinema/dub/signal.ts): levels counted over speech only, where a voice is, a
 * voice's recorded colour and the correction toward it, how two sounds line up, the crossfade, and whether a lip-synced shot is the same
 * footage with only its mouth changed.
 */
import { describe, expect, it } from "vitest";
import {
  activeRmsDb, activeSpans, bandsOf, BANDS, eqFilter, eqMatch, envelope, fft, gainOf, lagOf, maskPcm, readSync, rmsDb, syncVerdict, MOUTH_BOX_MAX,
} from "../src/cinema/dub/signal.js";

const RATE = 16000;
const tone = (seconds: number, hz: number, amp: number, rate = RATE): Float32Array => {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
};
const join = (...xs: Float32Array[]): Float32Array => {
  const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of xs) { out.set(x, at); at += x.length; }
  return out;
};

describe("levels", () => {
  it("measures a sine's level and ignores the pauses inside a line", () => {
    expect(rmsDb(tone(1, 440, 1), RATE)!).toBeCloseTo(-3.01, 1);
    const withGap = join(tone(0.5, 440, 0.5), new Float32Array(RATE), tone(0.5, 440, 0.5));
    expect(rmsDb(withGap, RATE)!).toBeLessThan(-11);
    expect(activeRmsDb(withGap, RATE)!).toBeCloseTo(-9.03, 0);
    expect(activeRmsDb(new Float32Array(RATE), RATE)).toBeNull();
  });

  it("finds where a voice is, bridging short gaps and dropping scraps", () => {
    const noise = (s: number) => { const x = new Float32Array(Math.round(s * RATE)); for (let i = 0; i < x.length; i++) x[i] = (Math.sin(i * 78.233) * 43758.5453 % 1) * 0.0005; return x; };
    const sig = join(noise(1), tone(1, 300, 0.3), noise(0.1), tone(0.5, 300, 0.3), noise(1), tone(0.04, 300, 0.3), noise(1));
    const spans = activeSpans(sig, RATE);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.from).toBeCloseTo(1, 1);
    expect(spans[0]!.to).toBeCloseTo(2.6, 1);
  });
});

describe("colour", () => {
  it("transforms a pure tone to one bin", () => {
    const n = 64;
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.cos((2 * Math.PI * 5 * i) / n);
    fft(re, im);
    expect(Math.hypot(re[5]!, im[5]!)).toBeCloseTo(32, 5);
    expect(Math.hypot(re[6]!, im[6]!)).toBeLessThan(1e-9);
  });

  it("puts a tone's power in its band", () => {
    const b = bandsOf(tone(2, 1000, 0.3, 24000), 24000)!;
    const at = BANDS.indexOf(1000);
    expect(b.indexOf(Math.max(...b))).toBe(at);
    expect(bandsOf(tone(0.1, 1000, 0.3, 24000), 24000)).toBeNull();
  });

  it("corrects toward the target's shape, not its level, gently and within bounds", () => {
    const target = BANDS.map((_, i) => (i < 10 ? -30 : -40));
    const have = BANDS.map(() => -20);
    const g = eqMatch(target, have);
    expect(g.slice(0, 8).every((x) => x > 0)).toBe(true);
    expect(g.slice(12).every((x) => x < 0)).toBe(true);
    expect(Math.abs(g.reduce((s, x) => s + x, 0) / g.length)).toBeLessThan(0.5);
    expect(g.every((x) => Math.abs(x) <= 8)).toBe(true);
    expect(eqMatch(BANDS.map(() => -30), BANDS.map(() => -10))).toEqual(BANDS.map(() => 0));
    expect(eqFilter(BANDS.map(() => 0))).toBe("");
    expect(eqFilter(g)).toMatch(/^firequalizer=gain_entry='entry\(100,[-0-9.]+\);.*entry\(10000,[-0-9.]+\)'$/);
  });
});

describe("alignment and the crossfade", () => {
  it("finds how late one sound is behind another, and the level between them", () => {
    const base = new Float32Array(RATE * 4);
    for (let i = 0; i < base.length; i++) base[i] = Math.sin((2 * Math.PI * 200 * i) / RATE) * (0.2 + 0.2 * Math.sin((2 * Math.PI * 1.3 * i) / RATE) ** 2 + (i % 7919 < 900 ? 0.3 : 0));
    const late = new Float32Array(base.length);
    const shift = Math.round(0.04 * RATE);
    for (let i = shift; i < base.length; i++) late[i] = base[i - shift]! * 0.5;
    const a = envelope(base, RATE, 500), b = envelope(late, RATE, 500);
    const { lag, corr } = lagOf(a, b, 75);
    expect(lag).toBe(20);
    expect(corr).toBeGreaterThan(0.95);
    expect(gainOf(a, b, lag)).toBeCloseTo(6.02, 0);
  });

  it("is 1 inside each span, 0 well outside, ramping just outside the edges", () => {
    const m = maskPcm([{ from: 1, to: 2 }], 3, 1000, 0.1);
    expect(m[1500]).toBe(1);
    expect(m[1000]).toBe(1);
    expect(m[2000]).toBe(1);
    expect(m[950]).toBeCloseTo(0.5, 1);
    expect(m[500]).toBe(0);
    expect(m[2500]).toBe(0);
  });
});

describe("a lip-synced shot against its original", () => {
  const W = 60, H = 40;
  const frames = (n: number, f: (i: number, x: number, y: number) => number): Uint8Array[] =>
    Array.from({ length: n }, (_, i) => { const a = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = Math.max(0, Math.min(255, Math.round(f(i, x, y)))); return a; });
  const scene = (i: number, x: number, y: number) => 100 + 60 * Math.sin(x / 5 + i / 3) + 40 * Math.cos(y / 4 - i / 5);

  it("finds the mouth box and passes footage changed only there", () => {
    const orig = frames(30, scene);
    const synced = frames(30, (i, x, y) => scene(i, x, y) + (x >= 25 && x < 35 && y >= 25 && y < 32 ? 40 * Math.sin(i) + 30 : 0) + ((x * 7 + y * 3 + i) % 3) - 1);
    const r = readSync(orig, synced, W, H);
    expect(r.offset).toBe(0);
    expect(r.box).not.toBeNull();
    expect(r.box!.x).toBeLessThanOrEqual(25 / W);
    expect(r.box!.x + r.box!.w).toBeGreaterThanOrEqual(35 / W);
    expect(r.box!.w * r.box!.h).toBeLessThan(MOUTH_BOX_MAX);
    expect(r.outside).toBeLessThan(2);
    expect(syncVerdict(r)).toEqual({ ok: true });
  });

  it("lines up a shot that comes back a frame late", () => {
    const orig = frames(30, scene);
    const synced = frames(31, (i, x, y) => scene(i - 1, x, y) + (x >= 25 && x < 35 && y >= 25 && y < 32 ? 50 : 0));
    const r = readSync(orig, synced, W, H);
    expect(r.offset).toBe(1);
    expect(syncVerdict(r).ok).toBe(true);
  });

  it("refuses a shot redrawn everywhere, one recoloured, and one where nothing changed", () => {
    const orig = frames(20, scene);
    const redrawn = readSync(orig, frames(20, (i, x, y) => 255 - scene(i, x, y)), W, H);
    expect(syncVerdict(redrawn).ok).toBe(false);
    const graded = readSync(orig, frames(20, (i, x, y) => scene(i, x, y) * 1.08 + 4 + (x >= 25 && x < 35 && y >= 25 && y < 32 ? 50 : 0)), W, H);
    expect(syncVerdict(graded)).toMatchObject({ ok: false });
    const same = readSync(orig, frames(20, scene), W, H);
    expect(same.box).toBeNull();
    expect(syncVerdict(same)).toEqual({ ok: false, why: "the lip-sync did not change the mouth" });
  });
});
