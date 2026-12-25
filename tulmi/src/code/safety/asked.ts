/**
 * WHAT A CONDITION MAKES SURE OF (docs/code-safety.md, "Closed takes proof"): for stops.ts, which knows where it stands.
 *
 *   passes(cond)    what holds once it is true
 *   refuses(cond)   what holds for whoever is not stopped by it
 *
 * Each answer is a list of names: `owner:item` (the thing is the caller's), `signed`, `role`, `sender` (its seal was checked), and for a value `chars:`, `num:`, `list:`,
 * `host:` or `under:` with the value's name. A condition nobody here knows is an empty list, and proves nothing: `typeof name === "string"`, a word that may not be in it, a
 * pattern that is not tied to both ends, an address that starts right. An `and` in front of a refusal lets through whoever fails its other half, so that has to be known as well.
 *
 * Pure.
 */
import { bare, changedBetween, isDot, isOurs, isOutside, keyOf, lookup, pathAt, who, type Frame, type Given } from "./names.js";
import { cut, fnOf, listOf, on, said, unwrapped, type Code, type Span } from "./shape.js";

const OWNER = /^(?:(?:user|owner|author|creator|account|customer|member|tenant|org|organi[sz]ation|team|workspace|company|seller|buyer|client|profile|uploader|sender|recipient|assignee)(?:_?id)?|created_?by(?:_?id)?|owned_?by(?:_?id)?|uid)$/i;
/** Whether a column or a field says whose a thing is. */
export const isOwnerName = (n: string): boolean => OWNER.test(n);
const READS = /^(?:find|get|load|fetch|read|select|query|first|one|lookup|single|maybeSingle|scalar|retrieve)/i;

export interface Env { f: Frame; codes: ReadonlyMap<string, Code>; danger: { c: Code; words: ReadonlySet<string>; keys: ReadonlySet<string> } }

const word = (c: Code, i: number): string => (c.toks[i]?.k === "word" ? c.toks[i]!.t : "");
const isStr = (c: Code, s: Span): boolean => s.to - s.from === 1 && c.toks[s.from]!.k === "str";
const EQ = ["===", "==", "!==", "!="];

// --------------------------------------------------------- lists, patterns

/** What a name stands for, in this file or the one it is imported from. */
function meant(e: Pick<Env, "f" | "codes">, s: Span, deep = 0): { f: Frame; s: Span } | null {
  const c = e.f.c;
  const r = bare(c, s);
  if (r.to - r.from !== 1 || c.toks[r.from]!.k !== "word" || deep > 3) return { f: e.f, s: r };
  const name = c.toks[r.from]!.t;
  const b = e.f.bind?.get(name);
  if (b) return meant({ f: b.in, codes: e.codes }, b.s, deep + 1);
  const l = lookup(c, name, r.from);
  if (l.is !== "one") return null;
  if (l.g.how === "set" && !l.g.prop) return meant(e, l.g.rhs!, deep + 1);
  const from = l.g.how === "import" ? madeIn(e.codes, c, l.g) : null;
  return from?.g.how === "set" && from.g.rhs ? meant({ f: { c: from.c }, codes: e.codes }, from.g.rhs, deep + 1) : null;
}

/** The file and the place an import names, among the files at hand. */
export function madeIn(codes: Env["codes"], c: Code, g: Given): { c: Code; g: Given } | null {
  const from = g.from ?? "";
  if (!g.orig) return null;
  const parts_ = from.split(c.lang === "py" ? "." : "/").filter((x) => x && x !== "." && x !== "..");
  const stem = parts_.at(-1)?.replace(/\.[cm]?[jt]sx?$/, "");
  if (!stem || (c.lang === "js" && !/^[.@~]/.test(from))) return null;
  const own = [...codes.values()].filter((o) => o.lang === c.lang && (o.path.replace(/\.\w+$/, "").split("/").at(-1) === stem || (/\/(?:index|__init__)\.\w+$/.test(o.path) && o.path.split("/").at(-2) === stem)));
  const hits = own.flatMap((o) => { const l = lookup(o, g.orig!, -1); return l.is === "one" && l.g.how !== "import" ? [{ c: o, g: l.g }] : []; });
  return hits.length === 1 ? hits[0]! : null;
}

/** A list that is written out: words and numbers, and at least one. */
function isList(e: Pick<Env, "f" | "codes">, s: Span): boolean {
  const m = meant(e, s);
  if (!m) return false;
  const c = m.f.c;
  let r = unwrapped(c, m.s);
  if (/^(?:Set|set|frozenset|tuple|list)$/.test(word(c, r.from)) && c.toks[r.from + 1]?.t === "(" && c.pair[r.from + 1] === r.to - 1) r = { from: r.from + 2, to: r.to - 1 };
  if (c.toks[r.from]?.k === "open" && c.pair[r.from] === r.to - 1 && (c.lang !== "js" || c.toks[r.from]!.t === "[")) r = { from: r.from + 1, to: r.to - 1 };
  else if (r.from === m.s.from && r.to === m.s.to && !(c.lang === "py" && cut(c, r.from, r.to, [","]).length > 1)) return false;
  // Go: map[string]bool{"a": true}, []string{"a"}.
  const own = c.toks.slice(r.from, r.to);
  return own.some((t) => t.k === "str") && own.every((t) => t.k === "str" || t.k === "num" || t.t === "," || t.t === ":" || t.t === "true") && own.every((t) => t.k !== "str" || t.t.length > 0);
}
function isGoList(e: Pick<Env, "f" | "codes">, s: Span): boolean {
  const m = meant(e, s);
  if (!m) return false;
  const c = m.f.c;
  const open = m.s.to - 1 >= 0 && c.toks[m.s.to - 1]?.t === "}" ? c.pair[m.s.to - 1]! : -1;
  if (open < 0 || !/^(?:map\[string\](?:bool|struct\{\})|\[\]string)$/.test(said(c, m.s.from, open))) return false;
  const own = c.toks.slice(open + 1, m.s.to - 1);
  return own.some((t) => t.k === "str") && own.every((t) => t.k === "str" || t.t === "," || t.t === ":" || t.t === "true" || t.t === "{" || t.t === "}");
}

/** Whether a pattern lets through plain characters only, from the first to the last: letters, digits, `_`, `-` and `.`. */
function plainPattern(src: string, flags = ""): boolean {
  if (!/^i?u?$/.test(flags)) return false;
  const m = /^(?:\^|\\A)([\s\S]{1,200}?)(?:\$|\\z|\\Z)$/.exec(src);
  if (!m) return false;
  const quant = "(?:[+*]|\\{\\d{1,5}(?:,\\d{0,5})?\\})?";
  const one = `(?:\\\\w|\\\\d|[A-Za-z0-9_-]|\\\\[.-]|\\[(?:\\\\w|\\\\d|a-z|A-Z|0-9|a-f|A-F|\\\\-|\\\\\\.|\\\\_|[A-Za-z0-9_.](?!-)|-(?=\\])|(?<=\\[|w|d|z|Z|9)-(?!\\]))+\\])${quant}`;
  const word_ = `(?:${one})+`;
  return new RegExp(`^(?:${word_}|\\((?:\\?:)?[A-Za-z0-9_.-]+(?:\\|[A-Za-z0-9_.-]+)*\\))$`).test(m[1]!) && !/\\w-[A-Za-z0-9]|\\d-[A-Za-z0-9]/.test(m[1]!);
}
function isPattern(e: Pick<Env, "f" | "codes">, s: Span, whole = false): boolean {
  const m = meant(e, s);
  if (!m) return false;
  const c = m.f.c;
  let r = m.s;
  const p = pathAt(c, r.from, r.to);
  const call = p?.segs.at(-1)?.call;
  if (p && p.to === r.to && call !== undefined && /^(?:re\.compile|regexp\.MustCompile|RegExp)\(/.test(said(c, r.from, r.to))) { const a = listOf(c, call); if (a.length !== 1) return false; r = a[0]!; }
  if (r.to - r.from !== 1) return false;
  const t = c.toks[r.from]!;
  if (t.k === "re") { const x = /^\/([\s\S]*)\/([a-z]*)$/.exec(t.t)!; return plainPattern(x[1]!, x[2]); }
  if (t.k !== "str") return false;
  if (c.lang === "php") { const x = /^([/#~])([\s\S]*)\1([a-zA-Z]*)$/.exec(t.t); return !!x && plainPattern(x[2]!, x[3]!.replace("D", "")); }
  const text = c.lang === "js" ? t.t.replace(/\\\\/g, "\\") : t.t;
  return plainPattern(whole ? `^${text.replace(/^\^/, "").replace(/\$$/, "")}$` : text);
}

// ------------------------------------------------------------- the values

export interface Value { s: Span; key: string | null; /** The text in front of it and after it, when it is put into a text. */ }
const NOT_VALUES = new Set(["await", "new", "async", "return", "const", "let", "var", "true", "false", "null", "undefined", "None", "True", "False", "nil", "typeof", "yield", "echo", "in", "of", "and", "or", "not", "is", "as", "if", "else", "for", "lambda", "defer", "go", "static", "export", "default", "function", "func", "throw", "raise", "string", "int", "bool", "print", "with"]);
const OF_TEXT = /^(?:trim|toString|toLowerCase|toUpperCase|concat|replace|replaceAll|slice|substring|substr|split|join|padStart|padEnd|normalize|repeat|at|charAt|strip|lstrip|rstrip|lower|upper|format|encode|decode|get|map|filter|flat|value|String)$/;

/** Every value a statement hands on, apart from what is written out: names, and what came in. A call's own name is none; what it is given is. */
export function valuesIn(f: Frame, s: Span): Value[] {
  const c = f.c;
  const out: Value[] = [];
  for (let j = s.from; j < s.to; j += 1) {
    const t = c.toks[j]!;
    if (t.k !== "word" || NOT_VALUES.has(t.t) || isDot(c, j - 1)) continue;
    // What it is given to, a key, a name for an argument, the parameters of a function.
    const next = c.toks[j + 1];
    if (next?.t === "=" || next?.t === ":=" || (next?.t === ":" && ["{", ","].includes(c.toks[j - 1]?.t ?? "")) || next?.t === "=>") continue;
    if (c.up[j]! >= s.from && c.toks[c.up[j]!]!.t === "(" && c.toks[c.pair[c.up[j]!]! + 1]?.t === "=>") continue;
    const p = pathAt(c, j)!;
    const to = Math.min(p.to, s.to);
    const call = p.segs.findIndex((x) => x.call !== undefined);
    if (call < 0) { out.push({ s: { from: j, to }, key: keyOf(f, { from: j, to }) }); j = to - 1; continue; }
    // `name.trim()` hands on the name; `db.find(x)` hands on x. What came in by a call (`req.get("x")`) is a value itself.
    const whole = keyOf(f, { from: j, to });
    if (whole !== null && isOutside(whole)) { out.push({ s: { from: j, to }, key: whole }); j = to - 1; continue; }
    const seg = p.segs[call]!;
    const from = lookup(c, p.root, j);
    // `path.join(a)`: a library is no value.
    if (seg.name && OF_TEXT.test(seg.name) && !(call === 0 && from.is === "one" && from.g.how === "import")) { const end = seg.call! - 2; out.push({ s: { from: j, to: end }, key: keyOf(f, { from: j, to: end }) }); }
    // On to what stands in the brackets.
    j = seg.call!;
  }
  return out;
}

/** The part of a statement that says what is done: without the name its answer gets. */
export function doing(c: Code, s: Span): Span {
  for (let j = s.from; j < s.to; j = on(c, j)) {
    const t = c.toks[j]!;
    if (t.k === "op" && (t.t === ":=" || (t.t === "=" && (/^(?:const|let|var)$/.test(word(c, s.from)) || c.lang !== "js" || j === s.from + 1)))) return { from: j + 1, to: s.to };
  }
  return s;
}

// ------------------------------------------------------- what is asked

/** Whose a thing is, when a range says that: the thing has to be the one the danger is about. */
function ownerOf(e: Env, s: Span): string | null {
  let f = e.f;
  let c = f.c;
  let r = bare(c, s);
  const p = pathAt(c, r.from, r.to);
  if (!p || p.to !== r.to) return null;
  const names = p.segs.map((x) => x.name);
  // PHP and Python may ask by name: `$item['user_id']`.
  if (!names.length || p.segs.some((x) => x.call !== undefined)) return null;
  const last = names.at(-1)!;
  if (!(OWNER.test(last) || (/^(?:id|_id|ID|pk)$/.test(last) && names.length > 1 && OWNER.test(names.at(-2)!)))) return null;
  let root = p.root;
  let at = p.at;
  for (let k = 0; k < 4; k += 1) {
    const b = f.bind?.get(root);
    if (!b) break;
    f = b.in; c = f.c; r = bare(c, b.s);
    if (r.to - r.from !== 1 || c.toks[r.from]!.k !== "word") return null;
    root = c.toks[r.from]!.t; at = r.from;
  }
  if (c !== e.danger.c) return null;
  const l = lookup(c, root, at);
  if (l.is !== "one" || l.g.how !== "set") return null;
  const rhs = l.g.rhs!;
  const own = pathAt(c, bare(c, rhs).from);
  if (!own || isOutside(keyOf(f, rhs) ?? "req.body")) return null;
  const calls = [...own.segs.map((x) => x.name || own.root)].filter((n, i) => own.segs[i]!.call !== undefined && READS.test(n));
  if (!calls.length) return null;
  // The very thing that is handed on, or one that was looked up by the same number.
  if (!e.danger.words.has(root) && !valuesIn({ c }, rhs).some((v) => v.key !== null && isOutside(v.key) && e.danger.keys.has(v.key))) return null;
  return `owner:${root}`;
}

/** `new URL(x).hostname`: the names the address may go by afterwards. */
function hostOf(e: Env, s: Span): string[] {
  const c = e.f.c;
  const r = unwrapped(c, s);
  const p = pathAt(c, word(c, r.from) === "new" ? r.from + 1 : r.from);
  if (!p || p.to !== r.to || !/^(?:hostname|host|origin)$/.test(p.segs.at(-1)?.name ?? "")) return [];
  let whole: Span = { from: p.at, to: p.to - 2 };
  let u: ReturnType<typeof pathAt> = p;
  if (whole.to - whole.from === 1) { const m = meant(e, whole); if (!m || m.f.c !== c) return []; whole = bare(c, m.s); u = pathAt(c, whole.from); if (!u || u.to !== whole.to || u.segs.length !== 1) return []; } else if (p.segs.length !== 2) return [];
  const call = u.segs[0]!.call;
  if (call === undefined || u.segs[0]!.name !== "" || !(u.root === "URL" || (c.lang === "py" && u.root === "urlparse"))) return [];
  const args = listOf(c, call);
  if (args.length !== 1) return [];
  return [keyOf(e.f, args[0]!), keyOf(e.f, whole)].filter((k): k is string => k !== null);
}

const FOLDED = /^(?:path\.)?(?:resolve|join|normalize)\.?\(|^path\.(?:resolve|join|normalize)\(|^os\.path\.(?:realpath|abspath|normpath)\(|^filepath\.(?:Clean|Join|Abs)\(|^realpath\.?\(/;
/** `ROOT + sep`: a folder of ours, to its very end. */
function isFolder(e: Env, s: Span): boolean {
  const c = e.f.c;
  const r = unwrapped(c, s);
  if (!isOurs(e.f, r)) return false;
  if (c.toks[r.from]?.t === "`" && c.pair[r.from] === r.to - 1) return c.toks[r.to - 2]!.k === "str" && c.toks[r.to - 2]!.t.endsWith("/") && r.to - r.from > 3;
  const pieces = cut(c, r.from, r.to, ["+", "."].slice(0, c.lang === "php" ? 2 : 1));
  if (pieces.length < 2) return isStr(c, r) && /^\/\w.*\/$/.test(c.toks[r.from]!.t);
  const end = said(c, pieces.at(-1)!.from, pieces.at(-1)!.to);
  return /^(?:path\.sep|os\.sep|sep|"\/")$/.test(end);
}

/** The value a call or a word tests, when the test is one of those that let only harmless ones through. */
function goodCall(e: Env, s: Span): string[] {
  const { f } = e;
  const c = f.c;
  const r = unwrapped(c, s);
  const key = (x: Span | undefined): string | null => (x ? keyOf(f, x) : null);
  const sig = (kind: string, k: string | null): string[] => (k === null ? [] : [`${kind}:${k}`]);
  // allowed[x], in Go: anything that is not on it is false.
  if (c.lang === "go" && c.toks[r.to - 1]?.t === "]") { const o = c.pair[r.to - 1]!; return isGoList(e, { from: r.from, to: o }) ? sig("list", key({ from: o + 1, to: r.to - 1 })) : []; }
  if (c.lang === "js" && c.toks[r.from]?.k === "re" && isDot(c, r.from + 1) && word(c, r.from + 2) === "test" && c.pair[r.from + 3] === r.to - 1) return isPattern(e, { from: r.from, to: r.from + 1 }) ? sig("chars", key(listOf(c, r.from + 3)[0])) : [];
  if (c.toks[r.from]?.t === "[" && isDot(c, c.pair[r.from]! + 1) && word(c, c.pair[r.from]! + 2) === "includes" && c.pair[c.pair[r.from]! + 3] === r.to - 1) return listed(e, { from: r.from, to: c.pair[r.from]! + 1 }, listOf(c, c.pair[r.from]! + 3)[0]);
  const start = word(c, r.from) === "new" ? r.from + 1 : r.from;
  const p = pathAt(c, start);
  if (!p || p.to !== r.to) return [];
  const last = p.segs.at(-1);
  const w = who(f, r);
  if (w) return w.is === "role" ? (/^(?:is|admin)/i.test(last?.name ?? "") ? ["role"] : []) : ["signed"];
  if (!last || last.call === undefined) return [];
  const args = listOf(c, last.call);
  const head: Span = { from: r.from, to: last.name ? last.call - 2 : last.call };
  const name = last.name || p.root;
  const full = `${said(c, start, last.call)}`;
  if (c.lang === "js") {
    if (name === "test" && args.length === 1) return isPattern(e, head) ? sig("chars", key(args[0])) : [];
    if ((name === "includes" || name === "has") && args.length === 1) return listed(e, head, args[0]);
    if (name === "startsWith" && args.length === 1) { const k = key(head); return k && FOLDED.test(k) && isFolder(e, args[0]!) ? sig("under", k) : []; }
    if (full === "Number.isInteger" || full === "Number.isSafeInteger" || full === "Number.isFinite") return sig("num", key(args[0]));
    if (name === "equals" && args.length === 1) return same(e, head, args[0]!);
    if (/^(?:crypto\.)?timingSafeEqual$/.test(full) && args.length === 2) return sealed(e, args) ? ["sender"] : [];
  }
  if (c.lang === "py") {
    if (/^(?:isdigit|isalnum|isdecimal|isnumeric)$/.test(name) && !args.length) return sig("chars", key(head));
    if (/^re\.(?:fullmatch|match)$/.test(full) && args.length === 2) return isPattern(e, args[0]!, name === "fullmatch") ? sig("chars", key(args[1])) : [];
    if ((name === "fullmatch" || name === "match") && args.length === 1) return isPattern(e, head, name === "fullmatch") ? sig("chars", key(args[0])) : [];
    if (name === "startswith" && args.length === 1) { const k = key(head); return k && FOLDED.test(k) && isFolder(e, args[0]!) ? sig("under", k) : []; }
    if (/^(?:hmac\.)?compare_digest$/.test(full) && args.length === 2) return sealed(e, args) ? ["sender"] : [];
  }
  if (c.lang === "php") {
    if (full === "preg_match" && args.length === 2) return isPattern(e, args[0]!) ? sig("chars", key(args[1])) : [];
    if (full === "in_array" && args.length === 3 && said(c, args[2]!.from, args[2]!.to) === "true") return listed(e, args[1]!, args[0]);
    if (/^ctype_(?:alnum|digit|alpha|xdigit)$/.test(full) && args.length === 1) return sig("chars", key(args[0]));
    if (full === "str_starts_with" && args.length === 2) { const k = key(args[0]); return k && FOLDED.test(k) && isFolder(e, args[1]!) ? sig("under", k) : []; }
    if (full === "isset" && args.length === 1) return who(f, args[0]!) ? ["signed"] : [];
    if (full === "hash_equals" && args.length === 2) return sealed(e, args) ? ["sender"] : [];
  }
  if (c.lang === "go") {
    if (name === "MatchString" && args.length === 1) return isPattern(e, head) ? sig("chars", key(args[0])) : [];
    if (full === "slices.Contains" && args.length === 2) return isGoList(e, args[0]!) ? sig("list", key(args[1])) : [];
    if (full === "strings.HasPrefix" && args.length === 2) { const k = key(args[0]); return k && FOLDED.test(k) && isFolder(e, args[1]!) ? sig("under", k) : []; }
    if (full === "hmac.Equal" && args.length === 2) return sealed(e, args) ? ["sender"] : [];
  }
  return [];
}
function listed(e: Env, list: Span, v: Span | undefined): string[] {
  if (!v || !isList(e, list)) return [];
  const w = who(e.f, v);
  if (w?.is === "role") { const m = meant(e, list); return m && m.f.c.toks.slice(m.s.from, m.s.to).every((t) => t.k !== "str" || ABOVE.test(t.t)) ? ["role"] : []; }
  const host = hostOf(e, v);
  if (host.length) return host.map((k) => `host:${k}`);
  const k = keyOf(e.f, v);
  return k === null ? [] : [`list:${k}`];
}
/** Whether one of the two was worked out here, from what came in and a secret, and the other is what came in. */
function sealed(e: Env, args: readonly Span[]): boolean {
  const made = args.map((a) => { const text = sourceText(e.f, a); return /(?:createHmac|hmac\.new|hash_hmac|hmac\.New)\(/.test(text); });
  return made.filter(Boolean).length === 1;
}
/** The words a value is made of, one step back. */
function sourceText(f: Frame, s: Span): string {
  const c = f.c;
  let out = said(c, s.from, s.to);
  for (let j = s.from; j < s.to; j += 1) {
    if (c.toks[j]!.k !== "word" || isDot(c, j - 1)) continue;
    const l = lookup(c, c.toks[j]!.t, j);
    if (l.is === "one" && l.g.how === "set") out += ` ${said(c, l.g.rhs!.from, l.g.rhs!.to)}`;
  }
  return out;
}

/** Roles that not everybody has. */
const ABOVE = /^(?:super|sys|site|org|team|global|account)?[_-]?(?:admin(?:istrator)?|owner|staff|superuser|manager|moderator|editor|root|operator|support)$/i;
/** Two sides that are the same: an owner and who is signed in, a role and its name, a value and a word that is written out. */
function same(e: Env, a: Span, b: Span): string[] {
  const c = e.f.c;
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const w = who(e.f, y);
    if (w && (w.is === "id" || w.is === "user")) { const o = ownerOf(e, x); if (o) return [o]; }
    const v = who(e.f, x);
    const lit = isStr(c, unwrapped(c, y));
    if (lit && v?.is === "role") return ABOVE.test(c.toks[unwrapped(c, y).from]!.t) ? ["role"] : [];
    if (lit && !v && c.toks[unwrapped(c, y).from]!.t.length > 0) { const host = hostOf(e, x); if (host.length) return host.map((k) => `host:${k}`); const k = keyOf(e.f, x); if (k !== null && isOutside(k)) return [`list:${k}`]; }
  }
  return [];
}
const nothing = (c: Code, s: Span): boolean => /^(?:null|undefined|None|nil)$/.test(said(c, s.from, s.to));

/** An `a == b`, `a not in b` or the like, taken apart. */
function compared(c: Code, s: Span): { a: Span; b: Span; op: string } | null {
  let at = -1;
  for (let j = s.from; j < s.to; j = on(c, j)) {
    const t = c.toks[j]!;
    const hit = (t.k === "op" && [...EQ, "<", ">", "<=", ">=", "<=>"].includes(t.t)) || (c.lang === "py" && t.k === "word" && (t.t === "in" || t.t === "is"));
    if (!hit) continue;
    if (at >= 0) return null;
    at = j;
  }
  if (at < 0) return null;
  const py = c.lang === "py";
  const notIn = py && word(c, at) === "in" && word(c, at - 1) === "not";
  const isNot = py && word(c, at) === "is" && word(c, at + 1) === "not";
  return { a: { from: s.from, to: notIn ? at - 1 : at }, b: { from: isNot ? at + 2 : at + 1, to: s.to }, op: notIn ? "not in" : isNot ? "is not" : c.toks[at]!.t };
}

/** `const mine = item.userId === me; if (!mine) ...`: what the name stands for, when nothing it hangs on is another by the time it is asked. */
function byName(e: Env, s: Span, ask: (e: Env, s: Span) => string[]): string[] | null {
  const c = e.f.c;
  if (s.to - s.from !== 1 || c.toks[s.from]!.k !== "word" || e.f.bind?.has(c.toks[s.from]!.t)) return null;
  const l = lookup(c, c.toks[s.from]!.t, s.from);
  if (l.is !== "one" || l.g.how !== "set" || l.g.prop || fnOf(c, l.g.at) !== fnOf(c, s.from) || l.g.at > s.from) return null;
  const r = unwrapped(c, l.g.rhs!);
  // A word for a word would go round in a ring.
  if (r.to - r.from < 2) return null;
  return ask(e, r).filter((k) => !k.includes(":") || !changedBetween(c, k.slice(k.indexOf(":") + 1), l.g.at, s.from));
}
/** What is sure once this is true: the names of the checks that hold then. */
export function passes(e: Env, s0: Span): string[] {
  const c = e.f.c;
  const s = unwrapped(c, s0);
  if (s.to <= s.from) return [];
  const or = cut(c, s.from, s.to, ["||", "or"]);
  if (or.length > 1) return either(or.map((x) => passes(e, x)));
  const and = cut(c, s.from, s.to, ["&&", "and"]);
  if (and.length > 1) return and.flatMap((x) => passes(e, x));
  if (c.toks[s.from]!.t === "!" || word(c, s.from) === "not") { const rest = { from: s.from + 1, to: s.to }; return c.lang !== "py" && compared(c, rest) ? [] : refuses(e, rest); }
  const x = compared(c, s);
  if (!x) { const named = byName(e, s, passes); return named?.length ? named : goodCall(e, s); }
  if (x.op === "===" || x.op === "==") return nothing(c, x.b) ? [] : same(e, x.a, x.b);
  if (x.op === "in") return listed(e, x.b, x.a);
  if ((x.op === "!==" || x.op === "!=" || x.op === "is not") && nothing(c, x.b)) return who(e.f, x.a) ? ["signed"] : [];
  if ((/^(?:!==|!=|>)$/.test(x.op) && said(c, x.b.from, x.b.to) === "-1") || (x.op === ">=" && said(c, x.b.from, x.b.to) === "0")) return onList(e, x.a);
  return [];
}
/** What is sure once this is NOT true: whoever is not held by these checks makes it true, and is refused. */
export function refuses(e: Env, s0: Span): string[] {
  const c = e.f.c;
  const s = unwrapped(c, s0);
  if (s.to <= s.from) return [];
  const or = cut(c, s.from, s.to, ["||", "or"]);
  if (or.length > 1) return or.flatMap((x) => refuses(e, x));
  const and = cut(c, s.from, s.to, ["&&", "and"]);
  if (and.length > 1) {
    const all = and.map((x) => ({ x, sigs: refuses(e, x) }));
    const own = all.flatMap((y) => y.sigs).find((k) => k.startsWith("owner:"));
    // `item && item.userId !== me`: with no thing there is nothing to hand on.
    return either(all.filter((y) => !(own && `owner:${said(c, y.x.from, y.x.to)}` === own)).map((y) => y.sigs));
  }
  if (c.toks[s.from]!.t === "!" || word(c, s.from) === "not") { const rest = { from: s.from + 1, to: s.to }; return c.lang !== "py" && compared(c, rest) ? [] : passes(e, rest); }
  const x = compared(c, s);
  if (!x) {
    const named = byName(e, s, refuses);
    if (named?.length) return named;
    const p = pathAt(c, s.from);
    const call = p?.segs.at(-1)?.call;
    if (p && p.to === s.to && call !== undefined) {
      const name = said(c, s.from, call);
      const a = listOf(c, call);
      const text = a[0] ? said(c, a[0].from, a[0].to) : "";
      if ((name === "isNaN" || name === "Number.isNaN") && a.length === 1 && /^Number\(/.test(text)) { const k = keyOf(e.f, a[0]!); return k === null ? [] : [`num:${k}`]; }
      if (c.lang === "php" && name === "empty" && a.length === 1 && who(e.f, a[0]!)) return ["signed"];
    }
    return [];
  }
  if (x.op === "!==" || x.op === "!=") return nothing(c, x.b) ? [] : same(e, x.a, x.b);
  if (x.op === "not in") return listed(e, x.b, x.a);
  if ((x.op === "===" || x.op === "==" || x.op === "is") && nothing(c, x.b)) return who(e.f, x.a) ? ["signed"] : [];
  if ((/^(?:===|==)$/.test(x.op) && said(c, x.b.from, x.b.to) === "-1") || (x.op === "<" && said(c, x.b.from, x.b.to) === "0")) return onList(e, x.a);
  return [];
}
/** Any one of these lets it by: the owner, or an admin. Every one has to be a check we know. */
const either = (all: readonly string[][]): string[] => {
  if (all.some((x) => !x.length)) return [];
  if (all.length === 1) return all[0]!;
  const rest = all.filter((x) => !x.every((k) => k === "role"));
  return rest.length === 0 ? ["role"] : rest.length === 1 ? rest[0]! : [];
};
function onList(e: Env, s: Span): string[] {
  const c = e.f.c;
  const p = pathAt(c, s.from);
  const last = p?.segs.at(-1);
  if (!p || p.to !== s.to || last?.name !== "indexOf" || last.call === undefined) return [];
  return listed(e, { from: s.from, to: last.call - 2 }, listOf(c, last.call)[0]);
}

