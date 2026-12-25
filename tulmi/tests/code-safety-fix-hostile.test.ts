/**
 * TEXT MADE TO STALL WHOEVER READS IT, for the fix and its second look (src/code/safety/{shape,names,keys,quiet,changed,proof}.ts): a quarter of a million characters of
 * one thing over and over. Every case here took from many seconds to hours, or ended in a stack that was too deep.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { diffOf, spanIn } from "../src/code/safety/changed.js";
import { holdsKey, withNames } from "../src/code/safety/keys.js";
import { spanHashOf } from "../src/code/safety/mask.js";
import { proven, sidesOf } from "../src/code/safety/proof.js";
import { loud, unsaid } from "../src/code/safety/quiet.js";
import { codeOf } from "../src/code/safety/shape.js";

const KEY = ["sk", "live", "9hQmTz4bVw2LrXk7NcYpD3sF"].join("_");
const LONG = 250_000;
/** Far more than any of them needs on a busy machine, and far less than one that grows with the square takes. */
const LIMIT_MS = 6_000;
const full = (unit: string): string => unit.repeat(Math.ceil(LONG / unit.length));
const quick = (does: () => unknown): void => { const at = performance.now(); does(); expect(performance.now() - at).toBeLessThan(LIMIT_MS); };

const HOLE = 'import cp from "node:child_process";\nexport function h(req, res) {\n  cp.exec("a " + req.query.name);\n  res.end();\n}\n';
/** The second look at a change that puts this text into the statement itself, or in front of it. */
function look(is: string): boolean {
  const { added } = diffOf(HOLE, is);
  const x = sidesOf({ texts: new Map([["a.ts", is]]), was: new Map([["a.ts", HOLE]]), changed: new Map([["a.ts", added]]) });
  const line = is.split("\n").findIndex((l) => l.includes("cp.exec(")) + 1;
  return proven({ cls: "in.command", by: "model" }, { path: "a.ts", was: HOLE, is, wasLine: 3, line, same: false, sure: true, placed: true }, x, { path: "a.ts", line, quote: "cp.exec(" }, { trail: [], near: new Set() });
}

describe("text made to stall", () => {
  it.each(['"\n', '"\n\n\n\n\n', '"+\n', '" '])("does not hold up the search for a key: %j", (unit) => {
    quick(() => expect(holdsKey(full(unit), KEY)).toBe(false));
    quick(() => expect(holdsKey(`"${"\n".repeat(LONG)}`, KEY)).toBe(false));
  });
  it.each(["\n", "\r", " ", "\t", "\r\n"])("does not hold up the list of settings: %j", (unit) => quick(() => expect(withNames(full(unit), ["A_KEY"])).toContain("A_KEY=")));
  it.each(["\n", '"\n', "{}"])("does not hold up the search for words that tell: %j", (unit) => {
    quick(() => loud(null, full(unit)));
    quick(() => loud(full(unit), `// ${full(unit)}`));
    quick(() => unsaid("a.py", null, `${full(unit)}\n# an attack\n`));
  });
  it("does not end in a stack that is too deep, for a change of a hundred thousand lines", () => {
    const text = "a\n".repeat(200_000);
    quick(() => expect(diffOf(text, `x\n${text}\ny`).added.size).toBeGreaterThan(0));
    quick(() => expect(diffOf(null, text).added.size).toBe(200_000));
  });
  it.each(["a=", "const a=a;", "not ", "a?b:", "a,", "{", "((a", "def f():\n", "import a ", 'const a=require("a");'])("does not hold up a proof, and proves nothing: %j", (unit) => {
    quick(() => expect(look(HOLE.replace("req.query.name", () => `req.query.name${full(unit)}`))).toBe(false));
    quick(() => expect(look(HOLE.replace("  cp.exec", () => `${full(unit)}\n  cp.exec`))).toBe(false));
  });
  it("reads what a person writes, and gives up on one statement of thousands of words or brackets without end", () => {
    const list = (n: number): string => `export const a = [${"1,".repeat(n)}];\n`;
    expect(codeOf("a.ts", list(1_000))).not.toBeNull();
    expect(codeOf("a.ts", list(5_000))).toBeNull();
    expect(codeOf("a.ts", `a(${"(".repeat(100)}1${")".repeat(100)});`)).not.toBeNull();
    expect(codeOf("a.ts", `a(${"(".repeat(300)}1${")".repeat(300)});`)).toBeNull();
    // Many statements are no long one.
    expect(codeOf("a.ts", "a(1);\n".repeat(20_000))).not.toBeNull();
  });
});

describe("a line with a key on it", () => {
  const text = `const a = 1;\nconst pay = connect("${KEY}", 3);\nconst b = 2;\n`;
  // The finding's hash was made of the line as the reader saw it: with the key taken out.
  const f = { path: "a.ts", line: 2, lineTo: 2, spanHash: spanHashOf("a.ts", text, 2, 2) };
  it("is found again where it moved to", () => {
    expect(spanIn(text, f)).toBe(2);
    expect(spanIn(`// one more\n${text}`, f)).toBe(3);
  });
  it("is not taken for one that is written another way", () => expect(spanIn(text.replace(", 3)", ", 4)"), f)).toBeNull());
});
