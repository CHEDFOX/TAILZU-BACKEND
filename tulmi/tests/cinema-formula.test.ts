/**
 * THE FORMULA LANGUAGE OF A REPEAT (src/cinema/scene/formula.ts, docs/cinema-3d.md 4c):
 *
 *   - arithmetic over i, n and t, the listed functions, pi and tau, and nothing else
 *   - trig in radians; rand(k) repeatable from the seed, the copy and k
 *   - hostile text is a refusal at parse time, never an evaluation: no eval, no Function, no names off an object
 *   - what a repeat does with a formula: it stays in the scene as written, and one that gives no number drops the repeat with a note
 */
import { describe, expect, it } from "vitest";

const { evalFormula, parseFormula, randFrom, varsFor, FORMULA_LIMITS } = await import("../src/cinema/scene/formula.js");
const { checkScene } = await import("../src/cinema/scene/check.js");

const run = (src: string, i = 0, n = 1, seed = 1): number => {
  const p = parseFormula(src);
  if (!p.ok) throw new Error(`${src}: ${p.why}`);
  return evalFormula(p.tree, varsFor(i, n), seed);
};

describe("what a formula is", () => {
  it("does arithmetic, with the usual order, and a power that runs right to left", () => {
    expect(run("1 + 2 * 3")).toBe(7);
    expect(run("(1 + 2) * 3")).toBe(9);
    expect(run("2 ^ 3 ^ 2")).toBe(512);
    expect(run("-2 ^ 2")).toBe(-4);
    expect(run("7 / 2")).toBe(3.5);
    expect(run("7 % 3")).toBe(1);
    expect(run("-7 % 3")).toBe(2);
    expect(run("1e2 + .5")).toBe(100.5);
  });

  it("knows i, n and t, and t is 0 to 1 over the copies", () => {
    expect(run("i", 3, 8)).toBe(3);
    expect(run("n", 3, 8)).toBe(8);
    expect(run("t", 0, 5)).toBe(0);
    expect(run("t", 4, 5)).toBe(1);
    expect(run("t", 2, 5)).toBe(0.5);
    expect(run("t", 0, 1)).toBe(0);
  });

  it("takes trig in radians, and has pi and tau", () => {
    expect(run("sin(pi / 2)")).toBeCloseTo(1, 12);
    expect(run("cos(tau)")).toBeCloseTo(1, 12);
    expect(run("atan2(1, 1)")).toBeCloseTo(Math.PI / 4, 12);
    expect(run("2 * cos(i * tau / n)", 2, 8)).toBeCloseTo(0, 12);
  });

  it("has the functions it lists, with floored mod", () => {
    expect(run("sqrt(16) + abs(-2) + min(3, 4) + max(3, 4)")).toBe(13);
    expect(run("floor(2.7) + ceil(2.1) + round(2.5)")).toBe(8);
    expect(run("pow(2, 10)")).toBe(1024);
    expect(run("mod(-1, 4)")).toBe(3);
    expect(run("tan(0) + asin(0) + acos(1)")).toBe(0);
  });
});

describe("rand", () => {
  it("is the same number for the same seed, copy and k, and in 0 to 1", () => {
    expect(randFrom(7, 3, 1)).toBe(randFrom(7, 3, 1));
    for (let i = 0; i < 500; i++) {
      const r = randFrom(7, i, 1);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
  });

  it("changes with the seed, the copy and k", () => {
    const base = randFrom(7, 3, 1);
    expect(randFrom(8, 3, 1)).not.toBe(base);
    expect(randFrom(7, 4, 1)).not.toBe(base);
    expect(randFrom(7, 3, 2)).not.toBe(base);
  });

  it("is spread out, not a pattern", () => {
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += randFrom(3, i, 1);
    expect(sum / 4000).toBeGreaterThan(0.45);
    expect(sum / 4000).toBeLessThan(0.55);
  });

  it("is the formula's rand(k), taking the scene's seed", () => {
    expect(run("rand(1)", 5, 10, 9)).toBe(randFrom(9, 5, 1));
    expect(run("rand(1)", 5, 10, 9)).not.toBe(run("rand(1)", 5, 10, 10));
  });
});

describe("hostile input", () => {
  const refused = [
    "constructor", "__proto__", "prototype", "toString", "hasOwnProperty", "constructor.constructor('return 1')()",
    "process", "globalThis", "this", "i.constructor", "i['x']", "i; 1", "1; 2", "`1`", "'1'", "\"1\"", "i => 1",
    "eval(1)", "Function(1)", "require(1)", "import(1)", "sin", "sin()", "sin(1, 2)", "atan2(1)", "rand()", "rand(1, 2)",
    "1 +", "(1", "1)", "()", ",", "1 2", "i j", "0x10", "1e", "1..2", "$", "\u0000", "a", "I", "N", "T", "pi(1)", "min(1)",
    "i ** 2", "i == 1", "i ? 1 : 2", "!i", "~i", "i & 1", "i | 1", "{}", "[]", "[1]", "i.x",
  ];
  it.each(refused)("refuses %j without ever evaluating it", (src) => {
    expect(parseFormula(src).ok).toBe(false);
  });

  it("refuses a very long text before reading it", () => {
    expect(parseFormula("1+".repeat(FORMULA_LIMITS.chars)).ok).toBe(false);
    expect(parseFormula("1".repeat(FORMULA_LIMITS.chars + 1)).ok).toBe(false);
  });

  it("refuses brackets and signs nested too deep, and does not run out of stack on them", () => {
    expect(parseFormula(`${"(".repeat(100)}1${")".repeat(100)}`).ok).toBe(false);
    expect(parseFormula(`${"-".repeat(150)}1`).ok).toBe(false);
    expect(parseFormula(`${"2^".repeat(60)}2`).ok).toBe(false);
    expect(parseFormula(`${"sin(".repeat(60)}1${")".repeat(60)}`).ok).toBe(false);
  });

  it("refuses a tree with too many pieces", () => {
    expect(parseFormula(Array.from({ length: 90 }, () => "i").join("+").slice(0, 199)).ok).toBe(false);
  });

  it("gives a number that is not finite for a huge power or a zero divisor, for the caller to drop", () => {
    expect(Number.isFinite(run("pow(10, 400)"))).toBe(false);
    expect(Number.isFinite(run("9 ^ 9 ^ 9"))).toBe(false);
    expect(Number.isFinite(run("1 / 0"))).toBe(false);
    expect(Number.isFinite(run("mod(1, 0)"))).toBe(false);
    expect(Number.isFinite(run("sqrt(-1)"))).toBe(false);
    expect(Number.isFinite(run("1e999"))).toBe(false);
  });

  it("never reaches for the prototype: a word that is on Object is just a word that is not ours", () => {
    for (const w of ["constructor", "__proto__", "valueOf", "toString", "hasOwnProperty"]) {
      const p = parseFormula(`${w}(1)`);
      expect(p.ok).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("a repeat in a scene", () => {
  const scene = (repeat: unknown, extra: Record<string, unknown> = {}) =>
    checkScene({ objects: [{ id: "post", shape: "cube", size: 0.1, repeat, ...extra }] });

  it("keeps the formulas as they were written, so the scene stays small", () => {
    const { scene: s, notes } = scene({ count: 60, at: ["2*cos(i*0.3)", "2*sin(i*0.3)", "i*0.1"], turn: [0, 0, "i*17"], size: "0.1+t" });
    expect(notes.filter((n) => n.includes("repeat"))).toEqual([]);
    expect(s.objects[0]!.repeat).toEqual({ count: 60, at: ["2*cos(i*0.3)", "2*sin(i*0.3)", "i*0.1"], turn: [0, 0, "i*17"], size: "0.1+t" });
  });

  it("drops a repeat whose formula is not in the grammar, and says why", () => {
    const { scene: s, notes } = scene({ count: 5, at: ["constructor", 0, 0] });
    expect(s.objects[0]!.repeat).toBeUndefined();
    expect(notes.join("\n")).toMatch(/repeat.*at\[0\].*not a name we have.*dropped/);
  });

  it("drops a repeat that gives no number for some copy, and names the copy", () => {
    const { scene: s, notes } = scene({ count: 5, at: ["1/(i-3)", 0, 0] });
    expect(s.objects[0]!.repeat).toBeUndefined();
    expect(notes.join("\n")).toMatch(/at\[0\] is not a number at copy 3/);
    expect(scene({ count: 5, size: "pow(10, 999)" }).scene.objects[0]!.repeat).toBeUndefined();
  });

  it("does not evaluate copy 0, which is the object itself", () => {
    expect(scene({ count: 4, at: ["1/i", 0, 0] }).scene.objects[0]!.repeat).toBeDefined();
  });

  it("holds the count to 1000 with a note, and wants 2 or more", () => {
    const big = scene({ count: 5000, at: ["i", 0, 0] });
    expect(big.scene.objects[0]!.repeat!.count).toBe(1000);
    expect(big.notes.join("\n")).toContain("1000 copies at most");
    expect(scene({ count: 1, at: ["i", 0, 0] }).scene.objects[0]!.repeat).toBeUndefined();
  });

  it("is the same twice, with no clock and no Math.random in it", async () => {
    const { scriptFor } = await import("../src/cinema/scene/script.js");
    const s = scene({ count: 12, at: ["rand(1)*4", "rand(2)*4", 0] }, { id: "post" }).scene;
    expect(scriptFor(s)).toBe(scriptFor(s));
  });
});
