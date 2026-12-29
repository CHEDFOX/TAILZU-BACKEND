/**
 * WHAT A FORMULA COMES TO, WORKED OUT BEFORE THE FILE IS OPENED.
 *
 * Excel works a formula out when it opens the file. A phone's preview, a mail app and Google Drive's thumbnail do not: they draw the answer
 * kept beside the formula, and draw nothing when there is none. So the ones a bot writes (sums, averages, a price by a number, a share) are
 * worked out here and kept. One that is not understood is written with no answer, never with a wrong one.
 *
 *   safeFormula(text)          whether a formula may be written as one: nothing that fetches, runs or names another file
 *   worker(cell)(formula)      its answer over the sheet's own cells, or null
 */
export type Cell = string | number | boolean | null;

/** Only what a sum is made of. A pipe is how an old file starts a program; the functions named fetch from the web or call out of the sheet. */
const OUT = /\b(?:WEBSERVICE|HYPERLINK|IMAGE|IMPORT[A-Z]*|FILTERXML|RTD|CALL|REGISTER(?:\.ID)?|EXEC|DDE|ENCODEURL|CUBE[A-Z]*|GETPIVOTDATA|INDIRECT|STOCKHISTORY|SQL\.REQUEST|EVALUATE)\b/i;
export const safeFormula = (f: string): boolean =>
  /^=[^=]/.test(f) && f.length <= 500 && !/[|[\]{}@\\]/.test(f) && !OUT.test(f) && (f.match(/\(/g)?.length ?? 0) === (f.match(/\)/g)?.length ?? 0);

export const colOf = (letters: string): number => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const lettersOf = (col: number): string => { let n = col + 1, s = ""; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };

class Unknown extends Error {}
type Value = Cell | Cell[];

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|(\$?[A-Za-z]{1,3}\$?\d{1,7})(?![A-Za-z(])|([A-Za-z][A-Za-z.]*)|(<>|<=|>=|[-+*/^&=<>(),:%]))/y;

function tokens(s: string): Array<{ k: "num" | "str" | "ref" | "name" | "op"; v: string }> {
  const out: Array<{ k: "num" | "str" | "ref" | "name" | "op"; v: string }> = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    if (!s.slice(TOKEN.lastIndex).trim()) break;
    const m = TOKEN.exec(s);
    if (!m) throw new Unknown();
    if (m[1] !== undefined) out.push({ k: "num", v: m[1] });
    else if (m[2] !== undefined) out.push({ k: "str", v: m[2].replace(/""/g, '"') });
    else if (m[3] !== undefined) out.push({ k: "ref", v: m[3].replace(/\$/g, "") });
    else if (m[4] !== undefined) out.push({ k: "name", v: m[4].toUpperCase() });
    else out.push({ k: "op", v: m[5]! });
  }
  return out;
}

const num = (v: Value): number => {
  if (Array.isArray(v)) throw new Unknown();
  if (v === null || v === "") return 0;
  const n = typeof v === "boolean" ? Number(v) : typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw new Unknown();
  return n;
};
const text = (v: Value): string => { if (Array.isArray(v)) throw new Unknown(); return v === null ? "" : typeof v === "boolean" ? String(v).toUpperCase() : String(v); };
const flat = (a: readonly Value[]): Cell[] => a.flatMap((v) => (Array.isArray(v) ? v : [v]));
const nums = (a: readonly Value[]): number[] => flat(a).filter((v): v is number => typeof v === "number");
const round = (n: number, d: number): number => { const f = 10 ** d; const r = Math.round(Math.abs(n) * f + 1e-9) / f; return n < 0 ? -r : r; };
const mean = (n: readonly number[]): number => { if (!n.length) throw new Unknown(); return n.reduce((a, b) => a + b, 0) / n.length; };

const FUNCTIONS: Readonly<Record<string, (a: Value[]) => Cell>> = {
  SUM: (a) => nums(a).reduce((x, y) => x + y, 0),
  AVERAGE: (a) => mean(nums(a)),
  MIN: (a) => (nums(a).length ? Math.min(...nums(a)) : 0),
  MAX: (a) => (nums(a).length ? Math.max(...nums(a)) : 0),
  COUNT: (a) => nums(a).length,
  COUNTA: (a) => flat(a).filter((v) => v !== null && v !== "").length,
  PRODUCT: (a) => nums(a).reduce((x, y) => x * y, 1),
  ABS: (a) => Math.abs(num(a[0]!)),
  ROUND: (a) => round(num(a[0]!), a[1] === undefined ? 0 : num(a[1])),
  SQRT: (a) => { const n = num(a[0]!); if (n < 0) throw new Unknown(); return Math.sqrt(n); },
  INT: (a) => Math.floor(num(a[0]!)),
};

/** Works formulas out over one sheet: `at(row, col)` is what a cell holds as it was written, a formula of its own included. */
export function worker(at: (row: number, col: number) => Cell): (row: number, col: number) => Cell {
  const known = new Map<string, Cell>();
  const busy = new Set<string>();
  const valueAt = (row: number, col: number): Cell => {
    const raw = at(row, col);
    if (typeof raw !== "string" || !raw.startsWith("=")) return raw;
    const key = `${row},${col}`;
    if (known.has(key)) return known.get(key)!;
    if (busy.has(key) || busy.size > 200) throw new Unknown();
    busy.add(key);
    try {
      const v = work(raw.slice(1));
      known.set(key, v);
      return v;
    } finally { busy.delete(key); }
  };
  const work = (src: string): Cell => {
    const t = tokens(src);
    let i = 0;
    const op = (...of: string[]): string | null => (t[i]?.k === "op" && of.includes(t[i]!.v) ? t[i++]!.v : null);
    const need = (v: string): void => { if (!op(v)) throw new Unknown(); };
    const ref = (r: string): { row: number; col: number } => { const m = /^([A-Za-z]+)(\d+)$/.exec(r)!; return { row: Number(m[2]) - 1, col: colOf(m[1]!) }; };
    const atom = (): Value => {
      const k = t[i];
      if (!k) throw new Unknown();
      i += 1;
      if (k.k === "num") return Number(k.v);
      if (k.k === "str") return k.v;
      if (k.k === "ref") {
        const a = ref(k.v);
        if (!op(":")) return valueAt(a.row, a.col);
        const to = t[i++];
        if (to?.k !== "ref") throw new Unknown();
        const b = ref(to.v);
        const out: Cell[] = [];
        if ((Math.abs(b.row - a.row) + 1) * (Math.abs(b.col - a.col) + 1) > 50_000) throw new Unknown();
        for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r += 1) for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c += 1) out.push(valueAt(r, c));
        return out;
      }
      if (k.k === "name") {
        if (k.v === "TRUE" || k.v === "FALSE") return k.v === "TRUE";
        need("(");
        if (k.v === "IF" || k.v === "IFERROR") return choose(k.v);
        const args: Value[] = [];
        if (!op(")")) { do args.push(compare()); while (op(",")); need(")"); }
        const fn = FUNCTIONS[k.v];
        if (!fn || !args.length) throw new Unknown();
        return fn(args);
      }
      if (k.v === "(") { const v = compare(); need(")"); return v; }
      // In Excel the sign binds first: -2^2 is 4.
      if (k.v === "-") return -num(percent());
      if (k.v === "+") return num(percent());
      throw new Unknown();
    };
    /** Only the side that is taken has to be understood: =IF(B2=0,0,A2/B2) is about not dividing by nothing. */
    const choose = (name: string): Value => {
      const parts: Array<() => Value> = [];
      let from = i, depth = 0;
      for (; i < t.length; i += 1) {
        const v = t[i]!.k === "op" ? t[i]!.v : "";
        if (v === "(") depth += 1;
        else if (v === ")" && depth) depth -= 1;
        else if ((v === "," || v === ")") && !depth) {
          const start = from, stop = i;
          parts.push(() => { const back = i; i = start; const got = compare(); if (i !== stop) throw new Unknown(); i = back; return got; });
          from = i + 1;
          if (v === ")") break;
        }
      }
      need(")");
      if (name === "IFERROR") { const back = i; try { return parts[0]!(); } catch { i = back; return parts[1] ? parts[1]() : ""; } }
      const test = parts[0]!();
      if (Array.isArray(test)) throw new Unknown();
      const yes = typeof test === "string" ? (() => { throw new Unknown(); })() : Boolean(test);
      const part = yes ? parts[1] : parts[2];
      return part ? part() : yes;
    };
    const percent = (): Value => { let v = atom(); while (op("%")) v = num(v) / 100; return v; };
    const power = (): Value => { let v = percent(); while (op("^")) v = num(v) ** num(percent()); return v; };
    const times = (): Value => { let v = power(); for (let o = op("*", "/"); o; o = op("*", "/")) { const b = num(power()); if (o === "/" && b === 0) throw new Unknown(); v = o === "*" ? num(v) * b : num(v) / b; } return v; };
    const plus = (): Value => { let v = times(); for (let o = op("+", "-"); o; o = op("+", "-")) { const b = num(times()); v = o === "+" ? num(v) + b : num(v) - b; } return v; };
    const join = (): Value => { let v = plus(); while (op("&")) v = text(v) + text(plus()); return v; };
    const compare = (): Value => {
      const a = join();
      const o = op("=", "<>", "<", ">", "<=", ">=");
      if (!o) return a;
      const b = join();
      if (Array.isArray(a) || Array.isArray(b)) throw new Unknown();
      const both = typeof a === "string" || typeof b === "string" ? [text(a).toLowerCase(), text(b).toLowerCase()] as const : [num(a), num(b)] as const;
      const [p, q] = both;
      return o === "=" ? p === q : o === "<>" ? p !== q : o === "<" ? p < q : o === ">" ? p > q : o === "<=" ? p <= q : p >= q;
    };
    const v = compare();
    if (i !== t.length || Array.isArray(v)) throw new Unknown();
    return typeof v === "number" ? Number(v.toPrecision(15)) : v;
  };
  return (row, col) => { try { return valueAt(row, col); } catch (err) { if (err instanceof Unknown) return null; throw err; } };
}
