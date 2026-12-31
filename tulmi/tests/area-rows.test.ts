/** The bots area's table helper (src/botsBots/rows.ts): what a select asks the database for, and that its memory twin answers the same. */
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
const { MemoryTable, SupabaseTable } = await import("../src/botsBots/rows.js");

interface R { [k: string]: unknown; id: string; user_id: string; role: string; at_ms: number }
const ROWS: R[] = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, user_id: "me", role: i % 2 ? "bot" : "me", at_ms: i * 10 }));

describe("a stretch of rows", () => {
  it("above one number and below another, neither end with it, before the limit counts", async () => {
    const t = new MemoryTable<R>();
    for (const r of ROWS) await t.insert(r);
    const ids = async (o: Parameters<typeof t.select>[1]) => (await t.select({ user_id: "me", role: "me" }, { order: "at_ms", ...o })).map((r) => r.id);
    expect(await ids({ over: { at_ms: 20 } })).toEqual(["r4", "r6", "r8"]);
    expect(await ids({ over: { at_ms: 0 }, under: { at_ms: 80 } })).toEqual(["r2", "r4", "r6"]);
    expect(await ids({ under: { at_ms: 80 }, desc: true, limit: 2 })).toEqual(["r6", "r4"]);
  });

  it("is asked of the database in the same words, and only for the columns wanted", async () => {
    const asked: URL[] = [];
    const sb = createClient("http://db.example", "k", { global: { fetch: async (u: unknown) => { asked.push(new URL(String(u))); return new Response("[]", { headers: { "content-type": "application/json" } }); } } });
    const t = new SupabaseTable<R>(sb as never, "bot_chat_turns");
    await t.select({ user_id: "me", role: "me" }, { order: "at_ms", desc: true, limit: 1000, over: { at_ms: 5 }, under: { at_ms: 90 }, cols: "bot, at_ms, forName:extra->>forName" });
    await t.select({ user_id: "me" });
    const q = asked[0]!.searchParams;
    expect(q.getAll("at_ms").sort()).toEqual(["gt.5", "lt.90"]);
    expect([q.get("select"), q.get("order"), q.get("limit"), q.get("role")]).toEqual(["bot,at_ms,forName:extra->>forName", "at_ms.desc", "1000", "eq.me"]);
    expect(asked[1]!.searchParams.get("select")).toBe("*");
  });
});
