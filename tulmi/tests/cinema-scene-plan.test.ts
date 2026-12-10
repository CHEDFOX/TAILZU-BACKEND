/**
 * THE PLAN OF A 3D JOB (src/cinema/scene/plan.ts, docs/cinema-3d.md section 2). This file is beside cinema-plan.test.ts, which is the film
 * director's; the two have nothing to do with each other but the word.
 *
 *   - the model's answer is made safe to route by: unknown kinds, weights and motions fall back; names go to the charset; a `what` is cut
 *   - the weight is what the props make of it: a job with nothing to build on its own is simple, and a simple one builds none
 *   - the props are held to what the weight allows, and the weights are the one table with the numbers the brief set
 *   - a plan that cannot be had is not a failure: none, and the money it would have cost is nothing
 *   - the note handed to later calls says the mood, the shot and the motion, and nothing when there is nothing to say
 *   - what the page is told is in plain words: never a model, a cost or a count of tokens
 */
import { describe, expect, it } from "vitest";

const { normalizePlan, planOf, noteOf, stageLine, planOnRow, WEIGHTS, SIMPLE, KINDS } = await import("../src/cinema/scene/plan.js");

const ME = "00000000-0000-4000-8000-00000000aaaa";
const props = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i + 1}`, what: `a thing, ${i + 1} m high, of oak` }));

describe("what each weight may spend", () => {
  it("is one table, and these are its numbers", () => {
    expect(WEIGHTS.simple).toMatchObject({ rounds: 3, props: 0, money: 1 });
    expect(WEIGHTS.detailed).toMatchObject({ rounds: 3, props: 4, propRounds: 2, money: 2 });
    expect(WEIGHTS.complex).toMatchObject({ rounds: 4, props: 8, propRounds: 2, money: 4 });
    // a bigger job is given more time too: a complex one is many small renders end to end on one lane
    expect(WEIGHTS.simple.minutes).toBeLessThan(WEIGHTS.detailed.minutes);
    expect(WEIGHTS.detailed.minutes).toBeLessThan(WEIGHTS.complex.minutes);
  });
});

describe("making the answer safe", () => {
  it("reads a good plan as it is, with the names in the charset", () => {
    const p = normalizePlan({ kind: "interior", weight: "complex", props: props(3), mood: "Golden Hour", shot: "Three-quarter from the door, 35 mm, slow push in.", motion: "camera" });
    expect(p).toEqual({
      kind: "interior", weight: "complex", mood: "golden-hour", motion: "camera", shot: "Three-quarter from the door, 35 mm, slow push in.",
      props: [{ name: "thing-1", what: "a thing, 1 m high, of oak" }, { name: "thing-2", what: "a thing, 2 m high, of oak" }, { name: "thing-3", what: "a thing, 3 m high, of oak" }],
    });
  });

  it("falls back on what it does not know, and never throws on something that is not a plan", () => {
    for (const junk of [null, undefined, "a plan", 7, [], { kind: 4, weight: "enormous", motion: "dance", props: "chairs" }]) {
      const p = normalizePlan(junk);
      expect(KINDS).toContain(p.kind);
      expect(p.weight).toBe("simple");
      expect(p.props).toEqual([]);
      expect(p.motion).toBe("none");
    }
  });

  it("holds the props to what the weight allows, drops the nameless and the repeated, and cuts a long `what`", () => {
    expect(normalizePlan({ weight: "detailed", props: props(9) }).props.length).toBe(4);
    expect(normalizePlan({ weight: "complex", props: props(20) }).props.length).toBe(8);
    const p = normalizePlan({ weight: "complex", props: [{ name: "chair", what: "x".repeat(900) }, { name: "Chair", what: "again" }, { what: "no name" }, { name: "table" }, { name: "", what: "empty" }] });
    expect(p.props.map((x) => x.name)).toEqual(["chair"]);
    expect(p.props[0]!.what.length).toBeLessThanOrEqual(240);
  });

  it("makes a job with nothing to build on its own simple, and builds nothing for a simple one", () => {
    expect(normalizePlan({ weight: "complex", props: [] }).weight).toBe("simple");
    expect(normalizePlan({ weight: "detailed" }).weight).toBe("simple");
    expect(normalizePlan({ weight: "simple", props: props(3) })).toMatchObject({ weight: "simple", props: [] });
  });

  it("keeps the mood only when it is one of the scene's moods", () => {
    expect(normalizePlan({ mood: "Noir, wet and moody" }).mood).toBe("noir");
    expect(normalizePlan({ mood: "  Golden hour  " }).mood).toBe("golden-hour");
    expect(normalizePlan({ mood: "moody" }).mood).toBe("");
    expect(normalizePlan({ mood: "<script>alert(1)</script>" }).mood).toBe("");
    expect(normalizePlan({ mood: 5 }).mood).toBe("");
  });
});

describe("asking for it", () => {
  const ctx = (json: unknown, seen: Array<Record<string, unknown>> = []) => ({
    userId: ME, budget: { maxPaise: 100 } as never,
    call: (async (input: { tier: string; purpose: string; maxTokens: number; messages: Array<{ role: string; content: unknown }> }) => {
      seen.push({ tier: input.tier, purpose: input.purpose, maxTokens: input.maxTokens, user: String(input.messages[input.messages.length - 1]!.content) });
      return { json, paise: 2, model: "fake" };
    }) as never,
  });

  it("is one cheap call that reads the ask and the brief, and says what it cost", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const got = await planOf(ctx({ kind: "interior", weight: "detailed", props: props(2), mood: "candle", shot: "wide" }, seen), { ask: "a study", brief: "What it is: a study" });
    expect(got.plan).toMatchObject({ kind: "interior", weight: "detailed" });
    expect(got.paise).toBe(2);
    expect(seen.length).toBe(1);
    expect(seen[0]).toMatchObject({ tier: "cheap", purpose: "cinema.plan" });
    expect(String(seen[0]!.user)).toContain("What it is: a study");
    expect(String(seen[0]!.user)).toContain("At most 8 props");
  });

  it("is no plan, not a failure, when the model cannot answer; and says when it was the money", async () => {
    const down = await planOf({ userId: ME, budget: { maxPaise: 100 } as never, call: (async () => ({ json: undefined, paise: 0, model: "x" })) as never }, { ask: "a mug" });
    expect(down).toEqual({ plan: null, paise: 0, budget: false });
    const broke = await planOf({ userId: ME, budget: { maxPaise: 100 } as never, call: (async () => { throw Object.assign(new Error("over"), { code: "budget_exceeded" }); }) as never }, { ask: "a mug" });
    expect(broke).toEqual({ plan: null, paise: 0, budget: true });
  });
});

describe("what later calls and the page are told", () => {
  it("hands every later call the cinematographer's note, and nothing when there is none", () => {
    expect(noteOf(null)).toBe("");
    expect(noteOf(SIMPLE)).toBe("");
    const note = noteOf(normalizePlan({ mood: "noir", shot: "low angle, 50 mm, close", motion: "camera" }));
    expect(note).toMatch(/Mood: noir\./);
    expect(note).toMatch(/The shot: low angle, 50 mm, close/);
    expect(note).toMatch(/It moves: camera/);
    expect(noteOf(normalizePlan({ mood: "noir" }))).not.toMatch(/moves/);
  });

  it("says what is being built in plain words, and never a model, a cost or a count of tokens", () => {
    expect(stageLine({ stage: "plan" })).toBe("Planning the shot");
    expect(stageLine({ stage: "prop", name: "leather-armchair", i: 2, of: 5 })).toBe("Building the leather armchair, 2 of 5");
    expect(stageLine({ stage: "prop", name: "lamp", i: 1, of: 1 })).toBe("Building the lamp");
    expect(stageLine({ stage: "layout", i: 1, of: 4 })).toBe("Laying it out");
    expect(stageLine({ stage: "layout", i: 3, of: 4 })).toBe("Laying it out, round 3");
    expect(stageLine({ stage: "look" })).toMatch(/light/);
    expect(stageLine({ stage: "final" })).toMatch(/final/);
    for (const s of [stageLine({ stage: "plan" }), stageLine({ stage: "final" }), stageLine({ stage: "look" })]) expect(s).not.toMatch(/token|paise|model|₹|gpt|claude/i);
  });

  it("keeps the plan on the row small", () => {
    const row = planOnRow(normalizePlan({ kind: "interior", weight: "complex", props: props(3), mood: "candle", shot: "x".repeat(500) }));
    expect(row.props).toEqual(["thing-1", "thing-2", "thing-3"]);
    expect(JSON.stringify(row).length).toBeLessThan(400);
  });
});
