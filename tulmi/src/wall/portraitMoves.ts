/**
 * HOW A WALL BOT MOVES IN ITS PICTURE (docs/wall3d.md): the few poses photographed for its loop, and the order they are shown in.
 *
 * A loop is stop motion, as a small toy is filmed: a dozen poses held and stepped through at twelve a second. Every one begins and ends
 * standing at rest, blinks, looks about, and does the bot's own signature move once. Poses are bot.py's `pose` arguments.
 */
export type Pose = Partial<Record<"wave" | "both" | "sway" | "blink" | "look" | "nod" | "tilt" | "hop" | "shrug" | "hold", number>>;

/** Pictures a second in a loop. */
export const TICKS = 12;
/** How it stands: turned a little, so there is a side to see. */
export const REST: Pose = { look: -0.2, tilt: 0.25, sway: 0.2 };

const LIFE: Pose[] = [REST, { ...REST, blink: 0.55 }, { ...REST, blink: 1 }, { look: 0.3, tilt: -0.1, sway: -0.1 }, { look: 0.85, tilt: -0.45, sway: -0.3 }];

/** A move: its poses, and their order as [pose, ticks held]. */
interface Move { poses: Pose[]; steps: Array<[number, number]> }
const MOVES: Record<string, Move> = {
  hum: { poses: [{ sway: 0.8, tilt: 0.9, blink: 1 }, { sway: 0, tilt: 0, blink: 1, nod: 0.2 }, { sway: -0.8, tilt: -0.9, blink: 1 }], steps: [[1, 2], [0, 5], [1, 2], [2, 5], [1, 2], [0, 5], [1, 2], [2, 5], [1, 2]] },
  dance: { poses: [{ wave: 0.95, both: 0.3, sway: 1, tilt: -0.7, hop: 0.1 }, { wave: 0.6, both: 0.6, hop: 0.6 }, { wave: 0.3, both: 0.95, sway: -1, tilt: 0.7, hop: 0.1 }], steps: [[1, 1], [0, 4], [1, 2], [2, 4], [1, 2], [0, 4], [1, 2], [2, 4], [1, 1]] },
  celebrate: { poses: [{ wave: 0.45, both: 0.45, nod: 0.3 }, { wave: 1, both: 1, hop: 1, blink: 1 }, { wave: 1, both: 0.9, hop: 0.35, tilt: 0.5, blink: 1 }, { wave: 0.9, both: 1, hop: 0, tilt: -0.5 }], steps: [[0, 1], [3, 1], [2, 1], [1, 2], [2, 1], [3, 2], [2, 1], [1, 2], [2, 1], [3, 2], [2, 1], [1, 2], [2, 1], [3, 2], [0, 1]] },
  juggle: { poses: [{ wave: 0.75, both: 0.15, nod: -0.5, look: 0.4 }, { wave: 0.4, both: 0.4, nod: -0.7 }, { wave: 0.15, both: 0.75, nod: -0.5, look: -0.4 }], steps: [[1, 2], [0, 3], [1, 1], [2, 3], [1, 1], [0, 3], [1, 1], [2, 3], [1, 1], [0, 3], [1, 2]] },
  laugh: { poses: [{ blink: 1, nod: -0.7, hop: 0.12 }, { blink: 1, nod: 0.25, tilt: 0.3 }, { blink: 1, nod: -0.4, tilt: -0.4, hop: 0.06 }], steps: [[1, 2], [0, 2], [1, 2], [0, 2], [2, 2], [1, 2], [2, 2], [1, 2], [0, 2], [1, 2], [0, 3]] },
  cheer: { poses: [{ wave: 0.5, both: 0, tilt: -0.3 }, { wave: 1, both: 0, tilt: -0.6, hop: 0.7, blink: 1 }, { wave: 0.86, both: 0, tilt: -0.4 }], steps: [[0, 1], [2, 1], [1, 3], [2, 2], [1, 3], [2, 2], [1, 3], [2, 2], [0, 1]] },
  highfive: { poses: [{ wave: 0.5, both: 0, look: 0.2 }, { wave: 0.97, both: 0, tilt: -0.5, look: 0.2 }, { wave: 0.84, both: 0, tilt: -0.3, look: 0.2 }], steps: [[0, 1], [2, 1], [1, 3], [2, 3], [1, 3], [2, 3], [1, 6], [0, 1]] },
  shrug: { poses: [{ shrug: 0.5, tilt: 0.4 }, { shrug: 1, tilt: 1, look: 0.3, nod: -0.2 }], steps: [[0, 1], [1, 14], [0, 2]] },
  facepalm: { poses: [{ hold: 0.5, nod: 0.3 }, { hold: 1, nod: 0.9, blink: 1 }, { hold: 1, nod: 0.9, blink: 1, look: 0.4, tilt: 0.3 }], steps: [[0, 2], [1, 7], [2, 3], [1, 3], [2, 3], [1, 5], [0, 2]] },
  dizzy: { poses: [{ tilt: 1, sway: 0.6, blink: 0.4 }, { nod: 0.7, look: 0.5, blink: 0.4 }, { tilt: -1, sway: -0.6, blink: 0.4 }, { nod: -0.7, look: -0.5, blink: 0.4 }], steps: [[0, 3], [1, 3], [2, 3], [3, 3], [0, 3], [1, 3], [2, 3], [3, 3]] },
  sneeze: { poses: [{ nod: -0.6, blink: 0.55 }, { nod: -1, blink: 1 }, { nod: 1, blink: 1, hop: 0.15 }], steps: [[0, 4], [1, 2], [0, 2], [1, 5], [2, 4]] },
  hiccup: { poses: [{ hop: 0.45, nod: -0.5, tilt: 0.3 }], steps: [[0, 1]] },
  mutter: { poses: [{ look: -0.7, nod: 0.4, blink: 0.35 }, { look: 0.6, nod: 0.5, blink: 0.35, tilt: 0.3 }], steps: [[0, 6], [1, 6], [0, 5], [1, 6]] },
  nap: { poses: [{ nod: 0.35, blink: 0.6 }, { nod: 0.75, blink: 1, tilt: 0.5 }, { nod: 0.95, blink: 1, tilt: 0.6 }], steps: [[0, 5], [1, 10], [2, 10], [1, 10], [2, 10], [1, 8], [0, 3]] },
};

/** What is photographed for a move (the first is the bot at rest), and the loop as an index into it for every tick. */
export function loopOf(move: string): { poses: Pose[]; ticks: number[] } {
  const m = MOVES[move] ?? MOVES.hum!;
  const n = LIFE.length;
  const ticks: number[] = [];
  const hold = (i: number, t: number): void => { for (let k = 0; k < t; k += 1) ticks.push(i); };
  const blink = (): void => { hold(1, 1); hold(2, 1); hold(1, 1); };
  hold(0, 8); blink(); hold(0, 6);
  for (const [i, t] of m.steps) hold(n + i, t);
  hold(0, 14); hold(3, 1); hold(4, 13); hold(3, 1); hold(0, 6); blink(); hold(0, 10);
  if (move === "hiccup") { hold(n, 1); hold(0, 12); }
  return { poses: [...LIFE, ...m.poses], ticks };
}
