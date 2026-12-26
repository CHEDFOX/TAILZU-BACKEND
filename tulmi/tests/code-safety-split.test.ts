/**
 * WHO FIXES WHAT (src/code/safety/split.ts): the groups follow from the files, no two parts can want the same one, nothing is left out, and the words of a part say nothing.
 */
import { describe, expect, it } from "vitest";
import { ACCEPTANCE, filesOf, globFor, GOAL, groupsOf, offLimits, PER_PART_MAX, toSplit, type Group } from "../src/code/safety/split.js";
import type { SafetyFinding } from "../src/code/safety/types.js";
import { GLOBS_MAX, globsOverlap, owns } from "../src/code/team/globs.js";
import { validateSplit } from "../src/code/team/split.js";
import { PARTS_MAX } from "../src/code/team/types.js";

const finding = (no: number, path: string, over: Partial<SafetyFinding> = {}): SafetyFinding => ({
  runId: "r", no, fp: `f${no}`, cls: "in.sql", severity: "now", confidence: "confirmed", reach: "anyone", gain: "everything", path, line: 3, lineTo: 3, blobSha: "", spanHash: "", title: "Zebra", how: "Zebra",
  impact: "", evidence: "", fix: "", must: "", trail: [], touches: [], by: "model", who: "xode", steps: [], also: [], status: "fixing", why: "", closure: null, ...over,
});
const none = { testsFor: () => [], tree: [] as string[] };
/** Every finding once, every file with one owner, and the team's own check content. */
function sound(groups: readonly Group[], list: readonly SafetyFinding[], files: readonly string[]) {
  expect(groups.flatMap((g) => g.findings).sort((a, b) => a - b)).toEqual(list.map((f) => f.no).sort((a, b) => a - b));
  for (const g of groups) for (const no of g.findings) for (const p of filesOf(list.find((f) => f.no === no)!, () => [])) expect(owns(toSplit([g]).parts[0]!.ownedPaths, p), `${no} owns ${p}`).toBe(true);
  for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) for (const x of a.paths) for (const y of b.paths) expect(globsOverlap(globFor(x), globFor(y)), `${x} and ${y}`).toBe(false);
  if (groups.length > 1) expect(validateSplit(toSplit(groups), { files: [...files] })).toMatchObject({ ok: true });
}

describe("groups", () => {
  it("is one group for one finding, and two for two that share no file", () => {
    const one = [finding(1, "src/a.ts")];
    expect(groupsOf(one, none)).toHaveLength(1);
    const two = [finding(1, "src/a.ts"), finding(2, "src/b.ts")];
    const g = groupsOf(two, none);
    expect(g.map((x) => x.paths)).toEqual([["src/a.ts"], ["src/b.ts"]]);
    sound(g, two, ["src/a.ts", "src/b.ts"]);
  });

  it("gives two findings of one file to one helper, and everything a third one ties to them", () => {
    const list = [finding(1, "src/a.ts"), finding(2, "src/a.ts"), finding(3, "src/c.ts"), finding(4, "src/x.ts", { touches: ["src/a.ts"], also: ["src/c.ts:9"], trail: [{ path: "src/door.ts", line: 1, note: "" }, { path: "src/end.ts", line: 2, note: "" }] })];
    const g = groupsOf(list, none);
    expect(g).toHaveLength(1);
    expect(g[0]!.findings).toEqual([1, 2, 3, 4]);
    expect(g[0]!.paths).toEqual(expect.arrayContaining(["src/a.ts", "src/c.ts", "src/x.ts", "src/end.ts"]));
    expect(g[0]!.paths).not.toContain("src/door.ts");
  });

  it.each([[12], [41]])("makes at most eight parts of %i findings, and forgets none", (n) => {
    const files = Array.from({ length: n }, (_, i) => `src/${["api", "web", "mail"][i % 3]}/f${i}.ts`);
    const list = files.map((p, i) => finding(i + 1, p));
    const g = groupsOf(list, none);
    expect(g.length).toBe(PARTS_MAX);
    sound(g, list, files);
    if (n <= PARTS_MAX * PER_PART_MAX) expect(Math.max(...g.map((x) => x.findings.length))).toBeLessThanOrEqual(PER_PART_MAX);
  });

  it("joins the smallest with the one in the nearest folder", () => {
    const files = [...Array.from({ length: 7 }, (_, i) => `pkg${i}/deep/a.ts`), "web/pages/one.ts", "web/pages/two.ts"];
    const g = groupsOf(files.map((p, i) => finding(i + 1, p)), none);
    expect(g).toHaveLength(8);
    expect(g.find((x) => x.paths.length === 2)!.paths.sort()).toEqual(["web/pages/one.ts", "web/pages/two.ts"]);
  });

  it("gives no helper a finding with more files than it may own: that one is nobody's part", () => {
    const many = Array.from({ length: GLOBS_MAX + 2 }, (_, i) => `src/m${i}/a.ts`);
    const list = [finding(1, "src/x/a.ts"), finding(2, many[0]!, { also: many.slice(1).map((p) => `${p}:3`) }), finding(3, "src/y/a.ts")];
    const g = groupsOf(list, none);
    expect(g.map((x) => [x.findings, x.part])).toEqual([[[1], true], [[3], true], [[2], false]]);
    expect(validateSplit(toSplit(g.filter((x) => x.part)), { files: list.map((f) => f.path) })).toMatchObject({ ok: true });
  });

  it("leaves out what has no room anywhere, and cuts no list of files short", () => {
    const list = Array.from({ length: PARTS_MAX + 2 }, (_, n) => { const own = Array.from({ length: 20 }, (_x, i) => `src/m${n}/f${i}.ts`); return finding(n + 1, own[0]!, { also: own.slice(1).map((p) => `${p}:3`) }); });
    const g = groupsOf(list, none);
    expect(g.filter((x) => x.part)).toHaveLength(PARTS_MAX);
    expect(g.filter((x) => !x.part)).toHaveLength(2);
    for (const x of g) expect(new Set(x.paths).size).toBe(20);
    expect(g.flatMap((x) => x.findings).sort((a, b) => a - b)).toEqual(list.map((f) => f.no));
  });

  it("takes a real [id] in a name for what it is", () => {
    const list = [finding(1, "app/[id]/page.tsx"), finding(2, "app/i/page.tsx"), finding(3, "app/(shop)/cart/page.tsx")];
    const g = groupsOf(list, none);
    sound(g, list, list.map((f) => f.path));
    expect(owns(toSplit(g).parts[0]!.ownedPaths, "app/[id]/page.tsx")).toBe(true);
    // Two names one pattern cannot keep apart go to one helper.
    const near = [finding(1, "app/[id]/page.tsx"), finding(2, "app/(id)/page.tsx")];
    expect(groupsOf(near, none)).toHaveLength(1);
  });

  it("keeps a package.json at the root with the one in a folder, which its name reaches too", () => {
    const list = [finding(1, "package.json"), finding(2, "x/package.json"), finding(3, "src/a.ts")];
    const g = groupsOf(list, none);
    expect(g.map((x) => x.findings)).toEqual([[1, 2], [3]]);
    sound(g, list, list.map((f) => f.path));
  });

  it("gives a helper the tests of its files, and room for one that is not there yet", () => {
    const tree = ["src/a.ts", "src/a.test.ts", "src/b.ts", "tests/all.test.ts"];
    const testsFor = (p: string) => (p === "src/a.ts" ? ["src/a.test.ts", "tests/all.test.ts"] : ["tests/all.test.ts"]);
    const g = groupsOf([finding(1, "src/a.ts"), finding(2, "src/b.ts")], { testsFor, tree });
    expect(g[0]!.paths).toEqual(["src/a.ts", "src/a.test.ts"]);
    expect(g[1]!.paths).toEqual(["src/b.ts", "src/b.test.ts"]);
    const py = groupsOf([finding(1, "app/pay.py")], { testsFor: () => [], tree: ["app/pay.py", "tests/test_user.py"] });
    expect(py[0]!.paths).toContain("tests/test_pay.py");
  });

  it("gives nobody a workflow or a file of keys", () => {
    expect(offLimits(".github/workflows/ci.yml")).toBe(true);
    expect(offLimits(".env")).toBe(true);
    const g = groupsOf([finding(1, "src/a.ts", { touches: [".github/workflows/ci.yml", ".env"] })], none);
    expect(g[0]!.paths).toEqual(["src/a.ts"]);
  });
});

describe("the parts", () => {
  it("say nothing of what was found, and wait for nobody", () => {
    const list = [finding(1, "src/a.ts"), finding(2, "src/b.ts")];
    const s = toSplit(groupsOf(list, none));
    expect(s.parts.map((p) => [p.id, p.title, p.goal, p.dependsOn])).toEqual([[1, "Upkeep 1", GOAL, []], [2, "Upkeep 2", GOAL, []]]);
    expect(s.parts[0]!.acceptance).toEqual(ACCEPTANCE);
    expect(JSON.stringify(s)).not.toMatch(/zebra|in\.sql|now/i);
  });
});
