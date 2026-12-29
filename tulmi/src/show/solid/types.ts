/**
 * A THING IN 3D, AS DATA: WHAT A MODEL MAY BUILD OUT OF, AND HOW ITS PARTS WORK. The story is in docs/show.md section 13.
 *
 *   SolidSpec   the checked thing: its parts, how long one round of its movement takes, where it is first seen from
 *   Packed      the same with its names taken out: what the live page is handed in its address, and what the engine reads
 *
 * A thing is parts, never code and never a mesh: a shape with its size, where it is, how it is turned, what it rides on, and how it
 * moves. A gear says which gear it meshes with, a piston which pin pushes it, a rod what it joins, and check.ts and engine.ts work out
 * the rest, so a thing built here really works: the teeth meet, the rod keeps its length.
 *
 * The space is the one a person would draw in: x to the right, y up, z towards them, any one unit.
 *
 * Nothing here reads the environment, a store or a model.
 */
export type V3 = [number, number, number];

/** The shapes. `cone` is every round straight thing (a cylinder is a cone with one width); `rod` and `beads` follow what they join. */
export const SOLID_SHAPES = ["box", "ball", "cone", "ring", "gear", "plate", "turned", "tube", "sheet", "rod", "beads", "point"] as const;
export type SolidShape = (typeof SOLID_SHAPES)[number];

/** Grey for what matters less, soft for what is only there to stand on, glass for what is seen through: a cylinder round its piston. */
export const SOLID_TONES = ["ink", "grey", "soft", "glass"] as const;
export type SolidTone = (typeof SOLID_TONES)[number];

/** How a part moves. Times are rounds of the thing's own clock (`seconds`), so what turns together stays together. */
export type SolidMove =
  /** Round an axis (its own, unless said), about a point of what it rides on (its own middle, unless said): a wheel, an orbit. */
  | { do: "spin"; axis: V3; turns: number; about?: V3 }
  /** To and fro round an axis, about a point: a pendulum, a wing, a door. */
  | { do: "swing"; axis: V3; degrees: number; times: number; phase: number; about?: V3 }
  /** There and back. */
  | { do: "slide"; by: V3; times: number; phase: number }
  /** Bigger and back: a heart. */
  | { do: "pulse"; by: number; times: number; phase: number }
  /** Pushed along a line by another part, as a piston is by its crank: it stays as far from it as it was. */
  | { do: "push"; by: number; axis: V3 };

export interface SolidPart {
  shape: SolidShape;
  /** box [w,h,d]; ball [w,h,d]; cone [bottom, height, top]; ring [across, thick]; gear [across, thick, hole, teeth,
   *  how far its first tooth is turned]; plate [depth];
   *  tube [thick]; sheet [w,d]; rod [thick]; beads [across, how many, times round]. */
  size: number[];
  at: V3;
  /** Degrees round x, then y, then z. */
  turn?: V3;
  /** What a round shape stands along: y unless said. */
  axis?: "x" | "z";
  /** The part it rides on, by its place in the list: its `at` and `turn` are then that part's. */
  on?: number;
  tone?: SolidTone;
  /** Its name, written beside it. */
  tag?: string;
  /** plate: loops of x,y (the first the outline, the rest holes); turned: one loop of r,y; tube and beads: one of x,y,z. */
  lines?: number[][];
  /** sheet: its heights, row by row from the back left, `across` to a row. */
  heights?: { across: number; y: number[] };
  /** rod: the two things it joins, a part or a point. */
  ends?: [number | V3, number | V3];
  moves?: SolidMove[];
  /**
   * Copies: round an axis through a point of what it rides on, evenly or so many `degrees` from one to the next, or each a step on from
   * the last. Both together wind: the rungs of a helix, the steps of a spiral stair.
   */
  copies?: { n: number; around?: V3; about?: V3; degrees?: number; step?: V3 };
}

export interface SolidSpec {
  parts: SolidPart[];
  /** Seconds one round of its movement takes. */
  seconds: number;
  /** Degrees: how far it is turned to the side and tipped towards the eye when first seen. */
  view: [number, number];
  /** Whether it stands on something: a dotted shadow is drawn under it. */
  stands?: boolean;
}

/** The caps. A part over one is cut to it, one that is wrong is dropped alone, and the rest stay. */
export const SOLID_LIMITS = {
  parts: 48,
  /** Parts with their copies. */
  drawn: 120,
  copies: 36,
  moves: 3,
  /** Points of one outline, profile or path once it is smoothed. */
  points: 72,
  holes: 6,
  /** A sheet's heights: so many across and so many deep. */
  grid: 25,
  beads: 40,
  teeth: 60,
  tags: 6,
  tag: 24,
  size: 1_000,
  turns: 40,
  seconds: [2, 30],
  /** Characters of the packed thing: it travels in the live page's address, and a screen's text is 8 KB at most. */
  packed: 5_700,
} as const;

/** One part with its names taken out: [shape, size, at, turn, axis, on, tone, tag, lines, heights, ends, moves, copies]. */
export type PackedPart = [
  shape: number, size: number[], at: V3, turn: V3 | 0, axis: 0 | 1 | 2, on: number, tone: number, tag: string,
  lines: number[][] | 0, heights: [number, number[]] | 0, ends: [number | V3, number | V3] | 0, moves: Array<[number, V3, number, number, number, V3 | 0]> | 0,
  copies: [number, V3 | 0, V3 | 0, V3 | 0, number] | 0,
];
export interface Packed { p: PackedPart[]; s: number; v: [number, number]; g: 0 | 1 }

const MOVE_NO = { spin: 0, swing: 1, slide: 2, pulse: 3, push: 4 } as const;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 || 0;
const v3 = (v: V3): V3 => [r3(v[0]), r3(v[1]), r3(v[2])];

/** The same thing in fewer characters. A length is kept to a thousandth of the biggest there is, whatever its unit: a molecule's or a tower's. */
export function pack(spec: SolidSpec): Packed {
  let big = 1e-3;
  const see = (l: readonly number[]): void => { for (const x of l) big = Math.max(big, Math.abs(x)); };
  for (const p of spec.parts) { see(p.at); see(p.size.slice(0, 2)); p.lines?.forEach(see); }
  const ten = 10 ** Math.min(6, Math.max(0, 3 - Math.floor(Math.log10(big)))), rl = (v: number): number => Math.round(v * ten) / ten || 0;
  const l3 = (v: V3): V3 => [rl(v[0]), rl(v[1]), rl(v[2])];
  return {
    s: spec.seconds, v: spec.view, g: spec.stands ? 1 : 0,
    p: spec.parts.map((p): PackedPart => [
      SOLID_SHAPES.indexOf(p.shape), p.size.map((x, i) => (i < 3 ? Math.round(x * ten * 10) / (ten * 10) : r3(x))), l3(p.at), p.turn ? v3(p.turn) : 0, p.axis === "x" ? 1 : p.axis === "z" ? 2 : 0, p.on ?? -1,
      SOLID_TONES.indexOf(p.tone ?? "ink"), p.tag ?? "", p.lines ? p.lines.map((l) => l.map(rl)) : 0,
      p.heights ? [p.heights.across, p.heights.y.map(rl)] : 0,
      p.ends ? [typeof p.ends[0] === "number" ? p.ends[0] : l3(p.ends[0]), typeof p.ends[1] === "number" ? p.ends[1] : l3(p.ends[1])] : 0,
      p.moves?.length ? p.moves.map((m): [number, V3, number, number, number, V3 | 0] => (
        m.do === "spin" ? [MOVE_NO.spin, v3(m.axis), r3(m.turns), 0, 0, m.about ? l3(m.about) : 0]
          : m.do === "swing" ? [MOVE_NO.swing, v3(m.axis), r3(m.degrees), r3(m.times), r3(m.phase), m.about ? l3(m.about) : 0]
            : m.do === "slide" ? [MOVE_NO.slide, l3(m.by), 1, r3(m.times), r3(m.phase), 0]
              : m.do === "pulse" ? [MOVE_NO.pulse, [0, 0, 0], r3(m.by), r3(m.times), r3(m.phase), 0]
                : [MOVE_NO.push, v3(m.axis), m.by, 0, 0, 0])) : 0,
      p.copies ? [p.copies.n, p.copies.around ? v3(p.copies.around) : 0, p.copies.about ? l3(p.copies.about) : 0, p.copies.step ? l3(p.copies.step) : 0, r3(p.copies.degrees ?? 0)] : 0,
    ]),
  };
}
