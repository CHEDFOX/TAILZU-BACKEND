/**
 * HOW LONG A SAFETY CHECK TAKES AND WHAT IT MAY SPEND (src/code/safety/estimate.ts): the three sizes the numbers were worked out for, the budgets and their ends, and the words a person
 * reads, in which there is never an amount of money.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { callsMax, estimateOf, auditBudget, restBudget, fixBudget, holdBack, minutesWords, shareWords, PACK_CHARS } = await import("../src/code/safety/estimate.js");
const L = await import("../src/code/safety/ledger.js");
const { FACTS, LENSES } = await import("../src/code/safety/types.js");
const { resetConfigForTests } = await import("../src/config.js");
type ProjectFacts = import("../src/code/safety/types.js").ProjectFacts;

const MAX = 60_000;
const tree = (chars: number, each = 10_000) => Array.from({ length: chars / each }, (_, i) => ({ path: `src/${i}.ts`, type: "blob", size: each }));
const near = (got: number, want: number, part = 0.03) => expect(Math.abs(got - want) / want, `${got} for ${want}`).toBeLessThanOrEqual(part);

describe("the estimate", () => {
  it("is what was worked out for a small, a medium and a large project", () => {
    for (const [chars, calls, paise, minutes, budget] of [[150_000, 33, 4_300, 9, 7_700], [1_200_000, 145, 10_300, 25, 16_000], [8_000_000, 566, 29_800, 81, 43_400]] as const) {
      const e = estimateOf(tree(chars));
      expect(e).toMatchObject({ files: chars / 10_000, chars, calls, minutes });
      near(e.paise, paise);
      near(auditBudget(e, MAX), budget);
    }
  });

  it("counts every file, and only the text a model reads", () => {
    const e = estimateOf([
      { path: "src", type: "tree" }, { path: "src/a.ts", type: "blob", size: 1_000 }, { path: "README.md", type: "blob", size: 90_000 }, { path: "a.png", type: "blob", size: 900_000 }, { path: "yarn.lock", type: "blob", size: 500_000 },
      { path: "src/big.ts", type: "blob", size: 2_000_000 }, { path: "node_modules/a.js", type: "blob", size: 5_000 }, { path: "libs/x", type: "commit" },
    ]);
    expect(e).toMatchObject({ files: 7, chars: 1_000 });
    expect(estimateOf([])).toEqual({ files: 0, chars: 0, calls: 0, minutes: 1, paise: 0 });
  });

  it("counts a quarter of the tests, and in full what only looks like one", () => {
    const of = (path: string) => estimateOf([{ path, type: "blob", size: 100_000 }]).chars;
    expect(["src/a.test.ts", "tests/a.py", "packages/x/test/a.go"].map(of)).toEqual([25_000, 25_000, 25_000]);
    expect(["src/app/tests/[id]/page.tsx", "app/Services/SpeedTest.php", "app/services/spec/runner.rb", "src/main/java/OrderSpec.java"].map(of)).toEqual([100_000, 100_000, 100_000, 100_000]);
  });

  it("is what the calls are bounded by, whatever each of them costs", () => {
    expect(callsMax({ calls: 179 }, 100)).toBe(40 + 3 * 179);
    expect(callsMax({ calls: 179 }, 300)).toBe(40 + 3 * 300);
    expect(callsMax(null, 0)).toBe(40);
    for (const chars of [150_000, 1_200_000, 8_000_000]) { const e = estimateOf(tree(chars)); expect(callsMax(e, 0)).toBeLessThanOrEqual(4.3 * e.calls); }
  });

  it("only grows with the project", () => {
    let last = 0;
    for (let c = 10_000; c <= 12_000_000; c += 390_000) { const p = estimateOf(tree(c)).paise; expect(p).toBeGreaterThanOrEqual(last); last = p; }
  });

  it("packs what a window holds", () => expect(PACK_CHARS).toBe(L.WINDOW_CHARS));
});

describe("the budgets", () => {
  it("of a check stay between 2,500 and the most one may spend", () => {
    expect(auditBudget(estimateOf([]), MAX)).toBe(2_500);
    expect(auditBudget({ files: 1, chars: 1, calls: 1, minutes: 1, paise: 1_000 }, MAX)).toBe(3_000);
    expect(auditBudget(estimateOf(tree(40_000_000, 100_000)), MAX)).toBe(MAX);
  });

  it("of the rest are for what is still owed: less the more was read, whether it is open or was given up", () => {
    const facts = Object.fromEntries(FACTS.map((f) => [f, "yes"])) as ProjectFacts;
    const files = Array.from({ length: 60 }, (_, i) => ({ ...L.newFile("r", { path: `src/${i < 30 ? "auth/" : ""}${i}.ts`, type: "blob", sha: "a".repeat(40), size: 40_000 }), swept: true }));
    L.plan(files, facts, { focus: new Set(), shape: new Map() });
    const all = restBudget(files, MAX);
    for (const f of files.slice(0, 40)) for (const l of LENSES) L.close(f, l, 0, { model: "m", depth: "once", unsure: [] });
    const some = restBudget(files, MAX);
    expect(some).toBeLessThan(all);
    L.giveUp(files, "not_reached");
    expect(restBudget(files, MAX)).toBe(some);
    L.reopen(files);
    expect(restBudget(files, MAX)).toBe(some);
    for (const f of files) for (const l of LENSES) L.close(f, l, 0, { model: "m", depth: "once", unsure: [] });
    expect(restBudget(files, MAX)).toBeLessThan(some);
    expect(restBudget(files, 2_600)).toBe(2_600);
    // Never swept: the threat model and all of the text are still to pay for.
    expect(restBudget(files.map((f) => ({ ...f, swept: false, lens: {} })), MAX)).toBeGreaterThan(some);
  });

  it("of a fix grow with the findings and their groups", () => {
    expect(fixBudget({ findings: 1, groups: 1 }, MAX)).toBe(3_592);
    expect(fixBudget({ findings: 0, groups: 0 }, MAX)).toBe(3_000);
    expect(fixBudget({ findings: 12, groups: 4 }, MAX)).toBe(14_604);
    expect(fixBudget({ findings: 300, groups: 40 }, MAX)).toBe(MAX);
  });

  it("keep a fifth back for refuting, and never less than one refute may cost", () => {
    expect([1_000, 4_000, 4_001, 16_000].map(holdBack)).toEqual([800, 800, 801, 3_200]);
  });
});

describe("the words", () => {
  afterEach(() => { for (const k of ["USAGE_FREE_MONTH_USD", "USAGE_LITE_STRETCHES_USD"]) delete process.env[k]; resetConfigForTests(); });
  const FREE = { id: "free", paid: false };
  /** Free is 3 dollars at 88 rupees: 26,400 paise. */
  const of = (share: number) => shareWords(Math.round(26_400 * share), FREE);

  it("say a share of the month, and more than a month when it is more", () => {
    expect([0.02, 0.03, 0.05, 0.12, 0.16, 0.19].map(of)).toEqual(["a small part", "about 5%", "about 5%", "about 10%", "about 15%", "about 20%"].map((w) => `${w} of this month's usage`));
    expect([0.25, 0.33, 0.39, 0.5, 0.66, 0.9, 1].map(of)).toEqual(["about a quarter", "about a third", "about a third", "about half", "about two thirds", "most", "most"].map((w) => `${w} of this month's usage`));
    expect(of(1.13)).toBe("more than a whole month's usage");
  });

  it("go by the plan, and say nothing when it is not known", () => {
    expect(shareWords(26_400, { id: "lite", paid: true })).toBe("about 10% of this month's usage");
    expect(shareWords(26_400, { id: "elite", paid: true })).toBe("a small part of this month's usage");
    expect(shareWords(26_400, null)).toBe("");
    process.env.USAGE_FREE_MONTH_USD = "30";
    resetConfigForTests();
    expect(shareWords(26_400, FREE)).toBe("about 10% of this month's usage");
  });

  it("say minutes as a person would", () => {
    expect([0, 1, 2, 9, 11, 13, 25, 57, 58, 60, 74, 81, 100, 120, 145].map(minutesWords)).toEqual([
      "about 1 minute", "about 1 minute", "about 2 minutes", "about 9 minutes", "about 10 minutes", "about 15 minutes", "about 25 minutes", "about 55 minutes", "about 1 hour", "about 1 hour", "about 1 hour",
      "about 1 and a half hours", "about 1 and a half hours", "about 2 hours", "about 2 and a half hours",
    ]);
  });

  it("never hold an amount of money", () => {
    for (let p = 0; p < 40_000; p += 700) expect(shareWords(p, FREE) + minutesWords(p / 100)).not.toMatch(/[₹$]|paise|rupee|dollar|usd|inr/i);
  });
});
