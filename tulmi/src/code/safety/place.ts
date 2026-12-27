/**
 * WHERE A LINE STANDS: IN CODE OR IN A COMMENT, IN WHICH FUNCTION, AND ON WHICH ROUTE. What gates.ts leans on to say whether a line a model
 * points at could stop anything at all.
 *
 * It is not a parser. It walks the text once, blanking comments and what is inside strings, then pairs brackets (or indents, where a language has
 * no brackets) and finds the functions. It can be wrong on odd code, so it is built to be wrong on ONE side: what it cannot place is "not in this
 * function" and "not a guard", and then a finding stands. No answer of this file can take a finding away by being confused.
 *
 * Pure. Lines are counted from 1.
 */
import { baseName, extOf, languageOf } from "../project/lang.js";
import { commentsOf, withoutComments } from "./sweep/lines.js";

// ------------------------------------------------------- comments and strings

interface Style { slash: boolean; hash: boolean; dash: boolean; semi: boolean; angle: boolean; triple: boolean; backtick: boolean; char: boolean; regex: boolean }
const style = (o: Partial<Style>): Style => ({ slash: false, hash: false, dash: false, semi: false, angle: false, triple: false, backtick: false, char: false, regex: false, ...o });

const HASH = style({ hash: true });
const JS = style({ slash: true, backtick: true, regex: true, angle: true });
const C = style({ slash: true, char: true });
const STYLES: Readonly<Record<string, Style>> = {
  TypeScript: JS, JavaScript: JS, Vue: JS, Svelte: JS, Astro: JS, EJS: JS, HTML: JS, Handlebars: JS,
  Python: style({ hash: true, triple: true }), Ruby: HASH, Shell: HASH, Perl: HASH, R: HASH, Julia: HASH, Elixir: HASH, PowerShell: HASH, Nim: HASH,
  YAML: HASH, TOML: HASH, Dockerfile: HASH, Makefile: HASH, Procfile: HASH, ERB: style({ hash: true, angle: true }), Jinja: style({ angle: true }),
  INI: style({ hash: true, semi: true }), Properties: HASH, PHP: style({ slash: true, hash: true, angle: true }), Terraform: style({ slash: true, hash: true }), GraphQL: HASH,
  SQL: style({ dash: true, slash: true }), Lua: style({ dash: true }), Haskell: style({ dash: true }), Elm: style({ dash: true }),
  XML: style({ angle: true }), XAML: style({ angle: true }), Markdown: style({ angle: true }),
  Go: style({ slash: true, backtick: true, char: true }), Dart: style({ slash: true, triple: true }), Kotlin: style({ slash: true, triple: true, char: true }),
  Scala: style({ slash: true, triple: true, char: true }), Swift: style({ slash: true, triple: true }), Groovy: style({ slash: true, triple: true }),
  // SQL and nginx never write "//" for a comment, but a language nobody knows might: what is blanked for nothing only keeps a finding.
};
/** Files with no functions in them: one list of settings, read from top to bottom. */
const FLAT = new Set(["YAML", "TOML", "INI", "Properties", "Dockerfile", "JSON", "Terraform", "SQL", "XML", "XAML", "Procfile", "Makefile", "GraphQL"]);
const INDENTED = new Set(["Python", "Ruby", "Elixir", "Nim"]);

const styleOf = (path: string): Style => STYLES[langOf(path)] ?? (langOf(path) ? C : PAGES.test(path) ? style({ angle: true }) : HASH);
/** Whether a file is settings and not a program: no function to stand in. */
export const isFlat = (path: string): boolean => FLAT.has(langOf(path)) || langOf(path) === "" || /(?:^|\/)nginx[^/]*$|\.conf$/.test(path);

/** Files whose name says nothing to the project's tables and whose words are a language's all the same. */
const ALSO: Readonly<Record<string, string>> = { phtml: "PHP", php3: "PHP", php4: "PHP", php5: "PHP", php7: "PHP", php8: "PHP", inc: "PHP", module: "PHP", cshtml: "C#", razor: "C#", aspx: "C#", jsp: "Java", jspx: "Java", cgi: "Perl", pm: "Perl", ksh: "Shell" };
export const langOf = (path: string): string => languageOf(path) || (ALSO[extOf(path)] ?? "");
/** Settings no table names, and pages whose `#` opens a tag. Any other file nobody knows is no list of settings, and nothing in it is taken for a guard. */
const SETTINGS = /\.(?:conf|rules|env|hcl|nomad|cnf|service|htaccess)$|(?:^|\/)(?:nginx[^/]*|\.env[^/]*|\.htaccess|Caddyfile)$/;
const PAGES = /\.(?:pug|jade|haml|slim|twig|liquid|mustache|tpl)$/i;

export interface Views {
  /** Line by line, as it is written. */
  raw: string[];
  /** Line by line: comments blanked, strings as they are. */
  bare: string[];
  /** Line by line: comments and the inside of strings blanked; `${...}` inside a template stays, it is code. Same columns as the file. */
  code: string[];
  /**
   * The first line from which nobody can say where a function ends: something was taken for a comment or a string that may be neither, and it holds brackets that do not pair, or the
   * line is longer than people write. Infinity when there is none. What stands from here on is no guard and has none.
   */
  doubt: number;
}

/** Code on one line past this, its blanks not counted, was written by a tool, or to be hard to read. */
export const LONG = 1_000;
/** Whether taking a text away takes away the end of one block or the start of another. */
function uneven(s: string): boolean {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) { const c = s.charCodeAt(i); if (c === 123) n += 1; else if (c === 125 && (n -= 1) < 0) return true; }
  return n !== 0;
}

const blankOf = (s: string): string => s.replace(/[^\n]/g, " ");
/** A slash after one of these opens a pattern, not a division. */
const BEFORE_PATTERN = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|do|else|void|delete|throw|new|await|yield))\s*$/;

/** Characters that open and close nothing. */
const PLAIN = /[^\n/\-#;<"'`{}]+/y;

/** The file with what is not code taken out, columns kept. */
export function viewsOf(path: string, text: string): Views {
  const s = styleOf(path);
  const lang = langOf(path);
  const src = text.replace(/\r\n?/g, "\n");
  const n = src.length;
  const bare: string[] = [];
  const code: string[] = [];
  const both = (t: string) => { bare.push(t); code.push(t); };
  const gone = (t: string) => { const b = blankOf(t); bare.push(b); code.push(b); };
  const inside = (t: string) => { bare.push(t); code.push(blankOf(t)); };
  let i = 0;
  /** Where each open `${` of a template will end: the depth of braces it opened at. */
  const templates: number[] = [];
  let depth = 0;
  let lineHead = 0;
  let line = 1;
  let doubt = Infinity;
  /** What was not certain to be words, and hides a bracket that has no pair in it. */
  const unsure = (s: string): void => { if (line < doubt && uneven(s)) doubt = line; };
  /** Openers with no closer from here to the end, and on this line: looked for once. */
  let noBlockEnd = false;
  let noPageEnd = false;
  let open = "";
  /** The first thing on the line that begins at `head`. */
  let head = -1, first = 0;
  const begins = (): boolean => { if (head !== lineHead) { head = first = lineHead; while (/\s/.test(src[first] ?? "x")) first += 1; } return first === i; };

  /** Past a stretch that may run over lines. */
  const count = (s: string, from: number): void => { for (let k = s.indexOf("\n"); k >= 0; k = s.indexOf("\n", k + 1)) { line += 1; lineHead = from + k + 1; open = ""; } };
  /** The words of a template: over several lines they may as well be code between two lone ticks. */
  const hidden = (from: number, to: number): void => { const t = src.slice(from, to); if (t.includes("\n")) unsure(t); inside(t); count(t, from); };
  const template = (from: number): number => {
    let j = from;
    while (j < n) {
      const c = src[j]!;
      if (c === "\\") { j += 2; continue; }
      if (c === "`") { hidden(from, j); both("`"); return j + 1; }
      if (c === "$" && src[j + 1] === "{") { hidden(from, j); both("${"); templates.push(depth); depth += 1; return j + 2; }
      j += 1;
    }
    // It never ends: one before it was none.
    doubt = 1;
    inside(src.slice(from, n));
    return n;
  };

  while (i < n) {
    PLAIN.lastIndex = i;
    const run = PLAIN.exec(src);
    if (run) { both(run[0]); i += run[0].length; continue; }
    const c = src[i]!;
    const two = src.slice(i, i + 2);
    if (c === "\n") { both(c); i += 1; lineHead = i; line += 1; open = ""; continue; }
    const toEol = () => { const e = src.indexOf("\n", i); const end = e < 0 ? n : e; gone(src.slice(i, end)); i = end; };
    if (s.slash && two === "//") {
      // With no space before it this may be an address in the text of a page.
      if (i > lineHead && !/\s/.test(src[i - 1]!)) { const e = src.indexOf("\n", i); unsure(src.slice(i, e < 0 ? n : e)); }
      toEol();
      continue;
    }
    if (s.dash && two === "--") { toEol(); continue; }
    if (s.hash && c === "#" && (i === lineHead || /\s/.test(src[i - 1]!) || lang === "Python")) { toEol(); continue; }
    if (s.semi && c === ";" && begins()) { toEol(); continue; }
    // One with no end is none: `image/*` in the words of a page, or a pattern.
    if (s.slash && two === "/*" && !noBlockEnd) {
      const e = src.indexOf("*/", i + 2);
      if (e >= 0) { const t = src.slice(i, e + 2); if (src.slice(Math.max(lineHead, i - 200), i).trim()) unsure(t); gone(t); count(t, i); i = e + 2; continue; }
      noBlockEnd = true;
    }
    if (s.angle && c === "<" && !noPageEnd && src.startsWith("<!--", i)) {
      const e = src.indexOf("-->", i + 4);
      if (e >= 0) { const t = src.slice(i, e + 3); unsure(t); gone(t); count(t, i); i = e + 3; continue; }
      noPageEnd = true;
    }
    if (s.triple && (src.startsWith('"""', i) || src.startsWith("'''", i))) {
      const q = src.slice(i, i + 3);
      const e = src.indexOf(q, i + 3);
      const end = e < 0 ? n : e + 3;
      // A text of several lines that nothing is given to is a comment by another name; either way its words are not code.
      if (begins() && /^[ \t]*$/.test(src.slice(lineHead, i))) gone(src.slice(i, end)); else inside(src.slice(i, end));
      if (e < 0) doubt = 1;
      count(src.slice(i, end), i);
      i = end;
      continue;
    }
    if (s.backtick && c === "`") { both("`"); i = template(i + 1); continue; }
    if (templates.length && c === "}" && depth - 1 === templates[templates.length - 1]) { templates.pop(); depth -= 1; both("}"); i = template(i + 1); continue; }
    if (c === "{") depth += 1;
    else if (c === "}") depth = Math.max(0, depth - 1);
    // An apostrophe in the words of a page opens nothing.
    if (c === "'" && s.regex && /\w/.test(src[i - 1] ?? "") && !/(?:^|[^\w$.])(?:return|case|in|of|typeof|from|import|default|else)$/.test(src.slice(Math.max(lineHead, i - 9), i))) { both(c); i += 1; continue; }
    if ((c === '"' || c === "'") && open.includes(c)) { both(c); i += 1; continue; }
    if (c === '"' || c === "'") {
      if (c === "'" && s.char && !/^'(?:\\.[^'\n]*|[^\\'\n])'/.test(src.slice(i, i + 12))) { both(c); i += 1; continue; }
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      j = Math.min(j, n);
      const closed = src[j] === c;
      // Not closed on its line. No string here runs on, so it was none; where one can, what it hides is not known.
      if (!closed) { open += c; if (s.regex) { both(c); i += 1; continue; } unsure(src.slice(i, j)); }
      both(c); inside(src.slice(i + 1, j)); if (closed) both(c);
      i = closed ? j + 1 : j;
      continue;
    }
    // Not the end of a tag, `</b>` or `<b />`, which would take what stands between two of them for a pattern.
    if (s.regex && c === "/" && src[i - 1] !== "<" && src[i + 1] !== ">" && !open.includes("/") && BEFORE_PATTERN.test(src.slice(Math.max(lineHead, i - 40), i))) {
      let j = i + 1;
      let set = false;
      while (j < n && src[j] !== "\n" && (set || src[j] !== "/")) { if (src[j] === "\\") j += 1; else if (src[j] === "[") set = true; else if (src[j] === "]") set = false; j += 1; }
      if (src[j] === "/") { if (/[}>]\s*$/.test(src.slice(Math.max(lineHead, i - 40), i))) unsure(src.slice(i + 1, j)); both("/"); inside(src.slice(i + 1, j)); both("/"); i = j + 1; continue; }
      open += "/";
    }
    both(c);
    i += 1;
  }
  const lines = code.join("").split("\n");
  for (let k = 0; k < lines.length && k + 1 < doubt; k += 1) if (lines[k]!.length > LONG && lines[k]!.replace(/\s+/g, " ").length > LONG) doubt = k + 1;
  return { raw: src.split("\n"), bare: bare.join("").split("\n"), code: lines, doubt };
}

// ------------------------------------------------------------------ functions

export interface Fn {
  /** "" for one with no name (a handler written in place). */
  name: string;
  /** Its first line, the decorators above it included. */
  from: number;
  to: number;
  /** The line its words start on. */
  head: number;
}

const CONTROL = new Set(["if", "for", "while", "switch", "catch", "with", "foreach", "elif", "elseif", "synchronized", "using", "lock", "unless", "until", "match", "when", "guard", "select", "return", "new", "class"]);
const HEAD_MAX = 1500;

/** The words in front of a `{`, back to where the statement starts, and where that is. */
export function headOf(code: string, open: number): { text: string; at: number } {
  let depth = 0;
  let any = false;
  let j = open - 1;
  const stop = Math.max(0, open - HEAD_MAX);
  for (; j >= stop; j -= 1) {
    const c = code[j]!;
    if (c === ")" || c === "]") depth += 1;
    else if (c === "(" || c === "[") { if (depth === 0) break; depth -= 1; }
    else if (depth === 0 && (c === ";" || c === "{" || c === "}" || c === ",")) break;
    else if (depth === 0 && c === "\n" && any) break;
    if (c !== "\n" && c !== " " && c !== "\t") any = true;
  }
  return { text: code.slice(j + 1, open).trim(), at: j + 1 };
}

/** The name of the function a `{` opens, "" for one without, null when it opens something else. */
function functionAt(head: string, before: string): string | null {
  // What stands in front of the last "=".
  const last = before.lastIndexOf("=");
  const given = last < 0 ? "" : before.slice(before.lastIndexOf("=", last - 1) + 1, last);
  const named = /(?:const|let|var|val)\s+([\w$]+)\b/.exec(given) ?? /(?<![\w$])([\w$]+)\s*[:=]\s*(?:async\s*)?$/.exec(before);
  if (/=>$/.test(head)) return /(?:const|let|var)\s+([\w$]+)/.exec(head)?.[1] ?? /^([\w$]+)\s*[:=]/.exec(head)?.[1] ?? named?.[1] ?? "";
  const word = /\b(?:function|func|fn|fun|sub|proc)\b\s*\*?\s*(?:\([^)]*\)\s*)?([\w$]*)/.exec(head);
  if (word) return word[1] || /(?<![\w$])([\w$]+)\s*[:=]\s*(?:async\s+)?function/.exec(head)?.[1] || "";
  const paren = head.indexOf("(");
  if (paren < 0 || !/\)/.test(head)) return null;
  const front = head.slice(0, paren).trimEnd();
  // `name<T>(`: the word before the first "<" of the last pair.
  const name = front.endsWith(">") ? /(?<![\w$#])([\w$#]+)\s*</.exec(front.slice(front.lastIndexOf(">", front.length - 2) + 1))?.[1] : /(?<![\w$#])[\w$#]+$/.exec(front)?.[0];
  if (!name || CONTROL.has(name) || /[=?]/.test(head.slice(0, paren)) || /^(?:else|try|do|return|new|class|await|throw|if|for|while|unless|until|switch|match|when|guard|catch|select|foreach|with|using|lock|defer|go)\b/.test(head)) return null;
  return name;
}

/** A class, or what a language has in its place. */
const TYPE_HEAD = /^(?:@[\w.]+(?:\([^)]*\))?\s*)*(?:(?:export|default|public|private|protected|internal|abstract|final|sealed|static|open|data|partial)\s+)*(?:class|interface|object|impl|trait|struct|enum|extension|actor)\b\s*([\w$]*)/;

/** A pair of braces: where it opens and closes in the code, and whether a function is what stands in it. */
export interface Block { a: number; b: number; fn: boolean }
/** More of them than this were made by a tool. */
const BLOCKS_MAX = 50_000;

function braced(v: Views): { fns: Fn[]; types: Fn[]; flow: Place["flow"]; many: boolean } {
  const code = v.code.join("\n");
  const starts: number[] = [0];
  for (let i = code.indexOf("\n"); i >= 0; i = code.indexOf("\n", i + 1)) starts.push(i + 1);
  const types: Fn[] = [];
  let line = 1;
  const lineOf = (at: number): number => { let lo = 0; let hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m]! <= at) lo = m; else hi = m - 1; } return lo + 1; };
  const out: Fn[] = [];
  const blocks: Block[] = [];
  const deep: Block[] = [];
  let many = false;
  const open: Array<{ fn: Fn; to: Fn[] } | null> = [];
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (c === "\n") line += 1;
    else if (c === "{") {
      const h = headOf(code, i);
      const before = code.slice(Math.max(0, h.at - 200), h.at);
      const name = functionAt(h.text, before.slice(before.lastIndexOf("\n") + 1));
      const lead = h.at + (code.slice(h.at, i).length - code.slice(h.at, i).trimStart().length);
      const type = name === null ? TYPE_HEAD.exec(h.text) : null;
      const at = lineOf(lead);
      const block: Block = { a: i, b: code.length, fn: name !== null };
      deep.push(block);
      blocks.push(block);
      if (blocks.length > BLOCKS_MAX) { many = true; break; }
      open.push(name === null && !type ? null : { fn: { name: name ?? type![1]!, from: at, head: at, to: 0 }, to: type ? types : out });
    } else if (c === "}") {
      // Nothing open: the page began inside a block, so all of it up to here is one we never saw open.
      const pair = deep.pop();
      if (pair) pair.b = i; else blocks.push({ a: -1, b: i, fn: true });
      const was = open.length ? open.pop()! : { fn: { name: "", from: 1, head: 1, to: 0 }, to: out };
      if (was) { was.fn.to = line; was.to.push(was.fn); }
    }
  }
  for (const was of open) if (was) { was.fn.to = line; was.to.push(was.fn); }
  return { fns: out, types, flow: { code, starts, blocks: blocks.sort((x, y) => x.a - y.a || y.b - x.b) }, many };
}

export const indentOf = (l: string): number => /^[ \t]*/.exec(l)![0].replace(/\t/g, "    ").length;

function indented(v: Views): { fns: Fn[]; types: Fn[] } {
  const out: Fn[] = [];
  const types: Fn[] = [];
  v.code.forEach((l, i) => {
    const m = /^[ \t]*(?:async\s+)?(?:def|defp|proc|func|class)\s+(?:self\.)?([\w?!]+)/.exec(l);
    if (!m) return;
    const at = indentOf(l);
    // The words in front of the body may run over several lines.
    let body = i;
    let paren = 0;
    for (let j = i; j < v.code.length && j < i + 60; j += 1) {
      for (const c of v.code[j]!) if (c === "(" || c === "[") paren += 1; else if (c === ")" || c === "]") paren -= 1;
      body = j;
      if (paren <= 0) break;
    }
    let to = body + 1;
    for (let j = body + 1; j < v.code.length; j += 1) {
      const t = v.code[j]!;
      if (!t.trim()) continue;
      if (indentOf(t) <= at) { if (/^\s*end\b/.test(t)) to = j + 1; break; }
      to = j + 1;
    }
    (/^\s*class\b/.test(l) ? types : out).push({ name: m[1]!, from: i + 1, head: i + 1, to });
  });
  return { fns: out, types };
}

export interface Place extends Views {
  path: string;
  fns: Fn[];
  /** Classes and their like: what a decorator on one covers. */
  types: Fn[];
  /** Its brackets, for block.ts. Not there for settings, and where indents say what belongs together. */
  flow?: { code: string; starts: number[]; blocks: Block[] };
}

/** The file ready to be asked about. */
export function placeOf(path: string, text: string): Place {
  const v = viewsOf(path, text);
  const { fns, types, flow, many } = isFlat(path) ? { fns: [], types: [], flow: undefined, many: false } : INDENTED.has(langOf(path)) ? { ...indented(v), flow: undefined, many: false } : braced(v);
  // PHP's blocks without brackets, `if (a): ... endif`, are not followed.
  if (many || (langOf(path) === "PHP" && v.code.some((l) => /^\s*(?:<\?(?:php)?\s*)?end(?:if|foreach|for|while|switch)\b/.test(l)))) v.doubt = 1;
  // A decorator or an annotation belongs to the function or the class it stands on.
  const tops = [0, 1];
  for (let l = 2; l <= v.code.length; l += 1) tops.push(/^\s*(?:@[\w.]+|\[[A-Z]\w+)/.test(v.code[l - 2]!) ? tops[l - 1]! : l);
  for (const f of [...fns, ...types]) f.from = tops[f.from]!;
  return { ...v, path, fns, types, ...(flow ? { flow } : {}) };
}

const kept = new WeakMap<ReadonlyMap<string, string>, Map<string, { text: string; place: Place }>>();
/** How many files of one set are kept taken apart. */
const KEPT = 12;
/** A file of a set of texts ready to be asked about, kept with the set: a hundred questions are asked about the same few files. */
export function placeIn(texts: ReadonlyMap<string, string>, path: string): Place | null {
  const text = texts.get(path);
  if (text === undefined) return null;
  const own = kept.get(texts) ?? new Map<string, { text: string; place: Place }>();
  kept.set(texts, own);
  const had = own.get(path);
  if (had && had.text === text) return had.place;
  const place = placeOf(path, text);
  own.delete(path);
  own.set(path, { text, place });
  if (own.size > KEPT) own.delete(own.keys().next().value!);
  return place;
}

/** The functions a line is inside, the outermost first. */
export const fnsAt = (p: Place, line: number): Fn[] =>
  p.fns.filter((f) => f.from <= line && line <= f.to).sort((a, b) => a.from - b.from || b.to - a.to);

/** Whether a line has no code of its own: blank, or all of it a comment. */
export const isAside = (p: Pick<Place, "code" | "bare">, line: number): boolean => !(p.bare[line - 1] ?? "").trim();

/**
 * Whether a line holds nothing but words, for certain: blank, or all of it a comment by the reader of comments that says so only where it is sure (sweep/lines.ts). This is the one to
 * ask before something is let go for being a comment; isAside is the one to ask before something is believed for not being one.
 */
export function onlyComment(path: string, text: string): (line: number) => boolean {
  const src = text.replace(/\r\n?/g, "\n");
  const lines = withoutComments(src, commentsOf(path, src)).split("\n");
  return (line) => !(lines[line - 1] ?? "").trim();
}

// --------------------------------------------------------------- what stops

/** The words of a check: something is asked, compared, refused, or handed to something that may refuse. */
const STOPS = /\b(?:if|unless|guard|assert|throw|raise|abort|require\w*|ensure\w*|return|when|case|where|check|policy|allow|deny|permission_classes)\b|[!=<>]==?|&&|\|\||\?(?![.?])|[\w$\])]\s*\(|^\s*@\w/i;
/** Words written down for whoever runs it, and numbers counted: a call, and nothing is asked. */
const NOTES = /^\s*(?:await\s+|void\s+|yield\s+)?(?:(?:this|self|cls|req|request|app|ctx|c|context|server|fastify|current_app|Rails|settings|env|deps)\s*\??\.\s*)*(?:console|\w*[lL]ogg(?:er|ing)|\w*[a-z]Log|\w+_log|log|Log|LOG|slog|syslog|winston|pino|metrics?|\w*Metrics|statsd|stats|telemetry|analytics|tracker|tracer|span|sentry|Sentry|datadog|newrelic|counter|histogram|gauge|posthog|mixpanel)\s*(?:\(\s*\)\s*)?(?:(?:\??\.|->|::)\s*(?!(?:Fatal|Panic|Exit)\w*)[\w$]+\s*)*(?:!?\s*\(|$)|^\s*(?:print|println|printf|puts|echo|print_r|var_dump|error_log|NSLog|os_log|fmt\.Print\w*|System\.(?:out|err)\.\w+|Console\.Write\w*|captureException|captureMessage|trackEvent|debug)\s*!?\s*(?:\(|$)/;
/** In settings, the words of something that keeps people or powers out. Any other line above the danger only stands there. */
const HOLDS_BACK = /\b(?:if|when|only|except|unless|rules?|allow\w*|den(?:y|ied)|restrict\w*|requir\w*|satisfy|permissions?|users?|roles?|auth\w*|polic(?:y|ies)|condition|check|limit\w*|cidr\w*|source\w*|ingress|principal|effect|read_?-?only\w*|read-all|private|block\w*|encrypt\w*|ssl\w*|tls\w*|verify\w*|secur\w*|runAsNonRoot|runAsUser|sandbox|needs|environment|using|grant|revoke|return|exists|validat\w*|constraint|unique|enable\w*|drop|seccomp|persist-credentials|integrity|match|where|with)\b|@sha256|@[0-9a-f]{40}\b|[!=<>]=/i;
/** Only the first line of a function: naming it stops nothing. */
const FN_HEAD = /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+|static\s+)*(?:async\s+)?(?:function\b|def\b|func\b|fn\b|fun\b)/;
/** A check that a setting can turn off, or that never runs. */
const SOMETIMES = /process\.env|import\.meta\.env|os\.environ|getenv|\bENV\[|NODE_ENV|\b(?:is)?_?(?:dev|debug|development|staging)\b/i;
const NEVER = /\b(?:if|while|unless)\s*\(?\s*(?:false|0|null|none|nil|undefined)\s*(?:\)|:|&&|and\b|then\b|$)|\bif\s*\(?\s*(?:true|1)\s*\|\|/i;

/** Whether a line only writes something down or counts it. */
export const isNote = (p: Place, line: number): boolean => NOTES.test((p.code[line - 1] ?? "").slice(0, 400));

/** Whether a line of code could stop anything: code with a check or a call in it, not a name being given and not a check that is off. */
export function canStop(p: Place, line: number): boolean {
  const code = p.code[line - 1] ?? "";
  if (!/[A-Za-z_]/.test(code)) return false;
  if (code.length > 4_000) return false;
  if (isFlat(p.path)) return (FLAT.has(langOf(p.path)) || SETTINGS.test(p.path)) && HOLDS_BACK.test(p.bare[line - 1] ?? "");
  if (isNote(p, line)) return false;
  if (FN_HEAD.test(code) || /^\s*(?:import|from|package|use|using|require|include)\b(?!\s*\()/.test(code)) return false;
  if (!STOPS.test(code)) return false;
  return !switchedOff(p, line);
}

/** Whether the line is inside, or itself, a check that a setting turns off or that never runs. */
function switchedOff(p: Place, line: number): boolean {
  const off = (l: string): boolean => NEVER.test(l) || (/\bif\b|\bunless\b|&&/.test(l) && SOMETIMES.test(l));
  if (off(p.code[line - 1] ?? "")) return true;
  const own = indentOf(p.code[line - 1] ?? "");
  let level = own;
  const top = fnsAt(p, line).at(-1)?.from ?? 1;
  for (let i = line - 1; i >= top && i > line - 200 && level > 0; i -= 1) {
    const l = p.code[i - 1] ?? "";
    if (!l.trim() || indentOf(l) >= level) continue;
    level = indentOf(l);
    if (off(l)) return true;
  }
  return false;
}

// ------------------------------------------------------------------- routes

const REGISTER = /(?:^|[.\s@(])(?:get|post|put|patch|delete|del|all|any|use|route|options|head|handle|handlefunc|mount|register|group|resources?|scope|namespace|blueprint|url_prefix|prefix|(?:map|request|get|post|put|patch|delete)?mapping|map(?:get|post|put|delete))\s*(?:\(|=|:|\s)\s*(?:\w+\s*[=:]\s*)?["'`]([^"'`]*)["'`]/gi;
const DJANGO = /(?:^|\s)(?:re_)?(?:path|url)\s*\(\s*r?["']([^"']*)["']/g;
const COMPARED = /(?:path|pathname|url|originalurl)\b[^"'`]{0,40}["'`](\/[^"'`]*)["'`]/gi;

const tidy = (r: string): string => `/${r.trim().replace(/^\^/, "").replace(/^\/+/, "").replace(/\/+$/, "")}`;

/** The routes a line is about: those it registers, and those it compares the address with. Empty: it speaks of none. A line too long to be read speaks of one nobody knows. */
export function routesOn(p: Pick<Place, "bare">, line: number): string[] {
  const all = p.bare[line - 1] ?? "";
  const l = all.length > 2 * LONG ? all.slice(0, 2 * LONG).replace(/\s+/g, " ") : all.replace(/\s+/g, " ");
  const out: string[] = all.length > 2 * LONG ? ["?"] : [];
  for (const m of l.matchAll(REGISTER)) if (m[1]!.startsWith("/") || /^\s*@/.test(l)) out.push(tidy(m[1]!));
  for (const m of l.matchAll(DJANGO)) out.push(tidy(m[1]!));
  for (const m of l.matchAll(COMPARED)) out.push(tidy(m[1]!));
  return [...new Set(out)];
}

/** The route a file is by its place, where a framework says so (Next, SvelteKit). */
export function routeOfPath(path: string): string | null {
  const app = /(?:^|\/)app\/(.*?)\/?(?:route|page)\.\w+$/.exec(path) ?? /(?:^|\/)routes\/(.*?)\/?\+(?:server|page)(?:\.server)?\.\w+$/.exec(path);
  if (app) return tidy(app[1]!.split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/"));
  const pages = /(?:^|\/)pages\/(.*?)(?:\/index)?\.\w+$/.exec(path);
  return pages ? tidy(pages[1]!) : null;
}

/** Whether a prefix a guard is hung on takes in a route. "/" takes in everything. */
export const covers = (prefix: string, route: string): boolean => {
  const fixed = prefix.split(/[:*({[]/)[0]!.replace(/\/+$/, "");
  return fixed === "" || route === fixed || route.startsWith(`${fixed}/`);
};

/** Files a framework runs in front of every route by their name alone. */
export const isFrontFile = (path: string): boolean => /^(?:middleware|_middleware|proxy|hooks\.server)\.\w+$/.test(baseName(path));

/** What a Next middleware says it covers: null when it names nothing (then it is everything). */
export function matcherOf(p: Place): string[] | null {
  const text = p.bare.join("\n");
  const at = /\bmatcher\s*:\s*/.exec(text);
  if (!at) return null;
  const rest = text.slice(at.index + at[0].length, at.index + at[0].length + 3000);
  const list = rest.startsWith("[") ? rest.slice(0, rest.search(/\]\s*[,;}\n]/) + 1 || undefined) : rest.split("\n")[0]!;
  return [...list.matchAll(/["'`](\/[^"'`]*)["'`]/g)].map((m) => m[1]!);
}

/** Whether a matcher takes in a route, its "all but these" form included. What it says and we cannot read takes in nothing. */
export function matches(matcher: string, route: string): boolean {
  const not = /^\/\(\(\?!([^)]*)\)/.exec(matcher);
  if (not) return !not[1]!.split("|").some((x) => x && route.slice(1).startsWith(x.replace(/\\/g, "").replace(/^\//, "")));
  if (/\(\?/.test(matcher)) return false;
  return covers(matcher, route);
}
