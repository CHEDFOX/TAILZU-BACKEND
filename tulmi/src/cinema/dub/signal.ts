/**
 * THE MEASUREMENTS BEHIND A DUB THAT LEAVES THE CLIP ALONE (pure: numbers in, numbers out; sound.ts decodes, this decides).
 *
 *   SOUND
 *   rmsDb / activeRmsDb     how loud a stretch is, counting only the frames where someone is actually speaking: the original line's
 *                           level, so its dub is put back at exactly that level (a whisper stays a whisper, a shout a shout)
 *   activeSpans             where a voice track has a voice in it (the separated voices): what the dub must replace, and the short
 *                           sounds between words (a breath, a laugh) that it must not
 *   bandsOf / eqMatch / eqFilter
 *                           the colour of a person's voice as it was recorded (their microphone, their room) in third-octave bands, and
 *                           the gentle correction that gives their cloned takes the same colour, so the dub sounds recorded where the
 *                           clip was, not in a studio
 *   envelope / lagOf / gainOf
 *                           how the separated music and effects line up with the original, in time and in level, so that where they
 *                           take over from the original (under a line) nothing jumps
 *   maskPcm                 the crossfade: 1 where the dub replaces the original sound, 0 where the original plays untouched, with
 *                           short ramps between, as a signal ffmpeg multiplies by
 *
 *   PICTURE
 *   readSync                a lip-synced shot against the shot it was made from: the frame offset that lines them up, where the
 *                           pictures differ (the mouth, if the model kept the footage), and how much differs anywhere else. Only that
 *                           mouth box is ever put back into the clip; a shot whose picture changed beyond it is not used at all.
 */

const EPS = 1e-12;
const db = (power: number): number => 10 * Math.log10(Math.max(EPS, power));

// ================================================================================================================ loudness

/** The level of a stretch, dBFS (power mean). Null when there is nothing in it. */
export function rmsDb(pcm: Float32Array, rate: number, from = 0, to = pcm.length / rate): number | null {
  const a = Math.max(0, Math.floor(from * rate));
  const b = Math.min(pcm.length, Math.ceil(to * rate));
  if (b - a < 1) return null;
  let s = 0;
  for (let i = a; i < b; i++) s += pcm[i]! * pcm[i]!;
  return db(s / (b - a));
}

/** Short frames' powers, dB, over a stretch. */
function framePowers(pcm: Float32Array, rate: number, from: number, to: number, frame = 0.02): number[] {
  const n = Math.max(1, Math.round(frame * rate));
  const a = Math.max(0, Math.floor(from * rate));
  const b = Math.min(pcm.length, Math.ceil(to * rate));
  const out: number[] = [];
  for (let i = a; i + n <= b; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += pcm[j]! * pcm[j]!;
    out.push(db(s / n));
  }
  return out;
}

/**
 * The level of the speech in a stretch, dBFS: the power mean of the frames within 30 dB of its loudest and above -60 dBFS, so the
 * pauses inside a line do not pull a line down. Null when nobody is speaking in it.
 */
export function activeRmsDb(pcm: Float32Array, rate: number, from = 0, to = pcm.length / rate): number | null {
  const p = framePowers(pcm, rate, from, to);
  if (p.length === 0) return null;
  const top = Math.max(...p);
  const on = p.filter((x) => x > -60 && x > top - 30);
  if (on.length === 0) return null;
  return db(on.reduce((s, x) => s + 10 ** (x / 10), 0) / on.length);
}

/**
 * Where there is a voice: 20 ms frames 15 dB over the track's noise floor (its quietest tenth) and over -50 dBFS, gaps under 0.25 s
 * bridged, scraps under 80 ms dropped. Meant for a separated voice track, where the floor is the separation's residue.
 */
export function activeSpans(pcm: Float32Array, rate: number): { from: number; to: number }[] {
  const frame = 0.02;
  const p = framePowers(pcm, rate, 0, pcm.length / rate, frame);
  if (p.length === 0) return [];
  const sorted = [...p].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)]!;
  const gate = Math.max(-50, floor + 15);
  const out: { from: number; to: number }[] = [];
  let start = -1;
  for (let i = 0; i <= p.length; i++) {
    const on = i < p.length && p[i]! > gate;
    if (on && start < 0) start = i;
    if (!on && start >= 0) { out.push({ from: start * frame, to: i * frame }); start = -1; }
  }
  const merged: { from: number; to: number }[] = [];
  for (const s of out) {
    const last = merged[merged.length - 1];
    if (last && s.from - last.to < 0.25) last.to = s.to;
    else merged.push({ ...s });
  }
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return merged.filter((s) => s.to - s.from >= 0.08).map((s) => ({ from: r(s.from), to: r(s.to) }));
}

// ================================================================================================================ colour

/** Third-octave centres a voice lives in, up to what a 24 kHz decode holds. */
export const BANDS = [100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000];

/** In-place radix-2 FFT (length a power of two). */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2]! * cr - im[i + k + len / 2]! * ci;
        const ai = re[i + k + len / 2]! * ci + im[i + k + len / 2]! * cr;
        re[i + k + len / 2] = re[i + k]! - ar;
        im[i + k + len / 2] = im[i + k]! - ai;
        re[i + k] = re[i + k]! + ar;
        im[i + k] = im[i + k]! + ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/**
 * The average power in each band (dB), over the frames of the given stretches where someone is speaking (a frame within 30 dB of the
 * loudest). Null when there is too little speech to say (under half a second).
 */
export function bandsOf(pcm: Float32Array, rate: number, spans: readonly { from: number; to: number }[] = [{ from: 0, to: pcm.length / rate }]): number[] | null {
  const N = 2048;
  const hann = new Float64Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const frames: { at: number; power: number }[] = [];
  for (const s of spans) {
    for (let i = Math.max(0, Math.floor(s.from * rate)); i + N <= Math.min(pcm.length, Math.ceil(s.to * rate)); i += N / 2) {
      let p = 0;
      for (let j = 0; j < N; j++) p += pcm[i + j]! * pcm[i + j]!;
      frames.push({ at: i, power: db(p / N) });
    }
  }
  if (frames.length === 0) return null;
  const top = Math.max(...frames.map((f) => f.power));
  const use = frames.filter((f) => f.power > top - 30 && f.power > -65);
  if (use.length * (N / 2) < rate * 0.5) return null;
  const sums = new Float64Array(BANDS.length);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (const f of use) {
    for (let j = 0; j < N; j++) { re[j] = pcm[f.at + j]! * hann[j]!; im[j] = 0; }
    fft(re, im);
    for (const [b, c] of BANDS.entries()) {
      const lo = Math.max(1, Math.floor((c / 2 ** (1 / 6)) * N / rate));
      const hi = Math.min(N / 2 - 1, Math.ceil((c * 2 ** (1 / 6)) * N / rate));
      let s = 0;
      for (let k = lo; k <= hi; k++) s += re[k]! * re[k]! + im[k]! * im[k]!;
      sums[b] += s / Math.max(1, hi - lo + 1);
    }
  }
  return [...sums].map((s) => Math.round(db(s / use.length) * 100) / 100);
}

/**
 * The correction that gives `have` (the cloned takes) the colour of `target` (the person as recorded): per band the difference, less
 * its mean (the level is matched elsewhere, line by line), smoothed over neighbouring bands, taken at 70% (never over-corrected), and
 * held within ±`max` dB. A band either side has no voice in it (below -80 dB) is left alone.
 */
export function eqMatch(target: readonly number[], have: readonly number[], max = 8): number[] {
  const raw = target.map((t, i) => (t > -80 && have[i]! > -80 ? t - have[i]! : NaN));
  const known = raw.filter((x) => Number.isFinite(x));
  if (known.length < 4) return target.map(() => 0);
  const mean = known.reduce((s, x) => s + x, 0) / known.length;
  const centred = raw.map((x) => (Number.isFinite(x) ? x - mean : 0));
  return centred.map((_, i) => {
    const w = [centred[i - 1], centred[i], centred[i + 1]].filter((x): x is number => x !== undefined);
    const smooth = (w.reduce((s, x) => s + x, 0) / w.length) * 0.7;
    return Math.round(Math.max(-max, Math.min(max, smooth)) * 10) / 10;
  });
}

/** The correction as an ffmpeg filter; "" when it is flat. */
export function eqFilter(gains: readonly number[]): string {
  if (gains.every((g) => Math.abs(g) < 0.3)) return "";
  return `firequalizer=gain_entry='${BANDS.map((f, i) => `entry(${f},${(gains[i] ?? 0).toFixed(1)})`).join(";")}'`;
}

// ================================================================================================================ alignment

/** A sound's loudness envelope at `hz` (mean absolute value per step). */
export function envelope(pcm: Float32Array, rate: number, hz = 500): Float32Array {
  const step = Math.max(1, Math.round(rate / hz));
  const out = new Float32Array(Math.floor(pcm.length / step));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = i * step; j < (i + 1) * step; j++) s += Math.abs(pcm[j]!);
    out[i] = s / step;
  }
  return out;
}

/**
 * How far `b` lags `a`, in envelope steps (positive: b is late), within ±maxLag, by normalised cross-correlation over the steps `use`
 * marks (where both should be the same sound: away from speech). Its correlation comes back with it: low means they are not the same
 * sound at all.
 */
export function lagOf(a: Float32Array, b: Float32Array, maxLag: number, use?: Uint8Array): { lag: number; corr: number } {
  const n = Math.min(a.length, b.length);
  let best = { lag: 0, corr: -1 };
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, k = 0;
    for (let i = Math.max(0, -lag); i < n && i + lag < n; i++) {
      if (use && !use[i]) continue;
      const x = a[i]!;
      const y = b[i + lag]!;
      sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; k++;
    }
    if (k < 10) continue;
    const cov = sab - (sa * sb) / k;
    const va = saa - (sa * sa) / k;
    const vb = sbb - (sb * sb) / k;
    const corr = va > EPS && vb > EPS ? cov / Math.sqrt(va * vb) : -1;
    if (corr > best.corr) best = { lag, corr };
  }
  return { lag: best.lag, corr: Math.round(best.corr * 1000) / 1000 };
}

/** How much louder `a` is than `b` (dB) over the steps `use` marks, `b` shifted by `lag`. */
export function gainOf(a: Float32Array, b: Float32Array, lag = 0, use?: Uint8Array): number {
  let sa = 0, sb = 0;
  for (let i = Math.max(0, -lag); i < a.length && i + lag < b.length; i++) {
    if (use && !use[i]) continue;
    sa += a[i]! * a[i]!;
    sb += b[i + lag]! * b[i + lag]!;
  }
  return sa > EPS && sb > EPS ? Math.round(10 * Math.log10(sa / sb) * 100) / 100 : 0;
}

/**
 * The crossfade as a signal at `rate`: 1 inside each span (the dub replaces the original there), 0 outside (the original plays), with
 * linear ramps of `ramp` seconds outside each span's edges, so a span is fully covered and the hand-over never clicks.
 */
export function maskPcm(spans: readonly { from: number; to: number }[], seconds: number, rate = 8000, ramp = 0.06): Float32Array {
  const out = new Float32Array(Math.max(1, Math.ceil(seconds * rate)));
  const r = Math.max(1, ramp * rate);
  for (const s of spans) {
    const a = s.from * rate;
    const b = s.to * rate;
    for (let i = Math.max(0, Math.floor(a - r)); i < Math.min(out.length, Math.ceil(b + r)); i++) {
      const v = i < a ? 1 - (a - i) / r : i > b ? 1 - (i - b) / r : 1;
      if (v > out[i]!) out[i] = Math.max(0, Math.min(1, v));
    }
  }
  return out;
}

// ================================================================================================================ picture

export interface SyncRead {
  /** Frames the synced shot is behind the original (positive: drop that many of its first frames). */
  offset: number;
  /** Where the pictures differ, as fractions of the frame, padded: the only part put back. Null when nothing changed. */
  box: { x: number; y: number; w: number; h: number } | null;
  /** The mean difference outside the box, 0-255 levels: near the encoder's own noise when the model kept the footage. */
  outside: number;
  /** The share of changed pixels that fall outside the box. */
  stray: number;
  /** The encoder's noise floor (the median difference). */
  noise: number;
}

/** The longest offset looked for, in frames. */
export const SYNC_OFFSET_MAX = 3;

/**
 * Two runs of small grey frames (w×h bytes each, the same rate): the original shot as it was sent, and the lip-synced shot. Finds the
 * offset that lines them up best, the mean difference per pixel at it, and the largest connected region that changed: the mouth and
 * jaw when the model kept the footage. That region's box, padded by a fifth, is all the clip ever takes from the synced shot.
 */
export function readSync(orig: readonly Uint8Array[], synced: readonly Uint8Array[], w: number, h: number): SyncRead {
  const px = w * h;
  const meanAt = (off: number): number => {
    let s = 0, k = 0;
    for (let i = 0; i < orig.length; i++) {
      const j = i + off;
      if (j < 0 || j >= synced.length) continue;
      const a = orig[i]!, b = synced[j]!;
      for (let p = 0; p < px; p += 7) { s += Math.abs(a[p]! - b[p]!); k++; }
    }
    return k ? s / k : Infinity;
  };
  let offset = 0;
  let bestMean = meanAt(0);
  for (let off = -SYNC_OFFSET_MAX; off <= SYNC_OFFSET_MAX; off++) {
    const m = meanAt(off);
    if (m < bestMean - 1e-9) { bestMean = m; offset = off; }
  }
  // The mean absolute difference of each pixel over the shot.
  const diff = new Float64Array(px);
  let frames = 0;
  for (let i = 0; i < orig.length; i++) {
    const j = i + offset;
    if (j < 0 || j >= synced.length) continue;
    const a = orig[i]!, b = synced[j]!;
    for (let p = 0; p < px; p++) diff[p] += Math.abs(a[p]! - b[p]!);
    frames++;
  }
  if (frames === 0) return { offset, box: null, outside: 255, stray: 1, noise: 255 };
  for (let p = 0; p < px; p++) diff[p] /= frames;
  const sorted = Float64Array.from(diff).sort();
  const noise = sorted[Math.floor(px / 2)]!;
  const gate = Math.max(6, noise * 3);
  const changed = new Uint8Array(px);
  for (let p = 0; p < px; p++) if (diff[p]! > gate) changed[p] = 1;
  // Bridged by one pixel, then the largest connected region.
  const grown = new Uint8Array(px);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!changed[y * w + x]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) grown[yy * w + xx] = 1;
    }
  }
  const label = new Int32Array(px).fill(-1);
  let best: { n: number; x0: number; y0: number; x1: number; y1: number } | null = null;
  const stack: number[] = [];
  for (let start = 0; start < px; start++) {
    if (!grown[start] || label[start]! >= 0) continue;
    const r = { n: 0, x0: w, y0: h, x1: -1, y1: -1 };
    label[start] = start;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p - x) / w;
      if (changed[p]) r.n++;
      r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && grown[q] && label[q]! < 0) { label[q] = start; stack.push(q); }
      }
    }
    if (!best || r.n > best.n) best = r;
  }
  const totalChanged = changed.reduce((s, v) => s + v, 0);
  if (!best || best.n < Math.max(4, px * 0.0005)) return { offset, box: null, outside: Math.round(bestMean * 100) / 100, stray: 0, noise: Math.round(noise * 100) / 100 };
  const bw = best.x1 - best.x0 + 1, bh = best.y1 - best.y0 + 1;
  const x0 = Math.max(0, Math.floor(best.x0 - bw * 0.2)), x1 = Math.min(w - 1, Math.ceil(best.x1 + bw * 0.2));
  const y0 = Math.max(0, Math.floor(best.y0 - bh * 0.2)), y1 = Math.min(h - 1, Math.ceil(best.y1 + bh * 0.2));
  let outSum = 0, outN = 0, strayN = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
    const p = y * w + x;
    outSum += diff[p]!; outN++;
    if (changed[p]) strayN++;
  }
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    offset,
    box: { x: r3(x0 / w), y: r3(y0 / h), w: r3((x1 - x0 + 1) / w), h: r3((y1 - y0 + 1) / h) },
    outside: Math.round((outN ? outSum / outN : 0) * 100) / 100,
    stray: r3(totalChanged ? strayN / totalChanged : 0),
    noise: Math.round(noise * 100) / 100,
  };
}

/** The most of the frame a mouth box may be (a close-up's lower face fits; a whole new picture does not). */
export const MOUTH_BOX_MAX = 0.35;
/** The most the picture may differ outside the mouth box, in grey levels: the encoder's own noise, not a change. */
export const OUTSIDE_MAX = 3;
/** The most of the change that may fall outside the mouth box. */
export const STRAY_MAX = 0.08;

/** Whether a synced shot is the same footage with only its mouth changed, and if not, why, in words for the person. */
export function syncVerdict(r: SyncRead): { ok: true } | { ok: false; why: string } {
  if (r.noise > OUTSIDE_MAX || (!r.box && r.outside > OUTSIDE_MAX)) return { ok: false, why: "the lip-sync changed the whole picture, not just the mouth" };
  if (!r.box) return { ok: false, why: "the lip-sync did not change the mouth" };
  if (r.box.w * r.box.h > MOUTH_BOX_MAX) return { ok: false, why: "the lip-sync changed more of the picture than the face" };
  if (r.outside > OUTSIDE_MAX || r.stray > STRAY_MAX) return { ok: false, why: "the lip-sync changed the picture around the mouth" };
  return { ok: true };
}
