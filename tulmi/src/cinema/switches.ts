/**
 * WHETHER DUBBING, SUBTITLES AND THE EDIT DESK ARE ON (CINEMA_DUB, off for now; CINEMA_SUBS and CINEMA_EDIT, on with the cinema bot).
 * One place answers each, so the routes, the bot's words and rules, and the front door cannot disagree: with dubbing off nothing offers a
 * dub, nothing sends a person to the cinema bot for one, and its routes answer 404 dub_off. Dubs already made stay where they are.
 */
import { getConfig } from "../config.js";

export function dubOn(): boolean {
  try { return getConfig().CINEMA_DUB === true; } catch { return (process.env.CINEMA_DUB ?? "").toLowerCase() === "true"; }
}

/** The edit desk (CINEMA_EDIT, on with the cinema bot). */
export function editOn(): boolean {
  try { return getConfig().CINEMA_EDIT === true; } catch { return (process.env.CINEMA_EDIT ?? "").toLowerCase() !== "false"; }
}

export function subsOn(): boolean {
  try { return getConfig().CINEMA_SUBS === true; } catch { return (process.env.CINEMA_SUBS ?? "").toLowerCase() !== "false"; }
}
