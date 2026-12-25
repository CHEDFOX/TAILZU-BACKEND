/**
 * NOTHING THE CHECK WAS TOLD GOES MISSING (src/code/safety/audit*.ts, ledger.ts): a claim is a row, or a doubt with a name, or a number; a path across files is read whole or is said not to be;
 * a place on another's row is judged for itself; and a file that could not be fetched is fetched again when the check goes on.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
/** As if one file had kept the rules busy for longer than they may be. */
vi.mock("../src/code/safety/sweep/index.js", async (orig) => {
  const own = await orig<typeof import("../src/code/safety/sweep/index.js")>();
  return { ...own, sweepFile: ((f, text, x) => { const s = own.sweepFile(f, text, x); return f.path === "src/slow.ts" ? { ...s, late: true, cut: 40 } : s; }) as typeof own.sweepFile };
});
import { ConnectorError } from "../src/connectors/state.js";
import { keep } from "../src/code/safety/auditKeep.js";
import type { Desk } from "../src/code/safety/auditDesk.js";
import { NOTHING_KNOWN } from "../src/code/safety/auditSweep.js";
import { cellOf, close, newFile, openCells, pathsIn, pathsOf, plan, reopen, retriable } from "../src/code/safety/ledger.js";
import { nextPacks } from "../src/code/safety/pack.js";
import { MemorySafetyStore } from "../src/code/safety/store.js";
import { LENSES, type ClassId, type NewFinding, type SafetyFile } from "../src/code/safety/types.js";
import { gapWords } from "../src/code/safety/words.js";
import { honestHunt, safetyRig, SHOP, type SafetyCall, type SafetyRig } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();

const base = { "package.json": SHOP["package.json"]!, "src/db.ts": "export const db: any = {};\n" };
const claim = (cls: ClassId, n: number, line: number, quote: string, o: Record<string, unknown> = {}) => ({
  cls, n, line, quote, how: "Any signed-in customer can put another id in the address and gets that order: nothing asks whose it is.", impact: "Other people's orders.", evidence: "The query has only the id.",
  fix: "Ask for the owner too.", must: "Only the owner gets it.", reach: "signed_in", gain: "others_data", trail: [], touches: [], ...o,
});
/** A check of one file, whose reader says `more` about it beside what is honest. */
async function told(path: string, text: string, more: (n: number, at: (w: string) => number) => Array<ReturnType<typeof claim>>, refute?: unknown) {
  const rig = await safetyRig({ files: { ...base, [path]: text } });
  rig.reader.on("hunt", (c: SafetyCall) => {
    const a = honestHunt(c);
    const f = c.files.find((x) => x.path === path);
    if (!f) return a;
    for (const x of more(f.n, (w) => [...f.lines].find(([, q]) => q.includes(w))?.[0] ?? 0)) {
      const row = a.classes.find((y: any) => y.id === x.cls);
      if (row) { a.found.push(x); row.said = "found"; }
    }
    return a;
  });
  if (refute) rig.reader.on("refute", refute);
  const { run, job } = await rig.begin();
  await rig.finish(job.id);
  const now = (await rig.safety.run(run.id))!;
  return { rig, run: now, file: (await rig.safety.files(run.id)).find((f) => f.path === path)!, findings: (await rig.findings(run.id)).filter((f) => f.path === path && f.by === "model") };
}
const Q = "orderBook.load(req.params.id)";
const orders = `import { app } from "./server";\n// ${Q} is what this is about\napp.get("/orders/:id", async (req: any, res: any) => {\n  res.json(await ${Q});\n});\n`;

describe("a claim", () => {
  it("about a file nobody was shown is counted, and its class is not said to be looked at", async () => {
    const r = await told("src/orders.ts", orders, (_n, at) => [claim("auth.object", 99, at("res.json"), Q)]);
    expect(r.findings).toEqual([]);
    expect(cellOf(r.file, "auth.object").state).toBe("gap");
    expect(r.run.cursor.dropped).toBeGreaterThan(0);
    expect(r.run.gaps.filter((g) => g.code === "findings_cap")).toEqual([{ code: "findings_cap", what: "", n: r.run.cursor.dropped }]);
  });

  it("whose words are a comment leaves a doubt, like any other that does not hold", async () => {
    const r = await told("src/orders.ts", orders, (n, at) => [claim("auth.object", n, at("// "), `// ${Q} is what this is about`)]);
    expect(r.findings).toEqual([]);
    expect(cellOf(r.file, "auth.object")).toEqual({ state: "gap", why: "unsure" });
  });

  it("past the fortieth is counted: the places there are and the number come to what was said", async () => {
    const text = `import { app } from "./server";\n${Array.from({ length: 50 }, (_, i) => `app.get("/o${i}/:id", async (req: any, res: any) => {\n  const row${i} = await t${i}Book.load(req.params.id);\n  res.json(row${i});\n});\n`).join("\n")}`;
    const r = await told("src/orders.ts", text, (n, at) => Array.from({ length: 50 }, (_, i) => claim("auth.object", n, at(`t${i}Book`), `t${i}Book.load(`)));
    const places = r.findings.filter((f) => f.cls === "auth.object").reduce((n, f) => n + 1 + f.also.length, 0);
    expect(places).toBeLessThan(50);
    expect(places + r.run.cursor.dropped!).toBeGreaterThanOrEqual(50);
    expect(cellOf(r.file, "auth.object").state).toBe("gap");
  });
});

const mk = (o: Partial<NewFinding>): NewFinding => ({
  fp: "1".repeat(32), cls: "auth.object", severity: "soon", confidence: "likely", reach: "signed_in", gain: "others_data", path: "src/o.ts", line: 10, lineTo: 30, blobSha: "b", spanHash: "h", title: "t", how: "h", impact: "i",
  evidence: "e", fix: "f", must: "m", trail: [], touches: [], by: "model", finder: "a/b", who: "xode", steps: [], ...o,
});
async function table(status: "refuted" | "dismissed" | "open") {
  const store = new MemorySafetyStore();
  const run = await store.createRun({ userId: "u", projectId: "p", branch: "main", isPublic: false, estimate: { files: 1, chars: 1, calls: 1, minutes: 1, paise: 1 } });
  await store.putFindings(run.id, [mk({})]);
  if (status !== "open") await store.patchFinding(run.id, 1, { status, why: "Stopped at src/o.ts:9" });
  const desk = { run: { ...run, cursor: {} }, store, check: () => undefined, r: { renew: async () => undefined }, patch: async () => undefined, cursor: (p: unknown) => ({ cursor: p }) } as unknown as Desk;
  return { desk, rows: async () => (await store.findings(run.id)).map((f) => [f.fp, f.line, f.status, f.also]) };
}

describe("a place on another's row", () => {
  const two = `import { app } from "./server";\napp.get("/a/:id", async (req: any, res: any) => {\n  if (!req.user.admin) return res.status(403).end();\n  res.json(await aBook.load(req.params.id));\n});\napp.get("/b/:id", async (req: any, res: any) => {\n  res.json(await bBook.load(req.params.id));\n});\n`;
  const both = (n: number, at: (w: string) => number) => [claim("auth.object", n, at("aBook"), "aBook.load(", { lineTo: at("bBook") }), claim("auth.object", n, at("bBook"), "bBook.load(")];
  const admin = (c: SafetyCall): unknown => (/^place: .*, line 4/m.test(c.user)
    ? { verdict: "refuted", guard: { path: "src/orders.ts", line: 3, quote: "if (!req.user.admin) return res.status(403).end();" }, why: "Only an admin gets past line 3." }
    : { verdict: "stands", why: "Nothing asks here." });

  it("that the line which set it aside does not stop is an open row of its own, and is judged as one", async () => {
    const { rig, findings } = await told("src/orders.ts", two, both, admin);
    expect(findings.map((f) => [f.line, f.status, f.also])).toEqual([[4, "refuted", []], [7, "open", []]]);
    expect(findings[1]).toMatchObject({ confidence: "confirmed", cls: "auth.object" });
    expect(rig.reader.of("refute").filter((c) => /^place: .*, line 7/m.test(c.user)).length).toBeGreaterThan(0);
  });

  it("is written before the other is set aside: a job that dies in between loses neither", async () => {
    const rig = await safetyRig({ files: { ...base, "src/orders.ts": two } });
    rig.reader.on("hunt", (c: SafetyCall) => {
      const a = honestHunt(c);
      const f = c.files.find((x) => x.path === "src/orders.ts");
      const row = a.classes.find((y: any) => y.id === "auth.object");
      if (f && row) { a.found.push(...both(f.n, (w) => [...f.lines].find(([, q]) => q.includes(w))![0])); row.said = "found"; }
      return a;
    });
    rig.reader.on("refute", admin);
    const patch = rig.safety.patchFinding.bind(rig.safety);
    let died = 0;
    rig.safety.patchFinding = async (id, no, p, o) => {
      if (p.status === "refuted" && !died) { died = (await rig.findings(id)).filter((f) => f.by === "model" && f.status === "open").length; throw new Error("the server went away"); }
      return patch(id, no, p, o);
    };
    const { run, job } = await rig.begin();
    await rig.finish(job.id).catch(() => undefined);
    expect(died).toBe(2);
    const now = (await rig.safety.run(run.id))!;
    if (now.status !== "ready") await rig.finish((await rig.carryOn(run.id)).id);
    expect((await rig.findings(run.id)).filter((f) => f.by === "model").map((f) => [f.line, f.status, f.also])).toEqual([[4, "refuted", []], [7, "open", []]]);
  });

  it.each(["refuted", "dismissed"] as const)("another route on the lines of a row that was %s is a row, and not part of it", async (status) => {
    const t = await table(status);
    expect((await keep(t.desk, [mk({ fp: "2".repeat(32), line: 25, lineTo: 25 })])).dropped).toBe(0);
    expect(await t.rows()).toEqual([["1".repeat(32), 10, status, []], ["2".repeat(32), 25, "open", []]]);
    // The very same one stays as it was left, and what came with it is counted.
    expect((await keep(t.desk, [mk({ also: ["src/o.ts:40"] })])).dropped).toBe(1);
    expect((await t.rows())[0]).toEqual(["1".repeat(32), 10, status, []]);
  });

  it("and on the lines of an open one it joins, as before", async () => {
    const t = await table("open");
    await keep(t.desk, [mk({ fp: "2".repeat(32), line: 25, lineTo: 25 })]);
    expect(await t.rows()).toEqual([["1".repeat(32), 10, "open", ["src/o.ts:25"]]]);
  });
});

// ------------------------------------------------------------ across files

const pad = (n: number, a: string): string => Array.from({ length: n }, (_, i) => `export function ${a}${i}(a: number) { return a + ${i}; }`).join("\n");
const across = (lib: string): Record<string, string> => ({
  ...base, "src/lib/find.ts": lib,
  "src/server.ts": `import express from "express";\nimport { find } from "./lib/find";\nconst app = express();\napp.get("/find", async (req, res) => { res.json(await find(String(req.query.q))); });\napp.listen(3000);\n`,
});
const sink = "export async function find(q: string) {\n  const text = `select * from items where name = '${q}'`;\n  return db.run(text);\n}\n";
const find = `import { db } from "../db";\n${sink}`;
async function crossed(files: Record<string, string>, answer?: unknown) {
  const rig = await safetyRig({ files });
  const settled = (): void => { rig.reader.honest().on("hunt", (c: SafetyCall) => { const a = honestHunt(c); return { ...a, leads: a.leads.map((l: any) => ({ ...l, ruling: "flaw", why: "What was typed stands in the command." })) }; }); };
  settled();
  if (answer) rig.reader.on("chain", answer);
  const { run, job } = await rig.begin({ budgetPaise: 60_000 });
  await rig.finish(job.id);
  return { rig, settled, id: run.id, run: (await rig.safety.run(run.id))! };
}
const marks = (c: SafetyCall) => c.files.map((f) => ({ n: f.n, mark: f.mark }));

describe("a path across files", () => {
  it("is looked at when both files stood in one view and the reader proves it had them to the end", async () => {
    const { run } = await crossed(across(find));
    expect(run).toMatchObject({ partial: false, whole: { "chain.cross": { state: "looked", n: 1, of: 1 } } });
  });

  it.each<[string, (c: SafetyCall) => unknown]>([
    ["an empty answer", () => ({ found: [] })],
    ["a wrong end mark", (c) => ({ files: marks(c).map((x, i) => (i ? x : { ...x, mark: "[[no]]" })), found: [] })],
    ["a claim that does not hold", (c) => ({ files: marks(c), found: [claim("in.sql", 1, 2, "words that stand nowhere")] })],
  ])("is not, after %s: a gap, and it can be read again", async (_n, answer) => {
    const { rig, settled, id, run } = await crossed(across(find), answer);
    expect(run).toMatchObject({ partial: true, whole: { "chain.cross": { state: "gap", why: "chain_skipped", n: 0, of: 1 } } });
    expect(run.gaps).toContainEqual({ code: "chain_skipped", what: "", n: 1 });
    settled();
    await rig.finish((await rig.carryOn(id)).id);
    expect(await rig.safety.run(id)).toMatchObject({ partial: false, whole: { "chain.cross": { state: "looked", n: 1, of: 1 } } });
  });

  it("with a file of which only a part fits is a gap, asked about once, and going on does not ask again", async () => {
    const { rig, id, run } = await crossed(across(`import { db } from "../db";\n${pad(1000, "first")}\n${sink}${pad(700, "last")}\n`));
    expect(run.whole["chain.cross"]).toEqual({ state: "gap", why: "chain_skipped", n: 0, of: 1 });
    expect(rig.reader.of("chain")).toHaveLength(1);
    await rig.finish((await rig.carryOn(id)).id);
    expect(rig.reader.of("chain")).toHaveLength(1);
  });

  it("whose risky file nobody can be shown is counted, though no reading of it is planned", async () => {
    const { rig, id, run } = await crossed(across(`${find}// ${"x".repeat(1_000_001)}\n`));
    expect(pathsOf(await rig.safety.files(id))).toEqual([]);
    expect(run.whole["chain.cross"]).toEqual({ state: "gap", why: "chain_skipped", n: 0, of: 1 });
    expect(run.gaps).toContainEqual({ code: "chain_skipped", what: "", n: 1 });
  });

  it("is found in a project with doors and imports without end in seconds, and that there were more is said", () => {
    const file = (path: string, o: Partial<SafetyFile>): SafetyFile => ({ ...newFile("r", { path, type: "blob", sha: "a".repeat(40), size: 100 }), swept: true, ...o });
    const door = [{ line: 1, kind: "http" as const, name: "GET /", guarded: "no" as const }];
    const lib = (i: number): string => `src/lib/f${i % 3_000}.ts`;
    const files = [
      ...Array.from({ length: 2_000 }, (_, i) => file(`src/routes/r${i}.ts`, { entries: door, imports: Array.from({ length: 60 }, (_x, j) => lib(i * 7 + j * 41)) })),
      ...Array.from({ length: 3_000 }, (_, i) => file(lib(i), { imports: Array.from({ length: 60 }, (_x, j) => lib(i * 13 + j * 17 + 1)), leads: i % 1_500 ? [] : [{ id: "1", rule: "x", cls: "in.sql", line: 1, sure: false }] })),
    ];
    const at = performance.now();
    const got = pathsIn(files);
    expect(performance.now() - at).toBeLessThan(6_000);
    expect(got.cut).toBe(true);
    expect(got.paths.length).toBeGreaterThan(0);
    expect(gapWords({ code: "chain_cap", what: "", n: 1 })).toMatch(/more paths .* than one check can follow/);
    // Fewer paths than are listed, but a search in which nearly every file leads on: it stops where it has gone far enough, and says that it did.
    const mid = (i: number): string => `src/mid/m${i % 3_000}.ts`;
    const dense = [
      file("src/sink.ts", { leads: [{ id: "1", rule: "x", cls: "in.sql", line: 1, sure: false }] }),
      ...Array.from({ length: 400 }, (_, i) => file(`src/routes/r${i}.ts`, { entries: door, imports: Array.from({ length: 60 }, (_x, j) => lib(i + j)) })),
      ...Array.from({ length: 460 }, (_, i) => file(lib(i), { imports: Array.from({ length: 60 }, (_x, j) => mid(i * 60 + j)) })),
      ...Array.from({ length: 3_000 }, (_, i) => file(mid(i), { imports: ["src/sink.ts", ...Array.from({ length: 59 }, (_x, j) => mid(i + j + 1))] })),
    ];
    const some = pathsIn(dense);
    expect(some.cut).toBe(true);
    expect(some.paths.length).toBeGreaterThan(100);
    expect(some.paths.length).toBeLessThan(500);
    // A door from which no risky line can be reached costs nothing.
    expect(pathsIn(files.map((f) => ({ ...f, leads: [] })))).toEqual({ paths: [], cut: false });
  });
});

describe("more than a list has room for", () => {
  it("of what the rules found is counted: the places there are and the number come to what is there", async () => {
    const files = Object.fromEntries(Array.from({ length: 170 }, (_, i) => [`src/calls/c${i}.ts`, `import https from "node:https";\nexport const agent${i} = new https.Agent({ rejectUnauthorized: false });\n`]));
    const rig = await safetyRig({ files: { ...base, ...files } });
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    const now = (await rig.safety.run(run.id))!;
    const places = (await rig.findings(run.id)).filter((f) => f.path.startsWith("src/calls/") && f.by === "rule").reduce((n, f) => n + 1 + f.also.length, 0);
    const n = now.gaps.find((g) => g.code === "findings_cap")?.n ?? 0;
    expect(n).toBeGreaterThan(0);
    expect(places + n).toBe(170);
  });

  it("of one row's places is counted", async () => {
    const t = await table("open");
    const at = (from: number): string[] => Array.from({ length: 60 }, (_, i) => `src/o.ts:${from + i}`);
    expect((await keep(t.desk, [mk({ also: at(100) })])).dropped).toBe(0);
    const { dropped } = await keep(t.desk, [mk({ also: at(200) })]);
    expect(dropped).toBe(20);
  });
});

describe("a file the rules did not get through", () => {
  it("is a gap by name in all they answer for, and is read by a model all the same", async () => {
    const rig = await safetyRig({ files: { ...base, "src/slow.ts": "export const a = 1;\n" } });
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    const f = (await rig.safety.files(run.id)).find((x) => x.path === "src/slow.ts")!;
    expect(cellOf(f, "secret.code")).toEqual({ state: "gap", why: "leads_cap" });
    expect(cellOf(f, "logic.trust").state).toBe("looked");
    expect((await rig.safety.run(run.id))!.gaps.filter((g) => g.code === "leads_cap")).toEqual([{ code: "leads_cap", what: "src/slow.ts", n: 1 }]);
  });
});

// ------------------------------------------------- what could not be fetched

/** GitHub does not give this file, in the archive or by its id, for as long as `gone` says so. */
function without(rig: SafetyRig, path: string, gone: () => boolean): void {
  const github = rig.d.github as any;
  const text = SHOP[path]!;
  const sha = createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");
  const [tar, blob] = [github.downloadTarball.bind(github), github.blobRead.bind(github)];
  github.downloadTarball = async (...a: unknown[]) => { if (gone()) throw new ConnectorError("github_down", "GitHub did not answer."); return tar(...a); };
  github.blobRead = async (repo: unknown, id: string) => { if (gone() && id === sha) throw new ConnectorError("github_down", "GitHub did not answer."); return blob(repo, id); };
}

describe("a file that could not be fetched", () => {
  it("is a gap by name, and is swept and read when the check goes on; old commits and packages are not gone through twice", async () => {
    const rig = await safetyRig();
    let off = true;
    without(rig, "src/routes/search.ts", () => off);
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    const first = (await rig.safety.run(run.id))!;
    expect(first).toMatchObject({ status: "ready", partial: true });
    expect(first.gaps).toContainEqual({ code: "missing", what: "src/routes/search.ts", n: 1 });
    const had = await rig.findings(run.id);
    expect(had.some((f) => f.path === "src/routes/search.ts")).toBe(false);

    off = false;
    rig.reader.calls = [];
    const commits = rig.fake.calls.filter((c) => /\/commits/.test(c.url.pathname)).length;
    await rig.finish((await rig.carryOn(run.id)).id);
    const now = (await rig.safety.run(run.id))!;
    expect(now).toMatchObject({ status: "ready", partial: false });
    const files = await rig.safety.files(run.id);
    expect(files.find((f) => f.path === "src/routes/search.ts")).toMatchObject({ unread: null, swept: true });
    expect(openCells(files)).toBe(0);
    expect(rig.fake.calls.filter((c) => /\/commits/.test(c.url.pathname)).length).toBe(commits);
    const found = await rig.findings(run.id);
    expect(found.some((f) => f.path === "src/routes/search.ts" && f.cls === "in.sql" && f.status === "open")).toBe(true);
    // What was there keeps its number, its judge and its state.
    for (const f of had) expect(found.find((x) => x.no === f.no)).toMatchObject({ fp: f.fp, status: f.status, ...(f.judge ? { judge: f.judge } : {}) });
    // And nobody was asked about the others' files again.
    for (const c of rig.reader.of("hunt")) for (const f of c.files) if (f.path.startsWith("src/routes/") && f.path in SHOP) expect(f.path).toBe("src/routes/search.ts");
  });

  it("may show that a class applies after all: the files that were read without it are asked about it, and it is not said to be looked at before", () => {
    const f: SafetyFile = { ...newFile("r", { path: "src/a.ts", type: "blob", sha: "a".repeat(40), size: 900 }), swept: true };
    const facts = { ...NOTHING_KNOWN, web: "no" as const, xml: "no" as const };
    plan([f], facts, { focus: new Set(), shape: new Map() });
    for (const lens of LENSES) close(f, lens, 0, { model: "m/one", depth: "once", unsure: [] });
    expect([cellOf(f, "in.xml").state, cellOf(f, "in.sql").state]).toEqual(["na", "looked"]);
    plan([f], { ...facts, xml: "yes" }, { focus: new Set(), shape: new Map(), was: new Map([[f.path, f.na]]) });
    expect([cellOf(f, "in.xml").state, cellOf(f, "in.sql").state]).toEqual(["open", "looked"]);
    expect(nextPacks([f], { max: 9, seed: "s" })).toMatchObject([{ lens: "input", again: true, files: [{ path: "src/a.ts", window: 0 }] }]);
    close(f, "input", 0, { model: "m/two", depth: "once", unsure: [] });
    expect(openCells([f])).toBe(0);
  });

  it("is tried again only when it may be there: not one that is gone from the branch, is too big to hold, or stands under a short name", () => {
    const f: SafetyFile = { ...newFile("r", { path: "src/a.ts", type: "blob", sha: "a".repeat(40), size: 900 }), unread: "missing" };
    expect([f, { ...f, blobSha: "" }, { ...f, size: 11 * 1024 * 1024 }, { ...f, path: `src/a…${"0".repeat(12)}` }, { ...f, swept: true }, { ...f, unread: "binary" as const }].map(retriable)).toEqual([true, false, false, false, false, false]);
    const rows = [structuredClone(f), { ...structuredClone(f), blobSha: "" }];
    expect(reopen(rows)).toBe(1);
    expect(rows.map((x) => x.unread)).toEqual([null, "missing"]);
  });
});
