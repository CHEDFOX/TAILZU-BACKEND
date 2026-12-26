import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Render, RenderJob } from "../src/cinema/scene/ports.js";
import { houseLooks } from "../src/wall/house/index.js";
import { LOOK_STEPS, optionsOf, TOY_COLOURS, toyHex, type Look } from "../src/wall/look.js";
import { callPortraitOf, forgetPortraits, portraitComing, portraitKey, portraitOf, readNames, startPortraits, VIEWER_MAX, type Studio } from "../src/wall/portrait.js";
import { callLoops, loopOf } from "../src/wall/portraitMoves.js";
import { apart, APART_MIN, BACKDROP_NAMES, BACKDROPS, backdropFile, backdropOf, backdropUrl, groundOf } from "../src/wall/backdrops.js";

const look = houseLooks()[0]!;
const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !ok(); i += 1) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true); };

/** A studio with no Blender and no ffmpeg in it: a picture for every frame asked for, and a file where ffmpeg would leave one. */
function fakeStudio(o: { fail?: boolean } = {}): Studio & { jobs: RenderJob[] } {
  const jobs: RenderJob[] = [];
  const render: Render = async (job) => {
    jobs.push(job);
    if (o.fail) return { ok: false, error: "no", ms: 1, log: "" };
    const j = jobOf(job);
    const n = j.bots[0].frames.length + (j.face ? 1 : 0);
    return { ok: true, shots: Array.from({ length: n }, (_, i) => ({ frame: i + 1, bytes: Buffer.from(`p${i}`), mime: "image/png" })), ms: 1, log: "" };
  };
  return { jobs, render, script: "main()", threads: 1, run: async (_c, args) => { await writeFile(args.at(-1)!, "webp"); return { code: 0, stderr: "" }; } };
}
const jobOf = (job: RenderJob) => JSON.parse(JSON.parse(/json\.loads\((.*)\)\n/.exec(job.script)![1]!));

describe("a Wall bot photographed (docs/wall3d.md)", () => {
  let shipped = "", made = "";
  beforeEach(async () => { forgetPortraits(); shipped = await mkdtemp(path.join(tmpdir(), "ship-")); made = await mkdtemp(path.join(tmpdir(), "made-")); });
  afterEach(async () => { forgetPortraits(); await rm(shipped, { recursive: true, force: true }); await rm(made, { recursive: true, force: true }); });

  it("names a look's files by the look alone, and reads them back", () => {
    const k = portraitKey(look);
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(portraitKey({ ...look })).toBe(k);
    expect(portraitKey({ ...look, hat: look.hat === "cap" ? "crown" : "cap" })).not.toBe(k);
    const got = readNames([`${k}.webp`, `${k}-face.webp`, `${"a".repeat(16)}.webp`, `${"b".repeat(16)}-move.webp`, "set-blue.webp", "x.part.webp"]);
    expect([...got]).toEqual([[k, { still: true, move: false }], ["a".repeat(16), { still: false, move: false }], ["b".repeat(16), { still: false, move: true }]]);
  });

  it("with nothing to make them on, shows what is shipped and asks for nothing", async () => {
    const k = portraitKey(look);
    for (const f of [`${k}.webp`, `${k}-face.webp`]) await writeFile(path.join(shipped, f), "x");
    await startPortraits({ shippedDir: shipped, madeDir: made, studio: null, topic: "wall" });
    expect(portraitOf(look, { viewer: "u", move: true })).toEqual({ full: expect.stringContaining(`/faces/wall/${k}.webp`), face: expect.stringContaining(`/faces/wall/${k}-face.webp`) });
    expect(portraitOf(houseLooks()[1], { viewer: "u" })).toBeNull();
  });

  it("makes a missing one when somebody sees it: the still pictures, then its loop only for its own page, telling who asked", async () => {
    const s = fakeStudio(), told: string[][] = [];
    const stop = await startPortraits({ shippedDir: shipped, madeDir: made, studio: async () => s, topic: "wall", publish: (ids) => told.push([...ids]) });
    expect(portraitOf(look)).toBeNull(); // nobody is looking: nothing is queued
    expect(portraitOf(look, { viewer: "ann" })).toBeNull();
    await until(() => !!portraitOf(look));
    expect(portraitOf(look)!.full).toContain("/media/wall3d/");
    expect(portraitOf(look)!.move).toBeUndefined();
    expect(s.jobs).toHaveLength(1);
    portraitOf(look, { viewer: "bo", move: true });
    await until(() => !!portraitOf(look)?.move);
    expect(told).toEqual([["ann"], ["bo"]]);
    const k = portraitKey(look);
    expect((await readdir(made)).sort()).toEqual([`${k}-face.webp`, `${k}-move.webp`, `${k}.webp`].sort());
    expect(jobOf(s.jobs[0]!)).toMatchObject({ nice: 19, face: true, bots: [{ look }] });
    stop();
    expect(portraitOf(houseLooks()[2], { viewer: "ann" })).toBeNull();
    expect(s.jobs).toHaveLength(2);
  });

  it("adds a loop made here to a bot whose still pictures are shipped, and finds both after a restart", async () => {
    const k = portraitKey(look);
    for (const f of [`${k}.webp`, `${k}-face.webp`]) await writeFile(path.join(shipped, f), "x");
    await writeFile(path.join(made, `${k}-move.webp`), "x");
    await startPortraits({ shippedDir: shipped, madeDir: made, studio: null, topic: "wall" });
    expect(portraitOf(look)).toEqual({ full: expect.stringContaining("/faces/wall/"), face: expect.stringContaining("/faces/wall/"), move: expect.stringContaining("/media/wall3d/") });
  });

  it("one person can only have a few waiting, and one that will not come out is not tried again", async () => {
    const s = fakeStudio({ fail: true });
    const stop = await startPortraits({ shippedDir: shipped, madeDir: made, studio: async () => s, topic: "wall" });
    const some = houseLooks().slice(0, 12);
    for (const l of some) portraitOf(l, { viewer: "ann" });
    expect(portraitComing(some[0])).toBe(true);
    expect(portraitComing(some[11])).toBe(false);
    await until(() => s.jobs.length === VIEWER_MAX);
    await new Promise((r) => setTimeout(r, 20));
    portraitOf(some[0], { viewer: "ann" });
    expect(portraitComing(some[0])).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(s.jobs).toHaveLength(VIEWER_MAX);
    stop();
  });

  it("a loop for every signature move: starts and ends at rest, every pose used, a few seconds long", () => {
    for (const move of Object.keys(LOOK_STEPS.move.options)) {
      const { poses, ticks } = loopOf(move);
      expect(ticks[0]).toBe(0);
      expect(ticks.at(-1)).toBe(0);
      expect(new Set(ticks).size, move).toBe(poses.length);
      expect(ticks.length / 12).toBeGreaterThan(4);
      expect(ticks.length / 12).toBeLessThan(12);
    }
  });

  it("goes by the colours the toy is really photographed in", async () => {
    const py = await readFile(path.join(import.meta.dirname, "../../shared/bots/wall3d/bot.py"), "utf8");
    const said = Object.fromEntries([.../COLOURS = dict\(([^)]*)\)/.exec(py)![1]!.matchAll(/(\w+)="(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]));
    expect(TOY_COLOURS).toEqual(said);
    expect(Object.keys(TOY_COLOURS)).toEqual(optionsOf("colour"));
  });

  it("a room for every colour: one that suits it, always the same for the same look, and different ones on the Wall", () => {
    const rooms = new Set<string>();
    for (const colour of optionsOf("colour")) for (const hat of optionsOf("hat")) {
      const l = { ...look, colour, hat } as Look, room = backdropOf(l);
      expect(backdropOf({ ...l })).toBe(room);
      expect(apart(toyHex(l), BACKDROPS[room].ground), `${colour} in ${room}`).toBeGreaterThanOrEqual(APART_MIN);
      expect(groundOf(l)).toMatch(/^#[0-9a-f]{6}$/);
      expect(backdropUrl(room, "square")).toContain(`/faces/backdrops/${room}-square.webp`);
      rooms.add(room);
    }
    expect(rooms.size).toBe(BACKDROP_NAMES.length);
  });

  it("every picture a page can ask for is shipped: the rooms in both shapes, each of Xobe's colours, every house bot", async () => {
    const { CALL_COLOUR_NAMES, CALL_LOOPS, callPictureName } = await import("../src/experience/bots/callXobe.js");
    const faces = path.join(import.meta.dirname, "../faces"), there = async (d: string) => (await readdir(path.join(faces, d))).sort();
    expect(await there("backdrops")).toEqual(BACKDROP_NAMES.flatMap((n) => [backdropFile(n, "tall"), backdropFile(n, "square")]).sort());
    expect(await there("call")).toEqual(CALL_COLOUR_NAMES.flatMap((c) => (["rest", ...CALL_LOOPS] as const).map((w) => callPictureName(c, w))).sort());
    const wall = readNames(await there("wall"));
    for (const l of houseLooks()) expect(wall.get(portraitKey(l))?.still, portraitKey(l)).toBe(true);
  });

  it("does on a call what Xobe does there, in few poses, its pictures made behind everything else and only when asked for", async () => {
    const { CALL_LOOPS } = await import("../src/experience/bots/callXobe.js");
    const { poses, ticks } = callLoops();
    expect(Object.keys(ticks).sort()).toEqual([...CALL_LOOPS, "rest"].sort());
    expect(poses.length).toBeLessThanOrEqual(40);
    expect(new Set(Object.values(ticks).flat()).size).toBe(poses.length);
    const s = fakeStudio(), told: string[][] = [];
    const stop = await startPortraits({ shippedDir: shipped, madeDir: made, studio: async () => s, topic: "wall", publish: (ids) => told.push([...ids]) });
    expect(callPortraitOf(look, "ann")).toBeNull();
    await until(() => !!callPortraitOf(look));
    expect(jobOf(s.jobs[0]!).view).toBeUndefined();        // the still ones first
    expect(jobOf(s.jobs[1]!).view).toBe("call");
    expect(told).toEqual([["ann"]]);
    expect(portraitOf(look)!.move).toBeUndefined();
    const files = await readdir(made);
    for (const w of Object.keys(ticks)) expect(files).toContain(`${portraitKey(look)}-call-${w}.webp`);
    expect(readNames(files).get(portraitKey(look))).toEqual({ still: true, move: false, call: true });
    stop();
  });
});
