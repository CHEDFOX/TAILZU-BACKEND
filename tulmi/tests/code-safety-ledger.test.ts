/**
 * THE LEDGER OF /safety (src/code/safety/ledger.ts). What these hold down:
 *   - for any tree and at any moment, looked + na + gap + open is files x classes: nothing can be missing without being said;
 *   - a window closes on what was closed and nothing else; what a reader was unsure of stays open for one second look and is then a gap;
 *   - giving up names what was left, and "Read the rest" opens exactly that again;
 *   - a model that stopped paying attention is not believed for what it closed before;
 *   - a file that holds a door is read closely, wherever it sits; the way from a door to a risky line in another file is found.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const L = await import("../src/code/safety/ledger.js");
const { CLASSES, classesOf, lensOf } = await import("../src/code/safety/classes.js");
const { CLASS_IDS, FACTS, GAPS_MAX, LENSES, WHOLE_CLASSES } = await import("../src/code/safety/types.js");
type ClassId = import("../src/code/safety/types.js").ClassId;
type Lead = import("../src/code/safety/types.js").Lead;
type ProjectFacts = import("../src/code/safety/types.js").ProjectFacts;
type SafetyFile = import("../src/code/safety/types.js").SafetyFile;
type SafetyFinding = import("../src/code/safety/types.js").SafetyFinding;
type SafetyRun = import("../src/code/safety/types.js").SafetyRun;

const YES = Object.fromEntries(FACTS.map((f) => [f, "yes"])) as ProjectFacts;
const NO = Object.fromEntries(FACTS.map((f) => [f, "no"])) as ProjectFacts;
const NONE = { focus: new Set<string>(), shape: new Map<string, { minified: boolean; header: boolean }>() };
const file = (path: string, over: Partial<SafetyFile> = {}, size = 1_000): SafetyFile => ({ ...L.newFile("r", { path, type: "blob", sha: "a".repeat(40), size }), swept: true, ...over });
const door = (guarded: "yes" | "no" | "unknown" = "no", kind: "http" | "cli" = "http") => ({ line: 1, kind, name: "GET /", guarded });
const lead = (cls: ClassId = "in.sql", over: Partial<Lead> = {}): Lead => ({ id: `${cls}:1`, rule: "r", cls, line: 1, sure: false, ...over });
const run = (over: Partial<SafetyRun> = {}): SafetyRun => ({
  id: "r", userId: "u", projectId: "p", auditJobId: null, fixJobId: null, status: "auditing", stage: "settle", partial: false, version: 1, branch: "main", sha: "", isPublic: false, rulesV: 1,
  cursor: {}, threat: null, whole: {}, counts: null, gaps: [], estimate: null, fixBranch: "", fixRound: 0, reason: "", createdAt: 0, updatedAt: 0, endedAt: null, ...over,
});
const planned = (files: SafetyFile[], facts = YES, o = NONE): SafetyFile[] => { L.plan(files, facts, o); return files; };
const one = (path = "src/a.ts", over: Partial<SafetyFile> = {}, size = 1_000): SafetyFile => planned([file(path, over, size)])[0]!;
const by = (files: SafetyFile[], path: string): SafetyFile => files.find((f) => f.path === path)!;
const closeAll = (f: SafetyFile, model = "m/one"): void => {
  for (const l of LENSES) for (let w = 0; w < (f.lens[l]?.need ?? 0); w += 1) L.close(f, l, w, { model, depth: "once", unsure: [] });
};
const PER_FILE = CLASS_IDS.length - WHOLE_CLASSES.length;

/** The same numbers every time: a tree that fails can be looked at. */
function dice(seed: number) {
  let s = seed;
  const next = () => { s = (s * 1_664_525 + 1_013_904_223) % 4_294_967_296; return s / 4_294_967_296; };
  return { next, pick: <T>(l: readonly T[]): T => l[Math.floor(next() * l.length)]!, chance: (p: number) => next() < p };
}

const PATHS = [
  "src/a.ts", "src/b.py", "app/vendor/x.ts", "vendor/modules.txt", "vendor/dep/a.go", "node_modules/x/i.js", "dist/m.js", "a.min.js", "tests/t.test.ts", "spec/server.rb", "README.md", "a.css", "d.json", ".env", ".env.example",
  "package.json", "yarn.lock", "Dockerfile", ".github/workflows/c.yml", "logo.png", "x.svg", "i.html", "m.sql", "conf.yml", "next.config.js", "old.asp", "libs/sub", "big.ts",
];

function tree(seed: number): { files: SafetyFile[]; facts: ProjectFacts; shape: Map<string, { minified: boolean; header: boolean }>; d: ReturnType<typeof dice> } {
  const d = dice(seed);
  const files: SafetyFile[] = [];
  for (let i = 0, n = 1 + Math.floor(d.next() * 40); i < n; i += 1) {
    const p = d.pick(PATHS);
    const path = p === "vendor/modules.txt" ? p : `${d.pick(["", "one/", "two/three/"])}${p.replace(/^(.*?)([^/]+)$/, (_m, a: string, b: string) => `${a}${b.startsWith(".") || b === "Dockerfile" ? b : `${i}-${b}`}`)}`;
    if (files.some((f) => f.path === path)) continue;
    const f = L.newFile("r", { path, type: p === "libs/sub" ? "commit" : "blob", sha: d.chance(0.1) ? "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" : "a".repeat(40), size: p === "big.ts" ? 2_000_000 : Math.floor(d.next() * 160_000) });
    f.swept = d.chance(0.95);
    if (!f.swept && !f.unread && d.chance(0.7)) f.unread = d.pick(["missing", "link", "lfs", "binary"] as const);
    if (d.chance(0.3)) f.entries.push(door(d.pick(["yes", "no", "unknown"] as const)));
    for (let k = Math.floor(d.next() * 4); k > 0; k -= 1) f.leads.push(lead(d.pick(CLASS_IDS), { id: `${k}`, sure: d.chance(0.3) }));
    files.push(f);
  }
  for (const f of files) for (let k = Math.floor(d.next() * 3); k > 0; k -= 1) f.imports.push(d.pick(files).path);
  return {
    files, d, facts: Object.fromEntries(FACTS.map((f) => [f, d.pick(["yes", "no", "unknown"] as const)])) as ProjectFacts,
    shape: new Map(files.map((f) => [f.path, { minified: d.chance(0.3), header: d.chance(0.2) }])),
  };
}

describe("the ledger's one rule", () => {
  const adds = (files: SafetyFile[]) => {
    const c = L.countsOf(run(), files, []);
    expect(c.cells.looked + c.cells.na + c.cells.gap + c.cells.open).toBe(files.length * PER_FILE);
    expect(c.read + c.rulesOnly + c.unread + c.notReached).toBe(files.length);
    expect(c.cells.open).toBe(L.openCells(files));
    return c;
  };

  it("holds over 200 trees, before the plan, after it, half read, given up and opened again", () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const { files, facts, shape, d } = tree(seed);
      adds(files);
      L.plan(files, facts, { focus: new Set(files.filter(() => d.chance(0.1)).map((f) => f.path)), shape });
      adds(files);
      for (const f of files) {
        for (const l of LENSES) {
          for (let w = 0; w < (f.lens[l]?.need ?? 0); w += 1) {
            if (d.chance(0.5)) L.close(f, l, w, { model: d.pick(["m/one", "m/two"]), depth: d.pick(["close", "once"] as const), unsure: d.chance(0.2) ? [d.pick(CLASS_IDS)] : [] });
          }
          if (f.lens[l] && d.chance(0.05)) f.lens[l]!.gap = d.pick(["weak_answer", "held_lines", "prompt_withheld"] as const);
        }
        if (d.chance(0.1) && f.leads[0]) f.leads[0].ruling = "unruled";
      }
      adds(files);
      L.distrust(files, "m/one");
      adds(files);
      L.giveUp(files, "not_reached");
      expect(adds(files).cells.open, `seed ${seed}`).toBe(0);
      const gaps = L.gapsOf(run(), files);
      expect(gaps.length).toBeLessThanOrEqual(GAPS_MAX);
      expect(gaps.slice(-3).map((g) => g.code)).toEqual(["always_live", "always_settings", "always_branches"]);
      expect(files.some(L.hasGap)).toBe(gaps.length > 3);
      L.reopen(files);
      adds(files);
    }
  });

  it("says na only with a reason, and a gap only with one", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const { files, facts, shape } = tree(seed);
      L.plan(files, facts, { focus: new Set(), shape });
      L.giveUp(files, "model_down");
      for (const f of files) for (const c of CLASS_IDS) {
        const cell = L.cellOf(f, c);
        expect(cell.state === "looked" ? !!cell.by : !!cell.why, `${f.path} ${c}`).toBe(true);
      }
    }
  });
});

describe("closing", () => {
  it("closes a class only when every window of its lens is closed, and says who read it and how closely", () => {
    const f = one("src/a.ts", {}, 100_000);
    expect(f.lens.input!.need).toBe(3);
    expect(L.cellOf(f, "in.sql")).toEqual({ state: "open" });
    L.close(f, "input", 0, { model: "m/one", depth: "close", unsure: [] });
    L.close(f, "input", 0, { model: "m/one", depth: "close", unsure: [] });
    L.close(f, "input", 2, { model: "m/two", depth: "close", unsure: [] });
    expect(L.cellOf(f, "in.sql").state).toBe("open");
    L.close(f, "input", 7, { model: "m/one", depth: "close", unsure: [] });
    L.close(f, "input", -1, { model: "m/one", depth: "close", unsure: [] });
    expect(f.lens.input!.done).toEqual([0, 2]);
    L.close(f, "input", 1, { model: "m/one", depth: "close", unsure: [] });
    expect(L.cellOf(f, "in.sql")).toEqual({ state: "looked", by: "both", depth: "close" });
    expect(L.cellOf(f, "auth.role").state).toBe("open");
    expect(f.lens.input).toMatchObject({ model: "m/one", readers: ["m/one", "m/two"] });
  });

  it("calls a file read once when any window of it was only read once", () => {
    const f = one("src/a.ts", {}, 80_000);
    L.close(f, "input", 0, { model: "m", depth: "close", unsure: [] });
    L.close(f, "input", 1, { model: "m", depth: "once", unsure: [] });
    expect(L.cellOf(f, "in.sql").depth).toBe("once");
  });

  it("does nothing for a lens the file is not read through", () => {
    const f = one("Dockerfile");
    L.close(f, "input", 0, { model: "m", depth: "close", unsure: [] });
    expect(f.lens.input).toBeUndefined();
    expect(L.cellOf(f, "in.sql")).toEqual({ state: "na", why: "kind" });
  });

  it("keeps a class the reader was unsure of open for one second look, and then it is a gap", () => {
    const f = one();
    L.close(f, "access", 0, { model: "m/one", depth: "close", unsure: ["auth.role", "in.sql"] });
    expect(L.cellOf(f, "auth.role").state).toBe("open");
    expect(L.cellOf(f, "auth.object").state).toBe("looked");
    // Not a class of this lens: it says nothing about it.
    expect(f.lens.access!.unsure).toEqual({ "auth.role": "again" });
    L.close(f, "access", 0, { model: "m/two", depth: "close", unsure: ["auth.role"] });
    expect(L.cellOf(f, "auth.role")).toEqual({ state: "gap", why: "unsure" });
    // A third look is not owed, and does not close it.
    L.close(f, "access", 0, { model: "m/three", depth: "close", unsure: [] });
    expect(L.cellOf(f, "auth.role")).toEqual({ state: "gap", why: "unsure" });
  });

  it("settles a class on a second look that was sure, but only when every window that raised it had one", () => {
    const f = one("src/a.ts", {}, 100_000);
    L.close(f, "access", 0, { model: "m", depth: "close", unsure: ["auth.role"] });
    L.close(f, "access", 1, { model: "m", depth: "close", unsure: [] });
    L.close(f, "access", 2, { model: "m", depth: "close", unsure: ["auth.role"] });
    expect(L.cellOf(f, "auth.role").state).toBe("open");
    // The window that raised nothing is owed nothing: looking at it again settles nothing.
    L.close(f, "access", 1, { model: "m", depth: "close", unsure: [] });
    L.close(f, "access", 2, { model: "m", depth: "close", unsure: [] });
    expect(L.cellOf(f, "auth.role").state).toBe("open");
    L.close(f, "access", 0, { model: "m", depth: "close", unsure: [] });
    expect(L.cellOf(f, "auth.role").state).toBe("looked");
    expect(f.lens.access).not.toHaveProperty("unsure");
    expect(f.lens.access).not.toHaveProperty("owed");
  });

  it("does not call a class looked at while a place the rules pointed at was settled by nobody", () => {
    const f = one("src/a.ts", { leads: [lead("in.sql", { ruling: "unruled" }), lead("in.path", { ruling: "safe" })] });
    closeAll(f);
    expect(L.cellOf(f, "in.sql")).toEqual({ state: "gap", why: "unsure" });
    expect(L.cellOf(f, "in.path").state).toBe("looked");
    L.reopen([f]);
    expect(L.cellOf(f, "in.sql").state).toBe("open");
    expect(f.leads[0]).not.toHaveProperty("ruling");
    expect(L.cellOf(f, "in.path").state).toBe("looked");
  });

  it("owes nothing to an empty file, and never takes a file of no known size for one", () => {
    const empty = planned([{ ...L.newFile("r", { path: "a/__init__.py", type: "blob", sha: "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", size: 0 }), swept: true }])[0]!;
    expect(L.openCells([empty])).toBe(0);
    expect(L.cellOf(empty, "in.sql")).toEqual({ state: "looked", by: "rule" });
    const unknown = planned([{ ...L.newFile("r", { path: "a.py", type: "blob", sha: "b".repeat(40) }), swept: true }])[0]!;
    expect(L.cellOf(unknown, "in.sql").state).toBe("open");
  });
});

describe("what no model reads", () => {
  it("is a gap with why in every class that applies, and the rules' part is still the rules'", () => {
    const big = one("src/big.ts", {}, 2_000_000);
    expect(big.unread).toBe("too_big");
    expect(L.cellOf(big, "in.sql")).toEqual({ state: "gap", why: "too_big" });
    expect(L.cellOf(big, "secret.code")).toEqual({ state: "looked", by: "rule" });
    const picture = one("logo.png", { swept: false });
    expect(L.cellOf(picture, "secret.code")).toEqual({ state: "gap", why: "binary" });
    expect(L.cellOf(picture, "in.sql")).toEqual({ state: "na", why: "kind" });
    expect(L.cellOf(picture, "secret.file").state).toBe("looked");
    const lost = one("src/a.ts", { unread: "missing", swept: false });
    expect(L.cellOf(lost, "secret.code")).toEqual({ state: "gap", why: "missing" });
    const lib = planned([{ ...L.newFile("r", { path: "node_modules/a/i.js", type: "blob", sha: "x", size: 9 }), swept: true }])[0]!;
    expect(L.cellOf(lib, "in.sql")).toEqual({ state: "gap", why: "vendored" });
    // A lockfile and a secrets file hold no program: the rules' look is all there is, and nothing is missing.
    for (const p of ["yarn.lock", ".env"]) expect(L.hasGap(one(p)), p).toBe(false);
    const sub = planned([L.newFile("r", { path: "libs/x", type: "commit", sha: "x" })])[0]!;
    expect(L.cellOf(sub, "auth.missing")).toEqual({ state: "gap", why: "submodule" });
  });

  it("takes back a file whose bytes turned out to be no text, when nothing says it is a program", () => {
    const f = one("models/a.blend", { unread: "binary", swept: false });
    expect(f.kind).toBe("binary");
    expect(L.cellOf(f, "in.sql").state).toBe("na");
  });

  it("keeps a path longer than a row can hold under a name of its own, as not read", () => {
    const long = `src/${"d".repeat(1_100)}/a.ts`;
    const f = L.newFile("r", { path: long, type: "blob", sha: "x", size: 5 });
    expect(f.path.length).toBeLessThan(250);
    expect(f.unread).toBe("missing");
    expect(L.newFile("r", { path: `${long}x`, type: "blob", sha: "x", size: 5 }).path).not.toBe(f.path);
  });
});

describe("giving up and going on", () => {
  it("are each other's opposite", () => {
    for (const code of ["not_reached", "model_down"] as const) {
      const files = planned([file("src/a.ts"), file("src/b.ts", {}, 100_000), file("Dockerfile"), file("README.md")]);
      L.close(files[0]!, "input", 0, { model: "m", depth: "close", unsure: ["in.xss"] });
      L.close(files[1]!, "input", 1, { model: "m", depth: "close", unsure: [] });
      const before = structuredClone(files);
      const open = L.openCells(files);
      expect(L.giveUp(files, code)).toBe(3);
      expect(L.openCells(files)).toBe(0);
      expect(L.cellOf(files[0]!, "in.xss")).toEqual({ state: "gap", why: code });
      expect(L.cellOf(files[0]!, "in.sql").state).toBe("looked");
      expect(L.giveUp(files, code)).toBe(0);
      expect(L.reopen(files)).toBe(3);
      expect(L.openCells(files)).toBe(open);
      expect(files).toEqual(before);
    }
  });

  it("opens again what was asked badly or was unsure, and not what cannot be shown to a reader", () => {
    const [a, b, c] = planned([file("src/a.ts"), file("src/b.ts"), file("src/c.ts")]) as [SafetyFile, SafetyFile, SafetyFile];
    Object.assign(a.lens.input!, { gap: "weak_answer", tries: 2 });
    b.lens.input!.gap = "held_lines";
    closeAll(c);
    L.distrust([c], "m/one");
    L.close(c, "access", 0, { model: "m", depth: "once", unsure: ["auth.role"] });
    L.close(c, "access", 0, { model: "n", depth: "once", unsure: ["auth.role"] });
    expect(L.cellOf(c, "auth.role").state).toBe("gap");
    expect(L.reopen([a, b, c])).toBe(2);
    expect(a.lens.input).toMatchObject({ tries: 0 });
    expect(a.lens.input).not.toHaveProperty("gap");
    expect(L.cellOf(b, "in.sql")).toEqual({ state: "gap", why: "held_lines" });
    expect(L.cellOf(c, "auth.role").state).toBe("open");
    // The look it is owed now can settle it.
    L.close(c, "access", 0, { model: "o", depth: "once", unsure: [] });
    expect(L.cellOf(c, "auth.role").state).toBe("looked");
  });

  it("calls a file the rules never got to what it is: not read", () => {
    const f = file("src/a.ts", { swept: false });
    expect(L.giveUp([f], "not_reached")).toBe(1);
    expect(f.unread).toBe("missing");
    expect(L.openCells([f])).toBe(0);
  });
});

describe("a model that is not believed", () => {
  it("has every lens it closed a window of opened again, with what was ruled there, and no other", () => {
    const f = one("src/a.ts", { leads: [lead("in.sql", { ruling: "safe", why: "bound" }), lead("in.code", { id: "s", sure: true, ruling: "flaw" }), lead("auth.missing", { ruling: "safe" })] }, 100_000);
    L.close(f, "input", 0, { model: "bad", depth: "close", unsure: ["in.xss"] });
    L.close(f, "input", 1, { model: "good", depth: "close", unsure: [] });
    L.close(f, "input", 2, { model: "good", depth: "close", unsure: [] });
    L.close(f, "access", 0, { model: "good", depth: "close", unsure: [] });
    expect(L.distrust([f], "other")).toBe(0);
    expect(L.distrust([f], "bad")).toBe(3);
    expect(f.lens.input).toEqual({ need: 3, done: [], depth: "once", tries: 0 });
    expect(f.lens.access!.done).toEqual([0]);
    expect(f.leads.map((l) => l.ruling)).toEqual([undefined, "flaw", "safe"]);
    expect(L.distrust([f], "bad")).toBe(0);
  });
});

describe("the plan", () => {
  it("reads a merchant's vendor folder, a build folder and a spec folder with a door as programs, and an installer's folder as what it is", () => {
    const files = planned([
      file("app/api/vendor/[id]/route.ts", { entries: [door()] }), file("src/vendor/list.ts"), file("src/build/deploy.ts"), file("src/out/webhook.ts"), file("spec/server.ts", { entries: [door()] }), file("spec/a.ts", { kind: "test" }), file("spec/unproven.ts"),
      file("services/go/vendor/modules.txt"), file("services/go/vendor/gin/gin.go", { entries: [door()] }), file("php/vendor/autoload.php"), file("php/vendor/x/a.php"),
    ], YES, { focus: new Set(), shape: new Map([["src/build/deploy.ts", { minified: false, header: false }]]) });
    for (const p of ["app/api/vendor/[id]/route.ts", "src/vendor/list.ts", "src/build/deploy.ts", "src/out/webhook.ts", "spec/server.ts", "spec/unproven.ts"]) expect(by(files, p), p).toMatchObject({ kind: "source", unread: null });
    expect(by(files, "spec/a.ts").kind).toBe("test");
    for (const p of ["services/go/vendor/gin/gin.go", "php/vendor/x/a.php"]) expect(by(files, p), p).toMatchObject({ kind: "vendored", unread: "vendored" });
  });

  it("takes a built file for one only when nobody's program uses it, and a test helper for a program once one does", () => {
    const min = { minified: true, header: false };
    const files = planned([
      file("src/a.ts", { imports: ["build/used.js", "tests/helper.ts"] }), file("build/used.js"), file("build/x.js", { imports: ["build/y.js"] }), file("build/y.js"),
      file("tests/helper.ts", { kind: "test", imports: ["tests/deep.ts"] }), file("tests/deep.ts", { kind: "test" }), file("tests/a.test.ts", { kind: "test", imports: ["tests/only.ts"] }), file("tests/only.ts", { kind: "test" }),
    ], YES, { focus: new Set(), shape: new Map([["build/used.js", min], ["build/x.js", min], ["build/y.js", min]]) });
    expect(files.map((f) => f.kind)).toEqual(["source", "source", "generated", "generated", "source", "source", "test", "test"]);
    expect(by(files, "build/x.js").unread).toBe("generated");
    expect(L.cellOf(by(files, "build/x.js"), "in.sql")).toEqual({ state: "gap", why: "generated" });
  });

  it("reads closely what holds a door, guards something, was named by a journey, holds planted words, or has a risky line two imports from a door", () => {
    const files = planned([
      file("src/routes.ts", { entries: [door()], imports: ["src/one.ts"] }), file("src/one.ts", { imports: ["src/two.ts"] }), file("src/two.ts", { leads: [lead()], imports: ["src/three.ts"] }), file("src/three.ts", { leads: [lead()] }),
      file("src/lib/passwordReset.ts"), file("src/sign-in/form.ts"), file("src/authors.ts"), file("src/named.ts"), file("src/bait.ts", { leads: [lead("ai.planted")] }), file("src/net.ts", { heat: 1 }), file("src/guarded.ts", { heat: 2 }), file("src/plain.ts"),
      file("docs/auth.md"),
    ], YES, { ...NONE, focus: new Set(["src/named.ts"]) });
    expect(Object.fromEntries(files.map((f) => [f.path, f.heat]))).toEqual({
      "src/routes.ts": 2, "src/one.ts": 0, "src/two.ts": 2, "src/three.ts": 1, "src/lib/passwordReset.ts": 2, "src/sign-in/form.ts": 2, "src/authors.ts": 0, "src/named.ts": 2, "src/bait.ts": 2, "src/net.ts": 1, "src/guarded.ts": 2,
      "src/plain.ts": 0, "docs/auth.md": 0,
    });
    expect(by(files, "src/routes.ts").lens.access!.depth).toBe("close");
    expect(by(files, "src/plain.ts").lens.access!.depth).toBe("once");
  });

  it("owes a lens only where a class of it applies, and settings are read through one lens", () => {
    expect(Object.keys(one("src/a.ts").lens).sort()).toEqual(["access", "data", "input", "logic"]);
    expect(Object.keys(one("Dockerfile").lens)).toEqual(["setup"]);
    expect(Object.keys(one("a.sql").lens).sort()).toEqual(["access", "input"]);
    for (const p of ["a.md", "a.css", ".env.example", "yarn.lock", ".env"]) expect(one(p).lens, p).toEqual({});
    expect(one("tests/a.test.ts", { kind: "test" }).lens).toEqual({});
    const none = planned([file("src/a.ts")], NO)[0]!;
    // With no web, no database and the rest proven absent, nothing is left for `access` to ask.
    expect(Object.keys(none.lens).sort()).toEqual(classesOf("access", "source", NO, "a").length ? ["access", "data", "input", "logic"] : ["data", "input", "logic"]);
    for (const l of LENSES) expect(!!none.lens[l]).toBe(classesOf(l, "source", NO, "src/a.ts").length > 0);
  });

  it("changes nothing that was read when it is made again", () => {
    const shape = new Map([["dist/m.js", { minified: true, header: false }]]);
    const files = planned([file("src/a.ts", { entries: [door()] }), file("dist/m.js")], YES, { focus: new Set(), shape });
    L.close(files[0]!, "input", 0, { model: "m", depth: "close", unsure: ["in.xss"] });
    const before = structuredClone(files);
    planned(files);
    expect(files).toEqual(before);
  });

  it("asks through the lens that the class belongs to on that kind", () => {
    const f = one("src/a.ts");
    for (const c of CLASS_IDS) if (CLASSES[c].lenses.length && !f.na[c]) expect(f.lens[lensOf(c, "source")!], c).toBeDefined();
  });
});

describe("test and example files", () => {
  it("are aside, unless they hold a door or the program imports them", () => {
    const files = [file("tests/a.test.ts"), file("examples/one.ts"), file("examples/server.ts", { entries: [door()] }), file("fixtures/seed.ts"), file("src/a.ts", { imports: ["fixtures/seed.ts"] }), file("examples/two.ts", { imports: ["examples/one.ts"] })];
    expect([...L.asideOf(files)].sort()).toEqual(["examples/one.ts", "examples/two.ts", "tests/a.test.ts"]);
  });
});

describe("the ways from a door to a risky line", () => {
  it("are found over imports, the shortest for each pair, four files long at most", () => {
    const files = planned([
      file("r.ts", { entries: [door("yes"), door("unknown")], imports: ["s1.ts", "s2.ts"] }), file("s1.ts", { imports: ["s2.ts", "db.ts"] }), file("s2.ts", { imports: ["db.ts"], leads: [lead("in.path")] }),
      file("db.ts", { leads: [lead()], imports: ["deep.ts"] }), file("deep.ts", { leads: [lead()], imports: ["deeper.ts"] }), file("deeper.ts", { leads: [lead()] }),
    ]);
    expect(L.pathsOf(files)).toEqual([
      { door: "r.ts", sink: "s2.ts", via: [], guarded: "unknown" },
      { door: "r.ts", sink: "db.ts", via: ["s1.ts"], guarded: "unknown" },
      { door: "r.ts", sink: "deep.ts", via: ["s1.ts", "db.ts"], guarded: "unknown" },
    ]);
  });

  it("start with the doors nobody guards, take the doors in turn, and stop at 500", () => {
    const sinks = Array.from({ length: 400 }, (_, i) => file(`lib/${String(i).padStart(3, "0")}.ts`, { leads: [lead()] }));
    const all = sinks.map((f) => f.path);
    const files = planned([
      file("a.ts", { entries: [door("yes")], imports: all }), file("b.ts", { entries: [door("no")], imports: all }), file("c.ts", { entries: [door("no"), door("yes")], imports: all.slice(0, 3) }), ...sinks,
    ]);
    const paths = L.pathsOf(files);
    expect(paths).toHaveLength(500);
    expect(paths.slice(0, 4).map((p) => p.door)).toEqual(["b.ts", "c.ts", "b.ts", "c.ts"]);
    expect(paths.filter((p) => p.door === "a.ts")).toHaveLength(97);
  });

  it("do not run through tests, keys, planted words or files nobody can read, and a circle ends", () => {
    const files = planned([
      file("r.ts", { entries: [door()], imports: ["r.ts", "x.ts", "k.ts", "big.ts", "p.ts", "node_modules/m.js"] }), file("x.ts", { imports: ["r.ts"] }), file("k.ts", { leads: [lead("secret.code")] }), file("p.ts", { leads: [lead("ai.planted")] }),
      file("big.ts", { leads: [lead()] }, 2_000_000), file("node_modules/m.js", { leads: [lead()] }), file("tests/t.test.ts", { imports: ["p.ts"], leads: [lead()] }),
    ]);
    expect(L.pathsOf(files)).toEqual([]);
  });
});

describe("what a finding is named by", () => {
  it("is 32 hex, the same each time, and moves with the class, the file, the symbol and the lines", () => {
    const a = L.fpOf({ cls: "in.sql", path: "a.ts", symbol: "read", hash: "h" });
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(L.fpOf({ cls: "in.sql", path: "a.ts", symbol: "read", hash: "h" })).toBe(a);
    const others = [{ cls: "in.xss" as const, path: "a.ts", symbol: "read", hash: "h" }, { cls: "in.sql" as const, path: "b.ts", symbol: "read", hash: "h" }, { cls: "in.sql" as const, path: "a.ts", symbol: "", hash: "h" }, { cls: "in.sql" as const, path: "a.ts", symbol: "read", hash: "i" }];
    expect(new Set([a, ...others.map(L.fpOf)]).size).toBe(5);
  });
  it("is the rule and the order for a key, and never its line", () => {
    const k = (o: object) => L.fpOf({ cls: "secret.code", path: "a.ts", rule: "stripe", ordinal: 0, ...o });
    expect(k({ hash: "one", symbol: "x" })).toBe(k({ hash: "two" }));
    expect(k({ ordinal: 1 })).not.toBe(k({}));
    expect(k({ rule: "aws" })).not.toBe(k({}));
  });
});

describe("windows", () => {
  it("are 45,000 characters, 40 lines shared, and never more than that by the count", () => {
    expect([0, 1, 45_000, 45_001, 86_000, 86_001, 1_000_000].map(L.windowsOf)).toEqual([1, 1, 1, 2, 2, 3, 24]);
  });

  it("cover every line of any text, in as many as the size asked for", () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const d = dice(seed);
      const lines = Array.from({ length: 1 + Math.floor(d.next() * 3_000) }, () => "é".repeat(Math.floor(d.next() * 90)));
      const text = lines.join("\n");
      const n = L.windowsOf(Buffer.byteLength(text));
      const seen = new Set<number>();
      let last = 0;
      for (let w = 0; w < n; w += 1) {
        const { from, to } = L.windowLines(lines, w, n);
        for (let i = from; i <= to; i += 1) seen.add(i);
        const chars = lines.slice(from - 1, to).reduce((s, l) => s + l.length + 1, 0);
        expect(chars).toBeLessThanOrEqual(45_000 + 40 * 91);
        if (w > 0 && to >= from) expect(from).toBe(Math.max(1, last + 1 - 40));
        if (to >= from) last = to;
      }
      expect(seen.size).toBe(lines.length);
    }
  });

  it("are empty past the end of a text shorter than its size said", () => {
    expect(L.windowLines(["one line"], 0, 3)).toEqual({ from: 1, to: 1 });
    expect(L.windowLines(["one line"], 2, 3)).toEqual({ from: 1, to: 0 });
  });
});

describe("what the person is told", () => {
  it("counts each file once: read, by the rules only, not readable, not come to", () => {
    const files = planned([file("src/a.ts"), file("src/b.ts"), file("src/c.ts"), file("README.md"), file("logo.png"), file("src/big.ts", {}, 2_000_000), file("yarn.lock")]);
    closeAll(files[0]!);
    closeAll(files[1]!);
    files[1]!.lens.input!.done = [];
    files[1]!.lens.input!.gap = "weak_answer";
    L.giveUp(files, "not_reached");
    const found = (severity: "now" | "soon", status: "open" | "refuted" | "dismissed" | "closed") => ({ severity, status }) as SafetyFinding;
    const c = L.countsOf(run(), files, [found("now", "open"), found("now", "refuted"), found("soon", "dismissed"), found("soon", "closed")]);
    expect(c).toMatchObject({ files: 7, read: 1, unread: 3, notReached: 1, rulesOnly: 2, findings: { now: 1, soon: 1, worth: 0, know: 0 } });
  });

  it("names each program file that could not be read and each class a reader was unsure of, and only counts the rest", () => {
    const files = planned([file("src/pay.php", {}, 2_000_000), file("logo.png"), file("b.png"), file("src/a.ts"), file("src/b.ts"), file("libs/x"), file("src/k.ts", { unread: "secret_unmasked" })]);
    closeAll(files[3]!);
    L.distrust([files[3]!], "m/one");
    for (const l of LENSES) L.close(files[3]!, l, 0, { model: "n", depth: "close", unsure: ["auth.role"] });
    L.close(files[3]!, "access", 0, { model: "o", depth: "close", unsure: ["auth.role"] });
    L.giveUp(files, "not_reached");
    const kept = { code: "history_old" as const, what: "", n: 40 };
    const gaps = L.gapsOf(run({ gaps: [kept, { code: "not_reached", what: "", n: 99 }, { code: "always_live", what: "x", n: 1 }], whole: { "chain.cross": { state: "looked", n: 31, of: 212 } } }), files);
    expect(gaps).toEqual([
      { code: "too_big", what: "src/pay.php", n: 1 }, { code: "secret_unmasked", what: "src/k.ts", n: 1 }, kept, { code: "chain_skipped", what: "", n: 181 },
      { code: "unsure", what: "src/a.ts: Becoming an admin", n: 1 }, { code: "binary", what: "", n: 2 }, { code: "not_reached", what: "", n: 2 },
      expect.objectContaining({ code: "always_live", n: 1 }), expect.objectContaining({ code: "always_settings" }), expect.objectContaining({ code: "always_branches" }),
    ]);
    // Made again from a run that holds them already, they are the same.
    expect(L.gapsOf(run({ gaps, whole: { "chain.cross": { state: "looked", n: 31, of: 212 } } }), files)).toEqual(gaps);
  });

  it("folds names past the cap into a count, and loses none", () => {
    const files = planned(Array.from({ length: 700 }, (_, i) => file(`src/${i}.ts`, {}, 2_000_000)));
    const gaps = L.gapsOf(run(), files);
    expect(gaps.length).toBeLessThanOrEqual(GAPS_MAX);
    expect(gaps.filter((g) => g.code === "too_big").reduce((n, g) => n + g.n, 0)).toBe(700);
  });
});
