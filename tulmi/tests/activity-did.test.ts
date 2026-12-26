/**
 * WHAT ASK DID, WRITTEN DOWN IN THE TABLE THAT IS THERE (src/shell/events.ts noteDid; migration 0040): the table takes two kinds of row and refuses any other, so a run on
 * the computer goes in as one of them and comes out as itself, and none of the three is ever taken for another.
 */
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const rows: Row[] = [];
/** As much of the table as the store uses, with what its migration checks. */
const db = vi.hoisted(() => ({ from: null as unknown as () => unknown }));
vi.mock("../src/auth/supabase.js", async (orig) => ({ ...(await orig<object>()), supabase: () => db }));
process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
const { eventStore, forgetDid, noteDid } = await import("../src/shell/events.js");

const CHECK = readFileSync(new URL("../supabase/migrations/0040_bots_app_events.sql", import.meta.url), "utf8");
const KINDS = [...(/check \(kind in \(([^)]*)\)\)/.exec(CHECK)?.[1] ?? "").matchAll(/'(\w+)'/g)].map((m) => m[1]);
const most = (column: string): number => Number(new RegExp(`${column}\\s+text[^\\n]*?(?:and|<=) (\\d+)\\)`).exec(CHECK)?.[1]);

beforeEach(() => {
  rows.length = 0;
  const like = (v: unknown, p: string) => String(v).startsWith(p.replace(/%$/, ""));
  const query = (gone = false): Row => {
    const tests: Array<(r: Row) => boolean> = [];
    let max = Infinity;
    const got = () => {
      const data = rows.filter((r) => tests.every((t) => t(r))).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, max);
      if (gone) rows.splice(0, rows.length, ...rows.filter((r) => !data.includes(r)));
      return { data, error: null };
    };
    const q: Row = {
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; }, gte: (k: string, v: string) => { tests.push((r) => String(r[k]) >= v); return q; }, lt: (k: string, v: string) => { tests.push((r) => String(r[k]) < v); return q; },
      like: (k: string, p: string) => { tests.push((r) => like(r[k], p)); return q; }, not: (k: string, _: string, p: string) => { tests.push((r) => !like(r[k], p)); return q; },
      order: () => q, limit: (n: number) => { max = n; return q; }, returns: async () => got(), maybeSingle: async () => ({ data: got().data[0] ?? null, error: null }), then: (ok: (v: unknown) => unknown) => Promise.resolve(got()).then(ok),
    };
    return q;
  };
  db.from = () => ({
    select: () => query(), delete: () => query(true),
    insert: (r: Row) => ({ select: () => ({ single: async () => {
      if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(`${r.title} ${r.payee} `)) return { data: null, error: { message: "unsupported Unicode escape sequence" } };
      if (!KINDS.includes(r.kind as string) || String(r.payee).length > most("payee") || String(r.title).length > most("title") || String(r.bot).length > most("bot")) return { data: null, error: { message: "violates check constraint" } };
      const row = { id: `00000000-0000-4000-8000-00000000000${rows.length}`, ...r };
      rows.push(row);
      return { data: row, error: null };
    } }) }),
  });
});

it("a run goes in as a kind the table knows, its words cut to what fits, and comes out as what it was", async () => {
  expect([KINDS, most("payee"), most("title")]).toEqual([["ask", "paid"], 120, 200]);
  await noteDid("u", { said: `sort ${"x".repeat(300)}`, result: `Sorted ${"y".repeat(300)}`, acted: true }, { now: 1000 });
  await noteDid("u", { said: "what is on my screen", result: "A report.", acted: false }, { now: 2000 });
  await eventStore().add("u", { kind: "ask", bot: "plan", title: "remind me", paise: 1, amountPaise: 0, payee: "" }, 3000);
  await eventStore().add("u", { kind: "paid", bot: "tailzu", title: "Rent", paise: 0, amountPaise: 5, payee: "Ravi" }, 4000);
  // Nothing was said, or nothing came of it: there is nothing to write.
  await noteDid("u", { said: "  ", result: "Done.", acted: true }); await noteDid("u", { said: "open it", result: "", acted: true });
  const list = async (kind?: "ask" | "paid" | "did") => (await eventStore().list("u", 0, 10, kind)).map((e) => [e.kind, e.bot, e.title.slice(0, 9), e.payee, e.result?.slice(0, 9), e.acted]);
  const did = [["did", "tailzu", "what is o", "", "", false], ["did", "tailzu", "sort xxxx", "", "Sorted yy", true]];
  expect(await list("did")).toEqual(did);
  expect(await list("ask")).toEqual([["ask", "plan", "remind me", "", undefined, undefined]]);
  expect(await list("paid")).toEqual([["paid", "tailzu", "Rent", "Ravi", undefined, undefined]]);
  expect((await list()).map((x) => x[0])).toEqual(["paid", "ask", "did", "did"]);
  expect(await eventStore().get("u", rows[0]!.id as string)).toMatchObject({ kind: "did", acted: true });
});

it("one that is cut through an emoji is kept all the same: the table takes no half of one", async () => {
  await noteDid("u", { said: `${"a".repeat(199)}🎉`, result: `${"b".repeat(119)}🎉`, acted: true }, { now: 1000 });
  expect(rows.map((r) => [String(r.title).length, String(r.payee).length])).toEqual([[199, 119]]);
});

it("goes when what X0 keeps of them is forgotten: theirs, all of it, and never a receipt or somebody else's", async () => {
  await noteDid("u", { said: "sort my downloads", result: "Sorted.", acted: true }, { now: 1000 });
  await noteDid("u", { said: "what is on my screen", result: "A report.", acted: false }, { now: 2000 });
  await noteDid("u2", { said: "open spotify", result: "It's open.", acted: true }, { now: 2000 });
  await eventStore().add("u", { kind: "paid", bot: "tailzu", title: "Rent", paise: 0, amountPaise: 5, payee: "Ravi" }, 3000);
  await forgetDid("u");
  expect(rows.map((r) => [r.user_id, r.kind, r.title])).toEqual([["u2", "ask", "open spotify"], ["u", "paid", "Rent"]]);
});
