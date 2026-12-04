/**
 * THE PRODUCER: how much ceremony a request deserves (docs/cinema.md "The crew").
 *
 * A real production does not hold a script read-through for a five-second shot of rain on a window, and it does not shoot a three-minute
 * film without anyone reading the script. The producer decides that, from the request, before anyone else starts, so every request is
 * made the way it should be rather than all of them the way a film is:
 *
 *   clip    one moment, fifteen seconds or less - a shot for a reel, a product turning, a mood. Nobody is asked anything: the crew writes,
 *           draws, films, checks and cuts it, and the person gets the clip. This is the one the big tools are built around, and the one
 *           that has to feel instant.
 *   short   up to forty-five seconds - an ad, a reel with a little story. The person is asked once, at the storyboard, where the film can
 *           be watched as an animatic and changed in plain words before a second of video is paid for. The script is in the storyboard.
 *   film    longer, or anything the person asks to read first. Asked twice: the script, then the storyboard and its price.
 *
 * Asking is a gate on money, never on the work itself: the same director, DP, eye and editor work on all three, and a gate the producer
 * skips still runs every check the person would have been shown (the caps per film and per day, the plan's allowance). When one of those
 * says no, the film simply waits at that step for the person, exactly as a film would.
 *
 * The lane also tells the director what kind of thing it is writing (`laneBrief`): a clip is one idea that lands in its first second, not a
 * story compressed into fifteen.
 */
import type { Film, Lane } from "./types.js";

export const CLIP_MAX_SECONDS = 15;
export const SHORT_MAX_SECONDS = 45;

/** The lane for a request: the one the person asked for when they asked, otherwise by its length. */
export function laneFor(o: { length: number; lane?: unknown; review?: boolean }): Lane {
  if (o.lane === "clip" || o.lane === "short" || o.lane === "film") return o.lane;
  if (o.review) return "film";
  if (o.length <= CLIP_MAX_SECONDS) return "clip";
  if (o.length <= SHORT_MAX_SECONDS) return "short";
  return "film";
}

/** A film made before there were lanes asked at both gates, and still does. */
export const laneOf = (f: Pick<Film, "lane">): Lane => f.lane ?? "film";

/** Whether the person is asked to approve the script. */
export const asksScript = (lane: Lane): boolean => lane === "film";

/** Whether the person is asked to approve the storyboard and its price. */
export const asksBoard = (lane: Lane): boolean => lane !== "clip";

/** What the director is told about the kind of thing it is writing. */
export function laneBrief(lane: Lane): string {
  switch (lane) {
    case "clip":
      return "FORMAT: a clip - one moment, not a story. One to three shots in one place, the hook in its very first second, a clear ending frame. " +
        "No voice-over unless the idea asks for one; lines only if the idea has someone speak.";
    case "short":
      return "FORMAT: a short - a hook in the first two seconds, one turn, a payoff on the last shot. Every shot earns its seconds.";
    default:
      return "FORMAT: a film - a beginning, a turn and an end, with room for the moments that carry it.";
  }
}
