/**
 * HOW A RULE OF THE SWEEP IS WRITTEN AND RUN (docs/code-safety.md). sinks.ts, trust.ts and config.ts hold the rules; this file holds what they share.
 *
 * A rule finds a place in the text and says how much that place proves:
 *
 *   sure      the line is a flaw whoever calls it (`rejectUnauthorized: false`): a finding of its own
 *   not sure  the line can be one (a query put together from pieces): a lead, which a reader of the file has to answer
 *   "direct"  a lead, unless what a stranger sends stands in the call's first argument as it came (`exec("ping " + req.query.host)`): then it is a finding.
 *             Where it only picks or decides, or was checked above, it stays a lead (sent.ts). "direct-any": in any of its arguments
 *
 * `sure` is for what no check around it could make right. Where one could, the rule is not sure, or says in `doubt` what in the file speaks for it.
 *
 * EVERY PATTERN TAKES TIME IN PROPORTION TO THE TEXT, whatever the text is: it starts at a word, it never puts a repetition inside a repetition, and each
 * stretch it looks along has a length it stops at. Whoever writes a repo would else have a way to stop the check. tests/code-safety-sweep.test.ts runs each
 * one over a megabyte written to stall it.
 *
 * Pure.
 */
import type { ClassId, FileKind, Gain, Reach } from "../types.js";
import { langOf } from "./lines.js";
import { literalsOf } from "./literal.js";
import { inside } from "./near.js";
import { holdsSent, isSentThere } from "./sent.js";

export const JS = ["TypeScript", "JavaScript", "Vue", "Svelte", "Astro", "HTML", "EJS"] as const;
export const PY = ["Python"] as const;
export const GO = ["Go"] as const;
export const RB = ["Ruby", "ERB"] as const;
export const PHP = ["PHP"] as const;
export const JVM = ["Java", "Kotlin", "Scala", "Groovy"] as const;
export const NET = ["C#", "F#", "Visual Basic"] as const;
export const SWIFT = ["Swift", "Objective-C", "Objective-C++"] as const;
export const RUST = ["Rust"] as const;
export const SH = ["Shell"] as const;
export const PAGES = ["HTML", "Vue", "Svelte", "Astro", "EJS", "Handlebars", "ERB", "Jinja", "PHP"] as const;

export interface Rule {
  /** What names it, in a lead, a finding and the re-check. Never changed once it is out: a finding is known by it. */
  id: string;
  cls: ClassId;
  /** Languages it reads, or null for the files `on` picks. */
  langs: readonly string[] | null;
  on?: (path: string, kind: FileKind) => boolean;
  /** A global pattern, where what matters is where it starts; or, for what a pattern cannot say, a function that gives the places. */
  re: RegExp | ((code: string, path: string) => Iterable<number>);
  sure: boolean | "direct" | "direct-any";
  /** With this anywhere in the file a sure place is only a lead: it can be the very thing that makes it right. */
  doubt?: RegExp;
  /** A test talks to itself, with a certificate it made: only a lead there. */
  notInTests?: boolean;
  /** Nothing when it stands in a string: a program that speaks of the setting does not make it. */
  notInText?: boolean;
  /** What the line does, as the start of a finding's words. */
  what: string;
  /** The call's own text, from the match to its closing bracket: it fires only if this is in it, */
  needs?: RegExp;
  /** and not if this is. */
  unless?: RegExp;
  /** Not when all the call is given is one literal. */
  literalOk?: boolean;
  /** Only in a file that holds this somewhere, */
  where?: RegExp;
  /** and not in one that holds this. */
  whereNot?: RegExp;
  gain?: Gain;
  reach?: Reach;
  /** What to change, where the class's own words are too wide. */
  fix?: string;
}

/** Where a rule fired: offsets of its match, and whether the place alone proves it. */
export interface Hit { rule: Rule; at: number; sure: boolean }

// ------------------------------------------------------------------ the call

/** How much of one call is looked at. */
const CALL_MAX = 200;

/** From `at` to the bracket that closes the first one opened after it, or as far as is looked. */
function callAt(code: string, at: number): string {
  const end = Math.min(code.length, at + CALL_MAX);
  let depth = 0;
  for (let i = at; i < end; i++) {
    const c = code.charCodeAt(i);
    if (c === 40 || c === 91 || c === 123) depth++;
    else if (c === 41 || c === 93 || c === 125) { depth--; if (depth <= 0) return code.slice(at, i + 1); }
    else if (c === 59 && depth <= 0) return code.slice(at, i);
  }
  return code.slice(at, end);
}

/** The first argument of a call, as far as the comma after it. Nothing for an object: which of its fields is the risky one, a reader says. */
function firstOf(call: string): string {
  const open = call.indexOf("(");
  // `include pageFor($x)`: the bracket is another's.
  if (open < 0 || /^\s{0,9}(?!new\s)\w{1,30}\s{1,9}\w/.test(call.slice(0, open))) return call;
  if (/^\(\s{0,20}\{/.test(call.slice(open, open + 24))) return "";
  let depth = 0;
  for (let i = open; i < call.length; i++) {
    const c = call.charCodeAt(i);
    if (c === 40 || c === 91 || c === 123) depth++;
    else if (c === 41 || c === 93 || c === 125) depth--;
    else if (c === 44 && depth === 1) return call.slice(open, i);
  }
  return call.slice(open);
}

/** How far a text written out is followed to its end: a long query is one string over many lines. */
const LITERAL_MAX = 6_000;

const blank = (c: number): boolean => c === 32 || (c >= 9 && c <= 13) || c === 160;
const isQuote = (c: number): boolean => c === 34 || c === 39 || c === 96;

/** The end of the string that opens at `at`, or -1: none opens there, it does not end, or something is put into it. */
function literalEnd(code: string, at: number): number {
  let i = at;
  // `r"`, `b'`, `u"`, `@"`: written out all the same. `f"` and `$"` are not.
  for (let n = 0; n < 2 && !isQuote(code.charCodeAt(i)); n++) { if (!"rbuRBU@".includes(code.charAt(i) || " ")) return -1; i++; }
  const q = code.charCodeAt(i);
  if (!isQuote(q)) return -1;
  const long = code.charCodeAt(i + 1) === q && code.charCodeAt(i + 2) === q;
  const end = Math.min(code.length, i + LITERAL_MAX);
  for (i += long ? 3 : 1; i < end; i++) {
    const c = code.charCodeAt(i);
    if (c === 92) { if (code.charCodeAt(i + 1) === 40) return -1; i++; continue; }
    if (c === q && (!long || (code.charCodeAt(i + 1) === q && code.charCodeAt(i + 2) === q))) return i + (long ? 3 : 1);
    if (c === 10 && !long && q !== 96) return -1;
    if (q !== 39 && ((c === 36 && /[A-Za-z_{]/.test(code.charAt(i + 1))) || (c === 35 && code.charCodeAt(i + 1) === 123))) return -1;
  }
  return -1;
}

/** `f("only this")`, `f("this" + "that", x)`: the first thing a call is given is written out, with nothing put into it. */
function isLiteralFirst(code: string, at: number): boolean {
  let i = at;
  const head = Math.min(code.length, at + 120);
  for (; i < head; i++) { const c = code.charCodeAt(i); if (c === 40 || c === 10 || isQuote(c)) break; }
  if (code.charCodeAt(i) === 40) i++;
  for (let n = 0; n < 40; n++) {
    while (blank(code.charCodeAt(i))) i++;
    i = literalEnd(code, i);
    if (i < 0) return false;
    while (blank(code.charCodeAt(i))) i++;
    const c = code.charAt(i);
    if (c === "+" || c === "&" || (c === "." && /[\s"']/.test(code.charAt(i + 1)))) { i++; continue; }
    if (c === '"' || c === "'") continue;
    // `"..." % x`, `"...".format(x)`: what looks written out is not.
    return c === "" || ",)];}=".includes(c) || (c === "." && /^\.(?:strip|trim\w*|stripMargin|stripIndent|to_string|to_owned|into|squish)\(\)/.test(code.slice(i, i + 20)));
  }
  return false;
}

/** `if (process.env.NODE_ENV !== "production")` over a setting, or in front of it: then it is for the people who write the program. */
const WORKSHOP = /__main__|\b(?:localhost|127\.0\.0\.1)\b[^\n]{0,200}$|(?:\bif\b|\bunless\b|\bwhen\b|\?)[^\n]{0,120}(?:NODE_ENV|RAILS_ENV|APP_ENV|FLASK_ENV|__DEV__|\bisDev\w{0,12}|\bis_?(?:dev|local|test)\w{0,10}|IsDevelopment|\blocalhost\b|Rails\.env\.(?:dev|test)|\bdevelopment\b)/;
/** `settings/local.py`, `environments/development.rb`, `src/debug/AndroidManifest.xml`. */
const WORKSHOP_FILE = /(?:^|[/_.-])(?:dev|development|local|debug)(?:[_.-][^/]*|\/[^/]*)$/i;
function onlyInTheWorkshop(code: string, at: number): boolean {
  let from = at;
  for (let n = 0; n < 4 && from > 0 && at - from < 600; n++) from = code.lastIndexOf("\n", from - 1);
  return WORKSHOP.test(code.slice(Math.max(0, from, at - 600), at));
}

/** `test/a.js`, `a.test.ts`, `test_a.py`, `a_test.go`. */
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|spec|e2e|fixtures|testdata)\/|[._-](?:test|spec)\.\w{1,5}$|(?:^|\/)test_[^/]*\.py$/i;

/** The most places of one rule that are kept for one file, sure and not sure apart: what proves nothing never crowds out what does. */
const HITS_MAX = 200;

function* placesOf(rule: Rule, path: string, code: string): Iterable<number> {
  if (typeof rule.re === "function") { yield* rule.re(code, path); return; }
  for (const m of code.matchAll(rule.re)) yield m.index + (m[0].length - m[0].trimStart().length);
}

/** Runs the rules that are for this file over its code (comments already blank). */
export function hitsOf(rules: readonly Rule[], path: string, kind: FileKind, code: string): Hit[] {
  const lang = langOf(path);
  const out: Hit[] = [];
  // Asked once for the file: where nothing that is sent stands anywhere, no call holds it.
  const program = kind === "source" || kind === "test";
  const workshop = WORKSHOP_FILE.test(path);
  const anySent = holdsSent(code);
  const test = kind === "test" || TEST_FILE.test(path);
  let strings: ((at: number) => boolean) | null = null;
  const inText = (at: number): boolean => (strings ??= inside((literalsOf(path, code) ?? []).map((l) => [l.from, l.to] as const)))(at);
  for (const rule of rules) {
    if (rule.langs ? !rule.langs.includes(lang) : !rule.on?.(path, kind)) continue;
    if (rule.where && !rule.where.test(code)) continue;
    if (rule.whereNot?.test(code)) continue;
    const kept = { sure: 0, open: 0 };
    // A command of the database inside a program is run by somebody, at some time: a reader says by whom.
    const doubted = rule.sure !== false && (workshop || (test && rule.notInTests === true) || !!rule.doubt?.test(code) || (rule.cls === "db.rules" && !!rule.langs && lang !== "SQL"));
    let last = -1;
    for (const at of placesOf(rule, path, code)) {
      if (at === last) continue;
      // Leads enough: from here on only a place that proves itself is of use.
      const enough = kept.open >= HITS_MAX;
      if (enough && (rule.sure === false || (rule.sure !== true && !anySent))) break;
      const call = rule.needs || rule.unless || typeof rule.sure === "string" ? callAt(code, at) : "";
      const sure = !doubted && (typeof rule.sure === "boolean" ? rule.sure && !(program && onlyInTheWorkshop(code, at)) : anySent && isSentThere(rule.sure === "direct" ? firstOf(call) : call, code, at));
      if (enough && !sure) continue;
      if (rule.needs && !rule.needs.test(call)) continue;
      if (rule.unless?.test(call)) continue;
      if (rule.literalOk && isLiteralFirst(code, at)) continue;
      if (rule.notInText && inText(at)) continue;
      if (++kept[sure ? "sure" : "open"] > HITS_MAX) { if (sure) break; continue; }
      last = at;
      out.push({ rule, at, sure });
    }
  }
  return out;
}
