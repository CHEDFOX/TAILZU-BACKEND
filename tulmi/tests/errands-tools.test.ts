/**
 * A BOT'S OWN TOOLS WITH NOBODY WATCHING (src/bots/tools.ts, src/errands): what a step may be given, and that each change is written down
 * before it happens and says how it came out.
 */
import { describe, expect, it } from "vitest";
import { buildTools, newRecord } from "../src/bots/tools.js";
import { Meter } from "../src/bots/meter.js";
import type { Does, Went } from "../src/connectors/background.js";

const blueprint = { tables: [{ key: "spends", name: "Spends", fields: [{ key: "what", name: "What", type: "text" }] }], connections: [] };

async function kitFor(does: Does | null, make: () => Promise<{ id: string; type: string; note: null }> = async () => ({ id: "p1", type: "image/png", note: null })) {
  const seen: string[] = [];
  const kit = await buildTools({
    bot: { id: "talk", name: "Talk", skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] }, knowledge: [], blueprint } as never,
    userId: "u1", runId: "r1", meter: new Meter(1000), record: newRecord(), call: (async () => ({ text: "" })) as never,
    ports: { pictures: () => ({ make: async () => { seen.push("made"); return make(); } }), made: { made: {}, bot: async () => null } } as never,
    ...(does ? { background: { does, said: "", outside: false, later: false, goodForMs: 1, begin: async () => { seen.push("begin"); }, went: (how: Went) => { seen.push(how); } } } : {}),
  });
  return { kit, seen, names: kit.defs.map((d) => d.name) };
}
const picture = { id: "1", name: "make_picture", arguments: JSON.stringify({ words: "a cat" }) };

describe("a step's own tools", () => {
  it("a look only reads", async () => {
    const { kit, names, seen } = await kitFor("look");
    expect(names).toEqual(["rows_list"]);
    expect((await kit.run(picture)).ok).toBe(false);
    expect(seen).toEqual([]);
  });

  it("rows are taken away only when that was asked for, and a bot is never changed", async () => {
    expect((await kitFor("change")).names).toEqual(expect.arrayContaining(["rows_add", "rows_update", "make_picture"]));
    expect((await kitFor("change")).names).not.toContain("rows_delete");
    expect((await kitFor("remove")).names).toContain("rows_delete");
    expect((await kitFor("remove")).names).not.toContain("bot_change");
    expect((await kitFor(null)).names).toEqual(expect.arrayContaining(["rows_delete", "bot_change"]));
  });

  it("a change is written down first, then says how it came out", async () => {
    const ok = await kitFor("change");
    await ok.kit.run(picture);
    expect(ok.seen).toEqual(["begin", "made", "through"]);
    const no = await kitFor("change");
    expect((await no.kit.run({ id: "2", name: "rows_add", arguments: "{\"table\":\"spends\",\"row\":{}}" })).ok).toBe(false);
    expect(no.seen).toEqual(["begin", "refused"]);
    const read = await kitFor("change");
    await read.kit.run({ id: "3", name: "rows_list", arguments: "{\"table\":\"spends\"}" });
    expect(read.seen).toEqual([]);
  });
});
