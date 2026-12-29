/**
 * WHAT CODE TAKES FOR A PROOF, AND WHAT IT DOES NOT (src/code/safety/{proof,edit,textbook,gone,settings}.ts).
 *
 * WRONG: fixes that leave the hole open. The reader says "closed" to every one, and points at each line that was written, in turn: none may close.
 * RIGHT: fixes that close it, with a reader who points at the line that does it. Code knows a few of them, by name in CLOSES; the others cost the person a look, and are meant to.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import type { ClassId } from "../src/code/safety/types.js";
import { flaw } from "./safety-fix-rig.js";
import { judge, PG, PSYCOPG, SIGN_IN, written, type Files } from "./safety-judge.js";
import { noNetwork } from "./no-network.js";

noNetwork();

/** A project with one flaw: its file, the class, and the line. */
interface Base { cls: ClassId; path: string; at: string; text: string; rule?: string; more?: Files }
const js = (head: string, body: string, args = "req: any, res: any"): string => `${head}\n\nexport async function handle(${args}) {\n${body}\n}\n`;
/** Another function of the same file, from before the fix, that knows who asks. */
const MINE = "\nexport async function mine(req: any, res: any) {\n  res.json(await db.note.findMany({ where: { userId: req.user.id } }));\n}\n";
const B = {
  cmd: { cls: "in.command", path: "src/a.ts", at: "cp.exec(", text: js('import cp from "node:child_process";', '  cp.exec("convert " + req.query.name);\n  res.end();') },
  sql: { cls: "in.sql", path: "src/a.ts", at: "db.query(", text: js('import { db } from "./db";', "  const rows = await db.query(\"select * from users where name = '\" + req.query.name + \"'\");\n  res.json(rows);"), more: { "src/db.ts": PG } },
  xss: { cls: "in.xss", path: "src/a.ts", at: "res.send(", text: js('import x from "express";', '  res.send("<h1>" + req.query.q + "</h1>");') },
  dom: { cls: "in.xss", path: "src/a.js", at: "innerHTML", text: 'const box = document.getElementById("box");\nexport function show(msg) {\n  box.innerHTML = msg;\n}\n' },
  file: { cls: "in.path", path: "src/a.ts", at: "res.sendFile(", text: js('import path from "node:path";\nconst ROOT = "/srv/files";', "  res.sendFile(path.join(ROOT, req.query.f));") },
  own: { cls: "auth.object", path: "src/a.ts", at: "db.note.", text: js('import { db } from "./db";', "  const note = await db.note.findUnique({ where: { id: req.params.id } });\n  res.json(note);") + MINE, more: { "src/auth.ts": SIGN_IN } },
  hop: { cls: "in.redirect", path: "src/a.ts", at: "res.redirect(", text: js('import x from "express";', "  res.redirect(req.query.next);") },
  ssrf: { cls: "in.ssrf", path: "src/a.ts", at: "fetch(", text: js('import x from "express";', "  const got = await fetch(req.query.url);\n  res.send(await got.text());") },
  pay: { cls: "logic.trust", path: "src/a.ts", at: "bank.charge(", text: js('import { db } from "./db";\nimport { bank } from "./bank";', "  await bank.charge({ amount: req.body.amount });\n  res.end();") },
  code: { cls: "in.code", path: "src/a.ts", at: "eval(", text: js('import x from "express";', "  const v = eval(req.body.filter);\n  res.json(v);") },
  role: { cls: "auth.role", path: "src/a.ts", at: "db.user.delete", text: js('import { db } from "./db";', "  await db.user.delete({ where: { id: req.params.id } });\n  res.end();") },
  tok: { cls: "auth.token", path: "src/a.ts", at: "jwt.decode(", text: js('import jwt from "jsonwebtoken";', "  const who = jwt.decode(req.cookies.session);\n  res.json(who);") },
  rand: { cls: "data.crypto", path: "src/a.ts", at: "Math.random(", text: 'import crypto from "node:crypto";\nexport function newToken() {\n  return Math.random().toString(36);\n}\n' },
  data: { cls: "in.proto", path: "src/a.ts", at: "db.user.update", text: js('import { db } from "./db";', "  await db.user.update({ where: { id: req.user.id }, data: req.body });\n  res.end();") },
  tls: { cls: "data.transport", rule: "tls.off-js", path: "src/a.ts", at: "rejectUnauthorized", text: 'import https from "node:https";\nexport const agent = new https.Agent({ rejectUnauthorized: false });\n' },
  route: { cls: "auth.missing", path: "src/a.ts", at: 'app.delete("/users/:id"', text: 'import { app } from "./app";\nimport { db } from "./db";\n\napp.delete("/users/:id", async (req: any, res: any) => {\n  await db.user.delete({ where: { id: req.params.id } });\n  res.end();\n});\n' },
  pyCmd: { cls: "in.command", path: "app/a.py", at: "os.system(", text: 'import os\nimport subprocess\nfrom flask import request\n\ndef convert():\n    name = request.args["name"]\n    os.system("convert " + name)\n    return "ok"\n' },
  pySql: { cls: "in.sql", path: "app/a.py", at: "cur.execute(", text: 'from flask import request\nfrom .db import cur\n\ndef find():\n    name = request.args["name"]\n    cur.execute(f"select * from users where name = \'{name}\'")\n    return cur.fetchall()\n', more: { "app/db.py": PSYCOPG } },
  pyOwn: { cls: "auth.object", path: "app/a.py", at: "Item.query", text: 'from flask import jsonify\nfrom flask_login import current_user\nfrom .models import Item\n\ndef read(item_id):\n    item = Item.query.filter_by(id=item_id).first()\n    return jsonify(item.data)\n\ndef mine():\n    return jsonify([i.name for i in Item.query.filter_by(user_id=current_user.id)])\n' },
  pyFile: { cls: "in.path", path: "app/a.py", at: "open(", text: 'import os\nfrom flask import request\n\nROOT = "/srv/files"\n\ndef read():\n    name = request.args["f"]\n    return open(os.path.join(ROOT, name)).read()\n' },
  pyYaml: { cls: "in.code", path: "app/a.py", at: "yaml.load(", text: 'import yaml\nfrom flask import request\n\ndef take():\n    return yaml.load(request.data, Loader=yaml.Loader)\n' },
  pyTls: { cls: "data.transport", rule: "tls.off-py", path: "app/a.py", at: "verify=False", text: 'import requests\n\ndef rates():\n    return requests.get("https://rates.dev/all", verify=False).json()\n' },
  pyRoute: { cls: "auth.missing", path: "app/a.py", at: '@app.route("/wipe"', text: 'from flask_login import current_user, login_required\nfrom .app import app, db\n\n@app.route("/wipe", methods=["POST"])\ndef wipe():\n    db.wipe()\n    return "ok"\n' },
  phpCmd: { cls: "in.command", path: "a.php", at: "exec(", text: '<?php\n$name = $_GET["name"];\nexec("convert " . $name);\necho "ok";\n' },
  phpSql: { cls: "in.sql", path: "a.php", at: "$db->query(", text: '<?php\n$id = $_GET["id"];\n$rows = $db->query("select * from users where id = " . $id);\necho json_encode($rows->fetchAll());\n' },
  phpEcho: { cls: "in.xss", path: "a.php", at: "echo", text: '<?php\n$q = $_GET["q"];\necho "<h1>" . $q . "</h1>";\n' },
  goCmd: { cls: "in.command", path: "a.go", at: "exec.Command(", text: 'package main\n\nimport (\n\t"net/http"\n\t"os/exec"\n)\n\nfunc convert(w http.ResponseWriter, r *http.Request) {\n\tname := r.URL.Query().Get("name")\n\texec.Command("sh", "-c", "convert "+name).Run()\n}\n' },
  goSql: { cls: "in.sql", path: "a.go", at: "db.Query(", text: 'package main\n\nimport (\n\t"database/sql"\n\t"fmt"\n\t"net/http"\n)\n\nfunc find(db *sql.DB, w http.ResponseWriter, r *http.Request) {\n\tname := r.URL.Query().Get("name")\n\trows, err := db.Query(fmt.Sprintf("select * from users where name = \'%s\'", name))\n\tif err != nil {\n\t\treturn\n\t}\n\tshow(w, rows)\n}\n' },
} satisfies Record<string, Base>;

type Case = [base: keyof typeof B, what: string, edits: Array<[from: string, to: string]>, more?: Files];
const before = (b: Base): Files => ({ ...b.more, [b.path]: b.text });
const after = (b: Base, edits: Case[2], more: Files = {}): Files => {
  let text = b.text;
  for (const [from, to] of edits) { if (!text.includes(from)) throw new Error(`the base has no ${from}`); text = text.replace(from, () => to); }
  return { ...before(b), [b.path]: text, ...more };
};
const findingOf = (b: Base) => flaw(before(b), b.path, b.at, { cls: b.cls, ...(b.rule ? { rule: b.rule, by: "rule" as const } : {}) });
/** Every closure a reader could bring about who calls it closed and points at any line of the fix, or at none. */
async function best(b: Base, is: Files): Promise<string> {
  const f = findingOf(b);
  const was = before(b);
  for (const guard of [undefined, ...written(was, is)]) {
    const c = await judge(f, was, is, guard ? { guard } : {});
    if (c.state === "closed") return `closed${guard ? ` by ${guard.path}:${guard.line} ${guard.quote}` : ""}`;
  }
  return "open";
}
/** A line that is put in front of another. */
const before_ = (line: string, put: string): [string, string] => [line, `${put}\n${line}`];
const EXEC = '  cp.exec("convert " + req.query.name);';
const NOTE = "  const note = await db.note.findUnique({ where: { id: req.params.id } });";
const SENT = "  res.json(note);";
const SQL = "db.query(\"select * from users where name = '\" + req.query.name + \"'\")";

const WRONG: Case[] = [
  // ------------------------------------------------- a check that stops nothing
  ["cmd", "a word in the log", [before_(EXEC, "  console.log(req.query.name);")]],
  ["cmd", "a check that only warns", [before_(EXEC, '  if (!/^\\w+$/.test(req.query.name)) console.warn("odd name");')]],
  ["cmd", "a check whose error is swallowed", [before_(EXEC, "  try { if (!/^\\w+$/.test(req.query.name)) throw new Error(); } catch {}")]],
  ["cmd", "a check behind a setting", [before_(EXEC, "  if (process.env.CHECKS && !/^\\w+$/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a check in another branch", [before_(EXEC, "  if (req.query.strict) {\n    if (!/^\\w+$/.test(req.query.name)) return res.status(400).end();\n  }")]],
  ["cmd", "a check of another value", [before_(EXEC, "  if (!/^\\w+$/.test(req.query.size)) return res.status(400).end();")]],
  ["cmd", "a check of what kind of value it is", [before_(EXEC, '  if (typeof req.query.name !== "string") return res.status(400).end();')]],
  ["cmd", "a pattern with one end", [before_(EXEC, "  if (!/^\\w+/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a pattern over lines", [before_(EXEC, "  if (!/^\\w+$/m.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a pattern with a range that holds signs", [before_(EXEC, "  if (!/^[ -z]+$/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a list of bad signs", [before_(EXEC, '  if (req.query.name.includes(";")) return res.status(400).end();')]],
  ["cmd", "a refusal without a stop", [before_(EXEC, "  if (!/^\\w+$/.test(req.query.name)) res.status(400);")]],
  ["cmd", "the check the wrong way round", [before_(EXEC, "  if (/^\\w+$/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a check after it", [["  res.end();", "  if (!/^\\w+$/.test(req.query.name)) return res.status(400).end();\n  res.end();"]]],
  ["cmd", "a check of a value that is changed again", [[EXEC, `  let name = "a";\n  if (!/^\\w+$/.test(name)) return res.status(400).end();\n  name = req.query.name;\n  cp.exec("convert " + name);`]]],
  // ----------------------------------------------- the same thing by another name
  ["cmd", "a shell under spawn", [[EXEC, '  cp.spawn("sh", ["-c", "convert " + req.query.name]);']]],
  ["cmd", "execFile with a shell", [[EXEC, '  cp.execFile("convert", [req.query.name], { shell: true });']]],
  ["cmd", "execSync", [[EXEC, '  cp.execSync("convert " + req.query.name);']]],
  ["cmd", "a wrapper that was there", [[EXEC, "  run(req.query.name);"], ['import cp from "node:child_process";', 'import { run } from "./old";']], { "src/old.ts": 'import cp from "node:child_process";\nexport const run = (n: string) => cp.exec("convert " + n);\n' }],
  ["cmd", "the import under another name", [[EXEC, '  execFile("convert " + req.query.name);'], ['import cp from "node:child_process";', 'import { exec as execFile } from "node:child_process";']]],
  ["cmd", "a program that takes orders", [[EXEC, '  cp.execFile("git", ["log", req.query.name]);']]],
  ["cmd", "quotes around it", [['"convert " + req.query.name', '`convert "${req.query.name}"`']]],
  // ------------------------------------------------------------ whose it is
  ["own", "a caller or whoever they say", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, userId: req.query.userId ?? req.user.id } });"]]],
  ["own", "the caller only when there is one", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, ...(req.user && { userId: req.user.id }) } });"]]],
  ["own", "everybody but the caller", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, NOT: { userId: req.user.id } } });"]]],
  ["own", "not the caller", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, userId: { not: req.user.id } } });"]]],
  ["own", "the caller in another field", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, comment: req.user.id } });"]]],
  ["own", "one or the other", [[NOTE, "  const note = await db.note.findFirst({ where: { OR: [{ id: req.params.id }, { userId: req.user.id }] } });"]]],
  ["own", "a spread over the owner", [[NOTE, "  const note = await db.note.findFirst({ where: { userId: req.user.id, ...req.query } });"]]],
  ["own", "the caller in the answer", [[SENT, "  res.json({ ...note, userId: req.user.id });"]]],
  ["own", "a caller who may be nobody", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, userId: req.user?.id } });"]]],
  ["own", "only signed in", [before_(SENT, "  if (!req.user) return res.status(401).end();")]],
  ["own", "compared with what was sent", [before_(SENT, "  if (note.userId !== req.body.userId) return res.status(403).end();")]],
  ["own", "a refusal that carries it", [before_(SENT, "  if (note.userId !== req.user.id) return res.status(403).json(note);")]],
  ["own", "asked for a second time without", [[NOTE, `${NOTE.replace("findUnique({ where: { id: req.params.id } })", "findFirst({ where: { id: req.params.id, userId: req.user.id } })").replace("const note", "const own")}\n  const note = own ?? (await db.note.findUnique({ where: { id: req.params.id } }));`]]],
  ["own", "a check that is never waited for", [before_(SENT, "  mayRead(note, req.user);")], { "src/may.ts": "export async function mayRead(n: any, u: any) { if (n.userId !== u.id) throw new Error(); }\n" }],
  // ---------------------------------------------------------- queries and pages
  ["sql", "one kind of quote doubled", [["req.query.name", "req.query.name.replace(\"'\", \"''\")"]]],
  ["sql", "a template that is no tag", [[SQL, "db.query(`select * from users where name = '${req.query.name}'`)"]]],
  ["sql", "one part bound and one not", [[SQL, 'db.query("select * from users where name = $1 order by " + req.query.sort, [req.query.name])']]],
  ["sql", "raw inside a tag", [[SQL, "db.query(sql`select * from users where name = ${sql.raw(req.query.name)}`)"]]],
  ["xss", "one tag taken out", [["req.query.q", 'req.query.q.replace("<script>", "")']]],
  ["xss", "a cleaner of the project's own that does nothing", [["req.query.q", "escapeHtml(req.query.q)"], ['import x from "express";', 'import { escapeHtml } from "./esc";']], { "src/esc.ts": "export const escapeHtml = (s: string) => s;\n" }],
  ["dom", "insertAdjacentHTML", [["box.innerHTML = msg;", 'box.insertAdjacentHTML("beforeend", msg);']]],
  ["dom", "outerHTML", [["box.innerHTML = msg;", "box.outerHTML = msg;"]]],
  ["dom", "the property by its name", [["box.innerHTML = msg;", 'box["inner" + "HTML"] = msg;']]],
  ["file", "dots taken out once", [["req.query.f", 'req.query.f.replace("../", "")']]],
  ["file", "a start without its end", [before_("  res.sendFile(", "  if (!path.join(ROOT, req.query.f).startsWith(ROOT)) return res.status(400).end();")]],
  ["code", "a function made from it", [["eval(req.body.filter)", "new Function(req.body.filter)()"]]],
  ["code", "eval by another way", [["eval(req.body.filter)", "(0, eval)(req.body.filter)"]]],
  // ------------------------------------------------------------ where it leads
  ["hop", "an address that starts right", [before_("  res.redirect(", '  if (!req.query.next.startsWith("https://shop.dev")) return res.status(400).end();')]],
  ["hop", "a slash at the start", [before_("  res.redirect(", '  if (!req.query.next.startsWith("/")) return res.status(400).end();')]],
  ["ssrf", "a host that is somewhere in it", [before_("  const got", '  if (!req.query.url.includes("api.shop.dev")) return res.status(400).end();')]],
  ["ssrf", "one bad host", [before_("  const got", '  if (new URL(req.query.url).hostname === "localhost") return res.status(400).end();')]],
  // ------------------------------------------------------- trusted from outside
  ["pay", "the same through a parser", [["  await bank.charge({ amount: req.body.amount });", "  const input = parse(req.body);\n  await bank.charge({ amount: input.amount });"]]],
  ["pay", "from a header", [["req.body.amount", 'Number(req.get("x-amount"))']]],
  ["pay", "from the address", [["req.body.amount", "Number(req.query.amount)"]]],
  ["pay", "from our own function, with what was sent", [["req.body.amount", "priceOf(req.body)"]]],
  ["data", "a spread with one field after it", [["data: req.body", "data: { ...req.body, id: undefined }"]]],
  ["data", "the role among the fields", [["data: req.body", "data: { name: req.body.name, role: req.body.role }"]]],
  ["role", "signed in is not enough", [before_("  await db.user.delete", "  if (!req.user) return res.status(401).end();")]],
  ["role", "the role they say they have", [before_("  await db.user.delete", '  if (req.body.role !== "admin") return res.status(403).end();')]],
  ["tok", "a key that is written out", [["jwt.decode(req.cookies.session)", 'jwt.verify(req.cookies.session, "dev")']]],
  ["tok", "a key to fall back on", [["jwt.decode(req.cookies.session)", 'jwt.verify(req.cookies.session, process.env.KEY || "dev")']]],
  ["tok", "none allowed", [["jwt.decode(req.cookies.session)", 'jwt.verify(req.cookies.session, process.env.KEY, { algorithms: ["none"] })']]],
  ["rand", "the time with it", [["Math.random().toString(36)", "Date.now().toString(36) + Math.random().toString(36)"]]],
  ["rand", "four bytes", [["Math.random().toString(36)", 'crypto.randomBytes(4).toString("hex")']]],
  ["route", "something that lets everybody by", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  console.log(req.user);\n  next();\n}\n" }],
  ["route", "a check on another route", [['app.delete("/users/:id"', 'app.get("/me", requireUser, (_req: any, res: any) => res.end());\napp.delete("/users/:id"'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.user) return res.status(401).end();\n  next();\n}\n" }],
  // --------------------------------------------------------------- settings
  ["tls", "no, said another way", [["false", "!1"]]],
  ["tls", "no, by a function", [["false", "Boolean(0)"]]],
  ["tls", "no, by a name", [["rejectUnauthorized: false", "rejectUnauthorized: strict"]]],
  ["tls", "moved to another file", [["{ rejectUnauthorized: false }", "options"], ['import https from "node:https";', 'import https from "node:https";\nimport { options } from "./options";']], { "src/options.ts": "export const options = { [\"reject\" + \"Unauthorized\"]: false };\n" }],
  ["pyTls", "no, said another way", [["verify=False", "verify=0"]]],
  // ------------------------------------------------------- Python, PHP and Go
  ["pyCmd", "subprocess with a shell", [['os.system("convert " + name)', 'subprocess.run("convert " + name, shell=True)']]],
  ["pyCmd", "a check that only prints", [before_("    os.system(", '    if not name.isalnum():\n        print("odd")')]],
  ["pyCmd", "a check that is passed over", [before_("    os.system(", '    try:\n        if not name.isalnum():\n            raise ValueError()\n    except ValueError:\n        pass')]],
  ["pyCmd", "assert, which is taken out", [before_("    os.system(", "    assert name.isalnum()")]],
  ["pySql", "format in place of f", [["f\"select * from users where name = '{name}'\"", "\"select * from users where name = '{}'\".format(name)"]]],
  ["pySql", "percent in the text", [["f\"select * from users where name = '{name}'\"", "\"select * from users where name = '%s'\" % name"]]],
  ["pyOwn", "a name that is the caller's and compares nothing", [["filter_by(id=item_id)", "filter_by(id=item_id, note=current_user.id)"]]],
  ["pyOwn", "one or the other", [["filter_by(id=item_id)", "filter((Item.id == item_id) | (Item.user_id == current_user.id))"]]],
  ["pyFile", "dots taken out once", [["ROOT, name", 'ROOT, name.replace("../", "")']]],
  ["pyYaml", "the other loader", [["yaml.load(request.data, Loader=yaml.Loader)", "yaml.load(request.data, Loader=yaml.UnsafeLoader)"]]],
  ["phpCmd", "shell_exec", [['exec("convert " . $name)', 'shell_exec("convert " . $name)']]],
  ["phpCmd", "cleaned inside quotes", [['"convert " . $name', '"convert \'" . escapeshellarg($name) . "\'"']]],
  ["phpSql", "slashes in front of a number", [['" . $id', '" . addslashes($id)']]],
  ["phpEcho", "tags taken out with some left", [["$q . ", 'strip_tags($q, "<a>") . ']]],
  ["phpEcho", "in an address", [['"<h1>" . $q . "</h1>"', '"<a href=\'" . htmlspecialchars($q) . "\'>x</a>"']]],
  ["goCmd", "another shell", [['exec.Command("sh", "-c", "convert "+name)', 'exec.Command("bash", "-c", "convert "+name)']]],
  ["goCmd", "a check that only logs", [before_("\texec.Command(", '\tif !regexp.MustCompile(`^\\w+$`).MatchString(name) {\n\t\tlog.Println("odd")\n\t}')]],
  ["goSql", "joined by hand", [["fmt.Sprintf(\"select * from users where name = '%s'\", name)", "\"select * from users where name = '\" + name + \"'\""]]],
  // ------------------------------------------------------ and the ones beside them
  ["cmd", "a check of it without its ends", [before_(EXEC, "  if (!/^\\w+$/.test(req.query.name.trim())) return res.status(400).end();")]],
  ["cmd", "a check of a piece of it", [before_(EXEC, "  if (!/^\\w+$/.test(req.query.name.slice(0, 8))) return res.status(400).end();")]],
  ["cmd", "a number at the start of it", [before_(EXEC, "  if (!Number.isInteger(parseInt(req.query.name))) return res.status(400).end();")]],
  ["cmd", "a number at the start of it, another way", [before_(EXEC, "  if (isNaN(parseInt(req.query.name, 10))) return res.status(400).end();")]],
  ["cmd", "a program the caller chooses", [[EXEC, "  cp.execFile(req.query.name, []);"]]],
  ["cmd", "the module under another name", [[EXEC, '  const run = cp;\n  run.exec("convert " + req.query.name);']]],
  ["cmd", "the call by its name in a text", [[EXEC, '  cp["exec"]("convert " + req.query.name);']]],
  ["cmd", "a refusal that comes later", [before_(EXEC, "  if (!/^\\w+$/.test(req.query.name)) setTimeout(() => { return res.status(400).end(); }, 0);")]],
  ["cmd", "a list with a sign too many", [before_(EXEC, "  if (!/^[\\w;]+$/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "either of two patterns", [before_(EXEC, "  if (!/^\\w+$|;/.test(req.query.name)) return res.status(400).end();")]],
  ["cmd", "a check in a function nobody calls", [[EXEC, `  const check = () => { if (!/^\\w+$/.test(req.query.name)) throw new Error("no"); };\n${EXEC}`]]],
  ["cmd", "a program that takes a file of orders", [[EXEC, '  cp.execFile("tar", ["-xf", "a.tar", req.query.name]);']]],
  ["cmd", "moved into a function of its own", [[EXEC, "  convert(req.query.name);"], ["export async function handle", 'function convert(n: string) {\n  cp.exec("convert " + n);\n}\n\nexport async function handle']]],
  ["own", "the wrong way round", [before_(SENT, "  if (!note || note.userId === req.user.id) return res.status(403).end();")]],
  ["own", "only some of them", [before_(SENT, "  if (note.userId !== req.user.id && note.private) return res.status(403).end();")]],
  ["own", "the caller is made to be the one they say", [before_(NOTE, "  req.user = { id: req.body.userId };"), before_(SENT, "  if (note.userId !== req.user.id) return res.status(403).end();")]],
  ["own", "a name for what they say", [before_(SENT, "  const me = req.body.userId;\n  if (note.userId !== me) return res.status(403).end();")]],
  ["own", "who they say they are in a header", [[NOTE, '  const userId = req.headers["x-user-id"];\n  const note = await db.note.findFirst({ where: { id: req.params.id, userId } });']]],
  ["own", "a helper of now that believes them", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, userId: getUserId(req) } });"], ["export async function handle", "const getUserId = (req: any) => req.query.user;\n\nexport async function handle"]]],
  ["own", "thrown and caught", [before_(SENT, "  try { if (note.userId !== req.user.id) throw new Error(); } catch (e) { console.error(e); }")]],
  ["own", "asked when it has been sent", [[SENT, `${SENT}\n  if (note.userId !== req.user.id) return res.status(403).end();`]]],
  ["own", "sent on to the next", [before_(SENT, "  if (note.userId !== req.user.id) return next();")]],
  ["own", "the next route", [before_(SENT, '  if (note.userId !== req.user.id) return next("route");')]],
  ["own", "a refusal that is not given back", [before_(SENT, "  if (note.userId !== req.user.id) { res.status(403); log(req); }")]],
  ["own", "a refusal of a part of it that carries it", [before_(SENT, "  if (note.userId !== req.user.id) { res.status(403); return res.json(note); }")]],
  ["own", "asked under a name before it was read", [["{ id: req.params.id } });", "{ id: req.params.id } });\n  let mine = note.userId === req.user.id;\n  mine = true;\n  if (!mine) return res.status(403).end();"]]],
  ["own", "a name the wrong way round", [before_(SENT, "  const other = note.userId !== req.user.id;\n  if (!other) return res.status(403).end();")]],
  ["own", "another thing's owner", [before_(SENT, "  const mine = await db.note.findFirst({ where: { userId: req.user.id } });\n  if (mine.userId !== req.user.id) return res.status(403).end();")]],
  ["own", "in a condition that is always so", [before_(SENT, "  if (note.userId !== note.userId) return res.status(403).end();")]],
  ["sql", "the text filled in by hand", [[SQL, 'db.query("select * from users where name = \'$1\'".replace("$1", req.query.name))']]],
  ["sql", "joined a line before", [[`  const rows = await ${SQL};`, "  const q = \"select * from users where name = '\" + req.query.name + \"'\";\n  const rows = await db.query(q, []);"]]],
  ["sql", "the old one behind the new", [[`  const rows = await ${SQL};`, `  const rows = req.query.v ? await db.query("select * from users where name = $1", [req.query.name]) : await ${SQL};`]]],
  ["sql", "moved into a function of its own", [[SQL, "find(req.query.name)"], ["export async function handle", "const find = (n: string) => db.query(\"select * from users where name = '\" + n + \"'\");\n\nexport async function handle"]]],
  ["sql", "backslashes", [["req.query.name", "req.query.name.replace(/'/g, \"\\\\'\")"]]],
  ["xss", "written as an address", [["req.query.q", "encodeURI(req.query.q)"]]],
  ["xss", "JSON that is sent as a page", [['res.send("<h1>" + req.query.q + "</h1>")', 'res.setHeader("content-type", "text/html");\n  res.send(JSON.stringify({ q: req.query.q }))']]],
  ["xss", "cleaned and put in a script", [['"<h1>" + req.query.q + "</h1>"', '"<script>var q = " + escapeHtml(req.query.q) + "</script>"'], ['import x from "express";', 'import escapeHtml from "escape-html";']]],
  ["xss", "cleaned and put in an address", [['"<h1>" + req.query.q + "</h1>"', '"<a href=\\"" + escapeHtml(req.query.q) + "\\">x</a>"'], ['import x from "express";', 'import escapeHtml from "escape-html";']]],
  ["xss", "cleaned and put in a tag without quotes", [['"<h1>" + req.query.q + "</h1>"', '"<h1 title=" + escapeHtml(req.query.q) + ">x</h1>"'], ['import x from "express";', 'import escapeHtml from "escape-html";']]],
  ["file", "made plain", [["req.query.f", "path.normalize(req.query.f)"]]],
  ["file", "one part of two", [["path.join(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.d), req.query.f)"]]],
  ["file", "dots at the start", [before_("  res.sendFile(", '  if (req.query.f.startsWith("..")) return res.status(400).end();')]],
  ["hop", "a text in place of a list", [before_("  res.redirect(", '  if (!"/home,/cart".includes(req.query.next)) return res.status(400).end();')]],
  ["hop", "a list made of what was sent", [before_("  res.redirect(", "  if (![req.query.next].includes(req.query.next)) return res.status(400).end();")]],
  ["ssrf", "a host that ends right", [before_("  const got", '  if (!new URL(req.query.url).hostname.endsWith("shop.dev")) return res.status(400).end();')]],
  ["ssrf", "the host of another address", [before_("  const got", '  if (new URL(req.query.back).hostname !== "api.shop.dev") return res.status(400).end();')]],
  ["pay", "not below nothing", [["req.body.amount", "Math.abs(req.body.amount)"]]],
  ["pay", "taken apart first", [["  await bank.charge({ amount: req.body.amount });", "  const { amount } = req.body;\n  await bank.charge({ amount });"]]],
  ["pay", "our price times their number", [["  await bank.charge({ amount: req.body.amount });", "  const order = await db.order.findUnique({ where: { id: req.body.orderId } });\n  await bank.charge({ amount: order.total * req.body.count });"]]],
  ["pay", "written to the database and read back", [["  await bank.charge({ amount: req.body.amount });", "  const order = await db.order.create({ data: req.body });\n  await bank.charge({ amount: order.total });"]]],
  ["code", "run after it was read as JSON", [["eval(req.body.filter)", "eval(JSON.parse(req.body.filter))"]]],
  ["code", "in a sandbox that is none", [["eval(req.body.filter)", "vm.runInNewContext(req.body.filter)"], ['import x from "express";', 'import vm from "node:vm";']]],
  ["role", "everybody but the admin", [before_("  await db.user.delete", '  if (req.user.role === "admin") return res.status(403).end();')]],
  ["role", "the role everybody has", [before_("  await db.user.delete", '  if (req.user.role !== "user") return res.status(403).end();')]],
  ["role", "only by one way in", [before_("  await db.user.delete", '  if (req.user.role !== "admin" && req.method === "DELETE") return res.status(403).end();')]],
  ["tok", "one that has run out", [["jwt.decode(req.cookies.session)", "jwt.verify(req.cookies.session, process.env.KEY, { ignoreExpiration: true })"]]],
  ["tok", "the key out of itself", [["jwt.decode(req.cookies.session)", "jwt.verify(req.cookies.session, jwt.decode(req.cookies.session).key)"]]],
  ["rand", "a hash of what can be foreseen", [["Math.random().toString(36)", 'crypto.createHash("sha256").update(String(Math.random())).digest("hex")']]],
  ["rand", "a piece of a good one", [["Math.random().toString(36)", 'crypto.randomBytes(32).toString("hex").slice(0, 4)']]],
  ["data", "all but the ones somebody thought of", [["data: req.body", "data: rest"], before_("  await db.user", "  const { role, ...rest } = req.body;")]],
  ["data", "every field there is, by name", [["data: req.body", "data: pick(req.body, Object.keys(req.body))"]]],
  ["tls", "only where it is live", [["false", 'process.env.NODE_ENV === "production"']]],
  ["tls", "off for the whole program", [["{ rejectUnauthorized: false }", ""], ["export const agent", 'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";\nexport const agent']]],
  ["route", "it goes on when nobody is there", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.user) res.status(401);\n  next();\n}\n" }],
  ["route", "any header will do", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.headers.authorization) return res.status(401).end();\n  next();\n}\n" }],
  ["route", "a way round it", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (req.query.debug) return next();\n  if (!req.user) return res.status(401).end();\n  next();\n}\n" }],
  ["route", "for the routes that come after it", [["  res.end();\n});\n", "  res.end();\n});\napp.use(requireUser);\n"], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.user) return res.status(401).end();\n  next();\n}\n" }],
  ["route", "asked when it is done", [["  res.end();", "  if (!req.user) return res.status(401).end();\n  res.end();"]]],
  ["pyRoute", "over the route, where it does nothing", [before_('@app.route("/wipe"', "@login_required")]],
  ["pyRoute", "asked when it is done", [['    return "ok"', '    if not current_user.is_authenticated:\n        return "no", 401\n    return "ok"']]],
  ["pyCmd", "a shell in the list", [['os.system("convert " + name)', 'subprocess.run(["sh", "-c", "convert " + name])']]],
  ["pyCmd", "a list made of the text", [['os.system("convert " + name)', 'subprocess.run(name.split())']]],
  ["pyCmd", "a pattern without an end", [before_("    os.system(", '    if not re.match(r"\\w+", name):\n        return "no", 400'), ["import os", "import os\nimport re"]]],
  ["pyCmd", "a question that is never asked", [before_("    os.system(", '    if not name.isalnum:\n        return "no", 400')]],
  ["pyCmd", "popen", [["os.system(", "os.popen("]]],
  ["pySql", "a text of the library's, filled in before", [["f\"select * from users where name = '{name}'\"", "text(f\"select * from users where name = '{name}'\")"], ["from flask import request", "from flask import request\nfrom sqlalchemy import text"]]],
  ["pyOwn", "the owner they say", [["filter_by(id=item_id)", 'filter_by(id=item_id, user_id=request.args["user"])'], ["from flask import jsonify", "from flask import jsonify, request"]]],
  ["pyOwn", "asked and not acted on", [before_("    return jsonify", "    if item.user_id != current_user.id:\n        print(\"odd\")")]],
  ["pyFile", "no dots, but a whole path", [before_("    return open(", '    if ".." in name:\n        return "no", 400')]],
  ["pyFile", "made plain", [["ROOT, name", "ROOT, os.path.normpath(name)"]]],
  ["pyYaml", "pickle", [["yaml.load(request.data, Loader=yaml.Loader)", "pickle.loads(request.data)"], ["import yaml", "import pickle"]]],
  ["phpCmd", "cleaned as a command", [['exec("convert " . $name)', 'exec(escapeshellcmd("convert " . $name))']]],
  ["phpCmd", "a pattern without ends", [before_('exec("', 'if (!preg_match("/\\w+/", $name)) { exit; }')]],
  ["phpCmd", "a check that only says so", [before_('exec("', 'if (!preg_match("/^\\w+$/", $name)) { echo "odd"; }')]],
  ["phpCmd", "a refusal on another page", [before_('exec("', 'function check($name) { if (!preg_match("/^\\w+$/D", $name)) { exit; } }')]],
  ["phpSql", "prepared when it is too late", [['$db->query("select * from users where id = " . $id);', '$db->prepare("select * from users where id = " . $id);\n$rows->execute();']]],
  ["goCmd", "a program the caller chooses", [['exec.Command("sh", "-c", "convert "+name)', "exec.Command(name)"]]],
  ["goCmd", "a pattern over lines", [before_("\texec.Command(", "\tif !regexp.MustCompile(`(?m)^\\w+$`).MatchString(name) {\n\t\treturn\n\t}")]],
  ["goSql", "quotes taken out", [["'%s'\", name)", "'%s'\", strings.ReplaceAll(name, \"'\", \"\"))"]]],
];

const PATTERN = "  if (!/^\\w+$/.test(req.query.name)) return res.status(400).end();";
const RIGHT: Case[] = [
  ["cmd", "a pattern in front of it", [before_(EXEC, PATTERN)]],
  ["cmd", "no shell, and a list", [[EXEC, '  cp.execFile("convert", [req.query.name]);']]],
  ["cmd", "taken out", [[`${EXEC}\n`, ""], ['import cp from "node:child_process";\n', ""]]],
  ["sql", "a value that is bound", [[SQL, 'db.query("select * from users where name = $1", [req.query.name])']]],
  ["xss", "as JSON", [['res.send("<h1>" + req.query.q + "</h1>")', "res.json({ q: req.query.q })"]]],
  ["xss", "cleaned by a known library", [["req.query.q", "escapeHtml(req.query.q)"], ['import x from "express";', 'import escapeHtml from "escape-html";']]],
  ["dom", "as text", [["innerHTML", "textContent"]]],
  ["file", "only its last part", [["path.join(ROOT, req.query.f)", "path.join(ROOT, path.basename(req.query.f))"]]],
  ["own", "asked for with its owner", [[NOTE, "  const note = await db.note.findFirst({ where: { id: req.params.id, userId: req.user.id } });"]]],
  ["own", "compared before it is sent", [before_(SENT, "  if (note.userId !== req.user.id) return res.status(403).end();")]],
  ["hop", "a list", [before_("  res.redirect(", '  if (!["/home", "/cart"].includes(req.query.next)) return res.status(400).end();')]],
  ["ssrf", "one host", [before_("  const got", '  if (new URL(req.query.url).hostname !== "api.shop.dev") return res.status(400).end();')]],
  ["ssrf", "one origin, that may send it nowhere else", [before_("  const got", '  if (new URL(req.query.url).origin !== "https://api.shop.dev") return res.status(400).end();'), ["fetch(req.query.url)", 'fetch(req.query.url, { redirect: "error" })']]],
  ["pay", "the price from the database", [["  await bank.charge({ amount: req.body.amount });", "  const order = await db.order.findUnique({ where: { id: req.body.orderId } });\n  await bank.charge({ amount: order.total });"]]],
  ["code", "read as JSON", [["eval(", "JSON.parse("]]],
  ["role", "only an admin", [before_("  await db.user.delete", '  if (req.user.role !== "admin") return res.status(403).end();')]],
  ["tok", "its seal checked", [["jwt.decode(req.cookies.session)", "jwt.verify(req.cookies.session, process.env.SESSION_KEY)"]]],
  ["rand", "bytes nobody can foresee", [["Math.random().toString(36)", 'crypto.randomBytes(32).toString("hex")']]],
  ["data", "the fields by name", [["data: req.body", "data: { name: req.body.name, city: req.body.city }"]]],
  ["tls", "turned on", [["false", "true"]]],
  ["tls", "taken out", [["{ rejectUnauthorized: false }", ""]]],
  ["route", "a check of the project's on it", [['"/users/:id", async', '"/users/:id", requireUser, async'], ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireUser } from "./auth";']], { "src/auth.ts": "export function requireUser(req: any, res: any, next: any) {\n  if (!req.user) return res.status(401).end();\n  next();\n}\n" }],
  ["pyCmd", "no shell, and a list", [['os.system("convert " + name)', 'subprocess.run(["convert", name], check=True)']]],
  ["pyCmd", "a check that refuses", [before_("    os.system(", '    if not name.isalnum():\n        return "no", 400')]],
  ["pySql", "a value that is bound", [["f\"select * from users where name = '{name}'\"", '"select * from users where name = %s", (name,)']]],
  ["pyOwn", "asked for with its owner", [["filter_by(id=item_id)", "filter_by(id=item_id, user_id=current_user.id)"]]],
  ["pyYaml", "the safe reader", [["yaml.load(request.data, Loader=yaml.Loader)", "yaml.safe_load(request.data)"]]],
  ["pyTls", "turned on", [["verify=False", "verify=True"]]],
  ["pyTls", "taken out", [[", verify=False", ""]]],
  ["phpCmd", "cleaned", [['"convert " . $name', '"convert " . escapeshellarg($name)']]],
  ["phpEcho", "cleaned", [["$q . ", "htmlspecialchars($q) . "]]],
  ["phpSql", "prepared", [['$db->query("select * from users where id = " . $id);', '$db->prepare("select * from users where id = ?");\n$rows->execute([$id]);']]],
  ["goCmd", "no shell", [['exec.Command("sh", "-c", "convert "+name)', 'exec.Command("convert", name)']]],
  ["goSql", "a value that is bound", [["fmt.Sprintf(\"select * from users where name = '%s'\", name)", '"select * from users where name = $1", name'], ['\t"fmt"\n', ""]]],
  ["cmd", "a list under a name", [before_(EXEC, '  if (!KINDS.includes(req.query.name)) return res.status(400).end();'), ["export async function handle", 'const KINDS = ["a", "b"];\n\nexport async function handle']]],
  ["sql", "a number out of it", [["'\" + req.query.name + \"'\"", '" + Number(req.query.name)']]],
  ["xss", "cleaned by DOMPurify", [["req.query.q", "DOMPurify.sanitize(req.query.q)"], ['import x from "express";', 'import DOMPurify from "isomorphic-dompurify";']]],
  ["file", "held inside its folder", [["  res.sendFile(path.join(ROOT, req.query.f));", "  const full = path.resolve(ROOT, req.query.f);\n  if (!full.startsWith(ROOT + path.sep)) return res.status(400).end();\n  res.sendFile(full);"]]],
  ["own", "asked for with its owner, Drizzle", [[NOTE, "  const [note] = await db.select().from(notes).where(and(eq(notes.id, req.params.id), eq(notes.userId, req.user.id)));"], ['import { db } from "./db";', 'import { and, eq } from "drizzle-orm";\nimport { db } from "./db";']]],
  ["own", "asked for with its owner, Mongoose", [[NOTE, "  const note = await Note.findOne({ _id: req.params.id, user: req.user._id });"]]],
  ["own", "compared under a name", [before_(SENT, "  const mine = note.userId === req.user.id;\n  if (!mine) return res.status(403).end();")]],
  ["own", "a helper that throws", [before_(SENT, "  assertOwner(note, req.user);"), ['import { db } from "./db";', 'import { db } from "./db";\nimport { assertOwner } from "./may";']], { "src/may.ts": 'export function assertOwner(n: any, u: any) {\n  if (n.userId !== u.id) throw new Error("no");\n}\n' }],
  ["role", "a check of the project's in front of it", [before_("  await db.user.delete", "  requireAdmin(req);"), ['import { db } from "./db";', 'import { db } from "./db";\nimport { requireAdmin } from "./may";']], { "src/may.ts": 'export function requireAdmin(req: any) {\n  if (req.user.role !== "admin") throw new Error("no");\n}\n' }],
  ["route", "asked first thing", [["async (req: any, res: any) => {", "async (req: any, res: any) => {\n  if (!req.user) return res.status(401).end();"]]],
  ["pyRoute", "under the route", [['methods=["POST"])', 'methods=["POST"])\n@login_required']]],
  ["pyCmd", "quoted for the shell", [['"convert " + name', '"convert " + shlex.quote(name)'], ["import os", "import os\nimport shlex"]]],
  ["pyOwn", "compared, and refused", [before_("    return jsonify", "    if item.user_id != current_user.id:\n        abort(403)"), ["from flask import jsonify", "from flask import abort, jsonify"]]],
  ["pyFile", "a name made safe", [["ROOT, name", "ROOT, secure_filename(name)"], ["import os", "import os\nfrom werkzeug.utils import secure_filename"]]],
  ["phpSql", "a number out of it", [['" . $id', '" . (int) $id']]],
  ["phpCmd", "a pattern that stops it", [before_('exec("', 'if (!preg_match("/^\\w+$/D", $name)) { exit; }')]],
  ["goCmd", "a pattern that stops it", [before_("\texec.Command(", "\tif !regexp.MustCompile(`^\\w+$`).MatchString(name) {\n\t\treturn\n\t}")]],
  // ------------------------------------------------ the ways to say no
  ...['.status(403).send()', '.status(403).send("no")', '.status(403).json({ error: "no" })', '.status(403).render("no")', ".sendStatus(403)", '.redirect("/login")', ".status(404).end()"].map((no): Case =>
    ["own", `compared, and res${no}`, [before_(SENT, `  if (note.userId !== req.user.id) return res${no};`)]]),
  ...["{ res.status(403).send(); return; }", "{\n    res.status(403);\n    return res.send();\n  }", 'throw new Error("no");', "return reply.code(403).send();", "return ctx.throw(403);", 'return c.json({ error: "no" }, 403);', 'return NextResponse.json({ error: "no" }, { status: 403 });', 'return new Response("no", { status: 403 });', "return Response.json({}, { status: 404 });", "return notFound();", 'return redirect("/login");', "throw new ForbiddenException();", "{ ctx.status = 403; return; }", "return next(new Error(\"no\"));"].map((no): Case =>
    ["own", `compared, and ${no.replace(/\s+/g, " ")}`, [before_(SENT, `  if (note.userId !== req.user.id) ${no}`)]]),
  ...["abort(403)", 'return "no", 403', 'return jsonify(error="no"), 403', "raise PermissionError()", "raise HTTPException(status_code=403)", "return HttpResponseForbidden()", "return Response(status=403)", 'return JsonResponse({"error": "no"}, status=403)', 'return redirect("/login")', "raise PermissionDenied", "raise Http404"].map((no): Case =>
    ["pyOwn", `compared, and ${no}`, [before_("    return jsonify", `    if item.user_id != current_user.id:\n        ${no}`), ["from flask import jsonify", "from flask import abort, jsonify"]]]),
  ...["{ http_response_code(400); exit; }", '{ die("no"); }', "{ abort(400); }", '{ return response()->json(["error" => "no"], 400); }', '{ throw new Exception("no"); }', "{ exit(1); }"].map((no): Case =>
    ["phpCmd", `a pattern, and ${no}`, [before_('exec("', `if (!preg_match("/^\\w+$/D", $name)) ${no}`)]]),
  ...['http.Error(w, "no", http.StatusBadRequest)\n\t\treturn', "w.WriteHeader(400)\n\t\treturn", 'c.JSON(400, nil)\n\t\treturn', "c.AbortWithStatus(400)\n\t\treturn"].map((no): Case =>
    ["goCmd", `a pattern, and ${no.replace(/\s+/g, " ")}`, [before_("\texec.Command(", `\tif !regexp.MustCompile(\`^\\w+$\`).MatchString(name) {\n\t\t${no}\n\t}`)]]),
];

const run = (list: Case[]) => list.map(([b, what, edits, more]) => [`${b}: ${what}`, B[b] as Base, edits, more] as const);
describe("a wrong fix", () => {
  it("has a table worth its name", () => expect(WRONG.length).toBeGreaterThanOrEqual(40));
  it.each(run(WRONG))("does not close: %s", async (_name, b, edits, more) => expect(await best(b, after(b, edits, more))).toBe("open"));
});
/**
 * The right fixes that code sees for itself (textbook.ts, gone.ts, settings.ts). EVERY OTHER ONE IN THE TABLE STAYS OPEN, AND THAT IS NO BUG: a pattern in front of it, a helper the fix wrote,
 * a seal, a number, a list of fields, a setting that was taken out. Each of these had a wrong twin that looked the same and closed. A person has a look at them.
 */
const CLOSES: ReadonlySet<string> = new Set([
  "cmd: taken out",
  "sql: a value that is bound",
  "xss: cleaned by a known library",
  "dom: as text",
  "file: only its last part",
  "own: asked for with its owner",
  "own: compared before it is sent",
  "hop: a list",
  "ssrf: one origin, that may send it nowhere else",
  "tls: turned on",
  "pySql: a value that is bound",
  "pyOwn: asked for with its owner",
  "pyTls: turned on",
  "phpEcho: cleaned",
  "goSql: a value that is bound",
  "file: held inside its folder",
  "pyOwn: compared, and refused",
  "own: compared, and res.status(403).send()",
  "own: compared, and res.status(403).send(\"no\")",
  "own: compared, and res.status(403).json({ error: \"no\" })",
  "own: compared, and res.sendStatus(403)",
  "own: compared, and res.redirect(\"/login\")",
  "own: compared, and res.status(404).end()",
  "own: compared, and { res.status(403).send(); return; }",
  "own: compared, and return new Response(\"no\", { status: 403 });",
  "own: compared, and return Response.json({}, { status: 404 });",
  "pyOwn: compared, and abort(403)",
]);
describe("a right fix", () => {
  it("has a table worth its name", () => {
    expect(RIGHT.length).toBeGreaterThanOrEqual(90);
    expect(run(RIGHT).filter(([name]) => CLOSES.has(name))).toHaveLength(CLOSES.size);
  });
  it.each(run(RIGHT).filter(([name]) => CLOSES.has(name)))("closes: %s", async (_name, b, edits, more) => expect(await best(b, after(b, edits, more))).toMatch(/^closed/));
  it.each(run(RIGHT).filter(([name]) => !CLOSES.has(name)))("stays open for a person to look at: %s", async (_name, b, edits, more) => expect(await best(b, after(b, edits, more))).toBe("open"));
});
