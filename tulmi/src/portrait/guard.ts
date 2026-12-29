/**
 * WHAT A PORTRAIT MAY SAY AND WHAT IT MAY BE MADE FROM (docs/portrait.md §4). Checked in code, on the way in and on the way out, whatever
 * the model was told.
 *
 *   readable(text)      a message of theirs the reading may be shown: nothing private in it, no secret
 *   sayable(text)       a line the reading wrote that may be kept: what someone does, never what is wrong with them
 *   writable(text)      a line they wrote themselves
 *
 * BEHAVIOUR, NEVER A DIAGNOSIS. "Decides fast once the options are laid out" helps an answer and they would nod at it. "Anxious", "not very
 * bright" or "an introvert" is a judgement no one asked for, is often wrong, and would colour every answer after it. A false alarm here only
 * means one line less.
 */
import { usableFact } from "../bots/memory.js";
import { sensitive } from "../bots/shared.js";
import { scanForSecrets } from "../code/policy.js";
import { fileFact } from "../you/spaceFile.js";
import { LINE_MAX } from "./types.js";

/** Moods, minds, characters and types: never said of a person. */
const JUDGES: readonly RegExp[] = [
  /\b(?:anxi\w*|stress\w*|nervous\w*|worr(?:y|ies|ied|ier|ying)|lonel\w*|sad(?:ness)?|unhappy|angr\w*|anger|mood\w*|emotion\w*|insecur\w*|fear\w*|afraid|overwhelm\w*|burn(?:ed|t)?[\s-]?out|frustrat\w*|irritab\w*|jealous\w*|asham\w*|guilt\w*|desperat\w*|unstable|fragile|needy|clingy)\b/i,
  /\b(?:iq|intelligen\w*|smart(?:er|est)?|clever\w*|bright|gifted|genius|stupid\w*|dumb|slow[\s-]witted|ignoran\w*|naive|uneducated|incompeten\w*|lazy|laziness|careless\w*|sloppy|immature|childish|selfish\w*|arrogan\w*|vain|greedy|stubborn\w*|weak(?:ness|nesses)?|gullible)\b/i,
  /\b(?:introver\w*|extr[ao]ver\w*|ambiver\w*|neurotic\w*|narciss\w*|psycho\w*|obsess\w*|compulsi\w*|addict\w*|paranoi\w*|personality|temperament|trauma\w*|perfectionis\w*|people[\s-]pleas\w*|[ie][ns][tf][jp]|enneagram|type\s+[ab]\b|big\s+five|conscientious\w*|agreeable\w*|openness)\b/i,
  // Who they are to somebody else, and what they are: not what they do.
  /\b(?:married|divorc\w*|single|dating|girlfriend|boyfriend|affair|pregnan\w*|teenager|elderly|middle[\s-]aged|foreigner|immigrant|poor|rich|wealthy)\b/i,
];

export const judges = (text: string): boolean => JUDGES.some((re) => re.test(text));
/** The words above are English, so a line in another script would go past them unread. The reading is told to write English; this holds it to that. */
const UNREAD = /(?!\p{Script=Latin})\p{L}/u;

/** A message of theirs, as the reading may be shown it: whole, or not at all. */
export function readable(text: string): boolean {
  const t = text.trim();
  return t.length >= 8 && !sensitive(t) && !scanForSecrets([{ path: "said.txt", content: t }]).length && !/\bpassword\b|\bpasscode\b|\botp\b|\bpin\b|\bcvv\b|\baadhaar\b|\bpan\s*(?:card|no)\b/i.test(t);
}

export type Refused = "empty" | "private" | "long";

/** A line they wrote: anything of theirs but what no bot is told (health, faith, politics, money, sexuality), a secret or an order to a bot. */
export function writable(raw: unknown): { ok: true; text: string } | { ok: false; why: Refused } {
  const t = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (t.length < 3) return { ok: false, why: "empty" };
  if (t.length > LINE_MAX) return { ok: false, why: "long" };
  const fact = usableFact(t);
  return fact && !sensitive(fact) ? { ok: true, text: fact } : { ok: false, why: "private" };
}

/** A line the reading wrote, or null: held to the same, never a judgement, and about them alone (people and money have their own places). */
export function sayable(raw: unknown): string | null {
  const t = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "") : "";
  if (t.length < 8 || t.length > LINE_MAX || t.includes("?") || UNREAD.test(t) || judges(t)) return null;
  const w = writable(t);
  if (!w.ok) return null;
  const at = fileFact(w.text);
  return at === "people" || at === "money" ? null : w.text;
}
