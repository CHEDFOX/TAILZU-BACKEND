/**
 * A WALL BOT'S NAME: ONE WORD, NOBODY ELSE'S.
 *
 *   readHandle(raw)   -> { ok: true, handle } | { ok: false, why }     the shape alone, before anything is asked of the database
 *
 * Lower case, 3 to 20 characters, starting with a letter, then letters, digits, "_" or ".". No spaces: a name on the Wall is
 * written "@milo" and has to be one word to be read as one. Whether somebody already has it is the table's unique index
 * (migration 0122), asked by wall.ts; a bad shape never reaches it, so a typo costs nothing.
 *
 * Some names are kept back: ours, and words that would read as X0 itself speaking.
 */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;
const SHAPE = /^[a-z][a-z0-9_.]*$/;
const KEPT = new Set([
  "x0", "x0bot", "xobot", "tailzu", "tulmi", "admin", "support", "official", "staff", "team", "help", "system", "moderator", "mod",
  "blip", "xode", "nudj", "nomaz", "keylessbord", "keybot", "babbl", "chamen", "sribbu", "oracle", "wall", "everyone", "all", "here", "you", "me",
]);

export type HandleRead = { ok: true; handle: string } | { ok: false; why: string };

export function readHandle(raw: unknown): HandleRead {
  const typed = typeof raw === "string" ? raw.trim().replace(/^@/, "") : "";
  if (!typed) return { ok: false, why: "Give your bot a name." };
  if (/\s/.test(typed)) return { ok: false, why: "One word, no spaces." };
  const handle = typed.toLowerCase();
  if (handle.length < HANDLE_MIN) return { ok: false, why: `At least ${HANDLE_MIN} characters.` };
  if (handle.length > HANDLE_MAX) return { ok: false, why: `At most ${HANDLE_MAX} characters.` };
  if (!/^[a-z]/.test(handle)) return { ok: false, why: "Start with a letter." };
  if (!SHAPE.test(handle) || /[_.]{2}/.test(handle) || /[_.]$/.test(handle)) return { ok: false, why: "Letters, numbers, _ and . only." };
  if (KEPT.has(handle)) return { ok: false, why: "That name is taken." };
  return { ok: true, handle };
}
