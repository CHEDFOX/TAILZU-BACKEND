/**
 * WHAT A FIX DID TO THE PIECE OF CODE A FINDING STANDS IN, AND THAT IT DID NOTHING ELSE (docs/code-safety.md, "Closed takes proof"): for textbook.ts, which knows the few
 * changes that are right.
 *
 *   editOf(...)   the function (or, outside of one, the statement) the finding stands in, before and after. null when anything else in the file could have a word in it: a new
 *                 statement at the top, a name that comes from somewhere else now, a file it takes something from that was changed too
 *   replaced      what stands where the finding's own statement stood, when not one other word of the function is different
 *   inserted      what was put into the function, when nothing else was touched
 *
 * What the function stands on has to be what it was, however many files away; and a thing that is shared may not have been given another hand from anywhere.
 *
 * So a proof reads the whole change and not a line of it. What was moved, split over two places or done together with something else is no single change, and stays open. Pure.
 */
import { baseName, classOf, dirName, isLockfile, isTestPath } from "../project/lang.js";
import { isDot, lookup, namesAt } from "./names.js";
import { back, blockOf, codeOf, cut, endOf, on, parts, said, statementAt, tokenOn, type Code, type Span } from "./shape.js";
import { commentsOf, withoutComments } from "./sweep/lines.js";

export interface Change { /** Every file of the branch at hand, as it is and as it was. */ texts: ReadonlyMap<string, string>; was: ReadonlyMap<string, string>; changed: ReadonlyMap<string, ReadonlySet<number>> }
/** The two sides of a change, read once for every place of a finding. */
export interface Sides extends Change { now: ReadonlyMap<string, Code>; old: ReadonlyMap<string, Code> }
export function sidesOf(x: Change): Sides {
  const read = (texts: ReadonlyMap<string, string>, had?: ReadonlyMap<string, Code>): Map<string, Code> => {
    const out = new Map<string, Code>();
    for (const [path, text] of texts) {
      const same = had && x.texts.get(path) === text ? had.get(path) : undefined;
      const c = same ?? codeOf(path, text);
      if (c) out.set(path, c);
    }
    return out;
  };
  const now = read(x.texts);
  return { ...x, now, old: read(x.was, now) };
}

/** What a finding stands in, on both sides, and its own statement before. `to` null: all of it is gone. */
export interface Edit { c0: Code; c1: Code; from: Span; to: Span | null; stmt: Span }

export const textOf = (c: Code, s: Span): string => said(c, s.from, s.to);
/** Files that say nothing about what the program does. */
export const isAside = (path: string): boolean => isTestPath(path) || isLockfile(path) || classOf(path) === "doc";
export const bareLines = (path: string, text: string): string[] => withoutComments(text, commentsOf(path, text)).split("\n");
/** What a branch wrote in a file, line by line, without its comments. */
export const wrote = (x: Change, path: string): Array<{ line: number; text: string }> => {
  const own = bareLines(path, x.texts.get(path) ?? "");
  return [...(x.changed.get(path) ?? [])].map((line) => ({ line, text: (own[line - 1] ?? "").trim() })).filter((l) => l.text);
};

// ----------------------------------------------------------------- the pieces

/** The statements at the top of a file, and the members of its classes. A decorator belongs to what it stands on. */
function piecesOf(c: Code): Span[] {
  const out: Span[] = [];
  const walk = (from: number, to: number): void => {
    for (let i = from; i < to;) {
      if (c.toks[i]!.t === ";") { i += 1; continue; }
      let j = on(c, i);
      while (j < to && (!parts(c, j) || (c.toks[i]!.t === "@" && c.lang === "py" && lastLine(c, i, j)))) j = on(c, j);
      let brace = -1;
      for (let k = i; k < j; k = on(c, k)) if (c.kind.get(k) === "class") { brace = k; break; }
      if (brace >= 0) { out.push({ from: i, to: brace + 1 }); walk(brace + 1, c.pair[brace]!); out.push({ from: c.pair[brace]!, to: j }); } else out.push({ from: i, to: j });
      i = j;
    }
  };
  walk(0, c.toks.length);
  return out;
}
/** Whether a token stands in a `try`, in its own function: what is thrown there may be caught. */
export function inTry(c: Code, i: number): boolean {
  for (let o = blockOf(c, i); o >= 0 && c.kind.get(o) !== "fn"; o = blockOf(c, o)) if (c.toks[o - 1]?.t === "try") return true;
  return false;
}
/** Whether all that was read of a piece in Python is decorators yet. */
function lastLine(c: Code, from: number, to: number): boolean {
  for (let k = from; k < to; k = on(c, k)) if ((k === from || parts(c, k)) && c.toks[k]!.t !== "@" && c.toks[k]!.t !== ";") return false;
  return true;
}
const wordsIn = (c: Code, s: Span): number[] => { const out: number[] = []; for (let i = s.from; i < s.to; i += 1) if (c.toks[i]!.t !== ";" || c.toks[i]!.k !== "op") out.push(i); return out; };
const same = (a: Code, i: number, b: Code, j: number): boolean => a.toks[i]!.t === b.toks[j]!.t && a.toks[i]!.k === b.toks[j]!.k;
const keyOf = (c: Code, s: Span): string => wordsIn(c, s).map((i) => `${c.toks[i]!.k[0]}${c.toks[i]!.t}`).join("\u0000");
/** What a piece is known by: its words up to the first bracket or `=`, and the text right after it (the address of a route). */
function headOf(c: Code, s: Span): string {
  let i = s.from;
  while (i < s.to && i - s.from < 40 && c.toks[i]!.k !== "open" && c.toks[i]!.t !== "=") i += 1;
  return textOf(c, { from: s.from, to: Math.min(s.to, c.toks[i + 1]?.k === "str" ? i + 2 : i) });
}
const hasFn = (c: Code, s: Span): boolean => { for (let i = s.from; i < s.to; i += 1) if (c.kind.get(i) === "fn") return true; return false; };
const isImport = (c: Code, s: Span): boolean => /^(?:import|from)$/.test(c.toks[s.from]!.t) || /^(?:const|let|var)(?: |\{)[\w,:{}]*=require\("[^"]+"\);?$/.test(textOf(c, s)) || (c.lang === "php" && c.toks[s.from]!.t === "use");
/** `const X = ["a", "b"]`, `const X = new Set(["a"])`. */
const LIST = /^(?:export )?const \w+=(?:new Set\()?\[(?:"(?:[^"\\]|\\.)*",?)+\]\)?;?$/;

// ------------------------------------------------------------ where it comes from

/** The file of the project a name is taken from: "" for a package, null when nobody can say which. */
export function fileOf(x: Change, path: string, from: string, lang: Code["lang"]): string | null {
  if (lang === "js") {
    if (!/^[.~@#]\//.test(from) && !from.startsWith("..")) return "";
    if (!from.startsWith(".")) return null;
    const out: string[] = [];
    for (const p of [...(dirName(path) ? dirName(path).split("/") : []), ...from.split("/")]) if (p === "..") { if (!out.length) return null; out.pop(); } else if (p && p !== ".") out.push(p);
    const stem = out.join("/").replace(/\.[cm]?jsx?$/, "");
    return [stem, ...["ts", "tsx", "js", "jsx", "mts", "mjs", "cjs"].flatMap((e) => [`${stem}.${e}`, `${stem}/index.${e}`])].find((p) => x.texts.has(p) || x.was.has(p)) ?? null;
  }
  const tail = from.replace(/^\.+/, "").replace(/\./g, "/");
  const hit = [...new Set([...x.texts.keys(), ...x.was.keys()])].find((p) => [`${tail}.py`, `${tail}/__init__.py`].some((t) => p === t || p.endsWith(`/${t}`)));
  return hit ?? (from.startsWith(".") ? null : "");
}
/** Where the build finds a package, and the very ground the language stands on: with a hand on those, no name means what it says. */
const GROUND = /(?:^|\/)(?:tsconfig[\w.-]*\.json|jsconfig\.json|(?:vite|webpack|rollup|next|babel|jest|vitest)\.config\.\w+|\.babelrc|\.npmrc|import_?map\.json|sitecustomize\.py|patches\/.*)$/;
const TAMPERS = /\.prototype\b|\bglobalThis\b|\bglobal\s*[.[]|\bdefinePropert(?:y|ies)\b|\bassign\s*\(\s*[\w$]|\bsetattr\s*\(|\b(?:builtins|__builtins__|sys\.modules|require\.cache)\b|\brunkit_|\bProxy\s*\(|\bsetPrototypeOf\b|__proto__|\$(?:use|extends)\b|\bmock\b/;
const grounds = new WeakMap<object, boolean>();
/** Whether the branch put its hand on something others stand on: how a name is found, or a thing that another file gave. */
export function groundMoved(x: Change & { now?: ReadonlyMap<string, Code> }): boolean {
  const had = grounds.get(x);
  if (had !== undefined) return had;
  let moved = false;
  for (const [path, lines] of x.changed) {
    if (isAside(path)) continue;
    const own = wrote(x, path);
    moved ||= GROUND.test(path) || (/(?:^|\/)package\.json$/.test(path) ? own.some((l) => /(?:npm|file|link|git|https?|github)[:+/]|"(?:overrides|resolutions|imports|patchedDependencies|alias)"/.test(l.text)) : own.some((l) => TAMPERS.test(l.text)));
    // `db.query = ...`: whoever takes `db` from its file has this one now.
    const c = x.now?.get(path);
    for (let i = 0; c && !moved && i < c.toks.length; i += 1) {
      if (c.toks[i]!.k !== "op" || !/^(?:=|\|\|=|\?\?=)$/.test(c.toks[i]!.t) || !lines.has(c.toks[i]!.line) || /^(?:textContent|innerText|innerHTML)$/.test(c.toks[i - 1]?.t ?? "") || (c.toks[i - 1]?.t !== "]" && !isDot(c, i - 2))) continue;
      let at = back(c, i);
      while (at > 0 && (isDot(c, at) || isDot(c, at - 1) || c.toks[at]!.t === "[")) at = back(c, at);
      const name = c.toks[at];
      if (!name || name.k !== "word" || /^(?:module|exports|window|document|location|process|this|self)$/.test(name.t)) continue;
      const l = lookup(c, name.t, at);
      moved = l.is === "none" || l.is === "many" || (l.is === "one" && (l.g.how === "import" || c.up[l.g.at] === -1));
    }
  }
  grounds.set(x, moved);
  return moved;
}
/** The names a file takes from others. */
const takenFrom = (x: Change, c: Code): string[] => namesAt(c, { from: 0, to: c.toks.length }).flatMap((g) => { const f = g.how === "import" ? fileOf(x, c.path, g.from ?? "", c.lang) : ""; return f ? [f] : []; });
/** Whether something changed in this file, or in one it stands on, however far away. */
export function standsOnChanged(x: Sides, path: string, seen = new Set<string>()): boolean {
  if (seen.has(path)) return false;
  seen.add(path);
  if (x.changed.has(path) && !isTestPath(path)) return true;
  const c = x.now.get(path);
  return !!c && takenFrom(x, c).some((p) => standsOnChanged(x, p, seen));
}
const placeOf = (path: string): string => path.replace(/\.\w+$/, "").replace(/\/(?:index|__init__)$/, "");
/** Whether a name in a piece comes from a file that is not what it was, or whose place nobody knows. */
function sourceMoved(x: Sides, c: Code, s: Span): boolean {
  const seen = new Set<string>();
  for (let i = s.from; i < s.to; i += 1) {
    const t = c.toks[i]!;
    if (t.k !== "word" || seen.has(t.t)) continue;
    seen.add(t.t);
    const l = lookup(c, t.t, i);
    if (l.is !== "one" || l.g.how !== "import") continue;
    const file = fileOf(x, c.path, l.g.from ?? "", c.lang);
    if (file && (standsOnChanged(x, file, new Set([c.path])) || [...x.changed.keys()].some((p) => placeOf(p) === placeOf(file)))) return true;
    // A new file of the name of a library stands in front of it.
    if (file === "" && c.lang === "py" && [...x.changed.keys()].some((p) => baseName(p) === `${(l.g.from ?? "").split(".")[0]}.py`)) return true;
  }
  return false;
}
/** What a piece gives to the rest of its file: the last word of its head. */
const nameOf = (c: Code, s: Span): string => { let i = s.from; let name = ""; while (i < s.to && c.toks[i]!.t !== "=" && c.toks[i]!.t !== "(" && c.toks[i]!.t !== "{") { if (c.toks[i]!.t === "@") i = on(c, i + 1); else if (c.toks[i]!.k === "word") name = c.toks[i]!.t; i = on(c, i); } return name; };

// ----------------------------------------------------------------- the change

export function editOf(x: Sides, path: string, wasLine: number): Edit | null {
  const [c0, c1] = [x.old.get(path), x.now.get(path)];
  const at = c0 ? tokenOn(c0, wasLine) : null;
  if (!c0 || !c1 || at === null || groundMoved(x)) return null;
  const own = statementAt(c0, at);
  const stmt = { from: own.from, to: endOf(c0, own.from, true) };
  // A script in PHP is one piece from its first line to its last.
  const [p0, p1] = [piecesOf(c0), piecesOf(c1)];
  const mine = p0.find((s) => s.from <= stmt.from && stmt.to <= s.to);
  if (!mine) return null;
  if (c0.lang === "php" && !hasFn(c0, mine)) return { c0, c1, from: { from: 0, to: c0.toks.length }, to: { from: 0, to: c1.toks.length }, stmt };

  // What is the same on both sides goes out in pairs; what is left was changed, is new, or is gone.
  const left = new Map<string, Span[]>();
  for (const s of p1) { const k = keyOf(c1, s); left.set(k, [...(left.get(k) ?? []), s]); }
  const olds = p0.filter((s) => { const l = left.get(keyOf(c0, s)); return !l?.length || (l.shift(), false); });
  if (!olds.includes(mine)) return null;
  const news = [...left.values()].flat().sort((a, b) => a.from - b.from);
  let to: Span | null = null;
  for (const s of olds) {
    if (isImport(c0, s)) continue;
    const like = news.filter((n) => headOf(c1, n) === headOf(c0, s));
    if (like.length > 1) return null;
    if (like[0]) news.splice(news.indexOf(like[0]), 1);
    if (s === mine) to = like[0] ?? null;
    // Another function of the file may be put right as well, or go. Anything else may have a word in this one.
    else if (!hasFn(c0, s) || (like[0] && !hasFn(c1, like[0]))) return null;
    // But no one the rest of the file asks for by its name.
    else {
      const name = nameOf(c0, s);
      const own = like[0];
      if (name && !/^(?:get|post|put|patch|delete|all|route)$/.test(name) && c1.toks.some((t, i) => t.k === "word" && t.t === name && !(own && i >= own.from && i < own.to))) return null;
    }
  }
  for (const s of news) {
    if (LIST.test(textOf(c1, s)) && c1.lang === "js") { if (namesAt(c1, s).some((g) => namesAt(c0, { from: 0, to: c0.toks.length }).some((o) => o.name === g.name))) return null; continue; }
    if (!isImport(c1, s)) return null;
    for (const g of namesAt(c1, s)) {
      const file = fileOf(x, path, g.from ?? "", c1.lang);
      // A file of the project may be taken in when it was there, and is what it was.
      if (file === null || (file && (x.changed.has(file) || !x.was.has(file)))) return null;
      // The name of something that was here already is that same thing.
      if (namesAt(c0, { from: 0, to: c0.toks.length }).some((o) => o.name === g.name && (o.from !== g.from || (o.orig ?? "") !== (g.orig ?? "")))) return null;
    }
    if (!namesAt(c1, s).length && c1.lang !== "go" && c1.lang !== "php") return null;
  }
  return to && sourceMoved(x, c1, to) ? null : { c0, c1, from: mine, to, stmt };
}

/** Statements of one block, one after the other; null when the range is not made of whole ones. */
function statementsIn(c: Code, s: Span): Span[] | null {
  const out: Span[] = [];
  for (let i = s.from; i < s.to;) {
    if (c.toks[i]!.t === ";" && c.toks[i]!.k === "op") { i += 1; continue; }
    if (!parts(c, i)) return null;
    let j = on(c, i);
    while (j < c.toks.length && c.toks[j]!.k !== "close" && !parts(c, j) && c.toks[j]!.t !== ";") j = on(c, j);
    if (j > s.to) return null;
    out.push({ from: i, to: j });
    i = j;
  }
  return out;
}
/** The statements of the block a token stands in. */
export const blockAt = (c: Code, i: number): Span[] => { const o = blockOf(c, i); return statementsIn(c, { from: o + 1, to: o < 0 ? c.toks.length : c.pair[o]! }) ?? []; };

/** What stands in the place of the finding's statement. null: something else was changed as well. */
export function replaced(e: Edit): Span[] | null {
  if (!e.to) return null;
  const [a, b] = [wordsIn(e.c0, e.from), wordsIn(e.c1, e.to)];
  const head = a.findIndex((i) => i >= e.stmt.from);
  const tail = a.length - a.filter((i) => i < e.stmt.to).length;
  if (head < 0 || b.length < head + tail) return null;
  for (let k = 0; k < head; k += 1) if (!same(e.c0, a[k]!, e.c1, b[k]!)) return null;
  for (let k = 1; k <= tail; k += 1) if (!same(e.c0, a[a.length - k]!, e.c1, b[b.length - k]!)) return null;
  const mid = b.slice(head, b.length - tail);
  return mid.length ? statementsIn(e.c1, { from: mid[0]!, to: mid.at(-1)! + 1 }) : [];
}

/** Every way to see `long` as `short` with one range put in: the same words may start and end it. */
function putIn(cs: Code, short: Span, cl: Code, long: Span): Span[] {
  const [a, b] = [wordsIn(cs, short), wordsIn(cl, long)];
  const n = b.length - a.length;
  if (n <= 0) return [];
  let head = 0;
  while (head < a.length && same(cs, a[head]!, cl, b[head]!)) head += 1;
  let tail = 0;
  while (tail < a.length && same(cs, a[a.length - 1 - tail]!, cl, b[b.length - 1 - tail]!)) tail += 1;
  const out: Span[] = [];
  for (let k = a.length - tail; k <= head && out.length < 200; k += 1) out.push({ from: b[k]!, to: b[k + n - 1]! + 1 });
  return out;
}
export const inserted = (e: Edit): Span[] => (e.to ? putIn(e.c0, e.from, e.c1, e.to) : []);
/** Where the finding's own statement starts now, when this is all that was put in. */
export function stillAt(e: Edit, put: Span): number {
  const n = wordsIn(e.c0, { from: e.from.from, to: e.stmt.from }).length;
  const words = wordsIn(e.c1, e.to!);
  const [head, more] = [words.filter((i) => i < put.from).length, wordsIn(e.c1, put).length];
  return words[head > n ? n : n + more]!;
}

// ------------------------------------------------------------------- the texts

/** A text put together from pieces: what is written out, and the values between. null: it is made in another way. */
export function piecesOfText(c: Code, s: Span): Array<string | Span> | null {
  const out: Array<string | Span> = [];
  for (const p of cut(c, s.from, s.to, c.lang === "php" ? ["."] : ["+"])) {
    if (p.to <= p.from) return null;
    const t = c.toks[p.from]!;
    if (t.k === "str" && p.to - p.from === 1) { out.push(t.t); continue; }
    if (t.t === "`" && c.pair[p.from] === p.to - 1) {
      for (let j = p.from + 1; j < p.to - 1; j = on(c, j)) {
        if (c.toks[j]!.k === "str") out.push(c.toks[j]!.t); else if (c.toks[j]!.k === "open") out.push({ from: j + 1, to: c.pair[j]! }); else return null;
      }
      continue;
    }
    out.push(p);
  }
  return out;
}
