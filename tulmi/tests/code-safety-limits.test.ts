/**
 * WHAT THE DATABASE REFUSES, AND THAT NOTHING OF IT IS EVER SENT (src/code/safety/limits.ts, kept.ts, text.ts):
 *   - every check and every column that may be empty in migration 0146 is in the list the memory store refuses by, word for word;
 *   - whatever a repo or a model says, however long, in whatever script, with half an emoji where a cut fell, both stores take it;
 *   - the size of a jsonb is never said too small. The sizes below are what Postgres 16 answered to pg_column_size.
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

const { LIMITS, MAY_BE_NULL, bytes, refusal } = await import("../src/code/safety/limits.js");
const { cutTo, jsonbBytes, sound, soundAll } = await import("../src/code/safety/text.js");
const { cleanThreat, pathKept } = await import("../src/code/safety/kept.js");
const { MemorySafetyStore, SupabaseSafetyStore } = await import("../src/code/safety/store.js");
const { newFile } = await import("../src/code/safety/ledger.js");
const { doorsIn } = await import("../src/code/safety/sweep/entries.js");
const { safetySupabase } = await import("./code-safety-supabase.js");
type Table = import("../src/code/safety/limits.js").SafetyTable;
type NewFinding = import("../src/code/safety/types.js").NewFinding;
type SafetyStore = import("../src/code/safety/store.js").SafetyStore;

const SQL = fs.readFileSync(path.join(import.meta.dirname, "../supabase/migrations/0146_code_safety.sql"), "utf8");
const SMILE = "\u{1F600}";
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]|\u0000/;

/** The columns of a table as the migration writes them: name, checks, whether it may be empty. */
function table(name: string): Array<{ column: string; check: string | null; empty: boolean }> {
  const body = new RegExp(`create table if not exists public\\.${name} \\(([\\s\\S]*?)\\n\\);`).exec(SQL)![1]!;
  return body.split("\n").flatMap((line) => {
    const m = /^\s{2}([a-z_]+)\s+(?:uuid|text|jsonb|boolean|integer|smallint|timestamptz)\b(.*)$/.exec(line);
    if (!m) return [];
    const at = m[2]!.indexOf("check (");
    return [{ column: m[1]!, check: at < 0 ? null : m[2]!.slice(at + 7, m[2]!.lastIndexOf(")")), empty: !/not null|primary key/.test(m[2]!) }];
  });
}

describe("the list of what the database refuses", () => {
  it.each(Object.keys(LIMITS) as Table[])("says what migration 0146 says of %s, no more and no less", (name) => {
    const cols = table(name);
    expect(cols.length).toBeGreaterThan(10);
    expect(LIMITS[name].flatMap((l) => l.sql ?? []).sort()).toEqual(cols.flatMap((c) => c.check ?? []).sort());
    expect([...MAY_BE_NULL[name]].sort()).toEqual(cols.filter((c) => c.empty).map((c) => c.column).sort());
  });

  it("knows the size of a jsonb, and never says too little", () => {
    expect(jsonbBytes(Array.from({ length: 300 }, (_, i) => i))).toBeGreaterThanOrEqual(3_608);
    const chained = { chained: Array.from({ length: 24 }, () => ({ files: ["src/main/java/com/shop/order/OrderController.java", "b"], how: "whole" })) };
    expect(jsonbBytes(chained)).toBeGreaterThanOrEqual(2_522);
    expect(jsonbBytes(chained)).toBeLessThan(3_000);
    expect(jsonbBytes("\u0926".repeat(1_000))).toBeGreaterThanOrEqual(3_000);
  });

  it("says no to half a sign, to a NUL and to an empty column, wherever they are", () => {
    const row = { path: "a.ts", heat: 0, kind: "source", entries: [] as unknown, size: 1 };
    expect(refusal("code_safety_files", row)).toBeNull();
    expect(refusal("code_safety_files", { ...row, entries: [{ name: SMILE[0] }] })).toMatch(/Unicode/);
    expect(refusal("code_safety_files", { ...row, entries: [{ ["a\u0000"]: 1 }] })).toMatch(/Unicode/);
    expect(refusal("code_safety_files", { ...row, kind: null })).toMatch(/not-null/);
    expect(refusal("code_safety_files", { ...row, size: 1e12 })).toMatch(/out of range/);
    expect(refusal("code_safety_files", { ...row, path: "\u4e00".repeat(1_000) })).toMatch(/index row size/);
  });
});

describe("a text made whole", () => {
  it("loses halves and NULs, keeps every whole sign, and is cut between signs", () => {
    expect(sound(`a${SMILE}b`)).toBe(`a${SMILE}b`);
    expect(sound(`a${SMILE[0]}b\u0000${SMILE[1]}c`)).toBe("abc");
    expect(sound(`${SMILE[0]}${SMILE}${SMILE[1]}`)).toBe(SMILE);
    expect(cutTo(`abc${SMILE}`, 4)).toBe("abc");
    expect(cutTo(`abc${SMILE}`, 5)).toBe(`abc${SMILE}`);
    const same = { a: [1, "x"], b: null };
    expect(soundAll(same)).toBe(same);
    expect(soundAll({ [`k${SMILE[1]}`]: [`v${SMILE[0]}`] })).toEqual({ k: ["v"] });
  });

  it("cuts a door's name between signs too", () => {
    const code = `app.get("/${"x".repeat(158)}${SMILE}tail", (req, res) => res.send("ok"));\nsocket.on("${"y".repeat(79)}${SMILE}", f); // socket.io\n`;
    const { doors } = doorsIn("src/a.ts", "source", code);
    expect(doors.length).toBeGreaterThan(0);
    for (const d of doors) expect(d.name).not.toMatch(LONE);
  });

  it("keeps two long paths apart, and a usual one as it is", () => {
    const long = "\u4e00".repeat(1_000);
    expect(pathKept("src/a.ts")).toBe("src/a.ts");
    expect(pathKept(`${long}a`)).not.toBe(pathKept(`${long}b`));
    expect(pathKept("x".repeat(1_001)).length).toBeLessThanOrEqual(1_000);
    for (const p of [long, SMILE.repeat(700), "x".repeat(5_000)]) expect(refusal("code_safety_files", { path: pathKept(p), heat: 0 })).toBeNull();
  });
});

const HARD = [
  ["emoji", SMILE], ["Hindi", "\u0926\u0941"], ["Chinese", "\u4e00"], ["halves", `${SMILE[0]}a`], ["NULs", "a\u0000"], ["quotes", '"\\'], ["a shifted emoji", `x${SMILE}`],
] as const;
const stores: Array<[string, () => SafetyStore]> = [["memory", () => new MemorySafetyStore()], ["supabase", () => new SupabaseSafetyStore(safetySupabase() as never)]];

describe.each(stores)("nothing that is written is refused (%s)", (_n, make) => {
  it.each(HARD)("%s in every text there is", async (_what, sign) => {
    const s = make();
    // An odd number in front, so that every cut can fall in the middle of a sign.
    for (const lead of ["", "z"]) {
      const t = lead + sign.repeat(3_000);
      const run = await s.createRun({ userId: "u", projectId: `p${lead}`, branch: `b${sign.slice(0, 1)}`, isPublic: false, estimate: { files: 1, chars: 1, calls: 1, minutes: 1, paise: 1 } });
      const kept = (await s.patchRun(run.id, {
        reason: t, fixRound: 21, gaps: [{ code: "too_big", what: t.slice(0, 81), n: 1 }], whole: { deps: { state: "gap" } } as never, cursor: { bigModel: `m${sign.slice(0, 1)}` } as never,
        threat: {
          does: t, actors: Array.from({ length: 20 }, () => ({ name: t, may: t })), assets: Array.from({ length: 20 }, () => t),
          entries: Array.from({ length: 300 }, (_, i) => ({ path: `${i}/${t}`, line: i, kind: "http", name: t, guarded: "no", heat: 2 })) as never,
          journeys: Array.from({ length: 20 }, () => ({ name: t, why: t, paths: Array.from({ length: 20 }, () => t) })),
        },
      }))!;
      expect(kept.threat!.journeys.length + kept.threat!.entries.length).toBeGreaterThan(0);
      expect(JSON.stringify(kept)).not.toMatch(/\\ud[89a-f]|\\u0000/i);
      await s.putFiles(run.id, [{
        ...newFile(run.id, { path: `src/${t}`, type: "blob", sha: "a".repeat(40), size: 9e12 }), swept: true, imports: [t],
        entries: [{ line: 1e12, kind: "http", name: t.slice(0, 160), guarded: "no" }],
        leads: [{ id: "L1", rule: "x.y", cls: "in.sql", line: 1, sure: false, ruling: "safe", why: t }],
      }]);
      expect((await s.files(run.id))).toHaveLength(1);
      const f: NewFinding = {
        fp: "a".repeat(32), cls: "in.sql", severity: "now", confidence: "likely", reach: "anyone", gain: "everything", path: `src/${t}`, line: 1e13, lineTo: 3, blobSha: "b".repeat(40), spanHash: "h",
        title: t, how: t, impact: t, evidence: t, fix: t, must: t, trail: [{ path: t, line: -4, note: t }], touches: [t], by: "model", finder: `m${sign.slice(0, 1)}`, who: "xode", steps: [t], also: [`${t}:12`],
      };
      const [row] = await s.putFindings(run.id, [f]);
      expect(row!.also[0]).toMatch(/:12$/);
      expect(row!.title.length).toBeGreaterThan(0);
      const after = (await s.patchFinding(run.id, row!.no, { why: t, closure: { state: "open", how: "model", sha: "", why: t, at: 1 } }))!;
      expect(JSON.stringify([row, after])).not.toMatch(/\\ud[89a-f]|\\u0000/i);
    }
  });

  it("a NUL or half a sign in the middle of a key does not hide it from the scan", async () => {
    const s = make();
    const run = await s.createRun({ userId: "u", projectId: "p", branch: "main", isPublic: false, estimate: { files: 1, chars: 1, calls: 1, minutes: 1, paise: 1 } });
    const [a, b] = [["sk", "live", "51H8xQ2eZvKYlo2C"].join("_"), "0aBcDeFgHiJkLmNoP"];
    for (const gap of ["\u0000", SMILE[0]!]) expect((await s.patchRun(run.id, { reason: `The key is ${a}${gap}${b} here` }))!.reason).not.toContain(b);
  });

  it("and what no cleaner can put right is refused by both", async () => {
    const s = make();
    const run = await s.createRun({ userId: "u", projectId: "p", branch: "main", isPublic: false, estimate: { files: 1, chars: 1, calls: 1, minutes: 1, paise: 1 } });
    await expect(s.patchRun(run.id, { sha: "abc" })).rejects.toThrow(/check constraint/);
    await expect(s.patchRun(run.id, { cursor: { judged: Array.from({ length: 700 }, (_, i) => i) } as never })).rejects.toThrow(/pg_column_size\(cursor\)/);
    expect((await s.run(run.id))!.cursor).toEqual({});
  });
});

describe("the map of threats", () => {
  it("fits its column in bytes, not in letters: the last doors go first", () => {
    const hindi = "\u0926\u0941\u0915\u093e\u0928 ";
    const t = cleanThreat({
      does: hindi.repeat(90), actors: [], assets: [], journeys: [{ name: "pay", why: hindi, paths: ["src/pay.ts"] }],
      entries: Array.from({ length: 200 }, (_, i) => ({ path: `src/${i}.ts`, line: i, kind: "http" as const, name: hindi.repeat(33), guarded: "no" as const, heat: 0 as const })),
    });
    expect(JSON.stringify(t).length).toBeLessThan(65_536);
    expect(bytes(JSON.stringify(t))).toBeGreaterThan(50_000);
    expect(jsonbBytes(t)).toBeLessThanOrEqual(65_536);
    expect(t.entries.length).toBeLessThan(200);
    expect(t.entries[0]!.path).toBe("src/0.ts");
    expect(t.journeys).toHaveLength(1);
  });
});
