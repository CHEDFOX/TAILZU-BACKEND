/**
 * WHAT THE EDITOR SHOWS OF A VIDEO OR A SOUND (docs/edit.md "By hand"): a strip of frames and where its shots begin, the shape of its
 * sound, and a song's parts. Worked out once for each version, in the background, by arithmetic alone: nothing is sent anywhere.
 *
 *   studyOf     all of it, for one version
 *   partsOf     where a piece of music turns into another part (pure): each second is compared with the ones before and after it
 *   namesFrom   the parts' own names and times, when the song model wrote them down
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, inFolder, run, sceneCuts } from "../ffmpeg.js";
import { pcm } from "../dub/sound.js";
import { extOf } from "../media.js";
import type { EditKind, Study, StudyPart, Work } from "./types.js";

const RATE = 8000;
/** How many heights the wave is drawn with, and the letters they are sent as: 0 to 35. */
export const PEAKS = 240;
const TILE_H = 200;
const COLS = 6;
const MOST_CUTS = 60;

/** The frames of a video, evenly spread, on one picture. */
async function strip(w: Work): Promise<{ bytes: Buffer; n: number; cols: number } | null> {
  const n = w.seconds > 12 ? 24 : 12;
  return inFolder(async (dir) => {
    const src = join(dir, `in.${extOf(w.type)}`), out = join(dir, "strip.jpg");
    await writeFile(src, w.bytes);
    const every = Math.max(0.04, w.seconds / n);
    const r = await run("ffmpeg", [...COMMON, "-i", src, "-an", "-vf", `fps=${(1 / every).toFixed(5)}:start_time=0:round=up,scale=-2:${TILE_H},tpad=stop_mode=clone:stop=${n},trim=end_frame=${n},tile=${COLS}x${n / COLS}`, "-frames:v", "1", "-q:v", "5", "-y", out], 5 * 60_000);
    if (r.code !== 0) return null;
    return { bytes: await readFile(out), n, cols: COLS };
  }).catch(() => null);
}

/** The loudness of the sound along its length, as one letter a step. */
export function peaksOf(x: Float32Array, n = PEAKS): string {
  const each = Math.max(1, Math.floor(x.length / n));
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0;
    const from = i * each, to = Math.min(x.length, from + each);
    for (let j = from; j < to; j++) s += x[j]! * x[j]!;
    v.push(Math.sqrt(s / Math.max(1, to - from)));
  }
  const top = Math.max(1e-4, ...v);
  return v.map((k) => Math.round(35 * Math.sqrt(k / top)).toString(36)).join("");
}

const FFT = 1024;
/** The strength of each of eight bands of pitch in one window (a plain radix-2 transform). */
function bands(x: Float32Array, at: number): number[] {
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  for (let i = 0; i < FFT; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]!; re[i] = re[j]!; re[j] = t; }
  }
  for (let len = 2; len <= FFT; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < FFT; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2;
        const xr = re[q]! * c - im[q]! * s, xi = re[q]! * s + im[q]! * c;
        re[q] = re[p]! - xr; im[q] = im[p]! - xi; re[p] = re[p]! + xr; im[p] = im[p]! + xi;
      }
    }
  }
  const edge = [2, 6, 13, 26, 51, 102, 192, 320, 512];
  return edge.slice(0, -1).map((from, b) => { let e = 0; for (let i = from; i < edge[b + 1]!; i++) e += re[i]! ** 2 + im[i]! ** 2; return Math.log10(1e-6 + e); });
}

/** The shortest part worth a block of its own, and the most of them. */
const SHORTEST = 7;
const MOST_PARTS = 14;
const LOOK_SECONDS = 8;

/** Where one part ends and the next begins, in seconds. A short sound, and one that never changes, has none. */
export function partsOf(x: Float32Array, rate = RATE): number[] {
  const seconds = Math.floor(x.length / rate);
  if (seconds < SHORTEST * 3) return [];
  const f: number[][] = [];
  for (let s = 0; s < seconds; s++) {
    const sum = new Array<number>(8).fill(0);
    const steps = 6;
    for (let k = 0; k < steps; k++) bands(x, s * rate + Math.floor((k * (rate - FFT)) / (steps - 1))).forEach((v, i) => { sum[i]! += v / steps; });
    f.push(sum);
  }
  const mean = (a: number, b: number): number[] => f.slice(a, b).reduce((m, v) => m.map((y, i) => y + v[i]! / (b - a)), new Array<number>(8).fill(0));
  const change = f.map((_, s) => {
    const n = Math.min(LOOK_SECONDS, s, seconds - s);
    if (n < 3) return 0;
    const a = mean(s - n, s), b = mean(s, s + n);
    return Math.sqrt(a.reduce((t, v, i) => t + (v - b[i]!) ** 2, 0) / 8);
  });
  const sorted = [...change].sort((a, b) => a - b), usual = sorted[Math.floor(seconds / 2)]!;
  const floor = Math.max(0.12, usual * 1.35);
  const out: number[] = [];
  for (const s of change.map((_, i) => i).filter((i) => change[i]! >= floor).sort((a, b) => change[b]! - change[a]!)) {
    if (out.length >= MOST_PARTS - 1) break;
    if (s >= SHORTEST && seconds - s >= SHORTEST && out.every((t) => Math.abs(t - s) >= SHORTEST)) out.push(s);
  }
  return out.sort((a, b) => a - b);
}

/** The parts the song model wrote down ("[Chorus] 0:32 to 0:48", "0:32 [Chorus]"), when it gave their times and they fit the song. */
export function namesFrom(plan: string, seconds: number): StudyPart[] {
  const at: { name: string; from: number }[] = [];
  for (const line of plan.split("\n")) {
    const name = /[[(]([\p{L}][^\])\d]{1,24}?)\s*\d*[\])]/u.exec(line)?.[1]?.trim(), t = /\b(\d{1,2}):(\d{2})\b/.exec(line);
    if (name && t) at.push({ name: name.replace(/^./, (c) => c.toUpperCase()), from: Number(t[1]) * 60 + Number(t[2]) });
  }
  if (at.length < 2 || at.some((p, i) => p.from >= seconds || (i > 0 && p.from <= at[i - 1]!.from))) return [];
  at[0]!.from = 0;
  return at.map((p, i) => ({ name: p.name, from: p.from, to: at[i + 1]?.from ?? seconds }));
}

export async function studyOf(kind: EditKind, w: Work, plan = ""): Promise<{ study: Study; strip: Buffer | null }> {
  if (kind === "image") return { study: { peaks: "", parts: [], cuts: [] }, strip: null };
  const x = await pcm(w.bytes, extOf(w.type), RATE).catch(() => new Float32Array(0));
  const peaks = x.length > RATE / 10 ? peaksOf(x) : "";
  if (kind === "sound") {
    const named = namesFrom(plan, w.seconds);
    const cuts = named.length ? [] : partsOf(x);
    const parts = named.length ? named : [0, ...cuts].map((from, i) => ({ name: "", from, to: cuts[i] ?? w.seconds }));
    return { study: { peaks, parts, cuts: [] }, strip: null };
  }
  const [s, cuts] = [await strip(w), (await sceneCuts(w.bytes)).slice(0, MOST_CUTS)];
  return { study: { peaks, parts: [], cuts: cuts.map((t) => Math.round(t * 100) / 100), ...(s ? { strip: { n: s.n, cols: s.cols } } : {}) }, strip: s?.bytes ?? null };
}
