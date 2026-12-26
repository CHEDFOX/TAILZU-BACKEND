/**
 * WHERE SAFETY CHECKS ARE KEPT (src/code/safety/store.ts, migration 0146), one suite for the memory store and the Supabase one:
 *   - one check at work per project, on a new run and on an old one that starts again;
 *   - a patch holds only from the states and the version it names;
 *   - a finding keeps its number, and what the person said of it, when the check finds it again;
 *   - nothing is lost past 1,000 rows, and nothing old is kept past its time, but the live run and the newest three;
 *   - no key gets into a row by way of a sentence.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { noNetwork } from "./no-network.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
noNetwork();

const { MemorySafetyStore, SupabaseSafetyStore, SafetyBusy, cleanFinding, safetyStore, setSafetyStoreForTests } = await import("../src/code/safety/store.js");
const { fpOf, newFile } = await import("../src/code/safety/ledger.js");
const { safetySupabase } = await import("./code-safety-supabase.js");
type NewFinding = import("../src/code/safety/types.js").NewFinding;
type SafetyFile = import("../src/code/safety/types.js").SafetyFile;
type SafetyStore = import("../src/code/safety/store.js").SafetyStore;

const U = "11111111-1111-4111-8111-111111111111";
const P = "33333333-3333-4333-8333-333333333333";
const P2 = "44444444-4444-4444-8444-444444444444";
const J = "55555555-5555-4555-8555-555555555555";
const DAY = 86_400_000;
const ESTIMATE = { files: 4, chars: 100, calls: 3, minutes: 2, paise: 900 };
const FAKE_KEY = ["sk", "live", "51H8xQ2eZvKYlo2C0aBcDeFgHiJkLmNoP"].join("_");

const newRun = (projectId = P) => ({ userId: U, projectId, branch: "main", isPublic: false, estimate: ESTIMATE });
const finding = (n: number, over: Partial<NewFinding> = {}): NewFinding => ({
  fp: fpOf({ cls: "in.sql", path: `src/${n}.ts`, hash: "h" }), cls: "in.sql", severity: "now", confidence: "likely", reach: "anyone", gain: "everything",
  path: `src/${n}.ts`, line: n, lineTo: n + 1, blobSha: "b".repeat(40), spanHash: "h", title: `Thing ${n}`, how: "how", impact: "impact", evidence: "evidence", fix: "fix", must: "must",
  trail: [{ path: "src/a.ts", line: 1, note: "in", blob: "c" }], touches: ["src/a.ts"], by: "model", finder: "m/one", who: "xode", steps: [], ...over,
});
const file = (runId: string, p: string, over: Partial<SafetyFile> = {}): SafetyFile => ({ ...newFile(runId, { path: p, type: "blob", sha: "a".repeat(40), size: 10 }), ...over });

const stores: Array<[string, () => SafetyStore]> = [
  ["memory", () => new MemorySafetyStore()],
  ["supabase", () => new SupabaseSafetyStore(safetySupabase() as never)],
];

describe.each(stores)("the store of safety checks (%s)", (_n, make) => {
  it("makes a run at its start, and gives it back whole", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    expect(r).toMatchObject({
      userId: U, projectId: P, branch: "main", isPublic: false, estimate: ESTIMATE, status: "starting", stage: "list", partial: false, version: 1, sha: "", rulesV: 1,
      auditJobId: null, fixJobId: null, cursor: {}, threat: null, whole: {}, counts: null, gaps: [], fixBranch: "", fixRound: 0, reason: "", endedAt: null,
    });
    expect(r.createdAt).toBeGreaterThan(0);
    expect(await s.run(r.id)).toEqual(r);
    expect(await s.latest(P)).toEqual(r);
    expect(await s.latest(P2)).toBeNull();
    expect(await s.run(J)).toBeNull();
  });

  it("holds one check at work per project, when one is made and when an old one starts again", async () => {
    const s = make();
    const a = await s.createRun(newRun());
    await expect(s.createRun(newRun())).rejects.toBeInstanceOf(SafetyBusy);
    await expect(s.createRun(newRun())).rejects.toMatchObject({ runId: a.id });
    await s.createRun(newRun(P2));
    await s.patchRun(a.id, { status: "ready" });
    const b = await s.createRun(newRun());
    // Fix, or Read the rest, on the older run while the newer one is live.
    await expect(s.patchRun(a.id, { status: "fixing" }, { if: ["ready"], version: 1 })).rejects.toMatchObject({ name: "SafetyBusy", runId: b.id });
    expect((await s.run(a.id))!.status).toBe("ready");
    await s.patchRun(b.id, { status: "stopped" });
    expect((await s.patchRun(a.id, { status: "fixing" }))!.status).toBe("fixing");
    // The live run itself moves on freely.
    expect((await s.patchRun(a.id, { status: "fixing", fixRound: 1 }))!.fixRound).toBe(1);
    expect((await s.ofProject(P, 10)).map((r) => r.id)).toEqual([b.id, a.id]);
    expect(await s.ofProject(P, 1)).toHaveLength(1);
  });

  it("patches only from the states and the version it is told", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    expect(await s.patchRun(r.id, { status: "fixing" }, { if: ["ready", "checked"] })).toBeNull();
    expect(await s.patchRun(r.id, { version: 3 }, { version: 2 })).toBeNull();
    expect(await s.patchRun(J, { version: 3 })).toBeNull();
    const next = await s.patchRun(r.id, { status: "auditing", auditJobId: J, sha: "d".repeat(40), cursor: { historyPage: 2, controls: { "m/one": [3, 1] } }, whole: { "chain.cross": { state: "open", n: 1, of: 4 } }, version: 2 }, { if: ["starting"], version: 1 });
    expect(next).toMatchObject({ status: "auditing", auditJobId: J, version: 2, cursor: { historyPage: 2, controls: { "m/one": [3, 1] } }, whole: { "chain.cross": { state: "open", n: 1, of: 4 } } });
    expect((await s.patchRun(r.id, { auditJobId: null }))!.auditJobId).toBeNull();
  });

  it("writes when a run ended, and forgets it when the run is live again", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    expect((await s.patchRun(r.id, { status: "auditing" }))!.endedAt).toBeNull();
    expect((await s.patchRun(r.id, { status: "ready" }))!.endedAt).toBeGreaterThan(0);
    expect((await s.patchRun(r.id, { status: "fixing" }))!.endedAt).toBeNull();
    expect((await s.patchRun(r.id, { status: "checked", endedAt: 5_000 }))!.endedAt).toBe(5_000);
  });

  it("keeps the ledger by path, writes a row again in place, and pages over more than 1,000", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    const files = Array.from({ length: 2_350 }, (_, i) => file(r.id, `src/${String(i).padStart(4, "0")}.ts`, i % 5 === 0 ? { unread: "too_big", swept: true } : { swept: true }));
    await s.putFiles(r.id, [...files].reverse());
    const back = await s.files(r.id);
    expect(back).toHaveLength(2_350);
    expect(back.map((f) => f.path)).toEqual(files.map((f) => f.path));
    const mark = { need: 1, done: [0], depth: "close" as const, tries: 1, model: "m/one", readers: ["m/one"], unsure: { "auth.role": "again" as const }, owed: [0] };
    const changed = file(r.id, "src/0001.ts", {
      swept: true, heat: 2, lens: { access: mark }, na: { "in.xml": "no_xml" }, imports: ["src/0002.ts"], entries: [{ line: 3, kind: "http", name: "GET /a", guarded: "no" }],
      leads: [{ id: "L1", rule: "sql.raw", cls: "in.sql", line: 4, sure: false, ruling: "safe", why: "bound" }],
    });
    await s.putFiles(r.id, [file(r.id, "src/0001.ts"), changed]);
    expect(await s.files(r.id)).toHaveLength(2_350);
    expect((await s.files(r.id))[1]).toEqual(changed);

    const page = await s.filesPage(r.id, { page: 3, size: 100 });
    expect(page.total).toBe(2_350);
    expect(page.files.map((f) => f.path)).toEqual(files.slice(200, 300).map((f) => f.path));
    const gaps = await s.filesPage(r.id, { page: 1, size: 100, only: "gaps" });
    expect(gaps.total).toBe(470);
    expect(gaps.files.every((f) => f.unread === "too_big")).toBe(true);
    const read = await s.filesPage(r.id, { page: 1, size: 10, only: "read" });
    expect(read.total).toBe(2_350 - 470);
    expect(await s.filesPage(r.id, { page: 99, size: 100 })).toEqual({ files: [], total: 2_350 });
    expect(await s.files(J)).toEqual([]);
  });

  it("numbers findings in the order given, and a finding found again keeps its number, its state and why", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    const first = await s.putFindings(r.id, [finding(5), finding(2, { also: ["src/2.ts:9"] }), finding(5)]);
    expect(first.map((f) => [f.no, f.path])).toEqual([[1, "src/5.ts"], [2, "src/2.ts"]]);
    expect(first[0]).toMatchObject({ status: "open", why: "", closure: null, also: [], runId: r.id, finder: "m/one", by: "model" });
    expect(first[0]).not.toHaveProperty("rule");
    await s.patchFinding(r.id, 1, { status: "dismissed", why: "known", closure: { state: "open", how: "model", sha: "d", why: "still there", at: 9 } });

    const again = await s.putFindings(r.id, [finding(9), finding(5, { title: "Thing five, better said", judge: "m/two" }), finding(2)]);
    expect(again.map((f) => [f.no, f.path])).toEqual([[3, "src/9.ts"], [1, "src/5.ts"], [2, "src/2.ts"]]);
    expect(again[1]).toMatchObject({ status: "dismissed", why: "known", title: "Thing five, better said", judge: "m/two", closure: { state: "open", why: "still there" } });
    expect(again[2]!.also).toEqual(["src/2.ts:9"]);
    expect((await s.findings(r.id)).map((f) => f.no)).toEqual([1, 2, 3]);
    expect(await s.finding(r.id, 3)).toEqual(again[0]);
    expect(await s.finding(r.id, 4)).toBeNull();
    expect(await s.putFindings(r.id, [])).toEqual([]);
  });

  it("does not take a state that a new finding brings along", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    await s.putFindings(r.id, [finding(1)]);
    await s.patchFinding(r.id, 1, { status: "dismissed" });
    const [f] = await s.putFindings(r.id, [{ ...finding(1), status: "open", why: "x" } as NewFinding]);
    expect(f).toMatchObject({ status: "dismissed", why: "" });
  });

  it("patches a finding only from the states it is told, and never its number or its name", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    const [f] = await s.putFindings(r.id, [finding(1)]);
    expect(await s.patchFinding(r.id, 1, { status: "fixing" }, { if: ["still_open"] })).toBeNull();
    expect(await s.patchFinding(r.id, 7, { status: "fixing" })).toBeNull();
    const got = await s.patchFinding(r.id, 1, { status: "fixing", part: 2, no: 40, fp: "0".repeat(32) }, { if: ["open", "still_open"] });
    expect(got).toMatchObject({ no: 1, fp: f!.fp, status: "fixing", part: 2 });
    expect(await s.patchFinding(r.id, 1, {}, { if: ["open"] })).toBeNull();
    expect(await s.patchFinding(r.id, 1, {}, { if: ["fixing"] })).toEqual(got);
  });

  it("gives what the person set aside in this project's runs, the newest run first", async () => {
    const s = make();
    const a = await s.createRun(newRun());
    await s.putFindings(a.id, [finding(1), finding(2), finding(3)]);
    await s.patchFinding(a.id, 1, { status: "dismissed" });
    await s.patchFinding(a.id, 3, { status: "dismissed" });
    await s.patchRun(a.id, { status: "ready" });
    await new Promise((r) => setTimeout(r, 2));
    const b = await s.createRun(newRun());
    await s.putFindings(b.id, [finding(4)]);
    await s.patchFinding(b.id, 1, { status: "dismissed" });
    const other = await s.createRun(newRun(P2));
    await s.putFindings(other.id, [finding(8)]);
    await s.patchFinding(other.id, 1, { status: "dismissed" });
    expect((await s.dismissed(P)).map((f) => [f.runId, f.path])).toEqual([[b.id, "src/4.ts"], [a.id, "src/1.ts"], [a.id, "src/3.ts"]]);
    expect(await s.dismissed(J)).toEqual([]);
  });

  it("drops an old run's files after 30 days and the run after 180, never the live one or the newest three", async () => {
    const s = make();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = await s.createRun(newRun());
      ids.push(r.id);
      await s.putFiles(r.id, [file(r.id, "a.ts")]);
      await s.putFindings(r.id, [finding(i)]);
      if (i < 4) await s.patchRun(r.id, { status: "ready" });
      await new Promise((res) => setTimeout(res, 2));
    }
    const has = async () => ({ runs: (await s.ofProject(P, 10)).map((r) => ids.indexOf(r.id)), files: (await Promise.all(ids.map((id) => s.files(id)))).map((l) => l.length) });
    const now = (await s.run(ids[4]!))!.createdAt;
    await s.prune(P, now + 29 * DAY);
    expect(await has()).toEqual({ runs: [4, 3, 2, 1, 0], files: [1, 1, 1, 1, 1] });
    await s.prune(P, now + 31 * DAY + 60_000);
    expect(await has()).toEqual({ runs: [4, 3, 2, 1, 0], files: [0, 0, 0, 0, 1] });
    await s.prune(P2, now + 400 * DAY);
    expect((await has()).runs).toHaveLength(5);
    await s.prune(P, now + 181 * DAY);
    expect(await has()).toEqual({ runs: [4, 3, 2], files: [0, 0, 0, 0, 1] });
    expect(await s.findings(ids[0]!)).toEqual([]);
    expect(await s.findings(ids[2]!)).toHaveLength(1);
  });

  it("keeps no key that a sentence brought, in a finding, a run or a row", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    await s.putFindings(r.id, [finding(1, { how: `It sends ${FAKE_KEY} along.`, trail: [{ path: "src/a.ts", line: 1, note: `uses ${FAKE_KEY}` }], steps: [`Replace ${FAKE_KEY}`] })]);
    await s.patchFinding(r.id, 1, { why: `because ${FAKE_KEY}` });
    await s.patchRun(r.id, { reason: `stopped at ${FAKE_KEY}`, threat: { does: `a shop with ${FAKE_KEY}`, actors: [], assets: [], entries: [], journeys: [] } });
    await s.putFiles(r.id, [file(r.id, "a.ts", { leads: [{ id: "1", rule: "x", cls: "in.sql", line: 1, sure: false, why: FAKE_KEY }] })]);
    expect(JSON.stringify([await s.findings(r.id), await s.run(r.id), await s.files(r.id)])).not.toContain(FAKE_KEY);
    expect((await s.finding(r.id, 1))!.how).toBe("It sends [secret] along.");
  });

  it("nor a password that only stands out as one where it is given, or half of it at the end of a long text", async () => {
    const s = make();
    const pw = ["Summer", "2026!x"].join("");
    const r = await s.createRun(newRun());
    const db = `postgres://shop:${pw}@db.internal/shop`;
    // The address runs over the most a text may have, so that cut first it would not look like one any more.
    const long = `${"a word ".repeat(100).slice(0, 700 - `postgres://shop:${pw}`.length)}${db} is where it goes`;
    await s.putFindings(r.id, [finding(1, { how: long, evidence: `password = "${pw}"`, steps: [`Take ${db} out`], trail: [{ path: "src/a.ts", line: 1, note: db }] })]);
    await s.patchFinding(r.id, 1, { why: `because ${db}` });
    await s.patchRun(r.id, { reason: db, threat: { does: db, actors: [{ name: "x", may: db }], assets: [db], entries: [{ path: "a.ts", line: 1, kind: "queue", name: db, guarded: "no" }], journeys: [{ name: "x", why: db, paths: [] }] } });
    await s.putFiles(r.id, [file(r.id, "a.ts", { leads: [{ id: "1", rule: "x", cls: "in.sql", line: 1, sure: false, why: db }], entries: [{ line: 1, kind: "http", name: `/hooks/pay?token=${pw}`, guarded: "no" }] })]);
    const kept = JSON.stringify([await s.findings(r.id), await s.run(r.id), await s.files(r.id)]);
    expect(kept).not.toContain(pw);
    expect(kept).not.toContain(pw.slice(0, 8));
    expect(kept).toContain("/hooks/pay");
  });

  it("gives copies: what a caller changes is not what is kept", async () => {
    const s = make();
    const r = await s.createRun(newRun());
    await s.putFiles(r.id, [file(r.id, "a.ts")]);
    (await s.files(r.id))[0]!.imports.push("b.ts");
    (await s.run(r.id))!.gaps.push({ code: "tree_cut", what: "", n: 1 });
    expect((await s.files(r.id))[0]!.imports).toEqual([]);
    expect((await s.run(r.id))!.gaps).toEqual([]);
  });
});

describe("what a finding is cut to", () => {
  it("holds every length of the table, and never a hash of a secret's line", () => {
    const long = "word ".repeat(400);
    const f = cleanFinding(finding(1, {
      cls: "secret.code", spanHash: "abc", title: long, how: long, impact: long, evidence: long, fix: long, must: long, line: 9, lineTo: 3,
      trail: Array.from({ length: 9 }, () => ({ path: "a", line: 1, note: long })), touches: Array.from({ length: 9 }, (_, i) => `f${i}`), steps: Array.from({ length: 9 }, () => long),
      also: Array.from({ length: 300 }, (_, i) => `a.ts:${i}`),
    }));
    for (const [text, max] of [[f.title, 90], [f.how, 700], [f.impact, 400], [f.evidence, 400], [f.fix, 700], [f.must, 200]] as const) expect(text.length).toBeLessThanOrEqual(max);
    expect(f.trail).toHaveLength(6);
    expect(f.trail[0]!.note.length).toBeLessThanOrEqual(160);
    expect(f.touches).toHaveLength(6);
    expect(f.steps).toHaveLength(6);
    expect(f.steps[0]!.length).toBeLessThanOrEqual(300);
    expect(f.also).toHaveLength(100);
    expect(f.spanHash).toBe("");
    expect(f.lineTo).toBe(9);
  });
});

describe("the Supabase store alone", () => {
  it("writes the ledger 500 rows a request, and says which table failed", async () => {
    const sb = safetySupabase();
    const s = new SupabaseSafetyStore(sb as never);
    const r = await s.createRun(newRun());
    await s.putFiles(r.id, Array.from({ length: 1_201 }, (_, i) => file(r.id, `f${i}.ts`)));
    expect(sb.calls.filter((c) => c.op === "upsert").map((c) => c.rows)).toEqual([500, 500, 201]);
    const down = new SupabaseSafetyStore({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: "no table" } }) }) }) }) } as never);
    await expect(down.run(J)).rejects.toThrow(/code_safety_runs: read failed: no table/);
  });
});

describe("the one store of a server", () => {
  it("is memory with no database, the same each time, and a test's own when it gives one", () => {
    setSafetyStoreForTests(null);
    const s = safetyStore();
    expect(s).toBeInstanceOf(MemorySafetyStore);
    expect(safetyStore()).toBe(s);
    const mine = new MemorySafetyStore();
    setSafetyStoreForTests(mine);
    expect(safetyStore()).toBe(mine);
    setSafetyStoreForTests(null);
  });
});

describe("migration 0146", () => {
  const sql = fs.readFileSync(path.join(import.meta.dirname, "../supabase/migrations/0146_code_safety.sql"), "utf8");
  it("lets no client read a table: row rules on, and no policy", () => {
    for (const t of ["code_safety_runs", "code_safety_files", "code_safety_findings"]) expect(sql).toContain(`alter table public.${t} enable row level security;`);
    expect(sql).not.toMatch(/create policy/i);
  });
  it("is safe to run again, and goes with the account by name", () => {
    expect([...sql.matchAll(/^create (?:unique )?(?:table|index)(?! if not exists)/gm)]).toEqual([]);
    const account = fs.readFileSync(path.join(import.meta.dirname, "../src/routes/account/account.ts"), "utf8");
    expect(account).toContain('["code_safety_runs", null]');
  });
});
