/**
 * A THING A MODEL BUILT, READ: WHAT IS WRONG IS DROPPED ALONE, AND WHAT IS LEFT WORKS.
 *
 *   checkSolid(raw) -> SolidSpec | null     what a model wrote
 *   keptSolid(spec) -> SolidSpec | null     a checked thing, read back from where it was kept: every field of it right, or nothing
 *
 * The model writes parts by name ({"name":"pin","on":"crank",...}); the names become places in the list here. Nothing it wrote is
 * trusted: a number out of range is held to it, an unknown shape or a part with no form is dropped, a part that leans on one that is not
 * there stands by itself, and two that lean on each other are let go of.
 *
 * AND WHAT CODE CAN KNOW, IT IS NOT ASKED FOR. Two gears that mesh need one size of tooth, an exact distance, a turn the other way in the
 * ratio of their teeth, and a tooth of one in a gap of the other. A model gets one of the four wrong; so a gear only names the one it
 * meshes with (`meshes`), and the rest is worked out (mesh). A line may be written as its points or as formulas of t, a sheet as a
 * formula of x and z, both read by the cinema's own little grammar (cinema/scene/formula.ts): no code of a model's is ever run.
 *
 * Pure: the same thing in, the same thing out.
 */
import { evalFormula, parseFormula } from "../../cinema/scene/formula.js";
import { flatten } from "../dots.js";
import {
  pack, SOLID_LIMITS as L, SOLID_TONES, type SolidMove, type SolidPart, type SolidShape, type SolidSpec, type SolidTone, type V3,
} from "./types.js";

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** A length: never nothing, never without end. */
const long = (v: unknown, or: number): number => { const n = num(v); return n === null || n === 0 ? or : clamp(Math.abs(n), 1e-3, L.size); };
const place = (v: unknown): V3 | null => {
  const a = isObj(v) ? [v.x, v.y, v.z] : v;
  if (!Array.isArray(a) || a.length < 2) return null;
  const n = [num(a[0]), num(a[1]), num(a[2] ?? 0)];
  return n.some((x) => x === null) ? null : (n.map((x) => clamp(x!, -L.size, L.size)) as V3);
};
const AXES: Readonly<Record<string, V3>> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const axisOf = (v: unknown): V3 | null => {
  if (typeof v === "string") return AXES[v.trim().toLowerCase()] ?? null;
  const p = place(v);
  return p && Math.hypot(...p) > 1e-6 ? p : null;
};
const nameOf = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");
const sizes = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
// eslint-disable-next-line no-control-regex
const words = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** What a model may call each shape, and what it is to the engine. */
const SHAPE: Readonly<Record<string, SolidShape>> = {
  box: "box", cube: "box", ball: "ball", sphere: "ball", cylinder: "cone", cone: "cone", disc: "cone", ring: "ring", torus: "ring", gear: "gear", plate: "plate",
  turned: "turned", tube: "tube", sheet: "sheet", rod: "rod", beads: "beads", point: "point",
};
/** The shapes that stand along an axis. */
const ROUND: ReadonlySet<SolidShape> = new Set(["cone", "ring", "gear", "turned"]);

// ------------------------------------------------------------ lines

/** The points of a line, `wide` numbers each, flat. */
function points(v: unknown, wide: 2 | 3): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const q of v.slice(0, 200)) {
    const p = Array.isArray(q) ? q : isObj(q) ? [q.x ?? q.r, q.y, q.z] : [];
    const n = p.slice(0, wide).map(num);
    if (n.length < 2 || n.some((x) => x === null)) continue;
    for (let i = 0; i < wide; i++) out.push(clamp(n[i] ?? 0, -L.size, L.size));
  }
  return out;
}

/** At most L.points of them, evenly kept, the first and last always. */
function fewer(l: number[], wide: number, most: number = L.points): number[] {
  const n = l.length / wide;
  if (n <= most) return l;
  const out: number[] = [];
  for (let i = 0; i < most; i++) { const k = Math.round((i * (n - 1)) / (most - 1)); out.push(...l.slice(k * wide, k * wide + wide)); }
  return out;
}

/**
 * The points a line needs and no more: one left out is nearer than a pixel to the line without it. A curve of seventy points is a dozen,
 * and what it saves is room for the rest of the thing in its address.
 */
function plain(l: number[], wide: number): number[] {
  const n = l.length / wide;
  if (n < 4) return l;
  let reach = 0;
  for (let c = 0; c < wide; c++) { let lo = Infinity, hi = -Infinity; for (let k = c; k < l.length; k += wide) { lo = Math.min(lo, l[k]!); hi = Math.max(hi, l[k]!); } reach = Math.max(reach, hi - lo); }
  const keep = new Uint8Array(n), near = reach * 0.0025;
  const between = (a: number, b: number): void => {
    let worst = near, at = -1, long = 0;
    for (let c = 0; c < wide; c++) long += (l[b * wide + c]! - l[a * wide + c]!) ** 2;
    for (let k = a + 1; k < b; k++) {
      let dot = 0, d = 0;
      for (let c = 0; c < wide; c++) dot += (l[k * wide + c]! - l[a * wide + c]!) * (l[b * wide + c]! - l[a * wide + c]!);
      const f = long ? clamp(dot / long, 0, 1) : 0;
      for (let c = 0; c < wide; c++) d += (l[k * wide + c]! - l[a * wide + c]! - f * (l[b * wide + c]! - l[a * wide + c]!)) ** 2;
      if (Math.sqrt(d) > worst) { worst = Math.sqrt(d); at = k; }
    }
    if (at > 0) { keep[at] = 1; between(a, at); between(at, b); }
  };
  keep[0] = keep[n - 1] = 1;
  between(0, n - 1);
  return l.filter((_x, i) => keep[Math.floor(i / wide)]);
}

/** A smooth line through the points (Catmull-Rom). `round`: its end runs into its start. */
function smooth(l: number[], wide: number, round: boolean): number[] {
  const n = l.length / wide;
  if (n < 3) return l;
  const each = clamp(Math.floor((L.points - 1) / (round ? n : n - 1)), 1, 8), out: number[] = [];
  const at = (k: number, c: number): number => l[(round ? (k + n) % n : clamp(k, 0, n - 1)) * wide + c]!;
  for (let k = 0; k < (round ? n : n - 1); k++) for (let j = 0; j < each; j++) {
    const t = j / each;
    for (let c = 0; c < wide; c++) {
      const a = at(k - 1, c), b = at(k, c), d = at(k + 1, c), e = at(k + 2, c);
      out.push(0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t));
    }
  }
  if (!round) for (let c = 0; c < wide; c++) out.push(at(n - 1, c));
  return out;
}

/** A formula of the names given, as a function; null when it is not one. The grammar knows i and n, so ours are written as those. */
function formula(text: unknown, names: readonly [string, string] | readonly [string]): ((a: number, b: number) => number | null) | null {
  const src = typeof text === "number" ? String(text) : text;
  if (typeof src !== "string") return null;
  const said = src.replace(/\*\*/g, "^").replace(/\bexp\s*\(/gi, "pow(2.718281828, ").replace(new RegExp(`\\b${names[0]}\\b`, "g"), "i").replace(new RegExp(`\\b${names[1] ?? names[0]}\\b`, "g"), "n");
  const f = parseFormula(said);
  if (!f.ok) return null;
  return (a, b) => { const v = evalFormula(f.tree, { i: a, n: b, t: a }, 1); return Number.isFinite(v) ? clamp(v, -L.size, L.size) : null; };
}

/** A line in space: its points, or x, y and z as formulas of t from 0 to 1. */
function path(p: Raw): number[] {
  if (isObj(p.curve)) {
    const f = [formula(p.curve.x ?? 0, ["t"]), formula(p.curve.y ?? 0, ["t"]), formula(p.curve.z ?? 0, ["t"])];
    if (f.some((x) => !x)) return [];
    const out: number[] = [];
    for (let k = 0; k < L.points; k++) { const t = k / (L.points - 1), v = f.map((g) => g!(t, t)); if (v.every((x) => x !== null)) out.push(...(v as number[])); }
    return out;
  }
  const l = points(p.line, 3), round = p.closed === true;
  if (p.smooth === true) { const s = smooth(l, 3, round); return round && s.length ? [...s, ...s.slice(0, 3)] : s; }
  return fewer(round && l.length ? [...l, ...l.slice(0, 3)] : l, 3);
}

/** An outline and its holes: loops of points, y up, or an SVG path, whose y is down. */
function outline(p: Raw): number[][] {
  if (typeof p.path === "string" && p.path.length <= 1_500 && /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(p.path)) {
    return flatten(p.path).map((s) => fewer(s.pts.flatMap(([x, y]) => [clamp(x, -L.size, L.size), clamp(-y, -L.size, L.size)]), 2)).filter((l) => l.length >= 6).slice(0, 1 + L.holes);
  }
  const loop = (v: unknown): number[] => { const l = points(v, 2); return p.smooth === true ? smooth(l, 2, true) : fewer(l, 2); };
  const holes = Array.isArray(p.holes) ? p.holes.slice(0, L.holes).map(loop) : [];
  return [loop(p.outline ?? p.line), ...holes].filter((l) => l.length >= 6);
}

// ------------------------------------------------------------ one part

/** `v` turned by degrees round x, then y, then z, as the engine turns a part. */
function turnBy(v: V3, t?: V3): V3 {
  if (!t) return v;
  let [x, y, z] = v;
  const [a, b, c] = t.map((d) => (d * Math.PI) / 180) as V3;
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
  return [x, y, z];
}

interface Named { part: SolidPart; name: string; raw: Raw }

function partOf(v: unknown): Named | null {
  if (!isObj(v)) return null;
  const shape = SHAPE[nameOf(v.shape)];
  if (!shape) return null;
  const z = sizes(v.size), a = long(z[0], 1);
  const part: SolidPart = { shape, size: [], at: place(v.at) ?? [0, 0, 0] };
  const turn = place(v.turn);
  if (turn && turn.some((d) => d)) part.turn = turn;
  const axis = nameOf(v.axis);
  if (ROUND.has(shape) && (axis === "x" || axis === "z")) part.axis = axis;
  const tone = nameOf(v.tone) as SolidTone;
  if (SOLID_TONES.includes(tone) && tone !== "ink") part.tone = tone;
  const name = nameOf(v.name), tag = v.tag === true ? words(v.name, L.tag) : words(v.tag, L.tag);
  if (tag) part.tag = tag;
  switch (shape) {
    case "box": case "ball": part.size = [a, long(z[1], a), long(z[2], z.length > 1 ? long(z[1], a) : a)]; break;
    // A cylinder is as wide at the top as at the bottom, a cone comes to a point unless it says how wide its top is.
    case "cone": part.size = [a, long(z[1], a), nameOf(v.shape) === "cone" ? clamp(Math.abs(num(z[2]) ?? 0), 0, L.size) : a]; break;
    case "ring": part.size = [a, Math.min(long(z[1], a / 5), a / 2)]; break;
    case "gear": {
      const teeth = clamp(Math.round(num(v.teeth) ?? 12), 6, L.teeth);
      part.size = [a, long(z[1], a / 6), clamp(Math.abs(num(z[2]) ?? 0), 0, a * 0.7), teeth, 0];
      break;
    }
    case "plate": {
      const lines = outline(v);
      if (!lines.length) return null;
      part.size = [z.length ? long(z[z.length - 1], 0.1) : 0.1]; part.lines = lines;
      break;
    }
    case "turned": {
      const l = points(v.line ?? v.outline, 2).map((x, i) => (i % 2 ? x : Math.abs(x)));
      if (l.length < 4) return null;
      part.lines = [v.smooth === true ? smooth(l, 2, false).map((x, i) => (i % 2 ? x : Math.max(0, x))) : fewer(l, 2)];
      break;
    }
    case "tube": {
      const l = path(v);
      if (l.length < 6) return null;
      part.size = [a]; part.lines = [l];
      break;
    }
    case "sheet": {
      const w = long(z[0], 4), d = long(z[1], w), f = formula(v.height, ["x", "z"]);
      if (!f) return null;
      const n = L.grid, y: number[] = [];
      for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) y.push(f((k / (n - 1) - 0.5) * w, (j / (n - 1) - 0.5) * d) ?? 0);
      part.size = [w, d]; part.heights = { across: n, y };
      break;
    }
    case "rod": part.size = [a === 1 && !z.length ? 0.1 : a]; break;
    case "beads": part.size = [a, clamp(Math.round(num(v.count) ?? 8), 1, L.beads), clamp(num(v.times) ?? 1, -L.turns, L.turns)]; break;
    case "point": break;
  }
  return { part, name, raw: v };
}

// ------------------------------------------------------------ the thing

/** The parts another leans on: what it rides on, what pushes it, what it joins. */
const leansOn = (p: SolidPart): number[] => [
  ...(p.on !== undefined ? [p.on] : []), ...(p.moves ?? []).flatMap((m) => (m.do === "push" ? [m.by] : [])), ...((p.ends ?? []) as Array<number | V3>).filter((e): e is number => typeof e === "number"),
];

/** Gear `b` made to mesh with `a`: one size of tooth, the right distance, the other way round in the ratio of the teeth, a tooth in a gap. */
function mesh(a: SolidPart, b: SolidPart, thickSaid: boolean): void {
  const na = a.size[3]!, nb = b.size[3]!, tooth = a.size[0]! / (na + 2);
  const across = tooth * (nb + 2);
  b.size = [across, thickSaid ? b.size[1]! : a.size[1]!, Math.min(b.size[2]!, across * 0.7), nb, 0];
  if (a.axis) b.axis = a.axis; else delete b.axis;
  if (a.turn) b.turn = a.turn; else delete b.turn;
  if (a.on !== undefined) b.on = a.on; else delete b.on;
  // From one to the other, flat on the plane they both turn in; the three ways of that plane as the engine lays a gear.
  const lie = (v: V3): V3 => turnBy(a.axis === "x" ? [v[1], -v[0], v[2]] : a.axis === "z" ? [v[0], -v[2], v[1]] : v, a.turn);
  const u = lie([1, 0, 0]), w = lie([0, 0, -1]), dot = (p: V3, q: V3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const d: V3 = [b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]];
  const way = Math.hypot(dot(d, u), dot(d, w)) > 1e-6 ? Math.atan2(dot(d, w), dot(d, u)) : 0;
  const apart = (tooth * (na + nb)) / 2;
  b.at = [0, 1, 2].map((k) => a.at[k]! + apart * (Math.cos(way) * u[k]! + Math.sin(way) * w[k]!)) as V3;
  const one = (Math.PI * 2) / na, into = (((way - a.size[4]!) / one) % 1 + 1) % 1;
  b.size[4] = way + Math.PI + (into - 0.5) * ((Math.PI * 2) / nb);
  const spin = a.moves?.find((m) => m.do === "spin" && !m.about);
  if (spin && spin.do === "spin") b.moves = [{ do: "spin", axis: spin.axis, turns: (-spin.turns * na) / nb }];
}

export function checkSolid(raw: unknown): SolidSpec | null {
  if (!isObj(raw) || !Array.isArray(raw.parts)) return null;
  const list = raw.parts.slice(0, L.parts * 2).map(partOf).filter((p): p is Named => !!p).slice(0, L.parts);
  const byName = new Map<string, number>();
  list.forEach((n, i) => { if (n.name && !byName.has(n.name)) byName.set(n.name, i); });
  const find = (v: unknown, self: number): number | undefined => { const i = byName.get(nameOf(v)); return i === self ? undefined : i; };

  list.forEach((n, i) => { const on = find(n.raw.on, i); if (on !== undefined) n.part.on = on; });
  /** Where a part stands, added up through what carries it. */
  const stands = (k: number): V3 => {
    const at: V3 = [0, 0, 0], been = new Set<number>();
    for (let q: number | undefined = k; q !== undefined && !been.has(q); q = list[q]!.part.on) { been.add(q); for (const d of [0, 1, 2]) at[d]! += list[q]!.part.at[d]!; }
    return at;
  };
  const same = (a: V3, b: V3): boolean => a.every((x, d) => Math.abs(x - b[d]!) < 1e-3 * Math.max(1, Math.abs(x)));

  list.forEach((n, i) => {
    const { part, raw: r } = n, on = part.on;
    const own = turnBy(AXES[nameOf(r.axis)] ?? AXES.y!, part.turn);
    // A point is measured from what carries the part, so the carrier's own middle is nought: also when it is named, or given as it stands
    // on the ground, which is what a model writes when it forgets what it is measuring from (blades that turned round no hub).
    const point = (v: unknown): V3 | undefined => {
      const k = find(v, i), at = k === undefined ? place(v) : null;
      if (k !== undefined) return k === on ? [0, 0, 0] : list[k]!.part.at;
      return at && on !== undefined && (same(at, list[on]!.part.at) || same(at, stands(on))) ? [0, 0, 0] : at ?? undefined;
    };
    const moves: SolidMove[] = [];
    for (const m of (Array.isArray(r.move) ? r.move : [r.move]).slice(0, L.moves)) {
      if (!isObj(m)) continue;
      const phase = clamp(num(m.phase) ?? 0, -1, 1), times = clamp(num(m.times) ?? 1, 0, L.turns), about = point(m.about);
      switch (nameOf(m.do)) {
        case "spin": { const turns = clamp(num(m.turns) ?? 1, -L.turns, L.turns); if (turns) moves.push({ do: "spin", axis: axisOf(m.axis) ?? own, turns, ...(about ? { about } : {}) }); break; }
        case "swing": moves.push({ do: "swing", axis: axisOf(m.axis) ?? own, degrees: clamp(num(m.degrees) ?? 20, -180, 180), times, phase, ...(about ? { about } : {}) }); break;
        case "slide": { const by = place(m.by); if (by) moves.push({ do: "slide", by, times, phase }); break; }
        case "pulse": moves.push({ do: "pulse", by: clamp(num(m.by) ?? 0.12, -0.8, 1), times, phase }); break;
        case "push": { const by = find(m.with, i); if (by !== undefined) moves.push({ do: "push", by, axis: axisOf(m.axis) ?? own }); break; }
      }
    }
    if (moves.length) part.moves = moves;
    if (isObj(r.copies)) {
      const c = clamp(Math.round(num(r.copies.count) ?? 1), 1, L.copies), step = place(r.copies.step), around = axisOf(r.copies.around), at = point(r.copies.about), degrees = clamp(num(r.copies.degrees) ?? 0, -360, 360);
      if (c > 1 && (step || around)) part.copies = { n: c, ...(around ? { around, ...(at ? { about: at } : {}), ...(degrees ? { degrees } : {}) } : {}), ...(step ? { step } : {}) };
    }
    if (part.shape === "rod") {
      const end = (v: unknown): number | V3 | undefined => find(v, i) ?? place(v) ?? undefined, a = end(r.from), b = end(r.to);
      if (a !== undefined && b !== undefined) part.ends = [a, b];
    }
    if (part.shape === "beads") {
      // Along a line of its own, or along a tube already there: then they ride on it.
      const k = find(r.along, i), tube = k !== undefined ? list[k]!.part : undefined, l = path(r);
      if (tube?.shape === "tube") { part.lines = tube.lines!; part.on = k!; part.at = [0, 0, 0]; delete part.turn; } else if (l.length >= 6) part.lines = [l];
    }
  });

  // Gears, each after the one it meshes with, so a train of them turns from the first.
  const met = new Set<number>();
  const meet = (i: number, trail: ReadonlySet<number>): void => {
    const n = list[i]!;
    if (met.has(i) || n.part.shape !== "gear") return;
    const to = find(n.raw.meshes, i);
    if (to !== undefined && list[to]!.part.shape === "gear" && !trail.has(to)) { meet(to, new Set([...trail, i])); mesh(list[to]!.part, n.part, sizes(n.raw.size).length > 1); }
    met.add(i);
  };
  list.forEach((_n, i) => meet(i, new Set([i])));

  // A rod follows what it joins. One that is copied or moves of itself (spokes, rungs, a blade) joins two places that stand still on what
  // carries it, so it is that line, and is copied and moved as any part is.
  list.forEach(({ part: p }) => {
    if (p.shape !== "rod" || !p.ends || (!p.copies && !p.moves)) return;
    const [a, b] = p.ends.map((e): V3 | null => {
      if (typeof e !== "number") return e;
      if (e === p.on) return [0, 0, 0];
      const q = list[e]!.part;
      return q.on === p.on && !q.moves ? q.at : null;
    });
    if (!a || !b) { delete p.copies; delete p.moves; return; }
    p.shape = "tube"; delete p.ends; delete p.turn; delete p.axis;
    p.at = [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2) as V3;
    p.lines = [[...a, ...b].map((x, k) => x - p.at[k % 3]!)];
  });

  // A rod that joins nothing and beads on no line are nothing; two parts that lean on each other are let go of.
  const parts = list.map((n) => n.part);
  for (const p of parts) if (p.lines) p.lines = p.lines.map((l) => plain(l, p.shape === "plate" || p.shape === "turned" ? 2 : 3));
  const gone = new Set(parts.flatMap((p, i) => ((p.shape === "rod" && !p.ends) || (p.shape === "beads" && !p.lines) ? [i] : [])));
  const free = (i: number): void => { const p = parts[i]!; delete p.on; if (p.moves) p.moves = p.moves.filter((m) => m.do !== "push"); if (p.ends) gone.add(i); };
  const state = new Map<number, 1 | 2>();
  const visit = (i: number): void => {
    state.set(i, 1);
    for (const k of leansOn(parts[i]!)) { if (state.get(k) === 1) { free(i); break; } if (!state.has(k)) visit(k); }
    state.set(i, 2);
  };
  parts.forEach((_p, i) => { if (!state.has(i)) visit(i); });

  const spec = (keep: readonly number[]): SolidSpec => {
    const place2 = new Map(keep.map((old, at) => [old, at]));
    let left: number = L.drawn;
    const said = new Set<string>();
    const view = Array.isArray(raw.view) ? [num(raw.view[0]), num(raw.view[1])] : [];
    return {
      seconds: clamp(num(raw.seconds) ?? 6, L.seconds[0], L.seconds[1]),
      view: [clamp(view[0] ?? -32, -180, 180), clamp(view[1] ?? 20, -75, 75)],
      ...(raw.stands === true ? { stands: true } : {}),
      parts: keep.map((i) => {
        const p: SolidPart = { ...parts[i]! };
        const to = (k: number): number | undefined => place2.get(k);
        if (p.on !== undefined) { const k = to(p.on); if (k === undefined) delete p.on; else p.on = k; }
        if (p.moves) { p.moves = p.moves.flatMap((m): SolidMove[] => { if (m.do !== "push") return [m]; const k = to(m.by); return k === undefined ? [] : [{ ...m, by: k }]; }); if (!p.moves.length) delete p.moves; }
        if (p.ends) p.ends = p.ends.map((e) => (typeof e === "number" ? to(e) ?? 0 : e)) as [number | V3, number | V3];
        if (p.copies) { const n = Math.min(p.copies.n, Math.max(1, left)); if (n > 1) p.copies = { ...p.copies, n }; else delete p.copies; }
        left -= p.copies?.n ?? 1;
        // A name is written once, however many parts have it.
        if (p.tag && (said.size >= L.tags || said.has(p.tag.toLowerCase()))) delete p.tag; else if (p.tag) said.add(p.tag.toLowerCase());
        return p;
      }),
    };
  };
  // It travels in an address: a thing too big for one gives up a sheet's fineness, then its last parts, never a part another needs.
  let keep = parts.map((_p, i) => i).filter((i) => !gone.has(i) && !(parts[i]!.ends ?? []).some((e) => typeof e === "number" && gone.has(e)));
  const fits = (): boolean => JSON.stringify(pack(spec(keep))).length <= L.packed;
  for (const across of [19, 13]) {
    if (fits()) break;
    for (const p of parts) if (p.heights && p.heights.across > across) p.heights = { across, y: Array.from({ length: across * across }, (_v, k) => sampled(p.heights!, (k % across) / (across - 1), Math.floor(k / across) / (across - 1))) };
  }
  while (keep.length > 1 && !fits()) {
    const needed = new Set(keep.flatMap((i) => leansOn(parts[i]!)));
    const last = [...keep].reverse().find((i) => !needed.has(i));
    keep = keep.filter((i) => i !== last);
  }
  const out = spec(keep);
  return out.parts.some((p) => p.shape !== "point") && fits() ? out : null;
}

/** A sheet's height at a place on it, 0 to 1 each way. */
function sampled(h: { across: number; y: number[] }, u: number, v: number): number {
  const n = h.across, x = Math.round(u * (n - 1)), y = Math.round(v * (n - 1));
  return h.y[y * n + x] ?? 0;
}

// ------------------------------------------------------------ read back

/** How many numbers each shape's size has. */
const SIZES: Readonly<Record<SolidShape, number>> = { box: 3, ball: 3, cone: 3, ring: 2, gear: 5, plate: 1, turned: 0, tube: 1, sheet: 2, rod: 1, beads: 3, point: 0 };
const MOVES: ReadonlySet<string> = new Set(["spin", "swing", "slide", "pulse", "push"]);
/** Numbers and nothing else, `least` to `most` of them. */
const flat = (v: unknown, least: number, most: number): v is number[] => Array.isArray(v) && v.length >= least && v.length <= most && v.every((x) => typeof x === "number" && Math.abs(x) <= L.size * 40);
const is3 = (v: unknown): v is V3 => flat(v, 3, 3);
const maybe = (v: unknown, ok: (v: unknown) => boolean): boolean => v === undefined || ok(v);

/** A thing kept with an answer, as strictly as if a stranger had written it: it is drawn by an engine that trusts its shape. */
export function keptSolid(v: unknown): SolidSpec | null {
  if (!isObj(v) || !Array.isArray(v.parts) || !v.parts.length || v.parts.length > L.parts) return null;
  const n = v.parts.length, part = (k: unknown): boolean => Number.isInteger(k) && (k as number) >= 0 && (k as number) < n;
  let drawn = 0;
  const whole = v.parts.every((p, i) => {
    if (!isObj(p) || typeof p.shape !== "string" || !Object.hasOwn(SIZES, p.shape)) return false;
    const other = (k: unknown): boolean => part(k) && k !== i, least = SIZES[p.shape as SolidShape], lines = p.lines as unknown[] | undefined, ends = p.ends;
    if (!flat(p.size, least, 6) || !is3(p.at) || !maybe(p.turn, is3) || !maybe(p.on, other) || !maybe(p.axis, (a) => a === "x" || a === "z")) return false;
    if (!maybe(p.tone, (t) => (SOLID_TONES as readonly unknown[]).includes(t)) || !maybe(p.tag, (t) => typeof t === "string" && t.length <= L.tag)) return false;
    if (!maybe(lines, (l) => Array.isArray(l) && l.length >= 1 && l.length <= 1 + L.holes && l.every((x) => flat(x, 4, (L.points + 1) * 3)))) return false;
    if ((p.shape === "plate" || p.shape === "turned" || p.shape === "tube" || p.shape === "beads") && !lines) return false;
    if (!maybe(ends, (e) => Array.isArray(e) && e.length === 2 && e.every((x) => other(x) || is3(x))) || (p.shape === "rod" && !ends)) return false;
    const h = p.heights;
    if (p.shape === "sheet" ? !isObj(h) || !Number.isInteger(h.across) || (h.across as number) < 2 || (h.across as number) > L.grid || !flat(h.y, (h.across as number) ** 2, (h.across as number) ** 2) : h !== undefined) return false;
    if (!maybe(p.moves, (m) => Array.isArray(m) && m.length <= L.moves && m.every((x) => isObj(x) && MOVES.has(String(x.do)) && maybe(x.about, is3)
      && (x.do === "slide" ? is3(x.by) : x.do === "push" ? other(x.by) && is3(x.axis) : x.do === "pulse" ? flat([x.by], 1, 1) : is3(x.axis))
      && flat([x.turns ?? 0, x.degrees ?? 0, x.times ?? 0, x.phase ?? 0], 4, 4)))) return false;
    const c = p.copies;
    if (!maybe(c, (x) => isObj(x) && Number.isInteger(x.n) && (x.n as number) >= 1 && (x.n as number) <= L.copies && maybe(x.around, is3) && maybe(x.about, is3) && maybe(x.step, is3) && flat([x.degrees ?? 0], 1, 1))) return false;
    drawn += isObj(c) ? (c.n as number) : 1;
    return true;
  });
  if (!whole || drawn > L.drawn || !flat(v.view, 2, 2) || !flat([v.seconds], 1, 1) || (v.seconds as number) < L.seconds[0]) return null;
  const spec: SolidSpec = { parts: v.parts as SolidPart[], seconds: v.seconds as number, view: v.view as [number, number], ...(v.stands === true ? { stands: true } : {}) };
  return JSON.stringify(pack(spec)).length <= L.packed ? spec : null;
}
