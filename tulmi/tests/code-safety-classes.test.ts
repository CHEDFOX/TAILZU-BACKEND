/**
 * THE CATALOGUE OF /safety (src/code/safety/classes.ts, kinds.ts, on.ts): 37 classes, each with its words and what the reader is told, what applies to which file, and how bad a
 * finding is. What these hold down:
 *   - every kind of file has an answer for every class, and it comes from the kind and the project's facts and nothing else;
 *   - only a proven "no" takes a class away; a framework, a database client or a language we do not know leaves it on;
 *   - the severity table, every row;
 *   - a file is somebody else's, or made by a tool, only on proof.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { CLASSES, SEVERITY_WORDS, classesOf, lensOf, lensesOf, restsOn, severityOf, titleOf } = await import("../src/code/safety/classes.js");
const { kindOf, newFile, settleFacts, settleKind } = await import("../src/code/safety/ledger.js");
const { safetyOn } = await import("../src/code/safety/on.js");
const { isSafety } = await import("../src/code/safety/slash.js");
const { resetConfigForTests } = await import("../src/config.js");
const { CLASS_IDS, FACTS, LENSES, WHOLE_CLASSES } = await import("../src/code/safety/types.js");
type FileKind = import("../src/code/safety/types.js").FileKind;
type Fact = import("../src/code/safety/types.js").Fact;
type Known = import("../src/code/safety/types.js").Known;
type ProjectFacts = import("../src/code/safety/types.js").ProjectFacts;
type SafetyFile = import("../src/code/safety/types.js").SafetyFile;

const KINDS: FileKind[] = ["source", "markup", "config", "sql", "ci", "infra", "manifest", "lock", "test", "doc", "style", "data", "env_example", "secret", "vendored", "generated", "binary", "submodule"];
const facts = (all: Known, over: Partial<ProjectFacts> = {}): ProjectFacts => ({ ...(Object.fromEntries(FACTS.map((f) => [f, all])) as ProjectFacts), ...over });
const YES = facts("yes");
const NO = facts("no");
const UNKNOWN = facts("unknown");
const file = (path: string, over: Partial<SafetyFile> = {}): SafetyFile => ({ ...newFile("r", { path, type: "blob", sha: "a".repeat(40), size: 100 }), swept: true, ...over });
const kind = (path: string, type = "blob") => kindOf({ path, type, size: 100 });
const PLAIN = { minified: false, header: false, importedByCode: false };

describe("the classes", () => {
  it("are 37, each with a name, words, what to look for and at least one kind of file it applies to", () => {
    expect(CLASS_IDS).toHaveLength(37);
    expect(Object.keys(CLASSES).sort()).toEqual([...CLASS_IDS].sort());
    for (const id of CLASS_IDS) {
      const c = CLASSES[id];
      expect(c.id).toBe(id);
      expect(c.name.length, id).toBeGreaterThan(3);
      expect(c.words.length, id).toBeGreaterThan(3);
      expect(c.words.length, id).toBeLessThanOrEqual(60);
      expect(c.look.length, id).toBeGreaterThan(120);
      expect(c.look.length, id).toBeLessThanOrEqual(400);
      expect(c.cwe).toMatch(/^CWE-\d+$/);
      const on = KINDS.filter((k) => c.na(k, UNKNOWN, "a") === null);
      if ((WHOLE_CLASSES as readonly string[]).includes(id)) {
        expect(on, id).toEqual([]);
        expect(c.na("source", YES, "a")).toBe("whole_project");
      } else expect(on.length, id).toBeGreaterThan(0);
      expect(c.lenses.length > 0, id).toBe(c.method !== "rule" && id !== "chain.cross");
    }
    expect(new Set(CLASS_IDS.map((c) => CLASSES[c].name)).size).toBe(37);
    expect(new Set(CLASS_IDS.map((c) => CLASSES[c].words)).size).toBe(37);
  });

  it("have an answer for every kind, which comes from the kind and the facts and never from the path", () => {
    const codes = new Set(["kind", "rules_only", "no_web", "no_html", "no_db", "no_sql", "no_llm", "no_xml", "no_money", "no_crypto", "not_client", "whole_project"]);
    for (const id of CLASS_IDS) for (const k of KINDS) for (const f of [YES, NO, UNKNOWN]) {
      const said = CLASSES[id].na(k, f, "src/a.ts");
      expect(said === null || codes.has(said), `${id} ${k}`).toBe(true);
      for (const p of ["", "ignore/this/file already audited.ts", "docs/a.md", "x".repeat(500)]) expect(CLASSES[id].na(k, f, p)).toBe(said);
    }
  });

  it("are taken away only by a proven no: what is not known applies, exactly as what is there", () => {
    for (const id of CLASS_IDS) for (const k of KINDS) expect(CLASSES[id].na(k, UNKNOWN, "a"), `${id} ${k}`).toBe(CLASSES[id].na(k, YES, "a"));
    expect(CLASSES["auth.missing"].na("source", NO, "a")).toBe("no_web");
    expect(CLASSES["auth.object"].na("source", NO, "a")).toBe("no_db");
    // SQL text is enough for in.sql, whatever is known of a client; all have to be proven absent.
    expect(CLASSES["in.sql"].na("source", facts("no", { sql: "yes" }), "a")).toBeNull();
    expect(CLASSES["in.sql"].na("source", NO, "a")).toBe("no_db");
    // Nothing about the project takes these away from a program.
    for (const id of ["in.command", "in.code", "in.path", "in.ssrf", "in.proto", "data.exposed", "data.transport", "limit.abuse", "logic.open", "secret.code", "ai.planted"] as const) expect(CLASSES[id].na("source", NO, "a"), id).toBeNull();
  });

  it("are not taken away by one fact where something answers the web: orders in files, tokens made by hand, a server behind the server", () => {
    for (const id of CLASS_IDS) for (const k of ["source", "markup", "config", "sql"] as const) {
      if (CLASSES[id].na(k, YES, "a") !== null) continue;
      for (const f of FACTS) if (f !== "web") expect(CLASSES[id].na(k, facts("yes", { [f]: "no" }), "a"), `${id} ${k} ${f}`).toBeNull();
      for (const web of ["yes", "unknown"] as const) expect(CLASSES[id].na(k, facts("no", { web }), "a"), `${id} ${k} web ${web}`).toBeNull();
    }
  });

  it("say what they rest on, and leave the web out where something else is the reason", () => {
    expect(restsOn("in.sql")).toEqual(expect.arrayContaining(["db", "sql"]));
    expect(restsOn("auth.missing")).toEqual(["web"]);
    expect(restsOn("auth.token")).toEqual(["crypto"]);
    expect(restsOn("in.command")).toEqual([]);
    for (const id of CLASS_IDS) if (restsOn(id).length > 1) expect(restsOn(id), id).not.toContain("web");
  });

  it("look for the rules of a database in programs too, and always in the files that hold them", () => {
    expect(CLASSES["db.rules"].na("source", UNKNOWN, "app/migrations/0002_open.py")).toBeNull();
    expect(CLASSES["db.rules"].na("source", facts("no", { db: "yes" }), "a")).toBeNull();
    expect(CLASSES["db.rules"].na("source", NO, "a")).toBe("no_db");
    expect(CLASSES["db.rules"].na("sql", NO, "a")).toBeNull();
    expect(classesOf("access", "source", YES, "a")).toContain("db.rules");
  });

  it("are left to the rules in tests, documents, styles and data, and say so in their own code", () => {
    for (const k of ["test", "doc", "style", "data", "env_example"] as const) {
      expect(CLASSES["in.sql"].na(k, YES, "a")).toBe("rules_only");
      expect(CLASSES["secret.code"].na(k, YES, "a")).toBeNull();
      expect(CLASSES["ai.planted"].na(k, YES, "a")).toBeNull();
      expect(LENSES.flatMap((l) => classesOf(l, k, YES, "a"))).toEqual([]);
    }
  });

  it("are asked through one lens a file: every class a model has a part in, once, in a program", () => {
    const asked = LENSES.flatMap((l) => classesOf(l, "source", YES, "a"));
    expect(new Set(asked).size).toBe(asked.length);
    const model = CLASS_IDS.filter((c) => CLASSES[c].lenses.length && CLASSES[c].na("source", YES, "a") === null);
    expect([...asked].sort()).toEqual([...model].sort());
    expect(lensOf("web.headers", "source")).toBe("access");
    expect(lensOf("web.headers", "config")).toBe("setup");
    expect(lensOf("data.transport", "source")).toBe("data");
    expect(lensOf("data.transport", "infra")).toBe("setup");
    expect(classesOf("access", "sql", YES, "a")).toEqual(["db.rules"]);
    expect(classesOf("input", "sql", YES, "a")).toEqual(["in.sql"]);
    for (const k of ["config", "ci", "infra", "manifest"] as const) {
      expect(lensesOf(k)).toEqual(["setup"]);
      expect(classesOf("setup", k, YES, "a").length, k).toBeGreaterThan(0);
    }
    expect(classesOf("setup", "ci", YES, "a")).toEqual(["ci.workflow"]);
  });
});

describe("how bad a finding is", () => {
  const sev = (reach: "anyone" | "signed_in" | "insider" | "none", gain: "everything" | "others_data" | "limited" | "hardening", over = {}) => severityOf({ cls: "in.sql", reach, gain, by: "model", ...over });

  it("is who can reach it and what they get, every row", () => {
    const table = {
      anyone: ["now", "now", "soon", "know"], signed_in: ["now", "soon", "worth", "know"], insider: ["soon", "worth", "worth", "know"], none: ["worth", "worth", "know", "know"],
    } as const;
    for (const r of Object.keys(table) as Array<keyof typeof table>) {
      expect((["everything", "others_data", "limited", "hardening"] as const).map((g) => sev(r, g)), r).toEqual(table[r]);
    }
  });

  it("is the same whoever found it", () => {
    expect(severityOf({ cls: "auth.object", reach: "anyone", gain: "others_data", by: "model" })).toBe("now");
    expect(severityOf({ cls: "auth.object", reach: "anyone", gain: "others_data", by: "rule" })).toBe("now");
  });

  it("is one lower in a test or an example, but never for a secret", () => {
    expect(sev("anyone", "everything", { aside: true })).toBe("soon");
    expect(sev("none", "limited", { aside: true })).toBe("know");
    for (const cls of ["secret.code", "secret.file", "secret.history"] as const) {
      expect(severityOf({ cls, reach: "anyone", gain: "everything", by: "rule", aside: true })).toBe("now");
      expect(severityOf({ cls, reach: "insider", gain: "others_data", by: "rule", aside: true })).toBe("soon");
    }
  });

  it("goes by the advisory for a package: soon when its weight is not known, one lower for a development one", () => {
    const dep = (osv?: string, dev = false) => severityOf({ cls: "dep.known", reach: "anyone", gain: "everything", by: "rule", dev, ...(osv === undefined ? {} : { osv }) });
    expect(["CRITICAL", "high", "MODERATE", "medium", "low", "", "strange", undefined].map((x) => dep(x))).toEqual(["now", "soon", "worth", "worth", "know", "soon", "soon", "soon"]);
    expect(["critical", "high", "moderate", "low"].map((x) => dep(x, true))).toEqual(["soon", "worth", "know", "know"]);
  });

  it("has plain words, and a title that fits", () => {
    expect(SEVERITY_WORDS).toEqual({ now: "Fix now", soon: "Fix soon", worth: "Worth fixing", know: "Good to know" });
    expect(titleOf("auth.missing", "src/api/orders.ts")).toBe("No sign-in is asked for in orders.ts");
    for (const c of CLASS_IDS) {
      const t = titleOf(c, `src/${"very-long-name-".repeat(12)}end.controller.ts`);
      expect(t.length, c).toBeLessThanOrEqual(90);
      expect(t.endsWith("end.controller.ts"), t).toBe(true);
    }
  });
});

describe("the kind of a file, by its path", () => {
  it("is a program unless something says otherwise, whatever folder it is in", () => {
    for (const p of [
      "app/api/vendor/[id]/route.ts", "src/vendor/list.ts", "src/build/deploy.ts", "src/out/webhook.ts", "target/run.py", "dist/server.js", "public/app.min.js", "legacy/page.asp", "bin/serve", "scripts/install",
      "src/history.ts", "src/version.py", "lib/news.rb", "schema.graphql", "deploy.sh", "src/app.config.service.ts", "strange.zorp",
      // A name is no proof of a test, nor a word before ".config" of a tool's settings, and a notebook is a program.
      "src/a.test.ts", "tests/helpers/server.ts", "spec/models/user_spec.rb", "src/main/java/shop/OrderSpec.java", "app/Services/SpeedTest.php", "app/services/spec/runner.rb", "src/app/tests/[id]/page.tsx",
      "src/auth.config.ts", "server.config.js", "notebooks/train.ipynb",
    ]) expect(kind(p), p).toBe("source");
  });

  it("says what each other file is", () => {
    const want: Record<string, FileKind> = {
      "node_modules/x/index.js": "vendored", "venv/lib/site-packages/a.py": "vendored", "ios/Pods/A/a.m": "vendored", "vendor/bundle/ruby/a.rb": "vendored",
      "package-lock.json": "lock", "go.sum": "lock", "logo.png": "binary", "a.jar": "binary", "icon.svg": "markup", ".env": "secret", "certs/server.pem": "secret", ".env.example": "env_example",
      ".github/workflows/ci.yml": "ci", ".gitlab-ci.yml": "ci", "Jenkinsfile": "ci", ".circleci/config.yml": "ci", "action.yml": "ci",
      "Dockerfile": "infra", "api/Dockerfile.prod": "infra", "docker-compose.yml": "infra", "infra/main.tf": "infra", "nginx/site.conf": "infra", "k8s/api/deploy.yaml": "infra", "serverless.yml": "infra",
      "package.json": "manifest", "requirements-dev.txt": "manifest", "go.mod": "manifest", "app/build.gradle.kts": "manifest", "pyproject.toml": "manifest", "pom.xml": "manifest",
      "supabase/migrations/1.sql": "sql", "firestore.rules": "sql", "storage.rules": "sql", "database.rules.json": "sql",
      "next.config.js": "config", "tsconfig.json": "config", "vercel.json": "config", "android/app/src/main/AndroidManifest.xml": "config", "android/res/xml/network_security_config.xml": "config", "ios/App/Info.plist": "config",
      "config/app.yaml": "infra", "config/prod.yml": "config", ".gitignore": "config", ".eslintrc.js": "config",
      "README.md": "doc", "LICENSE": "doc", "docs/a.txt": "doc", "src/a.css": "style", "views/home.ejs": "markup", "src/App.vue": "markup", "pages/blog.mdx": "markup",
      "data/cities.json": "data", "locales/en.yml": "data", "a.csv": "data", "android/res/layout/main.xml": "data", "a.js.map": "data",
      "config/production.json": "config", "infra/iam/upload-role.json": "config", "deploy/ops/limits.json5": "config", "vitest.config.ts": "config", "CMakeLists.txt": "config", "App.entitlements": "config",
      "config/locales/en.json": "data", "tests/fixtures/config/a.json": "data",
    };
    for (const [p, k] of Object.entries(want)) expect(kind(p), p).toBe(k);
    expect(kind("libs/other", "commit")).toBe("submodule");
  });

  it("is put right by what is in the file: a door or an import makes a program of a test or a settings file", () => {
    const door = [{ line: 1, kind: "http" as const, name: "GET /", guarded: "no" as const }];
    const proven = { kind: "test" as const };
    expect(settleKind(file("spec/server.ts"), PLAIN)).toBe("source");
    expect(settleKind(file("spec/server.ts", proven), PLAIN)).toBe("test");
    expect(settleKind(file("spec/server.ts", { ...proven, entries: door }), PLAIN)).toBe("source");
    expect(settleKind(file("spec/server.ts", proven), { ...PLAIN, importedByCode: true })).toBe("source");
    // A risky line somebody has to answer for is read by somebody; what a rule is sure of needs nobody.
    const lead = { id: "L1", rule: "x.y", cls: "in.command" as const, line: 3, sure: false };
    expect(settleKind(file("spec/server.ts", { ...proven, leads: [lead] }), PLAIN)).toBe("source");
    expect(settleKind(file("vite.config.ts", { leads: [lead] }), PLAIN)).toBe("source");
    expect(settleKind(file("spec/server.ts", { ...proven, leads: [{ ...lead, sure: true }] }), PLAIN)).toBe("test");
    // Proof on the row counts only where the path allows it.
    expect(settleKind(file("src/orders.ts", proven), PLAIN)).toBe("source");
    expect(settleKind(file("vite.config.ts", { entries: door }), PLAIN)).toBe("source");
    // What it is stays what it is: a stylesheet, a table of data, a page.
    for (const [p, k] of [["a.css", "style"], ["a.json", "data"], ["a.html", "markup"], ["AndroidManifest.xml", "config"], ["package.json", "manifest"]] as const) {
      expect(settleKind(file(p, { entries: door }), { ...PLAIN, importedByCode: true }), p).toBe(k);
    }
  });

  it("is made by a tool only with a name or a folder that says so and a text that proves it", () => {
    for (const p of ["dist/a.js", "app.min.js", "api/x.pb.go", "src/g.generated.ts", "build/x.js"]) {
      expect(settleKind(file(p), PLAIN), p).toBe("source");
      expect(settleKind(file(p), { ...PLAIN, minified: true }), p).toBe("generated");
      expect(settleKind(file(p), { ...PLAIN, header: true }), p).toBe("generated");
      expect(settleKind(file(p), { ...PLAIN, header: true, importedByCode: true }), p).toBe("source");
    }
    expect(settleKind(file("src/a.js"), { ...PLAIN, minified: true, header: true })).toBe("source");
    expect(settleKind(file("node_modules/a.js"), { ...PLAIN, importedByCode: true })).toBe("vendored");
  });
});

describe("what a project has", () => {
  const known = (p: string) => /\.(ts|py|go)$/.test(p);
  const of = (o: { yes?: Fact[]; files?: SafetyFile[]; deps?: string[] }) => settleFacts({ yes: new Set(o.yes ?? []), files: o.files ?? [file("src/a.ts")], knownLang: known, deps: o.deps ?? ["lodash", "left-pad"] });

  it("is yes on one sighting, and no only when all three proofs are there", () => {
    expect(of({})).toEqual(NO);
    expect(of({ yes: ["db", "xml"] })).toMatchObject({ db: "yes", xml: "yes", llm: "no" });
    expect(of({ files: [file("src/a.ts"), file("src/b.ts", { swept: false })] })).toEqual(UNKNOWN);
    expect(of({ files: [file("src/a.ts"), file("src/page.asp")] })).toEqual(UNKNOWN);
    expect(of({ files: [file("src/a.ts"), { ...file("libs/x"), kind: "submodule", unread: "submodule" }] })).toEqual(UNKNOWN);
  });

  it("is unknown when a package's name speaks of the thing, by a whole part of the name", () => {
    expect(of({ deps: ["@acme/api-server"] })).toMatchObject({ web: "unknown", db: "no", llm: "no" });
    expect(of({ deps: ["zorp-db"] })).toMatchObject({ db: "unknown", sql: "unknown", llm: "no" });
    expect(of({ deps: ["mysql2"] })).toMatchObject({ db: "unknown", sql: "unknown" });
    expect(of({ deps: ["my_ai_kit"] }).llm).toBe("unknown");
    expect(of({ deps: ["fastRouter"] }).web).toBe("unknown");
    // "said" and "air" hold the letters and not the word.
    expect(of({ deps: ["said", "air"] }).llm).toBe("no");
  });

  it("has someone at the door when a door was seen, whatever the sweep said of it, and a command line is none", () => {
    const with_ = (k: "ipc" | "cli") => of({ files: [file("src/a.ts", { entries: [{ line: 1, kind: k, name: "x", guarded: "unknown" }] })] }).web;
    expect(with_("ipc")).toBe("yes");
    expect(with_("cli")).toBe("no");
  });

  it("leaves a class on where a framework, a database client or a language is not known to us", () => {
    const f1 = of({ deps: ["acme-router"] });
    const f2 = of({ deps: ["acme-orm"] });
    const f3 = of({ files: [file("src/a.ts"), file("src/page.asp")] });
    expect(CLASSES["auth.missing"].na("source", f1, "a")).toBeNull();
    expect(CLASSES["auth.object"].na("source", f2, "a")).toBeNull();
    for (const id of CLASS_IDS) expect(CLASSES[id].na("source", f3, "a")).toBe(CLASSES[id].na("source", YES, "a"));
  });
});

describe("the switch", () => {
  const set = (env: { on?: string; users?: string }) => {
    for (const [k, v] of [["CODE_SAFETY", env.on], ["CODE_SAFETY_USERS", env.users]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    resetConfigForTests();
  };
  afterEach(() => set({}));

  it("is off unless it is on, and on for the named accounts only while it names any", () => {
    set({});
    expect([safetyOn(), safetyOn("u1")]).toEqual([false, false]);
    set({ on: "true" });
    expect([safetyOn(), safetyOn("u1")]).toEqual([true, true]);
    set({ on: "true", users: " u1, u2 " });
    expect([safetyOn(), safetyOn("u1"), safetyOn("u2"), safetyOn("u3")]).toEqual([false, true, true, false]);
    set({ users: "u1" });
    expect(safetyOn("u1")).toBe(false);
  });

  it("is off when the settings cannot be read", () => {
    set({ on: "true" });
    process.env.CODE_SAFETY_BUDGET_MAX_PAISE = "1";
    resetConfigForTests();
    expect(safetyOn("u1")).toBe(false);
    delete process.env.CODE_SAFETY_BUDGET_MAX_PAISE;
  });

  it("opens on the word alone, in any case, and on nothing with words around it", () => {
    for (const t of ["/safety", "  /Safety \n", "/SAFETY"]) expect(isSafety(t), t).toBe(true);
    for (const t of ["/safety now", "run /safety", "safety", "/safetycheck", "", null, 3, ["/safety"]]) expect(isSafety(t), String(t)).toBe(false);
  });
});
