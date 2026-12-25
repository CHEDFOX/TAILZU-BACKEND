/** The edit desk's vocabulary (cinema/edit/ops.ts), the plan read from a person's words (ask.ts), and what is sent to the music studio (studio.ts). */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });

const { needsAi, needsStudio, opsFor, partOf, readArea, readOp, readPlace, tellOp, clockOf } = await import("../src/cinema/edit/ops.js");
const { movedOn, planInput, readPlan } = await import("../src/cinema/edit/ask.js");
const { makeStudio, readStudioState, studioFields } = await import("../src/cinema/edit/studio.js");
import type { OpContext } from "../src/cinema/edit/ops.js";

const ctx = (o: Partial<OpContext> = {}): OpContext => ({ kind: "video", seconds: 30, files: 0, studio: false, ...o });
const op = (raw: unknown, o: Partial<OpContext> = {}) => { const r = readOp(raw, ctx(o)); if ("why" in r) throw new Error(r.why); return r.op; };
const why = (raw: unknown, o: Partial<OpContext> = {}): string => { const r = readOp(raw, ctx(o)); return "why" in r ? r.why : ""; };

describe("one edit, held to shape", () => {
  it("numbers are held to their range, choices to the list, and times to the file", () => {
    expect(op({ do: "speed", amount: 99 })).toEqual({ do: "speed", amount: 4 });
    expect(op({ do: "trim", from: -5, to: 500 })).toEqual({ do: "trim", from: 0, to: 30 });
    expect(op({ do: "look", pick: "Black White" }).pick).toBe("black-white");
    expect(why({ do: "look", pick: "; rm -rf" })).toBe("Say which kind you'd like.");
    expect(op({ do: "text", text: "Hi", color: "red;x", at: "nowhere" })).toEqual({ do: "text", text: "Hi", amount: 0.07 });
  });
  it("a choice is that choice under the name that suits it, and a place however it is written", () => {
    expect(op({ do: "crop", shape: "1:1", at: "bottom right" })).toEqual({ do: "crop", pick: "1:1", at: "bottom-right" });
    expect(op({ do: "expand", ratio: "16:9", text: "more sky" }, { kind: "image" }).pick).toBe("16:9");
    expect(op({ do: "look", look: "black and white" }).pick).toBe("black-white");
    expect(op({ do: "look", pick: "Black & White" }).pick).toBe("black-white");
    expect(op({ do: "mute", from: 3, to: 6 })).toEqual({ do: "volume", amount: 0, from: 3, to: 6 });
    // Words that are drawn or said are never read as a choice.
    expect(why({ do: "fade", text: "out" })).not.toBe("");
    expect(["centre", "Top Center", "right-bottom", "upper left", "nowhere", 3].map(readPlace)).toEqual(["middle", "top", "bottom-right", "top-left", null, null]);
    expect(readArea("top right")).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
  });
  it("only a part of it: the times are kept, and a moment given as where it goes is when it starts", () => {
    expect(op({ do: "speed", amount: 0.5, from: 9, to: 12 })).toEqual({ do: "speed", amount: 0.5, from: 9, to: 12 });
    expect(op({ do: "effect", text: "a splash", at: "3.0" })).toMatchObject({ from: 3 });
    expect(op({ do: "text", text: "Hi", at: "top" }).from).toBeUndefined();
    expect(partOf({ do: "speed", from: 0, to: 30 }, 30)).toBeNull();
    expect(partOf({ do: "speed", from: 9 }, 30)).toEqual({ from: 9, to: 30 });
    expect(tellOp({ do: "speed", amount: 0.5, from: 9, to: 12 })).toBe("0.5x speed 0:09 to 0:12");
  });
  it("times are read as people write them, and an empty box is no time", () => {
    expect(op({ do: "trim", from: "0:03", to: "0:12.5" })).toEqual({ do: "trim", from: 3, to: 12.5 });
    expect(op({ do: "trim", from: "3", to: "" })).toEqual({ do: "trim", from: 3 });
    expect(why({ do: "trim", from: "", to: "" })).toMatch(/which second/);
    expect(op({ do: "volume", amount: 2, from: "", to: "" })).toEqual({ do: "volume", amount: 2 });
  });
  it("what cannot be is refused in words", () => {
    expect(why({ do: "constructor" })).toMatch(/isn't an edit/);
    expect(why({ do: "trim", from: 1 }, { kind: "image" })).toMatch(/isn't for a picture/);
    expect(why({ do: "remove", from: 0, to: 30 })).toMatch(/all of it/);
    expect(why({ do: "trim", from: 20, to: 10 })).toContain("0:30");
    expect(why({ do: "place", file: 1 })).toMatch(/Attach/);
    expect(why({ do: "place", file: 2 }, { files: 1 })).toMatch(/Attach/);
    expect(why({ do: "speed", amount: 1 })).toMatch(/already/);
  });
  it("the song edits need a way inside the song, any change by words needs the song model, and a longer video does not", () => {
    const section = { do: "section", from: 5, to: 20, text: "brass" };
    expect(why(section, { kind: "sound" })).toMatch(/inside/);
    expect(why({ do: "song", text: "no drums" }, { kind: "sound", studio: true })).toMatch(/inside/);
    expect(op({ do: "song", text: "no drums" }, { kind: "sound", studio: true, song: true })).toEqual({ do: "song", text: "no drums" });
    expect(op(section, { kind: "sound", studio: true })).toEqual(section);
    expect(needsStudio({ do: "extend" }, "sound")).toBe(true);
    expect(needsStudio({ do: "extend" }, "video")).toBe(false);
  });
  it("only what a model makes needs AI", () => {
    expect(needsAi({ do: "crop" }, "image")).toBe(false);
    expect(needsAi({ do: "enlarge" }, "image")).toBe(false);
    expect(needsAi({ do: "enlarge" }, "video")).toBe(true);
    expect(needsAi({ do: "music", file: 1 }, "video")).toBe(false);
    expect(needsAi({ do: "music", text: "piano" }, "video")).toBe(true);
  });
  it("a part of the picture by name or by box, held inside it", () => {
    expect(readArea("left")).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(readArea({ x: 0.9, y: 0.9, w: 5, h: 5 })).toEqual({ x: 0.9, y: 0.9, w: 0.1, h: 0.1 });
    expect(readArea({ x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    expect(readArea("constructor")).toBeNull();
  });
  it("each is told in the person's words", () => {
    expect(clockOf(65.25)).toBe("1:05.3");
    expect(tellOp({ do: "remove", from: 2, to: 4 })).toBe("Cut a part out 0:02 to 0:04");
    expect(tellOp({ do: "stems", pick: "music" })).toBe("Took the voice out");
  });
});

describe("the plan from their words", () => {
  const a = { kind: "sound" as const, seconds: 60, files: [], studio: false };
  it("offers only what this file and this server can do", () => {
    const text = planInput({ ...a, words: "louder", name: "Song", width: 0, height: 0, versions: [], head: 1 } as never);
    expect(text).toContain("- trim:");
    expect(text).not.toContain("- section:");
    expect(text).not.toContain("- crop:");
    expect(opsFor("image")).not.toContain("trim");
    expect(text).not.toMatch(/awaaz/i);
    const pic = (words: string) => planInput({ ...a, kind: "image", words, name: "P", width: 9, height: 9, versions: [], head: 1 } as never);
    expect(pic("a little dark and moody")).not.toContain("noir,");
    expect(pic("make it noir")).toContain("one more look: noir");
    expect(planInput({ ...a, words: "awaaz tez karo", name: "Song", width: 0, height: 0, versions: [], head: 1 } as never)).toContain("asks for louder");
    const able = planInput({ ...a, studio: true, song: true, plan: "[Chorus] 0:20", words: "louder chorus", name: "Song", width: 0, height: 0, versions: [], head: 1 } as never);
    expect(able).toContain("- song:");
    expect(able).toContain("[Chorus] 0:20");
    expect(planInput({ ...a, studio: true, words: "x", name: "Song", width: 0, height: 0, versions: [], head: 1 } as never)).not.toContain("- song:");
  });
  it("times are of the file as they see it, moved to where they are once the edits before are done", () => {
    const v = { kind: "video" as const, seconds: 12, files: [], studio: false };
    expect(readPlan({ ops: [{ do: "remove", from: 0, to: 3 }, { do: "remove", from: 9, to: 12 }] }, v)).toMatchObject({ ops: [{ from: 0, to: 3 }, { from: 6, to: 9 }], left: [] });
    expect(readPlan({ ops: [{ do: "trim", from: 3, to: 9 }, { do: "text", text: "Hi", from: 6, to: 9 }] }, v).ops[1]).toMatchObject({ from: 3, to: 6 });
    expect(readPlan({ ops: [{ do: "speed", amount: 0.5, from: 0, to: 3 }, { do: "volume", amount: 0, from: 3, to: 6 }] }, v).ops[1]).toMatchObject({ from: 6, to: 9 });
    expect(movedOn({ do: "volume", amount: 0, from: 0, to: 3 }, [{ do: "reverse" }], 12)).toMatchObject({ from: 9, to: 12 });
    // Nothing is left of the part it was for.
    expect(readPlan({ ops: [{ do: "remove", from: 0, to: 3 }, { do: "volume", amount: 2, from: 1, to: 2 }] }, v).ops).toHaveLength(1);
    expect(movedOn({ do: "clean" }, [{ do: "remove", from: 0, to: 3 }], 12)).toEqual({ do: "clean" });
  });
  it("a part named by what is in it is its whole shot; a time they said is left as they said it", () => {
    const v = { kind: "video" as const, seconds: 12, files: [], studio: false, look: { bytes: Buffer.alloc(0), type: "image/jpeg", times: [1, 4, 7, 10], cuts: [3, 6, 9] } };
    const got = (words: string, o: Record<string, unknown>) => readPlan({ ops: [o] }, { ...v, words }).ops[0];
    expect(got("cut out the part with the whale", { do: "remove", from: 3, to: 5 })).toEqual({ do: "remove", from: 3, to: 6 });
    expect(got("keep only the red house", { do: "trim", from: 5.5, to: 8 })).toEqual({ do: "trim", from: 6, to: 9 });
    expect(got("cut from 3 to 5", { do: "remove", from: 3, to: 5 })).toEqual({ do: "remove", from: 3, to: 5 });
    expect(got("a splash when the whale shows up", { do: "effect", text: "splash", from: 3.4 })).toMatchObject({ from: 3.4 });
    const text = planInput({ ...v, words: "x", name: "Trip", width: 640, height: 360, versions: [], head: 1 } as never);
    expect(text).toContain("- 3.0s to 6.0s: frame 2");
    expect(planInput({ ...v, look: { ...v.look, cuts: [] }, words: "x", name: "Trip", width: 640, height: 360, versions: [], head: 1 } as never)).not.toContain("Its shots");
  });
  it("a new version is never told to sing the lines it already sings", () => {
    const song = { ...a, studio: true, song: true, plan: "[Chorus] 0:20 to 0:32\nHappy birthday Riya, the street is singing" };
    expect(readPlan({ ops: [{ do: "cover", text: "sung in Hindi", lyrics: "Happy birthday Riya, the street is singing!" }] }, song).ops[0]!.lyrics).toBeUndefined();
    expect(readPlan({ ops: [{ do: "cover", text: "sung in Hindi", lyrics: "जन्मदिन मुबारक रिया" }] }, song).ops[0]!.lyrics).toBe("जन्मदिन मुबारक रिया");
  });
  it("keeps the edits that stand, says why the rest do not, and survives nonsense", () => {
    const p = readPlan({ ops: [{ do: "trim", from: 0, to: 10 }, { do: "cover", text: "jazz" }, { do: "nope" }], say: "Trimmed." }, a);
    expect(p.ops).toEqual([{ do: "trim", from: 0, to: 10 }]);
    expect(p.left[0]).toMatch(/inside/);
    for (const bad of [null, "x", [], { ops: "all" }]) expect(readPlan(bad, a).ops).toEqual([]);
  });
});

describe("the music studio", () => {
  const m = { fast: "t", base: "b" };
  it("each task is sent as the studio's own", () => {
    expect(studioFields({ task: "section", style: "brass", from: 10, to: 20 }, m)).toMatchObject({ task_type: "repaint", repainting_start: "10", repainting_end: "20", model: "t" });
    expect(studioFields({ task: "layer", style: "", track: "drums" }, m)).toMatchObject({ task_type: "lego", model: "b" });
    expect(studioFields({ task: "band", style: "rock" }, m)).toMatchObject({ task_type: "complete", model: "b" });
    expect(studioFields({ task: "cover", style: "jazz", close: 0.3 }, m)).toMatchObject({ task_type: "cover", audio_cover_strength: "0.3" });
    expect(studioFields({ task: "song", style: "a birthday song", seconds: 60 }, m)).toMatchObject({ sample_query: "a birthday song", audio_duration: "60" });
    expect(studioFields({ task: "song", style: "lofi", instrumental: true }, m)).toMatchObject({ prompt: "lofi", lyrics: "[Instrumental]" });
  });
  it("its answer is read, whatever comes", () => {
    const of = (status: number, result: unknown) => readStudioState({ data: [{ status, result }] });
    expect(of(0, "")).toEqual({ status: "running" });
    expect(of(1, JSON.stringify([{ file: "/v1/audio?path=x" }]))).toEqual({ status: "done", path: "/v1/audio?path=x" });
    expect(of(1, "{bad")).toEqual({ status: "failed" });
    expect(of(2, "")).toEqual({ status: "failed" });
    expect(readStudioState(null)).toEqual({ status: "failed" });
  });
  it("the key goes to the studio's own address only, whatever file it names", async () => {
    const seen: string[] = [];
    const s = makeStudio({ url: "http://studio.local:8001/", key: "k", ...m, fetch: (async (u: string, init: RequestInit) => {
      seen.push(`${u} ${(init.headers as Record<string, string>).Authorization}`);
      return new Response(new Uint8Array(500));
    }) as never });
    await s.fetch("http://evil.example/v1/audio?path=a");
    expect(seen).toEqual(["http://studio.local:8001/v1/audio?path=a Bearer k"]);
    await expect(s.fetch("/etc/passwd")).rejects.toThrow();
  });
});
