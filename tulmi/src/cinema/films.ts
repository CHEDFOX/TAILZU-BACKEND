/**
 * WHETHER FILMS ARE ON (CINEMA_FILMS, on by default with the cinema bot; docs/cinema.md). Off, the cinema bot is pictures and 3D: an idea
 * is shown as a picture, and the picture is built in 3D (docs/cinema-3d.md §2a). Films already made stay; none can be started or moved
 * forward, and nothing offers one. One place answers it, so the routes, the tick, the page and the chat cannot disagree.
 */
import { getConfig } from "../config.js";

export function filmsOn(): boolean {
  try { return getConfig().CINEMA_FILMS === true; } catch { return (process.env.CINEMA_FILMS ?? "").toLowerCase() !== "false"; }
}
