/**
 * THE make_picture TOOL (src/bots/tools.ts): the cinema bot's and Talk's way to a picture when the quick road's words did not catch the ask.
 *
 *   only the cinema bot and Talk are given it, and only while the picture engine is there
 *   the words and the photos go to the engine; the picture is recorded for the answer; one an answer
 *   the engine's own refusal comes back as the tool's words, so the bot can tell the person why
 */
import { describe, expect, it } from "vitest";
import { buildTools, newRecord } from "../src/bots/tools.js";
import { Meter } from "../src/bots/meter.js";
import type { PicturePort } from "../src/bots/ports.js";

const kitFor = async (id: string, pictures: PicturePort | null | undefined, photoIds?: string[]) => {
  const record = newRecord();
  const kit = await buildTools({
    bot: { id, name: id, skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] } as never, knowledge: [] },
    userId: "u1", runId: "r1", ports: (pictures === undefined ? {} : { pictures: () => pictures }) as never, meter: new Meter(1000),
    call: (async () => ({ text: "" })) as never, record, ...(photoIds ? { photoIds } : {}),
  });
  return { kit, record };
};
const names = (k: { defs: Array<{ name: string }> }) => k.defs.map((d) => d.name);

describe("who gets make_picture", () => {
  const port: PicturePort = { make: async () => ({ id: "p1", type: "image/png", note: null }) };

  it("the cinema bot and Talk, with the engine there", async () => {
    expect(names((await kitFor("cinema", port)).kit)).toContain("make_picture");
    expect(names((await kitFor("talk", port)).kit)).toContain("make_picture");
  });

  it("no other bot", async () => {
    const { kit } = await kitFor("travel", port);
    expect(names(kit)).not.toContain("make_picture");
    expect((await kit.run({ id: "1", name: "make_picture", arguments: JSON.stringify({ words: "a cat" }) })).ok).toBe(false);
  });

  it("nobody while there is no engine", async () => {
    expect(names((await kitFor("cinema", undefined)).kit)).not.toContain("make_picture");
    expect(names((await kitFor("cinema", null)).kit)).not.toContain("make_picture");
  });
});

describe("making the picture", () => {
  it("passes the words and four photos at most, records the picture, and refuses a second", async () => {
    const seen: Array<{ words: string; photoIds: string[] }> = [];
    const port: PicturePort = { make: async (_u, o) => { seen.push(o); return { id: "p1", type: "image/png", note: "Kept your face." }; } };
    const { kit, record } = await kitFor("cinema", port, ["a", "b", "c", "d", "e"]);
    const call = { id: "1", name: "make_picture", arguments: JSON.stringify({ words: "  a poster of a lighthouse " }) };
    const first = await kit.run(call);
    expect(first.ok).toBe(true);
    expect(first.content).toContain("Note: Kept your face.");
    expect(seen).toEqual([{ words: "a poster of a lighthouse", photoIds: ["a", "b", "c", "d"] }]);
    expect(record.images).toEqual([{ id: "p1", type: "image/png" }]);
    const second = await kit.run(call);
    expect(second).toMatchObject({ ok: false, content: "One picture an answer." });
    expect(seen.length).toBe(1);
    expect(record.images.length).toBe(1);
  });

  it("gives a refusal written for a person back as it is", async () => {
    const port: PicturePort = { make: async () => { throw Object.assign(new Error("Today's pictures are used up."), { status: 429 }); } };
    const { kit, record } = await kitFor("talk", port);
    const r = await kit.run({ id: "1", name: "make_picture", arguments: JSON.stringify({ words: "a dog" }) });
    expect(r).toEqual({ ok: false, content: "Today's pictures are used up." });
    expect(record.images).toEqual([]);
  });

  it("says only that it failed for any other error", async () => {
    const port: PicturePort = { make: async () => { throw new Error("db password wrong"); } };
    const { kit } = await kitFor("talk", port);
    const r = await kit.run({ id: "1", name: "make_picture", arguments: JSON.stringify({ words: "a dog" }) });
    expect(r).toEqual({ ok: false, content: "The picture could not be made just now." });
  });
});
