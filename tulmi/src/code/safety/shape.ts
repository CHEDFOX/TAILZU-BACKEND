/**
 * THE SHAPE OF A PIECE OF CODE: its words, which bracket belongs to which, and which braces hold statements (docs/code-safety.md, "Closed takes proof"). What the
 * re-check's proofs (stops.ts, right.ts, gone.ts) are read from, for JavaScript, TypeScript, Python, PHP and Go.
 *
 * IT KNOWS WHEN IT DOES NOT KNOW. A string that does not end, brackets that do not match, a quote in the middle of a word, one statement of
 * thousands of words: codeOf gives null, and then nothing about that file is ever proved. A proof made from half a reading would close a hole that is still there, and that is the one mistake these files may not make.
 *
 * Python's indents become the same `{`, `}` and `;` the others write, so that one set of questions serves all of them. A template is a bracket too: the pieces of its text are strings
 * in it, and each `${...}` a group.
 *
 * Pure, and one pass over the text.
 */
import { extOf, languageOf } from "../project/lang.js";

export type Lang = "js" | "py" | "php" | "go";
export interface Tok { k: "word" | "num" | "str" | "re" | "op" | "open" | "close"; t: string; line: number; /** First on its line. */ lead: boolean }
/** What a `{` opens. */
export type Block = "fn" | "ctl" | "switch" | "class" | "obj";
export interface Code {
  path: string; lang: Lang; toks: Tok[];
  /** For a bracket: where its other half is. -1 for anything else. */
  pair: number[];
  /** The bracket a token stands in; -1 at the top of the file. */
  up: number[];
  /** What each `{` opens. */
  kind: Map<number, Block>;
  /** The first token of each line that has one. */
  first: Map<number, number>;
}

/** Longer text than this is no file somebody wrote by hand. */
const TEXT_MAX = 400_000;
const OPS = ["===", "!==", "...", "**=", "<=>", "??=", "||=", "&&=", "<<=", ">>=", ".=", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "?->", "->", "::", ":=", "+=", "-=", "*=", "/=", "%=", "|=", "&=", "++", "--", "**", "<<", ">>", "//"].sort((a, b) => b.length - a.length);
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const NUM = /\d[\w.]*/y;
const RE_AFTER = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "await", "yield"]);
const PY_HEAD = new Set(["if", "elif", "else", "for", "while", "try", "except", "finally", "with", "def", "class", "async", "match", "case"]);
const OTHER: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}", "`": "`" };

export function langOf(path: string): Lang | null {
  const l = languageOf(path);
  if ((l === "JavaScript" || l === "TypeScript") && !/^(?:vue|svelte|astro)$/.test(extOf(path))) return "js";
  return l === "Python" ? "py" : l === "PHP" ? "php" : l === "Go" ? "go" : null;
}

class Odd extends Error {}

export function codeOf(path: string, text: string): Code | null {
  const lang = langOf(path);
  if (!lang || text.length > TEXT_MAX) return null;
  try { return shaped(path, lang, read(lang, text)); } catch (err) { if (err instanceof Odd) return null; throw err; }
}

// ---------------------------------------------------------------- the words

function read(lang: Lang, src: string): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  let fresh = true;
  const push = (k: Tok["k"], t: string, at = line): void => { out.push({ k, t, line: at, lead: fresh }); fresh = false; };
  /** The brackets that are open, templates and their holes among them. */
  const open: string[] = [];
  const isOpen = (c: string): void => { push("open", c); open.push(c); };
  const shut = (c: string): void => { const was = open.pop(); if (!was || OTHER[was] !== c) throw new Odd(); push("close", c); };
  const lines = (t: string): void => { for (let j = t.indexOf("\n"); j >= 0; j = t.indexOf("\n", j + 1)) line += 1; };

  // Python: the indents of the open blocks, and the statement that is being read.
  const deep: number[] = [0];
  let head = "";
  let colon = false;
  let inline = false;
  let brackets = 0;

  /** A template's text from here to its end or its next hole. */
  const template = (): void => {
    let j = i;
    while (j < n) {
      const c = src[j]!;
      if (c === "\\") { j += 2; continue; }
      if (c === "`") { if (j > i) push("str", src.slice(i, j)); lines(src.slice(i, j)); shut("`"); i = j + 1; return; }
      if (c === "$" && src[j + 1] === "{") { if (j > i) push("str", src.slice(i, j)); lines(src.slice(i, j)); push("open", "("); open.push("${"); i = j + 2; return; }
      j += 1;
    }
    throw new Odd();
  };
  /** A string with holes in it that is written in quotes: f"..." and PHP's "...". */
  const holes = (body: string, at: number): void => {
    push("open", "`", at);
    const re = lang === "py" ? /\{\{|\}\}|\{([^{}]*)\}/g : /\\.|\{?(\$[A-Za-z_]\w*(?:->\w+|\[[^\]"]*\])*)\}?/gs;
    let from = 0;
    for (const m of body.matchAll(re)) {
      if (m[1] === undefined) continue;
      if (m.index > from) push("str", body.slice(from, m.index), at);
      push("open", "(", at);
      const inner = lang === "py" ? m[1].replace(/(?:![rsa])?(?::[^:[\]]*)?$/, "") : `<?php ${m[1]}`;
      for (const t of read(lang, inner)) if (!(t.k === "op" && t.t === ";")) out.push({ ...t, line: at, lead: false });
      push("close", ")", at);
      from = m.index + m[0].length;
    }
    if (from < body.length) push("str", body.slice(from), at);
    if (lang === "py" && /(?<!\{)\{(?!\{)/.test(body.replace(/\{\{|\{[^{}]*\}/g, ""))) throw new Odd();
    push("close", "`", at);
  };

  const pageUntilCode = (): void => {
    const at = src.indexOf("<?", i);
    const end = at < 0 ? n : at;
    if (end > i && src.slice(i, end).trim()) { push("op", ";"); push("str", src.slice(i, end)); push("op", ";"); }
    lines(src.slice(i, end));
    i = end;
    if (at < 0) return;
    if (src.startsWith("<?=", i)) { i += 3; push("op", ";"); push("word", "echo"); } else i += src.startsWith("<?php", i) ? 5 : 2;
  };
  if (lang === "php") pageUntilCode();

  const newLine = (): void => {
    // Only where no bracket is open does a line end a statement in Python.
    if (lang !== "py" || brackets > 0) return;
    if (inline) { push("op", ";"); shutBlock(); inline = false; }
    if (out.length && out[out.length - 1]!.t !== ";" && !colon) push("op", ";");
    head = "";
  };
  /** The brackets an indent stands for are nobody's first word: they belong to the line before. */
  const made = (k: "open" | "close", t: string): void => { out.push({ k, t, line: out[out.length - 1]?.line ?? 1, lead: false }); };
  const shutBlock = (): void => { if (open.pop() !== "{:") throw new Odd(); made("close", "}"); };
  const pyStart = (indent: number): void => {
    if (colon) {
      if (indent <= deep[deep.length - 1]!) throw new Odd();
      deep.push(indent);
      made("open", "{");
      open.push("{:");
      colon = false;
    } else {
      while (indent < deep[deep.length - 1]!) { deep.pop(); shutBlock(); }
      if (indent !== deep[deep.length - 1]!) throw new Odd();
    }
    fresh = true;
  };

  while (i < n) {
    const c = src[i]!;
    if (open[open.length - 1] === "`") { template(); continue; }
    if (c === "\n") { newLine(); line += 1; i += 1; fresh = true; continue; }
    if (c === "\\" && src[i + 1] === "\n") { line += 1; i += 2; continue; }
    if (c === " " || c === "\t" || c === "\r" || c === "\f" || c === "\u00a0") { i += 1; continue; }
    const two = src.slice(i, i + 2);
    if ((lang !== "py" && two === "//") || (lang !== "js" && lang !== "go" && c === "#" && src[i + 1] !== "[")) {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      const stop = lang === "php" ? src.slice(i, e).indexOf("?>") : -1;
      i = stop >= 0 ? i + stop : e;
      continue;
    }
    if (lang !== "py" && two === "/*") { const e = src.indexOf("*/", i + 2); if (e < 0) throw new Odd(); lines(src.slice(i, e)); i = e + 2; continue; }
    if (lang === "php" && two === "?>") { i += 2; push("op", ";"); pageUntilCode(); continue; }

    if (lang === "py" && fresh && brackets === 0) {
      let s = i;
      while (s > 0 && src[s - 1] !== "\n") s -= 1;
      const before = src.slice(s, i);
      if (!before.trim() && !inline) pyStart(before.replace(/\t/g, "        ").length);
    }
    if (colon && lang === "py") { push("open", "{"); open.push("{:"); colon = false; inline = true; }

    WORD.lastIndex = i;
    const w = WORD.exec(src);
    if (w) {
      const q = src[i + w[0].length];
      if (lang === "py" && (q === '"' || q === "'") && /^(?:[rbuf]|rb|br|rf|fr)$/i.test(w[0])) { i += w[0].length; quoted(/f/i.test(w[0])); continue; }
      if (lang === "js" && (q === "'" || q === '"') && !RE_AFTER.has(w[0]) && w[0] !== "from" && w[0] !== "import") throw new Odd();
      if (lang === "py" && !head) head = w[0];
      push("word", w[0]);
      i += w[0].length;
      continue;
    }
    NUM.lastIndex = i;
    const d = NUM.exec(src);
    if (d) { push("num", d[0]); i += d[0].length; continue; }
    if (c === '"' || c === "'") { quoted(lang === "php" && c === '"'); continue; }
    if (c === "`") {
      if (lang === "go") { const e = src.indexOf("`", i + 1); if (e < 0) throw new Odd(); push("str", src.slice(i + 1, e)); lines(src.slice(i, e)); i = e + 1; continue; }
      if (lang !== "js") throw new Odd();
      isOpen("`");
      i += 1;
      continue;
    }
    if (lang === "js" && c === "/" && src[i + 1] !== "=") {
      const p = out[out.length - 1];
      if (!p || (p.k === "op" && p.t !== "++" && p.t !== "--") || p.k === "open" || (p.k === "word" && RE_AFTER.has(p.t))) {
        let j = i + 1;
        let set = false;
        while (j < n && src[j] !== "\n" && (set || src[j] !== "/")) { if (src[j] === "\\") j += 1; else if (src[j] === "[") set = true; else if (src[j] === "]") set = false; j += 1; }
        if (src[j] !== "/") throw new Odd();
        const flags = /^[a-z]*/.exec(src.slice(j + 1, j + 9))![0];
        push("re", `/${src.slice(i + 1, j)}/${flags}`);
        i = j + 1 + flags.length;
        continue;
      }
    }
    if (c === "(" || c === "[" || c === "{") { isOpen(c); brackets += 1; i += 1; continue; }
    if (c === ")" || c === "]" || c === "}") {
      brackets -= 1;
      if (c === "}" && open[open.length - 1] === "${") { brackets += 1; open.pop(); push("close", ")"); i += 1; continue; }
      shut(c);
      i += 1;
      continue;
    }
    if (lang === "py" && c === ":" && brackets === 0 && PY_HEAD.has(head) && !inline) { colon = true; head = ""; i += 1; continue; }
    const op = OPS.find((o) => src.startsWith(o, i)) ?? c;
    push("op", op);
    i += op.length;
  }
  if (lang === "py") { newLine(); if (colon) throw new Odd(); while (deep.length > 1) { deep.pop(); shutBlock(); } }
  if (open.length) throw new Odd();
  return out;

  function quoted(filled: boolean): void {
    const at = line;
    const q = src[i]!;
    const three = lang === "py" && src.startsWith(q.repeat(3), i) ? q.repeat(3) : "";
    let j = i + (three ? 3 : 1);
    const from = j;
    for (; j < n; j += 1) {
      if (src[j] === "\\") { j += 1; continue; }
      if (three ? src.startsWith(three, j) : src[j] === q) break;
      if (src[j] === "\n" && !three && lang !== "php") throw new Odd();
    }
    if (j >= n) throw new Odd();
    const body = src.slice(from, j);
    if (filled && (lang === "py" ? /[{}]/ : /(?<!\\)\$[A-Za-z_{]/).test(body)) holes(body, at); else push("str", body, at);
    lines(body);
    i = j + (three ? 3 : 1);
  }
}

// ------------------------------------------------------------- the brackets

/** Brackets in brackets, and words of one statement at one level: more is data, or made to stall whoever reads it. */
const DEEP_MAX = 150, STATEMENT_MAX = 3_000;
const CTL = new Set(["if", "for", "while", "with", "catch", "elseif", "foreach", "await", "declare"]);

function shaped(path: string, lang: Lang, toks: Tok[]): Code {
  const pair = new Array<number>(toks.length).fill(-1);
  const up = new Array<number>(toks.length).fill(-1);
  const kind = new Map<number, Block>();
  const first = new Map<number, number>();
  const c: Code = { path, lang, toks, pair, up, kind, first };
  const stack: number[] = [];
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i]!;
    if (!first.has(t.line)) first.set(t.line, i);
    if (t.k === "close") { const o = stack.pop(); if (o === undefined) throw new Odd(); pair[o] = i; pair[i] = o; up[i] = stack.at(-1) ?? -1; continue; }
    up[i] = stack.at(-1) ?? -1;
    if (t.k !== "open") continue;
    if (t.t === "{") kind.set(i, opens(c, i));
    if (stack.push(i) > DEEP_MAX) throw new Odd();
  }
  if (stack.length) throw new Odd();
  // Every question about a statement goes through all of it, and some of them once for each of its words.
  const long = new Map<number, number>();
  for (let i = 0; i < toks.length; i += 1) {
    const own = up[i]!;
    const n = parts(c, i) ? 1 : (long.get(own) ?? 0) + 1;
    if (n > STATEMENT_MAX) throw new Odd();
    long.set(own, n);
  }
  return c;
}

/** One step back at the same level: over a whole group. */
export const back = (c: Code, i: number): number => (c.toks[i]?.k === "close" ? c.pair[i]! - 1 : i - 1);
/** One step on at the same level. */
export const on = (c: Code, i: number): number => (c.toks[i]?.k === "open" ? c.pair[i]! + 1 : i + 1);

function opens(c: Code, i: number): Block {
  const own = c.up[i]!;
  const p = i - 1;
  const t = c.toks[p];
  const word = (j: number): string => (c.toks[j]?.k === "word" ? c.toks[j]!.t : "");
  if (c.lang === "go" || c.lang === "py") {
    for (let j = p, k = 0; j > own && k < 80; j = back(c, j), k += 1) {
      if (c.toks[j]!.t === ";" && !(c.lang === "go" && /^(?:if|for|switch)$/.test(headWord(c, j, own)))) break;
      const w = word(j);
      if (w === "func" || w === "def") return "fn";
      if (w === "if" || w === "for" || w === "else" || w === "elif" || w === "while" || w === "try" || w === "except" || w === "finally" || w === "with") return "ctl";
      if (w === "switch" || w === "select" || w === "match" || w === "case") return "switch";
      if (w === "class" || w === "struct" || w === "interface") return "class";
      if (c.lang === "go" && j < p && c.toks[j + 1]!.lead && !joins(c, j + 1)) break;
    }
    return "obj";
  }
  if (!t || p === own || t.t === ";" || (t.k === "close" && t.t === "}")) return own >= 0 && c.toks[own]!.t !== "{" ? "obj" : "ctl";
  if (t.t === "=>") return "fn";
  if (/^(?:else|try|do|finally)$/.test(word(p))) return "ctl";
  if (t.t === ")") {
    const w = word(c.pair[p]! - 1);
    return w === "switch" || w === "match" ? "switch" : CTL.has(w) ? "ctl" : "fn";
  }
  for (let j = p, k = 0; j > own && k < 60; j = back(c, j), k += 1) {
    const x = c.toks[j]!;
    if (x.t === ";" || x.t === "=" || x.t === "," || x.t === "=>" || x.t === "return") return "obj";
    if (/^(?:class|interface|enum|namespace|module|trait)$/.test(word(j))) return "class";
    if (x.t === ":" && c.toks[j - 1]?.t === ")") return "fn";
  }
  return "obj";
}
const headWord = (c: Code, i: number, own: number): string => { let j = i - 1; for (let k = 0; j > own && k < 60; k += 1) { const w = c.toks[j]!; if (w.k === "word" && /^(?:if|for|switch)$/.test(w.t)) return w.t; if (w.lead || w.t === ";") return w.k === "word" ? w.t : ""; j = back(c, j); } return ""; };

// ----------------------------------------------------------- the statements

const HANGS = new Set([".", "?.", "->", "?->", ",", ")", "]", "}", "&&", "||", "??", "?", ":", "=", "+", "-", "*", "/", "%", "<", ">", "==", "===", "!=", "!==", "=>", "<=", ">=", "|", "&"]);
/** Whether this token goes on with what stands before it, though it starts a line. */
function joins(c: Code, i: number): boolean {
  const [t, p] = [c.toks[i]!, c.toks[i - 1]];
  if (!p) return false;
  if (p.k === "op" && p.t !== "++" && p.t !== "--") return true;
  if (t.k === "op" || t.k === "close") return HANGS.has(t.t);
  return c.lang === "js" && t.k === "open" && t.t !== "{";
}

/** Whether a statement ends right before this token. */
export function parts(c: Code, i: number): boolean {
  const own = c.up[i]!;
  if (i - 1 <= own || i <= 0) return true;
  const t = c.toks[i]!;
  const p = c.toks[i - 1]!;
  if (p.t === ";" && p.k === "op") return true;
  // What an `if` without braces does is part of it, on whichever line it stands.
  if (p.t === ")" && c.lang !== "py" && /^(?:if|for|while|with|foreach|elseif)$/.test(c.toks[c.pair[i - 1]! - 1]?.t ?? "")) return false;
  if (p.k === "word" && (p.t === "else" || p.t === "do")) return false;
  if (p.k === "close" && p.t === "}") {
    const k = c.kind.get(c.pair[i - 1]!);
    const word = t.k === "word" ? t.t : "";
    if (k !== "obj" && /^(?:else|elif|elseif|catch|except|finally)$/.test(word)) return false;
    if (k === "ctl" || k === "switch" || k === "class") return true;
    if (k === "fn" && t.k === "word") return true;
  }
  if (c.lang === "py" || c.lang === "php") return false;
  return t.lead && !joins(c, i);
}

/** The bracket that holds the statement a token is part of: a block, or the file (-1). */
export function blockOf(c: Code, i: number): number {
  let o = c.up[i]!;
  while (o >= 0 && !(c.toks[o]!.t === "{" && c.kind.get(o) !== "obj" && c.kind.get(o) !== "class")) o = c.up[o]!;
  return o;
}

export interface Span { from: number; to: number }
/** The statement a token is part of. `to` is one past its last token; a block that hangs on it is left out, and so is what comes after. */
export function statementAt(c: Code, i: number): Span {
  const own = blockOf(c, i);
  let at = i;
  while (c.up[at]! !== own) at = c.up[at]!;
  let from = at;
  while (!parts(c, from)) from = back(c, from - 1) + 1;
  return { from, to: endOf(c, from) };
}
/** Where the statement that starts here ends. */
export function endOf(c: Code, from: number, whole = false): number {
  const own = c.up[from]!;
  const last = own < 0 ? c.toks.length : c.pair[own]!;
  let j = from;
  while (j < last) {
    if (j > from && parts(c, j)) break;
    if (c.toks[j]!.t === ";" && c.toks[j]!.k === "op") break;
    if (!whole && c.toks[j]!.t === "{" && c.kind.get(j) !== "obj") break;
    j = on(c, j);
  }
  return j;
}

/** The first token of a line that is code, or null. */
export const tokenOn = (c: Code, line: number): number | null => c.first.get(line) ?? null;
export const lineOf = (c: Code, i: number): number => c.toks[Math.min(i, c.toks.length - 1)]?.line ?? 0;

/** The function a token stands in, as its `{`; -1 for the file. */
export function fnOf(c: Code, i: number): number {
  let o = c.up[i] ?? -1;
  while (o >= 0 && c.kind.get(o) !== "fn") o = c.up[o]!;
  return o;
}

/** A range as one text without spaces: what two ways of writing one thing have in common. */
export const said = (c: Code, from: number, to: number): string => c.toks.slice(from, to).map((t) => (t.k === "str" ? JSON.stringify(t.t) : t.k === "word" ? ` ${t.t}` : t.t)).join("").replace(/ (?=\W|$)|(?<![\w$]) /g, "").trim();

/** A range cut at every one of these at its own level. */
export function cut(c: Code, from: number, to: number, at: readonly string[]): Span[] {
  const out: Span[] = [];
  let start = from;
  for (let j = from; j < to; j = on(c, j)) if ((c.toks[j]!.k === "op" || c.toks[j]!.k === "word") && at.includes(c.toks[j]!.t)) { out.push({ from: start, to: j }); start = j + 1; }
  out.push({ from: start, to });
  return out;
}
/** What stands between the commas of a group. */
export const listOf = (c: Code, open: number): Span[] => cut(c, open + 1, c.pair[open]!, [","]).filter((s) => s.to > s.from);
/** A range without the brackets that hold all of it. */
export function unwrapped(c: Code, s: Span): Span {
  let { from, to } = s;
  while (to - from > 2 && c.toks[from]!.t === "(" && c.pair[from] === to - 1) { from += 1; to -= 1; }
  return { from, to };
}
