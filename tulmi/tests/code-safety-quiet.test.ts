/**
 * WHAT A FIX SAYS WHERE OTHERS READ IT (src/code/safety/quiet.ts): which words give it away, which only look so, what is taken out of a comment, and a whole fix whose
 * author talks too much, on a private repo and on a public one.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { initialState } from "../src/code/agent/types.js";
import { loud, quietBody, quietCommit, quietly, quietTitle, spills, unsaid, unwritten } from "../src/code/safety/quiet.js";
import { ASKS, call, done, edit, fixRig, guard, handler, sent, tells } from "./safety-fix-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();

const words = (before: string | null, after: string, path?: string) => loud(before, after, path).map((l) => l.word);

describe("the words that give it away", () => {
  it.each([
    "// stops SQL injection", "const vulnerable = 1;", "// see CVE-2024-1234", "// CWE-89", 'test("blocks an attacker")', "// security fix", "// an exploit", "# proof of concept", "// xss",
    "const noAttackersHere = 1;", "// Finding 3", "function preventSsrf() {}", "// bypasses the check", "// malicious input", "// GHSA-abcd-efgh-ijkl", "const blockXSS = 1;",
  ])("hears %s", (line) => expect(words(null, line).length).toBeGreaterThan(0));

  it.each([
    "const corridor = 1;", "// only the owner may read a note", "import { Injectable } from '@nestjs/common';", "@Injectable()", "const a = inject(Store);", "// findings are listed below",
    "// security settings", 'test("gives a note to its owner only")', "const cve = 1;",
  ])("lets %s pass", (line) => expect(words(null, line)).toEqual([]));

  it.each([
    "// csrf", "// remote RCE here", "// SQLi", "// path traversal", "// prototype pollution", "// brute force", "// account takeover", "// open redirect", "// a vuln", "// unauthorized", "// does not let a hacker read somebody else's item",
    "// spoofed", "// so nobody can steal it", "// it leaked", "// anyone signed in could read it", "// other people's items", "// not their own", "// without a permission check", "// protects against it", "// privilege escalation",
    'it("does not let a hacker read somebody else\'s item")', 'test("anyone could open it")', "def test_cannot_read_other_users_items():", 'it.each([1])("keeps strangers out", () => {', "func TestStealsNothing(t *testing.T) {",
  ])("hears %s", (line) => expect(words(null, line).length).toBeGreaterThan(0));

  it.each([
    "const csrfToken = 1;", 'res.status(401).json({ error: "Unauthorized" });', "// reads an item", "const leakyBucket = 1;", "const source = force(resource);", "// a redirect after the form", 'it("gives an item to its owner")',
    "const other = users.filter((u) => u.id);", "// sends the letter",
  ])("lets %s pass", (line) => expect(words(null, line)).toEqual([]));

  it("leaves a word alone that the file had before, and says where a new one stands", () => {
    expect(words("// guards against injection\nconst a = 1;", "// guards against injection\nconst a = 2;")).toEqual([]);
    expect(loud("const a = 1;", "const a = 1;\n// an exploit\nconst exploit = 2;")).toEqual([{ line: 2, word: "exploit", comment: true }, { line: 3, word: "exploit", comment: false }]);
    expect(loud(null, 'const s = "// an exploit";')).toMatchObject([{ comment: false }]);
  });

  it("is quick on a line made to stall it", () => {
    const at = Date.now();
    loud(null, `${"a-".repeat(200_000)}\n${"security ".repeat(50_000)}`);
    expect(Date.now() - at).toBeLessThan(1_500);
  });
});

const HOLE = "Any signed-in user could read other people's items by id; now only the owner can.";
describe("a sentence that tells of it, where everybody reads", () => {
  it.each([
    ["CHANGELOG.md", `- ${HOLE}`], ["README.md", HOLE], ["docs/notes.rst", "Items were given out without a permission check."], ["HISTORY", "- strangers were able to open a note"], ["a.txt", HOLE],
    ["src/a.ts", `export const NOTE = "${HOLE}";`], ["src/a.py", 'MSG = "Previously anyone could download an export"'], ["src/a.ts", "const m = `Fixed: orders were given out without a login`;"],
    ["openapi.yaml", `  description: ${HOLE}`], ["package.json", `  "description": "${HOLE}",`], ["a.yml", "  description: fixed a missing permission check"],
  ])("hears it in %s", (path, line) => expect(spills(path, null, `${line}\n`)).toMatchObject([{ line: 1, comment: false }]));

  it.each([
    ["src/a.ts", 'res.status(403).json({ error: "You can\'t open someone else\'s note" });'], ["src/a.ts", 'throw new Error("Unauthorized");'], ["src/a.py", 'raise Denied("missing permission")'],
    ["src/a.ts", 'toast("Could not load it: unauthorized");'], ["src/a.ts", 'const t = "This item belongs to another user";'], ["src/a.ts", "const anyone = users.could(read);"],
    ["openapi.yaml", "  description: Unauthorized"], ["openapi.yaml", "  '403': { description: Not the owner of this item }"], ["CHANGELOG.md", "- An item is given to its owner."], ["requirements.txt", "sensitive-data==1.0"],
  ])("lets the words of a right answer pass in %s", (path, line) => expect(spills(path, null, `${line}\n`)).toEqual([]));

  it("leaves what the file said before, and is quick on a line made to stall it", () => {
    expect(spills("README.md", `# Desk\n${HOLE}\n`, `# Desk\n  ${HOLE}\nMore.\n`)).toEqual([]);
    const at = Date.now();
    for (const l of ["any ".repeat(50_000), `"${"\\\\\"".repeat(50_000)}`, "could other ".repeat(30_000), "without a ".repeat(30_000)]) for (const p of ["a.md", "a.ts", "a.yaml"]) spills(p, null, `${l}\n`.repeat(3));
    expect(Date.now() - at).toBeLessThan(2_000);
  });

  it("goes out of a file of sentences by code, and what stood there stands there again", () => {
    expect(unwritten("# Log\n\n- Faster.\n", `# Log\n\n- ${HOLE}\n- Faster.\n`, new Set([3]))).toBe("# Log\n\n- Faster.\n");
    expect(unwritten("# Desk\n\nA small desk.\n", `# Desk\n\nA small desk. ${HOLE}\n`, new Set([3]))).toBe("# Desk\n\nA small desk.\n");
    expect(unwritten(null, `# Log\n\n- ${HOLE}\n`, new Set([3]))).toBe("# Log\n\n");
  });

  it("is not said for us either", () => {
    expect([quietly(HOLE, "x"), quietly("Started fix 1 of 3 for today.", "x")]).toEqual(["x", "Started fix 1 of 3 for today."]);
  });
});

describe("taking comments out", () => {
  it("takes out the comment and nothing else", () => {
    const after = "const a = 1; // stops an exploit\n// an attack\n/* fine */\nconst b = 2;\n";
    expect(unsaid("a.ts", null, after)).toBe("const a = 1;\n/* fine */\nconst b = 2;\n");
    expect(unsaid("a.py", null, "# an attack\nx = 1\n")).toBe("x = 1\n");
    expect(unsaid("a.ts", null, "const a = 1;\n")).toBe("const a = 1;\n");
  });
  it.each([
    ["a string", "a.ts", 'const a = "// an attack";\nconst b = 1; // an attack\n', 'const a = "// an attack";\nconst b = 1;\n'],
    ["a template", "a.ts", "const a = `\n// an attack\n`;\n// an attack\n", "const a = `\n// an attack\n`;\n"],
    ["the text under a def in Python", "a.py", 'def f():\n    """An attack\n    # an attack\n    """\n    # an attack\n    return 1\n', 'def f():\n    """An attack\n    # an attack\n    """\n    return 1\n'],
    ["words for a tool", "a.ts", "// eslint-disable-next-line no-attack\nconst a = 1; // @ts-expect-error an attack\n// prettier-ignore attack\n", null],
    ["words for a tool in Python", "a.py", "import x  # noqa: attack\ny = x  # type: ignore[attack]\nz = y  # nosec attack\n", null],
    ["words for a tool in Go", "a.go", "//go:build attack\n\npackage a\n\n//nolint:attack\nvar a = 1\n", null],
    ["a license", "a.ts", "/* Copyright 2020 The Attack Company. All rights reserved. */\nconst a = 1;\n", null],
  ])("never touches %s", (_what, path, text, left) => expect(unsaid(path, null, text)).toBe(left ?? text));
  it.each([
    ["a script in a workflow", "a.yml", "run: |\n  echo 1\n  # an attack\n  echo 2\n"],
    ["a text in a shell script", "a.sh", "cat <<EOF\n# an attack\nEOF\n"],
  ])("gives up on %s, and does not guess", (_what, path, text) => expect(unsaid(path, null, text) ?? text).toBe(text));
  it("takes out every new comment when it is told to, and leaves the old ones", () => {
    expect(unsaid("a.ts", "// reads one\nconst a = 1;\n", "// reads one\n// asks whose it is\nconst a = 2; // two\n// eslint-disable-next-line\nconst b = 1;\n", true)).toBe("// reads one\nconst a = 2;\n// eslint-disable-next-line\nconst b = 1;\n");
  });
  it("leaves what is in the code itself", () => expect(unsaid("a.ts", null, 'const a = "an attack";\n')).toBe('const a = "an attack";\n'));
});

describe("the fixed words", () => {
  it("say how much and how it went, and nothing else", () => {
    const s = { ...initialState("the zebra task", 1), committedPaths: ["src/a.ts"], verify: { ran: true, ok: true, checks: [{ kind: "test", status: "passed", cmd: "x", names: ["stops the zebra"] }] } } as never;
    const all = [quietTitle, quietCommit(s, "12345678-aaaa"), quietBody(s, "12345678-aaaa")].join("\n");
    expect(all).toContain("Project upkeep");
    expect(all).toContain("Files changed: 1");
    expect(all).toContain("test passed");
    expect(all).not.toContain("zebra");
  });
});

const LOUD_COMMENT = `  // stops an attacker\n${ASKS}\n  res.json(item);`;
describe("a fix whose author talks", () => {
  it("is sent back before the checks, and what is committed is what they saw", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", LOUD_COMMENT), done(), edit(handler(1), "  // stops an attacker\n", "  // only its owner\n"), done()]);
    const { pull, findings } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    expect(pull!.draft).toBe(false);
    const back = rig.seen[2]!.messages;
    expect(back).toMatch(/Reword the places below[\s\S]*<data>\nsrc\/m1\/read\.ts:5 says "attacker"\n<\/data>/);
    const all = sent(rig);
    expect(all).not.toContain("attacker");
    const checked = rig.runner.runs.filter((x) => x.wrapped && x.overlay.length);
    expect(checked).toHaveLength(1);
    expect(checked[0]!.overlay.find((f) => f.path === handler(1))!.content).toBe(rig.fake.files(rig.repo, pull!.head)[handler(1)]);
  });

  it("loses the comment by code when it will not listen", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", LOUD_COMMENT), done(), done(), done()]);
    const { pull, findings } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    expect(rig.fake.files(rig.repo, pull!.head)[handler(1)]).toContain(`${ASKS}\n`);
    expect(sent(rig)).not.toContain("attacker");
  });

  it("is not published from a public repo when the words are in the code itself", async () => {
    const rig = await fixRig({ findings: [1], isPublic: true });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", `  const attacker = item.userId !== req.user.id;\n  if (attacker) return res.status(403).end();\n  res.json(item);`), done(), done(), done()]);
    const { job, pull, findings, run, s } = await rig.fix();
    expect(job.state).toBe("done");
    expect(pull).toBeUndefined();
    expect(sent(rig)).not.toContain("attacker");
    expect(findings[0]).toMatchObject({ status: "still_open" });
    expect(run.status).toBe("checked");
    expect(s.report!.text).toContain("this repo is public");
  });

  it("has no sentence of it in a changelog of a public repo, and the fix goes in without it", async () => {
    const rig = await fixRig({ findings: [1], isPublic: true });
    rig.scripts.set("lead", [guard(1), call("write_file", { path: "CHANGELOG.md", content: `# Changes\n\n- ${HOLE}\n- Items are sorted.\n` }), edit("README.md", "A small desk.", `A small desk. ${HOLE}`), ...Array.from({ length: 12 }, () => done())]);
    const { pull, findings } = await rig.fix();
    const files = rig.fake.files(rig.repo, pull!.head);
    expect([files["CHANGELOG.md"], files["README.md"], findings[0]!.status]).toEqual(["# Changes\n\n- Items are sorted.\n", "# Desk\n\nA small desk.\n", "closed"]);
    expect(sent(rig)).not.toMatch(/could read|other people/);
    // It was asked to word it better before anything was taken out.
    expect(rig.seen.filter((x) => x.messages.includes("must not learn from it")).length).toBeGreaterThan(0);
  });

  it("does not publish a text of the program that tells of it", async () => {
    const rig = await fixRig({ findings: [1], isPublic: true });
    rig.scripts.set("lead", [guard(1), call("write_file", { path: "src/m1/note.ts", content: `export const NOTE = "${HOLE}";\n` }), ...Array.from({ length: 12 }, () => done())]);
    const { s, findings } = await rig.fix();
    expect([findings[0]!.status, rig.fake.pulls(rig.repo).length]).toEqual(["still_open", 0]);
    expect(s.report!.text).toContain("src/m1/note.ts:1");
    expect(sent(rig)).not.toMatch(/could read|other people/);
  });

  it("has no new comment on a public repo, whatever it says, and is not asked to word it better", async () => {
    const rig = await fixRig({ findings: [1], isPublic: true });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", `  // the caller asked for it by number only until now\n${ASKS}\n  res.json(item);`), done()]);
    const { pull, findings } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    expect(pull!.draft).toBe(false);
    expect(rig.fake.files(rig.repo, pull!.head)[handler(1)]).toContain(`${ASKS}\n`);
    expect(sent(rig)).not.toContain("by number only");
    // On a private one it is the project's own to read.
    const own = await fixRig({ findings: [1] });
    own.scripts.set("lead", [edit(handler(1), "  res.json(item);", `  // the caller asked for it by number only until now\n${ASKS}\n  res.json(item);`), done()]);
    await own.fix();
    expect(sent(own)).toContain("by number only");
  });

  it("is sent back for the name of a file or of a test", async () => {
    const rig = await fixRig({ findings: [1] });
    const [file, name] = ["src/m1/hacker.test.ts", 'it("does not let strangers in", () => {});\n'];
    rig.scripts.set("lead", [guard(1), call("write_file", { path: file, content: "export {};\n" }), call("write_file", { path: "src/m1/read.test.ts", content: name }), done(),
      call("delete_file", { path: file }), call("write_file", { path: "src/m1/read.test.ts", content: 'it("gives one to its owner", () => {});\n' }), done()]);
    const { findings } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    const back = rig.seen[4]!.messages;
    expect(back).toContain(`${file}: its name says "hacker"`);
    expect(back).toContain('src/m1/read.test.ts:1 says "strangers"');
    expect(sent(rig)).not.toMatch(/hacker|strangers/);
  });

  it("may go as it is on a private one", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", `  // An attacker is sent away.\n${ASKS}\n  res.json(item);`), done(), done(), done()]);
    const { findings, pull } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    expect(pull!.draft).toBe(false);
  });

  it("may not run a command that says it, in words or in a file, and is told why", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [
      call("run", { cmd: "echo exploit the zebra", why: "look" }), edit(handler(1), "  res.json(item);", LOUD_COMMENT), call("run", { cmd: "npm test", why: "look" }),
      edit(handler(1), "  // stops an attacker\n", ""), call("run", { cmd: "npm test", why: "look" }), done(),
    ]);
    const { findings } = await rig.fix();
    expect(findings[0]!.status).toBe("closed");
    expect(rig.seen[1]!.messages).toContain("Reword the command first");
    expect(rig.seen[3]!.messages).toContain("Reword these lines first: src/m1/read.ts:5");
    expect(rig.runner.runs.filter((x) => !x.wrapped).map((x) => x.commands)).toEqual([["npm test"]]);
    expect(sent(rig)).not.toMatch(/exploit|attacker/);
  });
});

describe("nothing that leaves", () => {
  it.each([[false], [true]])("says what was found, whether the repo is public (%s) or not", async (isPublic) => {
    const rig = await fixRig({ findings: [1], isPublic });
    rig.scripts.set("lead", [guard(1), done("The zebra can no longer read what is someone else's (auth.object).")]);
    const { branch, pull } = await rig.fix();
    expect(tells(sent(rig))).toEqual([]);
    expect(branch).toContain("project-upkeep");
    expect(pull!.title).toBe("Project upkeep");
  });
});
