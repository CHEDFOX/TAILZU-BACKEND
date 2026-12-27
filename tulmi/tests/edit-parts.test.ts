/** Editing by hand, the parts: a shape drawn with a finger, a part moved, edits switched off, what the editor shows (docs/edit.md "By hand"). */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { movedOn, readFound, readPlan } from "../src/cinema/edit/ask.js";
import { clipEdit, openVideo } from "../src/cinema/edit/clips.js";
import { whereIs } from "../src/cinema/edit/made.js";
import { boxOf, MAX_POINTS, readOp, readShape, type EditOp } from "../src/cinema/edit/ops.js";
import { maskOf, onlyThere, openPicture, pixelEdit, whatChanged } from "../src/cinema/edit/pixels.js";
import { openSound, orderOf, soundEdit } from "../src/cinema/edit/sounds.js";
import { nearest, onThePick, readPick, readStack, timesIn, typedFor } from "../src/cinema/edit/stack.js";
import { namesFrom, partsOf, peaksOf, studyOf } from "../src/cinema/edit/study.js";
import type { EditVersion, Work } from "../src/cinema/edit/types.js";
import { partAsked } from "../src/routes/bots/cinema.js";

vi.setConfig({ testTimeout: 60_000 });
const have = spawnSync("ffmpeg", ["-version"]).status === 0;
let dir = "";
const gen = (name: string, args: string[]): Buffer => { const p = join(dir, name); execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, p]); return readFileSync(p); };
function px(w: { bytes: Buffer }, x: number, y: number, ext = "png", at = 0): number[] {
  const p = join(dir, `px.${ext}`);
  writeFileSync(p, w.bytes);
  return [...execFileSync("ffmpeg", ["-loglevel", "error", ...(at ? ["-ss", String(at)] : []), "-i", p, "-frames:v", "1", "-vf", `format=rgba,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]).subarray(0, 4)];
}
const near = (a: number[], b: number[], by = 14): void => b.forEach((v, i) => expect(Math.abs(a[i]! - v), `${a} is not ${b}`).toBeLessThanOrEqual(by));
const IMG = { kind: "image" as const, seconds: 0, files: 1, studio: false };
const VID = { kind: "video" as const, seconds: 10, files: 0, studio: false };
const op = (raw: unknown, c = IMG as typeof IMG | typeof VID): EditOp => { const r = readOp(raw, c); if ("why" in r) throw new Error(r.why); return r.op; };

describe("what is marked by hand", () => {
  it("a drawn shape is held inside the picture, thinned, and has a box; a line is no shape", () => {
    const round = Array.from({ length: 400 }, (_, i) => [0.5 + 0.7 * Math.cos(i / 63.6), 0.5 + 0.2 * Math.sin(i / 63.6)]);
    const s = readShape(round)!;
    expect(s.length).toBeLessThanOrEqual(MAX_POINTS);
    expect(boxOf(s)).toMatchObject({ x: 0, w: 1 });
    expect(readShape([[0.1, 0.1], [0.5, 0.5], [0.9, 0.9]])).toBeNull();
    expect(readShape([[0.1, "x"], [0.5, 0.5], [0.9, 0.1]])).toBeNull();
    const o = op({ do: "adjust", brightness: 0.3, shape: [[0.1, 0.1], [0.4, 0.1], [0.4, 0.6]] });
    expect(o.area).toEqual({ x: 0.1, y: 0.1, w: 0.3, h: 0.5 });
    expect(op({ do: "text", text: "Hi", spot: { x: 1.4, y: 0.25 } }).spot).toEqual({ x: 1, y: 0.25 });
    expect(op({ do: "flip", pick: "across", area: { x: 0, y: 0, w: 0.5, h: 0.5 } }).area).toBeUndefined();
  });

  it("what they say goes to the part they marked, whatever the reader answered", () => {
    const pick = readPick({ from: 2, to: 5, area: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } }, 10)!;
    const p = readPlan({ ops: [{ do: "remove" }, { do: "look", pick: "black-white" }] }, { ...VID, files: [], pick });
    expect(p.left).toEqual([]);
    expect(p.ops[0]).toMatchObject({ do: "remove", from: 2, to: 5 });
    const one = readPlan({ ops: [{ do: "change", text: "make the hat red", from: 0, to: 9 }] }, { ...VID, files: [], pick }).ops[0]!;
    expect(one).toMatchObject({ from: 2, to: 5, area: { x: 0.5, y: 0.5 } });
    // A reader's own guess at a place in a moving frame is not used.
    expect(readPlan({ ops: [{ do: "change", text: "red hat", area: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }] }, { ...VID, files: [] }).ops[0]!.area).toBeUndefined();
    // Said of the chorus, brass is for the chorus: not all through the song.
    expect(onThePick({ do: "layer", pick: "brass", text: "bold" }, { from: 14, to: 24 }, true)).toEqual({ do: "section", from: 14, to: 24, text: "add brass: bold" });
    expect(onThePick({ do: "song", text: "bigger" }, { from: 14, to: 24 }, true)).toMatchObject({ do: "section", from: 14, text: "bigger" });
    expect(onThePick({ do: "layer", pick: "brass" }, { from: 14, to: 24 }, false).do).toBe("section");
    expect(onThePick({ do: "layer", pick: "brass" }, null, true).do).toBe("layer");
    expect(onThePick({ do: "text", text: "Hi" }, { area: { x: 0.2, y: 0.2, w: 0.2, h: 0.4 } }, false).spot!.y).toBeCloseTo(0.4);
    expect(whereIs({ x: 0.7, y: 0, w: 0.2, h: 0.2 })).toBe("in the upper right of the frame");
    expect(readPick({ from: 5, to: 5 }, 10)).toBeNull();
  });

  it("typed words are what they were said to be for", () => {
    expect(typedFor({ as: "words", area: { x: 0.2, y: 0.2, w: 0.2, h: 0.2 } }, "SALE")).toMatchObject({ do: "text", text: "SALE" });
    expect(typedFor({ as: "retype", was: "OPEN", area: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 } }, "SHUT")!.text).toContain('"OPEN" with "SHUT"');
    expect(typedFor({ as: "lyrics", from: 3, to: 9 }, "la la")).toEqual({ do: "section", lyrics: "la la", from: 3, to: 9 });
    expect(typedFor({ from: 3, to: 9 }, "louder")).toBeNull();
    expect(readFound({ words: [{ text: "A", box: [10, 10, 5, 20] }, { text: "OK", box: [100, 100, 300, 200] }] }, 1000, 1000)).toEqual([{ text: "OK", area: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } }]);
  });
});

describe("edits switched off", () => {
  const v = (n: number, o: Partial<EditVersion>): EditVersion => ({ n, parent: n - 1, key: `k${n}`, type: "video/mp4", seconds: 10, width: 1, height: 1, what: "", words: "", at: 0, ...o });
  it("the list asked for is one of the version's own, in its order", () => {
    const now = { base: 1, on: [2, -3, 4] };
    expect(readStack([2, 3, 4], now)).toEqual({ base: 1, on: [2, 3, 4] });
    expect(readStack([-2, 4], now)).toEqual({ base: 1, on: [-2, 4] });
    for (const bad of [[4, 2], [2, 2], [9], "x", [2, 3, 4, 5]]) expect(readStack(bad, now)).toBeNull();
  });
  it("starts from the version made already that is nearest", () => {
    const all = [v(1, {}), v(2, { stack: { base: 1, on: [2] } }), v(3, { stack: { base: 1, on: [2, 3] } }), v(4, { stack: { base: 1, on: [2, 3, 4] } })];
    expect(nearest(all, 1, [2, 4])).toMatchObject({ from: { n: 2 }, left: [4] });
    expect(nearest(all, 1, [3, 4])).toMatchObject({ from: { n: 1 }, left: [3, 4] });
    expect(nearest(all, 7, [])).toBeNull();
  });
  it("an edit's times go with the moments they were for", () => {
    const cut: EditOp = { do: "remove", from: 2, to: 4 }, late: EditOp = { do: "volume", pick: "mute", from: 5, to: 6 };
    // Without the cut, what was at 5 is at 7.
    expect(timesIn(late, [cut], [], 10)).toMatchObject({ from: 7, to: 8 });
    const slow: EditOp = { do: "speed", amount: 0.5, from: 0, to: 2 };
    expect(timesIn({ ...late, from: 1, to: 3 }, [slow], [], 10)!.to).toBeCloseTo(1.5, 1);
    const moved: EditOp = { do: "move", from: 6, to: 8, amount: 1 };
    const back = timesIn({ ...late, from: 1, to: 3 }, [moved], [], 10)!;
    expect([back.from, back.to].map((t) => Math.round(t! * 10) / 10)).toEqual([6, 8]);
    expect(movedOn({ ...late, from: 6, to: 8 }, [moved], 10)).toMatchObject({ from: 1, to: 3 });
    expect(movedOn({ ...late, from: 2, to: 3 }, [moved], 10)).toMatchObject({ from: 4, to: 5 });
    expect(movedOn({ ...late, from: 2, to: 3 }, [{ do: "move", from: 0, to: 1, amount: 5 }], 10)).toMatchObject({ from: 1, to: 2 });
  });
  it("a part moved is put in front of the moment it is dropped at", () => {
    expect(orderOf({ do: "move", from: 6, to: 8, amount: 1 }, 10)).toEqual([[0, 1], [6, 8], [1, 6], [8, 10]]);
    expect(orderOf({ do: "move", from: 1, to: 3, amount: 10 }, 10)).toEqual([[0, 1], [3, 10], [1, 3], [10, 10]]);
    expect(orderOf({ do: "repeat", from: 1, to: 3 }, 10)).toEqual([[0, 3], [1, 10]]);
    expect(readOp({ do: "move", from: 2, to: 4, amount: 3 }, VID)).toHaveProperty("why");
  });
});

describe("what the editor shows", () => {
  it("a song's parts are named when the model named them, and found by ear when it did not", () => {
    expect(namesFrom("[Verse 1]\n0:00 to 0:20\nla\n[Chorus] 0:20 to 0:40", 40)).toEqual([]);
    expect(namesFrom("[Verse 1] 0:00\nla\n[Chorus] 0:20 to 0:40\n[outro] 0:40", 55)).toEqual([{ name: "Verse", from: 0, to: 20 }, { name: "Chorus", from: 20, to: 40 }, { name: "Outro", from: 40, to: 55 }]);
    const rate = 8000, x = new Float32Array(rate * 40);
    // Low and soft, then high and loud, then as it was.
    for (let i = 0; i < x.length; i++) { const t = i / rate, loud = t >= 15 && t < 27; x[i] = loud ? 0.6 * Math.sin(6.283 * 900 * t) + 0.3 * Math.sin(6.283 * 2500 * t) : 0.15 * Math.sin(6.283 * 200 * t); }
    const cuts = partsOf(x);
    expect(cuts).toHaveLength(2);
    expect(Math.abs(cuts[0]! - 15)).toBeLessThanOrEqual(1);
    expect(Math.abs(cuts[1]! - 27)).toBeLessThanOrEqual(1);
    expect(partsOf(new Float32Array(rate * 40))).toEqual([]);
    expect(peaksOf(x, 40).slice(16, 26)).toBe("z".repeat(10));
  });
  it("one part of a file is sent when a part is asked for", () => {
    expect(partAsked("bytes=0-1", 100)).toEqual({ from: 0, to: 1 });
    expect(partAsked("bytes=90-", 100)).toEqual({ from: 90, to: 99 });
    expect(partAsked("bytes=-10", 100)).toEqual({ from: 90, to: 99 });
    expect(partAsked("bytes=10-900", 100)).toEqual({ from: 10, to: 99 });
    expect(partAsked("bytes=100-", 100)).toBe("none");
    for (const all of [undefined, "", "bytes=-", "bytes=0-1,5-6", "items=0-1"]) expect(partAsked(all, 100)).toBeNull();
  });
});

describe.skipIf(!have)("the tools on a part", () => {
  let pic: Work, clip: Work, tone: Work;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "edit-parts-"));
    pic = await openPicture(gen("p.png", ["-f", "lavfi", "-i", "color=0x804020:s=400x240", "-frames:v", "1"]), "image/png");
    clip = await openVideo({ bytes: gen("c.mp4", ["-f", "lavfi", "-i", "color=red:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "color=0x00ff00:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "color=blue:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "sine=440:d=3", "-filter_complex", "[0][1][2]concat=n=3[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]), type: "video/mp4" }, true);
    tone = await openSound({ bytes: gen("t.mp3", ["-f", "lavfi", "-i", "sine=440:d=4"]), type: "audio/mpeg" });
  }, 60_000);
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it("a mask is white inside the shape and nowhere else", () => {
    const m = maskOf({ area: { x: 0, y: 0, w: 1, h: 1 }, shape: [[0, 0], [1, 0], [0, 1]] }, 100, 100), at = (x: number, y: number): number => m[m.length - 100 * 100 + y * 100 + x]!;
    expect([at(10, 10), at(80, 10), at(90, 90), at(10, 95)]).toEqual([255, 255, 0, 0]);
  });

  it("colour changes only where it was drawn, on a picture and for a while on a video", async () => {
    const tri: [number, number][] = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]];
    const w = await pixelEdit(op({ do: "look", pick: "black-white", shape: tri }), pic);
    const [r, g, b] = px(w, 60, 120);
    expect(Math.abs(r! - g!) + Math.abs(g! - b!)).toBeLessThan(8);
    near(px(w, 340, 120), px(pic, 340, 120), 1);
    const v = await pixelEdit(op({ do: "look", pick: "black-white", area: { x: 0, y: 0, w: 0.4, h: 1 }, from: 1, to: 2 }, VID), clip);
    expect(v.seconds).toBeCloseTo(3, 0);
    near(px(v, 280, 120, "mp4", 1.5), [0, 255, 0], 30);
    const mid = px(v, 40, 120, "mp4", 1.5);
    expect(Math.abs(mid[0]! - mid[1]!)).toBeLessThan(12);
    near(px(v, 40, 120, "mp4", 0.5), [255, 0, 0], 30);
  });

  it("words and a logo go where they were dropped, and never off the picture", async () => {
    const logo = { bytes: gen("l.png", ["-f", "lavfi", "-i", "color=0x00ff00:s=100x100", "-frames:v", "1"]), type: "image/png" };
    const w = await pixelEdit(op({ do: "place", file: 1, amount: 0.2, spot: { x: 0.25, y: 0.75 } }), pic, logo);
    near(px(w, 100, 180), [0, 255, 0]);
    near(px(w, 200, 60), px(pic, 200, 60), 1);
    near(px(await pixelEdit(op({ do: "place", file: 1, amount: 0.2, spot: { x: 1, y: 1 } }), pic, logo), 390, 230), [0, 255, 0]);
    const t = await pixelEdit(op({ do: "text", text: "████", color: "#ffffff", amount: 0.3, spot: { x: 0.5, y: 0.25 } }), pic);
    expect(px(t, 200, 60)[0]).toBeGreaterThan(200);
    near(px(t, 200, 200), px(pic, 200, 200), 1);
  });

  it("a made picture or clip shows only in the part, and an edit's change can be laid on another version", async () => {
    const green: Work = { ...pic, bytes: gen("g.png", ["-f", "lavfi", "-i", "color=0x00ff00:s=400x240", "-frames:v", "1"]) };
    const some = await onlyThere(pic, green, { area: { x: 0, y: 0, w: 0.3, h: 1 }, shape: [[0, 0], [0.3, 0], [0.3, 1], [0, 1]] });
    near(px(some, 40, 120), [0, 255, 0]);
    near(px(some, 200, 120), px(pic, 200, 120), 1);
    const other = await pixelEdit(op({ do: "look", pick: "black-white" }), pic);
    const both = await whatChanged(pic, some, other);
    near(px(both, 40, 120), [0, 255, 0]);
    near(px(both, 300, 120), px(other, 300, 120), 2);
  });

  it("a part of a video or a sound is moved and repeated", async () => {
    const m = await clipEdit({ do: "move", from: 2, to: 3, amount: 0 }, clip);
    expect(m.seconds).toBeCloseTo(3, 0);
    near(px(m, 100, 100, "mp4", 0.4), [0, 0, 255], 30);
    near(px(m, 100, 100, "mp4", 1.4), [255, 0, 0], 30);
    expect((await clipEdit({ do: "repeat", from: 0, to: 1 }, clip)).seconds).toBeCloseTo(4, 0);
    expect((await soundEdit({ do: "repeat", from: 1, to: 2 }, tone)).seconds).toBeCloseTo(5, 0);
    expect((await soundEdit({ do: "move", from: 1, to: 2, amount: 4 }, tone)).seconds).toBeCloseTo(4, 0);
  });

  it("a video's strip, shots and wave are worked out", async () => {
    const { study, strip } = await studyOf("video", clip);
    expect(study).toMatchObject({ parts: [], strip: { n: 12, cols: 6 } });
    expect(study.cuts.map(Math.round)).toEqual([1, 2]);
    expect(study.peaks).toHaveLength(240);
    const p = { bytes: strip! };
    near(px(p, 20, 100, "jpg"), [255, 0, 0], 30);
    near(px(p, 267 * 5 + 100, 300, "jpg"), [0, 0, 255], 30);
    const s = await studyOf("sound", tone);
    expect(s.study.parts).toEqual([{ name: "", from: 0, to: tone.seconds }]);
  });
});
