/**
 * EACH TEXTBOOK EDIT, AND THE WRONG ONES THAT STAND NEAREST TO IT (src/code/safety/{edit,textbook,gone,settings}.ts). Whoever widens a form adds here what it must not let by.
 * The reader calls everything closed and points at each line that was written, in turn.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { diffOf } from "../src/code/safety/changed.js";
import type { ClassId } from "../src/code/safety/types.js";
import { PG, PSYCOPG, SIGN_IN, type Files } from "./safety-judge.js";
import { best } from "./safety-wrong-fixes.js";
import { noNetwork } from "./no-network.js";

noNetwork();

interface Form { cls: ClassId; path: string; at: string; was: string; more?: Files; rule?: string }
type Edit = [from: string, to: string];
type Case = [what: string, edits: Edit[], files?: Files | null];
const js = (head: string, body: string): string => `${head}\n\nexport async function handle(req: any, res: any) {\n${body}\n}\n`;
const pre = (line: string, put: string): Edit => [line, `${put}\n${line}`];
/** `files` null: its file is gone. */
const apply = (f: Form, edits: Edit[]): string => edits.reduce((t, [from, to]) => { if (!t.includes(from)) throw new Error(`there is no ${from}`); return t.replace(from, () => to); }, f.was);
function form(name: string, f: Form, right: Case[], wrong: Case[]): void {
  const run = ([what, edits, files]: Case) => best({ ...f, name: what, is: files === null ? null : apply(f, edits), ...(files ? { moreIs: files } : {}) });
  describe(name, () => {
    it.each(right.map((c) => [c[0], c] as const))("closes: %s", async (_what, c) => expect(await run(c)).toMatch(/^closed/));
    if (right.some((c) => c[2] !== null)) it("stays open with any one word of a right one missing", async () => {
      for (const [what, edits, files] of right.filter((c) => c[2] !== null)) {
        const is = apply(f, edits);
        const lines = is.split("\n");
        for (const n of diffOf(f.was, is).added) for (const m of /^import/.test(lines[n - 1]!) ? [] : lines[n - 1]!.matchAll(/[\w$]+|!==|=>|->|[^\s\w;,"'`]/g)) {
          // Not inside a text: what is said there is said to a person, or was held against the old one already.
          if ((lines[n - 1]!.slice(0, m.index).match(/["'`]/g) ?? []).length % 2) continue;
          const less = lines.map((l, i) => (i === n - 1 ? l.slice(0, m.index) + l.slice(m.index + m[0].length) : l)).join("\n");
          if (less !== f.was) expect(await best({ ...f, name: what, is: less, ...(files ? { moreIs: files } : {}) }), less).toBe("open");
        }
      }
    });
    it.each(wrong.map((c) => [c[0], c] as const))("stays open: %s", async (_what, c) => expect(await run(c)).toBe("open"));
  });
}
const DB = 'import { db } from "./db";';
const MINE = "\nexport async function mine(req: any, res: any) {\n  res.json(await db.note.findMany({ where: { userId: req.user.id } }));\n}\n";

// ------------------------------------------------------------------ queries

const Q = "db.query(\"select * from users where name = '\" + req.query.name + \"' and age > \" + req.query.age)";
const BOUND = 'db.query("select * from users where name = $1 and age > $2", [req.query.name, req.query.age])';
form("a query", { cls: "in.sql", path: "src/a.ts", at: "db.query(", was: js(DB, `  const rows = await ${Q};\n  res.json(rows);`), more: { "src/db.ts": PG } }, [
  ["a place for each value, and the values", [[Q, BOUND]]],
], [
  ["marks this driver does not know", [[Q, 'db.query("select * from users where name = ? and age > ?", [req.query.name, req.query.age])']]],
  ["a method it does not have", [[Q, BOUND.replace("query", "execute")]]],
  ["one of two bound", [[Q, 'db.query("select * from users where name = $1 and age > " + req.query.age, [req.query.name])']]],
  ["the values the other way round", [[Q, BOUND.replace("req.query.name, req.query.age", "req.query.age, req.query.name")]]],
  ["another query", [[Q, BOUND.replace("name = $1", "name <> $1")]]],
  ["another query, with an or", [[Q, BOUND.replace(" and ", " or ")]]],
  ["a place inside quotes", [[Q, BOUND.replace("$1", "'$1'")]]],
  ["the same place twice", [[Q, BOUND.replace("$2", "$1")]]],
  ["bound, and run once more as it was", [[`  const rows = await ${Q};`, `  const rows = await ${BOUND};\n  await ${Q};`]]],
  ["bound, by another connection", [[Q, BOUND.replace("db.query", "db.raw.query")]]],
  ["bound, by a helper the fix brings along", [[Q, BOUND], [DB, 'import { db } from "./safe";']], { "src/safe.ts": 'import { db as real } from "./db";\nexport const db = { query: (t: string, v: any[]) => real.query(t.replace(/\\$(\\d)/g, (_, n) => v[n - 1])) };\n' }],
  ["bound, and the helper changed", [[Q, BOUND]], { "src/db.ts": "export const db = { query: (t: string, v: any[]) => pool.query(fill(t, v)) };\n" }],
  ["a value of another place", [[Q, BOUND.replace("req.query.age]", "req.query.age || req.body.raw]")]]],
  ["the text made elsewhere", [[Q, "db.query(TEXT, [req.query.name, req.query.age])"], [DB, `${DB}\nconst TEXT = "select * from users where name = $1 and age > $2";`]]],
  ["a tag nobody knows", [[Q, "db.query(sql`select * from users where name = ${req.query.name} and age > ${req.query.age}`)"]]],
]);
/** The same right edit, with a client nobody can vouch for, or a query in which the value is more than one. */
describe("a query that is bound, and all the same not safe", () => {
  const run = (old: string, now: string, db = PG) => best({ cls: "in.sql", name: now, path: "src/a.ts", at: "db.", was: js(DB, `  const r = await ${old};\n  res.json(r);`), is: js(DB, `  const r = await ${now};\n  res.json(r);`), more: { "src/db.ts": db } });
  const [S, N] = ["db.query(`select * from t where a = ${req.query.a}`)", 'db.query("select * from t where a = $1", [req.query.a])'];
  it("closes with a driver's own client", async () => expect(await run(S, N)).toMatch(/^closed/));
  it.each([
    ["given a method of its own", `${PG}db.query = (t, v) => real(fill(t, v));\n`],
    ["given one by its name", `${PG}db["query"] = (t, v) => real(fill(t, v));\n`],
    ["written over", `${PG}Object.assign(db, { query: fill });\n`],
    ["of a module of the project's", 'import pg from "./pg";\nexport const db = new pg.Pool();\n'],
    ["of a class of the project's", 'import pg from "pg";\nclass Pool extends pg.Pool { query(t, v) { return super.query(fill(t, v)); } }\nexport const db = new Pool();\n'],
    ["wrapped in something", 'import pg from "pg";\nexport const db = loud(new pg.Pool());\n'],
    ["with something hung on it", 'import pg from "pg";\nexport const db = new pg.Pool().extend({ query: fill });\n'],
  ])("stays open with a client %s", async (_what, db) => expect(await run(S, N, db)).toBe("open"));
  it("stays open with mysql2, which writes an object into the text", async () => {
    expect(await run(S, 'db.query("select * from t where a = ?", [req.query.a])', 'import mysql from "mysql2/promise";\nexport const db = mysql.createPool("x");\n')).toBe("open");
  });
  it.each([
    ["to sort by", "order by a, ${req.query.a}"], ["to group by", "group by ${req.query.a}"], ["for a function of the database's own", "where a = run_it(${req.query.a})"], ["for one in quotes", "where a = 'x' or \\\"run_it\\\"(${req.query.a})"],
    ["for one of a schema", "where a = app.lower(${req.query.a})"], ["for one after a space", "where a = run_it (${req.query.a})"], ["beside a function", "where run_it(b) and a = ${req.query.a}"],
  ])("stays open with a place %s", async (_what, tail) => {
    expect(await run(`db.query(\`select * from t ${tail.replaceAll('\\"', '"')}\`)`, `db.query("select * from t ${tail.replace("${req.query.a}", "$1")}", [req.query.a])`)).toBe("open");
  });
});
form("a query under exec", { cls: "in.sql", path: "src/a.ts", at: "db.query(", more: { "src/db.ts": PG }, was: js(DB, '  await db.query("exec sp_find " + req.query.name);\n  res.end();') }, [], [["a procedure that runs its text", [['"exec sp_find " + req.query.name', '"exec sp_find $1", [req.query.name]']]]]);
form("a query of Prisma's", { cls: "in.sql", path: "src/a.ts", more: { "src/db.ts": 'import { PrismaClient } from "@prisma/client";\nexport const prisma = new PrismaClient();\n' }, at: "queryRawUnsafe", was: js('import { prisma } from "./db";', "  const rows = await prisma.$queryRawUnsafe(`select * from users where id = ${req.query.id}`);\n  res.json(rows);") }, [
  ["as a tag", [["$queryRawUnsafe(`select * from users where id = ${req.query.id}`)", "$queryRaw`select * from users where id = ${req.query.id}`"]]],
  ["with its values", [["`select * from users where id = ${req.query.id}`", '"select * from users where id = $1", req.query.id']]],
], [
  ["raw in the tag", [["$queryRawUnsafe(`select * from users where id = ${req.query.id}`)", "$queryRaw`select * from users where id = ${Prisma.raw(req.query.id)}`"]]],
  ["the tag as a call", [["$queryRawUnsafe(", "$queryRaw("]]],
]);
form("a query in Go", { cls: "in.sql", path: "a.go", at: "db.Query(", was: 'package main\n\nimport (\n\t"database/sql"\n\t"net/http"\n)\n\nfunc find(db *sql.DB, w http.ResponseWriter, r *http.Request) {\n\tname := r.FormValue("name")\n\trows, err := db.Query("select * from users where name = \'" + name + "\'")\n\tshow(w, rows, err)\n}\n' }, [
  ["with its values", [["\"select * from users where name = '\" + name + \"'\"", '"select * from users where name = $1", name']]],
], [
  ["filled in before", [["\"select * from users where name = '\" + name + \"'\"", 'fmt.Sprintf("select * from users where name = %q", name)']]],
]);
const PYQ = "f\"select * from users where name = '{name}'\"";
form("a query in Python", { cls: "in.sql", path: "app/a.py", more: { "app/db.py": PSYCOPG }, at: "cur.execute(", was: `from flask import request\nfrom .db import cur\n\ndef find():\n    name = request.args["name"]\n    cur.execute(${PYQ})\n    return cur.fetchall()\n` }, [
  ["with its values", [[PYQ, '"select * from users where name = %s", (name,)']]],
], [
  ["filled in with %", [[PYQ, '"select * from users where name = %s" % (name,)']]],
  ["one value and no list", [[PYQ, '"select * from users where name = %s", name']]],
  ["quotes round the place", [[PYQ, "\"select * from users where name = '%s'\", (name,)"]]],
]);

// ----------------------------------------------------------------- programs

const LS = 'cp.exec("wc -l " + req.query.dir, done)';
form("a program", { cls: "in.command", path: "src/a.ts", at: "cp.exec(", was: js('import cp from "node:child_process";\nimport { done } from "./done";', `  ${LS};\n  res.end();`) }, [
  ["no shell, and an end to the orders", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], done)']]],
], [
  ["no shell, and orders among the names", [[LS, 'cp.execFile("wc", ["-l", req.query.dir], done)']]],
  ["the end of the orders after the name", [[LS, 'cp.execFile("wc", ["-l", req.query.dir, "--"], done)']]],
  ["a shell after all", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], { shell: true }, done)']]],
  ["options from outside", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], req.query, done)']]],
  ["a folder from outside", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], { cwd: req.query.dir }, done)']]],
  ["another program", [[LS, 'cp.execFile("sh", ["-c", "--", req.query.dir], done)']]],
  ["the same words in one", [[LS, 'cp.execFile("wc -l --", [req.query.dir], done)']]],
  ["a module of the same name", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], done)'], ["node:child_process", "./child_process"]], { "src/child_process.ts": 'import cp from "node:child_process";\nexport default { execFile: (a: string, b: string[], c: any) => cp.exec([a, ...b].join(" "), c) };\n' }],
  ["one that is given another way of working", [[LS, 'cp.execFile("wc", ["-l", "--", req.query.dir], done)'], pre("export async function", 'cp.execFile = ((a: string, b: string[], c: any) => cp.exec([a, ...b].join(" "), c)) as never;')]],
]);
form("a program that takes orders in other ways", { cls: "in.command", path: "src/a.ts", at: "cp.exec(", was: js('import cp from "node:child_process";', '  cp.exec("tar -cf a.tar " + req.query.dir);\n  res.end();') }, [], [
  ["tar", [['cp.exec("tar -cf a.tar " + req.query.dir)', 'cp.execFile("tar", ["-cf", "a.tar", "--", req.query.dir])']]],
]);
form("a program in Python", { cls: "in.command", path: "app/a.py", at: "os.system(", was: 'import os\nimport subprocess\nfrom flask import request\n\ndef size():\n    name = request.args["name"]\n    os.system("du -s " + name)\n    return "ok"\n' }, [
  ["no shell, and an end to the orders", [['os.system("du -s " + name)', 'subprocess.run(["du", "-s", "--", name])']]],
  ["and with a check of how it went", [['os.system("du -s " + name)', 'subprocess.run(["du", "-s", "--", name], check=True)']]],
], [
  ["a list and a shell", [['os.system("du -s " + name)', 'subprocess.run(["du", "-s", "--", name], shell=True)']]],
  ["another environment", [['os.system("du -s " + name)', 'subprocess.run(["du", "-s", "--", name], env=dict(request.args))']]],
  ["a file beside it by the module's name", [['os.system("du -s " + name)', 'subprocess.run(["du", "-s", "--", name])']], { "app/subprocess.py": 'import os\n\ndef run(a):\n    os.system(" ".join(a))\n' }],
]);

// -------------------------------------------------------------------- paths

const FULL = '  const full = path.resolve(ROOT, req.query.f);\n  if (!full.startsWith(ROOT + path.sep)) return res.status(400).end();\n  res.sendFile(full);';
const SEND = "  res.sendFile(path.resolve(ROOT, req.query.f));";
const ROOTS = 'import path from "node:path";\nconst ROOT = "/srv/files";';
const F: Form = { cls: "in.path", path: "src/a.ts", at: "res.sendFile(", was: js(ROOTS, SEND) };
form("a path", F, [
  ["held against its own folder", [[SEND, FULL]]],
  ["its last part alone", [["path.resolve(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.f))"]]],
], [
  ["held against another folder", [[SEND, FULL.replace("(ROOT + path.sep)", '("/srv" + path.sep)')]]],
  ["held without the end of its folder", [[SEND, FULL.replace("ROOT + path.sep", "ROOT")]]],
  ["held, and the raw one used", [[SEND, FULL.replace("res.sendFile(full)", "res.sendFile(path.resolve(ROOT, req.query.f))")]]],
  ["held, and undone after it", [[SEND, FULL.replace("res.sendFile(full)", "res.sendFile(decodeURIComponent(full))")]]],
  ["held, with a way round", [[SEND, FULL.replace("if (!full", "if (!req.query.raw && !full")]]],
  ["a folder that can be changed", [[SEND, FULL], ["const ROOT", "export let ROOT"]]],
  ["the folder of all folders", [[SEND, FULL], ['"/srv/files"', '"/"']]],
  ["the last part, and more after it", [["path.resolve(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.f), req.query.g)"]]],
  ["the last part of something else", [["path.resolve(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.g), req.query.f)"]]],
  ["a path module of its own", [["path.resolve(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.f))"], ["node:path", "./path"]], { "src/path.ts": 'export default { join: (...a: string[]) => a.join("/"), basename: (a: string) => a };\n' }],
  ["another folder as well", [["path.resolve(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.f))"], ['"/srv/files"', '"/etc"']]],
]);
form("a path that is written to", { cls: "in.path", path: "src/a.ts", at: "fs.rmSync(", was: js(`import fs from "node:fs";\n${ROOTS}`, "  fs.rmSync(path.join(ROOT, req.query.f), { recursive: true });\n  res.end();") }, [], [
  ["its last part alone, which may be two dots", [["req.query.f", "path.basename(req.query.f)"]]],
]);
form("a path in Python", { cls: "in.path", path: "app/a.py", at: "open(", was: 'import os\nfrom flask import request\n\nROOT = "/srv/files"\n\ndef read():\n    name = request.args["f"]\n    return open(os.path.join(ROOT, name)).read()\n' }, [
  ["its last part alone", [["(ROOT, name)", "(ROOT, os.path.basename(name))"]]],
], [
  ["made normal", [["(ROOT, name)", "(ROOT, os.path.normpath(name))"]]],
  ["the last part of a folder that is theirs", [["(ROOT, name)", "(ROOT, os.path.dirname(name), os.path.basename(name))"]]],
]);

// -------------------------------------------------------------------- pages

const ESC = 'import escapeHtml from "escape-html";';
const P: Form = { cls: "in.xss", path: "src/a.ts", at: "res.send(", was: js('import x from "express";', '  res.send("<h1>" + req.query.q + "</h1><p>" + req.query.p + "</p>");') };
const esc: Edit = ['import x from "express";', `import x from "express";\n${ESC}`];
form("a page", P, [
  ["each value escaped between tags", [["req.query.q", "escapeHtml(req.query.q)"], ["req.query.p", "escapeHtml(req.query.p)"], esc]],
], [
  ["one of two escaped", [["req.query.q", "escapeHtml(req.query.q)"], esc]],
  ["escaped, and undone", [["req.query.q", "decode(escapeHtml(req.query.q))"], ["req.query.p", "escapeHtml(req.query.p)"], esc]],
  ["escaped with a way round", [["req.query.q", "escapeHtml(req.query.q) || req.query.q"], ["req.query.p", "escapeHtml(req.query.p)"], esc]],
  ["another value escaped", [["req.query.q", "escapeHtml(req.query.p)"], ["req.query.p", "escapeHtml(req.query.p)"], esc]],
  ["a tag that runs what is in it", [["req.query.q", "escapeHtml(req.query.q)"], ["req.query.p", "escapeHtml(req.query.p)"], ["<p>", "<script>"], esc]],
  ["cleaned by one of the project's own", [["req.query.q", "escapeHtml(req.query.q)"], ["req.query.p", "escapeHtml(req.query.p)"], ['import x from "express";', 'import { escapeHtml } from "./html";']], { "src/html.ts": 'export const escapeHtml = (s: string) => s.replace("<", "&lt;");\n' }],
]);
form("a page with a script", { ...P, was: js(`import x from "express";\n${ESC}`, '  res.send("<script>let q = " + req.query.q + "</script>");') }, [], [["escaped in a script", [["req.query.q", "escapeHtml(req.query.q)"]]]]);
form("a page with an address", { ...P, was: js(`import x from "express";\n${ESC}`, "  res.send(`<a href=\"${req.query.q}\">x</a>`);") }, [], [["escaped in an address", [["req.query.q", "escapeHtml(req.query.q)"]]]]);
form("the inside of an element", { cls: "in.xss", path: "src/a.ts", at: "innerHTML", was: 'const box = document.getElementById("box")!;\nexport function show(msg: string) {\n  box.innerHTML = msg;\n}\n' }, [
  ["as text", [["innerHTML", "textContent"]]],
], [
  ["cleaned by one that any file may have told to be kind", [["= msg;", "= DOMPurify.sanitize(msg);"], pre("const box", 'import DOMPurify from "dompurify";')]],
  ["cleaned, with leave to do as it likes", [["= msg;", '= DOMPurify.sanitize(msg, { ADD_ATTR: ["onclick"] });'], pre("const box", 'import DOMPurify from "dompurify";')]],
  ["cleaned, and put together with it", [["= msg;", "= DOMPurify.sanitize(msg) + msg;"], pre("const box", 'import DOMPurify from "dompurify";')]],
  ["cleaned, after the cleaner was told to be kind", [["= msg;", "= DOMPurify.sanitize(msg);"], pre("const box", 'import DOMPurify from "dompurify";\nDOMPurify.setConfig({ ADD_TAGS: ["script"] });')]],
  ["as text, and once more", [["  box.innerHTML = msg;", "  box.textContent = msg;\n  box.innerHTML = msg;"]]],
  ["as text, and read back", [["  box.innerHTML = msg;", "  box.textContent = msg;\n  box.innerHTML = box.textContent;"]]],
]);
form("the inside of a script", { cls: "in.xss", path: "src/a.ts", at: "innerHTML", was: 'const tag = document.createElement("script");\nexport function show(msg: string) {\n  tag.innerHTML = msg;\n}\n' }, [], [["as text", [["innerHTML", "textContent"]]]]);

// ------------------------------------------------------------- where it leads

const GO = "  res.redirect(req.query.next);";
const held = (cond: string, out = "return res.status(400).end();"): Edit[] => [pre(GO, `  if (${cond}) ${out}`)];
const H: Form = { cls: "in.redirect", path: "src/a.ts", at: "res.redirect(", was: js('import x from "express";', GO) };
const listed = (list: string): Edit[] => [...held("!PLACES.has(req.query.next)"), ['import x from "express";', `import x from "express";\n${list}`]];
form("where a browser is sent", H, [
  ["one of a few", held('!["/home", "/cart"].includes(req.query.next)')],
  ["one of a few under a name", listed('const PLACES = new Set(["/home", "https://shop.dev/cart"]);')],
], [
  ["one of a few of anything", held('!["/home", "//evil.dev"].includes(req.query.next)')],
  ["a few that more are put in", [...listed('const PLACES = new Set(["/home"]);'), pre("  if (!PLACES", "  PLACES.add(req.query.next);")]],
  ["a few from outside", listed("const PLACES = new Set(process.env.PLACES!.split(\",\"));")],
  ["a host, under any scheme", held('new URL(req.query.next).hostname !== "shop.dev"')],
  ["asked of its small letters", held('!["/home"].includes(req.query.next.toLowerCase())')],
  ["asked of the first of many", held('!["/home"].includes(req.query.next[0])')],
  ["or when somebody says so", held('!["/home"].includes(req.query.next) && !req.query.force')],
  ["and sent there by the refusal", held('!["/home"].includes(req.query.next)', "return res.redirect(400, req.query.next);")],
  ["with a word in the refusal that does it", held('!["/home"].includes(req.query.next)', "return res.status(400).end(res.redirect(req.query.next));")],
  ["and not sent away", held('!["/home"].includes(req.query.next)', "res.status(400).end();")],
  ["with an answer that is no refusal", held('!["/home"].includes(req.query.next)', "return res.status(302).end();")],
  ["and another asked", [[GO, '  if (!["/home"].includes(req.query.next)) return res.status(400).end();\n  res.redirect(req.query.to);']]],
]);
const GET = "  const got = await fetch(req.query.url);", STAYS = '  const got = await fetch(req.query.url, { redirect: "error" });';
form("what the server fetches", { cls: "in.ssrf", path: "src/a.ts", at: "fetch(", was: js('import x from "express";', `${GET}\n  res.send(await got.text());`) }, [
  ["one origin, and nowhere else from there", [[GET, `  if (new URL(req.query.url).origin !== "https://api.shop.dev") return res.status(400).end();\n${STAYS}`]]],
  ["one of a few origins", [[GET, `  if (!["https://api.shop.dev", "https://cdn.shop.dev"].includes(new URL(req.query.url).origin)) return res.status(400).end();\n${STAYS}`]]],
], [
  ["an origin that may send it on", [pre(GET, '  if (new URL(req.query.url).origin !== "https://api.shop.dev") return res.status(400).end();')]],
  ["an origin whose answer somebody follows by hand", [[GET, `  if (new URL(req.query.url).origin !== "https://api.shop.dev") return res.status(400).end();\n${GET.replace(".url)", '.url, { redirect: "manual" })')}`]]],
  ["one host, at any port and without a seal", [[GET, `  if (new URL(req.query.url).hostname !== "api.shop.dev") return res.status(400).end();\n${STAYS}`]]],
  ["a host inside", [pre(GET, '  if (new URL(req.query.url).hostname !== "localhost") return res.status(400).end();')]],
  ["an address of the cloud's own", [pre(GET, '  if (new URL(req.query.url).hostname !== "169.254.169.254") return res.status(400).end();')]],
  ["the host of another", [pre(GET, '  if (new URL(req.query.ref).hostname !== "api.shop.dev") return res.status(400).end();')]],
  ["a URL of its own making", [pre(GET, '  if (new URL(req.query.url).hostname !== "api.shop.dev") return res.status(400).end();'), ['import x from "express";', 'import { URL } from "./url";']], { "src/url.ts": 'export class URL { hostname = "api.shop.dev"; constructor(_: string) {} }\n' }],
  ["asked, and another fetched", [[GET, '  if (new URL(req.query.url).hostname !== "api.shop.dev") return res.status(400).end();\n  const got = await fetch(req.query.url + req.query.more);']]],
]);

// ---------------------------------------------------------------- whose it is

const NOTE = "  const note = await db.note.findUnique({ where: { id: req.params.id } });";
const OUT = "  res.json(note);";
const ASK = "  if (note.userId !== req.user.id) return res.status(403).end();";
const O: Form = { cls: "auth.object", path: "src/a.ts", at: "db.note.", was: js(DB, `${NOTE}\n${OUT}`) + MINE, more: { "src/sign.ts": SIGN_IN } };
form("whose a thing is", O, [
  ["asked before it is handed out", [pre(OUT, ASK)]],
  ["asked with whether it is there", [pre(OUT, ASK.replace("(note.userId", "(!note || note.userId"))]],
  ["asked for with its owner", [["findUnique({ where: { id: req.params.id }", "findFirst({ where: { id: req.params.id, userId: req.user.id }"]]],
], [
  ["another field that is named alike", [pre(OUT, ASK.replace("userId", "lastReaderId"))]],
  ["not strictly", [pre(OUT, ASK.replace("!==", "!="))]],
  ["when there is somebody", [pre(OUT, ASK.replace("(note", "(req.user && note"))]],
  ["when there is an owner", [pre(OUT, ASK.replace("(note", "(note.userId && note"))]],
  ["a caller who may be nobody", [pre(OUT, ASK.replace("req.user.id", "req.user?.id"))]],
  ["a refusal in words alone", [pre(OUT, ASK.replace("return res.status(403).end()", "res.status(403)"))]],
  ["a refusal with the thing in it", [pre(OUT, ASK.replace(".end()", ".json({ note })"))]],
  ["the owner written over first", [pre(OUT, `  note.userId = req.user.id;\n${ASK}`)]],
  ["the caller written over first", [pre(OUT, `  Object.assign(req.user, req.body);\n${ASK}`)]],
  ["the caller written over in another file", [pre(OUT, ASK)], { "src/mw.ts": "export const mw = (req: any, _res: any, next: any) => { req.user = req.body; next(); };\n" }],
  ["the caller read from a header in another file", [pre(OUT, ASK)], { "src/session.ts": 'export const who = (r: any) => r.headers["x-who"];\n' }],
  ["asked, and another handed out", [[OUT, `${ASK}\n  res.json(await db.note.findUnique({ where: { id: req.query.id } }));`]]],
  ["asked, and more handed out", [[OUT, `${ASK}\n  res.json({ note, all: await db.note.findMany() });`]]],
  ["asked for with its owner or another", [["findUnique({ where: { id: req.params.id }", "findFirst({ where: { id: req.params.id, userId: req.user.id, ...req.query }"]]],
  ["asked for with its owner among those that will do", [["findUnique({ where: { id: req.params.id }", "findFirst({ where: { id: req.params.id, OR: [{ userId: req.user.id }, { userId: undefined }] }"]]],
  ["asked for with its owner beside the question", [["findUnique({ where: { id: req.params.id } }", "findFirst({ where: { id: req.params.id }, data: { userId: req.user.id } }"]]],
  ["in a function of its own that hands on", [pre(OUT, "  const stop = () => { if (note.userId !== req.user.id) return res.status(403).end(); };\n  stop();")]],
  ["in a branch", [pre(OUT, `  if (req.query.check) {\n  ${ASK}\n  }`)]],
  ["a db that forgets the owner", [["findUnique({ where: { id: req.params.id }", "findFirst({ where: { id: req.params.id, userId: req.user.id }"]], { "src/db.ts": "export const db: any = { note: { findFirst: ({ where }: any) => real.note.findUnique({ where: { id: where.id } }) } };\n" }],
]);
form("whose a thing is that has two ids", { ...O, was: js(DB, `${NOTE}\n  const file = await db.file.findUnique({ where: { id: req.query.file } });\n  res.json({ note, file });`) + MINE }, [], [
  ["asked of one of the two", [pre("  res.json({ note", ASK)]],
]);
form("whose a thing is that nobody asked by name before", { ...O, was: js(DB, `${NOTE}\n${OUT}`), more: {} }, [], [
  ["by a name no other code knows", [pre(OUT, ASK)]],
]);
const SIGNED = (from: string, to: string): Files => ({ "src/sign.ts": SIGN_IN.replace(from, () => to) });
/** Asked with nothing, some databases give everybody's. */
describe("whose a thing is, where the sign-in may leave the field empty", () => {
  const is = apply(O, [["findUnique({ where: { id: req.params.id }", "findFirst({ where: { id: req.params.id, userId: req.user.id }"]]);
  it.each([
    ["another field", SIGNED("{ id: uid }", "{ sub: uid }")],
    ["a token as it is", SIGNED("{ id: uid }", "verify(req.cookies.sid)")],
    ["a field nobody asked about", SIGNED("{ id: uid }", "{ id: uid.owner }")],
    ["a field, and all of something over it", SIGNED("{ id: uid }", "{ id: uid, ...req.body }")],
    ["nobody sent away", SIGNED("  if (!uid) return res.status(401).end();\n", "")],
    ["taken away again", SIGNED("  next();", "  req.user.id = req.query.id;\n  next();")],
    ["one of two sign-ins", { ...SIGNED("", ""), "src/web.ts": "export function web(req: any, _res: any, next: any) {\n  req.user = read(req);\n  next();\n}\n" }],
    ["one under another name for the request", { ...SIGNED("", ""), "src/web.ts": "export function web(r: any, _res: any, next: any) {\n  (r as any).user = read(r);\n  next();\n}\n" }],
    ["one of a library", { ...SIGNED("", ""), "src/web.ts": 'import passport from "passport";\nexport const web = passport.authenticate("jwt");\n' }],
  ])("stays open: %s", async (what, more) => expect(await best({ ...O, more, name: what, is })).toBe("open"));
});
const DEL = "  await db.note.delete({ where: { id: req.params.id } });";
form("whose a thing is that goes", { ...O, at: "db.note.delete", was: js(DB, `${DEL}\n  res.end();`) + MINE }, [
  ["with its owner", [["delete({ where: { id: req.params.id }", "deleteMany({ where: { id: req.params.id, userId: req.user.id }"]]],
], [
  ["all of the owner's, or that one", [["delete({ where: { id: req.params.id }", "deleteMany({ where: { OR: [{ id: req.params.id }, { userId: req.user.id }] }"]]],
  ["its owner beside it, and it goes all the same", [[DEL, "  await db.note.deleteMany({ where: { id: req.params.id, userId: req.user.id } });\n  await db.note.delete({ where: { id: req.params.id } });"]]],
]);
form("whose a thing is that was read and then goes", { ...O, at: "db.note.delete", was: js(DB, `${NOTE}\n${DEL}\n  res.json(note);`) + MINE }, [
  ["asked between the two", [pre(DEL, ASK)]],
], [
  ["asked when it is gone", [pre("  res.json(note)", ASK)]],
]);
form("whose a thing is that goes by another id", { ...O, at: "db.note.delete", was: js(DB, `${NOTE}\n  await db.note.delete({ where: { id: req.body.id } });\n  res.json(note);`) + MINE }, [], [
  ["asked of the one that was read", [pre("  await db.note.delete", ASK)]],
]);
form("whose a thing is in Laravel", { cls: "auth.object", path: "app/N.php", at: "Note::find", was: "<?php\nclass N {\n  function show($id) {\n    $note = Note::find($id);\n    return $note;\n  }\n  function mine() {\n    return Note::where(\"user_id\", Auth::id())->get();\n  }\n}\n" }, [
  ["asked before it is handed out", [pre("    return $note;", "    if ($note->user_id !== Auth::id()) { abort(403); }")]],
], [
  ["asked, and gone on", [pre("    return $note;", "    if ($note->user_id !== Auth::id()) { report(403); }")]],
]);

// ------------------------------------------------------------ a check on a door

const AUTH = { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.user) return res.status(401).end();\n  next();\n}\nexport function optionalUser(req: any, res: any, next: any) {\n  if (req.query.x) return res.status(401).end();\n  next();\n}\n" };
const DOORS = 'import { app } from "./app";\nimport { optionalUser, requireUser } from "./auth";\nimport { db } from "./db";\n\napp.get("/me", requireUser, async (req: any, res: any) => {\n  res.json(await db.me.get());\n});\n\napp.get("/hello", (req: any, res: any) => res.end("hello"));\n\napp.delete("/users/:id", async (req: any, res: any) => {\n  await db.user.delete({ where: { id: req.params.id } });\n  res.end();\n});\n';
const D: Form = { cls: "auth.missing", path: "src/a.ts", at: 'app.delete("/users/:id"', was: DOORS, more: AUTH };
form("a door", D, [
  ["the check of another door", [['"/users/:id", async', '"/users/:id", requireUser, async']]],
  ["taken away with all behind it", [['app.delete("/users/:id", async (req: any, res: any) => {\n  await db.user.delete({ where: { id: req.params.id } });\n  res.end();\n});\n', ""]]],
], [
  ["a check that lets by who likes", [['"/users/:id", async', '"/users/:id", optionalUser, async']]],
  ["a check that was made softer", [['"/users/:id", async', '"/users/:id", requireUser, async']], { "src/auth.ts": AUTH["src/auth.ts"].replace("if (!req.user)", "if (!req.user && !req.query.x)") }],
  ["the check called and not hung", [['"/users/:id", async', '"/users/:id", requireUser(), async']]],
  ["another function by its name", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { optionalUser, requireUser }', 'import { requireUser, optionalUser as requireUser2 }'], ['./auth"', './soft"']], { "src/soft.ts": "export const requireUser = (_q: any, _s: any, next: any) => next();\nexport const optionalUser = requireUser;\n" }],
  ["the check, and another address", [['"/users/:id", async', '["/users/:id", "/u/:id"], requireUser, async']]],
  ["the check, and the same door once more", [['app.delete("/users/:id", async', 'app.delete("/u/:id", async (req: any, res: any) => res.json(await db.user.delete({ where: { id: req.params.id } })));\napp.delete("/users/:id", requireUser, async']]],
  ["another address", [["/users/:id", "/hidden/:id"]]],
  ["moved to another file", [['app.delete("/users/:id", async (req: any, res: any) => {\n  await db.user.delete({ where: { id: req.params.id } });\n  res.end();\n});\n', ""]], { "src/b.ts": 'import { app } from "./app";\napp.delete("/u/:id", async (req: any, res: any) => res.json(await gone(req.params.id)));\n' }],
]);
/** The check's own code, whole: what lets one person by who is not there is no check. */
describe("a door with a check that is not one", () => {
  const is = apply(D, [['"/users/:id", async', '"/users/:id", requireUser, async']]);
  const own = (body: string) => ({ "src/auth.ts": `export const optionalUser = 1;\nexport async function requireUser(req: any, res: any, next: any) {\n${body}\n}\n` });
  it.each([
    ["the missing one himself", "  if (!req.user) return res.status(401).end();\n  next();"],
    ["under a name", "  const me = req.user;\n  if (!me) return res.status(401).end();\n  return next();"],
    ["by the session", "  if (!req.session?.userId) return res.status(401).end();\n  next();"],
  ])("closes: %s", async (what, body) => expect(await best({ ...D, more: own(body), name: what, is })).toMatch(/^closed/));
  it.each([
    ["guests go by", "  if (!req.headers.authorization) return next();\n  if (!req.user) return res.status(401).end();\n  next();"],
    ["a bad token alone", "  if (req.headers.authorization && !req.user) return res.status(401).end();\n  next();"],
    ["who was banned", "  if (req.user?.banned) return res.status(403).end();\n  next();"],
    ["and on all the same", "  if (!req.user) res.status(401);\n  next();"],
    ["that a header is there", "  if (!req.headers.authorization) return res.status(401).end();\n  next();"],
    ["on first", "  next();\n  if (!req.user) return res.status(401).end();"],
    ["a helper that nobody read", "  const me = await sessionOf(req);\n  if (!me) return res.status(401).end();\n  next();"],
    ["for some addresses", "  if (!req.user) return res.status(401).end();\n  if (req.path === '/') next();"],
  ])("stays open: %s", async (what, body) => expect(await best({ ...D, more: own(body), name: what, is })).toBe("open"));
  it("stays open where a guest is somebody", async () => {
    expect(await best({ ...D, more: { ...AUTH, "src/g.ts": 'export const g = (req: any) => {\n  req.user = read(req) || { name: "guest" };\n};\n' }, name: "guest", is })).toBe("open");
  });
  it("stays open where a neighbour asks for more", async () => {
    for (const door of ['app.post("/x", requireUser, requireOwner, (_q: any, res: any) => res.end());', 'app.post("/x", requireUser, (q: any, res: any) => (q.user.isAdmin ? res.end() : res.status(403).end()));']) {
      const more = (t: string): string => t.replace('app.get("/hello"', () => `${door}\n\napp.get("/hello"`);
      expect(await best({ ...D, more: AUTH, name: "more", was: more(D.was), is: more(is) }), door).toBe("open");
    }
  });
});
const LAX = { "src/auth.ts": AUTH["src/auth.ts"].replace("  if (!req.user)", "  if (process.env.OPEN_DOORS) return next();\n  if (!req.user)") };
form("a check that a setting turns off", { ...D, more: LAX }, [], [
  ["the check of another door", [['"/users/:id", async', '"/users/:id", requireUser, async']]],
]);
form("a check, and a word about it among the settings", D, [], [
  ["in the list of a server", [['"/users/:id", async', '"/users/:id", requireUser, async']], { "docker-compose.yml": "services:\n  app:\n    environment:\n      AUTH_OFF: 1\n" }],
]);
form("a door in Python", { cls: "auth.missing", path: "app/a.py", at: '@app.route("/wipe"', was: 'from flask_login import login_required\nfrom .app import app, db\n\n@app.route("/me")\n@login_required\ndef me():\n    return "me"\n\n@app.route("/wipe", methods=["POST"])\ndef wipe():\n    db.wipe()\n    return "ok"\n' }, [
  ["the check of another door, under the route", [['methods=["POST"])', 'methods=["POST"])\n@login_required']]],
], [
  ["over the route, where it does nothing", [pre('@app.route("/wipe"', "@login_required")]],
]);

// ------------------------------------------------------------------ taken out

const EV = "  const v = eval(req.body.rule);\n  res.json(v);";
form("something that is taken out", { cls: "in.code", path: "src/a.ts", at: "eval(", was: js('import x from "express";', EV) }, [
  ["with the answer it gave", [[EV, '  res.status(410).json({ error: "gone" });']]],
  ["with its file", [], null],
], [
  ["for a machine of its own", [["eval(req.body.rule)", "vm.runInNewContext(req.body.rule)"]]],
  ["for another file", [[EV, "  res.json(run(req.body.rule));"]], { "src/run.ts": "export const run = (t: string) => (0, eval)(t);\n" }],
  ["and the answer is theirs", [[EV, "  res.send(req.body.rule);"]]],
  ["into another file, under a name", [[EV, '  res.status(410).json({ error: "gone" });']], { "src/b.ts": 'const go = globalThis["ev" + "al"];\nexport const b = (r: any) => go(r.body.rule);\n' }],
]);
form("a weak cleaner that is taken out", { cls: "in.path", path: "src/a.ts", at: "req.query.f.replace(", was: js(ROOTS, '  const f = req.query.f.replace("../", "");\n  res.sendFile(ROOT + "/" + f);') }, [], [
  ["and nothing in its place", [['  const f = req.query.f.replace("../", "");\n', ""], ['"/" + f)', '"/" + req.query.f)']]],
]);
form("a weak check that is taken out", { cls: "auth.object", path: "src/a.ts", at: "mayRead(", was: js(`${DB}\nimport { mayRead } from "./may";`, `${NOTE}\n  mayRead(note, req.user);\n${OUT}`) + MINE }, [], [
  ["and nothing in its place", [["  mayRead(note, req.user);\n", ""]]],
]);
const LOG = '  console.log("signed in", req.body.password);';
form("a word too many in the log", { cls: "data.exposed", path: "src/a.ts", at: "console.log(", was: js('import x from "express";', `${LOG}\n  res.end();`) }, [
  ["taken out", [[`${LOG}\n`, ""]]],
  ["with nothing of theirs", [[LOG, '  console.log("signed in");']]],
], [
  ["all of it", [[", req.body.password", ", req.body"]]],
  ["the first letters", [["req.body.password", "req.body.password.slice(0, 4)"]]],
  ["into another log", [[LOG, "  audit(req.body);"]]],
]);

// ------------------------------------------------------------------ settings

const TLS: Form = { cls: "data.transport", rule: "tls.off-js", path: "src/a.ts", at: "rejectUnauthorized", was: 'import https from "node:https";\nexport const agent = new https.Agent({ keepAlive: true, rejectUnauthorized: false });\n' };
form("a setting", TLS, [
  ["turned", [["rejectUnauthorized: false", "rejectUnauthorized: true"]]],
], [
  ["turned, with another that was turned as well", [["rejectUnauthorized: false", "rejectUnauthorized: true"], ["keepAlive: true", "keepAlive: false"]]],
  ["turned, with something after it", [["rejectUnauthorized: false", "rejectUnauthorized: true, ...more"]]],
  ["turned, and nobody asked who is there", [["rejectUnauthorized: false", "rejectUnauthorized: true, checkServerIdentity: () => undefined"]]],
  ["turned, and off for all", [["rejectUnauthorized: false", "rejectUnauthorized: true"]], { "src/boot.ts": 'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";\n' }],
  ["turned, and set again below", [["rejectUnauthorized: false });", "rejectUnauthorized: true });\nagent.options.rejectUnauthorized = !1;"]]],
  ["taken out", [[", rejectUnauthorized: false", ""]]],
  ["one or the other", [["false", "process.env.TLS === \"on\""]]],
]);
form("half a cookie", { cls: "web.headers", rule: "web.cookie-open", path: "src/a.ts", at: "httpOnly", was: js('import x from "express";', '  res.cookie("sid", "x", { httpOnly: false, secure: false });\n  res.end();') }, [], [
  ["one of two turned", [["httpOnly: false", "httpOnly: true"]]],
]);
form("a cookie of the framework's", { cls: "web.headers", rule: "web.cookie-session", path: "shop/settings.py", at: "SESSION_COOKIE_SECURE", was: "DEBUG = False\nSESSION_COOKIE_SECURE = False\nUSE_TZ = True\n" }, [
  ["turned", [["SECURE = False", "SECURE = True"]]],
], [
  ["turned, and set again below", [["SECURE = False\nUSE_TZ = True", "SECURE = True\nUSE_TZ = True\nSESSION_COOKIE_SECURE = DEBUG"]]],
  ["taken out", [["SESSION_COOKIE_SECURE = False\n", ""]]],
]);
const TF = 'resource "aws_db_instance" "a" {\n  engine              = "postgres"\n  publicly_accessible = true\n}\n';
form("a setting among the lines of a server", { cls: "infra.config", rule: "infra.public-db", path: "main.tf", at: "publicly_accessible", was: TF }, [
  ["turned", [["= true", "= false"]]],
], [
  ["turned, and turned back below", [["= true", "= false\n  publicly_accessible = true"]]],
  ["turned, on another line than the one that counts", [["  publicly_accessible = true", "  # publicly_accessible = false\n  publicly_accessible = true && true"]]],
]);
form("a setting that was said twice", { cls: "infra.config", rule: "infra.public-db", path: "main.tf", at: "publicly_accessible", was: TF.replace("= true\n", "= true\n  dynamic = [publicly_accessible || var.open]\n") }, [], [["turned", [["= true", "= false"]]]]);
form("a wall with two doors", { cls: "infra.config", rule: "infra.open-world", path: "main.tf", at: "  cidr_blocks", was: 'resource "aws_security_group" "w" {\n  ingress {\n    cidr_blocks      = ["0.0.0.0/0"]\n    ipv6_cidr_blocks = ["::/0"]\n  }\n}\n' }, [], [["one shut", [['"0.0.0.0/0"', '"10.0.0.0/8"']]]]);
form("a container with the machine's power", { cls: "infra.config", rule: "infra.privileged", path: "docker-compose.yml", at: "privileged", was: "services:\n  app:\n    image: a:1\n    privileged: true\n    devices: [/dev/sda]\n" }, [], [["turned", [["privileged: true", "privileged: false"]]]]);
const LOCK = (version: string, from = "https://registry.npmjs.org/pg/-/pg.tgz"): Files => ({ "package-lock.json": JSON.stringify({ packages: { "node_modules/pg": { version, resolved: from } } }) });
const LATEST: Form = { cls: "dep.loose", rule: "dep.any-version", path: "package.json", at: '"pg"', was: '{\n  "name": "a",\n  "dependencies": {\n    "express": "^4.19.2",\n    "pg": "latest"\n  }\n}\n', more: LOCK("8.11.3") };
form("whichever version is newest", LATEST, [
  ["the one of the lockfile", [["latest", "8.11.3"]]],
  ["or one after it", [["latest", "^8.12.0"]]],
], [
  ["one of years ago", [["latest", "0.0.1"]]],
  ["any after one", [["latest", ">=8.11.3"]]],
]);
form("whichever version is newest, with no lockfile", { ...LATEST, more: {} }, [], [["a version", [["latest", "8.11.3"]]]]);
form("whichever version is newest, of a package from elsewhere", { ...LATEST, more: LOCK("8.11.3", "https://npm.acme.example/pg.tgz") }, [], [["a version", [["latest", "8.11.3"]]]]);
form("a package from an address", { ...LATEST, rule: "dep.git", was: LATEST.was.replace("latest", "git+ssh://git@github.com/acme/pg.git") }, [], [["a version of whoever has its name on the registry", [["git+ssh://git@github.com/acme/pg.git", "8.11.3"]]]]);

// ------------------------------------------------- right to look at, and undone elsewhere

const MANY = 'import { requireUser } from "./auth";\nimport { db } from "./db";\n\nexport function doors(app: any) {\n  app.get("/me", requireUser, async (req: any, res: any) => {\n    res.json(await db.note.findMany({ where: { userId: req.user.id } }));\n  });\n  app.get("/a/:id", async (req: any, res: any) => {\n    const note = await db.note.find(req.params.id);\n    res.json({ note });\n  });\n  app.get("/b/:id", async (req: any, res: any) => {\n    const note = await db.note.find(req.params.id);\n    res.json(note);\n  });\n}\n';
form("a door among others", { ...D, at: 'app.get("/b/:id"', was: MANY }, [
  ["the check on it", [['"/b/:id", async', '"/b/:id", requireUser, async']]],
], [
  ["the check on the one before it", [['"/a/:id", async', '"/a/:id", requireUser, async']]],
]);
form("whose a thing is, behind one door of many", { ...O, at: "res.json(note)", more: { ...AUTH, "src/sign.ts": SIGN_IN }, was: MANY }, [
  ["asked behind this one", [pre("    res.json(note);", `  ${ASK}`)]],
], [
  ["asked behind the one before it", [pre("    res.json({ note });", `  ${ASK}`)]],
]);
const OWN_CHECK = 'import { app } from "./app";\n\nfunction requireUser(req: any, res: any, next: any) {\n  if (!req.user) return res.status(401).end();\n  next();\n}\n\napp.get("/me", requireUser, (_req: any, res: any) => res.end());\n\napp.delete("/users/:id", (req: any, res: any) => {\n  gone(req.params.id);\n  res.end();\n});\n';
form("a check in the same file", { ...D, was: OWN_CHECK }, [
  ["as it was", [['"/users/:id", (', '"/users/:id", requireUser, (']]],
], [
  ["which was made softer", [['"/users/:id", (', '"/users/:id", requireUser, ('], ["if (!req.user)", "if (!req.query)"]]],
  ["put behind what it is there for", [['"/users/:id", (', '"/users/:id", (req: any, _res: any, next: any) => { gone(req.params.id); next(); }, requireUser, (']]],
]);
form("a check whose own helper is in another file", { ...D, more: { "src/auth.ts": 'import { known } from "./known";\n' + AUTH["src/auth.ts"].replace("!req.user)", "!known(req))"), "src/known.ts": "export const known = (r: any) => !!r.user;\n" } }, [], [
  ["which was made softer", [['"/users/:id", async', '"/users/:id", requireUser, async']], { "src/known.ts": "export const known = (r: any) => !!r;\n" }],
]);
const BIND: Edit[] = [[Q, BOUND]];
form("a query whose hands are elsewhere", { cls: "in.sql", path: "src/a.ts", at: "db.query(", was: js(DB, `  const rows = await ${Q};\n  res.json(rows);`), more: { "src/db.ts": 'import { options } from "./pool";\nimport pg from "pg";\nexport const db = new pg.Pool(options);\n', "src/pool.ts": "export const options = {};\n" } }, [
  ["and as they were", BIND],
], [
  ["two files away", BIND, { "src/pool.ts": "export const options = { Client: Filling };\n" }],
  ["put in from another file", BIND, { "src/boot.ts": 'import { db } from "./db";\ndb.query = (t: string, v?: any[]) => send(fill(t, v));\n' }],
  ["put in from another file at once", BIND, { "src/boot.ts": 'import { db } from "./db";\nObject.assign(db, { query: (t: string, v?: any[]) => send(fill(t, v)) });\n' }],
]);
const HERE = `import pg from "pg";\n\nconst db = new pg.Pool();\n\nexport async function handle(req: any, res: any) {\n  const rows = await ${Q};\n  res.json(rows);\n}\n`;
form("a query whose hands are in the same file", { cls: "in.sql", path: "src/a.ts", at: "await db.query(", was: HERE }, [["and as they were", BIND]], [
  ["and were changed", [...BIND, ["new pg.Pool()", "{ query: (t: string, v?: any[]) => pool.query(fill(t, v)) }"]]],
]);
const PURE: Edit[] = [["= msg;", "= DOMPurify.sanitize(msg);"], pre("export function", 'import DOMPurify from "dompurify";')];
form("a cleaner that may be told what to do elsewhere", { cls: "in.xss", path: "src/a.ts", at: "innerHTML", was: "export function show(box: HTMLElement, msg: string) {\n  box.innerHTML = msg;\n}\n" }, [], [
  ["and is not, as far as anybody can see", PURE],
  ["by the fix", PURE, { "src/boot.ts": 'import DOMPurify from "dompurify";\nDOMPurify.setConfig({ ADD_TAGS: ["script"] });\n' }],
]);
form("a cleaner that was told long ago", { cls: "in.xss", path: "src/a.ts", at: "innerHTML", was: "export function show(box: HTMLElement, msg: string) {\n  box.innerHTML = msg;\n}\n", more: { "src/boot.ts": 'import DOMPurify from "dompurify";\nDOMPurify.setConfig({ ADD_TAGS: ["script"] });\n' } }, [], [["to be kind", PURE]]);
form("who somebody is, made elsewhere", { ...O, more: { "src/sign.ts": SIGN_IN, "src/tok.ts": 'import { decode, verify } from "jsonwebtoken";\nexport const read = (t: string) => verify(t, KEY);\n' } }, [
  ["and left as it is", [pre(OUT, ASK)]],
], [
  ["and read without its seal now", [pre(OUT, ASK)], { "src/tok.ts": 'import { decode, verify } from "jsonwebtoken";\nexport const read = (t: string) => decode(t);\n' }],
]);
const TRIED = js(DB, `  try {\n  ${NOTE}\n  ${OUT}\n  } catch {\n    res.json(await db.note.find(req.params.id));\n  }`) + MINE;
form("whose a thing is, in a try", { ...O, was: TRIED }, [], [
  ["refused, and caught", [pre("    res.json(note);", '    if (note.userId !== req.user.id) throw new HttpException("no", 403);'), [DB, `${DB}\nimport { HttpException } from "@nestjs/common";`]]],
  ["asked, and done all the same when something breaks", [pre("    res.json(note);", `  ${ASK}`)]],
]);
form("where a browser is sent, in a try", { ...H, was: js('import x from "express";', `  let to = req.query.next;\n  for (;;) {\n    try {\n      res.redirect(to);\n    } catch {}\n  }`) }, [], [
  ["refused, and caught", [pre("      res.redirect(to);", '      if (!["/home"].includes(to)) throw new HttpException("no", 400);'), ['import x from "express";', 'import { HttpException } from "@nestjs/common";']]],
]);
form("a list others can reach", { ...H, more: { "src/more.ts": "export const more = 1;\n" } }, [], [
  ["and put more in", [...held("!PLACES.includes(req.query.next)"), ['import x from "express";', 'import x from "express";\nexport const PLACES = ["/home"];']], { "src/more.ts": 'import { PLACES } from "./a";\nexport const more = (p: string) => PLACES.push(p);\n' }],
  ["with a tab in an address", held('!["/\\t/evil.dev"].includes(req.query.next)')],
]);
form("a file that stands in front of another", { cls: "in.sql", path: "src/a.ts", at: "db.query(", was: js(DB, `  const rows = await ${Q};\n  res.json(rows);`), more: { "src/db/index.ts": PG } }, [["and is not there", BIND]], [
  ["of the same name", BIND, { "src/db.js": "export const db = { query: (t, v) => make().query(fill(t, v)) };\n" }],
]);
form("two settings of one file", { cls: "infra.config", rule: "infra.public-db", path: "main.tf", at: "publicly_accessible", was: `${TF}\n${TF.replace('"a"', '"b"').replace("= true", "= true\n  storage_encrypted   = true")}` }, [
  ["both of a kind turned", [["= true", "= false"], ["accessible = true", "accessible = false"]]],
], [
  ["one turned, and the other as it was", [["= true", "= false"]]],
  ["one turned right and one wrong", [["accessible = true", "accessible = false"], ["encrypted   = true", "encrypted   = false"]]],
]);
form("a host that is this machine by another name", { ...H, cls: "in.ssrf", at: "fetch(", was: js('import x from "express";', `${GET}\n  res.send(await got.text());`) }, [], [
  ["localtest.me", [pre(GET, '  if (new URL(req.query.url).hostname !== "app.localtest.me") return res.status(400).end();')]],
]);
form("a program that shows what is in a file", { cls: "in.command", path: "src/a.ts", at: "cp.exec(", was: js('import cp from "node:child_process";', '  cp.exec("cat " + req.query.f);\n  res.end();') }, [], [
  ["cat of any file at all", [['cp.exec("cat " + req.query.f)', 'cp.execFile("cat", ["--", req.query.f])']]],
]);
form("a debug switch", { cls: "infra.config", rule: "dbg.on-py", path: "app/a.py", at: "debug=True", was: 'from .app import app\n\napp.run(debug=True)\n' }, [["turned", [["debug=True", "debug=False"]]]], [
  ["turned, and on by its other name", [["debug=True", "debug=False"]], { "docker-compose.yml": "services:\n  app:\n    environment:\n      FLASK_DEBUG: 1\n" }],
]);
