/**
 * HOW A RULE OF THE SWEEP IS WRITTEN AND RUN (docs/code-safety.md). sinks.ts, trust.ts and config.ts hold the rules; this file holds what they share.
 *
 * A rule finds a place in the text and says how much that place proves:
 *
 *   sure      the line is a flaw whoever calls it (`rejectUnauthorized: false`): a finding of its own
 *   not sure  the line can be one (a query put together from pieces): a lead, which a reader of the file has to answer
 *   "direct"  a lead, unless what a stranger sends stands in the call's first argument (`exec("ping " + req.query.host)`): then it is a finding.
 *             "direct-any": in any of its arguments
 *
 * EVERY PATTERN TAKES TIME IN PROPORTION TO THE TEXT, whatever the text is: it starts at a word, it never puts a repetition inside a repetition, and each
 * stretch it looks along has a length it stops at. Whoever writes a repo would else have a way to stop the check. tests/code-safety-sweep.test.ts runs each
 * one over a megabyte written to stall it.
 *
 * Pure.
 */
import type { ClassId, FileKind, Gain, Reach } from "../types.js";
import { langOf } from "./lines.js";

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

// -------------------------------------------------------- what a stranger sends

/** What comes in with a request, in every language read here, as it is written inside a call. */
const SENT = new RegExp([
  String.raw`\b(?:req|request|ctx\.request|ctx\.req|c\.req|event\.request)\.(?:query|body|params|param|headers?|cookies|files?|form|args|values|json|GET|POST|COOKIES|FILES|data|url|originalUrl|nextUrl|rawBody|QueryString|Query|Form|Params|RouteValues|getParameter|getHeader|formData|text)\b`,
  String.raw`\b(?:ctx|context|event)\.(?:query|params|body|queryStringParameters|pathParameters|rawQueryString)\b`,
  String.raw`\bsearchParams\.get\(`, String.raw`\bparams\[:?["'\w]`, String.raw`\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b`, String.raw`\$request->(?:input|query|get|post|all)\b`, String.raw`php://input`,
  String.raw`\br\.(?:URL\.(?:Query|Path|RawQuery)|FormValue|PostFormValue|Header\.Get|PathValue)`, String.raw`\bmux\.Vars\(`, String.raw`\bc\.(?:Query|Param|PostForm|DefaultQuery|FormValue|QueryParam)\(`,
  String.raw`\bgetParameter\(`, String.raw`\bRequest\.(?:Query|Form|QueryString|Params|Headers|Cookies)\b`, String.raw`\blocation\.(?:hash|search|href)\b`,
].join("|"));
/** What takes the sting out of it, or decides what it may be. With one of these in the call it is a reader's to judge. */
const TAMED = /\b(?:parseInt|Number|parseFloat|int|float|uuid|UUID|Atoi|intval|parse_str|encodeURIComponent|escape\w*|sanitize\w*|Sanitize\w*|quote\w*|basename|Base|secure_filename|DOMPurify|purify|shellescape|escapeshellarg|htmlspecialchars|htmlentities|bleach|safeParse|validate\w*|is[A-Z]\w*|allow\w*|ALLOW\w*|safe\w*)\b|[sS]chema\.\w*parse/;

/** Whether what a stranger sends stands in this piece of code as it came. */
const isSent = (piece: string): boolean => SENT.test(piece) && !TAMED.test(piece);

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
  if (open < 0) return call;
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
  const anySent = SENT.test(code);
  for (const rule of rules) {
    if (rule.langs ? !rule.langs.includes(lang) : !rule.on?.(path, kind)) continue;
    if (rule.where && !rule.where.test(code)) continue;
    if (rule.whereNot?.test(code)) continue;
    const kept = { sure: 0, open: 0 };
    let last = -1;
    for (const at of placesOf(rule, path, code)) {
      if (at === last) continue;
      // Leads enough: from here on only a place that proves itself is of use.
      const enough = kept.open >= HITS_MAX;
      if (enough && (rule.sure === false || (rule.sure !== true && !anySent))) break;
      const call = rule.needs || rule.unless || typeof rule.sure === "string" ? callAt(code, at) : "";
      const sure = typeof rule.sure === "boolean" ? rule.sure : anySent && isSent(rule.sure === "direct" ? firstOf(call) : call);
      if (enough && !sure) continue;
      if (rule.needs && !rule.needs.test(call)) continue;
      if (rule.unless?.test(call)) continue;
      if (rule.literalOk && isLiteralFirst(code, at)) continue;
      if (++kept[sure ? "sure" : "open"] > HITS_MAX) { if (sure) break; continue; }
      last = at;
      out.push({ rule, at, sure });
    }
  }
  return out;
}
