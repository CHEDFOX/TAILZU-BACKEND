/**
 * PHRASES WITH HOLES: our words around somebody's name, a time or a number, said so that they can be put into another language.
 *
 *   w("{who} said done", { who: "Dad" })   our words, with what goes into them. Translated as the one sentence it is, then filled
 *   v("BESCOM")                            a name, a time or a number on its own: never translated
 *   saying(node, line)                     a Text node that says a line of these, with a dot between them
 *
 * WHY. The localizer (i18n.ts) translates a string whole, once for everybody, and keeps the answer. "Dad said done" written out is a new string for every
 * name there is: each one is paid for, waits for its translation, and sends a family's names to a translator. Cut in two ("Dad" + "said done") it is worse:
 * half a sentence comes back with the wrong word order and the wrong ending in Hindi, Tamil or German. The phrase with its hole is one string for everybody,
 * and whoever translates it can put {who} where that language wants it.
 *
 * HOW. The node carries the line twice: `content`, already filled in English (what an English reader gets, and what is drawn wherever the localizer does not
 * run), and the phrases themselves under a mark of the server's own. i18n.ts translates the phrases, fills them and writes `content` again; the mark never
 * leaves the server (verbatim.ts stripVerbatim takes it off with its own). A translation that lost a hole is not used: better English than a line with
 * nobody in it.
 *
 * Pure.
 */
import type { Node } from "../../../shared/types/sdui.js";

export type Phrase = { w: string; f?: Readonly<Record<string, string>> } | { v: string };

/** A line: phrases, drawn with a dot between them ("Done, you said yes · Gmail"). */
export type Line = readonly Phrase[];

/** The mark on a node, holding its phrases. */
export const PHRASES_PROP = "phrases";

/** Our words, and what goes into their holes. */
export const w = (words: string, fill?: Readonly<Record<string, string | number>>): Phrase =>
  (fill ? { w: words, f: Object.fromEntries(Object.entries(fill).map(([k, x]) => [k, String(x)])) } : { w: words });

/** A name, a time or a number, as it is. */
export const v = (value: string | number): Phrase => ({ v: String(value) });

const HOLE = /\{([a-z]+)\}/g;

/** Does it still have every hole it was sent with? */
const whole = (said: string, f: Readonly<Record<string, string>>): boolean => Object.keys(f).every((k) => said.includes(`{${k}}`));

/** A phrase as it is read. `tr` puts our words into the person's language; without it they are English. What fills a hole is never looked at for holes. */
export function phraseText(p: Phrase, tr: (words: string) => string = (s) => s): string {
  if ("v" in p) return p.v;
  const { w: words, f } = p;
  const said = tr(words);
  if (!f) return said;
  return (whole(said, f) ? said : words).replace(HOLE, (hole, k: string) => (Object.hasOwn(f, k) ? f[k]! : hole));
}

/** A line as it is read. */
export const lineText = (l: Line, tr?: (words: string) => string): string => l.map((p) => phraseText(p, tr)).filter(Boolean).join(" · ");

/**
 * What a Text node is given. Both apps read a prop that starts with "@" as the name of one of their own labels, and draw nothing when they have none by it;
 * "\@" is the character (bots/kit.ts atText).
 */
const asContent = (s: string): string => (s.startsWith("@") ? `\\${s}` : s);

export const phrasesOf = (n: Node): Line | null => {
  const l = n.props?.[PHRASES_PROP];
  return Array.isArray(l) ? l as Line : null;
};

/** `n` (a Text node), saying `line`. */
export const saying = (n: Node, line: Line): Node => ({ ...n, props: { ...(n.props ?? {}), content: asContent(lineText(line)), [PHRASES_PROP]: line } });

/** The words of a node that says a line, in the person's language (i18n.ts). */
export const contentIn = (l: Line, tr: (words: string) => string): string => asContent(lineText(l, tr));
