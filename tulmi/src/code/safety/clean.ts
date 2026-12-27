/**
 * THE WORDS OF A FINDING, CLEANED BEFORE ANYONE KEEPS THEM. They are a model's, made from a repo a stranger may have written, and they are read by a person, kept in a
 * row and, for a fix, shown to an agent that has a shell. So:
 *
 *   no value     what stands in quotes on the cited lines, whole or a part of it (`root:x@tcp(db)`), and what stands there where a password does, is written "[value]"; so is
 *                every word that looks made up and that a file the model was shown holds as a value: it may be a password no rule knows
 *   no code      a whole line of the repo becomes the place it stands at
 *   no key       maskText over all of it
 *   no orders    a "what to change" with a web address or a command line in it is not kept: the class's own words say it instead
 *
 * `cleaner` is for a finding, which cites lines; `saidOf` for every other sentence of a model's (why a lead is no flaw, what a refuter says, the threat model). Both are
 * needed only where the files are at hand: the store runs maskText over all words whoever sends them (kept.ts). Pure.
 */
import { languageOf } from "../project/lang.js";
import { oneLine } from "../work/model.js";
import { CLASSES } from "./classes.js";
import { maskText } from "./mask.js";
import { isFlat } from "./place.js";
import { nearSecrets } from "./sweep/secrets.js";
import { isMade, isOdd } from "./sweep/worth.js";
import type { ClassId } from "./types.js";

const VALUE = "[value]";

/** No sentence we keep is longer (gates.ts), so nothing longer can stand in one. */
const LITERAL_MAX = 700;
/** How much of a line of settings is read for the value a name is given. */
const SETTING_MAX = 4_000;

/** The strings of a line, each looked at once: a quote that no other closes is left out for the rest of the line. */
function stringsOn(l: string, out: Set<string>): void {
  let open = "";
  for (let i = 0; i < l.length; i += 1) {
    const q = l[i]!;
    if ((q !== '"' && q !== "'" && q !== "`") || open.includes(q)) continue;
    let j = i + 1;
    while (j < l.length && l[j] !== q) j += l[j] === "\\" ? 2 : 1;
    if (j >= l.length) { open += q; continue; }
    if (j - i > 6 && j - i <= LITERAL_MAX) out.add(l.slice(i + 1, j));
    i = j;
  }
}

/** What is written out on some lines: strings of 6 characters or more with no space in them, and in a file of settings what a name is given. Longest first. */
export function literalsOn(path: string, lines: readonly string[]): string[] {
  const out = new Set<string>();
  const settings = isFlat(path) || /^(?:Shell|)$/.test(languageOf(path));
  for (const l of lines) {
    stringsOn(l, out);
    const m = settings ? /[:=]\s{0,200}["']?([^\s"'#]{6,700})["']?\s*(?:#.*)?$/.exec(l.slice(0, SETTING_MAX)) : null;
    if (m) out.add(m[1]!);
  }
  return [...out].filter((v) => v.length >= 6 && !/\s/.test(v)).sort((a, b) => b.length - a.length);
}

/** What a string is put together from, each part looked at by itself: `root:x@tcp(db:3306)/shop`. */
const PARTS = /[^\s:@/${}=;,"'`?&()<>[\]|]{6,300}/g;

/** All that must not be said again of some lines: what is written out on them, the parts of it that look made up, and what stands where a password does. Longest first. */
function valuesOn(path: string, lines: readonly string[]): string[] {
  const out = new Set(literalsOn(path, lines));
  const strings = new Set<string>();
  for (const l of lines) stringsOn(l, strings);
  for (const s of strings) for (const m of s.matchAll(PARTS)) if (isMade(m[0]) || isOdd(m[0])) out.add(m[0]);
  const text = lines.join("\n");
  for (const b of nearSecrets(path, text)) { const v = text.slice(b.from, b.to).trim(); if (v.length >= 4 && !v.includes("\n")) out.add(v); }
  return [...out].sort((a, b) => b.length - a.length);
}

/** Whether a file uses this word as a name of its own: `s3Client.send(`, `oauth2Url =`. What stands in quotes or behind a `:` is none. */
function isNameIn(text: string, word: string): boolean {
  let seen = 0;
  for (let i = text.indexOf(word); i >= 0 && seen < 200; i = text.indexOf(word, i + word.length), seen++) {
    if (/[\w"'`:@/=$-]/.test(text[i - 1] ?? "") || /[\w-]/.test(text[i + word.length] ?? "")) continue;
    if (/^\s{0,3}(?:[.([,;)\]}]|[-+*]?=|:|=>|$)/.test(text.slice(i + word.length, i + word.length + 6))) return true;
  }
  return false;
}

/** The words of a sentence that look made up and that a file holds, but not as a name. */
function valuesSaid(s: string, texts: ReadonlyMap<string, string>): string[] {
  const out = new Set<string>();
  for (const m of s.matchAll(PARTS)) {
    const word = m[0].replace(/[.!*-]+$/, "");
    if (out.has(word) || !(isOdd(word) || (isMade(word) && /[^\w.-]/.test(word)))) continue;
    const held = [...texts.values()].filter((t) => t.includes(word));
    if (held.length && !held.some((t) => isNameIn(t, word))) out.add(word);
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** An address or something a shell would run. */
const ORDERS = /\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?!asp\.net\b|socket\.io\b)[\w-]+\.(?:com|net|org|io|xyz|ru|cn|top)\b|\b(?:curl|wget|chmod|chown|sudo|scp|ssh|powershell|iwr|apt-get|apk)\s+[-\w./$"']|\b(?:npm|npx|yarn|pnpm|pip3?|gem|cargo|brew|docker|kubectl|go|git|bash|sh|python3?|node)\s+(?:-\w|--\w|(?:i|install|add|run|exec|x|get|pull|push|clone|config|apply|checkout|remote|dlx)\b\s*\S)|\|\s*(?:ba|z)?sh\b|\$\(|\brm\s+-/i;
export const givesOrders = (s: string): boolean => ORDERS.test(s);

export interface Cleaner { line(s: string, max: number): string }

type Spare = (word: string) => boolean;
const without = (s: string, values: readonly string[], spare: Spare): string => values.reduce((t, v) => (t.includes(v) && !spare(v) ? t.split(v).join(VALUE) : t), s);

/** What any sentence of a model's goes through before it is kept, when it was not made for a finding. `texts`: the files it was shown, as they are, by path. */
export const saidOf = (texts: ReadonlyMap<string, string>, spare: Spare = () => false): Cleaner => ({
  line(s, max) { const t = s.replace(/\s+/g, " ").trim(); return oneLine(maskText(without(t, valuesSaid(t, texts), spare)), max); },
});

/** What a finding's sentences go through. `spare`: names that may be said (paths of the repo, its doors). `texts`: the files the model was shown, when they are at hand. */
export function cleaner(o: { path: string; line: number; lines: readonly string[]; spare: Spare; texts?: ReadonlyMap<string, string> }): Cleaner {
  const values = valuesOn(o.path, o.lines);
  const rest = saidOf(o.texts ?? new Map(), o.spare);
  const code = o.lines.map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length >= 20);
  return {
    line(s, max) {
      let t = s.replace(/\s+/g, " ").trim();
      for (const c of code) t = t.split(c).join(`the line at ${o.path}:${o.line}`);
      return rest.line(without(t, values, o.spare), max);
    },
  };
}

/** What to do about a class, when a model's own words for it may not be kept. */
export const plainFix = (cls: ClassId): string => `Change this place so that it no longer applies: ${CLASSES[cls].words.toLowerCase()}. Follow how the rest of the project does it.`;
export const plainMust = (cls: ClassId, path: string, line: number): string => `This is no longer so at ${path}:${line}: ${CLASSES[cls].words.toLowerCase()}.`;
