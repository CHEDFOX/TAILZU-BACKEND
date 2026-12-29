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

describe("make_media", () => {
  const kit = async (id: string, o: { talk?: boolean; can?: boolean; make?: (ask: any, target: any, files: readonly string[]) => Promise<{ ref: string; say: string }> } = {}) => {
    const record = newRecord();
    const seen: any[] = [];
    const makes = { can: () => o.can !== false, make: async (_u: string, ask: any, target: any, files: readonly string[]) => { seen.push({ ask, target, files }); return o.make ? o.make(ask, target, files) : { ref: "film:f1", say: "On it." }; } };
    const k = await buildTools({
      bot: { id, name: id, skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] } as never, knowledge: [] },
      userId: "u1", runId: "r1", ports: { makes: () => makes, makeTarget: async (_u: string, sent: any[]) => (sent[0] ? { from: "upload", id: sent[0].id, kind: "image", sent: true, near: true } : null) } as never, meter: new Meter(1000),
      call: (async () => ({ text: "" })) as never, record, media: [{ id: "a", name: "a", mime: "image/png" }, { id: "b", name: "b", mime: "image/png" }], ...(o.talk === false ? {} : { sites: {} as never }),
    });
    return { k, record, seen };
  };
  const call = (a: object) => ({ id: "1", name: "make_media", arguments: JSON.stringify(a) });

  it("is the cinema bot's and Talk's, only where the talk draws it", async () => {
    expect(names((await kit("cinema")).k)).toContain("make_media");
    expect(names((await kit("talk")).k)).toContain("make_media");
    for (const c of [await kit("travel"), await kit("cinema", { talk: false }), await kit("cinema", { can: false })]) expect(names(c.k)).not.toContain("make_media");
  });
  it("starts one thing an answer, with the length and the shape the model read in the ask, and what was sent", async () => {
    const { k, record, seen } = await kit("cinema");
    expect((await k.run(call({ what: "video", words: "a 20 second reel of the sea", seconds: 20, shape: "vertical" }))).ok).toBe(true);
    expect(seen[0]).toMatchObject({ ask: { do: "film", seconds: 20, aspect: "9:16" }, target: null, files: ["a", "b"] });
    expect(record.make).toBe("film:f1");
    expect((await k.run(call({ what: "song", words: "a song" }))).ok).toBe(false);
    const c = await kit("cinema");
    await c.k.run(call({ what: "change", words: "add this logo" }));
    expect(c.seen[0]).toMatchObject({ ask: { do: "change" }, target: { id: "a" }, files: ["b"] });
  });
  it("tells the bot when a question was asked instead, and passes a refusal on in words", async () => {
    const q = await kit("cinema", { make: async () => ({ ref: "ask:shape:a video", say: "Which shape?" }) });
    expect((await q.k.run(call({ what: "video", words: "the sea" }))).content).toContain("Which shape?");
    const no = await kit("cinema", { make: async () => { throw Object.assign(new Error("Used up."), { status: 429 }); } });
    expect(await no.k.run(call({ what: "video", words: "the sea" }))).toEqual({ ok: false, content: "Used up." });
    expect(no.record.make).toBeUndefined();
  });
});
