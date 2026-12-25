/**
 * WHAT OF A PROGRAM IS WRITTEN OUT, AND WHAT IS CODE (docs/code-safety.md, cover.ts). A password stands in a string, in a comment or as a number; a condition, the name of
 * a guard and a call never are one. Whoever pairs quotes by counting them takes the code between two strings for a third.
 *
 * So the text is read once from its start, the way the language does it: comments, strings in every quote, templates with the code inside `${...}` taken apart, patterns
 * between slashes, texts that go on to a word of their own. A string that does not end on its line, where its language wants it to, is a mark and no string, so that one
 * odd sign costs a line and not the file.
 *
 * lines.ts reads comments too, and says "code" in doubt, for the rules must miss nothing. Here it is the other way round: in doubt it is a string, for the mask covers
 * strings. Null: a language that nobody here knows, or a text made to stall this; nothing is said of it.
 *
 * Pure, and one pass.
 */
import { extOf } from "../../project/lang.js";
import { langOf } from "./lines.js";

export interface Literal {
  from: number; to: number;
  /** The quote it stands in; "#" a comment, "/" a pattern. */
  quote: string;
}

interface Way {
  /** What opens a comment that ends with its line. */
  line: readonly string[];
  /** Slash and star. */
  star?: boolean;
  /** Quotes that a string may be written in, and those of them that go on over lines. */
  quotes: string;
  many?: string;
  triple?: boolean;
  /** Between single quotes stands one letter. */
  letter?: boolean;
  /** Between back quotes, `${...}` holds code again. */
  holes?: boolean;
  slashes?: boolean;
  /** `%q(x)`, `q{x}`; `<<END`; `[[x]]`; `r#"x"#`, `R"(x)"`. */
  percent?: boolean; here?: boolean; bracket?: boolean; hashed?: boolean;
}

const JS: Way = { line: ["//"], star: true, quotes: "\"'`", many: "`", holes: true, slashes: true };
const C: Way = { line: ["//"], star: true, quotes: "\"", letter: true };
const WAYS: Readonly<Record<string, Way>> = {
  TypeScript: JS, JavaScript: JS, Go: { ...C, quotes: "\"`", many: "`" }, Rust: { ...C, many: "\"", hashed: true }, C, "C++": { ...C, hashed: true }, "C#": { ...C, triple: true, many: "\"" }, Java: { ...C, triple: true }, Kotlin: { ...C, triple: true },
  Swift: { ...C, triple: true, hashed: true }, Scala: { ...C, triple: true }, Groovy: { ...C, quotes: "\"'", letter: false, triple: true, slashes: true }, Dart: { ...C, quotes: "\"'", letter: false, triple: true },
  Solidity: { ...C, quotes: "\"'", letter: false }, Python: { line: ["#"], quotes: "\"'", triple: true }, Ruby: { line: ["#"], quotes: "\"'`", many: "\"'`", slashes: true, percent: true, here: true },
  Perl: { line: ["#"], quotes: "\"'`", many: "\"'`", slashes: true, percent: true, here: true }, PHP: { line: ["//", "#"], star: true, quotes: "\"'`", many: "\"'`", here: true }, Lua: { line: ["--"], quotes: "\"'", bracket: true },
};

/** A string that never ends is given up after so much. */
const MANY_MAX = 20_000;
/** Before a slash that opens a pattern stands a sign or one of these words. */
const BEFORE_PATTERN = /(?:^|[(,=:[!&|?{};+\-*%~^<>\n])$|\b(?:return|typeof|case|in|of|do|else|void|delete|throw|and|or|not|if|unless|when|yield|await)$/;
const SHUTS: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}", "<": ">" };
const HERE = /<<<?[-~]?[ \t]{0,3}(["'`]?)([A-Za-z_]\w{0,60})\1[^\n]{0,400}\n/y;
const PERCENT = /(?:%[qQwWiI]?|\bq[qw]?\s?)([([{<|!/])/y;
const HASHED = /(?:\bb?r(#{1,6})"|\bR"([^\s()\\"]{0,16})\(|(#{1,4})")/y;
const TICK_PAGE = /^(?:vue|svelte|astro)$/;

class Reader {
  readonly out: Literal[] = [];
  constructor(private readonly text: string, private readonly way: Way) {}

  /** Templates that never ended. After a few of them a back quote is only a mark: each is read to the end of the text. */
  private open = 0;
  /** What was read for a string and was none. A text made of quotes that never end is one nobody can read: past this it is given up. */
  private waste = 0;
  get isLost(): boolean { return this.waste > this.text.length * 8 + 10_000; }
  /** Texts up to a word whose word never came. */
  private lost = 0;
  /** Up to here no slash opens a pattern: one was tried and did not close. */
  private noPattern = -1;
  /** Where each end stands next, so that asking for it from every place costs one pass in all. */
  private readonly ends = new Map<string, number>();

  private next(what: string, from: number): number {
    const had = this.ends.get(what);
    if (had !== undefined && (had === -1 || had >= from)) return had;
    const at = this.text.indexOf(what, from);
    this.ends.set(what, at);
    return at;
  }

  private put(from: number, to: number, quote: string): void { if (to > from) this.out.push({ from, to, quote }); }

  /** Where the pattern that opens at `i` closes, on its own line, or -1. */
  private pattern(i: number): number {
    const { text } = this;
    if (i < this.noPattern) return -1;
    let set = false;
    let k = i + 1;
    for (; k < text.length && k - i < 2_000; k++) {
      const c = text[k]!;
      if (c === "\n") break;
      if (c === "\\") k++;
      else if (c === "[") set = true;
      else if (c === "]") set = false;
      else if (c === "/" && !set) return k;
    }
    this.noPattern = k;
    return -1;
  }

  /** Reads code from `i`, until the brace that closes a hole when `inner`. Gives where it stopped. */
  code(start: number, inner: boolean, nest: number): number {
    const { text, way } = this;
    let depth = 0;
    let solid = start - 1;
    for (let i = start; i < text.length; i++) {
      const c = text[i]!;
      if (c === " " || c === "\t" || c === "\n" || c === "\r") { if (c === "\n" && !way.slashes) solid = i; continue; }
      if (inner) { if (c === "{") depth++; else if (c === "}" && depth-- === 0) return i; }
      if (way.star && c === "/" && text[i + 1] === "*") { const end = this.next("*/", i + 2); const to = end < 0 ? text.length : end; this.put(i + 2, to, "#"); i = to + 1; continue; }
      const mark = way.line.find((m) => text.startsWith(m, i));
      if (mark && !(mark === "#" && text[i + 1] === "[") && !(mark === "--" && text.startsWith("[[", i + 2))) { const eol = text.indexOf("\n", i); const to = eol < 0 ? text.length : eol; this.put(i + mark.length, to, "#"); i = to - 1; continue; }
      if (way.quotes.includes(c)) { i = this.string(i, c, nest); solid = i; continue; }
      if (c === "'" && way.letter) { const m = /^'(?:\\.[^'\n]{0,10}|[^\\'\n]{1,2})'/.exec(text.slice(i, i + 16)); if (m) i += m[0].length - 1; solid = i; continue; }
      if (c === "/" && way.slashes && BEFORE_PATTERN.test(text.slice(Math.max(0, solid - 9), solid + 1))) { const end = this.pattern(i); if (end > 0) { this.put(i + 1, end, "/"); i = end; solid = i; continue; } }
      if (c === "<" && way.here && text[i + 1] === "<" && this.lost < 20) {
        HERE.lastIndex = i;
        const m = HERE.exec(text);
        if (m) {
          const end = new RegExp(`\\n[ \\t]{0,40}${m[2]}\\b`, "g");
          end.lastIndex = HERE.lastIndex - 1;
          const shut = end.exec(text);
          if (shut) { this.put(HERE.lastIndex, Math.max(HERE.lastIndex, shut.index), "`"); i = shut.index + shut[0].length - 1; solid = i; continue; }
          this.lost++;
        }
      }
      if (way.percent && (c === "%" || (c === "q" && !/[\w$@%]/.test(text[i - 1] ?? "")))) {
        PERCENT.lastIndex = i;
        const m = PERCENT.exec(text);
        if (m && (c === "q" || BEFORE_PATTERN.test(text.slice(Math.max(0, solid - 9), solid + 1)))) {
          const open = m[1]!, shut = SHUTS[open] ?? open;
          const from = i + m[0].length, end = this.next(shut, from);
          if (end >= 0 && end - from < MANY_MAX) { this.put(from, end, "'"); i = end; solid = i; continue; }
        }
      }
      if (way.bracket && c === "[" && /[[=]/.test(text[i + 1] ?? "")) {
        const m = /^\[(={0,4})\[/.exec(text.slice(i, i + 6));
        if (m) { const end = this.next(`]${m[1]}]`, i); if (end >= 0) { this.put(i + m[0].length, end, "`"); i = end + m[0].length - 1; solid = i; continue; } }
      }
      if (way.hashed && (c === "#" || c === "r" || c === "b" || c === "R") && !/\w/.test(text[i - 1] ?? "")) {
        HASHED.lastIndex = i;
        const m = HASHED.exec(text);
        if (m) { const shut = m[2] !== undefined ? `)${m[2]}"` : `"${m[1] ?? m[3]}`; const from = i + m[0].length, end = this.next(shut, from); if (end >= 0) { this.put(from, end, "`"); i = end + shut.length - 1; solid = i; continue; } }
      }
      solid = i;
    }
    return text.length;
  }

  /** Reads the string that opens at `i`. Gives the place of its last quote, or `i` when it is none. */
  private string(i: number, q: string, nest: number): number {
    const { text, way } = this;
    if (way.triple && text.startsWith(q.repeat(3), i)) {
      const end = this.next(q.repeat(3), i + 3);
      if (end >= 0) { this.put(i + 3, end, "`"); return end + 2; }
      return i + 2;
    }
    const many = !!way.many?.includes(q);
    if (this.isLost) return i;
    if (many && this.open > 3) return i;
    const holes = !!way.holes && q === "`";
    let from = i + 1;
    const had = this.out.length;
    for (let k = i + 1; k < text.length; k++) {
      const c = text[k]!;
      if (c === "\\") { k++; continue; }
      if (c === q) { this.put(from, k, q); return k; }
      if (c === "\n" && !many) { this.waste += k - i; return i; }
      if (holes && c === "$" && text[k + 1] === "{" && nest < 20) { this.put(from, k, q); k = this.code(k + 2, true, nest + 1); from = k + 1; continue; }
      if (many && !holes && k - i > MANY_MAX) break;
    }
    // It never ended: nothing that was taken from it stands.
    this.waste += text.length - i;
    if (many) { this.out.length = had; this.open++; }
    return i;
  }
}

/** Every piece of a program that is no code: the insides of its strings, its comments and its patterns, in order. A template is given in the pieces between what is filled in. */
export function literalsOf(path: string, text: string): Literal[] | null {
  const way = WAYS[langOf(path)] ?? (TICK_PAGE.test(extOf(path)) ? JS : undefined);
  if (!way) return null;
  const reader = new Reader(text, way);
  reader.code(0, false, 0);
  return reader.isLost ? null : reader.out.sort((a, b) => a.from - b.from);
}
