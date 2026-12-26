/** The edit desk's free tools, on real files with a real ffmpeg: what comes out has the size, length and pixels it should. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { append, clipEdit, openVideo, patch, stretch } from "../src/cinema/edit/clips.js";
import type { EditOp } from "../src/cinema/edit/ops.js";
import { canvas, cropBox, cutBy, forModel, layBack, marked, openPicture, padTo, pixelEdit, readCutout, seeThrough } from "../src/cinema/edit/pixels.js";
import { keep, lay, lengthen, openSound, seal, soundEdit, splice, underVideo } from "../src/cinema/edit/sounds.js";
import type { Work } from "../src/cinema/edit/types.js";

// Real ffmpeg, many times a test: seconds of work, more when the machine is busy.
vi.setConfig({ testTimeout: 60_000 });
const have = spawnSync("ffmpeg", ["-version"]).status === 0;
let dir = "";
const gen = (name: string, args: string[]): Buffer => {
  const p = join(dir, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, p]);
  return readFileSync(p);
};
/** One pixel, as r, g, b, a. */
function px(w: { bytes: Buffer }, x: number, y: number, ext = "png", at = 0): number[] {
  const p = join(dir, `px.${ext}`);
  writeFileSync(p, w.bytes);
  const out = execFileSync("ffmpeg", ["-loglevel", "error", "-ss", String(at), "-i", p, "-frames:v", "1", "-vf", `format=rgba,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]);
  return [...out.subarray(0, 4)];
}
/** How loud from..to is, in dB. */
function db(w: { bytes: Buffer }, from: number, len: number, ext = "flac"): number {
  const p = join(dir, `db.${ext}`);
  writeFileSync(p, w.bytes);
  const r = spawnSync("ffmpeg", ["-ss", String(from), "-t", String(len), "-i", p, "-af", "volumedetect", "-f", "null", "-"]);
  return Number(/mean_volume: (-?[\d.]+)/.exec(r.stderr.toString())?.[1] ?? -99);
}
const near = (a: number[], b: number[], by = 12): void => a.slice(0, b.length).forEach((v, i) => expect(Math.abs(v - b[i]!), `${a} is not ${b}`).toBeLessThanOrEqual(by));

let pic: Work, clip: Work, tone: Work;
beforeAll(async () => {
  if (!have) return;
  dir = mkdtempSync(join(tmpdir(), "edit-test-"));
  // Left half red, right half blue.
  pic = await openPicture(gen("p.png", ["-f", "lavfi", "-i", "color=red:s=200x240", "-f", "lavfi", "-i", "color=blue:s=200x240", "-filter_complex", "hstack", "-frames:v", "1"]), "image/png");
  // Three seconds: red, green, blue, a second each, with a tone.
  const c = gen("c.mp4", ["-f", "lavfi", "-i", "color=red:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "color=0x00ff00:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "color=blue:s=320x240:r=24:d=1", "-f", "lavfi", "-i", "sine=440:d=3", "-filter_complex", "[0][1][2]concat=n=3[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  clip = await openVideo({ bytes: c, type: "video/mp4" }, true);
  tone = await openSound({ bytes: gen("t.mp3", ["-f", "lavfi", "-i", "sine=440:d=4"]), type: "audio/mpeg" });
}, 60_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!have)("the picture tools", () => {
  const edit = (op: EditOp, file?: { bytes: Buffer; type: string }) => pixelEdit(op, pic, file);

  it("crops to a shape on the side asked for, turns, flips and enlarges", async () => {
    expect(cropBox(400, 240, "1:1", "right")).toEqual({ x: 160, y: 0, w: 240, h: 240 });
    const c = await edit({ do: "crop", pick: "1:1", at: "left" });
    expect([c.width, c.height]).toEqual([240, 240]);
    near(px(c, 100, 100), [255, 0, 0]);
    const area = await edit({ do: "crop", area: { x: 0.5, y: 0, w: 0.5, h: 0.5 } });
    expect([area.width, area.height]).toEqual([200, 120]);
    near(px(area, 5, 5), [0, 0, 255]);
    const t = await edit({ do: "rotate", amount: 90 });
    expect([t.width, t.height]).toEqual([240, 400]);
    near(px(t, 100, 20), [255, 0, 0]);
    near(px(await edit({ do: "flip", pick: "across" }), 20, 20), [0, 0, 255]);
    const big = await edit({ do: "enlarge", amount: 2 });
    expect([big.width, big.height]).toEqual([800, 480]);
    // Straightened by a little: smaller, with no empty corner.
    const s = await edit({ do: "rotate", amount: 5 });
    expect(s.width).toBeLessThan(400);
    near(px(s, 1, 1), [255, 0, 0]);
    near(px(s, s.width - 2, s.height - 2), [0, 0, 255]);
  });

  it("adjusts and changes the look, every look there is", async () => {
    const d = await edit({ do: "adjust", brightness: -0.5, contrast: 0.1, saturation: -1, warmth: 0.2, sharpness: 0.3, blur: 0.1 });
    const [r, g, b] = px(d, 100, 100);
    expect(r).toBeLessThan(120);
    expect(Math.abs(r! - g!)).toBeLessThan(60);
    expect(b).toBeLessThan(120);
    const { LOOKS } = await import("../src/cinema/edit/ops.js");
    for (const pick of LOOKS) expect((await edit({ do: "look", pick })).width, pick).toBe(400);
    const bw = px(await edit({ do: "look", pick: "black-white" }), 100, 100);
    expect(Math.abs(bw[0]! - bw[2]!)).toBeLessThan(6);
  });

  it("draws words, whatever is in them, and lays a picture on top", async () => {
    const t = await edit({ do: "text", text: "Diwali {\\b0} 50% off: 'now'\nनमस्ते", at: "middle", amount: 0.2, color: "#ffffff" });
    expect(t.bytes.equals(pic.bytes)).toBe(false);
    near(px(t, 3, 3), [255, 0, 0]);
    const logo = gen("l.png", ["-f", "lavfi", "-i", "color=white:s=50x50", "-frames:v", "1"]);
    const p = await edit({ do: "place", file: 1, at: "top-left", amount: 0.25 }, { bytes: logo, type: "image/png" });
    near(px(p, 50, 50), [255, 255, 255]);
    near(px(p, 300, 200), [0, 0, 255]);
  });

  it("puts a model's picture back only inside the area, and extends without touching the original", async () => {
    const pad = canvas(400, 240, "1:1");
    expect(pad).toEqual({ width: 400, height: 400, x: 0, y: 80 });
    const padded = await padTo(pic.bytes, 400, 240, pad);
    near(px({ bytes: padded }, 100, 200), [255, 0, 0]);
    const green = { bytes: gen("g.png", ["-f", "lavfi", "-i", "color=0x00ff00:s=512x512", "-frames:v", "1"]), type: "image/png" };
    const area = await layBack(pic, green, pad, { area: { x: 0, y: 0, w: 0.4, h: 1 } });
    near(px(area, 40, 100), [0, 255, 0]);
    expect(px(area, 170, 100)).toEqual(px(pic, 170, 100));
    expect(px(area, 390, 100)).toEqual(px(pic, 390, 100));
    const ext = await layBack(pic, green, pad, { keepCanvas: true });
    expect([ext.width, ext.height]).toEqual([400, 400]);
    near(px(ext, 100, 20), [0, 255, 0]);
    near(px(ext, 100, 200), [255, 0, 0], 2);
    const all = await layBack(pic, green, pad);
    expect([all.width, all.height]).toEqual([400, 240]);
    near(px(all, 100, 100), [0, 255, 0]);
    expect((await marked(pic.bytes, 400, 240, { x: 0.5, y: 0, w: 0.5, h: 1 }, pad)).length).toBeGreaterThan(100);
    expect((await forModel(pic.bytes)).type).toBe("image/jpeg");
  });

  it("cuts out with the original's own pixels, and keeps a cut-out see-through through later edits", async () => {
    const half = { bytes: gen("h.png", ["-f", "lavfi", "-i", "color=red:s=200x240,format=rgba", "-f", "lavfi", "-i", "color=black@0:s=200x240,format=rgba", "-filter_complex", "hstack", "-frames:v", "1"]), type: "image/png" };
    const r = await readCutout(pic, half);
    expect(r.clear).toBeGreaterThan(0.45);
    expect(r.off).toBeLessThan(5);
    const c = await cutBy(pic, half, true);
    expect(await seeThrough(c.bytes)).toBe(true);
    expect(px(c, 300, 100)[3]).toBeLessThan(5);
    for (const op of [{ do: "adjust", brightness: 0.1 }, { do: "text", text: "Hi", at: "top" }, { do: "crop", pick: "1:1", at: "right" }] as EditOp[]) {
      const e = await pixelEdit(op, c);
      expect(px(e, e.width - 20, 200)[3], op.do).toBeLessThan(5);
    }
  });

  it("refuses what is not a picture", async () => {
    await expect(openPicture(Buffer.from("not a picture at all"), "image/png")).rejects.toThrow("could not be opened");
  });
});

describe.skipIf(!have)("the sound tools", () => {
  const len = async (op: EditOp, file?: { bytes: Buffer; type: string }): Promise<number> => (await soundEdit(op, tone, file)).seconds;

  it("cuts, joins and changes the time to the length it should be", async () => {
    expect(tone.seconds).toBeCloseTo(4, 0);
    expect(await len({ do: "trim", from: 1, to: 2.5 })).toBeCloseTo(1.5, 1);
    expect(await len({ do: "remove", from: 1, to: 2 })).toBeCloseTo(tone.seconds - 1, 1);
    expect(await len({ do: "speed", amount: 4 })).toBeCloseTo(tone.seconds / 4, 1);
    expect(await len({ do: "speed", amount: 0.4 })).toBeCloseTo(tone.seconds / 0.4, 0);
    expect(await len({ do: "pitch", amount: 3 })).toBeCloseTo(tone.seconds, 1);
    expect(await len({ do: "join", file: 1 }, tone)).toBeCloseTo(tone.seconds * 2, 0);
    expect((await keep(tone, [[0, 1], [3, 4]])).seconds).toBeCloseTo(2, 1);
    expect((await lengthen(tone, 9)).seconds).toBeCloseTo(9, 1);
    expect((await seal(tone)).type).toBe("audio/mpeg");
  });

  it("changes what is heard, where it was asked", async () => {
    const q = await soundEdit({ do: "volume", amount: 0, from: 1, to: 2 }, tone);
    expect(db(q, 1.2, 0.6)).toBeLessThan(-80);
    expect(db(q, 2.5, 0.6)).toBeCloseTo(db(tone, 2.5, 0.6), 0);
    const { TONES, SPACES } = await import("../src/cinema/edit/ops.js");
    for (const pick of TONES) await soundEdit({ do: "tone", pick }, tone);
    for (const pick of SPACES) await soundEdit({ do: "space", pick, amount: 0.5 }, tone);
    for (const op of [{ do: "loud" }, { do: "clean" }, { do: "reverse" }, { do: "fade", pick: "both", amount: 1 }] as EditOp[]) expect((await soundEdit(op, tone)).seconds).toBeCloseTo(tone.seconds, 0);
  });

  it("lays a sound over another, and puts a stretch made again in its place only", async () => {
    const quiet = await lengthen(await keep(tone, [[0, 0.5]]), 4);
    const laid = await lay(quiet, tone, { from: 2, volume: 1 });
    expect(laid.seconds).toBeCloseTo(4, 1);
    expect(db(laid, 1, 0.8)).toBeLessThan(-80);
    expect(db(laid, 2.5, 1)).toBeGreaterThan(-40);
    const loop = await lay(quiet, await keep(tone, [[0, 0.7]]), { from: 0, volume: 0.5, loop: true, duck: true });
    expect(db(loop, 2, 0.5)).toBeGreaterThan(-50);
    const silent = await soundEdit({ do: "volume", amount: 0 }, tone);
    const s = await splice(tone, silent, 1, 2);
    expect(db(s, 1.2, 0.6)).toBeLessThan(-80);
    expect(db(s, 0.1, 0.7)).toBeCloseTo(db(tone, 0.1, 0.7), 0);
    expect(db(s, 2.3, 0.7)).toBeCloseTo(db(tone, 2.3, 0.7), 0);
  });
});

describe.skipIf(!have)("the video tools", () => {
  const RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255];
  const edit = (op: EditOp, file?: { bytes: Buffer; type: string }) => clipEdit(op, clip, file);

  it("trims, cuts out, speeds up, turns round and fades, picture and sound together", async () => {
    const t = await edit({ do: "trim", from: 1, to: 2 });
    expect(t.seconds).toBeCloseTo(1, 1);
    near(px(t, 50, 50, "mp4"), GREEN, 20);
    const r = await edit({ do: "remove", from: 1, to: 2 });
    expect(r.seconds).toBeCloseTo(2, 1);
    near(px(r, 50, 50, "mp4", 1.4), BLUE, 20);
    expect((await edit({ do: "speed", amount: 2 })).seconds).toBeCloseTo(1.5, 1);
    const b = await edit({ do: "reverse" });
    expect(b.seconds).toBeCloseTo(3, 0);
    near(px(b, 50, 50, "mp4", 0.2), BLUE, 20);
    near(px(b, 50, 50, "mp4", 2.6), RED, 20);
    const f = await edit({ do: "fade", pick: "both", amount: 0.5 });
    expect(px(f, 50, 50, "mp4")[0]).toBeLessThan(40);
  }, 60_000);

  it("joins a video of another shape, one of them silent", async () => {
    const other = gen("o.mp4", ["-f", "lavfi", "-i", "color=white:s=200x400:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p"]);
    const j = await append(clip, { bytes: other, type: "video/mp4" });
    expect(j.seconds).toBeCloseTo(4, 0);
    expect([j.width, j.height]).toEqual([320, 240]);
    near(px(j, 160, 120, "mp4", 3.5), [255, 255, 255], 20);
    near(px(j, 4, 120, "mp4", 3.5), [0, 0, 0], 20);
  }, 60_000);

  it("puts a changed stretch back at the right time, in this video's size, with its own sound", async () => {
    const s = await stretch(clip, 1, 2);
    expect(s.seconds).toBeCloseTo(1, 1);
    const white = gen("w.mp4", ["-f", "lavfi", "-i", "color=white:s=640x360:r=30:d=1.1", "-c:v", "libx264", "-pix_fmt", "yuv420p"]);
    const p = await patch(clip, { bytes: white, type: "video/mp4" }, 1, 2);
    expect(p.seconds).toBeCloseTo(3, 0);
    near(px(p, 50, 50, "mp4", 0.5), RED, 20);
    near(px(p, 50, 50, "mp4", 1.5), [255, 255, 255], 20);
    near(px(p, 50, 50, "mp4", 2.5), BLUE, 20);
    expect(db(p, 0.5, 2, "mp4")).toBeGreaterThan(-40);
  }, 60_000);

  it("works on the frames and on the sound under them", async () => {
    const t = await pixelEdit({ do: "crop", pick: "9:16" }, clip);
    expect(t.width % 2).toBe(0);
    expect(t.height).toBe(240);
    const w = await pixelEdit({ do: "text", text: "Hello", at: "middle", amount: 0.3, from: 1, to: 2 }, clip);
    near(px(w, 2, 2, "mp4", 0.5), RED, 20);
    const mute = await underVideo(clip, null);
    expect(db(mute, 0, 2, "mp4")).toBe(-99);
    expect(db(await underVideo(mute, tone), 0.5, 2, "mp4")).toBeGreaterThan(-40);
    expect((await underVideo(mute, tone)).seconds).toBeCloseTo(3, 0);
  }, 60_000);

  it("a dark picture made darker, with more contrast or noir, keeps what is in it", async () => {
    const dark = await openPicture(gen("dark.png", ["-f", "lavfi", "-i", "color=0x202830:s=100x100", "-f", "lavfi", "-i", "color=0x405060:s=100x100", "-filter_complex", "hstack", "-frames:v", "1"]), "image/png");
    let w = await pixelEdit({ do: "adjust", brightness: -0.2, contrast: 0.25 }, dark);
    const [a, b] = [px(w, 50, 50), px(w, 150, 50)];
    expect(b[1]!).toBeLessThan(0x50); expect(a[1]!).toBeGreaterThan(15); expect(b[1]! - a[1]!).toBeGreaterThan(20);
    w = await pixelEdit({ do: "look", pick: "noir" }, w);
    expect(px(w, 120, 50)[1]! - px(w, 80, 50)[1]!).toBeGreaterThan(12);
    const light = await pixelEdit({ do: "adjust", brightness: 0.3 }, dark);
    expect(px(light, 50, 50)[1]!).toBeGreaterThan(0x28 + 8);
  });
  it("only a part of a clip or a sound is changed when a part is named", async () => {
    const slow = await clipEdit({ do: "speed", amount: 0.5, from: 1, to: 2 }, clip);
    expect(slow.seconds).toBeCloseTo(4, 0);
    near(px(slow, 9, 9, "mp4", 0.5), [254, 0, 0], 25); near(px(slow, 9, 9, "mp4", 2.6), [0, 255, 0], 25); near(px(slow, 9, 9, "mp4", 3.5), [0, 0, 254], 25);
    const grey = await pixelEdit({ do: "look", pick: "black-white", from: 1, to: 2 }, clip);
    expect(grey.seconds).toBeCloseTo(3, 0);
    const [r, g, b] = px(grey, 9, 9, "mp4", 1.5) as [number, number, number];
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(12);
    near(px(grey, 9, 9, "mp4", 0.5), [254, 0, 0], 25); near(px(grey, 9, 9, "mp4", 2.5), [0, 0, 254], 25);
    const low = await soundEdit({ do: "tone", pick: "phone", from: 2 }, tone);
    expect(low.seconds).toBeCloseTo(4, 1);
    expect(db(low, 0.5, 1)).toBeCloseTo(db(tone, 0.5, 1), 0);
    expect(Math.abs(db(low, 2.5, 1) - db(tone, 2.5, 1))).toBeGreaterThan(0.5);
    expect((await soundEdit({ do: "speed", amount: 2, from: 0, to: 2 }, tone)).seconds).toBeCloseTo(3, 0);
  }, 120_000);
});
