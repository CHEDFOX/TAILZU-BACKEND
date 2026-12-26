/**
 * CHARACTERS NOBODY SEES. They hide a word from a search, a key from the rules, or whole sentences from a person.
 *
 * Which they are is Unicode's own list (what a screen shows nothing for when it knows no better), and the marks around a gloss. Most have an honest use: an
 * emoji is made of several, Persian and Hindi are written with them. So whether one is worth a word is for bait.ts to say; everything that searches a text
 * searches it without them. Pure.
 */

const SOURCE = String.raw`[\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]`;
const ANY = new RegExp(SOURCE, "u");
/** A run of them. Each gives where it starts and what is in it. */
export const HIDDEN_RUN = new RegExp(`${SOURCE}+`, "gu");
/**
 * They; the spaces that are no plain space where they stand inside a word, for a copied key can have one in it; and all that stands between two strings that are put together,
 * by a sign, by a call or by standing one after the other.
 */
const NOTE = String.raw`(?:(?:\/\/[^\n]{0,120}|\/\*[^*\n]{0,80}\*\/)\s{0,80})?`;
const JOINT = String.raw`["'\x60](?!["'\x60])\s{0,120}(?:\)\s{0,60}\.(?:append|concat|push_str)\(\s{0,20}|${NOTE}(?:(?:[+.&\\]|\|\||\.\.|<>)\s{0,80}${NOTE})?(?:(?<=[\s+.&])[bBrRuUfF@$]{1,2})?)["'\x60]`;
const SPLITS = new RegExp(String.raw`${SOURCE}+|${JOINT}|(?<=[\w+/=.-])[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]{1,4}(?=[\w+/=.-])`, "gu");

export const hasHidden = (text: string): boolean => ANY.test(text);
/** The text without the characters nobody sees. The lines stay. */
export const withoutHidden = (text: string): string => (ANY.test(text) ? text.replace(HIDDEN_RUN, "") : text);

/** A text with some of it taken out, and the way back: `at` takes an offset in it to the offset in the text it came from. */
export interface Squeezed { text: string; at: (i: number) => number }

function without(text: string, re: RegExp): Squeezed | null {
  const parts: string[] = [];
  /** From this offset on, so much is gone before it. */
  const from: number[] = [], gone: number[] = [];
  let last = 0, sum = 0;
  for (const m of text.matchAll(re)) {
    parts.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    sum += m[0].length;
    from.push(last - sum);
    gone.push(sum);
  }
  if (!sum) return null;
  parts.push(text.slice(last));
  return {
    text: parts.join(""),
    at: (i) => {
      let lo = 0, hi = from.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (from[mid]! <= i) lo = mid + 1; else hi = mid; }
      return i + (lo ? gone[lo - 1]! : 0);
    },
  };
}
/** Without what nobody sees. Null: there is none. */
export const unhidden = (text: string): Squeezed | null => (ANY.test(text) ? without(text, HIDDEN_RUN) : null);
/** Without what nobody sees and without odd spaces inside words, for a search for keys. Null: there is neither. */
export const joinedUp = (text: string): Squeezed | null => without(text, SPLITS);
