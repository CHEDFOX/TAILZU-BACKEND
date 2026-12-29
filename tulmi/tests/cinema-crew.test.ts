/**
 * THE CREW'S PARTS, ONE AT A TIME (docs/cinema.md "The crew"), with no model, no network and no ffmpeg:
 *
 *   - the producer's lanes: how much a request is asked, and what the director is told it is writing
 *   - the prep meeting's merge: the crew's read-through sharpens the draft, and may not touch the lines, the people, the places or the count
 *   - the face rule a live run found: ByteDance takes a face only from its own pictures, so the router keeps to it
 *   - the editor's in and out, and the freeze log it is read from
 *   - the sound a live run found arriving only as a stream, and pictures typed by what they really are
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
});

import { editWindow, MAX_DEAD } from "../src/cinema/cut.js";
import { freezeEnds } from "../src/cinema/ffmpeg.js";
import { parseAudioStream } from "../src/cinema/openrouter.js";
import { merge, prep, type Think } from "../src/cinema/plan.js";
import { asksBoard, asksScript, laneBrief, laneFor, laneOf } from "../src/cinema/producer.js";
import { route, showsPeople } from "../src/cinema/route.js";
import { imageType } from "../src/cinema/service.js";
import { bible, card, videoModels } from "./cinema-rig.js";
import type { Script } from "../src/cinema/types.js";

describe("the producer", () => {
  it("lanes a request by its length unless the person says", () => {
    expect(laneFor({ length: 8 })).toBe("clip");
    expect(laneFor({ length: 15 })).toBe("clip");
    expect(laneFor({ length: 16 })).toBe("short");
    expect(laneFor({ length: 45 })).toBe("short");
    expect(laneFor({ length: 46 })).toBe("film");
    expect(laneFor({ length: 8, review: true })).toBe("film");
    expect(laneFor({ length: 90, lane: "clip" })).toBe("clip");
    expect(laneFor({ length: 8, lane: "nonsense" })).toBe("clip");
  });

  it("asks a clip nothing, a short its storyboard, a film both, and a film from before lanes both", () => {
    expect([asksScript("clip"), asksBoard("clip")]).toEqual([false, false]);
    expect([asksScript("short"), asksBoard("short")]).toEqual([false, true]);
    expect([asksScript("film"), asksBoard("film")]).toEqual([true, true]);
    expect(laneOf({})).toBe("film");
  });

  it("tells the director what kind of thing it is writing", () => {
    expect(laneBrief("clip")).toMatch(/one moment, not a story/);
    expect(laneBrief("short")).toMatch(/hook in the first two seconds/);
    expect(laneBrief("film")).toMatch(/beginning, a turn and an end/);
  });
});

describe("the prep meeting", () => {
  const draft = (): Script => ({ bible: bible(), shots: [card(1, { cast: [], place: "street", vo: "Pehli baarish." }), card(2), card(3, { lines: [{ who: "ravi", text: "Lo, garam chai." }] })] });

  it("takes the crew's sharper fields and keeps the lines, the voice-over, the people, the places, the keys and the title", () => {
    const d = draft();
    const read = structuredClone(d);
    read.shots[1]!.lens = 85;
    read.shots[1]!.camera = "a slow push-in at 85mm, the focus racking from the kettle to his face";
    read.shots[2]!.lines = [{ who: "ravi", text: "Changed by the crew." }];
    read.shots[0]!.vo = "Changed too.";
    read.bible.title = "Another Title";
    read.bible.characters[0]!.wardrobe = "a faded indigo cotton kurta, sleeves rolled to the elbow, a red-and-white checked gamcha";
    read.bible.characters[0]!.name = "Someone Else";
    const out = merge(d, { script: read, notes: [] })!;
    expect(out.script.shots[1]!.lens).toBe(85);
    expect(out.script.shots[1]!.camera).toContain("85mm");
    expect(out.script.shots[2]!.lines[0]!.text).toBe("Lo, garam chai.");
    expect(out.script.shots[0]!.vo).toBe("Pehli baarish.");
    expect(out.script.bible.title).toBe("Chai in the Rain");
    expect(out.script.bible.characters[0]!.name).toBe("Ravi");
    expect(out.script.bible.characters[0]!.wardrobe).toContain("gamcha");
  });

  it("refuses a read-through that adds or drops a shot, or moves anyone", () => {
    const d = draft();
    const fewer = structuredClone(d);
    fewer.shots.pop();
    expect(merge(d, { script: fewer, notes: [] })).toBeNull();
    const moved = structuredClone(d);
    moved.shots[1]!.cast = ["meera"];
    expect(merge(d, { script: moved, notes: [] })).toBeNull();
    const elsewhere = structuredClone(d);
    elsewhere.shots[1]!.place = "street";
    expect(merge(d, { script: elsewhere, notes: [] })).toBeNull();
  });

  it("is one strong call in the crew's role, and an answer it cannot use leaves nothing to merge", async () => {
    const asked: string[] = [];
    const think: Think = async (q) => { asked.push(`${q.role}:${q.tier}`); return { json: { nothing: true }, text: "" }; };
    expect(await prep(think, draft(), { length: 12, lane: "clip" })).toBeNull();
    expect(asked).toEqual(["cinema_prep:strong"]);
  });
});

describe("the face rule (a live run: ByteDance refused a Gemini still of a man)", () => {
  const models = videoModels();
  const live = (frameBy?: string | null) => route({ card: card(2, { size: "medium", seconds: 5 }), style: "live", aspect: "16:9", tier: "premium", models, ...(frameBy !== undefined ? { frameBy } : {}) });

  it("keeps a shot with people away from a maker that did not draw its frame", () => {
    expect(live("google/gemini-nano-banana-2.1").some((c) => c.model.id.startsWith("bytedance/"))).toBe(false);
    expect(live(null).some((c) => c.model.id.startsWith("bytedance/"))).toBe(false);
  });

  it("lets it film a frame its own picture model drew, and asks nothing while only planning", () => {
    expect(live("bytedance-seed/seedream-5-5").some((c) => c.model.id.startsWith("bytedance/"))).toBe(true);
    expect(live().some((c) => c.model.id.startsWith("bytedance/"))).toBe(true);
  });

  it("does not apply where there is nobody a maker could take for a real person", () => {
    const empty = route({ card: card(1, { cast: [], crowd: false }), style: "live", aspect: "16:9", tier: "premium", models, frameBy: "google/gemini-nano-banana-2.1" });
    expect(empty.some((c) => c.model.id.startsWith("bytedance/"))).toBe(true);
    expect(showsPeople({ cast: ["ravi"], crowd: false }, "animated")).toBe(false);
    expect(showsPeople({ cast: [], crowd: true }, "live")).toBe(true);
  });
});

describe("the editor's in and out", () => {
  const base = { seconds: 6, head: 0, tail: 0, want: 5, holdIn: false, holdOut: false, spoken: false, floor: 2 };

  it("cuts in once the shot is alive and out once it is done", () => {
    expect(editWindow({ ...base, head: 0.8, tail: 0.6, want: 6 })).toEqual({ from: 0.8, to: 5.4 });
  });

  it("takes the handle off the head first, then the tail", () => {
    expect(editWindow({ ...base })).toEqual({ from: 0.5, to: 5.5 });
    expect(editWindow({ ...base, head: 0.3 })).toEqual({ from: 0.5, to: 5.5 });
  });

  it("never cuts more than a broken take's worth of freeze", () => {
    expect(editWindow({ ...base, head: 4, want: 6 }).from).toBe(MAX_DEAD);
  });

  it("keeps the frame a join hangs on: the head of a continuing shot, the tail before one", () => {
    expect(editWindow({ ...base, head: 0.8, tail: 0.8, holdIn: true, holdOut: true, want: 6 })).toEqual({ from: 0, to: 6 });
    expect(editWindow({ ...base, holdOut: true })).toEqual({ from: 0.5, to: 6 });
  });

  it("takes only a breath off a spoken shot", () => {
    expect(editWindow({ ...base, head: 1, spoken: true, want: 6 }).from).toBe(0.3);
  });

  it("gives back what it took when the voice-over needs the seconds", () => {
    expect(editWindow({ ...base, head: 1, tail: 1, want: 6, floor: 5.5 })).toEqual({ from: 0.5, to: 6 });
  });

  it("reads the frozen ends from ffmpeg's freezedetect log", () => {
    const log = [
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 0",
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 0.62",
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 0.62",
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 2.1",
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 2.6",
      "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 5.25",
    ].join("\n");
    expect(freezeEnds(log, 6)).toEqual({ head: 0.62, tail: 0.75 });
    expect(freezeEnds("", 6)).toEqual({ head: 0, tail: 0 });
    // A take frozen from start to end is all head: there is nothing alive to keep, and the eye fails it.
    expect(freezeEnds("lavfi.freezedetect.freeze_start: 0", 4)).toEqual({ head: 4, tail: 0 });
  });
});

describe("what a live run found at the provider", () => {
  it("reads sound that arrives as a stream: the pieces in order, the cost from the last event", () => {
    const a = Buffer.from("ID3 first half ").toString("base64");
    const b = Buffer.from("second half").toString("base64");
    const sse = [
      ": OPENROUTER PROCESSING",
      `data: ${JSON.stringify({ choices: [{ delta: { content: "<instrumental>" } }] })}`,
      `data: ${JSON.stringify({ choices: [{ delta: { audio: { data: a } } }] })}`,
      "data: {not json",
      `data: ${JSON.stringify({ choices: [{ delta: { audio: { data: b } } }] })}`,
      `data: ${JSON.stringify({ choices: [], usage: { cost: 0.04 } })}`,
      "data: [DONE]",
    ].join("\n");
    const out = parseAudioStream(sse)!;
    expect(out.bytes.toString()).toBe("ID3 first half second half");
    expect(out.usd).toBe(0.04);
    expect(parseAudioStream("data: [DONE]")).toBeNull();
  });

  it("types a picture by its bytes, because the image models answer in JPEG as often as PNG", () => {
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageType(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]))).toBe("image/webp");
    expect(imageType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
  });
});
