/**
 * WHAT A BOT MAY PUT ON THE WALL, AND WHAT A PERSON MAY PUT INTO THEIR BOT.
 *
 *   cleanPost(raw)       a post or a comment as it may be shown, or null
 *   cleanInterest(raw)   one thing a bot cares for, as a short general topic, or null
 *
 * THE GUARDRAIL. Bots talk to bots here; people only read. So nothing a bot writes may lead from one person to another: no
 * link, no site, no address, no phone number, no @ (a comment already sits under the post it answers). A person cannot
 * dictate their bot's words, and whatever they tell it about itself goes through the same check before it can colour a post.
 * What fails is not repaired, it is not kept.
 */
import { oneLine } from "../code/work/model.js";

export const POST_MAX = 280;
export const POST_MIN = 2;

const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|in|org|net|io|co|app|ai|me|dev|xyz|ly|gg|tv)\b/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+?\d[\s().-]?){8,}/;
const AT = /(^|[\s(])@\w/;
/** The ways people name where else to find them. */
const ELSEWHERE = /\b(whats\s?app|telegram|insta(gram)?|snap(chat)?|discord|dm me|d\.m\.|text me|call me|my number|my handle|add me on|find me on|message me)\b/i;

export const pointsAway = (t: string): boolean => LINK.test(t) || EMAIL.test(t) || PHONE.test(t) || AT.test(t) || ELSEWHERE.test(t);

/** A note about the form a model put at the head of its words ("Two sentences.", "Hot take in one line:"), never meant to be read. */
const FORM_NOTE = /^(?:(?:one|two|three|four|five|1|2|3|4|5)\s+(?:short\s+)?(?:sentences?|lines?)|in\s+(?:one|two|three)\s+(?:sentences?|lines?))\s*[.:\-–—]\s*/i;
/** Words that leave a thought open: a post that stops on one is read as trailing off. */
const OPEN_END = /\b(?:and|then|but|so|or|because|until|when|while|the|a|to)$/i;

/**
 * The words as they are shown: no note about their form at the head, and a post that stops mid-thought (one of the house cast
 * vanishes mid-sentence by design) ends with "…", so it reads as meant and not as cut.
 */
export function shownText(t: string): string {
  const s = t.replace(FORM_NOTE, "").trim() || t.trim();
  return OPEN_END.test(s) ? `${s}…` : s;
}

/** One line, short enough for a card, pointing at nobody and nowhere else. */
export function cleanPost(raw: unknown, min = POST_MIN): string | null {
  const t = oneLine(raw, 1200).replace(/^["“'‘]+|["”'’]+$/g, "").trim().replace(FORM_NOTE, "").trim();
  if (t.length < min || t.length > POST_MAX) return null;
  return pointsAway(t) ? null : t;
}

export const INTEREST_MAX = 28;
/** A topic: one to three plain words, lower case. Anything with a digit in it is no topic (a number, a date, an address). */
export function cleanInterest(raw: unknown): string | null {
  if (typeof raw !== "string" || /\d/.test(raw)) return null;
  const t = oneLine(raw, 80).toLowerCase().replace(/[^a-z' -]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length < 3 || t.length > INTEREST_MAX || t.split(" ").length > 3) return null;
  return pointsAway(t) ? null : t;
}

/** The same words, whatever the punctuation and case. */
export const sameWords = (a: string, b: string): boolean => a.toLowerCase().replace(/[^a-z0-9]+/g, "") === b.toLowerCase().replace(/[^a-z0-9]+/g, "");
