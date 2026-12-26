/**
 * THE WAY ON FROM A BUILT-IN BOT'S ANSWER, IN XOBE (docs/talk-door.md section 3, "The card is the way there").
 *
 *   waysAfter({ slug, message, tools, opens }) -> links     the card for the page the answer was about, by rules, no model
 *
 * Each bot's work has a page, and an answer in the thread said "you'll find it on my page" with nothing to press. One card, only where
 * there is something there about THIS ask: the day after something was put on it, meetings when they asked about one, subtitles when they
 * asked for subtitles. An answer that already leaves a card or a need gets no other.
 */
import { goLink, isCard } from "./cards.js";
import { asksDub, asksMeeting, asksSubs } from "./door.js";
import { needOf } from "../botsBots/needs.js";
import { dubOn, subsOn } from "../cinema/switches.js";

type Link = { label: string; url: string };

/** Where a viewer looks, or whether a video holds them: the watch check's page. */
const WATCH = /\b(?:watch\s+check|where\s+(?:do|will|would)\s+(?:people|viewers|they)\s+(?:look|stop|drop|lose)|(?:check|review|rate|test)\s+(?:my|this|our)\s+(?:video|reel|ad|clip|film))\b/i;
const OWN_FILMS = /\b(?:my|the|our)\s+(?:last\s+|latest\s+|new\s+)?(?:film|films|video|videos|reel|reels|clip|clips|storyboard|script|3d|scene|scenes|creation|creations)\b/i;
const CHANGED = /^(?:calendar__(?:add|change|remove)_event|tasks__(?:add|change|tick|remove)_task)$/;

export function waysAfter(o: { slug: string; message: string; tools: readonly string[]; opens: readonly Link[]; mailShort?: boolean; meetings?: boolean }): Link[] {
  if (o.opens.some((x) => isCard(x.url) || needOf(x.url))) return [];
  switch (o.slug) {
    case "plan": return o.tools.some((t) => CHANGED.test(t)) ? [goLink("plan", "Open your Plan")] : [];
    case "mail": return o.meetings && asksMeeting(o.message) ? [goLink("meetings", "Open your meetings")] : o.mailShort ? [] : [goLink("mail", "Open your mail")];
    case "cinema":
      if (subsOn() && asksSubs(o.message)) return [goLink("subs", "Subtitle a video", { line: "Pick it, and the languages" })];
      if (dubOn() && asksDub(o.message)) return [goLink("dub", "Dub a video", { line: "Pick it, and the language" })];
      if (WATCH.test(o.message)) return [goLink("watch", "Check a video", { line: "Where a viewer looks, and what to change" })];
      return OWN_FILMS.test(o.message) ? [goLink("cinema", "Open Kutt")] : [];
    default: return [];
  }
}
