/**
 * WHERE A NAME COMES FROM (docs/code-safety.md, "Closed takes proof"): what the re-check has to know of a value before it believes a line about it.
 *
 *   lookup    who gave this name its value, seen from one place: exactly one statement, a parameter, an import, or nobody can say
 *   keyOf     a value by one name, whatever it was called on the way: `const n = req.query.name; f(n)` asks about "req.query.name"
 *   who       who is signed in, and never what a request says about itself: `req.user.id`, a session a known call gave, a parameter a framework fills
 *   isOurs    a value that is written out in the code, or comes from the settings
 *
 * A name with two values, or one nobody can follow, is unknown, and nothing is proved with it. Pure.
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
interface Book { given: Map<string, Given[]>; sets: Array<{ key: string; at: number }> }
const books = new WeakMap<Code, Book>();

const ASSIGN = new Set(["=", ":=", "+=", "-=", "*=", "/=", "||=", "&&=", "??=", ".=", "%="]);
const isWord = (c: Code, i: number, ...w: string[]): boolean => c.toks[i]?.k === "word" && (!w.length || w.includes(c.toks[i]!.t));
const DOTS = new Set([".", "?.", "->", "?->", "::"]);
export const isDot = (c: Code, i: number): boolean => c.toks[i]?.k === "op" && DOTS.has(c.toks[i]!.t) && !(c.lang === "php" && c.toks[i]!.t === ".");

function bookOf(c: Code): Book {
  const had = books.get(c);
  if (had) return had;
  const b: Book = { given: new Map(), sets: [] };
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
        if (isWord(c, o - 1) && !isWord(c, o - 1, "return")) b.sets.push({ key: said(c, begin, i), at: i }); else pattern(o, undefined, "");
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
        return;
      }
      b.sets.push({ key: said(c, at, i), at: i });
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
export function paramsOf(c: Code, fn: number): Span | null {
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

/** Whether anything between two places gives this value, or something it hangs on, another one. */
export function changedBetween(c: Code, key: string, from: number, to: number): boolean {
  const b = bookOf(c);
  const plain = (k: string): string => k.replace(/\?\.|->|::/g, ".").replace(/!/g, "");
  if (b.sets.some((s) => s.at > from && s.at < to && (plain(s.key) === key || key.startsWith(`${plain(s.key)}.`) || key.startsWith(`${plain(s.key)}[`)))) return true;
  const root = key.split(/[.[(]/)[0]!;
  return (b.given.get(root) ?? []).some((g) => g.at > from && g.at < to);
}
/** Whether a line of these gives `x.user` or the like a value of its own. */
export const setsWho = (c: Code, lines: ReadonlySet<number>): boolean => bookOf(c).sets.some((s) => lines.has(c.toks[s.at]!.line) && /\.(?:user|session|auth|userId|user_id|currentUser)$/.test(s.key));

// -------------------------------------------------------------- the ways

export interface Seg { name: string; maybe: boolean; /** The brackets of a call. */ call?: number }
export interface Path { root: string; at: number; segs: Seg[]; to: number }

/** `a.b?.c(d)["e"]` from its first word, up to `end` at the most. null: it does not start with a name. */
export function pathAt(c: Code, i: number, end = Infinity): Path | null {
  if (c.toks[i]?.k !== "word") return null;
  const p: Path = { root: c.toks[i]!.t, at: i, segs: [], to: i + 1 };
  for (;;) {
    const j = p.to;
    const t = c.toks[j];
    if (!t || j >= end) return p;
    if (isDot(c, j) && isWord(c, j + 1)) { p.segs.push({ name: c.toks[j + 1]!.t, maybe: t.t.startsWith("?") }); p.to = j + 2; continue; }
    if (t.t === "!" && t.k === "op" && c.lang === "js" && (isDot(c, j + 1) || [")", ",", "}", ";", "]"].includes(c.toks[j + 1]?.t ?? ";"))) { p.to = j + 1; continue; }
    const open = t.t === "?." && c.toks[j + 1]?.k === "open" ? j + 1 : j;
    if (c.toks[open]!.t === "(" && c.toks[open]!.k === "open" && !(c.toks[open]!.lead && c.lang === "go")) {
      const last = p.segs.at(-1);
      if (last && last.call === undefined) last.call = open; else p.segs.push({ name: "", maybe: false, call: open });
      p.to = c.pair[open]! + 1;
      continue;
    }
    // Go: `x.(string)` is x.
    if (c.lang === "go" && t.t === "." && c.toks[j + 1]?.t === "(") { p.to = c.pair[j + 1]! + 1; continue; }
    if (c.toks[open]!.t === "[" && c.toks[open]!.k === "open" && c.pair[open] === open + 2 && c.toks[open + 1]!.k === "str") { p.segs.push({ name: c.toks[open + 1]!.t, maybe: open !== j }); p.to = open + 3; continue; }
    return p;
  }
}
const REQ = new Set(["req", "request", "ctx", "context", "event", "c", "r", "$request", "self", "this"]);
const keyText = (c: Code, p: Path): string => [REQ.has(p.root) ? "req" : p.root, ...p.segs.map((s) => (s.call === undefined ? s.name : `${s.name}(${said(c, s.call + 1, c.pair[s.call]!)})`))].join(".");
/** What came with a request. */
export const OUTSIDE = /^(?:req\.(?:raw\.|request\.)?(?:body|query|params|form|args|json|data|values|headers|header|cookies|files|input|get|param|url|nextUrl|originalUrl|path|GET|POST|FILES|META|COOKIES|query_params|path_params|get_json|FormValue|PostFormValue|PathValue|URL|Query|Param|PostForm|all|formData|text|event)\b|\$_(?:GET|POST|REQUEST|COOKIE|FILES|SERVER)\b|(?:params|searchParams|formData|body|query|headers|cookies)\b)/;
export const isOutside = (key: string): boolean => OUTSIDE.test(key);

/** Wrappers that do not change whose value it is, or what it holds. `parseInt` and `trim` are none: a check of the start of a value, or of its middle, says nothing of the rest. */
const SAME = new Set(["String", "Number", "int", "str", "BigInt", "ObjectId", "strval"]);
const SAME_AFTER = new Set(["toString", "valueOf"]);

/** A range without `await`, brackets, `as X`, and wrappers that only change its type. */
export function bare(c: Code, s: Span): Span {
  let r = unwrapped(c, s);
  for (let k = 0; k < 8; k += 1) {
    const was = r;
    if (isWord(c, r.from, "await", "new")) r = { from: r.from + 1, to: r.to };
    const as = c.lang === "js" ? cut(c, r.from, r.to, ["as"]) : [r];
    if (as.length > 1) r = as[0]!;
    if (c.toks[r.to - 1]?.t === "!" && r.to - r.from > 1) r = { from: r.from, to: r.to - 1 };
    if (isWord(c, r.from) && SAME.has(c.toks[r.from]!.t) && c.toks[r.from + 1]?.t === "(" && c.pair[r.from + 1] === r.to - 1) { const a = listOf(c, r.from + 1); if (a.length === 1 || (a.length === 2 && c.toks[a[1]!.from]!.k === "num")) r = a[0]!; }
    if (c.toks[r.to - 1]?.t === ")" && c.pair[r.to - 1] === r.to - 2 && isWord(c, r.to - 3) && SAME_AFTER.has(c.toks[r.to - 3]!.t) && isDot(c, r.to - 4) && r.to - 4 > r.from) r = { from: r.from, to: r.to - 4 };
    r = unwrapped(c, r);
    if (r.from === was.from && r.to === was.to) break;
  }
  return r;
}

/** A helper's parameters stand for what it was called with: a frame is a file and what its names mean there. */
export interface Frame { c: Code; bind?: ReadonlyMap<string, { s: Span; in: Frame }> }

/** One name for a value, whatever it was called on the way. null: it is no plain value, or nobody can follow it. */
export function keyOf(f: Frame, s: Span, deep = 0): string | null {
  const c = f.c;
  const r = bare(c, s);
  const p = pathAt(c, r.from, r.to);
  if (!p || p.to !== r.to || deep > 5) return null;
  const rest = (from: string): string => [from, ...p.segs.map((x) => (x.call === undefined ? x.name : `${x.name}(${said(c, x.call + 1, c.pair[x.call]!)})`))].join(".");
  const b = f.bind?.get(p.root);
  if (b) { const k = keyOf(b.in, b.s, deep + 1); return k === null ? null : rest(k); }
  const l = lookup(c, p.root, r.from);
  if (l.is === "many") return null;
  if (l.is === "one" && l.g.how === "set" && !(p.segs[0]?.call !== undefined && p.segs[0]!.name === "")) {
    const k = keyOf(f, l.g.rhs!, deep + 1);
    const own = k === null ? `${p.root}@${l.g.at}` : l.g.prop ? `${k}.${l.g.prop}` : k;
    return rest(own);
  }
  if (l.is === "one" && l.g.how === "loop") return null;
  return keyText(c, p);
}

/** Whether a value is written out in the code or comes from the settings: nobody outside has a word in it. */
export function isOurs(f: Frame, s: Span, deep = 0): boolean {
  const c = f.c;
  const r = unwrapped(c, s);
  if (r.to <= r.from || deep > 4) return false;
  for (let j = r.from; j < r.to; j += 1) {
    const t = c.toks[j]!;
    if (t.k === "str" || t.k === "num" || t.k === "open" || t.k === "close" || t.k === "re") continue;
    if (t.k === "op") { if (["+", ".", ",", ":", "*", "/", "-", "||", "??"].includes(t.t)) continue; return false; }
    if (/^(?:true|false|null|undefined|None|True|False|nil|new)$/.test(t.t)) continue;
    // A key of an object that is written out.
    if (c.toks[j + 1]?.t === ":" && ["{", ","].includes(c.toks[j - 1]?.t ?? "")) continue;
    const p = pathAt(c, j)!;
    const text = keyText(c, p);
    if (/^(?:process\.env\.\w+|import\.meta\.(?:dirname|url)|__dirname|__file__|__DIR__|os\.sep|path\.sep|process\.cwd\(\)|os\.environ\.\w+|settings\.[A-Z_]+|os\.PathSeparator)$/.test(text)) { j = p.to - 1; continue; }
    if (/^(?:(?:path\.)?(?:join|resolve)|os\.path\.(?:join|abspath|dirname)|filepath\.Join|Path)\(/.test(text) || /^(?:path|filepath|os)\.(?:path\.)?(?:join|resolve|Join|abspath|dirname)\(/.test(text) || /^(?:Set|Array\.from)$/.test(p.root) || p.root === "Set") {
      const call = p.segs.find((x) => x.call !== undefined)?.call;
      if (call !== undefined && c.pair[call] === p.to - 1 && listOf(c, call).every((a) => isOurs(f, a, deep + 1))) { j = p.to - 1; continue; }
      return false;
    }
    if (p.segs.some((x) => x.call !== undefined) || f.bind?.has(p.root)) return false;
    const l = lookup(c, p.root, j);
    if (l.is === "one" && l.g.how === "set" && !l.g.prop && isOurs(f, l.g.rhs!, deep + 1)) { j = p.to - 1; continue; }
    return false;
  }
  return true;
}

// ------------------------------------------------------- who is signed in

/** `sure`: when nobody is signed in this stops by itself, and is never just empty. */
export interface Who { is: "req" | "sess" | "user" | "id" | "role" | "flag"; sure: boolean }
const USER = /^(?:user|currentUser|current_user|viewer|User)$/;
const ID = /^(?:id|_id|ID|uid|sub|pk|UID|(?:user|account|tenant|org|organi[sz]ation|team|workspace|company|customer|member|profile)(?:_?id))$/i;
const LOOSE_ID = /^(?:user_?id|uid|sub|account_?id|tenant_?id|org_?id|organization_?id|team_?id|workspace_?id)$/i;
const ROLE = /^(?:role|roles|is_?admin|admin|is_?staff|is_?superuser)$/i;
const GIVES_SESSION = /^(?:getServerSession|unstable_getServerSession|auth|getAuth|getSession|verifySession|validateSession|requireSession|currentSession)$/;
const GIVES_USER = /^(?:getUser|getCurrentUser|currentUser|requireUser|get_current_user|current_user|getAuthUser|getSessionUser|UserFrom(?:Context|Request)?|CurrentUser)$/;
const GIVES_ID = /^(?:getUserId|getCurrentUserId|requireUserId|currentUserId|UserID(?:From(?:Context|Request)?)?)$/;
/** What such a call may be handed: the request as a whole, the settings of the sign-in, nothing. */
const HANDED = /^(?:|req|request|res|ctx|context|c|r|event|authOptions|headers\(\)|cookies\(\)|r\.Context\(\)|c\.Request|\{req\}|\{req,res\}|req,res|req,res,authOptions|ctx\.req)$/;

const step = (w: Who, s: Seg, c: Code): Who | null => {
  const args = s.call === undefined ? null : said(c, s.call + 1, c.pair[s.call]!);
  const sure = w.sure && !s.maybe;
  if (args !== null && !HANDED.test(args) && !/^"(?:user_?id|uid|user)"$/i.test(args) && !(s.name === "Value" && !OUTSIDE.test(args))) return null;
  const n = s.name;
  if (w.is === "req") {
    if (USER.test(n)) return { is: "user", sure };
    if (/^(?:session|auth|locals|state)$/.test(n)) return { is: "sess", sure };
    if (args === null && LOOSE_ID.test(n)) return { is: "id", sure: false };
    if (n === "Context" || (n === "context" && args === null)) return { is: "req", sure };
    if ((n === "GetString" || n === "MustGet" || n === "Get") && args) return /user"$/i.test(args) ? { is: "user", sure: n === "MustGet" } : { is: "id", sure: false };
    if (n === "Value" && args) return /user/i.test(args) ? { is: /id/i.test(args) ? "id" : "user", sure: false } : null;
    return null;
  }
  if (w.is === "sess") {
    if (n === "get" && args) return { is: /id"$/i.test(args) || /uid"$/.test(args) ? "id" : "user", sure: false };
    if (USER.test(n)) return { is: "user", sure };
    if (n === "id" && args !== null) return { is: "id", sure: false };
    if (n === "check" && args === "") return { is: "flag", sure };
    // Python has no quiet nothing: a session without the name stops the request.
    if (LOOSE_ID.test(n)) return { is: "id", sure: c.lang === "py" };
    return n === "data" || n === "session" || n === "claims" ? { is: "sess", sure } : null;
  }
  if (w.is === "user") {
    if (ROLE.test(n) && args === null) return { is: "role", sure };
    if (/^(?:is_authenticated|isAuthenticated)$/.test(n)) return { is: "flag", sure };
    if (ID.test(n)) return { is: "id", sure };
    if (n === "data") return { is: "sess", sure };
    return USER.test(n) ? { is: "user", sure } : null;
  }
  return null;
};

/** Who is signed in, when that is what this range says. `written`: lines of this file the branch wrote; a helper made just now is not taken at its name. */
export function who(f: Frame, s: Span): Who | null { const w = whoOr(f, s); return w && w.is !== "req" ? w : null; }
/** The same, or the request itself, which is nobody. */
function whoOr(f: Frame, s: Span, deep = 0): Who | null {
  const c = f.c;
  const r = bare(c, s);
  const p = pathAt(c, r.from, r.to);
  if (!p || p.to !== r.to || deep > 5) return null;
  let segs = p.segs;
  let w: Who | null = null;
  const b = f.bind?.get(p.root);
  if (b) w = whoOr(b.in, b.s, deep + 1);
  else {
    const l = lookup(c, p.root, r.from);
    const called = segs[0]?.name === "" && segs[0].call !== undefined ? segs[0].call : null;
    const args = called === null ? null : said(c, called + 1, c.pair[called]!);
    if (l.is === "many") return null;
    if (called !== null && (l.is === "none" || (l.is === "one" && l.g.how === "import" && !/^\.{1,2}\/.*(?:body|query|params)/.test(l.g.from ?? "")))) {
      if (!HANDED.test(args!)) return null;
      w = GIVES_SESSION.test(p.root) ? { is: "sess", sure: false } : GIVES_USER.test(p.root) ? { is: "user", sure: false } : GIVES_ID.test(p.root) ? { is: "id", sure: false } : null;
      // What it gives may be nothing, and then a dot after it stops the request.
      if (w && w.is !== "id") w.sure = true;
      segs = segs.slice(1);
    } else if (called !== null) return null;
    else if (l.is === "one" && l.g.how === "set") {
      w = whoOr(f, l.g.rhs!, deep + 1);
      for (const n of l.g.prop?.split(".") ?? []) w = w && step(w, { name: n, maybe: false }, c);
      if (w && l.g.prop) w = { ...w, sure: w.is !== "id" };
    } else if (l.is === "one" && l.g.how === "import") {
      if (c.lang === "py" && l.g.from === "flask_login" && p.root === "current_user") w = { is: "user", sure: true };
      else if (c.lang === "py" && l.g.from === "flask" && (p.root === "session" || p.root === "g" || p.root === "request")) w = p.root === "session" ? { is: "sess", sure: true } : { is: p.root === "g" ? "sess" : "req", sure: true };
      else if (/^(?:supabase|auth|Auth|clerk|clerkClient)$/.test(p.root) || /^auth/.test(l.g.from ?? "")) { w = given(c, p); segs = w ? segs.slice(w.is === "sess" || w.is === "user" ? p.segs.findIndex((x) => x.call !== undefined) + 1 : 0) : segs; }
    } else if (l.is === "param") w = ofParam(c, l.at, p.root);
    else if (l.is === "none") {
      if (REQ.has(p.root)) w = { is: "req", sure: true };
      else if (c.lang === "php" && (p.root === "$_SESSION" || p.root === "Auth")) w = { is: "sess", sure: true };
      else if (c.lang === "go" || c.lang === "js") { w = given(c, p); if (w) segs = segs.slice(segs.findIndex((x) => x.call !== undefined) + 1); }
    }
    if (!w && l.is === "one" && l.g.how === "set" && /^(?:supabase|auth)$/.test(p.root)) { w = given(c, p); if (w) segs = segs.slice(segs.findIndex((x) => x.call !== undefined) + 1); }
  }
  for (const x of segs) { if (!w) return null; w = step(w, x, c); }
  return w;
}
/** `supabase.auth.getUser()`, `auth.UserFromContext(ctx)`: a call of the sign-in's own. */
function given(c: Code, p: Path): Who | null {
  const k = p.segs.findIndex((x) => x.call !== undefined);
  const s = p.segs[k];
  if (!s || !HANDED.test(said(c, s.call! + 1, c.pair[s.call!]!)) || (p.root !== "auth" && !p.segs.slice(0, k).some((x) => x.name === "auth"))) return null;
  return GIVES_SESSION.test(s.name) ? { is: "sess", sure: true } : GIVES_USER.test(s.name) ? { is: "user", sure: true } : GIVES_ID.test(s.name) ? { is: "id", sure: false } : null;
}
/** A parameter that a framework fills: the request, or the person a dependency or a decorator gives. */
function ofParam(c: Code, at: number, name: string): Who | null {
  if (REQ.has(name)) return { is: "req", sure: true };
  const open = c.up[at]!;
  const own = open >= 0 ? listOf(c, open).find((s) => s.from <= at && at < s.to) : undefined;
  if (!own) return null;
  const words = said(c, own.from, own.to);
  if (c.lang === "py" && /=(?:Depends|Security)\((?:get_|require_)?(?:current_|active_|auth\w*_)*user\w*\)$/.test(words)) return { is: "user", sure: true };
  if (c.lang === "js" && /^@(?:CurrentUser|User|GetUser|AuthUser)\(\)/.test(words)) return { is: "user", sure: true };
  return c.lang === "js" && /^@(?:Req|Request)\(\)/.test(words) ? { is: "req", sure: true } : null;
}
