/**
 * A FORMULA, FOR MANY FROM ONE. A repeat says "sixty steps, each a little higher and a little further round" as arithmetic over
 * `i` (which copy, from 0), `n` (how many) and `t` (i / (n - 1), 0 to 1), and this reads it.
 *
 *   parseFormula(text)           text → a tree, or why not (never throws)
 *   evalFormula(tree, vars, seed) a tree → one number
 *
 * It is a grammar of its own and nothing else: numbers, the three names, `pi` and `tau`, + - * / ^ and a remainder, brackets,
 * and a short list of functions. Nothing is looked up by name on an object, nothing is compiled, and there is no `eval` or
 * `Function` anywhere: a word that is not in the grammar is a refusal at parse time, so `constructor` and `__proto__` are
 * just unknown names. The cost is bounded before anything runs (text length, tree size and depth), and a result that is not
 * a finite number is the caller's to drop. Trig takes RADIANS.
 *
 * `rand(k)` is a repeatable 0-to-1 number: the same scene seed, copy and k always give the same one, with no clock and no
 * Math.random, so the same scene is the same script.
 */

export type Node =
  | { t: "num"; v: number }
  | { t: "var"; name: "i" | "n" | "t" }
  | { t: "neg"; a: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "%" | "^"; a: Node; b: Node }
  | { t: "call"; fn: string; args: Node[] };

export interface Vars { i: number; n: number; t: number }

/** How much a formula may cost: characters read, nodes in the tree, how deep the brackets go. */
export const FORMULA_LIMITS = { chars: 200, nodes: 120, depth: 16 } as const;

/** Each function and how many arguments it takes (a range). Held in a Map so no prototype name can ever match. */
const FUNCS = new Map<string, [number, number]>([
  ["sin", [1, 1]], ["cos", [1, 1]], ["tan", [1, 1]], ["asin", [1, 1]], ["acos", [1, 1]], ["atan2", [2, 2]],
  ["sqrt", [1, 1]], ["abs", [1, 1]], ["min", [2, 2]], ["max", [2, 2]], ["floor", [1, 1]], ["ceil", [1, 1]],
  ["round", [1, 1]], ["pow", [2, 2]], ["mod", [2, 2]], ["rand", [1, 1]],
]);
const CONSTS = new Map<string, number>([["pi", Math.PI], ["tau", Math.PI * 2]]);
const VARS = new Set(["i", "n", "t"]);

type Tok = { k: "num"; v: number } | { k: "id"; s: string } | { k: "op"; s: string };

function lex(src: string): Tok[] | string {
  const out: Tok[] = [];
  let p = 0;
  while (p < src.length) {
    const c = src[p]!;
    if (c === " " || c === "\t") { p++; continue; }
    if ((c >= "0" && c <= "9") || c === ".") {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d{1,3})?/.exec(src.slice(p));
      if (!m) return `a number could not be read at ${p + 1}`;
      out.push({ k: "num", v: Number(m[0]) });
      p += m[0].length;
      continue;
    }
    if (/[a-z]/i.test(c)) {
      const m = /^[a-zA-Z][a-zA-Z0-9]*/.exec(src.slice(p))!;
      out.push({ k: "id", s: m[0] });
      p += m[0].length;
      continue;
    }
    if ("+-*/%^(),".includes(c)) { out.push({ k: "op", s: c }); p++; continue; }
    return `"${c.replace(/[\u0000-\u001f\u007f]/g, "?")}" is not part of a formula`;
  }
  return out;
}

/** The formula as a tree, or the reason it is not one. */
export function parseFormula(text: string): { ok: true; tree: Node } | { ok: false; why: string } {
  if (typeof text !== "string" || !text.trim()) return { ok: false, why: "empty" };
  if (text.length > FORMULA_LIMITS.chars) return { ok: false, why: `longer than ${FORMULA_LIMITS.chars} characters` };
  const toks = lex(text);
  if (typeof toks === "string") return { ok: false, why: toks };
  let pos = 0;
  let nodes = 0;
  const fail = (why: string): never => { throw new Error(why); };
  const count = (): void => { if (++nodes > FORMULA_LIMITS.nodes) fail("too long"); };
  const peek = (): Tok | undefined => toks[pos];
  const isOp = (s: string): boolean => { const t = peek(); return !!t && t.k === "op" && t.s === s; };

  // Precedence, loosest first: + -, then * / %, then unary minus, then ^ (right to left), then a primary.
  const expr = (d: number): Node => {
    if (d > FORMULA_LIMITS.depth) fail("brackets nested too deep");
    let a = term(d);
    while (isOp("+") || isOp("-")) {
      const op = (toks[pos++] as { s: "+" | "-" }).s;
      const b = term(d);
      count();
      a = { t: "bin", op, a, b };
    }
    return a;
  };
  const term = (d: number): Node => {
    let a = unary(d);
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = (toks[pos++] as { s: "*" | "/" | "%" }).s;
      const b = unary(d);
      count();
      a = { t: "bin", op, a, b };
    }
    return a;
  };
  const unary = (d: number): Node => {
    if (d > FORMULA_LIMITS.depth) fail("brackets nested too deep");
    if (isOp("-")) { pos++; count(); return { t: "neg", a: unary(d + 1) }; }
    if (isOp("+")) { pos++; return unary(d + 1); }
    return power(d);
  };
  const power = (d: number): Node => {
    const a = primary(d);
    if (isOp("^")) {
      pos++;
      const b = unary(d + 1);
      count();
      return { t: "bin", op: "^", a, b };
    }
    return a;
  };
  const primary = (d: number): Node => {
    const t = toks[pos++];
    if (!t) return fail("ends too soon");
    if (t.k === "num") { count(); return { t: "num", v: t.v }; }
    if (t.k === "op") {
      if (t.s !== "(") return fail(`"${t.s}" is not expected here`);
      const e = expr(d + 1);
      if (!isOp(")")) return fail("a bracket is not closed");
      pos++;
      return e;
    }
    const word = t.s;
    if (isOp("(")) {
      const rule = FUNCS.get(word);
      if (!rule) return fail(`${word.slice(0, 24)} is not a function we have`);
      pos++;
      const args: Node[] = [];
      if (!isOp(")")) {
        for (;;) {
          args.push(expr(d + 1));
          if (isOp(",")) { pos++; continue; }
          break;
        }
      }
      if (!isOp(")")) return fail("a bracket is not closed");
      pos++;
      if (args.length < rule[0] || args.length > rule[1]) return fail(`${word} takes ${rule[0]} argument${rule[0] === 1 ? "" : "s"}`);
      count();
      return { t: "call", fn: word, args };
    }
    if (VARS.has(word)) { count(); return { t: "var", name: word as "i" | "n" | "t" }; }
    const c = CONSTS.get(word);
    if (c !== undefined) { count(); return { t: "num", v: c }; }
    return fail(`${word.slice(0, 24)} is not a name we have (i, n, t, pi, tau)`);
  };

  try {
    const tree = expr(0);
    if (pos < toks.length) return { ok: false, why: "something is left over at the end" };
    return { ok: true, tree };
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : "not a formula" };
  }
}

/** A repeatable 0-to-1 number from the scene's seed, the copy's index and k: an integer hash, no clock, no Math.random. */
export function randFrom(seed: number, i: number, k: number): number {
  let h = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i | 0, 0xc2b2ae35) ^ Math.imul(Math.round(k * 1024) | 0, 0x27d4eb2f)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** One number. It may be NaN or infinite (a division by nothing, a huge power): the caller decides what that means. */
export function evalFormula(tree: Node, v: Vars, seed = 1): number {
  const go = (x: Node): number => {
    switch (x.t) {
      case "num": return x.v;
      case "var": return v[x.name];
      case "neg": return -go(x.a);
      case "bin": {
        const a = go(x.a), b = go(x.b);
        switch (x.op) {
          case "+": return a + b;
          case "-": return a - b;
          case "*": return a * b;
          case "/": return a / b;
          case "%": return b === 0 ? NaN : a - b * Math.floor(a / b);
          default: return Math.pow(a, b);
        }
      }
      case "call": {
        const a = x.args.map(go);
        const p = a[0]!, q = a[1]!;
        switch (x.fn) {
          case "sin": return Math.sin(p);
          case "cos": return Math.cos(p);
          case "tan": return Math.tan(p);
          case "asin": return Math.asin(p);
          case "acos": return Math.acos(p);
          case "atan2": return Math.atan2(p, q);
          case "sqrt": return Math.sqrt(p);
          case "abs": return Math.abs(p);
          case "min": return Math.min(p, q);
          case "max": return Math.max(p, q);
          case "floor": return Math.floor(p);
          case "ceil": return Math.ceil(p);
          case "round": return Math.round(p);
          case "pow": return Math.pow(p, q);
          case "mod": return q === 0 ? NaN : p - q * Math.floor(p / q);
          case "rand": return randFrom(seed, v.i, p);
          default: return NaN;
        }
      }
    }
  };
  return go(tree);
}

/** i, n and t for copy `i` of `n` (t is 0 for a single copy). */
export const varsFor = (i: number, n: number): Vars => ({ i, n, t: n > 1 ? i / (n - 1) : 0 });
