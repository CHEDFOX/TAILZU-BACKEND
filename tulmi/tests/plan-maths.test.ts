/** What a plan leaves us, worked out by hand here and by the code there. */
import { describe, expect, it, vi } from "vitest";

process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.NODE_ENV = "test";
process.env.RAZORPAY_KEY_ID = "";

const { monthFor, whatIsLeft } = await import("../src/you/planMaths.js");
const { main, readArgs } = await import("../scripts/plan-maths.js");

/** What the script prints for these words. */
async function said(...argv: string[]): Promise<string> {
  const out: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((s) => { out.push(String(s)); });
  try { expect(await main(argv)).toBe(0); } finally { log.mockRestore(); }
  return out.join("\n");
}

describe("what a plan leaves us", () => {
  it("takes the shop's share, then the month at what the credit costs", () => {
    const left = whatIsLeft({ usd: 50, monthUsd: 40 }, 92.4);
    expect(left.map((l) => l.gets)).toEqual([42.5, 35, 48.23]);   // no rupee price, no India line
    expect(left[0]).toMatchObject({ all: 0.3, half: 21.4 });      // 42.50 less 40 × 1.055
    expect(left[1]).toMatchObject({ all: -7.2 });
  });

  it("takes the tax out of a rupee price before anything else", () => {
    // 1180 is 1000 and its tax; the bank keeps 2.36% of all 1180.
    expect(whatIsLeft({ usd: 10, inr: 1180, monthUsd: 0 }, 100).at(-1)).toMatchObject({ way: "Our web page, India", gets: 9.72 });
  });

  it("finds the largest month that still keeps a share, at the way that pays us least", () => {
    const p = { usd: 100, inr: 8999 };
    const m = monthFor(p, 92.4, 0.25);
    const worst = (monthUsd: number) => Math.min(...whatIsLeft({ ...p, monthUsd }, 92.4).filter((l) => !/30%/.test(l.way)).map((l) => l.all / l.gets));
    expect(worst(m)).toBeGreaterThanOrEqual(0.25);
    expect(worst(m + 1)).toBeLessThan(0.25);
  });

  it("reads prices to try, and refuses nonsense", () => {
    expect(readArgs(["lite", "20", "12", "1799", "elite", "100", "60"])).toMatchObject({ plans: { lite: { usd: 20, monthUsd: 12, inr: 1799 }, elite: { usd: 100, monthUsd: 60 } } });
    expect(() => readArgs(["lite", "twenty"])).toThrow(/needs a number/);
    expect(() => readArgs(["pro", "20"])).toThrow(/not pro/);
  });

  it("says when a plan would lose money, and with nothing to try, says today's", async () => {
    expect(await said("elite", "500", "450", "50000")).toMatch(/15% .*a loss/);
    expect(await said("elite", "500", "300", "50000")).not.toMatch(/a loss/);
    expect(await said()).toMatch(/^Lite: \$\d+ a month\..*\n[^]*\nElite: \$\d+ a month\./);
  });
});
