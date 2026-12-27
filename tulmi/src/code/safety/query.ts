/**
 * A QUERY WITH ITS VALUES HANDED OVER BESIDE IT (docs/code-safety.md, "Closed takes proof"): the same words as before, with a place kept for each value that stood in them, and the same
 * values, in the same order, after it.
 *
 * That is right only where three things hold, and each is asked for by name:
 *
 *   the client binds     it was made by a driver that sends the values apart from the text, and nobody hung a method of their own on it. A `query` of the project's own may put them
 *                        together again. mysql and mysql2 are left out: they write the values into the text, and an object from outside is not a value there but a piece of SQL
 *   a value stands there a place for a name, or for the way to sort, takes no value
 *   nothing runs text    a function of the database can make a query of what it is given: only the few that are known not to
 *
 * Pure.
 */
import { fileOf, textOf, type Edit, type Sides } from "./edit.js";
import { callIn, flat, isOf, only, quoted, RIGHT, shapeOf, type Right } from "./forms.js";
import { lookup } from "./names.js";
import { listOf, type Code } from "./shape.js";

interface Client { way: RegExp; mark: RegExp }
const DOLLAR = /\$(\d+)/g, ASKED = /\?/g, PERCENT = /%s/g;
/** What a client is made with, by the module that gives it. */
const JS: ReadonlyArray<readonly [made: RegExp, module: RegExp, client: Client]> = [
  [/^new (?:(\w+)\.)?(Pool|Client)\(.*\)$/, /^pg$/, { way: /^query$/, mark: DOLLAR }],
  [/^new (?:(\w+)\.)?(PrismaClient)\(.*\)$/, /^@prisma\/client$/, { way: /^\$(?:query|execute)RawUnsafe$/, mark: /\$(\d+)|\?/g }],
  [/^new (?:(\w+)\.)?(Database)\(.*\)$/, /^sqlite3$/, { way: /^(?:all|get|run)$/, mark: ASKED }],
];
const PY: ReadonlyArray<readonly [module: string, client: Client]> = [["psycopg2", { way: /^execute$/, mark: PERCENT }], ["psycopg", { way: /^execute$/, mark: PERCENT }], ["sqlite3", { way: /^execute$/, mark: ASKED }]];

/** The driver behind a name, seen from here; through one file of the project when it is taken from there. null: nobody can say. */
function clientOf(x: Sides, c: Code, name: string, at: number, deep = 0): Client | null {
  if (deep > 3) return null;
  const l = lookup(c, name, at);
  if (c.lang === "go") {
    // Go says what it is, and holds to it.
    const typed = l.is === "param" ? textOf(c, { from: l.at + 1, to: l.at + 5 }) : "";
    return /^\*sql\.(?:DB|Tx)$/.test(typed) && c.toks.some((t) => t.k === "str" && t.t === "database/sql") ? { way: /^(?:Query|QueryRow|Exec)$/, mark: /\$(\d+)|\?/g } : null;
  }
  if (l.is !== "one") return null;
  // One that was given a method of somebody's own is no driver's.
  const own = new RegExp(`(?<![\\w.])${quoted(name)}(?:\\.\\w+|\\[[^\\]]*\\])\\s*=(?![=>])|\\b(?:assign|defineProperty|setattr)\\((?:[\\w.]+,)?${quoted(name)}\\b`);
  if (own.test(textOf(c, { from: 0, to: c.toks.length }))) return null;
  if (l.g.how === "import") {
    const file = fileOf(x, c.path, l.g.from ?? "", c.lang);
    const home = file && l.g.orig ? x.now.get(file) : undefined;
    return home ? clientOf(x, home, l.g.orig!, home.toks.length - 1, deep + 1) : null;
  }
  if (l.g.how !== "set" || !l.g.rhs || l.g.prop) return null;
  const made = flat(c, l.g.rhs);
  const from = l.g.at;
  if (c.lang === "js") {
    for (const [form, module, client] of JS) { const m = form.exec(made); if (m && c.pair[l.g.rhs.to - 1] === l.g.rhs.from + (m[1] ? 4 : 2) && isOf(c, m[1] ?? m[2]!, from, module)) return client; }
    const taken = /^await (\w+)\.connect\(\)$/.exec(made);
    return taken ? clientOf(x, c, taken[1]!, from, deep + 1) : null;
  }
  if (c.lang !== "py") return null;
  for (const [module, client] of PY) if (new RegExp(`^${module}\\.connect\\(`).test(made) && c.pair[l.g.rhs.to - 1] === l.g.rhs.from + 3 && isOf(c, module, from, new RegExp(`^${module}$`))) return client;
  const cursor = /^(\w+)\.cursor\(\)$/.exec(made);
  return cursor ? clientOf(x, c, cursor[1]!, from, deep + 1) : null;
}

/** Functions that work with a value and run nothing. */
const PLAIN_FN = "count|sum|min|max|avg|lower|upper|coalesce|now|length|date_trunc|round|abs|trim";
/** Words of the language that may stand before a bracket. */
const BEFORE_BRACKET = /^(?:select|from|where|and|or|not|in|exists|on|as|by|having|when|then|else|union|all|distinct|values|join|set)$/i;
/** Whether the query calls nothing but what is known, and has a value at every place kept for one. */
function isPlain(q: string): boolean {
  if (/--|\/\*/.test(q)) return false;
  const fn = new RegExp(`^(?:${PLAIN_FN})$`, "i");
  /** The word before each open bracket. */
  const open: string[] = [];
  for (let i = 0; i < q.length; i += 1) {
    if (q[i] === ")") open.pop();
    else if (q[i] === "(") {
      const before = q.slice(0, i).trimEnd();
      const word = /[\w$]+$/.exec(before)?.[0] ?? "";
      if (word ? !(BEFORE_BRACKET.test(word) || fn.test(word) || /\binsert into [\w.]+$/i.test(before)) || /["'`\].]$/.test(before.slice(0, -word.length)) : !/[(,=<>+*/-]$/.test(before)) return false;
      open.push(word);
    } else if (q[i] === "\u0001") {
      const before = q.slice(0, i).trimEnd();
      if (/(?:[=<>]|\b(?:like|ilike|limit|offset))$/i.test(before)) continue;
      const word = open.at(-1) ?? "";
      if (!/[(,]$/.test(before) || !(/^(?:in|values)$/i.test(word) || fn.test(word))) return false;
    }
  }
  return true;
}

const SQL = /^(?:[$\w]+(?:\.|->))+(?:query|execute|exec|Exec|Query|QueryRow|all|get|run|\$queryRawUnsafe|\$executeRawUnsafe)$/;
export function sql(x: Sides, e: Edit): Right | null {
  const s = only(e);
  const [a, b] = [callIn(e.c0, e.stmt, SQL), s && callIn(e.c1, s, SQL)];
  if (!s || a?.args.length !== 1) return null;
  const [root, way] = a.name.split(".");
  // `db.query`, and not `app.db.query`: of that nobody can say what it is.
  const client = root && way && a.name === `${root}.${way}` ? clientOf(x, e.c1, root, s.from) : null;
  if (!client?.way.test(way!)) return null;
  const old = shapeOf(e.c0, a.args[0]!);
  if (!old?.values.length) return null;
  const tidy = (t: string): string => t.replace(/\s+/g, " ").trim();
  const want = tidy(old.text.replace(/'\u0001'|"\u0001"/g, "\u0001"));
  // A place for a value in quotes is no place, and a word that runs its own text makes the value one.
  for (let i = want.indexOf("\u0001"); i >= 0; i = want.indexOf("\u0001", i + 1)) if ((want.slice(0, i).match(/['"`]/g) ?? []).length % 2) return null;
  if (!/^(?:select|insert|update|delete|with)\b/i.test(want) || /\b(?:exec|execute|call|eval|prepare|do)\b/i.test(want) || !isPlain(want)) return null;
  if (!b) {
    // Prisma's own way to hand values over.
    const raw = /^(.*?)([$\w.]+\.\$(?:query|execute)Raw)Unsafe$/.exec(textOf(e.c0, { from: e.stmt.from, to: a.open }));
    const tick = [...Array(s.to - s.from).keys()].map((i) => i + s.from).find((i) => e.c1.toks[i]!.t === "`" && e.c1.toks[i]!.k === "open");
    if (!raw || tick === undefined || textOf(e.c1, { from: s.from, to: tick }) !== `${raw[1]}${raw[2]}` || textOf(e.c1, { from: e.c1.pair[tick]! + 1, to: s.to }) !== a.after) return null;
    const now = shapeOf(e.c1, { from: tick, to: e.c1.pair[tick]! + 1 });
    return now && tidy(now.text) === want && now.values.join("\n") === old.values.join("\n") ? RIGHT : null;
  }
  if (b.before !== a.before || b.after !== a.after || b.name !== a.name || b.args.length < 2) return null;
  const now = shapeOf(e.c1, b.args[0]!);
  if (!now || now.values.length) return null;
  let n = 0;
  const kept = tidy(now.text.replace(client.mark, (m, no?: string) => { n += 1; return !/^\d+$/.test(String(no)) || !m.startsWith("$") || Number(no) === n ? "\u0001" : m; }));
  if (kept !== want || n !== old.values.length) return null;
  const list = b.args[1]!;
  const inList = b.args.length === 2 && /^[[(]$/.test(e.c1.toks[list.from]!.t) && e.c1.pair[list.from] === list.to - 1;
  const loose = e.c1.lang === "go" || /Unsafe$/.test(b.name);
  if (!inList && !loose) return null;
  const given = inList && !loose ? listOf(e.c1, list.from) : b.args.slice(1);
  return given.map((g) => flat(e.c1, g)).join("\n") === old.values.join("\n") ? RIGHT : null;
}
