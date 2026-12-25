/**
 * What the rules are sure of (src/code/safety/sweep/sent.ts, rule.ts, and every rule that is `sure`).
 *
 * A finding with nobody asked about it is said to a person as a fact. Held here: code that does it right, or may, is never one, whatever way it picks, compares or
 * checks what was sent; the same call with nothing around it still is one; and a check of something else, or one that is itself the flaw, takes nothing away.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { buildResolver } = await import("../src/code/project/graph.js");
const { kindOf } = await import("../src/code/safety/ledger.js");
const { sweepFile } = await import("../src/code/safety/sweep/index.js");

const resolver = buildResolver(["a.ts"], {});
const sweep = (path: string, text: string) => sweepFile({ path, kind: kindOf({ path, type: "blob" }), blobSha: "b".repeat(40) }, text, { resolver });
const sure = (path: string, text: string): string[] => sweep(path, text).found.map((f) => f.rule!);

/** Right, or right for all that one place shows. */
const RIGHT: ReadonlyArray<readonly [string, string, string]> = [
  // looked up in what the program has
  ["a.ts", "a list of its own", "const r = await fetch(HOSTS[req.query.h]);"],
  ["a.ts", "a list, and a path behind it", "const r = await fetch(HOSTS[req.query.h] + \"/v1/items\");"],
  ["a.ts", "a list in a template", "const r = await fetch(`https://${HOSTS[req.query.h]}/v1`);"],
  ["a.ts", "a map", "const r = await fetch(hosts.get(req.query.h));"],
  ["a.ts", "a list that may miss", "res.redirect(PAGES?.[req.query.to] ?? \"/\");"],
  ["a.ts", "a list by a key in quotes", "child_process.exec(JOBS[req.body[\"job\"]]);"],
  ["a.py", "a list", "r = requests.get(HOSTS[request.args[\"h\"]])"],
  ["a.py", "a list with a way out", "r = requests.get(HOSTS.get(request.args.get(\"h\"), DEFAULT))"],
  ["a.py", "a page by name", "return redirect(PAGES[request.args.get(\"next\")])"],
  ["a.go", "a list", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\tres, _ := http.Get(hosts[r.URL.Query().Get(\"h\")])\n}"],
  ["a.rb", "a list", "redirect_to PAGES[params[:to]]"],
  ["a.php", "a list", "<?php include $pages[$_GET['p']];"],
  ["a.php", "a list in brackets", "<?php include($pages[$_GET['p']] . '.php');"],
  // it only decides
  ["a.ts", "one of two commands", "child_process.exec(req.query.job === \"build\" ? \"make build\" : \"make test\");"],
  ["a.ts", "the other way round", "child_process.exec(\"build\" === req.query.job ? \"make build\" : \"make test\");"],
  ["a.ts", "there or not", "child_process.exec(req.query.full ? \"make all\" : \"make\");"],
  ["a.ts", "one of two places", "res.redirect(req.query.to === \"shop\" ? \"/shop\" : \"/\");"],
  ["a.ts", "in a list", "res.redirect(ALLOWED.includes(req.query.to) ? \"/shop\" : \"/\");"],
  ["a.ts", "in a set, by another name", "res.redirect(places.has(req.query.to) ? \"/shop\" : \"/\");"],
  ["a.py", "one of two places", "return redirect(\"/a\" if request.args.get(\"l\") == \"en\" else \"/b\")"],
  ["a.py", "in a list", "return redirect(\"/a\" if request.args.get(\"l\") in KNOWN else \"/b\")"],
  ["a.rb", "one of two places", "redirect_to(params[:to] == \"shop\" ? \"/shop\" : \"/\")"],
  ["a.php", "one of two commands", "<?php shell_exec($_GET['job'] === 'build' ? 'make build' : 'make test');"],
  // checked above, or in front of it
  ["a.ts", "a pattern above", "app.get(\"/f/:name\", (req, res) => {\n  if (!/^[a-z]+\\.png$/.test(req.params.name)) return res.sendStatus(404);\n  res.sendFile(\"/srv/files/\" + req.params.name);\n});"],
  ["a.ts", "a pattern that is run", "if (!/^[a-z]+$/.exec(req.params.name)) return;\nres.sendFile(\"/srv/\" + req.params.name);"],
  ["a.ts", "a pattern asked of it", "if (!req.params.name.match(/^[a-z]+$/)) return;\nres.sendFile(\"/srv/\" + req.params.name);"],
  ["a.ts", "a comparison above", "if (req.query.to !== \"/shop\" && req.query.to !== \"/cart\") return next();\nres.redirect(req.query.to);"],
  ["a.ts", "a comparison on its line", "if (req.query.to === \"/shop\") res.redirect(req.query.to);"],
  ["a.ts", "a list above", "if (!PLACES.includes(req.query.to)) return next();\nres.redirect(req.query.to);"],
  ["a.ts", "a list asked by its key", "if (!PLACES[req.query.to]) return next();\nres.redirect(req.query.to);"],
  ["a.ts", "a switch", "switch (req.query.to) {\n  case \"/a\": case \"/b\":\n    res.redirect(req.query.to);\n}"],
  ["a.ts", "a function that is called a check", "if (!isOurs(req.query.to)) return next();\nres.redirect(req.query.to);"],
  ["a.ts", "a schema for all of it", "bodySchema.parse(req.body);\nconst r = await fetch(req.body.url);"],
  ["a.ts", "a validator in front", "app.post(\"/x\", validate(shape), async (req, res) => {\n  const r = await fetch(req.body.url);\n});"],
  ["a.py", "a list above", "if request.args[\"to\"] not in PLACES:\n    abort(400)\nreturn redirect(request.args[\"to\"])"],
  ["a.py", "a pattern above", "if not re.fullmatch(r\"[a-z]+\", request.args[\"h\"]):\n    abort(400)\nos.system(\"ping \" + request.args[\"h\"])"],
  ["a.php", "a list above", "<?php\nif (in_array($_GET['p'], ['a', 'b'], true)) {\n  include $_GET['p'] . '.php';\n}"],
  ["a.php", "a list, or out", "<?php\nif (!in_array($_GET['p'], $known, true)) exit;\ninclude 'pages/' . $_GET['p'] . '.php';"],
  ["a.php", "only digits", "<?php\nif (!ctype_digit($_GET['id'])) exit;\necho $_GET['id'];"],
  ["a.go", "a list above", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\tif !allowed(r.FormValue(\"u\")) {\n\t\treturn\n\t}\n\tres, _ := http.Get(r.FormValue(\"u\"))\n}"],
  ["a.ts", "how it starts, in the call", "res.redirect(req.query.to.startsWith(\"/\") ? req.query.to : \"/\");"],
  ["a.ts", "a list, in the call", "res.redirect(PLACES.includes(req.query.to) ? req.query.to : \"/\");"],
  ["a.ts", "a list, in front of it", "PLACES.has(req.query.to) && res.redirect(req.query.to);"],
  ["a.py", "a list, behind it", "return redirect(request.args[\"to\"] if request.args[\"to\"] in PLACES else \"/\")"],
  ["a.py", "only letters", "if not request.args[\"h\"].isalnum():\n    abort(400)\nos.system(\"ping \" + request.args[\"h\"])"],
  ["a.rb", "a pattern", "return unless params[:host].match?(/\\A[a-z]+\\z/)\nsystem(\"ping \" + params[:host])"],
  // settings that something beside them makes right
  ["a.ts", "a cookie that a script must read", "res.cookie(\"theme\", \"dark\", { httpOnly: false });"],
  ["a.ts", "a token read before it is checked", "const who = jwt.verify(t, key, { ignoreExpiration: true });"],
  ["a.ts", "a certificate that is compared by hand", "const o = { rejectUnauthorized: false, checkServerIdentity: (h, c) => sameFingerprint(c) };"],
  ["a.ts", "only while it is written", "if (process.env.NODE_ENV !== \"production\") {\n  agent = new https.Agent({ rejectUnauthorized: false });\n}"],
  ["config/environments/development.rb", "a file for those who write it", "config.x = { verify_mode: OpenSSL::SSL::VERIFY_NONE }"],
  ["a.ts", "a field that is written", "row[req.body.field] = value;"],
  ["a.py", "rights in a program", "op.execute(\"alter table notes disable row level security;\")"],
  ["a.ts", "rights in a query", "await knex.raw(\"grant all on notes to anon;\");"],
  ["firestore.rules", "pages that everyone may read", "match /posts/{id} {\n  allow read: if true;\n}\n"],
  ["database.rules.json", "a list that everyone may read", "{ \"rules\": { \".read\": true, \".write\": false } }"],
  ["package.json", "a name in front of a list", "{\"name\":\"x\",\"dependencies\":{\"express\":\"4.19.0\",\"pg\":\"8.0.0\"}}"],
  ["infra/main.tf", "a site in a bucket", "resource \"aws_s3_bucket_acl\" \"site\" {\n  acl = \"public-read\"\n}\n"],
];

/** Written when the rules were done, to see what they had not been made for: other checks, other ways to pick, and what another function makes of it. */
const RIGHT_TOO: ReadonlyArray<readonly [string, string]> = [
  ["a.ts", "const url = new URL(req.query.u);\nif (url.host !== \"api.x.y\") throw new Error();\nawait fetch(req.query.u);"],
  ["a.ts", "const h = { a: \"https://a\", b: \"https://b\" }[req.query.h];\nawait fetch(h);"],
  ["a.ts", "await fetch({ a: \"https://a\", b: \"https://b\" }[req.query.h]);"],
  ["a.ts", "await fetch(`${BASE}/items/${encodeURIComponent(req.query.id)}`);"],
  ["a.ts", "await fetch(`${BASE}/items/${Number(req.query.id)}`);"],
  ["a.ts", "const { id } = z.object({ id: z.string().uuid() }).parse(req.body);\ndb.query(`select * from t where id = '${req.body.id}'`);"],
  ["a.ts", "app.get(\"/x\", (req,res)=>{ try { assertSafeUrl(req.query.u); } catch { return res.end(); }\n fetch(req.query.u); });"],
  ["a.py", "if request.args.get(\"next\") and url_has_allowed_host_and_scheme(request.args.get(\"next\"), None):\n    return redirect(request.args.get(\"next\"))"],
  ["a.py", "cmd = {\"b\": \"make b\"}[request.args[\"c\"]]\nos.system({\"b\": \"make b\"}[request.args[\"c\"]])"],
  ["a.py", "os.system(f\"ping {shlex.quote(request.args['h'])}\")"],
  ["a.py", "os.system(f\"ping {int(request.args['h'])}\")"],
  ["a.py", "match request.args[\"to\"]:\n    case \"/a\" | \"/b\":\n        return redirect(request.args[\"to\"])"],
  ["a.py", "return redirect(url_for(\"home\", tab=request.args[\"tab\"]))"],
  ["a.py", "r = requests.get(\"https://api.x.y/items\", params={\"q\": request.args[\"q\"]})"],
  ["a.go", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\tswitch r.FormValue(\"to\") {\n\tcase \"/a\":\n\t\thttp.Redirect(w, r, r.FormValue(\"to\"), 302)\n\t}\n}"],
  ["a.go", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\texec.Command(\"ls\", dirs[r.FormValue(\"d\")]).Run()\n}"],
  ["a.go", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\tif u, ok := hosts[r.FormValue(\"h\")]; ok {\n\t\thttp.Get(u)\n\t}\n}"],
  ["a.php", "<?php\necho $_GET['tab'] === 'a' ? 'A' : 'B';"],
  ["a.php", "<?php\necho isset($_GET['q']) ? 'yes' : 'no';"],
  ["a.php", "<?php\necho count($_POST['items']);"],
  ["a.php", "<?php\necho strlen($_POST['x']);"],
  ["a.php", "<?php\nif (preg_match('/^[a-z]+$/', $_GET['p'])) { include 'p/' . $_GET['p'] . '.php'; }"],
  ["a.php", "<?php\necho (int) $_GET['id'];"],
  ["a.php", "<?php\necho json_encode($_GET['q']);"],
  ["a.php", "<?php\nswitch ($_GET['p']) { case 'home': include 'home.php'; break; default: include '404.php'; }"],
  ["a.php", "<?php\necho $names[$_GET['n']] ?? 'none';"],
  ["a.php", "<?php\necho match($_GET['p']) { 'a' => 'x', default => 'y' };"],
  ["a.php", "<?php\n$ok = ['a.php','b.php'];\n$p = array_search($_GET['p'], $ok) !== false ? $_GET['p'] : 'a.php';\ninclude $_GET['p'] ? $p : 'a.php';"],
  ["a.rb", "redirect_to params[:to] if %w[/a /b].include?(params[:to])"],
  ["a.rb", "case params[:to]\nwhen \"/a\", \"/b\" then redirect_to params[:to]\nend"],
  ["a.rb", "redirect_to root_path(tab: params[:tab])"],
  ["a.rb", "system(\"ping\", params[:host])"],
  ["a.rb", "redirect_to URI.parse(params[:to]).path"],
  ["A.java", "if (!ALLOWED.contains(request.getParameter(\"to\"))) return;\nresponse.sendRedirect(request.getParameter(\"to\"));"],
  ["A.java", "response.sendRedirect(PAGES.get(request.getParameter(\"to\")));"],
  ["A.java", "response.sendRedirect(\"a\".equals(request.getParameter(\"to\")) ? \"/a\" : \"/b\");"],
  ["a.cs", "if (Url.IsLocalUrl(Request.Query[\"to\"])) return Redirect(Request.Query[\"to\"]);"],
  ["a.cs", "return Redirect(Pages[Request.Query[\"to\"]]);"],
  ["a.ts", "res.redirect(`/users/${req.params.id}`);"],
  ["a.ts", "res.redirect(301, `https://www.x.y${req.originalUrl}`);"],
  ["a.ts", "res.redirect(\"/search?q=\" + req.query.q);"],
  ["a.ts", "res.sendFile(req.params.name, { root: \"/srv/files\" });"],
  ["a.ts", "res.sendFile(path.join(ROOT, path.basename(req.params.name)));"],
  ["a.ts", "res.send({ q: req.query.q });"],
  ["a.ts", "res.json(req.query.q);"],
  ["a.ts", "res.send(String(req.query.a.length));"],
  ["a.ts", "User.find({ _id: String(req.body.id) });"],
  ["a.ts", "User.findOne({ email: req.body.email.toLowerCase() });"],
  ["a.ts", "if (typeof req.body.email !== \"string\") return res.end();\nUser.findOne({ email: req.body.email });"],
  ["a.ts", "Object.assign(row, pick(req.body, [\"a\", \"b\"]));"],
  ["a.ts", "app.use(mongoSanitize());\nUser.findOne({ email: req.body.email });"],
  ["a.ts", "fetch(process.env.API + \"/x\", { method: \"POST\", body: JSON.stringify(req.body) });"],
  ["a.ts", "fetch(\"https://api.x.y/x?q=\" + req.query.q);"],
  ["a.ts", "child_process.execFile(\"git\", [\"log\", \"--\", req.query.f]);"],
  ["a.ts", "child_process.exec(\"make\", { env: { T: req.query.t } });"],
  ["a.ts", "res.setHeader(\"Location\", LINKS[req.params.id]);"],
  ["a.ts", "res.redirect(links.find((l) => l.id === req.params.id)!.url);"],
  ["a.ts", "res.redirect(links.filter((l) => l.id === req.params.id)[0].url);"],
  ["a.ts", "res.redirect(await store.linkOf(req.params.id));"],
  ["a.ts", "await fetch(await urlOf(req.params.id));"],
  ["a.ts", "const r = await fetch(buildUrl(req.query.h));"],
  ["a.py", "return redirect(store.link(request.args[\"id\"]))"],
  ["a.php", "<?php\necho render($_GET['p']);"],
  ["a.php", "<?php\ninclude pageFor($_GET['p']);"],
  ["a.ts", "new RegExp(req.query.q ? \"a\" : \"b\");"],
];

/** Nothing around it could make it right. */
const WRONG: ReadonlyArray<readonly [string, string, string]> = [
  ["a.ts", "an address", "const r = await fetch(req.query.u);"],
  ["a.ts", "an address by a key in quotes", "const r = await fetch(req.query[\"u\"]);"],
  ["a.ts", "a part of an address", "const r = await fetch(`https://${req.query.host}/v1`);"],
  ["a.ts", "an address, or one of its own", "const r = await fetch(req.query.u || HOME);"],
  ["a.ts", "a command", "child_process.exec(\"ping \" + req.query.host);"],
  ["a.ts", "a command, and a list for the rest of it", "child_process.exec(TOOLS[req.query.t] + \" \" + req.query.host);"],
  ["a.ts", "a place to go to", "res.redirect(req.query.to);"],
  ["a.ts", "sent, and chosen by something sent", "res.redirect(req.query.go === \"1\" ? req.query.to : \"/\");"],
  ["a.ts", "only asked whether it is there", "if (req.query.to !== undefined) res.redirect(req.query.to);"],
  ["a.ts", "another thing is checked", "if (!KNOWN.includes(req.query.lang)) return next();\nres.redirect(req.query.to);"],
  ["a.ts", "the check is too far above to be of it", `if (!KNOWN.includes(req.query.to)) return next();\n${"log(1);\n".repeat(40)}res.redirect(req.query.to);`],
  ["a.py", "an address", "r = requests.get(request.args[\"u\"])"],
  ["a.py", "an address, asked by name", "r = requests.get(request.args.get(\"u\"))"],
  ["a.py", "a command", "os.system(\"ping \" + request.args[\"host\"])"],
  ["a.py", "the same thing twice", "a = mark_safe(request.GET[\"x\"])\nb = mark_safe(request.GET[\"x\"])"],
  ["a.go", "an address", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\tres, _ := http.Get(r.URL.Query().Get(\"u\"))\n}"],
  ["a.php", "a file", "<?php include $_GET['p'];"],
  ["a.php", "a page", "<?php echo $_GET['q'];"],
  ["a.php", "the same command twice", "<?php\nshell_exec(\"ping \" . $_GET['h']);\nshell_exec(\"ping \" . $_GET['h']);"],
  ["a.ts", "a function that hands it on", "const r = await fetch(String(req.query.u));"],
  ["a.py", "a text that is filled", "os.system(\"ping {}\".format(request.args[\"h\"]))"],
  ["a.go", "another", "package a\nfunc h(w http.ResponseWriter, r *http.Request) {\n\thttp.Get(fmt.Sprintf(\"http://%s/x\", r.FormValue(\"h\")))\n}"],
  ["a.php", "with its blanks taken off", "<?php echo trim($_GET['q']);"],
  ["a.php", "with its signs put back", "<?php include(urldecode($_GET['p']));"],
  ["a.rb", "a command", "system(\"ping \" + params[:host])"],
  ["a.ts", "a certificate", "const o = { rejectUnauthorized: false };"],
  ["db/a.sql", "rights", "alter table notes disable row level security;"],
  ["firestore.rules", "records that everyone may write", "match /posts/{id} {\n  allow read, write: if true;\n}\n"],
];

describe("what the rules are sure of", () => {
  it.each(RIGHT)("%s: %s is no finding", (path, _, text) => { expect(sure(path, text)).toEqual([]); });

  it("nor is any of those written later", () => {
    expect(RIGHT_TOO.flatMap(([path, text]) => { const said = sure(path, text); return said.length ? [`${said.join()} ${path} ${text}`] : []; })).toEqual([]);
  });

  it.each(WRONG)("%s: %s is one", (path, _, text) => { expect(sure(path, text).length).toBeGreaterThan(0); });

  it("what is no finding is not lost: a reader still gets the place", () => {
    const seen = RIGHT.filter(([path, , text]) => sweep(path, text).leads.length > 0).length;
    expect(seen).toBeGreaterThan(RIGHT.length * 0.9);
  });

  it("the second of two bad places is as sure as the first", () => {
    const twice = "a = mark_safe(request.GET[\"x\"])\nb = mark_safe(request.GET[\"x\"])";
    expect(sweep("a.py", twice).leads.filter((l) => l.sure).length + sweep("a.py", twice).found.reduce((n, f) => n + (f.also?.length ?? 0), 0)).toBeGreaterThan(1);
  });
});
