/**
 * THE EDITS A VERSION IS MADE OF, and making it again with another set of them (pure; service.ts restack does the work). Every edit is a
 * layer a person can switch off, take away or set again without losing the ones made after it.
 *
 *   stackOf     what a version is made of; one from before stacks were kept is where its own line starts
 *   active      the edits that are on
 *   nearest     the version already made that is the longest way towards a set of edits
 *   under       the edits that were under one when it was made
 *   timesIn     an edit's times, said for the file they were given in, moved to the file as it is under other edits
 *   readPick    what the person marked by hand, held to shape
 */
import { movedOn } from "./ask.js";
import { ON_AN_AREA, boxOf, MOVES_PICTURE, readArea, readShape, type EditOp } from "./ops.js";
import type { EditVersion, Pick as Marked, Stack } from "./types.js";

export const stackOf = (v: { n: number; stack?: Stack }): Stack => v.stack ?? { base: v.n, on: [] };
export const active = (s: Stack): number[] => s.on.filter((n) => n > 0);
const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The version with exactly these edits on, from the same start. */
export const withEdits = (versions: readonly EditVersion[], base: number, on: readonly number[]): EditVersion | undefined =>
  versions.find((v) => { const s = stackOf(v); return s.base === base && same(active(s), on); });

export function nearest(versions: readonly EditVersion[], base: number, on: readonly number[]): { from: EditVersion; left: number[] } | null {
  for (let k = on.length; k >= 0; k--) {
    const from = withEdits(versions, base, on.slice(0, k));
    if (from) return { from, left: on.slice(k) };
  }
  return null;
}

/** The edits under one, as they were when it was made. */
export function under(v: Pick<EditVersion, "n" | "stack">): number[] {
  const on = active(stackOf(v)), at = on.indexOf(v.n);
  return at < 0 ? on : on.slice(0, at);
}

/** Whether an edit moves things about in the picture. */
export const moves = (ops: readonly EditOp[] | undefined): boolean => (ops ?? []).some((o) => MOVES_PICTURE.has(o.do));

/** The set of edits asked for, held to the ones there are and to their order; null when it is not one of those. */
export function readStack(raw: unknown, now: Stack): Stack | null {
  if (!Array.isArray(raw) || raw.length > now.on.length) return null;
  const order = now.on.map(Math.abs);
  let last = -1;
  const on: number[] = [];
  for (const x of raw) {
    const at = Number.isInteger(x) ? order.indexOf(Math.abs(x as number)) : -1;
    if (at <= last) return null;
    last = at;
    on.push(x as number);
  }
  return { base: now.base, on };
}

// ------------------------------------------------------------------------------------------------------------------------- time

/** How long a file is after each of these edits, starting with its length before any. */
function lengths(ops: readonly EditOp[], seconds: number): number[] {
  const out = [seconds];
  for (const o of ops) {
    const long = out.at(-1)!, x = o.from ?? 0, y = Math.min(o.to ?? long, long), part = Math.max(0, y - x);
    out.push(o.do === "trim" ? part : o.do === "remove" ? long - part : o.do === "repeat" ? long + part : o.do === "speed" ? long - part + part / (o.amount ?? 1) : o.do === "extend" ? long + (o.amount ?? 0) : long);
  }
  return out;
}

/** The moment before edit `b` that is at `t` after it. */
function back(t: number, b: EditOp, long: number): number {
  const x = b.from ?? 0, y = Math.min(b.to ?? long, long), w = y - x;
  switch (b.do) {
    case "trim": return t + x;
    case "remove": return t <= x ? t : t + w;
    case "repeat": return t <= y ? t : t - w;
    case "speed": { const k = b.amount ?? 1, end = x + w / k; return t <= x ? t : t < end ? x + (t - x) * k : t - end + y; }
    case "reverse": return t >= x && t <= y ? x + y - t : t;
    case "move": {
      const T = b.amount ?? 0;
      return T <= x ? (t < T ? t : t < T + w ? x + (t - T) : t < y ? t - w : t) : t < x ? t : t < T - w ? t + w : t < T ? x + (t - (T - w)) : t;
    }
    default: return t;
  }
}

/** Null: under these edits nothing is left of the stretch it was for. */
export function timesIn(op: EditOp, was: readonly EditOp[], now: readonly EditOp[], seconds: number): EditOp | null {
  if ((op.from === undefined && op.to === undefined) || JSON.stringify(was) === JSON.stringify(now)) return op;
  const long = lengths(was, seconds);
  let from = op.from ?? 0, to = op.to ?? long.at(-1)!;
  for (let i = was.length - 1; i >= 0; i--) {
    // From just inside its two ends, so an end that sits on a cut goes with the side it belongs to.
    const a = back(from + 0.01, was[i]!, long[i]!) - 0.01, b = back(to - 0.01, was[i]!, long[i]!) + 0.01;
    [from, to] = a <= b ? [a, b] : [b - 0.02, a + 0.02];
  }
  return movedOn({ ...op, from: Math.max(0, from), to: Math.min(seconds, to) }, now, seconds);
}

// ------------------------------------------------------------------------------------------------------------------------- marks

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export function readPick(raw: unknown, seconds: number): Marked | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const p: Marked = {};
  const shape = readShape(r.shape), area = shape ? boxOf(shape) : readArea(r.area);
  if (area) p.area = area;
  if (shape) p.shape = shape;
  const from = num(r.from), to = num(r.to);
  if (seconds > 0 && from !== null && to !== null && to - from >= 0.1) {
    p.from = Math.max(0, from); p.to = Math.min(seconds, to);
    if (p.to - p.from < 0.1) { delete p.from; delete p.to; }
  }
  if (r.as === "words" || r.as === "retype" || r.as === "lyrics") p.as = r.as;
  if (typeof r.was === "string" && r.was.trim()) p.was = r.was.trim().slice(0, 200);
  return Object.keys(p).length ? p : null;
}

const WHOLE_SONG: ReadonlySet<EditOp["do"]> = new Set<EditOp["do"]>(["song", "layer", "cover", "band"]);
/** An edit kept to what they marked: what they said was about that. */
export function onThePick(op: EditOp, p: Marked | null | undefined, timed: boolean): EditOp {
  if (!p) return op;
  // A song's edits that are for all of it, said about one part: that part is made again, and the rest is not touched.
  if (p.from !== undefined && p.to !== undefined && WHOLE_SONG.has(op.do)) {
    const text = op.do === "layer" ? `add ${op.pick!.replace(/_/g, " ")}${op.text ? `: ${op.text}` : ""}` : op.text ?? (op.do === "band" ? "with a full band: drums, bass and harmony" : undefined);
    return { do: "section", from: p.from, to: p.to, ...(text ? { text } : {}), ...(op.lyrics ? { lyrics: op.lyrics } : {}) };
  }
  const out: EditOp = { ...op };
  if (p.area && ON_AN_AREA.has(op.do)) { out.area = p.area; if (p.shape && op.do !== "crop") out.shape = p.shape; else delete out.shape; if (op.do === "crop") delete out.pick; }
  if (p.area && (op.do === "text" || op.do === "place")) out.spot = { x: p.area.x + p.area.w / 2, y: p.area.y + p.area.h / 2 };
  // A part moved is said by its own times, which may be another part than the marked one it goes next to.
  if (timed && p.from !== undefined && p.to !== undefined && op.do !== "move") { out.from = p.from; out.to = p.to; }
  return out;
}

/** What typed words mean when the person first said what they are for. Null: they are read like any other ask. */
export function typedFor(p: Marked, words: string): EditOp | null {
  const when = p.from !== undefined ? { from: p.from, to: p.to! } : {};
  if (p.as === "words") return { do: "text", text: words, spot: p.area ? { x: p.area.x + p.area.w / 2, y: p.area.y + p.area.h / 2 } : { x: 0.5, y: 0.5 }, amount: 0.09, ...when };
  if (p.as === "lyrics" && p.from !== undefined) return { do: "section", lyrics: words, ...when } as EditOp;
  if (p.as === "retype" && p.was) {
    const a = p.area;
    // Room round them: the new words may be longer.
    const area = a ? { x: Math.max(0, a.x - a.w * 0.12), y: Math.max(0, a.y - a.h * 0.25), w: 0, h: 0 } : null;
    if (area && a) { area.w = Math.min(1 - area.x, a.w * 1.24); area.h = Math.min(1 - area.y, a.h * 1.5); }
    return { do: "change", text: `Replace the words "${p.was}" with "${words}", spelled exactly like that, in the same lettering, size, colour, angle and place, on the same surface`, ...(area ? { area } : {}) };
  }
  return null;
}
