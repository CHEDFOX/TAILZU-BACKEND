/**
 * THE WATCH CHECK LEARNS FROM THE APP (src/cinema/watch/learn.ts):
 *
 *   - the worker's float16 features are read exactly; a model on them gives its prediction and where it falls among its own
 *   - it trains only with enough answers, and enough new ones since the last model
 *   - a new model is used only if it ranks well enough and at least as well as the one in use; else it is kept, unused
 *   - only answered checks of people who have not turned AI off are learned from
 *   - a check asks its creator two days after it is done, once
 */
import { describe, expect, it } from "vitest";
import { MemoryTable } from "../src/botsBots/rows.js";
import { asksOutcome, type WatchRow } from "../src/cinema/watch/check.js";
import { answeredFrom, applyHead, BAR, decide, halfFloats, MIN_CHECKS, NEW_BEFORE_RETRAIN, readOutcome, WatchLearner, type HeadRow } from "../src/cinema/watch/learn.js";
import type { TrainedHead } from "../src/media/worker.js";

const half = (vals: number[]) => {
  // the float16 bit patterns of a few exact values
  const bits: Record<number, number> = { 0: 0x0000, 1: 0x3c00, [-2]: 0xc000, 0.5: 0x3800, 65504: 0x7bff };
  const b = Buffer.alloc(vals.length * 2);
  vals.forEach((v, i) => b.writeUInt16LE(bits[v]!, i * 2));
  return b.toString("base64");
};
const HEAD: TrainedHead = { mean: [0, 0], scale: [1, 1], coef: [1, 2], intercept: 0.5, quantiles: Array.from({ length: 101 }, (_, i) => -5 + i * 0.1), cv_srocc: 0.4, n: 300 };

describe("features and a model on them", () => {
  it("reads half-precision numbers exactly", () => {
    expect([...halfFloats(half([0, 1, -2, 0.5, 65504]))]).toEqual([0, 1, -2, 0.5, 65504]);
  });

  it("applies a model and places its prediction among its own", () => {
    const r = applyHead(HEAD, half([1, 0.5]))!;
    expect(r.value).toBeCloseTo(2.5);
    expect(r.percentile).toBe(75);
    expect(applyHead(HEAD, half([1]))).toBeNull();
    expect(applyHead(HEAD, half([65504, 65504]))!.percentile).toBe(100);
  });
});

describe("when to train, and when to switch", () => {
  it("trains with enough answers and enough new ones", () => {
    expect(decide({ answered: MIN_CHECKS - 1, lastN: 0, current: null }).train).toBe(false);
    expect(decide({ answered: MIN_CHECKS, lastN: 0, current: null }).train).toBe(true);
    expect(decide({ answered: MIN_CHECKS + 10, lastN: MIN_CHECKS, current: 0.4 }).train).toBe(false);
    expect(decide({ answered: MIN_CHECKS + NEW_BEFORE_RETRAIN, lastN: MIN_CHECKS, current: 0.4 }).train).toBe(true);
  });

  it("switches only to a model that ranks well enough and no worse", () => {
    expect(decide({ answered: 300, lastN: 0, current: null, trained: BAR - 0.01 }).use).toBe(false);
    expect(decide({ answered: 300, lastN: 0, current: null, trained: BAR }).use).toBe(true);
    expect(decide({ answered: 300, lastN: 0, current: 0.5, trained: 0.45 }).use).toBe(false);
    expect(decide({ answered: 300, lastN: 0, current: 0.5, trained: 0.52 }).use).toBe(true);
  });

  it("reads a creator's answer with sense", () => {
    expect(readOutcome({ views: "1,200", watched: "45%" }, 9)).toEqual({ views: 1200, watched: 45, ms: 9 });
    expect(readOutcome({ watched: 101 }, 9)).toBeNull();
    expect(readOutcome({ views: 10 }, 9)).toBeNull();
    expect(readOutcome({ skip: true }, 9)).toEqual({ skipped: true, ms: 9 });
  });

  it("asks two days after a check is done, once", () => {
    const day = 24 * 3_600_000;
    expect(asksOutcome({ state: "done", outcome: null, done_ms: 1 }, 1 + day)).toBe(false);
    expect(asksOutcome({ state: "done", outcome: null, done_ms: 1 }, 1 + 2 * day)).toBe(true);
    expect(asksOutcome({ state: "done", outcome: { skipped: true, ms: 2 }, done_ms: 1 }, 1 + 3 * day)).toBe(false);
    expect(asksOutcome({ state: "failed", outcome: null, done_ms: 1 }, 1 + 3 * day)).toBe(false);
  });
});

function rows(n: number, owner = (i: number) => `u${i % 7}`): WatchRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `c${i}`, owner_id: owner(i), media_id: "m", name: "", words: "", state: "done", step: "", result: null, error: "", created_ms: i, done_ms: i,
    features: half([1, 0.5]), outcome: i % 5 === 0 ? { skipped: true, ms: i } : { watched: 30 + (i % 40), ms: i },
  }));
}

async function learner(n: number, o: { score?: number; refuse?: string } = {}) {
  const checks = new MemoryTable<WatchRow>();
  for (const r of rows(n)) await checks.insert(r);
  const heads = new MemoryTable<HeadRow>();
  const sent: { n: number; y: number[] } = { n: 0, y: [] };
  const l = new WatchLearner({
    answered: (limit) => answeredFrom(checks, limit), heads,
    train: async (f, y) => { sent.n = f.length; sent.y = y; return { ...HEAD, cv_srocc: o.score ?? 0.4, n: f.length }; },
    allowed: async (owner) => owner !== o.refuse,
    now: () => 1000,
  });
  return { l, heads, sent };
}

describe("the learner", () => {
  it("waits until enough creators have answered", async () => {
    const { l, sent } = await learner(200);       // 160 answered, the rest skipped
    expect(await l.tick()).toBe("waiting");
    expect(sent.n).toBe(0);
  });

  it("trains on answered checks only, as a share watched, and switches to a model that earns it", async () => {
    const { l, heads, sent } = await learner(300);
    expect(await l.tick()).toBe("switched");
    expect(sent.n).toBe(240);
    expect(sent.y.every((v) => v >= 0.3 && v < 0.7)).toBe(true);
    expect((await heads.select({ active: true })).length).toBe(1);
    expect(await l.score(half([1, 0.5]))).toEqual({ percentile: 75, model: "app-240" });
    // nothing new since: it waits
    expect(await l.tick()).toBe("waiting");
  });

  it("keeps a model that ranks too poorly, unused, and goes on with none", async () => {
    const { l, heads } = await learner(300, { score: 0.1 });
    expect(await l.tick()).toBe("trained");
    expect((await heads.select({})).length).toBe(1);
    expect(await l.score(half([1, 0.5]))).toBeNull();
  });

  it("leaves out people who turned AI off", async () => {
    const { l, sent } = await learner(400, { refuse: "u3" });
    await l.tick();
    expect(sent.n).toBe(rows(400).filter((r) => r.owner_id !== "u3" && !(r.outcome as { skipped?: boolean }).skipped).length);
  });

  it("does nothing with no worker", async () => {
    const l = new WatchLearner({ answered: async () => [], heads: new MemoryTable<HeadRow>(), train: null, allowed: async () => true });
    expect(await l.tick()).toBe("off");
  });
});
