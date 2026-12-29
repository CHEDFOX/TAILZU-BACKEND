/**
 * WHAT ASK CAN DO, FOR THE ONE KEY'S BRAIN: the same abilities Ask tells of itself (abilities/list.ts), in a few words each. The brain
 * waits on every use of the key, so it reads this short form and not the whole list. Without it, "shut down in ten minutes" or "draw a
 * circle here" looked like nobody's work, and was typed into the box or given to a bot.
 */
import type { AbilitiesOn } from "../abilities/list.js";

export const CAN_MAX = 700;

/** A computer with the one key has all of these; Ask itself says so when one is switched off there. */
export const ON_COMPUTER: AbilitiesOn = { at: "ask", draws: true, system: true, files: true, looks: true, search: true };

export function canText(on: AbilitiesOn = ON_COMPUTER): string {
  const lines = [
    // Not "send": a message to somebody is its own kind, and must not read as a task.
    "open and work any app or site: click, fill, book, change settings",
    `explain or find what is on the screen${on.looks ? "; take a screenshot" : ""}`,
    ...(on.draws ? ["draw or write on the screen, clear it, teach on a board"] : []),
    ...(on.system ? ["the computer: shut down, restart, sleep, lock, volume, brightness, dark mode"] : []),
    ...(on.files ? ["their files and folders: find, open, move, rename, delete"] : []),
    ...(on.search ? ["look things up on the web"] : []),
    "say what X0 can do",
  ];
  return `X0's helper on this computer does these itself:\n${lines.map((l) => `- ${l}`).join("\n")}\n`
    + "An order for one of these is task, a question answer: not bot, and not write even with a text box in front. "
    + "Words meant for someone to read stay write (\"I'll open it later\").";
}
