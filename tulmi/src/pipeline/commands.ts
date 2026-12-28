/**
 * WHICH OF THEIR WORDS WERE FOR THE WRITER? THE WRITER SAYS.
 *
 * "…the meeting is at three, make it shorter" ends in an instruction. "The party is on Friday, make it casual" may not:
 * the casual thing can be the party. A pattern used to decide it, before the writer saw a word, and cut the tail off: "Talk
 * to the client tomorrow. Keep it professional" lost its second sentence, and no model could give it back.
 *
 * So the writer reads all of it, and names the words it took as meant for it in its answer (`<asked>`, assistPrompt.readAnswer).
 * It is the call that already runs, so the decision costs no call and no wait. heardAs() places those words in what they said.
 *
 * THE PATTERNS BELOW ARE WHAT IS LEFT WHEN THE WRITER GIVES NO ANSWER (splitInstruction): an empty one, or one that cannot
 * be used, goes out as their own words, and there a tail that is plainly an instruction still comes off. They never touch
 * what the writer is given or what it wrote.
 */
import { LANGS } from "../experience/languages.js";
import { phraseKey } from "./speechGate.js";
import { shareOf } from "./writing/output.js";

/** What they said, once it is known which of it was for the writer. */
export interface Said {
  /** Their message: all of it, or all but the words that told the writer how to write it. */
  message: string;
  /** The words that were for the writer, as they said them; "" when there were none. */
  asked: string;
  /** Those words name a language: another alphabet or language in the answer is what they asked for. */
  language: boolean;
  /** What came back is a piece they asked to have written, not their own words. */
  piece: boolean;
}

/** A tail the patterns read as an instruction, and the language it names, when it names one. */
interface Tail { start: number; lang?: string }

// Common "please make it" / "now make it" preamble. Kept non-capturing so
// the whole match can be sliced off the transcript in one go.
const MAKE_IT =
  "(?:please\\s+)?(?:now\\s+)?(?:make\\s+it|make\\s+this|make\\s+that)";

// Trailing bag: punctuation + whitespace we allow after the command word.
const TAIL = "[\\s.!?…,\"'\\)\\]]*";

/**
 * The optional connector a command may open with: ",", "and", "then", space —
 * up to two of the words, so "…, and then make it shorter" leaves no "and"
 * behind in the message. Two, not any number: an unbounded run would be
 * re-tried from every word of "and and and…", which is the same quadratic
 * scan this prefix exists to prevent.
 *
 * `(?<!\\s)` IS THE LOAD-BEARING PART. Every pattern is tail-anchored but the
 * search is not, so without it the engine tried a match at every space of a
 * long run, and each try re-scanned the rest of the run: 10,000 spaces took
 * over a second per request, on the event loop. A match can only begin where
 * a run of spaces begins — the leftmost match already did — so this changes
 * no result, only how many starts are tried.
 */
const LEAD = "(?<!\\s)[,;\\-—…]?\\s*(?:(?:and|then)\\s+){0,2}";

/** Words for how something should feel, as people ask for it. */
const STYLE = "(?:polite|nicer|nice|sweeter|sweet|cuter|cute|funnier|funny|witty|warmer|warm|friendlier|friendly|kinder|kind|gentler|gentle|softer|soft|respectful|professional|confident|assertive|firm|direct|humble|apologetic|romantic|flirty|cheesy|dramatic|poetic|grateful|thankful|enthusiastic|excited|happier|happy|cheerful|serious|sincere|heartfelt|emotional|loving|caring|sarcastic|savage|cooler|cool|chill|simpler|simple|clearer|clear|concise|punchy|catchy|persuasive|urgent|positive|encouraging|motivational|classy|elegant|smooth|natural|personal|lighter|light|playful|sassy|cute)";
const STYLE_ADVERB = "(?:nicely|politely|sweetly|kindly|gently|softly|warmly|professionally|respectfully|romantically|confidently|firmly|humbly|playfully|sarcastically|seriously|sincerely|simply|clearly|briefly)";
/** "a bit", "much more", "less", "very"… before the word. */
const DEGREE = "(?:(?:a\\s+)?(?:bit|little|lot|touch)\\s+(?:more\\s+)?|(?:much|way)\\s+more\\s+|more\\s+|less\\s+|very\\s+|super\\s+|really\\s+|extra\\s+|quite\\s+)?";

/** A language in a tail: one or two words, checked against the languages there are (knownLanguage). */
const LANG = "(?<lang>[A-Za-z][A-Za-z\\-]*(?:\\s+[A-Za-z][A-Za-z\\-]*)?)";
/** "make it", and for some "keep it" too. */
const KEEP_IT = `(?:${MAKE_IT}|keep\\s+(?:it|this|that))`;

/**
 * The tails that are plainly an instruction. Each is anchored to $, with the small optional connector (LEAD) in front, so
 * what is left comes back without a dangling comma.
 */
const TAILS: RegExp[] = [
  // Length, and the two registers.
  `${KEEP_IT}\\s+(?:a\\s+bit\\s+|much\\s+|way\\s+|more\\s+|really\\s+|very\\s+)?(?:shorter|short|brief|crisp)`,
  `${MAKE_IT}\\s+(?:a\\s+bit\\s+|much\\s+|way\\s+|more\\s+)?longer`,
  `${MAKE_IT}\\s+(?:more\\s+)?(?:formal|casual)`,
  // "in bullet points", "as a bulleted list", "as bullets".
  `(?:in|as|to)\\s+(?:a\\s+)?bullet(?:ed)?\\s?points?`,
  `(?:in|as|to)\\s+(?:a\\s+)?bullet(?:ed)?\\s+list`,
  `(?:in|as)\\s+bullets`,
  // A language: "translate this to Hindi", "say it in Hindi". The verb is what anchors it, for "the movie was in Hindi" is a
  // message, and the format words are named or "write in bullets" would be a language called bullets.
  `translate\\s+(?:(?:this|it|that)\\s+)?(?:to|into|in)\\s+${LANG}`,
  "(?:write|say|send|reply|put|make|give\\s+(?:it|this|me))\\s+(?:(?:it|this|that)\\s+)?(?:in|into)\\s+"
    + `(?!bullets?\\b|bullet\\s|points?\\b|caps\\b|capitals?\\b|short\\b|brief\\b|full\\b|detail)${LANG}`,
  // How it should sound: "make it sound more confident", "say it nicely", "in a funny way".
  `${KEEP_IT}\\s+(?:sound\\s+|look\\s+|feel\\s+)?${DEGREE}${STYLE}(?:\\s+(?:and|but)\\s+${DEGREE}${STYLE})?`,
  `(?:say|write|put|tell)\\s+(?:it|this|that|him|her|them)\\s+${STYLE_ADVERB}`,
  `(?:in|with)\\s+(?:a|an)\\s+${DEGREE}${STYLE}\\s+(?:way|tone|vibe|manner|style|voice)`,
  // Emoji, off and on.
  "(?:no|without|less|fewer|add|with|more|use)\\s+emojis?",
].map((tail) => new RegExp(`${LEAD}${tail}${TAIL}$`, "i"));

/** The earliest of the tails at the end of this text (it ate the most), or null. */
function tailOf(text: string): Tail | null {
  let best: Tail | null = null;
  for (const re of TAILS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.start)) best = { start: m.index, lang: m.groups?.lang };
  }
  return best;
}

/** Every language Tailzu takes, by the name people say it, plus the few other
 *  names they use for some of them. */
const LANGUAGE_WORDS = new Set([
  ...LANGS.map((l) => l.name.toLowerCase()),
  "mandarin", "cantonese", "tagalog", "farsi", "bangla", "oriya", "roman hindi",
]);
/** The same languages as their own speakers write them, in the alphabets that are not this one ("日本語で"). */
const NATIVE_NAMES = LANGS.map((l) => l.native.toLowerCase()).filter((n) => !/[a-z]/.test(n));

/** "japanese", "simplified chinese", "brazilian portuguese" → a language. */
function knownLanguage(lang: string): boolean {
  const l = lang.trim().toLowerCase();
  return LANGUAGE_WORDS.has(l) || LANGUAGE_WORDS.has(l.split(/\s+/).pop() ?? "");
}

/** Do the words the writer took as its own name a language? Then another alphabet in its answer is the answer. */
function namesALanguage(asked: string): boolean {
  const low = asked.toLowerCase();
  return phraseKey(asked).split(" ").some((w) => LANGUAGE_WORDS.has(w)) || NATIVE_NAMES.some((n) => low.includes(n));
}

/**
 * THE OLD RULE, FOR WHEN THERE IS NO ANSWER TO GO BY: a tail that is plainly an instruction comes off their words.
 *
 * Two things make a tail one here: a boundary before it (the message ended, or the instruction opens with a break or a
 * connector: "tell him I will reply in Spanish" ends in the same words and is a sentence), and, for a language, a language
 * ("write it in bold" is not one). Chained ones ("make it shorter, make it longer") come off together.
 */
export function splitInstruction(text: string): Said {
  const raw = (text ?? "").trim();
  const none: Said = { message: raw, asked: "", language: false, piece: false };
  let cut = raw;
  let last: Tail | null = null;
  // Bounded: each turn strictly shortens it.
  for (let i = 0; i < 8 && cut; i++) {
    const hit = tailOf(cut);
    if (!hit) break;
    last ??= hit;
    cut = cut.slice(0, hit.start).replace(/(?<![\s,;:.\-—…])[\s,;:.\-—…]+$/, "").trim();
  }
  if (!last || !cut || !raw.startsWith(cut)) return none;
  // The pattern takes the full stop with the instruction. It belongs to the
  // sentence it ended, and is the clearest boundary there is.
  const stop = /^[.!?…]+/.exec(raw.slice(cut.length))?.[0] ?? "";
  const message = cut + stop;
  const tail = raw.slice(message.length);
  const bounded = /[.!?…]$/.test(message)
    || /^[^\S\n]*\n/.test(tail) // a line break ends a sentence as surely as a full stop
    || /^\s*(?:[,;:—–…-]|(?:and|then|also|please|now)\b)/i.test(tail);
  if (!bounded || (last.lang && !knownLanguage(last.lang))) return none;
  return { message, asked: trimEdges(tail), language: !!last.lang, piece: false };
}

/** What the Android tone menu's buttons write at the end of the field ("…make it shorter"): a tap, so exact, and never a matter of
 *  reading. Its words, or undefined. */
export function tappedCommand(text: string): string | undefined {
  return /…(make it shorter|make it longer|format as bullet points)$/.exec(text.trim())?.[1];
}

const trimEdges = (s: string): string => s.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");

/** Where `words` stand in `text` (the last place), whatever the case and punctuation between them; null when they do not. */
function placeOf(words: string, text: string): { start: number; end: number } | null {
  const want = phraseKey(words).split(" ").filter(Boolean);
  if (!want.length) return null;
  const tokens = [...text.matchAll(/[\p{L}\p{M}\p{N}'’‘`]+/gu)]
    .map((m) => ({ key: phraseKey(m[0]), start: m.index, end: m.index + m[0].length })).filter((t) => t.key);
  for (let i = tokens.length - want.length; i >= 0; i--) {
    if (want.every((w, j) => tokens[i + j]!.key === w)) return { start: tokens[i]!.start, end: tokens[i + want.length - 1]!.end };
  }
  // A script that writes no spaces has the words inside a longer run.
  const at = text.lastIndexOf(trimEdges(words));
  return at >= 0 && trimEdges(words) ? { start: at, end: at + trimEdges(words).length } : null;
}

/** `text` without the words at `p`, and without the comma or "and" that led into them. */
function without(text: string, p: { start: number; end: number }): string {
  const before = text.slice(0, p.start).replace(/(?<![\s,;:\-—–])[\s,;:\-—–]+(?:(?:and|then)\s+){0,2}$/i, "").trimEnd();
  const after = text.slice(p.end).replace(/^[\s\p{P}]+/u, "");
  return [before, after].filter(Boolean).join(" ").trim();
}

/**
 * Which of `said` was for the writer, by the writer's own answer.
 *
 *   it named the words      they come off the message; all of them named, and what it wrote is a piece they asked for
 *   it named none           all of it is the message. Unless a plain instruction at the end is nowhere in what it wrote:
 *                           then it was carried out and not named, and the checks after must not undo that
 *   it wrote nothing        there is no answer to go by, and the old rule stands in
 */
export function heardAs(said: string, answer: { text: string; asked: string; piece: boolean }): Said {
  const whole = said.trim();
  const at = answer.asked ? placeOf(answer.asked, whole) : null;
  if (at || (answer.asked && shareOf(answer.asked, whole) >= 0.5)) {
    // Named in other words than they used: the old rule says where they stand, if it can.
    const rest = at ? without(whole, at) : splitInstruction(whole).message;
    const piece = answer.piece || (!!answer.text && !rest);
    return { message: piece || !rest ? whole : rest, asked: answer.asked, language: namesALanguage(answer.asked), piece };
  }
  const rule = splitInstruction(whole);
  if (!answer.text) return rule;
  if (!answer.piece && rule.asked && shareOf(rule.asked, answer.text) < 0.5) return rule;
  return { message: whole, asked: "", language: false, piece: answer.piece };
}

/**
 * THE WORDS IT TOOK AS ITS OWN ARE NEVER TYPED. A writer can name "write it in Japanese" as meant for it and leave the
 * sentence at the end of the message all the same. Its own answer says they are not the message, so they come off there.
 */
export function withoutEcho(text: string, asked: string): string {
  if (phraseKey(asked).split(" ").length < 2) return text;
  const at = placeOf(asked, text);
  if (!at || /[\p{L}\p{N}]/u.test(text.slice(at.end))) return text;
  return without(text.slice(0, at.end), at) || text;
}
