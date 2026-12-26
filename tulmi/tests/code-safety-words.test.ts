/**
 * What /safety says (src/code/safety/words.ts): every sentence plain, no promise about a project, no amount of money, a word for every reason
 * something was not read, and a line about what was read on every result.
 */
import { describe, expect, it } from "vitest";
import * as W from "../src/code/safety/words.js";
import { CLASS_IDS, type FindingStatus, type Gap, type GapCode, type SafetyFinding } from "../src/code/safety/types.js";
import { coverageLines, findingLines, linesOf } from "../src/code/safety/view.js";
import { FINDINGS, SAFETY_COVER, SAFETY_ONE, SAFETY_PAGES } from "../scripts/bots-render/samples/safety.js";

/** Every string in a value. */
const texts = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(texts) : v && typeof v === "object" ? Object.values(v).flatMap(texts) : []);
const f = (o: Partial<SafetyFinding> = {}): SafetyFinding => ({ ...FINDINGS[0]!, ...o });

const FILE_CODES: GapCode[] = [
  "secret_file", "secret_unmasked", "too_big", "vendored", "generated", "binary", "submodule", "lfs", "link", "missing", "lockfile",
  "not_reached", "model_down", "weak_answer", "leads_cap", "held_lines", "prompt_withheld", "unsure",
];
const CODES: GapCode[] = [
  ...FILE_CODES, "tree_cut", "files_cap", "findings_cap", "history_old", "history_cut", "history_rate", "lock_unsupported", "lock_unread", "deps_unreachable", "deps_cap",
  "chain_skipped", "no_threat_model", "always_live", "always_settings", "always_branches",
];
const STATUSES: Array<FindingStatus | "merged" | "merged_changed"> = ["open", "fixing", "closed", "still_open", "refuted", "dismissed", "yours_done", "merged", "merged_changed"];
const READS: Array<W.Read | null> = [
  null, { files: 0, read: 0, rulesOnly: 0, unread: 0, notReached: 0 }, { files: 1, read: 1, rulesOnly: 0, unread: 0, notReached: 0, closely: 1, once: 0 },
  { files: 1204, read: 900, rulesOnly: 200, unread: 4, notReached: 100, closely: 100, once: 800 }, { files: 3, read: 0, rulesOnly: 1, unread: 1, notReached: 1 },
];

/** Everything the file can say, with each of its reasons and states. */
const said = (): string[] => [
  ...texts(Object.values(W).filter((v) => typeof v !== "function")),
  W.beforeWords("shop", { files: 3, minutes: "about 2 minutes", share: "a little of this month's usage" }), W.coversWords(60), W.olderWords("3 weeks ago", 2), W.olderWords("today", 0),
  W.progressWords(1, 2), W.foundWords(0), W.foundWords(1), W.foundWords(1200), W.setAsideWords(2),
  ...[{ closed: 0, looks: 0, changed: 0, open: 0, left: 0 }, { closed: 2, looks: 1, changed: 2, open: 1, left: 3 }].map(W.checkedWords), ...READS.map(W.coverageWords), W.moneyOut(2, 9), W.modelsDown(1), W.modelsDown(4), W.changedFirst(1), W.changedFirst(2),
  ...["", "You stopped this job.", "no_access: gone", "TypeError: x"].flatMap((r) => [W.stoppedWords(r, "shop", { some: true }), W.stoppedWords(r, "shop", { some: false })]),
  ...CODES.flatMap((code) => [{ code, what: "", n: 1 }, { code, what: "", n: 7 }, { code, what: "src/a.ts", n: 1 }] satisfies Gap[]).map(W.gapWords), ...CODES.map(W.fileGapWords),
  W.unsureWords("src/a.ts", ["Someone else's data"]), W.andMore(1), W.andMore(2), W.alsoWords(1), W.alsoWords(5), W.fixEnded(true), W.fixEnded(false), W.noFinding("9"), W.tooMany(40),
  ...STATUSES.flatMap((s) => ["", "it moved"].map((why) => W.statusWords(f({ why }), s))),
  ...(["confirmed", "likely"] as const).flatMap((confidence) => (["rule", "model"] as const).flatMap((by) => ["", "the order"].map((evidence) => W.sureWords(f({ confidence, by, evidence, judge: undefined }))))),
];
const shown = (): string[] => [
  ...texts(SAFETY_PAGES), ...texts(SAFETY_ONE), ...texts(SAFETY_COVER), ...Object.values(SAFETY_PAGES).flatMap((p) => texts(linesOf(p))),
  ...Object.values(SAFETY_ONE).flatMap(findingLines), ...coverageLines(SAFETY_COVER),
];

describe("the words of a safety check", () => {
  it("never promise anything about a project, and never name an amount", () => {
    for (const s of [...said(), ...shown()]) {
      expect(s).not.toMatch(/\bsecure[ds]?\b|\bsecurely\b|safe now|100 ?%|hacker|unhackable|bulletproof|guarantee|fully protected|all clear/i);
      expect(s).not.toMatch(/[₹$€]|\brupees?\b|\bdollars?\b|\bpaise\b|\bcredits?\b/i);
    }
  });

  it("are plain: no long dash, no picture, nothing left unfilled, no two full stops", () => {
    for (const s of [...said(), ...shown()]) {
      expect(s).not.toMatch(/\u2014|\p{Extended_Pictographic}/u);
      expect(s).not.toMatch(/undefined|null|NaN|\[object|\$\{/);
      expect(s).not.toMatch(/[^.]\.\.(?!\.)|\.\s+\.|\s{2,}[a-z]+\s+\.$/);
    }
  });

  it("count in people's words", () => {
    expect([W.many(1, "file"), W.many(0, "file"), W.many(1204, "file")]).toEqual(["1 file", "0 files", "1,204 files"]);
    expect([W.listed([]), W.listed(["a"]), W.listed(["a", "b"]), W.listed(["a", "b", "c"])]).toEqual(["", "a", "a and b", "a, b and c"]);
    expect(W.foundWords(1)).toBe("1 thing to look at.");
    expect(W.checkedWords({ closed: 2, looks: 0, changed: 0, open: 1, left: 3 })).toBe("2 closed, 1 still open and 3 not picked yet.");
    expect(W.checkedWords({ closed: 1, looks: 2, changed: 0, open: 0, left: 0 })).toBe("1 closed and 2 look closed.");
    expect(W.checkedWords({ closed: 0, looks: 1, changed: 0, open: 0, left: 0 })).toBe("1 looks closed.");
    expect(W.checkedWords({ closed: 0, looks: 1, changed: 3, open: 1, left: 0 })).toBe("1 looks closed, 3 changed and waiting for your look and 1 still open.");
  });

  it("every result says what was read, and none says it finds everything", () => {
    expect(W.coverageWords(READS[3]!)).toBe("I read 900 of 1,204 files: 100 closely, 800 once. 200 more were checked by rules, not read: tests, docs, styles and the like. 4 could not be read. I did not get to 100. No check finds everything.");
    expect(W.coverageWords(READS[2]!)).toBe("I read 1 of 1 file: all of them closely. I read every file I could reach. No check finds everything.");
    expect(W.coverageWords(null)).toBe("I stopped before I could list the files, so nothing was read.");
    for (const [name, p] of Object.entries(SAFETY_PAGES)) {
      if (p.state === "new" || p.steps) { expect(p.coverage, name).toBe(W.CANT_SEE); continue; }
      expect(p.coverage, name).toMatch(/^I read [\d,]+ of [\d,]+ files.*No check finds everything\.$/);
      expect(linesOf(p).lines, name).toContain(p.coverage);
      expect(p.gaps.slice(-3), name).toEqual(["Your live site and what it is running.", "Settings at your host, your cloud and GitHub.", "Other branches."]);
    }
    // Nothing found is said of what was read, never of the project.
    expect(SAFETY_PAGES.none.headline).toBe("I found nothing that needs fixing in what I read.");
  });

  it("have a sentence for every reason something was not looked at", () => {
    for (const code of CODES) {
      for (const g of [{ code, what: "", n: 3 }, { code, what: "src/a.ts", n: 1 }]) expect(W.gapWords(g), code).toMatch(/^\S.*\.$/);
      expect(W.gapWords({ code, what: "", n: 3 }), code).not.toContain(code.includes("_") ? code : "\u0000");
    }
    for (const code of FILE_CODES) expect(W.fileGapWords(code), code).not.toBe("not looked at");
    expect(W.gapWords({ code: "too_big", what: "src/a.php", n: 1 })).toBe("src/a.php: too big.");
  });

  it("say how sure, and what it rests on", () => {
    expect(W.sureWords(f({ by: "rule", evidence: "It has the shape of a live key" }))).toBe("Confirmed. A rule proved it. It has the shape of a live key.");
    expect(W.sureWords(f({ evidence: "" }))).toBe("Confirmed. A second model tried and could not break it.");
    expect(W.sureWords(f({ confidence: "likely", judge: undefined, evidence: "your host's settings" }))).toBe("Likely. It depends on something I can't see here: your host's settings. Not checked by a second model.");
    expect(W.sureWords(f({ reach: "none" }))).toMatch(/I could not see how it is reached\.$/);
  });

  it("a change that code can't prove right waits for a look, and isn't called still open", () => {
    const at = (why: string, state: "unsure" | "open" = "unsure") => f({ status: "still_open", why, closure: { state, how: "model", sha: "x", why, at: 1 } });
    expect(W.isChanged(at(W.UNPROVEN))).toBe(true);
    expect(W.statusWords(at(W.UNPROVEN))).toBe(W.UNPROVEN);
    // One that somebody could still get in by, or that nobody read, is as open as it was.
    for (const x of [at("Another model could still get in.", "open"), at("Nobody could be asked."), at(W.UNPROVEN, "open")]) expect(W.isChanged(x)).toBe(false);
    expect(W.statusWords(at("Nobody could be asked."))).toBe("Still open. Nobody could be asked.");
  });

  it("a closed one is not protected until it is merged, and a key someone says they replaced was not checked", () => {
    const by = (how: "rule" | "model") => f({ closure: { state: "closed", how, sha: "x", why: "", at: 1 } });
    expect(W.statusWords(by("rule"), "closed")).toBe("Closed on the branch. Merge it to be protected.");
    // A model's word is a good sign, not a proof; and one that does not say what it rests on is no proof either.
    for (const x of [by("model"), f()]) expect(W.statusWords(x, "closed")).toBe("Looks closed on the branch: another model tried and couldn't get back in. Read the change, then merge it.");
    expect(W.statusWords(f(), "merged_changed")).toBe("Merged, but it changed after I checked.");
    expect(W.statusWords(f({ cls: "secret.history", who: "person" }), "yours_done")).toBe("You said this is done. I can't check it from here.");
    expect(W.statusWords(f({ cls: "infra.config", who: "person" }), "yours_done")).toBe("You said this is done. The next check looks again.");
  });

  it("a job's own reason is never shown as it is", () => {
    for (const r of ["TypeError: x is undefined", "vendor/model timed out", "Over budget"]) expect(W.stoppedWords(r, "shop", { some: false })).toBe("I couldn't run the check. Try again later.");
    expect(W.stoppedWords("You don't have write access to that repo", "shop", { some: true })).toBe("I can't read shop any more. Here is what I found so far.");
  });

  it("what a fix is called gives nothing away", () => {
    expect(W.FIX_TASK).not.toMatch(/safe|weak|hole|fix|vuln|attack|check|secur/i);
    expect(CLASS_IDS.length).toBe(37);
  });
});
