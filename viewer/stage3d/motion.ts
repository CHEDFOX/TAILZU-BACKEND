/**
 * MOVEMENT, WITHOUT A PICTURE: the easing curves, the keyframes a scroll plays, and the follow-through that makes a jump look like a move.
 *
 * Everything here is numbers in and numbers out (no three, no page), so the unit tests can hold it still and look at it.
 */

export type Ease = "linear" | "in" | "out" | "inOut";

export const EASES: Readonly<Record<Ease, (k: number) => number>> = {
  linear: (k) => k,
  in: (k) => k * k * k,
  out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
};

export const clamp01 = (k: number): number => (k > 0 ? (k < 1 ? k : 1) : 0);

export type Value = number | readonly number[] | string;

/** One moment of a scroll: where it is (0 the start, 1 the end), and what everything is worth there. `ease` shapes the way INTO this moment. */
export interface Frame {
  at: number;
  ease?: Ease;
  [name: string]: Value | undefined;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const rgb = (hex: string): number[] => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const toHex = (c: readonly number[]): string => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

export function mixValues(a: Value, b: Value, k: number): Value {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * k;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => v + ((b[i] ?? v) - v) * k);
  if (typeof a === "string" && typeof b === "string" && HEX.test(a) && HEX.test(b)) return toHex(mixValues(rgb(a), rgb(b), k) as number[]);
  // Anything that cannot be mixed (a word, two different shapes) changes when the new moment is reached.
  return k < 1 ? a : b;
}

interface Track {
  at: number;
  ease: Ease;
  value: Value;
}

/**
 * Turns frames into a function of progress. A name is followed only through the frames that mention it, so a frame says just what changes there:
 * `[{at: 0, lid: 0, camera: [...]}, {at: .4, camera: [...]}, {at: 1, lid: 1}]` opens the lid over the whole length.
 */
export function timeline(frames: readonly Frame[]): (progress: number) => Record<string, Value> {
  const tracks = new Map<string, Track[]>();
  for (const f of [...frames].sort((a, b) => a.at - b.at)) {
    for (const [name, value] of Object.entries(f)) {
      if (name === "at" || name === "ease" || value === undefined || value === null) continue;
      let t = tracks.get(name);
      if (!t) tracks.set(name, (t = []));
      t.push({ at: f.at, ease: f.ease && f.ease in EASES ? f.ease : "inOut", value });
    }
  }
  return (progress) => {
    const out: Record<string, Value> = {};
    for (const [name, t] of tracks) {
      let i = t.findIndex((f) => f.at > progress);
      if (i < 0) i = t.length;
      if (i === 0) out[name] = t[0]!.value;
      else if (i === t.length) out[name] = t[i - 1]!.value;
      else {
        const a = t[i - 1]!;
        const b = t[i]!;
        out[name] = mixValues(a.value, b.value, EASES[b.ease](clamp01((progress - a.at) / (b.at - a.at))));
      }
    }
    return out;
  };
}

/** How much of the way to go this frame, so that following feels the same at 30 and at 120 frames a second. `rate` is roughly "per second". */
export const follow = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
