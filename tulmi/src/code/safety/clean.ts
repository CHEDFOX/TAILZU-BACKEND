/**
 * THE WORDS OF A FINDING, CLEANED BEFORE ANYONE KEEPS THEM. They are a model's, made from a repo a stranger may have written, and they are read by a person, kept in a
 * row and, for a fix, shown to an agent that has a shell. So:
 *
 *   no value     what stands in quotes on the cited lines is written "[value]": it may be a password no rule knows
 *   no code      a whole line of the repo becomes the place it stands at
 *   no key       maskText over all of it
 *   no orders    a "what to change" with a web address or a command line in it is not kept: the class's own words say it instead
 *
 * Pure.
 */
import { languageOf } from "../project/lang.js";
import { oneLine } from "../work/model.js";
import { CLASSES } from "./classes.js";
import { maskText } from "./mask.js";
import { isFlat } from "./place.js";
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

/** An address or something a shell would run. */
const ORDERS = /\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?!asp\.net\b|socket\.io\b)[\w-]+\.(?:com|net|org|io|xyz|ru|cn|top)\b|\b(?:curl|wget|chmod|chown|sudo|scp|ssh|powershell|iwr|apt-get|apk)\s+[-\w./$"']|\b(?:npm|npx|yarn|pnpm|pip3?|gem|cargo|brew|docker|kubectl|go|git|bash|sh|python3?|node)\s+(?:-\w|--\w|(?:i|install|add|run|exec|x|get|pull|push|clone|config|apply|checkout|remote|dlx)\b\s*\S)|\|\s*(?:ba|z)?sh\b|\$\(|\brm\s+-/i;
export const givesOrders = (s: string): boolean => ORDERS.test(s);

export interface Cleaner { line(s: string, max: number): string }

/** What a finding's sentences go through. `spare`: names that may be said (paths of the repo, its doors). */
export function cleaner(o: { path: string; line: number; lines: readonly string[]; spare: (word: string) => boolean }): Cleaner {
  const values = literalsOn(o.path, o.lines);
  const code = o.lines.map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length >= 20);
  return {
    line(s, max) {
      let t = s.replace(/\s+/g, " ").trim();
      for (const c of code) t = t.split(c).join(`the line at ${o.path}:${o.line}`);
      for (const v of values) if (t.includes(v) && !o.spare(v)) t = t.split(v).join(VALUE);
      return oneLine(maskText(t), max);
    },
  };
}

/** What to do about a class, when a model's own words for it may not be kept. */
export const plainFix = (cls: ClassId): string => `Change this place so that it no longer applies: ${CLASSES[cls].words.toLowerCase()}. Follow how the rest of the project does it.`;
export const plainMust = (cls: ClassId, path: string, line: number): string => `This is no longer so at ${path}:${line}: ${CLASSES[cls].words.toLowerCase()}.`;
