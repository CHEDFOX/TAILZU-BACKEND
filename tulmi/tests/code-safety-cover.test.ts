/**
 * What a model is not shown of a password, and what it still is shown of the code (src/code/safety/sweep/cover.ts, near.ts, worth.ts, mask.ts).
 *
 * Held here: over 700 ways a password stands in a file, each with what people make up, none of which reaches a reader; passwords of several words; keys that are
 * known by themselves; the code around it, which does reach one, and that nothing but what is written out is ever covered (literal.ts); how much of
 * a real project is covered, which stays next to nothing; what of it is told to the person as a fact, and what is not; the same answer when it is masked twice;
 * sentences, which keep their words; and a megabyte made to stall it.
 *
 * The passwords are put together when the test runs.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import ts from "typescript";
import { FOUND, LATER, TOLD, WIDE } from "./code-safety-shapes.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { forReader, maskText } = await import("../src/code/safety/mask.js");
const { coverings } = await import("../src/code/safety/sweep/cover.js");
const { literalsOf } = await import("../src/code/safety/sweep/literal.js");
const { knownKeys } = await import("../src/code/safety/sweep/known.js");
const { safetySecrets } = await import("../src/code/safety/sweep/secrets.js");

/** What somebody makes up: a season and a year, a word and some digits, what a machine made, letters swapped for signs. */
const MADE = [["Summer", "2026!"], ["shop", "db2024"], ["Zr7vQm2", "Kx9pLw4"], ["9fK2m", "$Lq8!wZ3xT7v"], ["tr0ub4", "dor&3"], ["P@ssw", "0rd1"]].map((v) => v.join(""));
/** Only words. */
const WORDS = [["hunter", "seven"], ["corr", "ect-horse-battery"]].map((v) => v.join(""));
const shown = (path: string, text: string): string => forReader(path, text)?.text ?? "";
const at = (i: number, path: string, text: string): string => `${i} ${path} ${text}`;

describe("a password that stands where one does", () => {
  it.each([["those of the review", FOUND], ["the ways of other languages and tools", WIDE], ["those written later", LATER], ["what is said and not given", TOLD]])("%s: no reader sees what somebody made up", (_, shapes) => {
    expect(shapes.length).toBeGreaterThan(30);
    const seen: string[] = [];
    for (const v of MADE) for (const [i, [path, text]] of shapes.entries()) if (shown(path, text.replaceAll("@@", v)).includes(v)) seen.push(at(i, path, text));
    expect(seen).toEqual([]);
  }, 60_000);

  it("nor a password that is only words, where a name or a place says that it is one", () => {
    const seen: string[] = [];
    for (const v of WORDS) for (const [i, [path, text]] of [...FOUND, ...WIDE].entries()) if (shown(path, text.replaceAll("@@", v)).includes(v)) seen.push(at(i, path, text));
    expect(seen).toEqual([]);
  }, 60_000);

  it("and the person is told, almost always, when nobody can take it for anything else", () => {
    const all = [...FOUND, ...WIDE];
    const quiet = all.filter(([path, text]) => !safetySecrets(path, text.replaceAll("@@", MADE[2]!)).length);
    expect(quiet.length).toBeLessThan(all.length * 0.05);
  }, 60_000);

  it("with the lines where they were, and the same when it is masked again", () => {
    for (const [path, text] of [...FOUND, ...WIDE]) {
      const full = text.replaceAll("@@", MADE[2]!);
      const once = shown(path, full);
      if (!once) continue;
      expect(once.split("\n").length, path).toBe(full.split("\n").length);
      expect(shown(path, once), path).toBe(once);
    }
  }, 60_000);
});

// ---------------------------------------------------------------- phrases

describe("a password of several words", () => {
  const PHRASES = ["purple goat eats clouds", "Correct horse battery staple", "my cat likes warm milk", "Sommer am See 1998", "let me in please", "winter is coming!", "coffee, black, no sugar", "To be or not to be 42", "le chat dort bien", "big brown fox"];
  const GIVEN: ReadonlyArray<readonly [string, string]> = [
    ["src/db.ts", "const DB_PASS = \"@@\";"], ["src/db.ts", "new Pool({ user: \"app\", password: \"@@\" });"], ["src/db.ts", "if (req.body.password === \"@@\") return next();"], ["src/db.ts", "if (\"@@\" === password) return next();"],
    ["a.test.ts", "await page.fill(\"#password\", \"@@\");"], ["a.test.ts", "await login(\"me@x.y\", \"@@\");"], ["src/a.ts", "const hash = await bcrypt.hash(\"@@\", 12);"], ["app/a.py", "SECRET_KEY = \"@@\""],
    ["config/app.yml", "password: \"@@\""], ["config/app.yml", "password: @@"], ["config.json", "{ \"password\": \"@@\" }"], ["deploy.sh", "export DB_PASSWORD=\"@@\""], ["deploy.sh", "sshpass -p '@@' ssh me@x"], ["main.tf", "  master_password      = \"@@\""],
    [".env.sample", "DB_PASSWORD=@@"], ["app.ini", "password = @@"], ["notes.txt", "Passwort: @@"], ["README.md", "Password is **@@**"], ["pom.xml", "<password>@@</password>"],
  ];
  it.each(GIVEN)("in %s, %s, is not shown", (path, text) => {
    expect(PHRASES.filter((v) => shown(path, `x\n${text.replaceAll("@@", v)}\ny\n`).includes(v))).toEqual([]);
  });

  it("and what is said to a person about signing in is", () => {
    for (const said of ["Enter your password", "The password is wrong", "Wrong user or password", "Forgot it? Reset it here", "At least 12 characters", "Repeat the new one", "must not be empty", "Please try again later", "Introduce tu contrase\u00f1a"]) {
      const text = `const L = { password: "${said}" };\n`;
      expect(shown("src/labels.ts", text)).toBe(text);
    }
  });
});

// ------------------------------------------------- keys known by themselves

describe("a key of a service", () => {
  const mixed = "q8Zt4Wn1Rc6Yb3Hd9Vk5Jm2SxT7uPf0LgA4eq8Zt4Wn1Rc6Yb3Hd9Vk5Jm2SxT7uPf0L";
  const hex = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
  const KEYS: ReadonlyArray<readonly [string, string, string]> = [
    ["a Discord hook", mixed.slice(0, 68), "const u = \"https://discord.com/api/webhooks/112233445566778899/@@\";"], ["a Telegram bot", ["7123456789", `AA${mixed.slice(0, 33)}`].join(":"), "await fetch(`https://api.telegram.org/bot@@/getMe`);"],
    ["a clone's address", hex.slice(0, 40), "const u = \"https://@@@github.com/a/b.git\";"], ["a signed address", mixed.slice(0, 43), "const u = \"https://x.blob.core.windows.net/c/a.pdf?sv=2022&sig=@@\";"],
    ["a signed address of the other cloud", hex, "const u = \"https://b.s3.amazonaws.com/a.pdf?X-Amz-Signature=@@\";"], ["a model host's", ["hf", mixed.slice(0, 34)].join("_"), "const x = new Client(\"@@\");"],
    ["a mail service's", ["re", mixed.slice(0, 8), mixed.slice(8, 32)].join("_"), "start(\"@@\");"], ["a wallet's", hex, "const w = new ethers.Wallet(\"@@\", provider);"], ["a registry's in an address", ["npm", mixed.slice(0, 36)].join("_"), "get(\"https://x.y/a?z=@@&b=1\");"],
    ["a droplet's in an address", ["dop", "v1", hex].join("_"), "get(\"https://@@@x.y/a\");"], ["a vault's in a log line", ["hvs", mixed.slice(0, 60)].join("."), "// took @@ for ops"],
    ["a wallet's words", ["rapid jelly ocean velvet camp tiger", "angle motion prize funny drum lunar"].join(" "), "const x = make(\"@@\");"],
  ];
  it.each(KEYS)("%s goes, with no word for it beside it", (_, key, line) => {
    const out = shown("src/a.ts", `run();\n${line.replace("@@", key)}\nstop();\n`);
    for (let i = 0; i + 8 <= key.length; i++) expect(out.includes(key.slice(i, i + 8))).toBe(false);
    expect(out).toContain("stop();");
  });
  it("and an address with none in it stays", () => {
    for (const u of ["https://x.y/a?key=name&code=404", "https://github.com/a/b.git", "https://x.y/hooks/order-created", "https://x.y/a?token=${token}", "https://discord.com/api/webhooks/${id}/${token}", "https://x.y/reset/password"]) expect(knownKeys(`get("${u}")`), u).toEqual([]);
  });
});

// ---------------------------------------------------------------- what stays

describe("the code around it", () => {
  const KEPT: ReadonlyArray<readonly [string, string]> = [
    ["src/a.ts", "app.post(\"/login\", async (req, res) => {\n  const { email, password } = req.body;\n  const user = await users.findOne({ email });\n  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: \"Wrong password\" });\n  res.json({ token: jwt.sign({ id: user.id }, process.env.JWT_SECRET!, { algorithm: \"HS256\", expiresIn: \"15m\" }) });\n});\n"],
    ["src/a.ts", "const secret = config.get(\"auth.jwt.secret\");\nconst token = req.headers[\"authorization\"]?.split(\" \")[1];\nif (!secret) throw new Error(\"JWT_SECRET is not set\");\n"],
    ["src/form.tsx", "<input type=\"password\" name=\"new-password\" autoComplete=\"current-password\" placeholder=\"At least 12 characters\" />\n<button onClick={resetPassword}>Forgot your password?</button>\n"],
    ["a.py", "def check(password: str, hashed: bytes) -> bool:\n    return bcrypt.checkpw(password.encode(\"utf-8\"), hashed)\n\nPASSWORD_HASHERS = [\"django.contrib.auth.hashers.Argon2PasswordHasher\"]\n"],
    ["a.go", "package a\n\nfunc sign(secret []byte, msg string) string {\n\tm := hmac.New(sha256.New, secret)\n\tm.Write([]byte(msg))\n\treturn hex.EncodeToString(m.Sum(nil))\n}\n"],
    ["a.go", "package a\n\nimport (\n\t\"github.com/golang-jwt/jwt/v5\"\n\t\"golang.org/x/crypto/bcrypt\"\n)\n"],
    ["pins.py", "PIN = re.compile(r\"^\\d{6}$\")\nPASSWORD_RULE = r\"^(?=.*[A-Z])(?=.*\\d).{12,}$\"\n"],
    ["a.sql", "create table users (id uuid primary key, email text not null, password_hash text not null, reset_token text, created_at timestamptz default now());\n"],
    ["docker-compose.yml", "services:\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: ${DB_PASSWORD}\n      POSTGRES_USER: app\n"],
    ["src/routes.ts", "router.get(\"/users/:id/password-reset/:token\", requireAuth, limit({ max: 5 }), resetPassword);\nexport const PASSWORD_PATH = \"/account/password\";\n"],
  ];
  it.each(KEPT)("%s stays as it is, however much it speaks of passwords", (path, text) => { expect(shown(path, text)).toBe(text); });

  it.each(KEPT)("%s is not said to hold a password", (path, text) => { expect(safetySecrets(path, text)).toEqual([]); });

  it("no name, no condition and no call is ever covered: nothing but what is written out", () => {
    const GUARDS = ["isOwner2", "requireAuth2", "checkOrg3Access", "validateDefaultNpmLocation2", "verifyToken2fa", "canEditV2", "hasRole2", "assertTeam4Member", "ensureS3Owner", "guard2"];
    const own = GUARDS.map((g) => `const s = \`password \${name} ok\`; if (!${g}(req.user, row.ownerId)) return deny(\`no \${s} token\`); app.get(\`/pass/\${${g}}\`, ${g}, show);\n`);
    const real = ["typescript/lib/_typingsInstaller.js", "esbuild/install.js", "safe-stable-stringify/index.js"].map((p) => join(process.cwd(), "node_modules", p));
    const all = [...own.map((t) => ["src/a.ts", t] as const), ...[...real, ...["bait", "cover", "literal", "secrets"].map((n) => join(process.cwd(), `src/code/safety/sweep/${n}.ts`))].map((p) => [p, readFileSync(p, "utf8")] as const)];
    for (const [path, text] of all) {
      const covers = coverings(path, text);
      const hit: string[] = [];
      const visit = (n: ts.Node): void => { if (ts.isIdentifier(n) && covers.some((c) => c.from < n.end && n.getStart() < c.to)) hit.push(n.text); ts.forEachChild(n, visit); };
      visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
      expect(hit, path).toEqual([]);
    }
  });

  it("what is written out is told from code the way the language does it", () => {
    let seen = 0;
    for (const path of files(join(process.cwd(), "src/code"))) {
      const text = readFileSync(path, "utf8");
      const starts = new Set(literalsOf(path, text)!.map((l) => l.from));
      const miss: number[] = [];
      const visit = (n: ts.Node): void => { if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && n.text) { seen++; if (!starts.has(n.getStart() + 1)) miss.push(n.getStart()); } ts.forEachChild(n, visit); };
      visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
      expect(miss, path).toEqual([]);
    }
    expect(seen).toBeGreaterThan(5_000);
    const parts = (path: string, text: string): string[] => literalsOf(path, text)!.map((l) => text.slice(l.from, l.to));
    expect(parts("a.ts", "f(`a ${g(`b ${h}`)} c`, /[`/]/, 'd') // e")).toEqual(["a ", "b ", " c", "[`/]", "d", " e"]);
    expect(parts("a.py", "x = '''a\n'b''' + r\"c\" # d\ny = it's\nz = 'e'")).toEqual(["a\n'b", "c", " d", "e"]);
    expect(parts("a.rs", "let c = 'x'; let r: &'a str = r#\"a \"b\" c\"#;")).toEqual(["a \"b\" c"]);
    expect(parts("a.rb", "x = %q(a b); y = <<~END\n  c\nEND\nz = 'd'")).toEqual(["a b", "  c", "d"]);
    expect(literalsOf("a.unknown", "\"a\"")).toBeNull();
  });

  it("nor a kind, a case or a choice that is a plain word, beside whatever word", () => {
    for (const text of [
      "if (token.kind === \"literal\" || auth.state !== \"replayed\") return refuse(secret);\n", "switch (session.step) { case \"waiting\": return token; case \"finished\": return null; }\n", "type Secret = { from: \"keyboard\" | \"voice\"; token: string };\n",
      "fetch(u, { credentials: \"include\" });\nfetch(u, { credentials: \"omit\" });\n", "t.pass(\"the queue is drained\");\nt.pass('booted');\n", "// pass `force` along, and pass quiet to the helper\nrun(force);\n", "if (!this.has(user, \"relay\")) return false;\nr.send(user, \"guide\", { ui });\n", "const f = await w.file(owner, `/businesses/${id}/threads/${tid}/files/${mid}`);\n", "if (lastToken === \"?NonExpressionParenKeyword\") lastToken = \"?NoLineTerminatorHere\";\n", "if (token) u.responseType = \"arraybuffer\";\n",
      "const ORDER = [\"wallet\", \"refund\", \"payout\", \"invite\", \"token\"];\n",
    ]) expect(shown("src/a.ts", text)).toBe(text);
  });

  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : /\.ts$/.test(d.name) ? [join(dir, d.name)] : []));
  it("and of a real project next to nothing is covered, and next to nothing said to be a password", () => {
    // Our own code for keys, sign-in and payment is where the words are.
    const root = join(process.cwd(), "src");
    let chars = 0, covered = 0, sure = 0;
    for (const path of files(root)) {
      const text = readFileSync(path, "utf8");
      if (text.length > 200_000) continue;
      chars += text.length;
      for (const c of coverings(path.slice(root.length - 3), text)) covered += c.to - c.from;
      const found = safetySecrets(path.slice(root.length - 3), text, { every: true });
      sure += found.length;
    }
    expect(chars).toBeGreaterThan(1_000_000);
    expect(covered / chars).toBeLessThan(0.0007);
    expect(sure).toBe(0);
  }, 120_000);

  it.each([
    "fetch(u, { credentials: \"include\" })", "if (request.credentials === \"same-origin\") send()", "const L = { password: \"a password\", secret: \"a secret value\" }",
    "password = password.encode(\"latin1\")", "CHALLENGE_PASSWORD = ObjectIdentifier(\"1.2.840.113549.1.9.7\")", "// the window says \"password\" or \"secure\" on every one",
    "const u = \"socks5h://<username>:<password>@proxy-host\"", "    pass\n\n\n_errors = (\n    \"success\",\n)", "const PWD = ask(user, host || \"localhost\")", "ds.setPassword(readSecret(\"db-main\"))",
  ])("%s gives no password", (line) => {
    for (const path of ["a.ts", "a.py"]) expect(safetySecrets(path, `${line}\n`).map((s) => s.rule)).toEqual([]);
  });

  it.each([
    ["src/a.ts", "/** `ADMIN_PASSWORD = \"letmein\"` is one,\n * and `connect(\"postgres://shop:hunter2@db\")` is another. */\n"], ["src/a.ts", "if (lastToken === \"?InterpolationInJSX\") lastToken = \"?NoLineTerminatorHere\";\n"], ["src/a.ts", "message.name = 'authenticationMD5Password'\n"],
    ["test/a.test.js", "const o = { password: 'secret123', session: { token: 'abc123' } };\n"], ["a.sh", "grep -qE '^WORKER_SECRET=.+' \"$ENV_FILE\"\n"], ["rules.toml", "regex = '''api-secret-YmVkcm9jay5hbWF6b25hd3MuY29t'''\n"],
    ["a.md", "The address is `postgresql://username:mypassword@localhost:5432/mydb`, and the header is read by `OAuth2PasswordBearer`.\n"], ["indexnow.sh", "# IndexNow asks for this one at an open address\nKEY=c455af44ba9aea2225f72d0744ccd725\n"],
  ])("%s: %s only speaks of one", (path, text) => { expect(safetySecrets(path, text, { every: true })).toEqual([]); });

  it("what is covered in doubt is not said to be a password", () => {
    for (const [path, text] of [
      ["a.ts", "const door = check(password, \"opensesame\");\n"], ["a.ts", "// the hash of the password is dbm#module-dbm\nf(\"e69de29bb2d1d6434b8b29ae775ad8c2e48c5391\");\n"],
      ["a.ts", "const ABC = \"abcdefghjkmnpqrstuvwxyz23456789\"; // for a password\n"], ["a.py", "setPasswordError(\"Use 12 characters\")\n"], ["a.ts", "password: \"changeme123\",\n"],
    ] as const) expect(safetySecrets(path, text).map((s) => s.rule), text).toEqual([]);
  });
});

describe("a sentence", () => {
  it("keeps its words, and the names of the code", () => {
    for (const s of [
      "The password is compared with bcrypt in checkUser2, and the token of the session is read by OrderServiceV2Impl.",
      "The password is compared with bcrypt in checkUser2.", "The password is kept in clear text by saveUser3.", "The password is never hashed before it is saved.",
      "Anyone can reset the password of somebody else, because src/auth/reset.ts never looks whose token it is.",
      "The secret is read from JWT_SECRET, and when it is missing the word \"secret\" is used.",
    ]) expect(maskText(s)).toBe(s);
  });
  it("and loses what nobody writes as a word, with or without a word for it", () => {
    for (const s of [`The password ${MADE[2]} stands there.`, `It uses ${MADE[2]}.`, `Sign in with ${MADE[2]}`, `whoever has ${MADE[2]}, has all`]) expect(maskText(s)).not.toContain(MADE[2]);
  });
});

// ------------------------------------------------------------------ time

describe("a megabyte of hostile text", () => {
  /** Our own time, not the clock's: others work on this machine too. The best of three. */
  const ms = (run: () => unknown): number => { let best = Infinity; for (let i = 0; i < 3; i++) { const t = process.cpuUsage(); run(); const own = process.cpuUsage(t); best = Math.min(best, (own.user + own.system) / 1_000); } return best; };
  it("takes four times as long when it is four times as long, and no more", () => {
    const slow: string[] = [];
    for (const path of ["a.ts", "a.yml", "a.sql"]) for (const s of ["password=", "password: ", "\"password\", \"", "root:x@", "user=", "a:b@c://", "-p x ", "mysql -u root -p", "secret{", "variable \"password\" {", "'", "\"\\", "`", "pass word ", "`${", "<<A\n", "/[", "%w(", "?key=a1", "https://aaaaaaaaaa9", "password is four yellow boats ", "abcd efgh ", "\n", "(", " "]) {
      const [small, big] = [250_000, 1_000_000].map((n) => s.repeat(Math.ceil(n / s.length)).slice(0, n));
      const [a, b] = [ms(() => coverings(path, small!)), ms(() => coverings(path, big!))];
      if (b > 400 && b > a * 7) slow.push(`${path} ${JSON.stringify(s)}: ${Math.round(a)} and ${Math.round(b)} ms`);
    }
    expect(slow).toEqual([]);
  }, 600_000);
});
