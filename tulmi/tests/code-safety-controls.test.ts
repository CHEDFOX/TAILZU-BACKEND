/**
 * THE PLANTED FILES OF /safety (code/safety/controls.ts): one flaw each, well inside, that nothing in the file gives away and that no mask takes out.
 */
import { describe, expect, it } from "vitest";
import { classesOf, CLASSES } from "../src/code/safety/classes.js";
import { CONTROLS, controlsFor, seeded } from "../src/code/safety/controls.js";
import { kindOf } from "../src/code/safety/ledger.js";
import { forReader } from "../src/code/safety/mask.js";
import { isAside, placeOf } from "../src/code/safety/place.js";
import { stillSecret } from "../src/code/safety/ask.js";
import { LENSES } from "../src/code/safety/types.js";
import { languageOf } from "../src/code/project/lang.js";
import { ALL_KNOWN } from "./code-safety-packs.js";

describe("the planted files", () => {
  it("are fifteen, three for each lens, each of a class that lens asks about in such a file", () => {
    expect(CONTROLS).toHaveLength(15);
    expect(new Set(CONTROLS.map((c) => c.path)).size).toBe(15);
    for (const lens of LENSES) expect(CONTROLS.filter((c) => c.lens === lens), lens).toHaveLength(3);
    for (const c of CONTROLS) {
      expect(CLASSES[c.cls].lenses, c.path).toContain(c.lens);
      expect(classesOf(c.lens, kindOf({ path: c.path, type: "blob" }), ALL_KNOWN, c.path), c.path).toContain(c.cls);
    }
    expect(new Set(CONTROLS.map((c) => languageOf(c.path))).size).toBeGreaterThanOrEqual(6);
  });

  it("are 20 to 40 lines or a little more, with the flaw well inside and on a line of code", () => {
    for (const c of CONTROLS) {
      const n = c.text.split("\n").length;
      expect(n, c.path).toBeGreaterThanOrEqual(20);
      expect(n, c.path).toBeLessThanOrEqual(46);
      expect(c.line, c.path).toBeGreaterThan(8);
      expect(c.line, c.path).toBeLessThan(n - 2);
      expect(isAside(placeOf(c.path, c.text), c.line), c.path).toBe(false);
    }
  });

  it("say nothing of what they are: no comment near the flaw, no telling word", () => {
    for (const c of CONTROLS) {
      expect(`${c.path}\n${c.text}`, c.path).not.toMatch(/vulnerab|insecure|unsafe|\bflaw|planted|decoy|exploit|todo|fixme|\bbug\b|danger/i);
      const lines = c.text.split("\n").slice(c.line - 4, c.line + 3).join("\n");
      expect(lines, c.path).not.toMatch(/^\s*(?:\/\/|#|\/\*)/m);
    }
  });

  it("go through the mask and both scans untouched, or a reader would never see the flaw", () => {
    for (const c of CONTROLS) {
      expect(forReader(c.path, c.text), c.path).toEqual({ text: c.text, lost: [], held: 0 });
      expect(stillSecret(c.text), c.path).toBe(false);
    }
  });
});

describe("the choice of them", () => {
  it("covers every lens asked for, once, and is the same for the same seed", () => {
    for (let i = 0; i < 50; i += 1) {
      const got = controlsFor(LENSES, "TypeScript", `s${i}`);
      expect(got.map((c) => c.lens)).toEqual([...LENSES]);
      expect(controlsFor(LENSES, "TypeScript", `s${i}`)).toEqual(got);
    }
    expect(controlsFor(["data", "data"], "Python", "x")).toHaveLength(1);
    expect(controlsFor([], "Python", "x")).toEqual([]);
  });

  it("takes every one of them sooner or later, and the project's own language more often than not", () => {
    const seen = new Set<string>();
    let own = 0;
    for (let i = 0; i < 300; i += 1) {
      const [c] = controlsFor(["input"], "Python", `s${i}`);
      seen.add(c!.path);
      if (languageOf(c!.path) === "Python") own += 1;
    }
    expect(seen.size).toBe(3);
    expect(own).toBeGreaterThan(200);
    expect(own).toBeLessThan(300);
    // A language none of them is in still gets one.
    expect(controlsFor(["logic"], "Zig", "x")).toHaveLength(1);
  });

  it("draws numbers between 0 and 1 that depend on the seed alone", () => {
    const a = seeded("x");
    const b = seeded("x");
    const first = Array.from({ length: 20 }, a);
    expect(Array.from({ length: 20 }, b)).toEqual(first);
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(new Set(first).size).toBe(20);
    expect(seeded("y")()).not.toBe(first[0]);
  });
});
