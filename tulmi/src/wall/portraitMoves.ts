/**
 * HOW A WALL BOT MOVES IN ITS PICTURE (docs/wall3d.md): the few poses photographed for its loop, and the order they are shown in.
 *
 * A loop is stop motion, as a puppet is filmed: a dozen poses held and stepped through at twelve a second. Every one begins and ends
 * standing at rest, blinks, looks about, and does the bot's own signature move once. Poses are bot.py's `pose` arguments.
 */
export type Pose = Partial<Record<"wave" | "both" | "sway" | "blink" | "look" | "nod" | "tilt" | "hop" | "shrug" | "hold" | "breath" | "lag", number>> & { /** Smile (-1 to 1), how open, how wide. */ mouth?: [number, number, number] };

/** Pictures a second in a loop. */
export const TICKS = 12;
/** How it stands: turned a little, so there is a side to see. */
export const REST: Pose = { look: -0.2, tilt: 0.25, sway: 0.2 };

const LIFE: Pose[] = [REST, { ...REST, blink: 0.55 }, { ...REST, blink: 1 }, { look: 0.3, tilt: -0.1, sway: -0.1 }, { look: 0.85, tilt: -0.45, sway: -0.3 }, { ...REST, breath: 0.5, lag: 0.25 }, { ...REST, breath: 1, tilt: 0.2, lag: 0.4 }];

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
  /** Standing is never still: it breathes. 8 ticks. */
  const breathe = (): void => { hold(0, 2); hold(5, 1); hold(6, 3); hold(5, 2); };
  breathe(); blink(); hold(0, 2); hold(5, 1); hold(6, 2); hold(5, 1);
  for (const [i, t] of m.steps) hold(n + i, t);
  hold(0, 2); breathe(); hold(0, 4); hold(3, 1); hold(4, 13); hold(3, 1); hold(0, 6); blink(); breathe(); hold(0, 2);
  if (move === "hiccup") { hold(n, 1); hold(0, 12); }
  return { poses: [...LIFE, ...m.poses], ticks };
}

// ------------------------------------------------------------------ on a video call
/** What a bot does on a call, one loop each: the same as Xobe's (experience/bots/callXobe.ts CALL_LOOPS), in fewer poses. */
export const CALL_STRIPS = ((): Record<string, Array<[Pose, number]>> => {
  const S: [number, number, number] = [0.8, 0, 0.7], stand: Pose = { mouth: S };
  const say = (m: [number, number, number], p: Pose): Pose => ({ ...p, mouth: m });
  const A: [number, number, number] = [0, 0.8, 0.5], E: [number, number, number] = [0, 0.4, 1], O: [number, number, number] = [0, 0.6, 0.1], shut: [number, number, number] = [0.6, 0, 0.5];
  const left: Pose = { look: -0.25, tilt: -0.3, shrug: 0.35 }, right: Pose = { look: 0.3, tilt: 0.3, nod: -0.2, wave: 0.12, both: 0 };
  const ear: Pose = { tilt: 0.9, look: 0.25, mouth: S }, hmm: Pose = { hold: 1, look: 0.55, nod: -0.35, tilt: -0.4, mouth: [0, 0, 0.3] };
  const ha: Pose = { blink: 1, mouth: [1, 0.9, 0.9] }, sad: Pose = { nod: 0.8, tilt: 0.5, look: -0.2, mouth: [-0.8, 0, 0.5] }, wow: Pose = { nod: -0.4, wave: 0.9, both: 0.9, mouth: [0, 0.95, 0.35] };
  return {
    rest: [[stand, 1]],
    hello: [[stand, 3], [{ wave: 0.95, both: 0, tilt: -0.4, mouth: [1, 0.7, 0.8] }, 3], [{ wave: 0.78, both: 0, tilt: -0.25, mouth: [1, 0.7, 0.8] }, 3], [{ wave: 0.95, both: 0, tilt: -0.4, mouth: [1, 0.7, 0.8] }, 3], [{ wave: 0.78, both: 0, tilt: -0.25, mouth: [1, 0.7, 0.8] }, 3], [stand, 10], [{ ...stand, blink: 1 }, 1], [stand, 12]],
    listen: [[ear, 16], [{ ...ear, blink: 1 }, 1], [ear, 9], [{ ...ear, nod: 0.6 }, 3], [ear, 3], [{ ...ear, nod: 0.6 }, 3], [ear, 14], [{ ...ear, blink: 1 }, 1], [ear, 8]],
    think: [[hmm, 14], [{ ...hmm, blink: 1 }, 1], [{ ...hmm, look: -0.5, tilt: 0.3 }, 14], [{ ...hmm, blink: 1 }, 1]],
    talk: [
      [say(A, left), 2], [say(shut, left), 1], [say(E, left), 2], [say(O, left), 2], [say(shut, left), 1], [say(A, left), 2], [say(E, left), 1],
      [say(O, right), 2], [say(A, right), 2], [say(shut, right), 1], [say(E, right), 2], [say(A, right), 2], [say(shut, right), 1], [{ ...say(shut, right), blink: 1 }, 1], [say(O, right), 2], [say(E, right), 2], [say(shut, right), 2],
    ],
    laugh: [[{ ...ha, nod: -0.6, hop: 0.35 }, 2], [{ ...ha, nod: 0.2, tilt: 0.4 }, 2], [{ ...ha, nod: -0.4, tilt: -0.4, hop: 0.2 }, 2], [{ ...ha, nod: 0.2, tilt: 0.4 }, 2]],
    sorry: [[sad, 4], [{ ...sad, mouth: [0, 0.35, 0.3] }, 3], [sad, 3], [{ ...sad, blink: 1 }, 2], [{ ...sad, mouth: [0, 0.35, 0.3] }, 3], [sad, 5]],
    surprised: [[{ ...wow, hop: 0.6 }, 2], [wow, 6], [{ ...wow, mouth: [0, 0.4, 0.5] }, 3], [wow, 4]],
  };
})();
export function callLoops(): { poses: Pose[]; ticks: Record<string, number[]> } {
  const poses: Pose[] = [], at = new Map<string, number>();
  const ix = (p: Pose): number => { const k = JSON.stringify(p); if (!at.has(k)) { at.set(k, poses.length); poses.push(p); } return at.get(k)!; };
  return { ticks: Object.fromEntries(Object.entries(CALL_STRIPS).map(([w, s]) => [w, s.flatMap(([p, n]) => Array<number>(n).fill(ix(p)))])), poses };
}
