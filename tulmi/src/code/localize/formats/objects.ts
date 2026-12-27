/**
 * CATALOGS THAT ARE AN OBJECT IN BRACES: JSON (i18next, next-intl, react-intl, vue-i18n, Chrome extensions), JSON5, Flutter's .arb, and a JavaScript or
 * TypeScript module that exports one (`export default { … }`, `export const en = { … } as const`).
 *
 * Read with a small scanner of our own, not JSON.parse, so a file is changed where its words are and nowhere else. In a module, a value that is not a
 * plain string (a call, a template with something in it, a spread) is left alone and never read as text.
 */
import { SEP, CannotLocalize, type Format, type Unit, type Value } from "../units.js";
import { fresh, leaves, place, planOf, render, unitsOf, type Child, type Group, type Leaf, type Node, type PlaceOptions } from "./tree.js";
import { needsWords } from "../check.js";

const ID = /[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;
const SPACES = /\s*/y;
/** What means nothing in a string, and nothing out of one. */
const IN_QUOTES = /[^\\"'`$\n]*/y, IN_CODE = /[^,"'`/()[\]{}]*/y;

class Scanner {
  i = 0;
  constructor(readonly s: string, readonly code: boolean) {}
  fail(): never { throw new CannotLocalize(`it could not be read past line ${this.s.slice(0, this.i).split("\n").length}`); }
  /** Past all of these from here. */
  past(re: RegExp): void { re.lastIndex = this.i; re.test(this.s); this.i = re.lastIndex; }
  /** Spaces and comments from here. */
  gap(): string {
    const from = this.i;
    for (;;) {
      this.past(SPACES);
      if (this.s.startsWith("//", this.i)) { const e = this.s.indexOf("\n", this.i); this.i = e < 0 ? this.s.length : e; continue; }
      if (this.s.startsWith("/*", this.i)) { const e = this.s.indexOf("*/", this.i + 2); if (e < 0) this.fail(); this.i = e + 2; continue; }
      return this.s.slice(from, this.i);
    }
  }
  /** A quoted string from here, raw; `plain` is false for a template with something in it. */
  quoted(): { raw: string; plain: boolean } {
    const q = this.s[this.i]!;
    const from = this.i;
    let plain = true;
    this.i += 1;
    while (this.i < this.s.length && this.s[this.i] !== q) {
      if (this.s[this.i] === "\\") { this.i += 2; continue; }
      if (q === "`" && this.s.startsWith("${", this.i)) { plain = false; this.i += 2; this.until("}"); this.i += 1; continue; }
      if (q !== "`" && this.s[this.i] === "\n") this.fail();
      this.i += 1;
      this.past(IN_QUOTES);
    }
    if (this.i >= this.s.length) this.fail();
    this.i += 1;
    return { raw: this.s.slice(from, this.i), plain };
  }
  /** On to the first of `stops` that is in no bracket, string or comment. */
  until(stops: string): void {
    let depth = 0;
    while (this.i < this.s.length) {
      const c = this.s[this.i]!;
      if (depth === 0 && stops.includes(c)) return;
      if (c === '"' || c === "'" || c === "`") { this.quoted(); continue; }
      if (this.s.startsWith("//", this.i) || this.s.startsWith("/*", this.i)) { this.gap(); continue; }
      if ("([{".includes(c)) depth += 1;
      else if (")]}".includes(c)) { depth -= 1; if (depth < 0) this.fail(); }
      this.i += 1;
      this.past(IN_CODE);
    }
    this.fail();
  }
}

/** A quoted string's text. JavaScript's own escapes, read without running anything. */
function unquote(raw: string): string {
  return raw.slice(1, -1).replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[\s\S]))/gi, (_a, braced: string, u: string, x: string, c: string) => {
    if (braced ?? u ?? x) return String.fromCodePoint(parseInt(braced ?? u ?? x, 16));
    return ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "", "\r\n": "" } as Record<string, string>)[c] ?? c;
  });
}
function quote(text: string, q: string): string {
  if (q === '"') return JSON.stringify(text);
  const s = text.replace(/\\/g, "\\\\").replaceAll(q, `\\${q}`);
  return q === "`" ? `\`${s.replace(/\$\{/g, "\\${")}\`` : `'${s.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}'`;
}
const leafOf = (raw: string): Leaf => ({ kind: "leaf", raw, text: unquote(raw), encode: (t) => quote(t, raw[0]!) });

function valueAt(p: Scanner, close: string): Node {
  const from = p.i;
  const c = p.s[p.i]!;
  if (c === "{" || c === "[") {
    const g = groupAt(p);
    const end = p.i;
    p.gap();
    if (p.s[p.i] === "," || p.s[p.i] === close) { p.i = end; return g; }
    // `{ … } as const`, `[ … ].join()`: the first is still a catalog, the second is code.
    if (/^(?:as|satisfies)\b/.test(p.s.slice(p.i, p.i + 10))) { p.until(`,${close}`); return { ...g, close: p.s.slice(end - 1, p.i) }; }
  } else if (c === '"' || c === "'" || c === "`") {
    const q = p.quoted();
    const end = p.i;
    p.gap();
    if (q.plain && (p.s[p.i] === "," || p.s[p.i] === close)) { p.i = end; return leafOf(q.raw); }
  }
  // On from here and not from its start again, or what is inside many groups would be read once for each of them.
  p.until(`,${close}`);
  // The spaces before the comma are not the value's.
  while (/\s/.test(p.s[p.i - 1] ?? "x")) p.i -= 1;
  if (p.i === from) p.fail();
  return { kind: "other", raw: p.s.slice(from, p.i) };
}

function groupAt(p: Scanner): Group {
  const open = p.s[p.i]!;
  const close = open === "{" ? "}" : "]";
  p.i += 1;
  const g: Group = { kind: "group", list: open === "[", open, close, sep: ",", trailing: false, tail: "", children: [] };
  for (;;) {
    const lead = p.gap();
    if (p.s[p.i] === close) { p.i += 1; g.tail = lead; return g; }
    if (p.i >= p.s.length) p.fail();
    g.trailing = false;
    let key: string | undefined;
    let head = "";
    if (!g.list) {
      const from = p.i;
      const c = p.s[p.i]!;
      if (c === '"' || c === "'") key = unquote(p.quoted().raw);
      else { ID.lastIndex = p.i; const m = ID.exec(p.s) ?? /^\d+/.exec(p.s.slice(p.i)); if (m) { key = m[0]; p.i += m[0].length; } }
      p.gap();
      if (key !== undefined && p.s[p.i] === ":") { p.i += 1; p.gap(); head = p.s.slice(from, p.i); }
      else {
        // A spread, a computed name, a method, a shorthand: the project's own code.
        if (!p.code) p.fail();
        key = undefined;
        p.i = from;
      }
    }
    if (!g.list && key === undefined) {
      const from = p.i;
      p.until(",}");
      g.children.push({ lead, head: p.s.slice(from, p.i), node: { kind: "other", raw: "" }, post: "" });
    } else {
      const node = valueAt(p, close);
      const child: Child = { lead, ...(key !== undefined ? { key } : {}), head, node, post: "" };
      child.post = p.gap();
      // What stands before the closing bracket is the group's own, unless a comma follows it.
      if (p.s[p.i] === close) { g.children.push(child); g.tail = child.post; child.post = ""; p.i += 1; return g; }
      g.children.push(child);
    }
    if (p.s[p.i] === ",") { p.i += 1; g.trailing = true; continue; }
    if (p.s[p.i] === close) { p.i += 1; return g; }
    p.fail();
  }
}

interface Doc { before: string; root: Group; after: string }
/** The object a file holds: the whole of a JSON file, or what a module exports. */
function docOf(text: string, code: boolean): Doc {
  const p = new Scanner(text, code);
  if (code) {
    // A name's type ends where the next name is given, or every name would be followed to the end of the file.
    const starts = [/\bexport\s+default\s+(?:defineMessages\s*\(\s*)?(?=\{)/g, /\bmodule\.exports\s*=\s*(?=\{)/g, /\bexport\s+const\s+[\w$]+\s*(?::(?:(?!\bconst\s)[^={])*)?=\s*(?=\{)/g, /\b(?:const|let|var)\s+[\w$]+\s*(?::(?:(?!\b(?:const|let|var)\s)[^={])*)?=\s*(?=\{)/g];
    const m = starts.map((re) => re.exec(text)).find(Boolean);
    if (!m) throw new CannotLocalize("it exports no plain object of texts");
    p.i = m.index + m[0].length;
  } else p.gap();
  if (text[p.i] !== "{") throw new CannotLocalize("it does not hold an object of texts");
  const from = p.i;
  const root = groupAt(p);
  return { before: text.slice(0, from), root, after: text.slice(p.i) };
}

const isArb = (path: string): boolean => /\.arb$/i.test(path);
const isCode = (path: string): boolean => /\.[cm]?[jt]s$/i.test(path);
/** A browser extension's catalog: { "title": { "message": "…", "description": "…" } }. */
const isChrome = (path: string): boolean => /(?:^|\/)_locales\/[^/]+\/messages\.json$/.test(path);
/** What in a file is not text to translate. */
const skipOf = (path: string) => (id: string): boolean => {
  if (isArb(path)) return id.startsWith("@");
  if (isChrome(path)) { const parts = id.split(SEP, 2); return parts.length > 1 && parts[1] !== "message"; }
  return false;
};
const show = (id: string): string => id.split(SEP).join(".");

const commentIn = (lead: string): string | undefined => {
  const said = [...lead.matchAll(/\/\/([^\n]*)|\/\*([\s\S]*?)\*\//g)].map((m) => (m[1] ?? m[2] ?? "").replace(/^[^\S\r\n\u2028\u2029]*\*+/gm, "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  return said || undefined;
};

/** `export const en = {` in the Hindi copy is `export const hi = {`, wherever the module says the name. */
function renamed(doc: Doc, from: string, to: string): { before: string; after: string } {
  const camel = (t: string) => t.split(/[-_]/).map((x, i) => (i ? x[0]!.toUpperCase() + x.slice(1).toLowerCase() : x.toLowerCase())).join("");
  const names = new Map([[camel(from), camel(to)], [from.replace(/[-_]/g, ""), to.replace(/[-_]/g, "")], [from.replace(/-/g, "_"), to.replace(/-/g, "_")]]);
  const swap = (s: string) => s.replace(/(?<![\w$.'"/-])[\w$]+(?![\w$'"/-])/g, (w) => names.get(w) ?? w);
  return { before: swap(doc.before), after: swap(doc.after) };
}

export const objects: Format = {
  name: "JSON",
  read(text, { path, counted }): Unit[] {
    const { root } = docOf(text, isCode(path));
    const skip = skipOf(path);
    const about = new Map<string, string>();
    if (isArb(path) || isChrome(path)) {
      for (const f of leaves(root)) if (/description$/.test(f.id)) about.set(f.id.split(SEP, 1)[0]!.replace(/^@/, ""), f.leaf.text);
    }
    return unitsOf(leaves(root, "", skip), show, (f) => about.get(f.id.split(SEP, 1)[0]!) ?? commentIn(f.lead), counted);
  },
  write({ base, basePath, baseLocale, target, path, locale, values }): string {
    const code = isCode(path);
    const from = docOf(base, code);
    const all = leaves(from.root, "", skipOf(basePath));
    const texts = new Map(all.map((f) => [f.id, f.leaf.text]));
    const o: PlaceOptions = {
      plan: planOf(values as ReadonlyMap<string, Value>, new Set(texts.keys())),
      rename: (head, a, b) => { const i = head.indexOf(a); return i < 0 ? head : `${head.slice(0, i)}${b}${head.slice(i + a.length)}`; },
      keepMissing: code, copy: (id) => !needsWords(texts.get(id) ?? "a"), skip: isArb(path) ? (id) => id.startsWith("@") : () => false,
    };
    // A browser extension's descriptions and placeholders go with their message.
    if (isChrome(path)) o.copy = (id) => { const [k, w] = id.split(SEP); return w !== undefined && w !== "message" && (o.plan.set.has(`${k}${SEP}message`)); };
    if (target !== null) {
      const doc = docOf(target, code);
      place(doc.root, from.root, "", o);
      return `${doc.before}${render(doc.root)}${doc.after}`;
    }
    const root = fresh(from.root, "", o);
    if (isArb(path)) {
      const first = from.root.children[0];
      root.children.unshift({ lead: first?.lead ?? "\n  ", key: "@@locale", head: '"@@locale": ', node: leafOf(JSON.stringify(locale.replace(/-/g, "_"))), post: "" });
    }
    const around = code ? renamed(from, baseLocale, locale) : from;
    return `${around.before}${render(root)}${around.after}`;
  },
};
