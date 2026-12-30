import { describe, expect, it } from "vitest";
import { EASES, follow, mixValues, timeline } from "../stage3d/motion.js";
import { BLOCK, BLOCK_CELLS, SLOPE, noise, noise3, noiseBlock, piecesBlock } from "../stage3d/noise.js";
import { LEVELS, createGovernor, type Governor } from "../stage3d/quality.js";

// The parts of the 3D kit that are only numbers: what a scroll plays, how quality follows the device, and the noise everything is made from.

describe("timeline: what a scroll plays", () => {
  const at = timeline([
    { at: 1, open: 0, camera: [0, 0, 10] },
    { at: 0, open: 0, camera: [10, 0, 0], tint: "#000000", title: "one" },
    { at: 0.5, open: 1, title: "two", ease: "linear", tint: "#ffffff" },
  ]);

  it("follows each name through only the frames that mention it, in the order of their time", () => {
    expect(at(0)).toMatchObject({ open: 0, camera: [10, 0, 0] });
    expect(at(0.25).open).toBeCloseTo(0.5);
    expect(at(0.5)).toMatchObject({ open: 1, camera: [5, 0, 5] });
    expect(at(1)).toMatchObject({ open: 0, camera: [0, 0, 10] });
  });

  it("mixes numbers, lists and colours, and lets a word change when its moment comes", () => {
    expect(at(0.25)).toMatchObject({ tint: "#808080", title: "one" });
    expect(at(0.5)).toMatchObject({ tint: "#ffffff", title: "two" });
    expect(mixValues("#f00", "#00ff00", 0.5)).toBe("#808000");
    expect(mixValues([1, 2], [3, 6], 0.5)).toEqual([2, 4]);
  });

  it("holds its ends beyond them, and every ease runs from 0 to 1 without turning back", () => {
    expect(at(-1)).toEqual(at(0));
    expect(at(2)).toEqual(at(1));
    for (const [name, ease] of Object.entries(EASES)) {
      expect([ease(0), ease(1)], name).toEqual([0, 1]);
      for (let k = 0; k < 1; k += 0.05) expect(ease(k + 0.05), name).toBeGreaterThanOrEqual(ease(k));
    }
  });

  it("follow() goes as far in one long frame as in two short ones", () => {
    const one = follow(10, 1 / 30);
    const half = follow(10, 1 / 60);
    expect(1 - (1 - half) ** 2).toBeCloseTo(one, 10);
  });
});

describe("the governor: which quality a device can hold", () => {
  /** A device where a level takes this many ms a frame; plays `seconds` and returns the levels it went through. */
  const play = (g: Governor, ms: (level: number) => number, seconds: number): number[] => {
    const went = [g.level];
    for (let t = 0; t < seconds * 1000; ) {
      const f = ms(g.level);
      t += f;
      if (g.frame(f)) went.push(g.level);
    }
    return went;
  };
  const last = LEVELS.length - 1;

  it("stays at the best where that is smooth", () => {
    expect(play(createGovernor(0), () => 16.7, 60)).toEqual([0]);
  });

  it("steps down only as far as it has to, and does not pump: a step up that fails is not tried again", () => {
    const g = createGovernor(0);
    const went = play(g, (l) => [60, 45, 30, 17, 12, 8][l]!, 120);
    expect(g.level).toBe(3);
    expect(went.filter((l) => l === 2).length).toBeLessThanOrEqual(2);
    expect(went.length).toBeLessThanOrEqual(6);
  });

  it("falls fast where a frame takes a tenth of a second", () => {
    const g = createGovernor(0);
    let frames = 0;
    while (g.level < last && frames < 100) {
      g.frame(400);
      frames += 1;
    }
    expect(frames).toBeLessThanOrEqual(9);
  });

  it("goes back up when a busy moment is over", () => {
    const g = createGovernor(1);
    play(g, () => 40, 1.2);
    expect(g.level).toBeGreaterThan(1);
    play(g, () => 16.7, 90);
    expect(g.level).toBe(0);
  });

  it("knows a screen that is held to 30 frames a second from a slow one: drawing less does not help there, so it does not", () => {
    const g = createGovernor(1);
    play(g, () => 33.3, 60);
    expect(g.level).toBe(1);
  });

  it("does not take a pause for a slow frame", () => {
    const g = createGovernor(0);
    for (let i = 0; i < 50; i++) g.frame(5000);
    expect(g.level).toBe(0);
  });

  it("never costs more at a lower level", () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const a = LEVELS[i - 1]!, b = LEVELS[i]!;
      expect(b.pixels).toBeLessThan(a.pixels);
      expect(b.samples).toBeLessThanOrEqual(a.samples);
      expect(b.shadowMap).toBeLessThanOrEqual(a.shadowMap);
      expect(b.blurStep).toBeGreaterThan(a.blurStep);
      expect(b.contactEvery).toBeGreaterThanOrEqual(a.contactEvery);
    }
  });
});

describe("noise", () => {
  it("is the same every time, stays about -1..1, and has no holes or jumps", () => {
    expect(noise(1.3, 2.7, 0.4)).toBe(noise(1.3, 2.7, 0.4));
    let most = 0, jump = 0;
    for (let x = -4; x < 4; x += 0.01) {
      most = Math.max(most, Math.abs(noise(x, x * 0.7, 3)));
      jump = Math.max(jump, Math.abs(noise(x, x * 0.7, 3) - noise(x + 0.01, (x + 0.01) * 0.7, 3)));
    }
    expect(most).toBeGreaterThan(0.4);
    expect(most).toBeLessThan(1.1);
    expect(jump).toBeLessThan(0.05);
  });

  it("knows its own slope, which is what tilts the light on a surface", () => {
    const e = 1e-4;
    for (const [x, y, z] of [[0.3, 1.7, 2.2], [5.51, -3.2, 0.9], [-1.1, 0.01, 7.4]] as const) {
      const n = [...noise3(x, y, z)];
      expect(n[1]).toBeCloseTo((noise(x + e, y, z) - noise(x - e, y, z)) / (2 * e), 4);
      expect(n[2]).toBeCloseTo((noise(x, y + e, z) - noise(x, y - e, z)) / (2 * e), 4);
      expect(n[3]).toBeCloseTo((noise(x, y, z + e) - noise(x, y, z - e)) / (2 * e), 4);
    }
  });

  it("the block repeats without an edge, and its slopes fit the bytes they are kept in", () => {
    for (const v of [0.2, 3.9, 6.5]) expect(noise3(v, 1.5, 2.5, BLOCK_CELLS)[0]).toBeCloseTo(noise3(v + BLOCK_CELLS, 1.5, 2.5, BLOCK_CELLS)[0]!, 10);
    const b = noiseBlock();
    expect(b.length).toBe(BLOCK ** 3 * 4);
    let clipped = 0;
    for (let i = 0; i < b.length; i++) if (b[i] === 0 || b[i] === 255) clipped += 1;
    expect(clipped / b.length).toBeLessThan(0.001);
    expect(SLOPE).toBeGreaterThan(2);
  });

  it("the pieces' block has a near point everywhere and borders that go to nothing", () => {
    const b = piecesBlock();
    let far = 0, border = 255;
    for (let i = 0; i < b.length; i += 4) {
      far = Math.max(far, b[i]!);
      border = Math.min(border, b[i + 1]!);
    }
    expect(far).toBeLessThan(255);
    expect(border).toBe(0);
  });
});
