/**
 * WHETHER DUBBING AND SUBTITLES ARE ON (CINEMA_DUB, off for now; CINEMA_SUBS, on with the cinema bot). One place answers each, so the
 * routes, the bot's words and rules, and the front door cannot disagree: with dubbing off nothing offers a dub, nothing sends a person to
 * the cinema bot for one, and its routes answer 404 dub_off. Dubs already made stay where they are.
 */
import { getConfig } from "../config.js";

export function dubOn(): boolean {
  try { return getConfig().CINEMA_DUB === true; } catch { return (process.env.CINEMA_DUB ?? "").toLowerCase() === "true"; }
}

export function subsOn(): boolean {
  try { return getConfig().CINEMA_SUBS === true; } catch { return (process.env.CINEMA_SUBS ?? "").toLowerCase() !== "false"; }
}
