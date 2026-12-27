/**
 * WHERE A NAME COMES FROM (docs/code-safety.md, "Closed takes proof"): who gave it its value, seen from one place. Exactly one statement, a parameter, an import, or nobody
 * can say. A name with two values is unknown, and nothing is proved with it. Pure.
 */
import { back, cut, endOf, fnOf, listOf, on, parts, said, unwrapped, type Code, type Span } from "./shape.js";

export interface Given {
  how: "set" | "param" | "import" | "fn" | "loop";
  /** The token of the name. */
  at: number;
  /** "set": what it was given. */
  rhs?: Span;
  /** Taken out of what it was given: the names on the way ("data.user"). */
  prop?: string;
  /** "import": the module, and the name it has there ("" for all of it). */
  from?: string; orig?: string;
}
interface Book { given: Map<string, Given[]> }
const books = new WeakMap<Code, Book>();

const ASSIGN = new Set(["=", ":=", "+=", "-=", "*=", "/=", "||=", "&&=", "??=", ".=", "%="]);
const isWord = (c: Code, i: number, ...w: string[]): boolean => c.toks[i]?.k === "word" && (!w.length || w.includes(c.toks[i]!.t));
const DOTS = new Set([".", "?.", "->", "?->", "::"]);
export const isDot = (c: Code, i: number): boolean => c.toks[i]?.k === "op" && DOTS.has(c.toks[i]!.t) && !(c.lang === "php" && c.toks[i]!.t === ".");

function bookOf(c: Code): Book {
  const had = books.get(c);
  if (had) return had;
  const b: Book = { given: new Map() };
  books.set(c, b);
  const add = (at: number, g: Omit<Given, "at">): void => { const name = c.toks[at]!.t; const own = b.given.get(name) ?? []; own.push({ at, ...g }); b.given.set(name, own); };
  /** Every name of a pattern (`{ a, b: c }`, `[a, b]`, `(a, b)`), with the way to it. */
  const pattern = (open: number, rhs: Span | undefined, way: string, deep = 0): void => {
    if (deep > 4) return;
    for (const s of listOf(c, open)) {
      const colon = cut(c, s.from, s.to, [":"]);
      const at = colon.length > 1 ? colon[1]!.from : s.from;
      const key = `${way}${way ? "." : ""}${c.toks[s.from]!.t}`;
      if (c.toks[at]?.k === "open") { pattern(at, rhs, key, deep + 1); continue; }
      // One with a value of its own for when there is none, or the rest of it all, is two things at once.
      const plain = c.toks[at]?.k === "word" && at + 1 === s.to;
      const word = [at, at + 1].find((i) => c.toks[i]?.k === "word");
      if (word !== undefined) add(word, plain && rhs && c.toks[open]!.t === "{" ? { how: "set", rhs, prop: key } : { how: "loop" });
    }
  };

  // Each level's own place: where what stands before a `=` starts, and where what comes after it ends. Looked for once, for `a=a=a=` may go on for a whole file.
  const starts = new Map<number, number>();
  const ends = new Map<number, { end: number; comma: number }>();
  const after = (i: number, own: number): { end: number; comma: number } => {
    const had = ends.get(own);
    if (had && i < had.end && i < had.comma) return had;
    const end = had && i < had.end ? had.end : c.toks[own]?.k === "open" && c.kind.get(own) === undefined ? c.pair[own]! : endOf(c, i + 1 < c.toks.length ? i + 1 : i, true);
    let comma = i + 1;
    while (comma < end && c.toks[comma]!.t !== ",") comma = on(c, comma);
    const got = { end, comma: Math.min(comma, end) };
    ends.set(own, got);
    return got;
  };

  c.toks.forEach((t, i) => {
    if (t.t === "," ) starts.set(c.up[i]!, i + 1); else if (parts(c, i)) starts.set(c.up[i]!, i);
    if (t.k === "op" && ASSIGN.has(t.t)) {
      const own = c.up[i]!;
      const inCall = own >= 0 && c.toks[own]!.t === "(";
      if (inCall && c.lang === "py") return;
      const { end, comma: stop } = after(i, own);
      const rhs = { from: i + 1, to: end };
      const comma = { from: i + 1, to: stop };
      const p = i - 1;
      const begin = Math.max(own + 1, starts.get(own) ?? own + 1);
      // What stands after this one is given to nothing that stood before it.
      starts.set(own, i + 1);
      if (p < 0) return;
      if (c.toks[p]!.k === "close" && t.t === "=" && (isWord(c, c.pair[p]! - 1, "const", "let", "var"))) { pattern(c.pair[p]!, comma, ""); return; }
      if (c.toks[p]!.k === "close" && c.toks[p]!.t !== ">") {
        // `a[0] = x`, `[a, b] = x`
        const o = c.pair[p]!;
        if (!isWord(c, o - 1) || isWord(c, o - 1, "return")) pattern(o, undefined, "");
        return;
      }
      const from = begin;
      const head = isWord(c, from, "export") ? from + 1 : from;
      const at = isWord(c, head, "const", "let", "var", "static", "readonly") ? head + 1 : from;
      if (isWord(c, at) && (at === p || (c.lang === "js" && c.toks[at + 1]?.t === ":") || (c.lang === "py" && c.toks[at + 1]?.t === ":") || (c.lang === "go" && head !== at))) {
        // Go's and Python's `a, err = f()`: the first name has the value.
        const more = c.toks[at - 1]?.t === "," && (c.lang === "go" || c.lang === "py");
        if (more) { add(at, { how: "loop" }); let j = at - 1; while (c.toks[j]?.t === "," && isWord(c, j - 1)) { const firstOf = c.toks[j - 2]?.t !== ","; add(j - 1, firstOf && c.lang === "go" ? { how: "set", rhs } : { how: "loop" }); j -= 2; } }
        else add(at, t.t === "=" || t.t === ":=" ? { how: "set", rhs: comma } : { how: "loop" });
      }
      return;
    }
    if (t.k === "op" && (t.t === "++" || t.t === "--")) { const w = [i - 1, i + 1].find((j) => isWord(c, j)); if (w !== undefined) add(w, { how: "loop" }); return; }
    if (t.t === "=>" && t.k === "op") {
      if (isWord(c, i - 1)) add(i - 1, { how: "loop" });
      else if (c.toks[i - 1]?.t === ")") for (let j = c.pair[i - 1]! + 1; j < i - 1; j += 1) if (isWord(c, j)) add(j, { how: "loop" });
      return;
    }
    if (t.k !== "word") return;
    if ((t.t === "of" || t.t === "in") && isWord(c, i - 1) && /^(?:const|let|var|for|,)$/.test(c.toks[i - 2]?.t ?? "")) { add(i - 1, { how: "loop" }); return; }
    if (t.t === "as" && c.lang === "php" && isWord(c, i + 1)) { add(i + 1, { how: "loop" }); return; }
    if (/^(?:function|def|func|class)$/.test(t.t) && !isDot(c, i - 1)) {
      const at = c.toks[i + 1]?.t === "*" ? i + 2 : c.lang === "go" && c.toks[i + 1]?.t === "(" ? on(c, i + 1) : i + 1;
      if (isWord(c, at)) add(at, { how: "fn" });
      return;
    }
    if ((t.t === "import" || t.t === "from") && parts(c, i)) imports(c, i, add);
    if (t.t === "require" && c.lang === "js" && c.toks[i + 1]?.t === "(" && c.toks[i + 2]?.k === "str" && c.toks[i - 1]?.t === "=") {
      const from = c.toks[i + 2]!.t;
      const p = i - 2;
      if (c.toks[i + 4] && isDot(c, i + 4)) return;
      if (isWord(c, p)) add(p, { how: "import", from, orig: "" });
      else if (c.toks[p]?.t === "}") for (const s of listOf(c, c.pair[p]!)) { const at = c.toks[s.from + 1]?.t === ":" ? s.from + 2 : s.from; if (isWord(c, at)) add(at, { how: "import", from, orig: c.toks[s.from]!.t }); }
    }
  });
  // What an import by `require` gave was noted as set as well: one of the two is enough.
  for (const [name, list] of b.given) {
    const brought = new Set(list.filter((g) => g.how === "import").map((g) => g.at));
    if (brought.size) b.given.set(name, list.filter((g) => g.how !== "set" || !brought.has(g.at)));
  }
  return b;
}

function imports(c: Code, i: number, add: (at: number, g: Omit<Given, "at">) => void): void {
  const end = endOf(c, i, true);
  if (c.lang === "js") {
    let last = end - 1;
    while (last > i && c.toks[last]!.k !== "str") last -= 1;
    const from = c.toks[last]?.k === "str" ? c.toks[last]!.t : "";
    for (let j = i + 1; j < last; j += 1) {
      const t = c.toks[j]!;
      if (t.t === "from" || t.t === "type" || t.k !== "word") continue;
      if (c.toks[j + 1]?.t === "as") continue;
      if (t.t === "as") { if (isWord(c, j + 1)) add(j + 1, { how: "import", from, orig: c.toks[j - 1]!.t === "*" ? "" : c.toks[j - 1]!.t }); j += 1; continue; }
      const inBraces = c.up[j] !== c.up[i];
      add(j, { how: "import", from, orig: inBraces ? t.t : "" });
    }
    return;
  }
  if (c.lang !== "py") return;
  const mid = cut(c, i, end, ["import"]);
  const from = c.toks[i]!.t === "from" ? said(c, i + 1, mid[0]!.to) : "";
  const names = mid[1] ?? mid[0]!;
  const inner = unwrapped(c, { from: c.toks[i]!.t === "from" ? names.from : i + 1, to: end });
  for (const s of cut(c, inner.from, inner.to, [","])) {
    if (!isWord(c, s.from)) continue;
    const as = cut(c, s.from, s.to, ["as"]);
    const orig = said(c, as[0]!.from, as[0]!.to);
    const at = as[1] ? as[1].from : s.from;
    if (isWord(c, at)) add(at, from ? { how: "import", from, orig } : { how: "import", from: orig, orig: "" });
  }
}

/** The words between the brackets of a function's own parameters, or null. */
function paramsOf(c: Code, fn: number): Span | null {
  let j = fn - 1;
  const own = c.up[fn]!;
  for (let k = 0; j > own && k < 60; k += 1) {
    if (c.toks[j]!.t === ")" && c.toks[j]!.k === "close") {
      const o = c.pair[j]!;
      // Go writes what comes back after the parameters; PHP what a closure takes along.
      if (c.lang === "go" && c.toks[o - 1]?.t === ")") { j = o - 1; continue; }
      if (isWord(c, o - 1, "use")) { j = o - 2; continue; }
      return { from: o + 1, to: j };
    }
    if (c.toks[j]!.t === "=>" && isWord(c, j - 1)) return { from: j - 1, to: j };
    j = back(c, j);
  }
  return null;
}

export type Found = { is: "one"; g: Given } | { is: "param"; fn: number; at: number } | { is: "many" } | { is: "none" };

/** What was found before, by the function it was looked for from and the name: a file may give one name ten thousand times, and ask for it as often. */
const known = new WeakMap<Code, { found: Map<string, Found>; given: Map<string, Map<number, Given[]>> }>();

/** Who gave a name its value, seen from here: the nearest function that knows it, then the file. */
export function lookup(c: Code, name: string, at: number): Found {
  const near = fnOf(c, at);
  let k = known.get(c);
  if (!k) known.set(c, (k = { found: new Map(), given: new Map() }));
  const had = k.found.get(`${near} ${name}`);
  if (had) return had;
  let byFn = k.given.get(name);
  if (!byFn) {
    k.given.set(name, (byFn = new Map()));
    for (const g of bookOf(c).given.get(name) ?? []) { const fn = fnOf(c, g.at); const own = byFn.get(fn); if (own) own.push(g); else byFn.set(fn, [g]); }
  }
  const got = seek(c, name, near, byFn);
  k.found.set(`${near} ${name}`, got);
  return got;
}
function seek(c: Code, name: string, near: number, byFn: ReadonlyMap<number, Given[]>): Found {
  const spans: Span[] = [];
  for (let fn = near; fn >= 0; fn = fnOf(c, fn)) { const p = paramsOf(c, fn); if (p) spans.push(p); }
  // A name noted for an arrow function whose own block holds the place we look from: there it is found as a parameter.
  const isParam = (g: Given): boolean => g.how === "loop" && spans.some((p) => p.from <= g.at && g.at < p.to);
  for (let fn = near; ; fn = fnOf(c, fn)) {
    const own = (byFn.get(fn) ?? []).filter((g) => !isParam(g));
    const p = fn >= 0 ? paramsOf(c, fn) : null;
    const param = p ? [...range(p)].find((j) => c.toks[j]!.k === "word" && c.toks[j]!.t === name && !isDot(c, j - 1)) : undefined;
    if (param !== undefined) return own.length ? { is: "many" } : { is: "param", fn, at: param };
    if (own.length > 1) return { is: "many" };
    if (own.length) return { is: "one", g: own[0]! };
    if (fn < 0) return { is: "none" };
  }
}
function* range(s: Span): Generator<number> { for (let j = s.from; j < s.to; j += 1) yield j; }

/** The names a range gives, with where each comes from. */
export const namesAt = (c: Code, s: Span): Array<Given & { name: string }> => [...bookOf(c).given].flatMap(([name, l]) => l.filter((g) => g.at >= s.from && g.at < s.to).map((g) => ({ name, ...g })));
