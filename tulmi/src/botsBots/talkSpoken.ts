/**
 * TALK BY VOICE: AN ANSWER FOR THE EAR, AND FOR THE EYE (experience/bots/screens/bots/talkVoice.ts; routes/bots/botsTalk.ts).
 *
 * A voice conversation in Talk says the answer out loud and shows it in its strip above the box. An answer is written for a
 * chat: "**bold**", lists, links, a code block, an emoji. Read out as it is, a voice says "asterisk asterisk" and spells a web
 * address letter by letter. So for a message sent with mode "voice" the door adds three things to its answer:
 *
 *   spokenOf(text)   what the voice says: plain sentences, no marks, no links or addresses, no emoji, no code; at most about
 *                    900 characters (a minute or so of speech), ending on a sentence. Never empty when there were words.
 *   shownOf(text)    what the screen shows: the whole answer, its lines kept, only the marks taken off (a link keeps its words).
 *   moreOf(turn)     the answer also left something only the chat can draw (a choice, buttons, a change waiting for a yes, a
 *                    card, a picture): the live voice says there is more in the chat, so nothing is silently lost.
 *
 * Pure: no model, no reads. The chat keeps the answer as it was written; these are only how it is said and shown here.
 */

/** About a minute of speech at a calm pace. Past it the rest is in the chat. */
export const SPOKEN_MAX = 900;

const FENCE = /```[\s\S]*?(?:```|$)/g;
const IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
const LINK = /\[([^\]]+)\]\(([^)]*)\)/g;
const AUTOLINK = /<((?:https?:\/\/|mailto:)[^>\s]+)>/gi;
const URL = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;
// Every pictograph and what dresses one (skin tones, the joiner, the variation selector, keycaps, flags' letters).
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}‍️⃣]/gu;

/** The marks off one line of a chat answer, its words kept: a heading's hashes, a quote's ">", bold, italics, inline code, a table's bars. */
function unmark(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/^\s{0,3}>\s?/, "")
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-*:?\s*$/, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\s*\|\s*/g, (m, off: number, all: string) => (off === 0 || off + m.length === all.length ? "" : ", "));
}

/** A list item's bullet or number, off the front of a line. */
const BULLET = /^\s*(?:[-*+•▪◦]|\d{1,3}[.)])\s+/;

/**
 * WHAT THE SCREEN SHOWS: the answer as written, lines and all, without the marks. A link is its words, a picture's link nothing,
 * a code block kept as its lines (the screen can show code; only the voice skips it). Bullets become "• " so a list still reads
 * as one.
 */
export function shownOf(text: string): string {
  const raw = String(text ?? "").replace(/\r\n?/g, "\n");
  return raw
    .replace(/```[^\n]*\n?/g, "")
    .replace(IMAGE, "")
    .replace(LINK, "$1")
    .replace(AUTOLINK, "$1")
    .split("\n")
    .map((l) => (BULLET.test(l) ? `• ${unmark(l.replace(BULLET, ""))}` : unmark(l)).trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * WHAT THE VOICE SAYS. Code is skipped (it cannot be said), a link is said by its words and an address not at all, emoji go, a
 * list's items become sentences (an item with no stop of its own gets one, so the voice pauses between them), and the whole is
 * one run of plain words. Long answers end at the last sentence that fits in SPOKEN_MAX; one with no sentence end in reach is cut
 * at a word.
 *
 * AN ADDRESS TAKES ITS LEAD-IN WITH IT. "See https://…" would be said as "See.", and "Book it on https://… today" as "Book it on
 * today". So the words that only point at an address ("see", "at", "on", "here", "the link"…) go with it, and a sentence left with
 * fewer than two words is not said at all. The address is on the screen and in the chat.
 */
export function spokenOf(text: string, max = SPOKEN_MAX): string {
  const raw = String(text ?? "").replace(/\r\n?/g, "\n");
  const lines = raw
    .replace(FENCE, "\n")
    .replace(IMAGE, "")
    .replace(LINK, "$1")
    .replace(AUTOLINK, GONE)
    .replace(URL, GONE)
    .replace(EMOJI, "")
    .split("\n")
    .map((l) => unmark(l.replace(BULLET, "")).replace(/\s+/g, " ").trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));
  // Each line its own sentence: a list item or a heading with no stop of its own is given one, so the voice pauses after it.
  const joined = lines.map((l) => (/[.!?…:;]["')\]]*$/.test(l) ? l : `${l}.`)).join(" ");
  // An address with no stop after it, followed by a new sentence ("…: https://… Thanks!"), ends its sentence there.
  const said = (joined.replace(/\uE000(?=\s+\p{Lu})/gu, `${GONE}.`).match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)\s*/g) ?? [])
    .map((sentence) => (sentence.includes(GONE) ? withoutAddress(sentence) : sentence))
    .join(" ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  // Nothing left to say of an answer that had words (only an address, only code): the voice says where it is.
  return capAtSentence(said, max) || (/[\p{L}\p{N}]/u.test(raw) ? ON_SCREEN : "");
}

/** What the voice says when nothing of the answer can be said out loud. */
export const ON_SCREEN = "It's on the screen.";

/** Where an address was taken out of what the voice says (a private-use character no answer carries). */
const GONE = "\uE000";
/** The words that only lead in to an address, just before it: they go with it. */
const LEAD_IN = /(?:\s*(?:\b(?:see|visit|open|check(?:\s+out)?|go\s+to|at|on|in|from|to|via|here|the|this|that|our|your|link|website|site|page)\b|[:\-–]))*\s*\uE000/gi;

/** One sentence that held an address: the address and its lead-in out; nothing said when fewer than two words are left. */
function withoutAddress(sentence: string): string {
  const left = sentence.replace(LEAD_IN, "").replace(/\uE000/g, "");
  const words = left.match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [];
  return words.length < 2 ? "" : left;
}

/** At most `max` characters, ending on the last sentence that fits; failing that, at the last whole word, with a stop. */
export function capAtSentence(s: string, max = SPOKEN_MAX): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max + 1);
  let end = -1;
  for (const m of head.matchAll(/[.!?…]["')\]]*(?=\s|$)/g)) {
    const at = (m.index ?? 0) + m[0].length;
    if (at <= max) end = at;
  }
  // A sentence end in the last two thirds: stop there. Earlier than that, a cut at a word keeps more of the answer.
  if (end >= max / 3) return s.slice(0, end).trim();
  const word = head.slice(0, max).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "");
  return word ? `${word}.` : s.slice(0, max);
}

/** What of a kept bot turn a voice screen cannot draw (botsBots/chat.ts ChatTurn, read loosely). */
export interface TurnLike {
  role?: string;
  show?: unknown;
  approvals?: unknown[];
  opens?: unknown[];
  images?: unknown[];
  did?: object | null;
}

/** Did the answer leave anything a voice screen cannot draw: a drawing, buttons, a change waiting, a card, a picture? */
export function moreOf(turns: readonly TurnLike[] | undefined): boolean {
  const bot = [...(turns ?? [])].reverse().find((t) => t?.role === "bot");
  if (!bot) return false;
  const did = bot.did && typeof bot.did === "object" ? Object.values(bot.did as Record<string, unknown>).some((v) => v !== undefined && v !== null && v !== "" && v !== 0) : false;
  return !!bot.show || !!bot.approvals?.length || !!bot.opens?.length || !!bot.images?.length || did;
}
