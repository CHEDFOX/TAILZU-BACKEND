/**
 * WHO FIXES WHAT, DECIDED BY CODE (docs/code-safety.md). The ordinary split of a team asks a model (code/team/split.ts); here the parts follow from where the findings
 * are, so nobody is asked, and what comes out is held to the same check (`validateSplit`).
 *
 *   groupsOf(findings)  findings that share a file belong to one helper: the file a finding is in, the one its trail ends in, those its fix needs, every other
 *                       place of it, and the tests of those files. Then the smallest groups join the one in the nearest folder, until there are at most eight.
 *                       A helper owns GLOBS_MAX places at the most: what needs more, or finds no room, is nobody's part, and the job itself does it afterwards
 *   globFor(path)       a path as a pattern that matches it: a real `[id]` in a name is a set of letters to a matcher, so such signs stand for any one character
 *   toSplit(groups)     the parts, with words that say nothing about what was found. They end up in branches, merges and the list of jobs
 *
 * Pure: findings and paths in, parts out.
 */
import { isWorkflowPath } from "../policy.js";
import { isSecretPath, isTestPath } from "../project/lang.js";
import { GLOBS_MAX, globsOverlap } from "../team/globs.js";
import type { SplitReply } from "../team/split.js";
import { PARTS_MAX } from "../team/types.js";
import type { SafetyFinding } from "./types.js";

export interface Group { findings: number[]; paths: string[]; title: string; goal: string; acceptance: string[]; share: number; /** A helper may have it; else it is the job's own. */ part: boolean }

/** Findings one helper is given, unless more of them share a file. */
export const PER_PART_MAX = 8;

export const GOAL = "Make the changes in your list, and nothing else.";
export const ACCEPTANCE: readonly string[] = [
  "Every item in your list holds.",
  "Add a test for the right behaviour where the project has tests. Name it for what is right, not for what was wrong.",
];

export const globFor = (path: string): string => path.replace(/[[\]{}()*!\\]/g, "?");

const dirOf = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const nameOf = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const stemOf = (p: string): string => nameOf(p).replace(/\.[^.]+$/, "");
/** "src/a.ts:12" is a place in src/a.ts. */
export const pathOfPlace = (at: string): string => at.replace(/:\d+$/, "");

/** Whether a test is one file's own: it is named after it. A test that covers half the project would make one group of everything. */
const namedFor = (test: string, path: string): boolean => {
  const stem = stemOf(path).toLowerCase();
  return stemOf(test).toLowerCase().replace(/[._-]?(?:test|spec)s?$/, "").replace(/^test_/, "") === stem;
};

/** A file nobody's job may change. */
export const offLimits = (path: string): boolean => isWorkflowPath(path) || isSecretPath(path);

/** The files a finding's fix may need, the most important first. */
export function filesOf(f: Pick<SafetyFinding, "path" | "trail" | "touches" | "also">, testsFor: (path: string) => readonly string[]): string[] {
  const own = [f.path, ...f.also.map(pathOfPlace), ...(f.trail.length ? [f.trail[f.trail.length - 1]!.path] : []), ...f.touches].filter((p) => p && !offLimits(p));
  const tests = own.flatMap((p) => testsFor(p).filter((t) => namedFor(t, p)));
  return [...new Set([...own, ...tests])];
}

/** Where a test of this file would go that has none, as the project places its tests; null when it has none to go by. */
function newTest(path: string, tests: readonly string[]): string | null {
  if (isTestPath(path)) return null;
  const ext = /\.([^./]+)$/.exec(path)?.[1] ?? "";
  if (/^(?:[cm]?[jt]sx?)$/.test(ext)) {
    const like = tests.find((t) => dirOf(t) === dirOf(path) && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(t)) ?? tests.find((t) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(t));
    if (!like) return null;
    const mark = /\.(test|spec)\.[^.]+$/.exec(like)![1];
    const beside = tests.some((t) => t !== like && namedFor(t, path)) || !/(?:^|\/)(?:tests?|__tests__|spec)\//.test(like);
    return `${beside ? (dirOf(path) ? `${dirOf(path)}/` : "") : `${dirOf(like)}/`}${stemOf(path)}.${mark}.${ext.replace(/x$/, "")}`;
  }
  if (ext === "py") {
    const like = tests.find((t) => /(?:^|\/)test_[^/]+\.py$/.test(t));
    return like ? `${dirOf(like) ? `${dirOf(like)}/` : ""}test_${stemOf(path)}.py` : null;
  }
  return null;
}

/** How many folders two groups have in common, at their nearest files. */
function nearness(a: readonly string[], b: readonly string[]): number {
  const dirs = (l: readonly string[]) => [...new Set(l.map(dirOf))].map((d) => (d ? d.split("/") : []));
  let best = 0;
  for (const x of dirs(a)) for (const y of dirs(b)) {
    let n = 0;
    while (n < x.length && n < y.length && x[n] === y[n]) n++;
    // Two files of one folder are nearer than two whose folders only start alike.
    best = Math.max(best, n * 2 + (x.length === n && y.length === n ? 1 : 0));
  }
  return best;
}

/** Two sets of paths that patterns cannot keep apart: the same file, or names that one pattern reaches both of (`package.json` at the root, and in a folder). */
function meet(a: readonly string[], b: readonly string[]): boolean {
  const has = new Set(a);
  if (b.some((p) => has.has(p))) return true;
  const wide = (p: string) => !p.includes("/") || globFor(p) !== p;
  return a.some((x) => b.some((y) => (wide(x) || wide(y)) && globsOverlap(globFor(x), globFor(y))));
}

interface Bag { findings: number[]; paths: string[] }
const join = (a: Bag, b: Bag): Bag => ({ findings: [...a.findings, ...b.findings].sort((x, y) => x - y), paths: [...new Set([...a.paths, ...b.paths])] });

export function groupsOf(list: readonly SafetyFinding[], o: { testsFor(path: string): readonly string[]; tree: readonly string[] }): Group[] {
  const bags: Bag[] = [];
  for (const f of [...list].sort((a, b) => a.no - b.no)) {
    let mine: Bag = { findings: [f.no], paths: filesOf(f, (p) => o.testsFor(p)) };
    // Everything it meets becomes one with it, and what that brings along is looked at again.
    for (let i = bags.findIndex((b) => meet(b.paths, mine.paths)); i >= 0; i = bags.findIndex((b) => meet(b.paths, mine.paths))) mine = join(bags.splice(i, 1)[0]!, mine);
    bags.push(mine);
  }

  // Cut short, a list of places would leave a helper with a file it may not touch, and a finding it cannot put right.
  const left = bags.filter((b) => b.paths.length > GLOBS_MAX);
  for (const b of left) bags.splice(bags.indexOf(b), 1);
  const size = (b: Bag): number => b.findings.length;
  while (bags.length > PARTS_MAX) {
    const least = Math.min(...bags.map(size));
    // Of the smallest, the one that has another nearest to it goes first; when none has room for so many findings, room for the files is enough.
    let pick: { small: Bag; to: Bag; near: number } | null = null;
    for (const most of [PER_PART_MAX, Infinity]) {
      const smallest: Bag[] = pick ? [] : bags.filter((b) => size(b) === least);
      for (const small of smallest) {
        for (const to of bags) {
          if (to === small || size(to) + least > most || to.paths.length + small.paths.length > GLOBS_MAX) continue;
          const near = most === Infinity ? 0 : nearness(to.paths, small.paths);
          if (!pick || near > pick.near || (near === pick.near && size(to) < size(pick.to))) pick = { small, to, near };
        }
      }
    }
    const small: Bag = pick?.small ?? bags.find((b) => size(b) === least)!;
    bags.splice(bags.indexOf(small), 1);
    if (pick) bags.splice(bags.indexOf(pick.to), 1, join(pick.to, small)); else left.push(small);
  }

  bags.sort((a, b) => a.findings[0]! - b.findings[0]!);
  // A helper writes only files of its own, so a test it has yet to make is given to it here, where no other part could want it.
  const tests = o.tree.filter((p) => isTestPath(p));
  const there = new Set(o.tree);
  if (tests.length) {
    for (const b of bags) {
      for (const p of [...b.paths]) {
        if (b.paths.some((t) => t !== p && isTestPath(t) && namedFor(t, p))) continue;
        const t = b.paths.length < GLOBS_MAX ? newTest(p, tests) : null;
        if (t && !there.has(t) && ![...bags, ...left].some((x) => x !== b && meet(x.paths, [t]))) b.paths = [...new Set([...b.paths, t])];
      }
    }
  }
  return [...bags, ...left].map((b, i) => ({
    findings: b.findings, paths: b.paths, title: `Upkeep ${i + 1}`, goal: GOAL, acceptance: [...ACCEPTANCE], share: b.findings.length, part: i < bags.length,
  }));
}

/** The groups a helper may have, as a team's parts: part k is groups[k - 1], and none waits for another. */
export function toSplit(groups: readonly Group[]): SplitReply {
  return {
    parts: groups.map((g, i) => ({
      id: i + 1, title: g.title, goal: g.goal, ownedPaths: [...new Set(g.paths.map(globFor))], dependsOn: [], acceptance: g.acceptance, budgetShare: g.share,
    })),
  };
}
