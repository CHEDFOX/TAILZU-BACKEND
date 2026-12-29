/**
 * WHAT A CALL OF /safety IS GIVEN (code/safety/pack.ts, card.ts): the order files are read in, what is shown of them, and that nothing is left out quietly.
 */
import { describe, expect, it } from "vitest";
import { CARD_CHARS, nearOf, tiesOf } from "../src/code/safety/card.js";
import { CONTROLS } from "../src/code/safety/controls.js";
import { close, distrust, pathsOf, reopen, windowLines, windowsOf } from "../src/code/safety/ledger.js";
import { HELD } from "../src/code/safety/mask.js";
import { chainPacks, CHAIN_CHARS, fillPack, halve, keepFiles, lensesIn, markHolds, nextPacks, numbered, showFiles, threatWords, type PlannedPack } from "../src/code/safety/pack.js";
import { LEADS_PER_PACK, LENSES, type LensId } from "../src/code/safety/types.js";
import { project, row, run, SEARCH, SERVER, shop, type FileSpec } from "./code-safety-packs.js";

const key = "sk_" + "live_" + "4eC39HqLyjWDarjtT1zdp7dc";
const lines = (n: number, of: (i: number) => string): string => Array.from({ length: n }, (_x, i) => of(i + 1)).join("\n");

describe("the order files are read in", () => {
  it("is hot, then warm, then cold, and by what the rules found inside each", () => {
    const { files } = shop();
    const plan = nextPacks(files, { max: 50, seed: "s" });
    const heatOf = (p: PlannedPack) => files.find((f) => f.path === p.files[0]!.path)!.heat;
    const heats = plan.map(heatOf);
    expect(heats).toEqual([...heats].sort((a, b) => b - a));
    // An open door with a risky line comes before the guarded doors, and those before a file with neither.
    expect(plan[0]!.files.map((f) => f.path)).toEqual(["src/routes/search.ts", "src/routes/orders.ts", "src/auth.ts"]);
  });

  it("reads a hot file through one lens at a time, and the rest through all of them at once", () => {
    const { files } = shop();
    const plan = nextPacks(files, { max: 50, seed: "s" });
    const hot = plan.filter((p) => p.files.some((f) => f.path === "src/routes/search.ts"));
    expect(hot.map((p) => p.lens)).toEqual(["access", "input", "data", "logic"]);
    const warm = plan.filter((p) => p.files.some((f) => f.path === "src/server.ts"));
    expect(warm).toHaveLength(1);
    expect(warm[0]!.lens).toBe("all");
    expect(lensesIn(warm[0]!)).toEqual(["access", "input", "data", "logic"]);
  });

  it("is the same for the same commit, and another for another", () => {
    const specs: Record<string, FileSpec> = {};
    for (let i = 0; i < 60; i += 1) specs[`src/d${i % 6}/f${i}.ts`] = { text: lines(400, (n) => `export const v${n} = f${i}(${n}) + other(${n});`) };
    const a = nextPacks(project(specs).files, { max: 40, seed: "one" });
    expect(nextPacks(project(specs).files.reverse(), { max: 40, seed: "one" })).toEqual(a);
    expect(nextPacks(project(specs).files, { max: 40, seed: "two" })).not.toEqual(a);
    expect(a).toHaveLength(40);
  });

  it("does not let a folder of padding come first", () => {
    const specs: Record<string, FileSpec> = {};
    for (let i = 0; i < 500; i += 1) specs[`aaa/pad${i}.ts`] = { text: lines(100, (n) => `export const v${n} = ${n} + ${i};`) };
    specs["src/pay.ts"] = { text: SEARCH, entries: [{ line: 7, kind: "http", name: "GET /", guarded: "no" }], leads: [{ cls: "in.sql", line: 10 }] };
    specs["zzz/plain.ts"] = { text: SEARCH };
    const { files } = project(specs);
    const plan = nextPacks(files, { max: 4, seed: "s" });
    expect(plan[0]!.files[0]!.path).toBe("src/pay.ts");
    // And a quiet file elsewhere is not behind the whole folder either: the folders take turns.
    expect(plan[0]!.files.slice(0, 3).map((f) => f.path)).toContain("zzz/plain.ts");
  });

  it("puts no more than 45,000 characters or 25 leads into one pack, and leaves no window out", () => {
    const specs: Record<string, FileSpec> = {};
    for (let i = 0; i < 12; i += 1) specs[`src/a${i}.ts`] = { text: lines(300, (n) => `call${n}(input, ${n}, "some words here");`), leads: Array.from({ length: 10 }, (_x, k) => ({ cls: "in.sql" as const, line: k + 1 })) };
    const { files, byPath } = project(specs);
    const plan = nextPacks(files, { max: 500, seed: "s" });
    for (const p of plan) {
      expect(p.files.reduce((n, f) => n + byPath.get(f.path)!.size, 0)).toBeLessThanOrEqual(45_000);
      if (p.lens === "input") expect(p.files.length * 10).toBeLessThanOrEqual(LEADS_PER_PACK);
    }
    for (const lens of ["access", "input", "data", "logic"] as const) {
      expect(plan.filter((p) => p.lens === lens).flatMap((p) => p.files.map((f) => f.path)).sort()).toEqual(files.map((f) => f.path).sort());
    }
  });

  it("asks only for what is open: not a window that was closed, not one given up, not a file nobody may read", () => {
    const { files, byPath } = shop();
    close(byPath.get("src/auth.ts")!, "access", 0, { model: "m", depth: "close", unsure: [] });
    byPath.get("src/auth.ts")!.lens.input!.gap = "weak_answer";
    byPath.get("src/clean.ts")!.unread = "too_big";
    const plan = nextPacks(files, { max: 50, seed: "s" });
    expect(plan.filter((p) => p.files.some((f) => f.path === "src/auth.ts")).map((p) => p.lens)).toEqual(["data", "logic"]);
    expect(plan.some((p) => p.files.some((f) => f.path === "src/clean.ts"))).toBe(false);
  });

  it("gives what a reader was unsure of a second look of its own, with the neighbours whole", () => {
    const { files, byPath, texts } = shop();
    for (const f of files) for (const l of LENSES) if (f.lens[l]) close(f, l, 0, { model: "m", depth: "close", unsure: f.path === "src/routes/orders.ts" && l === "access" ? ["auth.missing"] : [] });
    const plan = nextPacks(files, { max: 50, seed: "s" });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ lens: "access", again: true, files: [{ path: "src/routes/orders.ts", window: 0 }] });
    const { pack } = fillPack(plan[0]!, texts, run(), byPath);
    expect(pack.again).toBe(true);
    expect(pack.files.find((f) => !f.planted)!.asks).toEqual({ access: ["auth.missing"] });
    expect(pack.context!.map((c) => c.path)).toEqual(expect.arrayContaining(["src/server.ts", "src/auth.ts"]));
    expect(pack.context!.find((c) => c.path === "src/server.ts")!.text).toContain("10| app.listen(3000);");
  });
});

describe("a plan made again", () => {
  /** What an answer, or none at all, does to the rows a plan was for: it closes the windows, unsure of everything, or they are given up. */
  const spend = (files: ReturnType<typeof row>[], p: PlannedPack, n: number): void => {
    for (const { path, window } of p.files) for (const lens of lensesIn(p)) {
      const f = files.find((x) => x.path === path)!;
      if (!p.again && n % 3 === 0) f.lens[lens]!.gap = "weak_answer";
      else close(f, lens, window, { model: `m${n}`, depth: "once", unsure: n % 2 ? ["in.sql", "auth.missing", "logic.trust"] : [] });
    }
  };

  it("does not look twice at a file that was never closed: nothing is owed for it", () => {
    const f = row("src/a.ts", { text: SEARCH, leads: [{ cls: "in.sql", line: 10, ruling: "unruled" }] });
    // As a check that ran out of money leaves it, with nothing read to the end.
    f.lens.input = { ...f.lens.input!, done: [], unsure: { "in.sql": "again" } };
    expect(nextPacks([f], { max: 99, seed: "s" }).filter((p) => p.again)).toEqual([]);
    // Nor when it was read and nobody wrote down what is owed.
    f.lens.input = { ...f.lens.input!, done: [0], unsure: { "in.sql": "again" } };
    expect(nextPacks([f], { max: 99, seed: "s" }).filter((p) => p.again)).toEqual([]);
    f.lens.input.owed = [0, 0, 7];
    expect(nextPacks([f], { max: 99, seed: "s" }).filter((p) => p.again).map((p) => p.files)).toEqual([[{ path: "src/a.ts", window: 0 }]]);
    // The doubt is about a class that is no longer asked.
    f.na["in.sql"] = "fact";
    expect(nextPacks([f], { max: 99, seed: "s" }).filter((p) => p.again)).toEqual([]);
  });

  it("comes to an end whatever the rows say, also when they say what nobody would write", () => {
    let seed = 7;
    const pick = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 60; round += 1) {
      const files = Array.from({ length: 5 }, (_x, i) => {
        const f = row(`src/f${i}.ts`, { text: "x();\n".repeat(200 + pick(30_000)), heat: pick(3) as 0 | 1 | 2, leads: Array.from({ length: pick(40) }, (_y, k) => ({ cls: "in.sql" as const, line: k + 1, ...(pick(2) ? { ruling: "unruled" as const } : {}) })) });
        for (const l of LENSES) {
          const m = f.lens[l];
          if (!m) continue;
          const some = (): number[] => Array.from({ length: pick(4) }, () => pick(6));
          f.lens[l] = { ...m, done: [...new Set(some())].filter((w) => w < m.need), ...(pick(2) ? { owed: some() } : {}), ...(pick(2) ? { unsure: { "in.sql": "again", "auth.missing": "gap", "logic.trust": "again" } } : {}) };
        }
        return f;
      });
      let calls = 0;
      const most = files.reduce((n, f) => n + Object.values(f.lens).reduce((k, m) => k + 2 * m!.need, 0), 0);
      for (let plan = nextPacks(files, { max: 4, seed: "s" }); plan.length; plan = nextPacks(files, { max: 4, seed: "s" })) {
        for (const p of plan) spend(files, p, (calls += 1));
        expect(calls).toBeLessThanOrEqual(most + 4);
        if (calls > most + 4) break;
      }
    }
  });
});

describe("a pack made smaller", () => {
  it("is halved by files, then by lenses, and ends at one window and one lens", () => {
    const p: PlannedPack = { lens: "all", lenses: ["access", "input", "data", "logic"], files: [0, 1, 2, 3, 4].map((window) => ({ path: "a.ts", window })), near: [] };
    const ends: PlannedPack[] = [];
    const walk = (x: PlannedPack, deep: number): void => { expect(deep).toBeLessThan(12); const h = halve(x); if (!h.length) ends.push(x); else for (const y of h) walk(y, deep + 1); };
    walk(p, 0);
    expect(ends).toHaveLength(20);
    for (const e of ends) { expect(e.files).toHaveLength(1); expect(lensesIn(e)).toHaveLength(1); expect(e.lens).toBe(e.lenses![0]); }
    expect(new Set(ends.map((e) => `${e.files[0]!.window}${e.lens}`)).size).toBe(20);
    expect(halve({ lens: "input", files: [{ path: "a.ts", window: 0 }], near: [] })).toEqual([]);
    expect(halve({ lens: "input", files: [], near: [] })).toEqual([]);
  });

  it("keeps the middle of a path in both halves, and does not cut one of two files", () => {
    const p: PlannedPack = { lens: "all", files: ["a", "b", "c", "d"].map((path) => ({ path, window: 0 })), near: [], chain: true };
    expect(halve(p).map((h) => h.files.map((f) => f.path))).toEqual([["a", "b", "c"], ["c", "d"]]);
    expect(halve({ ...p, files: p.files.slice(0, 2) })).toEqual([]);
    expect(halve({ ...p, files: p.files.slice(0, 3) }).map((h) => h.files.length)).toEqual([2, 2]);
  });

  it("can be cut down to the files to ask again", () => {
    const p = nextPacks(shop().files, { max: 1, seed: "s" })[0]!;
    expect(keepFiles(p, (x) => x === "src/auth.ts")!.files).toEqual([{ path: "src/auth.ts", window: 0 }]);
    expect(keepFiles(p, () => false)).toBeNull();
  });
});

describe("what is shown", () => {
  const filled = (lens: LensId = "input") => {
    const s = shop();
    const plan = nextPacks(s.files, { max: 50, seed: "s" }).find((p) => p.lens === lens)!;
    return { ...s, plan, ...fillPack(plan, s.texts, run(), s.byPath) };
  };

  it("has end marks that the mask leaves alone: one that looks like a password would not come back", () => {
    for (let i = 0; i < 200; i += 1) for (const x of filled().pack.files) {
      expect(x.mark).not.toMatch(/[pwkt]/i);
      expect(markHolds(x.mark), x.mark).toBe(true);
    }
  });

  it("is the files with their numbers, an end mark of this call, and one planted file for the lens", () => {
    const { pack, withheld, held } = filled();
    expect(withheld).toEqual([]);
    expect(held).toEqual([]);
    expect(pack.lenses).toEqual(["input"]);
    expect(pack.depth).toBe("close");
    expect(pack.files.map((f) => f.n)).toEqual([1, 2, 3, 4]);
    expect(pack.files.filter((f) => f.planted)).toHaveLength(1);
    const s = pack.files.find((f) => f.path === "src/routes/search.ts")!;
    expect(s.text.split("\n")[9]).toMatch(/^10\| .*queryRawUnsafe/);
    expect(new Set(pack.files.map((f) => f.mark)).size).toBe(4);
    for (const f of pack.files) expect(f.mark).toMatch(/^\[\[\w{6}\]\]$/);
    const again = filled().pack;
    expect(again.files.map((f) => f.path)).toEqual(pack.files.map((f) => f.path));
    expect(again.files.map((f) => f.mark)).not.toEqual(pack.files.map((f) => f.mark));
  });

  it("lists the leads of the file that a reader has to rule on, and never a sure one or one already ruled on", () => {
    const s = shop();
    const f = s.byPath.get("src/routes/search.ts")!;
    f.leads.push({ id: "x", rule: "r", cls: "in.sql", line: 11, sure: true }, { id: "y", rule: "r", cls: "in.sql", line: 12, sure: false, ruling: "unruled" }, { id: "z", rule: "r", cls: "logic.race", line: 12, sure: false });
    const plan = nextPacks(s.files, { max: 50, seed: "s" }).find((p) => p.lens === "input")!;
    const { pack } = fillPack(plan, s.texts, run(), s.byPath);
    expect(pack.leads.map((l) => [l.key, l.line])).toEqual([["L1", 10], ["L2", 16]]);
  });

  it("keeps the window of a file with more than 25 leads open until all of them were asked", () => {
    const f: FileSpec = { text: lines(80, (n) => `run(${n}, input);`), leads: Array.from({ length: 60 }, (_x, k) => ({ cls: "in.sql" as const, line: k + 1 })) };
    const s = project({ "src/many.ts": f });
    const asked: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const plan = nextPacks(s.files, { max: 50, seed: "s" }).find((p) => p.lens === "input")!;
      const { pack } = fillPack(plan, s.texts, run(), s.byPath);
      expect(pack.leads.length).toBeLessThanOrEqual(LEADS_PER_PACK);
      expect(pack.files.find((x) => !x.planted)!.more ?? 0).toBe([35, 10, 0][i]);
      asked.push(...pack.leads.map((l) => l.line));
      const done = new Set(pack.leads.map((l) => l.id));
      for (const l of s.files[0]!.leads) if (done.has(l.id)) l.ruling = "flaw";
    }
    expect(asked).toEqual(Array.from({ length: 60 }, (_x, k) => k + 1));
  });

  it("splits a long file into windows that cover all of it, and gives a lead to one of them only", () => {
    const text = lines(3000, (n) => `const value${n} = compute(${n}, "some text to fill it");`);
    const s = project({ "src/long.ts": { text, leads: [{ cls: "in.sql", line: 5 }, { cls: "in.sql", line: 2990 }] } });
    const windows = windowsOf(s.files[0]!.size);
    expect(windows).toBeGreaterThan(2);
    const at = Array.from({ length: windows }, (_x, w) => windowLines(text.split("\n"), w, windows));
    s.files[0]!.leads.push({ id: "edge", rule: "r", cls: "in.sql", line: at[1]!.from + 5, sure: false });
    const seen = new Set<number>();
    const leads: number[] = [];
    for (const p of nextPacks(s.files, { max: 50, seed: "s" }).filter((x) => x.lens === "input")) {
      const { pack } = fillPack(p, s.texts, run(), s.byPath);
      for (const f of pack.files) if (!f.planted) for (const l of f.text.split("\n")) seen.add(Number(/^\d+/.exec(l)![0]));
      leads.push(...pack.leads.map((l) => l.line));
    }
    expect(seen.size).toBe(3000);
    expect(leads.sort((a, b) => a - b)).toEqual([5, at[1]!.from + 5, 2990]);
  });

  it("names a window no call can hold, and gives a lead behind one very long line to one window only", () => {
    const text = `const a = "${"x y ".repeat(50_000)}";\nrun(input);\nrun(other);\n`;
    const s = project({ "src/wide.ts": { text, leads: [{ cls: "in.sql", line: 2 }] } });
    const windows = windowsOf(s.files[0]!.size);
    expect(windows).toBeGreaterThan(3);
    const long: number[] = [];
    let leads = 0;
    for (let w = 0; w < windows; w += 1) {
      const got = fillPack({ lens: "input", files: [{ path: "src/wide.ts", window: w }], near: [] }, s.texts, run(), s.byPath);
      long.push(...got.long.map((x) => x.window));
      leads += got.pack.leads.length;
    }
    expect(long).toEqual([0]);
    expect(leads).toBe(1);
  });

  it("asks again about what was unsettled once the check is opened again", () => {
    const { files, byPath, texts } = shop();
    const f = byPath.get("src/routes/search.ts")!;
    for (const x of files) for (const l of LENSES) if (x.lens[l]) close(x, l, 0, { model: "m", depth: "close", unsure: [] });
    f.leads[0]!.ruling = "unruled";
    f.leads[1]!.ruling = "safe";
    expect(nextPacks(files, { max: 50, seed: "s" })).toEqual([]);
    reopen(files);
    const plan = nextPacks(files, { max: 50, seed: "s" });
    expect(plan.map((p) => [p.lens, p.again, p.files[0]!.path])).toEqual([["input", true, "src/routes/search.ts"]]);
    const { pack } = fillPack(plan[0]!, texts, run(), byPath);
    expect(pack.files.find((x) => !x.planted)!.asks).toEqual({ input: ["in.sql"] });
    expect(pack.leads.map((l) => l.line)).toEqual([10]);
  });

  it("reads again all a model closed that is not trusted any more", () => {
    const { files, byPath } = shop();
    for (const x of files) for (const l of LENSES) if (x.lens[l]) close(x, l, 0, { model: x.path === "src/auth.ts" ? "bad" : "good", depth: "close", unsure: [] });
    distrust(files, "bad");
    expect(nextPacks(files, { max: 50, seed: "s" }).map((p) => [p.lens, p.again, p.files.map((x) => x.path)])).toEqual(["access", "input", "data", "logic"].map((l) => [l, undefined, ["src/auth.ts"]]));
    expect(byPath.get("src/auth.ts")!.lens.setup).toBeUndefined();
  });

  it("masks a key and says which windows lost code to the mask", () => {
    const s = project({
      "src/pay.ts": { text: `${lines(60, (n) => `export const step${n} = work(${n}, input);`)}\nconst client = pay("${key}", eval(input));\n` },
      "src/blob.ts": { text: `export const a = 1;\nconst k = "${key}";\n` },
    });
    const plan = nextPacks(s.files, { max: 50, seed: "s" }).find((p) => p.lens === "input")!;
    const { pack, held } = fillPack(plan, s.texts, run(), s.byPath);
    const pay = pack.files.find((f) => f.path === "src/pay.ts")!;
    expect(JSON.stringify(pack.files)).not.toContain(key);
    expect(pay.text).toContain(HELD);
    expect(pay.text).toContain("eval(input)");
    expect(pay.held).toBeUndefined();
    expect(held).toEqual([{ path: "src/blob.ts", window: 0 }]);
    expect(pack.files.find((f) => f.path === "src/blob.ts")!.held).toBe(true);
  });

  it("names a file that could not be made clean, and leaves out one that did not come", () => {
    const s = shop();
    s.files.push(row("src/.env.local.ts", { text: "A=1" }));
    s.texts.delete("src/auth.ts");
    const { pack } = fillPack({ lens: "access", files: [{ path: "src/auth.ts", window: 0 }, { path: "src/routes/orders.ts", window: 0 }], near: ["src/auth.ts"] }, s.texts, run(), s.byPath);
    expect(pack.files.filter((f) => !f.planted).map((f) => f.path)).toEqual(["src/routes/orders.ts"]);
    s.byPath.set(".env", { ...s.byPath.get("src/clean.ts")!, path: ".env" });
    s.texts.set(".env", `KEY=${key}\n`);
    expect(fillPack({ lens: "access", files: [{ path: ".env", window: 0 }], near: [] }, s.texts, run(), s.byPath)).toMatchObject({ withheld: [".env"], pack: { files: [], lenses: [] } });
  });

  it("gives a planted file another name when the project has one like it", () => {
    const specs = Object.fromEntries(CONTROLS.map((c) => [c.path, { text: c.text }]));
    const s = project(specs);
    for (const p of nextPacks(s.files, { max: 50, seed: "s" })) {
      const { pack } = fillPack(p, s.texts, run(), s.byPath);
      const planted = pack.files.filter((f) => f.planted);
      expect(planted.length).toBe(pack.lenses.length);
      for (const f of planted) expect(s.tree.has(f.path), f.path).toBe(false);
      expect(new Set(pack.files.map((f) => `${f.path}:${f.window}`)).size).toBe(pack.files.length);
      for (const f of planted) expect(pack.classes).toContain(f.planted!.cls);
    }
  });

  it("puts the planted file at different places from one pack to the next", () => {
    const at = new Set<number>();
    for (let i = 0; i < 30; i += 1) {
      const s = shop();
      const plan = nextPacks(s.files, { max: 1, seed: "s" })[0]!;
      at.add(fillPack(plan, s.texts, run({ sha: `${i}`.padStart(40, "c") }), s.byPath).pack.files.findIndex((f) => f.planted));
    }
    expect(at.size).toBe(4);
  });

  it("shows what hides in a line: a lone return, a turned reading direction, a stretch of nothing", () => {
    expect(numbered(["// fine\reval(x)", "a\u2028b"], 1, 2)).toBe("1| // fine<U+000D>eval(x)\n2| a<U+2028>b");
    expect(numbered(["a", ...Array.from({ length: 5000 }, () => ""), "b\r"], 1, 5002)).toBe("1| a\n2| (blank to line 5001)\n5002| b");
    const long = numbered(["x".repeat(4000)], 1, 1).split("\n");
    expect(long.map((l) => l.slice(0, 4))).toEqual(["1| x", "1+| ", "1+| "]);
  });

  it("does not let files that swell when they are numbered push the pack past its size: the rest stays for the next plan", () => {
    const specs: Record<string, FileSpec> = {};
    for (let i = 0; i < 5; i += 1) specs[`src/t${i}.ts`] = { text: lines(4000, () => "a;") };
    const s = project(specs);
    const plan = nextPacks(s.files, { max: 1, seed: "s" })[0]!;
    expect(plan.files.length).toBe(3);
    const { pack } = fillPack({ ...plan, files: s.files.map((f) => ({ path: f.path, window: 0 })) }, s.texts, run(), s.byPath);
    expect(pack.files.filter((f) => !f.planted).length + pack.left!.length).toBe(5);
    expect(pack.left!.length).toBeGreaterThan(0);
  });
});

describe("the neighbour card", () => {
  it("holds the router's guard, masked, and never more than 6,000 characters", () => {
    const s = shop();
    s.texts.set("src/server.ts", `${SERVER}\nconst pay = client("${key}");\n${lines(600, (n) => `app.use("/api/x${n}", requireUser, router${n});`)}`);
    const plan = nextPacks(s.files, { max: 50, seed: "s" }).find((p) => p.files.some((f) => f.path === "src/routes/orders.ts"))!;
    expect(plan.near).toContain("src/server.ts");
    const { pack } = fillPack(plan, s.texts, run(), s.byPath);
    expect(pack.near).toContain('app.use("/api/orders", requireUser, orders)');
    expect(pack.near.length).toBeLessThanOrEqual(CARD_CHARS);
    expect(pack.near).not.toContain(key);
  });

  it("names the doors that lead to a file, whether they are guarded, and the risky lines it hands things to", () => {
    const s = project({
      "app/api/pay/route.ts": { text: `import { charge } from "../../../lib/pay";\n\nexport async function POST(req: Request) {\n  return charge(await req.json());\n}\n`, imports: ["lib/pay.ts"], entries: [{ line: 3, kind: "http", name: "POST /api/pay", guarded: "no" }] },
      "lib/pay.ts": { text: `import { sql } from "./db";\nexport async function charge(b: any) {\n  return sql(b.id);\n}\n`, imports: ["lib/db.ts"] },
      "lib/db.ts": { text: `export const sql = (id: string) => pool.query("select * from t where id = " + id);\n`, leads: [{ cls: "in.sql", line: 1 }] },
      "middleware.ts": { text: `export const config = { matcher: ["/api/:path*"] };\nexport function middleware(req: any) {\n  if (!req.cookies.get("sid")) return new Response("no", { status: 401 });\n}\n` },
      "tests/pay.test.ts": { text: "charge({});", imports: ["lib/pay.ts"] },
    });
    const near = nearOf(tiesOf(s.files), ["lib/pay.ts"]);
    expect(near).toEqual(["middleware.ts", "app/api/pay/route.ts", "lib/db.ts"]);
    const { pack } = fillPack({ lens: "access", files: [{ path: "lib/pay.ts", window: 0 }], near }, s.texts, run(), s.byPath);
    expect(pack.near).toContain("door POST /api/pay (guarded: no)");
    expect(pack.near).toContain("matcher");
    expect(pack.near).toContain("a risky line, 1");
  });
});

describe("paths across files", () => {
  it("are joined where they share files, taken in turn with the threat model's, and never more than eight", () => {
    const specs: Record<string, FileSpec> = {};
    for (let i = 0; i < 14; i += 1) {
      specs[`src/r${i}/door.ts`] = { text: lines(200, (n) => `step(${n});`), imports: [`src/r${i}/sink.ts`], entries: [{ line: 1, kind: "http", name: `GET /${i}`, guarded: "no" }] };
      specs[`src/r${i}/sink.ts`] = { text: lines(200, (n) => `query(${n});`), leads: [{ cls: "in.sql", line: 3 }] };
    }
    const s = project(specs);
    const threat = { does: "", actors: [], assets: [], entries: [], journeys: [{ name: "Money", why: "w", paths: ["src/r1/door.ts", "src/r9/sink.ts", "made/up.ts"] }, { name: "Alone", why: "w", paths: ["src/r1/door.ts", "nope.ts"] }] };
    const got = chainPacks(s.files, threat);
    expect(got).toHaveLength(8);
    expect(got[1]).toMatchObject({ journey: "Money", paths: ["src/r1/door.ts", "src/r9/sink.ts"], covers: 0 });
    expect(got.some((g) => g.journey === "Alone")).toBe(false);
    expect(got.reduce((n, g) => n + g.covers, 0)).toBe(7);
    expect(pathsOf(s.files)).toHaveLength(14);
    for (const g of got) expect(g.paths.reduce((n, p) => n + s.byPath.get(p)!.size, 0)).toBeLessThanOrEqual(CHAIN_CHARS);
  });

  it("leave out one with a file nobody may read, and count it for nothing", () => {
    const { files } = project({
      "src/door.ts": { text: SERVER, imports: ["src/a.ts", "src/b.ts"], entries: [{ line: 1, kind: "http", name: "GET /", guarded: "no" }] },
      "src/a.ts": { text: SEARCH, leads: [{ cls: "in.sql", line: 10 }] }, "src/b.ts": { text: SEARCH, leads: [{ cls: "in.sql", line: 10 }] },
    });
    expect(chainPacks(files, null).map((c) => [c.paths, c.covers])).toEqual([[["src/door.ts", "src/a.ts", "src/b.ts"], 2]]);
    files[2]!.unread = "too_big";
    const got = chainPacks(files, null);
    expect(got.flatMap((c) => c.paths)).not.toContain("src/b.ts");
    expect(got.reduce((n, c) => n + c.covers, 0)).toBe(1);
  });

  it("say which of their files are not there", () => {
    const { byPath, texts } = shop();
    const plan: PlannedPack = { lens: "all", files: ["src/server.ts", "src/routes/search.ts", "src/clean.ts"].map((path) => ({ path, window: 0 })), near: [], chain: true };
    expect(fillPack(plan, texts, run(), byPath).pack.missing).toBeUndefined();
    texts.delete("src/clean.ts");
    byPath.get("src/routes/search.ts")!.unread = "secret_unmasked";
    expect(fillPack(plan, texts, run(), byPath).pack.missing).toEqual(["src/routes/search.ts", "src/clean.ts"]);
  });

  it("are shown with no planted file and no leads, and the window that matters of a long file", () => {
    const sink = lines(3000, (n) => `const value${n} = compute(${n}, "some text to fill it");`);
    const s = project({
      "src/door.ts": { text: SEARCH, imports: ["src/sink.ts"], entries: [{ line: 7, kind: "http", name: "GET /", guarded: "no" }] },
      "src/sink.ts": { text: sink, leads: [{ cls: "in.sql", line: 2900 }] },
    });
    const [g] = chainPacks(s.files, null);
    expect(g).toMatchObject({ paths: ["src/door.ts", "src/sink.ts"], covers: 1 });
    const { pack } = fillPack(g!.pack, s.texts, run(), s.byPath);
    expect(pack.files.map((f) => f.path)).toEqual(["src/door.ts", "src/sink.ts"]);
    expect(pack.files[1]!.text).toContain("\n2900| ");
    expect(pack.leads).toEqual([]);
    expect(pack.lenses).toEqual([]);
    expect(pack.classes).toContain("chain.cross");
  });
});

describe("a few files for one finding", () => {
  it("are whole when small, else the stretch round the line, masked, the first always there", () => {
    const long = lines(4000, (n) => `const value${n} = compute(${n}, "some text to fill it");`);
    const texts = new Map([["src/long.ts", long], ["src/routes/search.ts", SEARCH], ["src/k.ts", `const k = "${key}";`]]);
    const { files, views } = showFiles([{ path: "src/long.ts", lines: [3500] }, { path: "src/routes/search.ts", lines: [10] }, { path: "src/k.ts", lines: [] }, { path: "gone.ts", lines: [1] }], texts, { chars: 30_000 });
    expect(files.map((f) => [f.n, f.path])).toEqual([[1, "src/long.ts"], [2, "src/routes/search.ts"], [3, "src/k.ts"]]);
    expect(files[0]!.text).toContain("\n3500| ");
    expect(files[0]!.text.length).toBeLessThan(17_000);
    expect(files[0]!.from).toBeGreaterThan(3000);
    expect(files[1]!.text.split("\n")).toHaveLength(SEARCH.split("\n").length);
    expect(JSON.stringify(files)).not.toContain(key);
    expect(views.get("src/routes/search.ts")).toContain("queryRawUnsafe");
  });

  it("speak of the threat model in at most 3,000 characters, the paths of these files first", () => {
    const j = (i: number) => ({ name: `J${i}`, why: "w".repeat(280), paths: [`f${i}.ts`] });
    const t = { does: "d".repeat(600), actors: [{ name: "a", may: "m" }], assets: ["x"], entries: [], journeys: Array.from({ length: 12 }, (_x, i) => j(i)) };
    const words = threatWords(t, ["f9.ts"]);
    expect(words.length).toBeLessThanOrEqual(3000);
    expect(words).toMatch(/Paths to mind: J9/);
    expect(threatWords(null)).toBe("");
  });
});
