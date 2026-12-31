/**
 * THE RULE FOR EVERY PROMPT ON THE SERVER, KEPT BY A TEST (src/principles/rule.ts, docs/principles.md, CLAUDE.md): what a model is told is
 * principles, one line each, and the form of the answer. No explanation, no example, no case after case.
 *
 * tests/principles.test.ts keeps it for the roles and tests/ask-notes.test.ts for Ask's notes. This one reads the SOURCE of the whole server
 * and of the mail worker, so that a prompt written anywhere, in a file nobody thought of, is held to it too:
 *
 *   - no run of instructions longer than a few lines is written as one text: principles are separate lines, so a paragraph is not one;
 *   - no instruction gives an example or sample wording to copy;
 *   - the prompts that are not roles are laid out with layOut(), and every line of theirs passes the same check as a role's.
 *
 * If this fails for a prompt you wrote: do not raise a number and do not add an exception. Find the principle that covers the case.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { EXAMPLE_MARKERS, RULES_MAX, faultsOf } from "../src/principles/rule.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIRS = ["tulmi/src", "mail-worker/server"];
/** The most characters one text may have when it gives orders: about two principles. */
const PARAGRAPH_MAX = 280;
/** A word that gives a model an order. Three of them in one text make it instructions. */
const ORDER = /\b(?:never|do not|don't|always|must|only when|answer|reply|say|write|keep|use only|treat)\b/gi;

/** Long texts that are not a prompt, or are the form of an answer. Whole files only where the file is nothing else. */
const NOT_INSTRUCTIONS: Readonly<Record<string, string>> = {
  "tulmi/src/agent/grammar.ts": "patterns that read what a person said",
  "tulmi/src/agent/intent.ts": "patterns that read what a person said (EITHER_NOTE is held by ask-notes.test.ts)",
  "tulmi/src/agent/x0GuideText.ts": "the app's own guide, facts fetched when they are asked for",
  "tulmi/src/cinema/scene/expose.ts": "a program", "tulmi/src/cinema/scene/intake.ts": "a program", "tulmi/src/cinema/scene/many.ts": "a program",
  "tulmi/src/code/jobs/runScript.ts": "a program", "tulmi/src/sites/panelHost.ts": "a program",
  "tulmi/src/cinema/edit/hands/base.ts": "a program on the edit page", "tulmi/src/cinema/edit/hands/time.ts": "a program on the edit page", "tulmi/src/sites/act/page.ts": "a program run in the site's page", "tulmi/src/sites/act/hands.ts": "programs run in the site's page",
  "tulmi/src/sites/phone.ts": "programs run in the site's page",
  "tulmi/src/code/safety/controls.ts": "made-up project files with weak spots planted in them", "tulmi/src/code/safety/sweep/worth.ts": "lists of words found in code",
  "tulmi/src/experience/keyboard/swipeWords.ts": "the words a finger can slide through",
  "tulmi/src/routes/site/policies/deleteAccount.ts": "a web page",
  "tulmi/src/routes/site/policies/privacy.ts": "a web page",
  "tulmi/src/connectors/catalog.ts": "notes for people on each app's connection",
  "tulmi/src/principles/roles.ts": "the forms of the roles' answers: their principles and their size are held by principles.test.ts",
};

interface Found { file: string; line: number; text: string }

/** Every text written in a file, a + b + c read as one and what is filled in left as "…". */
function textsOf(file: string): Found[] {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const out: Found[] = [];
  const read = (n: ts.Node): string | null => {
    if (ts.isStringLiteralLike(n)) return n.text;
    if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map((s) => `…${s.literal.text}`).join("");
    if (ts.isParenthesizedExpression(n)) return read(n.expression);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) return (read(n.left) ?? "…") + (read(n.right) ?? "…");
    return null;
  };
  const walk = (n: ts.Node): void => {
    const text = ts.isStringLiteralLike(n) || ts.isTemplateExpression(n) || ts.isBinaryExpression(n) ? read(n) : null;
    if (text !== null) out.push({ file: rel, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, text });
    // What is filled into a template may hold a text of its own.
    if (text === null || !ts.isStringLiteralLike(n)) ts.forEachChild(n, (c) => { if (!(text !== null && ts.isBinaryExpression(n) && read(c) !== null && !ts.isTemplateExpression(c))) walk(c); });
  };
  walk(sf);
  return out;
}
const filesOf = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "node_modules" ? [] : filesOf(path.join(dir, e.name))) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []);

const files = DIRS.flatMap((d) => filesOf(path.join(ROOT, d)));
const orders = (t: string): number => (t.match(ORDER) ?? []).length;
/** A page of ours, written as HTML: it is for people. */
const PAGE = /^\s*<(?:!doctype|html|h1)\b/i;
const at = (f: Found): string => `${f.file}:${f.line} (${f.text.length}) ${f.text.replace(/\s+/g, " ").slice(0, 90)}`;
const instructions = files.flatMap(textsOf).filter((f) => !(f.file in NOT_INSTRUCTIONS) && !PAGE.test(f.text) && orders(f.text) >= 3);

describe("every prompt on the server", () => {
  it("reads the whole server, the mail worker with it", () => {
    expect(files.length).toBeGreaterThan(600);
    expect(files.some((f) => f.includes("mail-worker"))).toBe(true);
    for (const f of Object.keys(NOT_INSTRUCTIONS)) expect(fs.existsSync(path.join(ROOT, f)), `${f} is gone: take it out of the list`).toBe(true);
  });

  it("gives its orders as separate principles, never as a paragraph", () => {
    expect(instructions.filter((f) => f.text.length > PARAGRAPH_MAX).map(at)).toEqual([]);
  });

  it("gives no example where it gives orders", () => {
    // The hint a person reads on a page of ours, not a model.
    const FOR_PEOPLE = /^tulmi\/src\/(?:routes\/site|seo|help|experience)\//;
    expect(instructions.filter((f) => EXAMPLE_MARKERS.test(f.text) && !FOR_PEOPLE.test(f.file)).map(at)).toEqual([]);
  });
});

/** The prompts that are not roles: who, rules and form go through layOut(), and the lines are read here as they are written. */
describe("the prompts outside the roles", () => {
  const laid = files.flatMap((file) => {
    const src = fs.readFileSync(file, "utf8");
    if (!/\blayOut\(\{/.test(src) || file.endsWith("rule.ts")) return [];
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
    const sets: Array<{ file: string; line: number; rules: string[] }> = [];
    const strings = (n: ts.Node): string[] => ts.isStringLiteralLike(n) ? [n.text] : ts.isTemplateExpression(n) ? [n.head.text + n.templateSpans.map((s) => `x${s.literal.text}`).join("")]
      : ts.isConditionalExpression(n) ? [...strings(n.whenTrue), ...strings(n.whenFalse)] : ts.isArrayLiteralExpression(n) ? n.elements.flatMap(strings) : [];
    const walk = (n: ts.Node): void => {
      if (ts.isPropertyAssignment(n) && n.name.getText(sf) === "rules" && ts.isArrayLiteralExpression(n.initializer)) {
        sets.push({ file: path.relative(ROOT, file), line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, rules: n.initializer.elements.flatMap(strings) });
      }
      ts.forEachChild(n, walk);
    };
    walk(sf);
    return sets;
  });

  it("are principles by the same rule as a role's", () => {
    expect(laid.length).toBeGreaterThanOrEqual(15);
    const wrong = laid.flatMap((s) => [
      ...(s.rules.length > RULES_MAX ? [`${s.file}:${s.line} has ${s.rules.length} rules`] : []),
      ...s.rules.flatMap((r) => faultsOf(r).map((f) => `${s.file}:${s.line} ${f}: ${r}`)),
    ]);
    expect(wrong).toEqual([]);
  });

  it("the live voice's, the connected apps' and the mail's too", async () => {
    const { CONNECTOR_ADDENDUM } = await import("../src/connectors/index.js");
    const { DEVICE_ADDENDUM } = await import("../src/connectors/device.js");
    const mail = fs.readFileSync(path.join(ROOT, "mail-worker/server/ai/prompt.ts"), "utf8") + fs.readFileSync(path.join(ROOT, "mail-worker/server/ai/brief.ts"), "utf8");
    const mailLines = [...mail.matchAll(/PRINCIPLES = \[\n([\s\S]*?)\n\] as const/g)].flatMap((m) => [...m[1]!.matchAll(/^ {2}"(.*)",$/gm)].map((l) => l[1]!));
    expect(mailLines.length).toBeGreaterThan(10);
    const lines = [...CONNECTOR_ADDENDUM.split("\n"), ...DEVICE_ADDENDUM.split("\n")].filter((l) => l.startsWith("- ")).map((l) => l.slice(2)).concat(mailLines);
    expect(lines.flatMap((l) => faultsOf(l).map((f) => `${f}: ${l}`))).toEqual([]);
  });
});
