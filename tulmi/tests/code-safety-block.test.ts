/**
 * WHETHER A CHECK IS PASSED ON THE WAY (code/safety/block.ts, guard.ts, place.ts). Each case is a function with a danger in it (the line that says `danger`) and a check
 * (the line with a mark, `@@`). What stands in a branch that ends before the danger, what asks and lets through, and what only writes something down, stops nothing.
 */
import { describe, expect, it } from "vitest";
import { allLiteral, guardHolds, placesHeld } from "../src/code/safety/guard.js";
import { onlyComment, placeOf, viewsOf } from "../src/code/safety/place.js";

/** The word for a file with one mark and one danger in it. */
function word(text: string, path = "src/f.ts", o: { line?: number } = {}): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.includes("@@"));
  const clean = lines.map((l) => l.replace(/@@\s?/, ""));
  const bad = o.line ?? clean.findIndex((l) => l.includes("danger")) + 1;
  return guardHolds({ path, line: at + 1, quote: clean[at]!.trim() }, { finding: { path, line: bad, trail: [] }, texts: new Map([[path, clean.join("\n")]]), near: new Set() });
}
const ts = (...body: string[]): string => ["export async function f(req, res) {", ...body.map((l) => `  ${l}`), "}", ""].join("\n");
const py = (...body: string[]): string => ["def f(req):", ...body.map((l) => `    ${l}`), ""].join("\n");
const rb = (...body: string[]): string => ["def show", ...body.map((l) => `  ${l}`), "end", ""].join("\n");

describe("a check above the danger", () => {
  it("does not count in a branch that ended before it", () => {
    const text = 'import { logger } from "./log";\napp.get("/files", async (req, res) => {\n  if (req.query.preview) {\n    @@ if (!req.user.admin) return res.status(403).end();\n    return res.send("ok");\n  }\n  const x = req.query.dir;\n  danger("ls " + x);\n});\n';
    expect(word(text)).toBe("elsewhere");
    expect(word(ts("if (req.query.preview) {", "  @@ await requireAdmin(req);", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("if (req.query.preview)", "  @@ await requireAdmin(req);", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("if (req.query.preview) @@ await requireAdmin(req);", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ req.query.preview && requireAdmin(req);", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("for (const x of req.body.list) {", "  @@ if (!mine(x)) return res.end();", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("switch (req.body.kind) {", "  case 'a':", "    @@ await requireAdmin(req);", "    break;", "  case 'b':", "    danger(req);", "}"))).toBe("elsewhere");
    expect(word(ts("if (a) {", "  @@ await requireAdmin(req);", "} else {", "  danger(req);", "}"))).toBe("elsewhere");
    expect(word(ts("if (a) {", "  log();", "} else @@ if (!admin) return res.end();", "danger(req);"))).toBe("elsewhere");
    expect(word("func f(w http.ResponseWriter, r *http.Request) {\n\tif !live(r) {\n\t\t@@ requireAdmin(r)\n\t}\n\tdanger(r)\n}\n", "a.go")).toBe("elsewhere");
    expect(word("func f(w http.ResponseWriter, r *http.Request) {\n\tif p := preview(r); p {\n\t\t@@ requireAdmin(r)\n\t}\n\tdanger(r)\n}\n", "a.go")).toBe("elsewhere");
    expect(word("int f(int q) {\n#ifdef STRICT\n  @@ if (!allowed(q)) return 1;\n#endif\n  danger(q);\n}\n", "a.c")).toBe("elsewhere");
  });

  it("does not count when it finds out and lets through", () => {
    expect(word(ts("@@ if (!req.user.admin) {", "  warn(req);", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ if (!req.user.admin) res.status(403).end();", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ if (!req.user.admin) {", "  if (strict) return;", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ if (!req.user.admin) {", "  if (strict)", "    return;", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ if (!req.user.admin) {", "  list.forEach((x) => { return x; });", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("try {", "  @@ requireAdmin(req);", "} catch (e) {", "  note(e);", "}", "danger(req);"))).toBe("elsewhere");
    expect(word(ts("@@ requireAdmin(req).catch(() => null);", "danger(req);"))).toBe("elsewhere");
  });

  it("does not count when it only writes something down or counts", () => {
    for (const l of ['logger.info("asked");', "console.log(req.user.admin);", "req.log.warn(check(req));", "this.logger.debug(req.user);", "metrics.increment(name(req));", "await auditLog.write(req.user);", "Sentry.captureMessage(who(req));", "statsd?.count(req.user.id);"]) {
      expect(word(ts(`@@ ${l}`, "danger(req);")), l).toBe("elsewhere");
    }
    expect(word(ts("logger.info(", "  @@ allowed(req),", ");", "danger(req);"))).toBe("elsewhere");
    expect(word(py("@@ logging.info(allowed(req))", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("@@ print(allowed(req))", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word("<?php\nfunction f($q) {\n  @@ error_log(allowed($q));\n  danger($q);\n}\n", "a.php")).toBe("elsewhere");
  });

  it("counts when it is on the way and leaves on a no", () => {
    for (const body of [
      ["@@ if (!req.user.admin) return res.status(403).json({ error: 'no' });", "danger(req);"],
      ["@@ if (!req.user.admin) {", "  warn(req);", "  return res.status(403).json({", "    error: 'no',", "  });", "}", "danger(req);"],
      ["@@ if (!req.user.admin)", "  throw new Error('no');", "danger(req);"],
      ["if (!req.user.admin) {", "  @@ return res.status(403).end();", "}", "danger(req);"],
      ["@@ if (req.user.admin) {", "  danger(req);", "}"],
      ["@@ if (!req.user.admin) {", "  res.status(403).end();", "} else {", "  danger(req);", "}"],
      ["@@ await requireAdmin(req);", "if (x) { y(); }", "danger(req);"],
      ["try {", "  @@ requireAdmin(req);", "  danger(req);", "} catch (e) {", "  note(e);", "}"],
      ["try {", "  @@ requireAdmin(req);", "} catch (e) {", "  return res.status(403).end();", "}", "danger(req);"],
      ["@@ user || redirect('/login');", "danger(req);"],
      ["if (", "  @@ !req.user.admin ||", "  !req.user.org", ") {", "  return res.end();", "}", "danger(req);"],
      ["if (a) return 1;", "@@ if (!req.user.admin) return res.end();", "danger(req);"],
      ["if (a) {", "  return 1;", "} else @@ if (!req.user.admin) {", "  return 2;", "}", "danger(req);"],
      ["const order = await db.order.findFirst({", "  @@ where: { id: req.params.id, userId: me(req) },", "});", "danger(order);"],
    ]) expect(word(ts(...body)), body.join("\n")).toBe("holds");
    expect(word("func f(w http.ResponseWriter, r *http.Request) {\n\t@@ if err := check(r); err != nil {\n\t\thttp.Error(w, \"no\", 403)\n\t\treturn\n\t}\n\tdanger(r)\n}\n", "a.go")).toBe("holds");
    expect(word("func f(id: String) throws {\n  @@ guard let u = user(id) else {\n    throw No()\n  }\n  danger(u)\n}\n", "a.swift")).toBe("holds");
    expect(word("fn f(q: Q) -> R {\n    @@ if !allowed(&q) {\n        return Err(No);\n    }\n    danger(q)\n}\n", "a.rs")).toBe("holds");
  });

  it("is told by its indents where a language has no brackets", () => {
    expect(word(py("if preview:", "    @@ require_admin(req)", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("@@ if not req.user.admin:", "    warn(req)", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("try:", "    @@ require_admin(req)", "except Exception:", "    pass", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("if a:", "    @@ require_admin(req)", "else:", "    danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("for x in req.ids:", "    @@ require_owner(x)", "danger(req)"), "a.py")).toBe("elsewhere");
    expect(word(py("@@ if not req.user.admin:", "    warn(req)", "    raise No()", "danger(req)"), "a.py")).toBe("holds");
    expect(word(py("@@ if not req.user.admin: abort(403)", "danger(req)"), "a.py")).toBe("holds");
    expect(word(py("if not req.user.admin:", "    @@ raise No()", "danger(req)"), "a.py")).toBe("holds");
    expect(word(py("with db.lock():", "    @@ require_admin(req)", "danger(req)"), "a.py")).toBe("holds");
    expect(word(py("@@ if req.user.admin:", "    danger(req)"), "a.py")).toBe("holds");
    expect(word(rb("if preview", "  @@ authorize!(user)", "end", "danger(params)"), "a.rb")).toBe("elsewhere");
    expect(word(rb("@@ authorize!(user) if preview", "danger(params)"), "a.rb")).toBe("elsewhere");
    expect(word(rb("@@ redirect_to(root) unless user.admin?", "danger(params)"), "a.rb")).toBe("elsewhere");
    expect(word(rb("@@ redirect_to(root) and return unless user.admin?", "danger(params)"), "a.rb")).toBe("holds");
    expect(word(rb("@@ raise No unless user.admin?", "danger(params)"), "a.rb")).toBe("holds");
    expect(word(rb("@@ return head(:forbidden) unless user.admin?", "danger(params)"), "a.rb")).toBe("holds");
  });
});

describe("a check in a function of its own", () => {
  const door = 'import { app } from "./app";\nimport { mustBe } from "./must";\napp.get("/x", mustBe, (req, res) => {\n  danger(req);\n});\n';
  const at = (must: string): string => {
    const lines = must.split("\n");
    const i = lines.findIndex((l) => l.includes("@@"));
    const clean = lines.map((l) => l.replace(/@@\s?/, ""));
    return guardHolds({ path: "src/must.ts", line: i + 1, quote: clean[i]!.trim() }, { finding: { path: "src/door.ts", line: 4, trail: [] }, texts: new Map([["src/door.ts", door], ["src/must.ts", clean.join("\n")]]), near: new Set(["src/must.ts"]) });
  };
  const fn = (...body: string[]): string => ["export function mustBe(req, res, next) {", ...body.map((l) => `  ${l}`), "}", ""].join("\n");

  it("has to be passed by whoever comes out of that function", () => {
    expect(at(fn("@@ if (!req.user) return res.status(401).end();", "next();"))).toBe("holds");
    expect(at(fn("@@ if (!req.user) {", "  res.status(401).end();", "} else {", "  next();", "}"))).toBe("holds");
    expect(at(fn("@@ if (req.user) {", "  next();", "}"))).toBe("holds");
    expect(at(fn("if (req.query.old) {", "  @@ if (!req.user) return res.status(401).end();", "}", "next();"))).toBe("elsewhere");
    expect(at(fn("@@ if (!req.user) {", "  res.status(401).end();", "}", "next();"))).toBe("elsewhere");
    expect(at(fn("@@ console.warn(req.user);", "next();"))).toBe("elsewhere");
  });

  it("in a middleware file, is asked for the addresses its branch names and no others", () => {
    const mw = (l: string) => `export function middleware(req) {\n  if (${l}) {\n    if (!req.cookies.get("sid")) return new Response("no", { status: 401 });\n  }\n}\n`;
    const x = (l: string, path: string) => guardHolds({ path: "middleware.ts", line: 3, quote: 'if (!req.cookies.get("sid"))' }, {
      finding: { path, line: 2, trail: [] }, texts: new Map([["middleware.ts", mw(l)], [path, "export async function GET(req) {\n  return Response.json(await rows(req));\n}\n"]]), near: new Set(["middleware.ts"]),
    });
    expect(x('req.nextUrl.pathname.startsWith("/admin")', "app/admin/users/route.ts")).toBe("holds");
    expect(x('req.nextUrl.pathname.startsWith("/admin")', "app/api/users/route.ts")).toBe("elsewhere");
    expect(x('!req.nextUrl.pathname.startsWith("/admin")', "app/admin/users/route.ts")).toBe("elsewhere");
    expect(x('!req.nextUrl.pathname.startsWith("/login")', "app/admin/users/route.ts")).toBe("holds");
    expect(x("req.nextUrl.searchParams.has('x')", "app/admin/users/route.ts")).toBe("elsewhere");
  });
});

describe("a file that is hard to take apart", () => {
  // The end of one function and the start of the next, hidden: the check of the first must not become the second's.
  const two = (hide: [string, string]): string => `export function a(req) {\n  @@ requireAdmin(req);\n  x(${hide[0]}\n}\nexport function b(req) {\n  y(${hide[1]};\n  danger(req);\n}\n`;

  it("lends no function's check to the next one", () => {
    expect(word(two(["1);", "2)"]))).toBe("elsewhere");
    for (const hide of [["p, image/* );", "'*/')"], ["`", "`)"], ["{} / /[/*]/ );", "1); /* */ z()"]] as Array<[string, string]>) expect(word(two(hide)), hide.join(" ")).toBe("elsewhere");
    const jsx = "export function A({ user }) {\n  @@ requireAdmin(user);\n  return <p>any type (*/*) or image/* here</p>;\n}\nexport function B({ user }) {\n  // */\n  return danger(user);\n}\n";
    expect(word(jsx, "a.tsx")).toBe("elsewhere");
    const tick = "export function A({ user }) {\n  @@ requireAdmin(user);\n  return <p>a ` tick</p>;\n}\nexport function B({ user }) {\n  x(<p>and ` another</p>);\n  return danger(user);\n}\n";
    expect(word(tick, "a.tsx")).toBe("elsewhere");
    const quote = "export function A({ user, ok }) {\n  @@ requireAdmin(user);\n  return <div>{ok && <p>don't</p>}</div>;\n}\nexport function B({ user }) {\n  return danger(user);\n}\n";
    expect(word(quote, "a.tsx")).toBe("elsewhere");
  });

  it("still knows a check where the odd line stands below it, or comments are written the usual way", () => {
    const text = (extra: string) => `export function A({ user }) {\n  /* who may\n     { come in */\n  @@ if (!user.admin) throw new Error("no");\n  return danger(user);\n}\nexport const x = <p>${extra}</p>;\n`;
    expect(word(text("don't"), "a.tsx")).toBe("holds");
    expect(word(text("image/* files"), "a.tsx")).toBe("holds");
    expect(word(text("{/* a note\n over two lines */}"), "a.tsx")).toBe("holds");
  });

  it("takes no line of a page's words for a comment, nor the rest of the file with it", () => {
    for (const [path, t, line] of [
      ["src/run.ts", "function a(p) { if (p) /[/*]/.test(p); }\nexec(x);\n", 2], ["src/Help.tsx", "const a = <p>(*/*) or image/* here</p>;\nexec(x);\n", 2],
      ["web/x.php", "<?php $a = 1; ?>\n<p>all types: image/* </p>\n<?php system($_GET['c']); ?>\n", 3], ["views/user.pug", "extends layout\n#bio!= user.bio\n", 2],
      ["app/user.html.haml", "%h1 Hello\n#bio!= @user.bio\n", 2], ["views/user.slim", "h1 Hello\n#bio == @user.bio\n", 2],
    ] as const) {
      expect(onlyComment(path, t)(line), path).toBe(false);
      expect(viewsOf(path, t).bare[line - 1]!.trim(), path).not.toBe("");
    }
    expect(onlyComment("a.ts", "// a\nb();\n/* c\n d */\n")(1)).toBe(true);
    expect(onlyComment("a.ts", "// a\nb();\n/* c\n d */\n")(4)).toBe(true);
    expect(onlyComment("a.ts", "// a\nb();\n")(2)).toBe(false);
  });

  it("finds no guard in a file of a language nobody told us", () => {
    expect(word("%h1 Hello\n@@ if user.admin?\n#bio= danger\n", "a.haml")).toBe("elsewhere");
    expect(word("<?php\nfunction f($q) {\n  if ($p) {\n    @@ require_admin();\n  }\n  danger($q);\n}\n", "web/a.phtml")).toBe("elsewhere");
    expect(word("<?php\nfunction f($q) {\n  @@ if (!is_admin()) die();\n  danger($q);\n}\n", "web/a.phtml")).toBe("holds");
    expect(word("<?php\nfunction f($q) {\n  if ($p):\n    @@ require_admin();\n  endif;\n  danger($q);\n}\n", "a.php")).toBe("elsewhere");
  });
});

describe("in settings", () => {
  const at = (text: string, path = ".github/workflows/ci.yml") => word(text, path);
  it("only a line that keeps something out can stop what stands below it", () => {
    expect(at("jobs:\n  a:\n    @@ name: deploy\n    steps:\n      - run: danger\n")).toBe("elsewhere");
    expect(at("jobs:\n  a:\n    @@ permissions: read-all\n    steps:\n      - run: danger\n")).toBe("holds");
    expect(at("FROM node:20\n@@ WORKDIR /app\nRUN danger\n", "Dockerfile")).toBe("elsewhere");
  });
  it("the condition of one step is not the next one's", () => {
    expect(at("steps:\n  - @@ if: github.actor == 'me'\n    run: a\n  - run: danger\n".replace("- @@ if", "@@ - if"))).toBe("elsewhere");
    expect(at("steps:\n  @@ - if: github.actor == 'me'\n    run: danger\n")).toBe("holds");
  });
});

describe("a string with a hole in it", () => {
  const one = (path: string, l: string): boolean => allLiteral(placeOf(path, l), 1);
  it("is no constant, however its language writes the hole", () => {
    for (const [p, l] of [
      ["a.swift", 'db.execute("delete from t where id = \\(id)")'], ["a.swift", 'db.execute(#"delete \\#(id)"#)'], ["a.cs", 'db.Execute($"delete from t where id = {id}")'], ["a.cs", 'db.Execute($@"delete {id}")'],
      ["a.kt", 'db.execSQL("delete from t where id = $id")'], ["a.dart", "db.rawQuery('select $id')"], ["a.scala", 'db.run(sql"select $id")'], ["a.scala", 'db.run(s"select $id")'],
      ["a.py", 'db.execute(f"select {id}")'], ["a.py", "db.execute(rf'select {id}')"], ["a.py", 'db.execute(F"select {id}")'], ["a.rb", 'db.execute("select #{id}")'], ["a.rb", 'db.execute("select #@id")'],
      ["a.jsp", 'x.exec("<%= id %>")'], ["a.ejs", 'x.exec("<%= id %>")'], ["a.php", 'system("ls {$x}")'], ["a.sh", 'eval("$x")'], ["a.ex", 'System.cmd("ls #{x}")'], ["a.groovy", 'sh("ls ${x}")'], ["a.pl", 'system("ls @list")'],
      ["a.ts", "run(`ls ${x}`);"], ["a.ts", "run(sql`ls ${x}`);"], ["a.nim", 'exec(fmt"ls {x}")'], ["a.html", 'run("{{ x }}")'],
      ["a.ts", 'run("ls" /* , */ + x);'], ["a.tsx", 'run("ls", image/* x */);'],
    ] as const) expect(one(p, l), `${p} ${l}`).toBe(false);
    for (const [p, l] of [["a.swift", 'db.execute("delete from t where id = 1")'], ["a.py", 'db.execute("select 1", timeout=5)'], ["a.kt", 'val x = db.execSQL("select 1")'], ["a.ts", 'run("costs 5$ or {a}", "", true);'], ["a.ts", "run(`ls`);"]] as const) expect(one(p, l), l).toBe(true);
  });
  it("does not count as handed over beside the query", () => {
    const at = (path: string, l: string) => guardHolds({ path, line: 2, quote: l }, { finding: { path, line: 2, trail: [] }, texts: new Map([[path, `func f(id: String) {\n  ${l}\n}\n`]]), near: new Set() });
    expect(at("a.swift", 'db.run("select * from t where a = ?", [q])')).toBe("holds");
    expect(at("a.swift", 'db.run("select * from t where a = ? and id = \\(id)", [q])')).toBe("elsewhere");
    expect(at("a.cs", 'db.Query($"select * from t where a = @a and id = {id}", new { a });')).toBe("elsewhere");
    expect(at("a.kt", 'db.rawQuery("select * from t where a = ? and id = $id", arrayOf(q))')).toBe("elsewhere");
    expect(at("a.swift", 'x.innerHTML = escape(a) + "\\(id)"')).toBe("elsewhere");
  });
});

describe("the further places of a row", () => {
  it("are each asked about alone", () => {
    const text = 'import { app } from "./app";\napp.get("/a", (req, res) => {\n  if (!req.user) return res.end();\n  danger(req);\n});\napp.get("/b", (req, res) => {\n  danger(req);\n});\n';
    const g = { path: "src/a.ts", line: 3, quote: "if (!req.user) return res.end();" };
    const texts = new Map([["src/a.ts", text], ["src/b.ts", text]]);
    expect(placesHeld(g, { also: ["src/a.ts:7", "src/a.ts:4", "src/b.ts:4", "src/none.ts:4", "junk"], texts, near: new Set() })).toEqual(["src/a.ts:4"]);
    expect(placesHeld(undefined, { also: ["src/a.ts:4"], texts, near: new Set() })).toEqual([]);
  });
});
