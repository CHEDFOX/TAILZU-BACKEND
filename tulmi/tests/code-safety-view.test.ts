/**
 * The page of a safety check (src/code/safety/view.ts): what a yes is for, a run whose job is over put right, the rows summed up, and the page,
 * a finding and the coverage made from them, for the app and as lines for a terminal.
 */
import { describe, expect, it } from "vitest";
import { close, giveUp, newFile } from "../src/code/safety/ledger.js";
import { MemorySafetyStore } from "../src/code/safety/store.js";
import type { LensId, SafetyFile } from "../src/code/safety/types.js";
import {
  canCarryOn, coverageLines, coverageOf, estimateWords, fileOutcome, findingLines, findingOf, fixable, FIX_MAX, gapsShown, linesOf, NEVER_MS, pageOf, parsePicks, picked, readoutOf, reconcile, rowOf, worst,
} from "../src/code/safety/view.js";
import { UNPROVEN } from "../src/code/safety/words.js";
import { FINDINGS, MANY, READOUT, SAFETY_ONE, SAFETY_PAGES, safetyFinding, safetyRun } from "../scripts/bots-render/samples/safety.js";

const project = { id: "p", name: "shop-api", branch: "main", isPublic: false };

describe("picks", () => {
  it("numbers, ranges and the words between them", () => {
    const table: Array<[string, number[] | null]> = [
      ["1 2 5-7", [1, 2, 5, 6, 7]], ["3,1,3", [1, 3]], ["#2 and #4", [2, 4]], ["5 - 7", [5, 6, 7]], ["1\u20133", [1, 2, 3]], ["1; 2 & 3", [1, 2, 3]],
      ["", null], ["  ", null], ["7-5", null], ["0", null], ["12", null], ["1-99999", null], ["two", null], ["1.5", null], ["-3", null], ["1-", null], ["1 or 2", null],
    ];
    for (const [text, want] of table) expect(parsePicks(text, 11), text).toEqual(want);
    expect(parsePicks(Array(401).fill("1").join(" "), 11)).toBeNull();
  });

  it("words, numbers and ticks are the same yes; what is not ours to fix is left out", () => {
    expect(picked("now", FINDINGS)).toEqual({ ok: [1, 2] });
    expect(picked("Now, soon", FINDINGS)).toEqual({ ok: [1, 2, 3, 4, 5] });
    expect(picked("all", FINDINGS)).toEqual({ ok: [1, 2, 3, 4, 5, 6, 7] });
    expect(picked("now 6-8", FINDINGS)).toEqual({ ok: [1, 2, 6, 7] });
    expect(picked([4, 1, 1, 8], FINDINGS)).toEqual({ ok: [1, 4] });
    expect(picked({ "1": true, "2": false, "4": true }, FINDINGS)).toEqual({ ok: [1, 4] });
  });

  it("a no that says why", () => {
    for (const none of [undefined, null, 3, "", "please", [], ["1"], [1.5], {}, { x: true }, "now please"]) expect(picked(none, FINDINGS), JSON.stringify(none)).toMatchObject({ code: "no_picks" });
    expect(picked("1 12", FINDINGS)).toEqual({ code: "no_picks", message: "There is no number 12 in this check." });
    expect(picked([1, 99], FINDINGS)).toEqual({ code: "no_picks", message: "There is no number 99 in this check." });
    expect(picked("8 9", FINDINGS)).toMatchObject({ code: "nothing_for_xode" });
    expect(picked([11], FINDINGS)).toEqual({ code: "no_picks", message: "None of these is open any more." });
    expect(picked("all", MANY)).toMatchObject({ code: "too_many", message: "That is more than I can fix in one go. Pick 40 or fewer." });
  });

  it("the worst: now before soon, only Xode's and open, as many as one fix takes", () => {
    const rows = MANY.map((f) => rowOf(f));
    const best = worst(rows);
    expect(best).toHaveLength(FIX_MAX);
    expect(picked(best, MANY)).toEqual({ ok: best });
    expect(best).not.toContain(9);
    expect(worst(FINDINGS.map((f) => rowOf(f)))).toEqual([1, 2, 3, 4, 5]);
    expect(FINDINGS.filter(fixable).map((f) => f.no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("one that was changed and waits for a look is not ticked again unasked, but can be picked", () => {
    const list = FINDINGS.map((f) => (f.no === 2 ? { ...f, status: "still_open" as const, why: UNPROVEN, closure: { state: "unsure" as const, how: "model" as const, sha: "x", why: UNPROVEN, at: 1 } } : f));
    expect(worst(list.map((f) => rowOf(f)))).toEqual([1, 3, 4, 5]);
    expect(picked([2], list)).toEqual({ ok: [2] });
    const p = pageOf({ project, run: safetyRun({ status: "checked", fixJobId: "j", fixBranch: "b" }), findings: list.filter((f) => f.no < 4), readout: READOUT });
    expect(p.headline).toBe("1 changed and waiting for your look and 2 not picked yet.");
    expect(p.groups.flatMap((g) => g.rows).find((r) => r.no === 2)).toMatchObject({ changed: true, statusWords: UNPROVEN });
  });
});

describe("a run whose job is over", () => {
  const setup = async (status: "starting" | "auditing" | "fixing", jobId: string | null) => {
    const store = new MemorySafetyStore();
    const made = await store.createRun({ userId: "u", projectId: "p", branch: "main", isPublic: false, estimate: safetyRun().estimate! });
    const run = (await store.patchRun(made.id, { status, ...(status === "fixing" ? { fixJobId: jobId } : { auditJobId: jobId }) }))!;
    const ended: string[] = [];
    const go = (job: Record<string, unknown> | null, later = 0) =>
      reconcile({ store, job: async () => (job ? { id: "j", agent: true, createdAt: run.updatedAt, reason: "", ...job } : null) as never, cancel: async (id) => { ended.push(id); }, now: run.updatedAt + later }, run);
    return { store, run, go, ended };
  };

  it("one that is going, waiting or parked is left alone", async () => {
    for (const state of ["queued", "running", "waiting"]) {
      const x = await setup("auditing", "j");
      expect((await x.go({ state }, NEVER_MS * 5)).status, state).toBe("auditing");
    }
  });

  it("over: a check is stopped with the reason kept, a fix is checked with the rest still open", async () => {
    const a = await setup("auditing", "j");
    expect(await a.go({ state: "failed", reason: "broke" })).toMatchObject({ status: "stopped", reason: "broke", version: a.run.version + 1 });
    for (const [state, why] of [["cancelled", "You stopped the fix before it got to this."], ["failed", "The fix ended before this was done."]] as const) {
      const x = await setup("fixing", "j");
      await x.store.putFindings(x.run.id, [{ ...safetyFinding(1, "auth.object", "a.ts", 1), fp: "1".repeat(32) }, { ...safetyFinding(2, "auth.object", "b.ts", 1), fp: "2".repeat(32) }]);
      await x.store.patchFinding(x.run.id, 1, { status: "fixing" });
      expect((await x.go({ state })).status).toBe("checked");
      expect((await x.store.findings(x.run.id)).map((f) => [f.status, f.why])).toEqual([["still_open", why], ["open", ""]]);
    }
  });

  it("never came, or never handed over: only after ten minutes, and that job is ended first", async () => {
    const none = await setup("starting", null);
    expect((await none.go(null, NEVER_MS - 1)).status).toBe("starting");
    expect((await none.go(null, NEVER_MS + 1)).status).toBe("stopped");
    const left = await setup("auditing", "j");
    expect((await left.go({ state: "queued", agent: false }, NEVER_MS - 1)).status).toBe("auditing");
    expect((await left.go({ state: "queued", agent: false }, NEVER_MS + 1)).status).toBe("stopped");
    expect(left.ended).toEqual(["j"]);
  });

  it("one that moved on in the meantime is given back as it is now", async () => {
    const x = await setup("auditing", "j");
    await x.store.patchRun(x.run.id, { status: "ready", version: x.run.version + 1 });
    expect(await x.go({ state: "done" })).toMatchObject({ status: "ready", version: x.run.version + 1 });
    const y = await setup("auditing", "j");
    await y.store.patchRun(y.run.id, { auditJobId: "another" });
    expect(await y.go({ state: "cancelled" })).toMatchObject({ status: "auditing", auditJobId: "another" });
  });
});

const file = (path: string): SafetyFile => ({ ...newFile("r", { path, type: "blob", sha: "a".repeat(40), size: 900 }), swept: true, heat: 1 });
const readAll = (f: SafetyFile, depth: "close" | "once"): SafetyFile => {
  giveUp([f], "not_reached");
  for (const [lens, m] of Object.entries(f.lens)) { delete m!.gap; for (let w = 0; w < m!.need; w += 1) close(f, lens as LensId, w, { model: "m", depth, unsure: [] }); }
  return f;
};

describe("the rows, summed up", () => {
  it("counts what was read closely, once, not at all, and says whether there is a rest", () => {
    const left = file("src/c.ts");
    giveUp([left], "not_reached");
    const files = [readAll(file("src/a.ts"), "close"), readAll(file("src/b.ts"), "once"), left];
    const out = readoutOf(safetyRun(), files)!;
    expect(out.read).toMatchObject({ files: 3, read: 2, closely: 1, once: 1, notReached: 1 });
    expect(out.rest).toBe(true);
    expect(left.lens.access!.gap).toBe("not_reached");
    expect(readoutOf(safetyRun(), files.slice(0, 2))!.rest).toBe(false);
    expect(readoutOf(safetyRun(), [])).toBeNull();
    expect(files.map((f) => fileOutcome(safetyRun(), f))).toEqual(["Read closely.", "Read once.", "Not all of it was read: I did not get to it."]);
  });

  it("a file of the program that could not be read is named; what no reading sees comes last", () => {
    const shown = gapsShown([...READOUT.gaps, ...Array.from({ length: 14 }, (_, i) => ({ code: "unsure" as const, what: `src/x${i}.ts: Keys in the code`, n: 1 }))]);
    expect(shown.unread).toEqual([{ path: "src/legacy/pay.php", why: "too big" }, { path: "src/legacy/reports.php", why: "too big" }, { path: "src/a.js", why: "holds a key I could not cover" }]);
    expect(shown.gaps.filter((g) => g.includes("could not tell about"))).toHaveLength(12);
    expect(shown.gaps).toContain('And 3 more files. The whole list is under "What was read".');
    expect(shown.gaps.at(-1)).toBe("Other branches.");
  });
});

describe("the page", () => {
  it("before a check: how long and how much of the month, and what it will not cover", () => {
    const e = { files: 418, chars: 1, calls: 1, minutes: 20, paise: 1000 };
    expect(estimateWords(e, { plan: null, mayPaise: 5000 }).covers).toBeUndefined();
    expect(estimateWords(e, { plan: null, mayPaise: 610 }).covers).toBe("This will cover about 60% of the project. The most exposed files go first.");
    expect(estimateWords(e, { plan: null, mayPaise: 0 }).covers).toContain("about 5%");
    expect(SAFETY_PAGES.empty).toMatchObject({ headline: "There is no code to read yet.", can: { start: false } });
  });

  it("what each state can do", () => {
    const can = (s: keyof typeof SAFETY_PAGES) => Object.entries(SAFETY_PAGES[s].can).filter(([, on]) => on).map(([k]) => k);
    expect(can("new")).toEqual(["start"]);
    expect(can("working")).toEqual(["stop"]);
    expect(can("many")).toEqual(["fix", "again"]);
    expect(can("none")).toEqual(["again"]);
    expect(can("partial")).toEqual(["fix", "carryOn", "again"]);
    expect(can("stopped")).toEqual(["fix", "carryOn", "again"]);
    expect(can("fixing")).toEqual(["stop"]);
    expect(can("checked")).toEqual(["fix", "again"]);
  });

  it("sorts by how bad, keeps the person's own and the ones set aside apart, and counts each finding once", () => {
    const p = SAFETY_PAGES.many;
    expect(p.groups.map((g) => [g.words, g.rows.map((r) => r.no)])).toEqual([["Fix now", [1, 2]], ["Fix soon", [3, 4, 5]], ["Worth fixing", [6]], ["Good to know", [7]]]);
    expect([p.yours.map((r) => r.no), p.aside.map((r) => r.no)]).toEqual([[8, 9], [10, 11]]);
    expect(p.headline).toBe("9 things to look at.");
    const all = [...SAFETY_PAGES.huge.groups.flatMap((g) => g.rows), ...SAFETY_PAGES.huge.yours, ...SAFETY_PAGES.huge.aside].map((r) => r.no);
    expect(new Set(all).size).toBe(300);
  });

  it("says that money ran out, that models stopped, and what a merge changed", () => {
    expect(SAFETY_PAGES.partial.notes).toContain("I read 231 of 418 files before this check's share of your month ran out. Here is what I found so far.");
    const down = pageOf({ project, run: safetyRun(), findings: [], readout: { ...READOUT, gaps: [{ code: "model_down", what: "", n: 6 }] } });
    expect(down.notes).toContain("The models I use stopped answering, so 6 files were not read.");
    expect(SAFETY_PAGES.merged.groups[0]!.rows.map((r) => r.status)).toEqual(["merged_changed", "merged"]);
    expect(SAFETY_PAGES.merged.notes).toContain("The branch changed after I checked it, and was merged. Check again to be sure.");
  });

  it("with its rows gone, it has the numbers that were kept, and nothing to carry on with", () => {
    const run = safetyRun({ counts: { files: 9, read: 7, rulesOnly: 2, unread: 0, notReached: 0 } as never });
    const p = pageOf({ project, run, findings: FINDINGS, readout: null });
    expect(p.coverage).toMatch(/^I read 7 of 9 files\./);
    expect(p.can.carryOn).toBe(false);
    expect(canCarryOn(safetyRun({ status: "stopped", sha: "" }), null)).toBe(true);
    expect(coverageOf(run, null, { files: [], total: 0, page: 1 }).summary[1]).toMatch(/kept for 30 days/);
  });
});

describe("a finding, and what was read", () => {
  it("what can be done with it follows whose it is and how it stands", () => {
    const can = (no: number, status: "ready" | "fixing" = "ready") => findingOf(safetyRun({ status }), FINDINGS[no - 1]!, { lines: null, why: "" }).can;
    expect(can(1)).toEqual({ dismiss: true, undo: false, done: false });
    expect(can(8)).toEqual({ dismiss: true, undo: false, done: true });
    expect(can(10)).toEqual({ dismiss: false, undo: true, done: false });
    expect(can(11)).toEqual({ dismiss: false, undo: true, done: false });
    expect(can(1, "fixing")).toEqual({ dismiss: false, undo: false, done: false });
  });

  it("after a fix it says how that was found out", () => {
    const at = (how: "rule" | "model", state: "closed" | "still_open") => findingOf(safetyRun(), { ...FINDINGS[0]!, closure: { state, how, sha: "x", why: "", at: 1 } }, { lines: null, why: "" }).closure;
    expect(at("rule", "closed")).toBe("A rule looked again and it is gone.");
    expect(at("model", "closed")).toBe("Another model read it again on the branch and couldn't get back in.");
    expect(at("model", "still_open")).toBe("Looked at again on the branch, and it is not closed.");
  });

  it("every class has its line, whether it was looked at or does not apply", () => {
    const files = [readAll(file("src/a.ts"), "once")];
    const run = safetyRun({ whole: { "chain.cross": { state: "looked", n: 3, of: 4 } } });
    const p = coverageOf(run, readoutOf(run, files), { files, total: 1, page: 1 });
    expect(p.classes).toHaveLength(37);
    for (const c of p.classes) expect(c.outcome, c.name).toMatch(/^(Looked for in 1 file|Looked at|Not looked|Does not apply: ).*\.$/);
    expect(p.classes.map((c) => c.outcome)).toContain("Looked at. 3 of 4 paths read in one view.");
    expect(coverageLines(p)[2]).toBe("WHAT I LOOKED FOR");
  });
});

describe("the terminal", () => {
  it("numbers, columns in line, what became of each, and what is next", () => {
    const { lines, choices } = linesOf(SAFETY_PAGES.many);
    const rows = lines.filter((l) => /^ {3}\d {2}/.test(l) && l.includes("Confirmed"));
    expect(new Set(rows.slice(0, 2).map((l) => l.indexOf("Confirmed"))).size).toBe(1);
    expect(lines).toEqual(expect.arrayContaining(["FIX NOW", "YOURS TO DO", "NOT COVERED", "LOOKED AT AND SET ASIDE", "      You set this aside: only our own app calls this."]));
    expect(choices.map((c) => c.id)).toEqual(["fix:1 2 3 4 5", "choose", "look", "cover", "again", "later"]);
    expect(choices[0]!.words).toBe("Fix the 5 marked fix now and fix soon");
    expect(linesOf(SAFETY_PAGES.huge).choices[0]!.words).toBe("Fix the worst 40");
    // What only the person can do ends it, and is not there before a check has a result.
    expect(lines[lines.length - 1]).toMatch(/^ {6}- Ask a person who tests security\./);
    expect(lines).toContain("OUTSIDE THE CODE");
    expect(linesOf(SAFETY_PAGES.working).lines).not.toContain("OUTSIDE THE CODE");
    expect(linesOf(SAFETY_PAGES.working).lines).toEqual(expect.arrayContaining(["  [x] Read the project", "  [>] Look for ways in", "  [ ] Write it up", "  231 of 418 files read"]));
    expect(linesOf(SAFETY_PAGES.stopped).choices.map((c) => c.words)).toContain("Carry on");
    expect(linesOf(SAFETY_PAGES.public).lines.at(-1)).toMatch(/^This repository is public\./);
  });

  it("one finding: its lines with the one that matters marked, and steps in place of a change when it is the person's", () => {
    expect(findingLines(SAFETY_ONE.fix).find((l) => l.startsWith(">"))).toContain("41  ");
    const yours = findingLines(SAFETY_ONE.yours);
    expect(yours).toEqual(expect.arrayContaining(["WHAT TO DO", "I don't show these lines: they hold a key."]));
    expect(yours).not.toContain("WHAT I'D CHANGE");
  });
});
