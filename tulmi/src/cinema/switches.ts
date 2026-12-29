/**
 * WHETHER DUBBING, SUBTITLES, THE EDIT DESK AND RECIPES ARE ON (CINEMA_DUB, off for now; CINEMA_SUBS, CINEMA_EDIT and CINEMA_RECIPES, on with
 * the cinema bot).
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

/** Recipes (CINEMA_RECIPES, on with the cinema bot): something made, made again with a few things different. */
export function recipesOn(): boolean {
  try { return getConfig().CINEMA_RECIPES === true; } catch { return (process.env.CINEMA_RECIPES ?? "").toLowerCase() !== "false"; }
}

export function subsOn(): boolean {
  try { return getConfig().CINEMA_SUBS === true; } catch { return (process.env.CINEMA_SUBS ?? "").toLowerCase() !== "false"; }
}
