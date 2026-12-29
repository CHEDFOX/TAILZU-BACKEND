/**
 * A SAFETY CHECK ALWAYS ENDS (src/code/safety/auditHunt.ts, auditChain.ts, auditJudge.ts, ledger.ts): in calls and in money, whatever rows, silences, carry-ons and answers come together.
 *
 * Two that did not end once, each as it was; and then readers that say anything at all, by the throw of a die, over check after check of the same project. Of every one of those:
 * it is over within its count of calls and its budget, every cell is accounted for, and nothing that was found and holds is gone without being counted.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
/** A planner that has got stuck: it asks for a second look nobody is owed, whatever was done. */
const stuck = vi.hoisted(() => ({ on: false }));
vi.mock("../src/code/safety/pack.js", async (orig) => {
  const own = await orig<typeof import("../src/code/safety/pack.js")>();
  const nextPacks: typeof own.nextPacks = (files, o) => {
    const list = own.nextPacks(files, o);
    return stuck.on && !list.length ? [{ lens: "input", lenses: ["input"], files: [{ path: "src/db.ts", window: 0 }], near: [], again: true }] : list;
  };
  return { ...own, nextPacks };
});
import { ASKS_MAX, readsMax } from "../src/code/safety/auditHunt.js";
import { judgesMax } from "../src/code/safety/auditJudge.js";
import { callsMax } from "../src/code/safety/estimate.js";
import { packed, unpacked } from "../src/code/safety/numbers.js";
import { jsonbBytes } from "../src/code/safety/text.js";
import { CLASSES } from "../src/code/safety/classes.js";
import { cellOf, close, FILE_CLASSES, newFile, openCells, plan, reopen, windowsOf } from "../src/code/safety/ledger.js";
import { CHAINS_MAX, nextPacks } from "../src/code/safety/pack.js";
import { NOTHING_KNOWN } from "../src/code/safety/auditSweep.js";
import { FINDINGS_MAX, type ClassId, type SafetyFile } from "../src/code/safety/types.js";
import { cutShort, down, honestChain, honestHunt, honestRefute, safetyRig, SHOP, type SafetyCall, type SafetyRig, type ShownFile } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();

const report = `import { db } from "./db";\nexport async function report(req: any) {\n${Array.from({ length: 30 }, (_, i) => `  const q${i} = \`select * from t${i} where id = \${req.query.a${i}}\`;`).join("\n")}\n}\n`;
const small = { "package.json": SHOP["package.json"]!, "src/db.ts": SHOP["src/db.ts"] ?? "export const db: any = {};\n", "src/report.ts": report };
const rowOf = async (rig: SafetyRig, id: string, path: string): Promise<SafetyFile> => (await rig.safety.files(id)).find((f) => f.path === path)!;

describe("a file whose first look was broken off", () => {
  it("is not owed a second look at a window nobody closed", () => {
    const f: SafetyFile = { ...newFile("r", { path: "src/a.ts", type: "blob", sha: "a".repeat(40), size: 900 }), swept: true, leads: [{ id: "1", rule: "x", cls: "in.sql", line: 1, sure: false, ruling: "unruled", why: "?" }] };
    plan([f], NOTHING_KNOWN, { focus: new Set(), shape: new Map() });
    f.lens.input!.gap = "model_down";
    expect(reopen([f])).toBe(1);
    expect(f.lens.input).not.toHaveProperty("unsure");
    expect(f.leads[0]).not.toHaveProperty("ruling");
    // Whoever does what is planned comes to the end of it.
    for (let n = 0; ; n += 1) {
      const packs = nextPacks([f], { max: 40, seed: "s" });
      if (!packs.length) break;
      expect(n).toBeLessThan(4);
      for (const p of packs) for (const x of p.files) for (const lens of p.lenses!) close(f, lens, x.window, { model: "m", depth: "close", unsure: [] });
    }
    expect(openCells([f])).toBe(0);
  });

  it("is read when the check goes on, in a handful of calls and not until the money is gone", async () => {
    const rig = await safetyRig({ files: small });
    let seen = false;
    rig.reader.on("hunt", (c: SafetyCall) => { if (seen) return down(); if (/^L25: /m.test(c.user)) seen = true; return undefined; });
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    expect((await rowOf(rig, run.id, "src/report.ts")).lens.input!.done).toEqual([]);
    rig.reader.honest();
    rig.reader.calls = [];
    const next = await rig.carryOn(run.id, 20_000);
    expect((await rig.finish(next.id)).state).toBe("done");
    expect(rig.reader.of("hunt").length).toBeLessThan(20);
    expect(openCells(await rig.safety.files(run.id))).toBe(0);
    expect((await rig.safety.run(run.id))!.status).toBe("ready");
  });
});

describe("silence", () => {
  it("over the paths across files is counted from one call of the job to the next: three of four minutes each, and they are left", async () => {
    const rig = await safetyRig();
    rig.reader.on("chain", down);
    rig.reader.before = (c) => { if (c.what === "chain") rig.fake.clock.t += 240_000; };
    const { run, job } = await rig.begin();
    expect((await rig.advance(job.id, rig.worker(), () => undefined, 60)).state).toBe("done");
    expect(rig.reader.of("chain")).toHaveLength(3);
    const now = (await rig.safety.run(run.id))!;
    // They were skipped because nobody answered: "Read the rest" is there for them.
    expect(now).toMatchObject({ status: "ready", partial: true, whole: { "chain.cross": { state: "gap", why: "chain_skipped" } } });
    rig.reader.honest();
    rig.reader.calls = [];
    await rig.finish((await rig.carryOn(run.id)).id);
    expect(await rig.safety.run(run.id)).toMatchObject({ partial: false, whole: { "chain.cross": { state: "looked" } } });
    expect(rig.reader.of("hunt")).toHaveLength(0);
  });
});

describe("the most there can be", () => {
  it("a window is put to readers so many times and no more, whatever its row says", async () => {
    const rig = await safetyRig({ files: small });
    // Every answer rules on the leads it was shown and proves nothing else; and between two of them, the row forgets what was ruled.
    const put = rig.safety.putFiles.bind(rig.safety);
    rig.safety.putFiles = async (id, files) => put(id, files.map((f) => ({ ...f, leads: f.leads.map(({ ruling: _r, why: _w, ...l }) => l) })));
    rig.reader.before = () => { rig.fake.clock.t += 400_000; };
    const { run, job } = await rig.begin({ budgetPaise: 60_000 });
    expect((await rig.finish(job.id)).state).toBe("done");
    const of = (lens: string): number => rig.reader.of("hunt").filter((c) => c.files.some((f) => f.path === "src/report.ts") && c.user.includes(lens)).length;
    expect(of("in.sql")).toBeGreaterThan(8);
    expect(of("in.sql")).toBeLessThanOrEqual(ASKS_MAX);
    const now = (await rig.safety.run(run.id))!;
    expect(now.gaps).toContainEqual({ code: "weak_answer", what: "src/report.ts", n: 1 });
    expect((await rig.jobNow(job.id)).spentPaise).toBeLessThan(5_000);
  });

  it("the calls of a job are counted on the run, so a job that is taken up again does not start from nothing", async () => {
    const rig = await safetyRig({ files: small });
    const { run, job } = await rig.begin({ enqueue: false });
    let max = 0;
    const patch = rig.safety.patchRun.bind(rig.safety);
    // As if hundreds had been made already.
    rig.safety.patchRun = async (id, p, o) => {
      if (p.stage === "hunt" && !p.cursor) { max = Math.min(readsMax(await rig.safety.files(id)), callsMax((await rig.safety.run(id))!.estimate, 1)); return patch(id, { ...p, cursor: { ...(await rig.safety.run(id))!.cursor, calls: { read: max - 1, chain: 0, judge: 0 } } }, o); }
      return patch(id, p, o);
    };
    await rig.orch.enqueue(job.id);
    expect((await rig.finish(job.id)).state).toBe("done");
    expect(max).toBeGreaterThan(40);
    expect(rig.reader.of("hunt")).toHaveLength(1);
    const now = (await rig.safety.run(run.id))!;
    expect(now).toMatchObject({ status: "ready", partial: true });
    // Not for want of money, and it does not say so.
    expect(now.gaps.map((g) => g.code)).toContain("weak_answer");
    expect(now.gaps.map((g) => g.code)).not.toContain("not_reached");
  });
});

describe("a bound that does not ask what a call costs", () => {
  /** A project of many small files, where each answer is `how`. */
  async function many(how: () => unknown, files = 90) {
    const body = (i: number): string => `import { db } from "./db";\nexport async function get${i}(req: any, res: any) {\n  res.json(await db.query("select * from t${i} where id = " + req.query.id));\n}\n${`// what it does, and why it does so ${i}\n`.repeat(60)}`;
    const rig = await safetyRig({ files: { "package.json": SHOP["package.json"]!, "src/db.ts": small["src/db.ts"], ...Object.fromEntries(Array.from({ length: files }, (_, i) => [`src/api/r${i}.ts`, body(i)])) } });
    for (const what of ["hunt", "chain"] as const) rig.reader.on(what, how as never);
    rig.reader.paise = 0;
    let packs = 0;
    const patch = rig.safety.patchRun.bind(rig.safety);
    rig.safety.patchRun = async (id, p, o) => { if (p.cursor?.most !== undefined) packs ||= p.cursor.most; return patch(id, p, o); };
    const { run, job } = await rig.begin({ budgetPaise: 200_000 });
    expect((await rig.finish(job.id, rig.orch, 2_000)).state).toBe("done");
    return { rig, run: (await rig.safety.run(run.id))!, most: packs, files: await rig.safety.files(run.id) };
  }

  it("ends a check whose every answer is cut short at three times what was planned, and names what was not read", async () => {
    const { rig, run, most, files } = await many(cutShort);
    const made = rig.reader.of("hunt").length + rig.reader.of("chain").length;
    expect(most).toBeGreaterThan(40);
    expect(made).toBeLessThanOrEqual(most);
    // Every pack halved to the end would have been many more.
    expect(readsMax(files)).toBeGreaterThan(2 * most);
    expect(openCells(files)).toBe(0);
    expect(run).toMatchObject({ status: "ready", partial: true });
    expect(run.gaps.reduce((n, g) => n + (g.code === "weak_answer" ? g.n : 0), 0)).toBeGreaterThan(80);
    expect(run.gaps.map((g) => g.code)).not.toContain("not_reached");
  }, 60_000);

  it("does not touch one that is answered", async () => {
    const { rig, run, most } = await many((() => undefined));
    expect(rig.reader.of("hunt").length).toBeLessThan(most / 2);
    expect(run.partial).toBe(false);
  }, 60_000);

  it("is counted once in a job and anew for the next, and the judging has one by what there is to judge", async () => {
    const rig = await safetyRig({ files: small });
    const seen = new Set<number>();
    const patch = rig.safety.patchRun.bind(rig.safety);
    rig.safety.patchRun = async (id, p, o) => { if (p.cursor && p.stage !== "sweep") seen.add(p.cursor.most ?? 0); return patch(id, p, o); };
    rig.reader.on("hunt", down);
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    const [none, most, ...more] = [...seen];
    expect([none, more]).toEqual([0, []]);
    expect(most).toBe(callsMax((await rig.safety.run(run.id))!.estimate, 1));
    expect([judgesMax(0), judgesMax(10), judgesMax(9_999)]).toEqual([40, 70, 40 + 3 * FINDINGS_MAX]);
    // The next job counts for itself: from what is left, and not from what the one before was given.
    await patch(run.id, { cursor: { ...(await rig.safety.run(run.id))!.cursor, most: 1 } });
    rig.reader.honest();
    rig.reader.calls = [];
    const next = await rig.carryOn(run.id);
    expect((await rig.finish(next.id)).state).toBe("done");
    expect(rig.reader.of("hunt").length).toBeGreaterThan(0);
    const last = (await rig.safety.run(run.id))!;
    expect(last.gaps.map((g) => g.code)).not.toContain("weak_answer");
    expect(last.cursor.most).toBe(most);
  });
});

describe("a file that only looks like a test", () => {
  it("is read like any program, and its risky line is answered for; one that is a test is known by its text", async () => {
    const files = {
      ...small, "src/app/tests/page.ts": 'import { db } from "../../db";\nexport async function page(req: any) {\n  const q = `select * from tests where id = ${req.query.id}`;\n  return db.query(q);\n}\n',
      "src/app/tests/page.test.ts": 'import { describe, expect, it } from "vitest";\nimport { page } from "./page";\ndescribe("page", () => {\n  it("answers", async () => {\n    expect(await page({ query: { id: 1 } })).toBeTruthy();\n  });\n});\n',
    };
    const rig = await safetyRig({ files });
    const { run, job } = await rig.begin();
    expect((await rig.finish(job.id)).state).toBe("done");
    const [page, test] = [await rowOf(rig, run.id, "src/app/tests/page.ts"), await rowOf(rig, run.id, "src/app/tests/page.test.ts")];
    expect([page.kind, test.kind]).toEqual(["source", "test"]);
    expect(rig.reader.of("hunt").some((c) => c.files.some((f) => f.path === page.path))).toBe(true);
    const leads = page.leads.filter((l) => l.cls === "in.sql" && !l.sure);
    expect(leads.length).toBeGreaterThan(0);
    // Called safe with no line that shows it: that is no answer, and it stands as a gap.
    expect(leads.map((l) => l.ruling)).toEqual(leads.map(() => "unruled"));
    expect(cellOf(page, "in.sql")).toEqual({ state: "gap", why: "unsure" });
    expect((await rig.safety.run(run.id))!.partial).toBe(true);
  });
});

describe("what a run keeps between two calls of its job", () => {
  it("numbers are kept as a short text and come back the same", () => {
    for (const list of [[], [7], [1, 2, 3], [9, 1, 2, 3, 5, 9], Array.from({ length: 300 }, (_, i) => i + 1), Array.from({ length: 150 }, (_, i) => 2 * i + 1)]) {
      expect(unpacked(packed(list))).toEqual([...new Set(list)].sort((a, b) => a - b));
      expect(packed(list).length).toBeLessThan(700);
    }
    expect([packed([3, 1, 2, 9]), unpacked(undefined)]).toEqual(["1-3,9", []]);
  });

  it("has room for every reading across files, however long the paths are, with all of its findings judged and picked", async () => {
    const deep = (n: number, name: string): string => `src/main/typescript/com/example/platform/services/customer/orders/module${n}/internal/handlers/${name}Controller.ts`;
    const files: Record<string, string> = { "package.json": SHOP["package.json"]! };
    for (let i = 0; i < 12; i += 1) {
      files[deep(i, "Door")] = `import express from "express";\nimport { load } from "./StoreController";\nexport const app${i} = express();\napp${i}.get("/r${i}", async (req, res) => res.json(await load(req.query.id)));\n${"// words\n".repeat(2_400)}`;
      files[deep(i, "Store")] = `import { db } from "pg";\nexport async function load(id: any) {\n  return (db as any).query("select * from t${i} where id = " + id);\n}\n${"// words\n".repeat(2_400)}`;
    }
    const rig = await safetyRig({ files });
    const { run, job } = await rig.begin({ budgetPaise: 200_000 });
    expect((await rig.finish(job.id, rig.orch, 2_000)).state).toBe("done");
    const now = (await rig.safety.run(run.id))!;
    expect(now.cursor.chained!.length).toBeGreaterThan(1);
    expect(now.whole["chain.cross"]!.n).toBeGreaterThan(5);
    expect(JSON.stringify(now.cursor)).not.toContain("Controller");
    const half = Array.from({ length: FINDINGS_MAX / 2 }, (_, i) => 2 * i + 1);
    const each = jsonbBytes(now.cursor.chained) / now.cursor.chained!.length;
    expect(jsonbBytes({ ...now.cursor, chained: undefined, judged: packed(half), fix: { branch: "b".repeat(100), picks: packed(half), last: 300, wrote: ["a/b", "c/d"] } }) + each * CHAINS_MAX * 2).toBeLessThan(8_192);
  }, 60_000);
});

describe("and when nothing moves", () => {
  it("a round that asks nobody and changes nothing is the last one", async () => {
    stuck.on = true;
    try {
      const rig = await safetyRig({ files: small });
      const { run, job } = await rig.begin();
      expect((await rig.finish(job.id)).state).toBe("done");
      expect(await rig.safety.run(run.id)).toMatchObject({ status: "ready" });
      expect(openCells(await rig.safety.files(run.id))).toBe(0);
    } finally { stuck.on = false; }
  });

  it("the judging has its own count, and what it did not come to stays on the list", async () => {
    const rig = await safetyRig();
    const patch = rig.safety.patchRun.bind(rig.safety);
    rig.safety.patchRun = async (id, p, o) => patch(id, p.stage === "refute" ? { ...p, cursor: { ...p.cursor, calls: { read: 0, chain: 0, judge: 3 * FINDINGS_MAX } } } : p, o);
    const { run, job } = await rig.begin();
    expect((await rig.finish(job.id)).state).toBe("done");
    expect(rig.reader.of("refute")).toHaveLength(0);
    const found = (await rig.findings(run.id)).filter((f) => f.by === "model");
    expect(found.length).toBeGreaterThan(5);
    for (const f of found) expect(f).toMatchObject({ status: "open", confidence: "likely" });
  });
});

// --------------------------------------------------------------- any answer

/** The same numbers for the same seed. */
function dice(seed: number): () => number {
  let a = seed * 0x9e3779b1 >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296; };
}
interface Told { cls: ClassId; path: string; line: number }

/** A reader that does any of it: honest, lazy, cut, silent, with wrong marks, unsure, with far too many claims, with claims that point nowhere. */
function anyReader(roll: () => number, told: Told[]) {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const planted = (f: ShownFile): boolean => f.path !== "package.json" && !(f.path in MIXED);
  const claimAt = (f: ShownFile, cls: ClassId, line: number, quote: string) => ({
    cls, n: f.n, line, quote, how: "Whoever is signed in can send another value here and gets at what belongs to somebody else.", impact: "i", evidence: "e", fix: "Ask whose it is first.", must: "Only the owner gets it.",
    reach: pick(["anyone", "signed_in", "insider"]), gain: pick(["everything", "others_data", "limited", "hardening"]), trail: [], touches: [],
  });
  const hunt = (c: SafetyCall): unknown => {
    const a = honestHunt(c);
    const said = (how: string): void => { a.classes = a.classes.map((x: any) => ({ ...x, said: how })); };
    switch (pick(["honest", "honest", "lazy", "cut", "silent", "marks", "unsure", "half", "claims", "claims", "nowhere"])) {
      case "lazy": return { files: a.files, leads: [], found: [], classes: a.classes.map((x: any) => ({ ...x, said: "none" })) };
      case "cut": return cutShort();
      case "silent": return down();
      case "marks": return { ...a, files: a.files.map((x: any) => (roll() < 0.6 ? { ...x, mark: "[[nope]]" } : x)) };
      case "unsure": said("unsure"); return { ...a, found: [], leads: a.leads.map((l: any) => ({ ...l, ruling: "safe", guard: undefined })) };
      case "half": a.classes = a.classes.map((x: any) => (roll() < 0.4 ? { ...x, said: "unsure" } : x)); return a;
      case "claims": {
        const ids = a.classes.map((x: any) => x.id as ClassId).filter((x: ClassId) => !x.startsWith("secret."));
        for (let i = Math.floor(roll() * 60); i > 0 && ids.length; i -= 1) {
          const f = pick(c.files);
          const line = pick([...f.lines].filter(([, q]) => q.replace(/\s/g, "").length > 12 && /[;{(]\s*$/.test(q) && !/^\s*(?:\/\/|\*|\/\*|#)/.test(q) && !q.includes("[")).concat([[0, ""]]));
          if (!line[0]) continue;
          const cls = pick(ids) as ClassId;
          a.found.push(claimAt(f, cls, line[0], line[1].trim()));
          a.classes = a.classes.map((x: any) => (x.id === cls ? { ...x, said: "found" } : x));
          // The first forty are read, the rest are counted; and what is said of a planted file is not about the project.
          if (!planted(f)) told.push({ cls, path: f.path, line: line[0] });
        }
        return a;
      }
      case "nowhere": {
        const cls = pick(a.classes as Array<{ id: ClassId }>).id;
        a.found.push(claimAt({ ...pick(c.files), n: roll() < 0.5 ? 99 : c.files[0]!.n }, cls, 1, "words that stand nowhere in it"));
        a.classes = a.classes.map((x: any) => (x.id === cls ? { ...x, said: "found" } : x));
        return a;
      }
      default: return a;
    }
  };
  const chain = (c: SafetyCall): unknown => pick([() => honestChain(c), () => ({ found: [] }), cutShort, down, () => ({ files: c.files.map((f) => ({ n: f.n, mark: "x" })), found: [] })])();
  const refute = (c: SafetyCall): unknown => {
    const f = pick(c.files);
    const at = f && pick([...f.lines]);
    return pick([() => honestRefute(c), down, cutShort, () => ({ verdict: "depends", why: "It hangs on it." }), () => ({ verdict: "refuted", why: "That line stops it.", ...(at ? { guard: { path: f.path, line: at[0], quote: at[1].trim() } } : {}) })])();
  };
  return { hunt, chain, refute, threat: () => pick([() => undefined, down, cutShort])() };
}

const MIXED: Record<string, string> = {
  ...SHOP, "src/report.ts": report,
  "src/long.ts": `import { db } from "./db";\n${Array.from({ length: 1_300 }, (_, i) => (i % 40 ? `export function step${i}(a: number, b: number) { return a * ${i} + b; }` : `export const row${i} = (req: any) => db.query("select * from t${i} where id = " + req.query.id);`)).join("\n")}\n`,
};

/** How many throws of the die. Six in an ordinary run; SAFETY_DICE=100 for a long one. */
const THROWS = Number(process.env.SAFETY_DICE ?? 6);

describe("readers that say anything at all", () => {
  it.each(Array.from({ length: THROWS }, (_, i) => i + 1))("the die thrown from %i: each check ends in its calls and its money, the cells add up, and what was found is a row or a number", async (seed) => {
    const roll = dice(seed);
    const told: Told[] = [];
    const rig = await safetyRig({ files: MIXED });
    const any = anyReader(roll, told);
    for (const what of ["hunt", "chain", "refute", "threat"] as const) rig.reader.on(what, any[what] as never);
    // Some answers take four minutes, and then the call of the job is over in the middle of things.
    rig.reader.before = () => { rig.fake.clock.t += roll() < 0.15 ? 240_000 : 2_000; };
    const by = roll() < 0.5 ? rig.worker() : undefined;
    const budget = (): number => 1_500 + Math.floor(roll() * 25_000);

    const run = await rig.newRun();
    for (let round = 0; round < 3; round += 1) {
      rig.reader.calls = [];
      const own = budget();
      const job = round ? await rig.carryOn(run.id, own, by ? { by } : {}) : await rig.jobFor(run, own, by ? { by } : {});
      const end = by ? await rig.advance(job.id, by, () => undefined, 2_000) : await rig.finish(job.id, rig.orch, 2_000);
      expect(end.state, `${end.reason}`).toBe("done");

      const now = (await rig.safety.run(run.id))!;
      const files = await rig.safety.files(run.id);
      expect(now.status).toBe("ready");
      expect(end.spentPaise).toBeLessThanOrEqual(own);
      expect(rig.reader.of("hunt").length).toBeLessThanOrEqual(readsMax(files));
      expect(rig.reader.of("hunt").length + rig.reader.of("chain").length).toBeLessThanOrEqual(now.cursor.most ?? 0);
      expect(rig.reader.of("chain").length).toBeLessThanOrEqual(CHAINS_MAX * 3);
      expect(rig.reader.of("refute").length).toBeLessThanOrEqual(3 * FINDINGS_MAX + 8);

      expect(openCells(files)).toBe(0);
      // A risky line nobody answered for is in no class that stands as looked at.
      for (const f of files) for (const l of f.leads) if (!l.sure && (!l.ruling || l.ruling === "unruled") && CLASSES[l.cls].lenses.length) expect(cellOf(f, l.cls).state, `${f.path} ${l.id}`).toBe("gap");
      const c = now.counts!;
      expect(c.cells.looked + c.cells.na + c.cells.gap).toBe(files.length * FILE_CLASSES.length);
      expect(c.read + c.rulesOnly + c.unread + c.notReached).toBe(files.length);
      // Whoever is gone from the row has left a gap: a lens that is read whole has each of its windows closed by somebody.
      for (const f of files) for (const m of Object.values(f.lens)) if (!m!.gap) expect(m!.done, f.path).toHaveLength(windowsOf(f.size) && m!.need);

      const found = await rig.findings(run.id);
      const counted = (now.cursor.dropped ?? 0) + (now.cursor.over ?? 0);
      expect(now.gaps.filter((g) => g.code === "findings_cap").reduce((n, g) => n + g.n, 0)).toBe(counted);
      const placed = new Set(found.flatMap((f) => [`${f.cls} ${f.path}:${f.line}`, ...f.also.map((p) => `${f.cls} ${p}`)]));
      const gone = told.filter((t) => !placed.has(`${t.cls} ${t.path}:${t.line}`) && cellOf(files.find((f) => f.path === t.path)!, t.cls).state === "looked");
      expect(gone.length, JSON.stringify(gone.slice(0, 3))).toBeLessThanOrEqual(counted);
    }
  }, 120_000);
});
