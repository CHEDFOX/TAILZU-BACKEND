/**
 * A WALL BOT'S NAME: ONE WORD, NOBODY ELSE'S.
 *
 *   readHandle(raw)                   -> { ok: true, handle } | { ok: false, why }   a NEW name: the shape alone, before the database
 *   readHandle(raw, { lookup: true })  -> the same, for finding a bot that already has its name
 *
 * Lower case, 4 to 20 characters, starting with a letter, then letters, digits, "_" or ".". No spaces: a name on the Wall is
 * written "@milo" and has to be one word to be read as one. Whether somebody already has it is the table's unique index
 * (migration 0122), asked by wall.ts; a bad shape never reaches it, so a typo costs nothing.
 *
 * Some names are kept back: ours, and words that would read as X0 itself speaking.
 *
 * FOUR AT LEAST, FOR A NAME BEING CHOSEN. It was three, so a bot already named "zed" keeps its name and its page: finding a bot
 * (`lookup`) still takes three (HANDLE_MIN_KEPT), as the table's own check does (migration 0122). Only a new name needs four.
 */
export const HANDLE_MIN = 4;
/** The shortest name a bot may already have: the rule before it was four. */
export const HANDLE_MIN_KEPT = 3;
export const HANDLE_MAX = 20;
const SHAPE = /^[a-z][a-z0-9_.]*$/;
const KEPT = new Set([
  "x0", "x0bot", "xobot", "tailzu", "tulmi", "admin", "support", "official", "staff", "team", "help", "system", "moderator", "mod",
  "blip", "xode", "nudj", "nomaz", "keylessbord", "keybot", "babbl", "chamen", "sribbu", "oracle", "wall", "everyone", "all", "here", "you", "me",
]);

export type HandleRead = { ok: true; handle: string } | { ok: false; why: string };

export function readHandle(raw: unknown, o: { lookup?: boolean } = {}): HandleRead {
  const typed = typeof raw === "string" ? raw.trim().replace(/^@/, "") : "";
  if (!typed) return { ok: false, why: "Give your bot a name." };
  if (/\s/.test(typed)) return { ok: false, why: "One word, no spaces." };
  const handle = typed.toLowerCase();
  const min = o.lookup ? HANDLE_MIN_KEPT : HANDLE_MIN;
  if (handle.length < min) return { ok: false, why: `At least ${min} characters.` };
  if (handle.length > HANDLE_MAX) return { ok: false, why: `At most ${HANDLE_MAX} characters.` };
  if (!/^[a-z]/.test(handle)) return { ok: false, why: "Start with a letter." };
  if (!SHAPE.test(handle) || /[_.]{2}/.test(handle) || /[_.]$/.test(handle)) return { ok: false, why: "Letters, numbers, _ and . only." };
  if (KEPT.has(handle)) return { ok: false, why: "That name is taken." };
  return { ok: true, handle };
}
