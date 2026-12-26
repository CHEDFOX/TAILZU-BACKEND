/**
 * XOBE WHILE YOU WAIT FOR AN ANSWER (docs/talk-door.md "While you wait"; the pictures: docs/wall3d.md "Xobe while you wait"): one small creature,
 * as large as a word is tall twice over, that goes where the wait is. One of the call's eight, another one each time something is asked.
 *
 *   got     beside the message that has just gone: it has it
 *   peek    over the edge of the box, while there is nothing to show but thinking
 *   read, search, write, say   in the line where the answer will be, doing what is really being done; say, once the answer is coming
 *   stop    not a place: its hand with a stop sign, at the other end of that line (a tap stops it)
 *
 * The pictures are shipped (tulmi/faces/wait, made ahead by scripts/wait3d.ts), and any build that draws a moving picture draws them.
 */
import { CALL_COLOUR_NAMES, type CallColourName } from "./callXobe.js";

export const WAIT_LOOPS = ["got", "peek", "read", "search", "write", "say"] as const;
export type WaitLoop = (typeof WAIT_LOOPS)[number];
export const WAIT_PICTURES = [...WAIT_LOOPS, "stop"] as const;
export type WaitPicture = (typeof WAIT_PICTURES)[number];
/** Part of every address, which is kept for good: put it up when the pictures are made again. */
const WAIT_V = 1;
/** The pictures' own shape: as wide as they are tall by this. */
export const WAIT_SHAPE = 176 / 236;
export const waitPictureName = (colour: CallColourName, loop: WaitPicture): string => `${colour}-${loop}.webp`;
export const waitPicture = (colour: CallColourName, loop: WaitPicture): string =>
  `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/faces/wait/${waitPictureName(colour, loop)}?v=${WAIT_V}`;

/** Who waits with them after `turn` (the newest turn of the thread): the same however often the page is drawn again, another after the next. */
export function whoWaits(user: string, turn: string): CallColourName {
  let h = 2166136261;
  for (const c of `${user}|${turn}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  return CALL_COLOUR_NAMES[((h ^ (h >>> 13)) >>> 0) % CALL_COLOUR_NAMES.length]!;
}
