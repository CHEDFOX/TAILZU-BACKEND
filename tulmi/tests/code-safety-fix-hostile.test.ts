/**
 * TEXT MADE TO STALL WHOEVER READS IT, for the fix and its second look (src/code/safety/{shape,names,edit,textbook,gone,settings,keys,quiet,changed}.ts): a quarter of a million characters of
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
import { settingNow } from "../src/code/safety/settings.js";
import { loud, unsaid } from "../src/code/safety/quiet.js";
import { codeOf } from "../src/code/safety/shape.js";

const KEY = ["sk", "live", "9hQmTz4bVw2LrXk7NcYpD3sF"].join("_");
const LONG = 250_000;
/** Far more than any of them needs on a busy machine, and far less than one that grows with the square takes. */
const LIMIT_MS = 6_000;
const full = (unit: string): string => unit.repeat(Math.ceil(LONG / unit.length));
const quick = (does: () => unknown): void => { const at = performance.now(); does(); expect(performance.now() - at).toBeLessThan(LIMIT_MS); };

/** One flaw of each kind that has a proof: its class, what stands on its line, and the function. */
const HOLES = [
  ["in.command", "cp.exec(", 'import cp from "node:child_process";\nexport function h(req, res) {\n  cp.exec("ls " + req.query.name);\n  res.end();\n}\n'],
  ["in.sql", "db.query(", 'import { db } from "./db";\nexport function h(req, res) {\n  db.query("select a from b where c = " + req.query.name);\n  res.end();\n}\n'],
  ["in.path", "res.sendFile(", 'import path from "node:path";\nconst ROOT = "/srv/files";\nexport function h(req, res) {\n  res.sendFile(path.join(ROOT, req.query.name));\n}\n'],
  ["in.xss", "res.send(", 'export function h(req, res) {\n  res.send("<b>" + req.query.name + "</b>");\n}\n'],
  ["in.redirect", "res.redirect(", 'export function h(req, res) {\n  res.redirect(req.query.name);\n}\n'],
  ["auth.object", "res.json(", 'export async function h(req, res) {\n  const it = await db.it.find(req.query.name);\n  res.json(it);\n}\n'],
  ["data.exposed", "console.log(", 'export async function h(req, res) {\n  console.log(req.query.name);\n  res.end();\n}\n'],
] as const;
/** The second look at a change that puts this text into the statement itself, into a text in it, or in front of it. */
function look([cls, words, was]: (typeof HOLES)[number], is: string): boolean {
  const { added } = diffOf(was, is);
  const x = sidesOf({ texts: new Map([["a.ts", is]]), was: new Map([["a.ts", was]]), changed: new Map([["a.ts", added]]) });
  const lineIn = (t: string): number => t.split("\n").findIndex((l) => l.includes(words)) + 1;
  return proven({ cls }, { path: "a.ts", was, is, wasLine: lineIn(was), line: lineIn(is), same: false, sure: true }, x, { path: "a.ts", line: lineIn(is), quote: words });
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
    for (const hole of HOLES) {
      const [, words, was] = hole;
      quick(() => expect(look(hole, was.replace("req.query.name", () => `req.query.name${full(unit)}`))).toBe(false));
      quick(() => expect(look(hole, was.replace("req.query.name", () => `${JSON.stringify(full(unit))} + req.query.name`))).toBe(false));
      quick(() => expect(look(hole, was.replace(`  ${words}`, () => `${full(unit)}\n  ${words}`))).toBe(false));
    }
  }, 120_000);
  it.each(["a: 1\n", "verify: false\n", '"', "a ", "/* "])("does not hold up a setting: %j", (unit) => {
    const [was, is] = ["false", "true"].map((v) => `on: ${v}\n${full(unit)}`) as [string, string];
    const x = sidesOf({ texts: new Map([["a.yml", is]]), was: new Map([["a.yml", was]]), changed: new Map([["a.yml", new Set([1])]]) });
    quick(() => settingNow({ rule: "cfg.x", by: "rule" }, "a.yml", 1, x, () => false));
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
