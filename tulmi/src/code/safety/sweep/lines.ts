/**
 * WHICH TEXT IS A COMMENT, SAID ONLY WHERE IT IS CERTAIN. For the rules of /safety: a risky call named in a comment is not a risky call.
 *
 * A reader of comments can be led astray: a pattern such as `/[/*]/` looks like the start of one, and everything after it would be taken for words. Whoever
 * writes a repo would then have a way to hide code from the rules. So a comment counts here only when it starts its line, or stands after code on a line where
 * nothing could be a pattern or an open quote; a block only when it starts its line and ends. In doubt it is code, and a rule fires too often.
 *
 * Quotes that go on over lines are followed: what looks like a comment inside one is text, and text can hold code (`${...}`). Where quotes cannot be told for
 * certain (a pattern with a quote in it, words on a page), the file is in doubt from there on, and a comment that holds a quote or an inserted value is code. In a page
 * only what stands inside `<script>`, `<style>` or `<?php ... ?>` is read this way; around it, only `<!-- -->` is a comment, and not when a template fills it.
 * A language nobody here knows has no comments at all, unless its first line names one that has.
 *
 * Pure, one pass, and what comes back has the same length and the same lines.
 */
import { baseName, extOf, languageOf } from "../../project/lang.js";

interface Marks {
  line: readonly string[];
  block: ReadonlyArray<readonly [string, string]>;
  /** Quotes that hold over the end of a line. */
  many: string;
  triple?: boolean;
  /** `'` is a letter (`'x'`) or part of a type, and never opens a string. */
  char?: boolean;
  /** Quotes in which a backslash is a backslash. */
  raw?: string;
  /** Patterns stand between slashes. */
  slashes?: boolean;
  /** Words with an apostrophe can stand between code: `<p>don't</p>`, a plain setting. */
  prose?: boolean;
  /** `cat <<END`. */
  here?: "shell" | "tight" | "php";
  /** Something on a line after which quotes are no longer certain. */
  doubt?: RegExp;
  /** A comment that starts so is none, or something fills it before it is read. */
  never?: RegExp;
  /** `${...}` in a block is filled in: the block stands in a template. */
  filled?: boolean;
}
const NONE: Marks = { line: [], block: [], many: "" };
const STAR = [["/*", "*/"]] as const;
const C: Marks = { line: ["//"], block: STAR, many: "", char: true, triple: true };
const JS: Marks = { line: ["//"], block: STAR, many: "`", slashes: true, filled: true };
const JSX: Marks = { ...JS, prose: true };
const HASH: Marks = { line: ["#"], block: [], many: "", prose: true };
const SHELL: Marks = { line: ["#"], block: [], many: "\"'`", raw: "'", here: "shell", doubt: /\$'/ };
const PERL: Marks = { line: ["#"], block: [], many: "\"'`", slashes: true, here: "tight", doubt: /%[qQwWiIxrs]?(?:\([^)\n]*|\[[^\]\n]*|\{[^}\n]*|<[^>\n]*|![^!\n]*|\|[^|\n]*)$|\bq[qwrx]?\s?[^\w\s,;=)]|(?<!\w)\?["'`]/ };
const PHP: Marks = { line: ["//", "#"], block: STAR, many: "\"'`", here: "php" };
const DASH: Marks = { line: ["--"], block: [], many: "" };
const STYLE: Marks = { line: [], block: STAR, many: "" };

const BY_LANG: Readonly<Record<string, Marks>> = {
  TypeScript: JS, JavaScript: JSX, Go: { ...C, many: "`", raw: "`", triple: false }, Rust: { ...C, many: "\"", triple: false, doubt: /r#+"/ }, "C#": { ...C, many: "\"", doubt: /@\$?"/ },
  "C++": { ...C, doubt: /R"/ }, "Objective-C++": { ...C, doubt: /R"/ }, Swift: { ...C, doubt: /#"/ }, Groovy: { ...C, char: false, slashes: true }, Dart: { ...C, char: false }, Solidity: { ...C, char: false },
  Python: { line: ["#"], block: [], many: "", triple: true }, Ruby: PERL, Perl: PERL, Shell: SHELL, Dockerfile: SHELL, Makefile: HASH, Procfile: HASH, R: { ...HASH, prose: false, many: "\"'" }, Julia: { ...C, line: ["#"], block: [] }, Nim: { ...C, line: ["#"], block: [] },
  Elixir: { line: ["#"], block: [], many: "\"'", triple: true, doubt: /~[A-Za-z][^\w\s]|\?["']/ }, PowerShell: { line: ["#"], block: [], many: "\"'", raw: "\"'", doubt: /@["']|`["']/ },
  // `${{ ... }}` and `{{ ... }}` are filled in before the comment is one.
  YAML: { ...HASH, never: /^[^\n]*?\{\{/ }, TOML: { ...HASH, triple: true }, Properties: HASH, INI: HASH, GraphQL: { ...HASH, triple: true },
  SQL: { line: ["--"], block: STAR, many: "\"'", raw: "\"'", doubt: /\\'/, never: /^\/\*!/ }, Lua: { ...DASH, doubt: /\[=*\[/, never: /^--\[/ }, Haskell: DASH, Elm: DASH,
  Terraform: { line: ["#", "//"], block: STAR, many: "", here: "shell" }, CSS: STYLE, PHP,
  Erlang: NONE, Clojure: NONE, OCaml: NONE, "Visual Basic": NONE, "F#": { ...C, block: [], doubt: /@"/ }, JSON: NONE, Text: NONE, reStructuredText: NONE, ARB: NONE, XAML: NONE,
};
/** Files of a language the brain has no name for, by their ending. Any other has none: `#bio!= user.bio` is a line of a page in Pug, Haml and Slim. */
const BY_EXT: Readonly<Record<string, Marks>> = {
  rules: { ...C, char: false }, hcl: BY_LANG.Terraform!, nomad: BY_LANG.Terraform!, conf: HASH, service: HASH, env: HASH, cr: PERL, coffee: { ...HASH, triple: true, doubt: /[`/]/ }, nix: HASH, pp: HASH, fish: SHELL, ksh: SHELL,
  awk: HASH, bzl: BY_LANG.Python!, cmake: HASH, pcss: STYLE, less: C, phtml: PHP, php3: PHP, php4: PHP, php5: PHP, php7: PHP, inc: PHP, mts: JS, cts: JS,
};
const PAGE_LANG = new Set(["HTML", "Vue", "Svelte", "Astro", "EJS", "ERB", "Handlebars", "Jinja", "XML", "Markdown"]);
const PAGE_EXT = /^(?:twig|njk|liquid|mustache|handlebars|jinja2|tpl|tmpl|gohtml|ftl|cshtml|razor|xhtml|svg|jspx?|aspx?|ascx|vm|h?eex|leex|mdx)$/;
/** What the first line of a script says it is read by. */
const SHEBANG: ReadonlyArray<readonly [RegExp, Marks]> = [[/\b(?:ba|z|da|k|fi)?sh\b/, SHELL], [/\bpython/, BY_LANG.Python!], [/\b(?:ruby|perl)/, PERL], [/\bphp/, PHP], [/\b(?:node|deno|bun|tsx)\b/, JSX]];

/** The language of a file as the rules know it: a page of PHP goes by many names. */
export const langOf = (path: string): string => languageOf(path) || (/^(?:phtml|php[3-8]|inc)$/.test(extOf(path)) ? "PHP" : "");

function marksOf(path: string, text: string): Marks {
  const ext = extOf(path);
  if (/^(?:tsx|jsx)$/.test(ext)) return JSX;
  if (BY_EXT[ext]) return BY_EXT[ext]!;
  const lang = languageOf(path);
  if (lang) return BY_LANG[lang] ?? C;
  const first = /^#!([^\n]{1,200})/.exec(text)?.[1];
  if (first) return SHEBANG.find(([re]) => re.test(first))?.[1] ?? NONE;
  return /^(?:\.[\w-]+|nginx[\w-]*|caddyfile|containerfile|pipfile)$/i.test(baseName(path)) || /^\.env\./.test(baseName(path)) ? HASH : NONE;
}

// ---------------------------------------------------------------- looking on

/** Where a word or a pattern stands next, from an offset that never goes back: remembered, so that asking on every line costs one pass in all. -1: nowhere. */
function ahead(text: string, what: string | RegExp): (from: number) => number {
  let next = -2;
  return (from) => {
    if (next === -1 || next >= from) return next;
    if (typeof what === "string") next = text.indexOf(what, from);
    else { what.lastIndex = from; next = what.exec(text)?.index ?? -1; }
    return next;
  };
}
type Ahead = ReturnType<typeof ahead>;
const within = (next: Ahead, from: number, to: number): boolean => { const i = next(from); return i >= 0 && i < to; };

/** How far into a line a comment after code is looked for. */
const TAIL_MAX = 400;
/** How much of a line is looked at for what puts quotes in doubt. In a longer one they are. */
const OWN_MAX = 2_000;
const LETTER = /'(?:\\.[^'\n]{0,10}|[^\\'\n]{1,2})'/y;
const HERE = { shell: /<<(-)?[ \t]*\\?(["']?)([\w.-]{1,60})\2/y, tight: /<<([-~])?(["'`]?)(?!self\b)([A-Za-z_]\w{0,60})\2/y, php: /<<<()[ \t]*(["']?)([A-Za-z_]\w{0,60})\2/y } as const;
/** Text between two tags, or a line of plain words: there a comment mark is two characters on the page. */
const TAG_END = /(?:^|[^=])>$|^[A-Za-z][\w,.'!?-]*(?: [\w,.'!?-]+)+$/;
const TAG_WORDS = /(?:^|[^=])>[^<>{}()=]*["'`]/;

class Scan {
  readonly out: Array<[number, number]> = [];
  private quote = "";
  private till: Array<{ word: string; how: string }> = [];
  private doubt = false;
  private readonly eol: Ahead;
  private readonly close: Ahead;
  private readonly insert: Ahead;
  private readonly odd: Ahead;
  private readonly fills: Ahead;
  private readonly dollar: Ahead;
  private readonly tag: Ahead;
  constructor(private readonly text: string) {
    this.eol = ahead(text, "\n");
    this.close = ahead(text, "*/");
    this.insert = ahead(text, /["'`]|[$#@\\][{(]|\{\$/g);
    this.dollar = ahead(text, "${");
    this.tag = ahead(text, /[{<]/g);
    // Characters some languages end a line at, and no editor shows a line's end for.
    this.odd = ahead(text, /[\u0085\u2028\u2029]/g);
    this.fills = ahead(text, /<%|<\?|\?>|\{\{|\{%|\{!!|\{@|\{#|v-html|@(?:Html|Raw|php|json)\b/g);
  }

  /** Reads `from` to `to` as a program. `page`: it stands in a page, whose templates are filled in first. `end`: where the program stops being one (PHP). Gives the end. */
  program(from: number, to: number, marks: Marks, o: { page?: boolean; end?: Ahead } = {}): number {
    const { text } = this;
    if (!o.end) { this.quote = ""; this.till = []; }
    let before: [number, number] = [from, from];
    for (let at = from; at < to;) {
      let eol = this.eol(at);
      if (eol < 0 || eol > to) eol = to;
      const next = eol + 1;
      let s = at;
      while (s < eol && (text[s] === " " || text[s] === "\t")) s++;
      const stop = o.end?.(at) ?? -1;
      if (this.till.length) {
        if (this.ends(text.slice(at, Math.min(eol, at + 200)))) this.till.shift();
        at = next;
        continue;
      }
      const plain = !this.quote;
      const block = plain ? marks.block.find(([open]) => text.startsWith(open, s)) : undefined;
      if (block) {
        const end = this.close(s + 2);
        if (end >= 0 && end + 2 <= to && !this.refused(s, end + 2, marks, o, before)) {
          this.out.push([s, end + 2]);
          at = end + 2;
          continue;
        }
        // One that never ends, or that is filled in, may be a string that only looks like one.
        this.doubt = true;
      } else if (plain && s < eol && marks.line.some((m) => this.opens(m, s)) && !(s === 0 && text.startsWith("#!"))) {
        const last = stop >= 0 && stop < eol ? stop : eol;
        const odd = this.odd(s);
        const to2 = odd >= 0 && odd < last ? odd : last;
        if (!this.refused(s, to2, marks, o, before)) this.out.push([s, to2]);
        if (last === stop) return stop + 2;
        at = next;
        continue;
      }
      const last = stop >= 0 && stop < eol ? stop : eol;
      const tail = this.walk(at, last, marks);
      if (tail >= 0) {
        const odd = this.odd(tail);
        const to2 = odd >= 0 && odd < last ? odd : last;
        if (!this.refused(tail, to2, marks, o, [at, tail])) this.out.push([tail, to2]);
      }
      if (last === stop) {
        if (this.quote) { this.doubt = true; this.quote = ""; }
        return stop + 2;
      }
      if (s < eol) before = [at, eol];
      at = next;
    }
    return to;
  }

  private opens(mark: string, at: number): boolean {
    // `#{`, `#[` and `#>` are code, or the end of one.
    return this.text.startsWith(mark, at) && !(mark === "#" && /[{[>]/.test(this.text[at + 1] ?? ""));
  }

  /** Whether this may be something else than a comment after all. */
  private refused(from: number, to: number, marks: Marks, o: { page?: boolean }, before: readonly [number, number]): boolean {
    if (this.doubt && within(this.insert, from, to)) return true;
    if (o.page && within(this.fills, from, to)) return true;
    if (marks.filled && this.text.startsWith("/*", from) && within(this.dollar, from, to)) return true;
    if (marks.never?.test(this.text.slice(from, to))) return true;
    return !!marks.prose && !!marks.slashes && within(this.tag, from, to) && TAG_END.test(this.text.slice(Math.max(before[0], before[1] - 300), before[1]).trim());
  }

  private ends(line: string): boolean {
    const { word, how } = this.till[0]!;
    if (how === "") return line === word;
    if (how === "-tab") return line.replace(/^\t+/, "") === word;
    return line.trimStart().startsWith(word) && !/\w/.test(line.trimStart()[word.length] ?? "");
  }

  /** Follows the quotes of one line. Gives where a comment starts after code on it, or -1. */
  private walk(at: number, eol: number, marks: Marks): number {
    const { text } = this;
    const had = this.quote;
    let q = had;
    let slash = false;
    let unsure = false;
    let odd = false;
    let tail = -1;
    let i = at;
    for (; i < eol; i++) {
      const c = text[i]!;
      if (c === "\\" && !(q && marks.raw?.includes(q))) { i++; continue; }
      if (q) { if (c === q[0] && text.startsWith(q, i)) { i += q.length - 1; q = ""; } continue; }
      if (c === "/" && marks.slashes) { if (!text.startsWith("//", i) || !/\s/.test(text[i - 1] ?? " ")) { slash = true; continue; } }
      else if (c === '"' || c === "'" || c === "`") {
        if (marks.triple && c !== "`" && text.startsWith(c.repeat(3), i)) { q = c.repeat(3); i += 2; continue; }
        if (c === "'" && marks.char) { LETTER.lastIndex = i; if (LETTER.test(text)) i = LETTER.lastIndex - 1; continue; }
        if (c === "'" && marks.prose && /\w/.test(text[i - 1] ?? "")) { odd = true; continue; }
        // A quote after a slash may be a letter of a pattern.
        unsure ||= slash;
        q = c;
        continue;
      } else if (c === "<" && marks.here && text[i + 1] === "<") {
        const re = HERE[marks.here];
        re.lastIndex = i;
        const m = re.exec(text);
        if (m) { this.till.push({ word: m[3]!, how: marks.here === "php" ? "php" : !m[1] ? "" : marks.here === "shell" ? "-tab" : "-" }); i = re.lastIndex - 1; continue; }
        if (marks.here !== "tight") i += text[i + 2] === "<" ? 2 : 1;
        continue;
      }
      if (i > at && !/\s/.test(text[i - 1]!)) continue;
      if (marks.line.some((m) => this.opens(m, i))) { tail = i; break; }
    }
    // A quote that holds for its line only is open at the end when the line goes on.
    const goes = i > eol;
    this.quote = q.length === 3 || (q && marks.many.includes(q)) || goes ? q : "";
    const own = text.slice(at, Math.min(tail < 0 ? eol : tail, at + OWN_MAX));
    const holds = marks.many !== "" && [...marks.many].some((m) => own.includes(m));
    if (holds && (unsure || own.length === OWN_MAX || (marks.prose && marks.slashes && TAG_WORDS.test(own)))) this.doubt = true;
    if (marks.doubt?.test(own)) this.doubt = true;
    return tail >= 0 && eol - at <= TAIL_MAX && !slash && !odd ? tail : -1;
  }

  // ------------------------------------------------------------------ pages

  /** A page: `<!-- -->` at the start of a line, and what is a program in it. */
  page(path: string): void {
    const { text } = this;
    const php = isPhp(path);
    const script = ahead(text, /<\/script/gi);
    const style = ahead(text, /<\/style/gi);
    const shut = ahead(text, /--!?>/g);
    const off = ahead(text, "?>");
    const next = php ? /<\?(?:php\b|=)?|^[ \t]*<!--/gm : /^[ \t]*<(?:!--|(script|style)\b[^>\n]{0,500}>)/gim;
    let certain = true;
    let at = 0;
    if (/\.(?:astro|mdx)$/i.test(path) && text.startsWith("---\n")) { const end = text.indexOf("\n---", 3); if (end > 0) at = this.program(4, end, JS); }
    for (;;) {
      next.lastIndex = at;
      const m = next.exec(text);
      if (!m) return;
      at = next.lastIndex;
      if (m[0].endsWith("<!--")) {
        // `<!-->` is a whole one.
        const from = at - 4;
        const end = shut(from + 2);
        const to = end < 0 ? -1 : end + (text[end + 2] === "!" ? 4 : 3);
        if (to < 0 || within(this.fills, from, to)) { certain = false; continue; }
        this.out.push([from, to]);
        at = to;
      } else if (php) at = this.program(at, text.length, PHP, { end: off });
      else if (certain) {
        const end = (m[1]!.toLowerCase() === "script" ? script : style)(at);
        if (end < 0) return;
        at = this.program(at, end, m[1]!.toLowerCase() === "script" ? JS : STYLE, { page: true });
      }
    }
  }
}

const isPhp = (path: string): boolean => languageOf(path) === "PHP" || BY_EXT[extOf(path)] === PHP;
const isPage = (path: string): boolean => PAGE_LANG.has(languageOf(path)) || PAGE_EXT.test(extOf(path)) || isPhp(path);

/** The comments of a file, as pairs of offsets, in order. */
export function commentsOf(path: string, text: string): Array<[number, number]> {
  const scan = new Scan(text);
  if (isPage(path)) scan.page(path);
  else {
    const marks = marksOf(path, text);
    if (marks.line.length || marks.block.length) scan.program(0, text.length, marks);
  }
  return scan.out;
}

/** The text with its comments as blanks: same length, same lines. */
export function withoutComments(text: string, comments: ReadonlyArray<readonly [number, number]>): string {
  if (!comments.length) return text;
  const out: string[] = [];
  let at = 0;
  for (const [from, to] of comments) {
    out.push(text.slice(at, from), text.slice(from, to).replace(/[^\n]/g, " "));
    at = to;
  }
  out.push(text.slice(at));
  return out.join("");
}
