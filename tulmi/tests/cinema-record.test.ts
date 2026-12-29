/**
 * THE RECORD (src/cinema/record.ts): the router learns, a little, from what the eye said.
 *
 *   - the pass rate is pulled towards the pooled rate by a prior; the pooled rate is 0.7 before anything is checked
 *   - a model's form is a multiplier held between 0.9 and 1.1, and exactly 1 below five checks
 *   - an understudy earns its part with thirty checks and a rate within 0.03 of its lead's
 *   - the routers take it: a close call flips, a clear one does not, a proven understudy can go first
 *   - the memory store counts; the admin's door is the admin's alone
 * (The service writing it down, and carrying on when its store fails, is in cinema-service.test.ts.)
 */
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.ADMIN_SECRET = "record-admin-secret-long-enough-0123456789";
});

import { routeImage } from "../src/cinema/imageModels.js";
import { baseOf, BASE_DEFAULT, EARN, emptyTally, formOf, MIN_CHECKS, PRIOR, provenOf, rate, recordView, type Tally, type Work } from "../src/cinema/record.js";
import { route } from "../src/cinema/route.js";
import type { CinemaService } from "../src/cinema/service.js";
import { MemoryCinemaStore } from "../src/cinema/store.js";
import { resetConfigForTests } from "../src/config.js";
import { registerCinemaRoutes } from "../src/routes/bots/cinema.js";
import { datedImageModels, datedVideoModels } from "./cinema-dated.js";
import { card } from "./cinema-rig.js";

const tally = (model: string, checks: number, passes: number, work: Work = "take"): Tally => ({ ...emptyTally(model, work), checks, passes });

describe("the pass rate", () => {
  it("is pulled towards the base as if twenty more checks had gone the average way", () => {
    expect(PRIOR).toBe(20);
    expect(rate(tally("a", 0, 0), 0.7)).toBeCloseTo(0.7, 10);
    expect(rate(tally("a", 20, 20), 0.5)).toBeCloseTo((20 + 10) / 40, 10);
    expect(rate(undefined, 0.6)).toBeCloseTo(0.6, 10);
    // A hundred straight passes still do not make a perfect rate.
    expect(rate(tally("a", 100, 100), 0.7)).toBeLessThan(1);
  });

  it("pools every model's checks for a kind of work, and is 0.7 when none has been checked", () => {
    expect(BASE_DEFAULT).toBe(0.7);
    expect(baseOf([], "take")).toBe(0.7);
    expect(baseOf([tally("a", 10, 9), tally("b", 30, 21), tally("c", 50, 0, "still")], "take")).toBeCloseTo(30 / 40, 10);
    expect(baseOf([tally("c", 50, 5, "still")], "take")).toBe(0.7);
  });
});

describe("a model's form", () => {
  it("is exactly 1 below five checks, however well or badly they went", () => {
    expect(MIN_CHECKS).toBe(5);
    const f = formOf([tally("a", 4, 4), tally("b", 4, 0)], "take");
    expect(f).toEqual({ a: 1, b: 1 });
  });

  it("rises above the pooled rate and falls below it, a little", () => {
    const f = formOf([tally("good", 100, 95), tally("bad", 100, 30), tally("mid", 100, 70)], "take");
    expect(f.good).toBeGreaterThan(1);
    expect(f.bad).toBeLessThan(1);
    expect(Math.abs(f.mid! - 1)).toBeLessThan(0.05);
  });

  it("is held between 0.9 and 1.1: fits run from about 8 to 20, so it settles a close call and never a clear one", () => {
    const f = formOf([tally("top", 1000, 1000), tally("floor", 1000, 0), tally("rest", 1000, 700)], "take");
    expect(f.top).toBe(1.1);
    expect(f.floor).toBe(0.9);
  });

  it("is read for one kind of work at a time", () => {
    const f = formOf([tally("a", 100, 100, "still"), tally("a", 100, 0, "take"), tally("b", 100, 50, "take")], "take");
    expect(Object.keys(f).sort()).toEqual(["a", "b"]);
    expect(f.a).toBeLessThan(1);
  });
});

describe("an understudy earning its part", () => {
  const under = { u: "lead" };
  it("needs thirty checks", () => {
    expect(EARN).toBe(30);
    expect(provenOf([tally("u", 29, 29), tally("lead", 100, 60)], "take", under)).toEqual([]);
    expect(provenOf([tally("u", 30, 30), tally("lead", 100, 60)], "take", under)).toEqual(["u"]);
  });

  it("needs a rate within 0.03 of its lead's", () => {
    // Lead: 40 of 50; understudy: 30 of 50 is well short, 39 of 50 is close enough.
    expect(provenOf([tally("lead", 50, 40), tally("u", 50, 30)], "take", under)).toEqual([]);
    expect(provenOf([tally("lead", 50, 40), tally("u", 50, 39)], "take", under)).toEqual(["u"]);
  });

  it("is compared with the pooled rate when its lead has no checks", () => {
    expect(provenOf([tally("u", 40, 36), tally("other", 40, 20)], "take", under)).toEqual(["u"]);
    expect(provenOf([tally("u", 40, 12), tally("other", 40, 36)], "take", under)).toEqual([]);
  });
});

describe("the routers with the record", () => {
  const video = datedVideoModels();
  const hush = card(1, { cast: [], motion: 1 });
  const rank = (o: Partial<Parameters<typeof route>[0]> = {}, models = video) =>
    route({ card: hush, style: "live", aspect: "16:9", tier: "standard", models, ...o }).map((c) => c.model.id);

  it("flips a close call and leaves a clear one", () => {
    const base = route({ card: hush, style: "live", aspect: "16:9", tier: "standard", models: video });
    const [a, b] = base;
    const gap = a!.score - b!.score;
    expect(gap).toBeGreaterThanOrEqual(0);
    // The best form against the worst, the closest pair: the second overtakes the first, because the gap between them is small.
    expect(gap).toBeLessThan(1.5);
    const bump = rank({ form: { [b!.model.id]: 1.1, [a!.model.id]: 0.9 } });
    expect(bump.indexOf(b!.model.id)).toBeLessThan(bump.indexOf(a!.model.id));
    // A clear lead: the worst model at the best form cannot overtake the best.
    const last = base.at(-1)!;
    const clear = rank({ form: { [last.model.id]: 1.1 } });
    expect(clear[0]).toBe(a!.model.id);
  });

  it("is ignored for a model it does not name", () => {
    expect(rank({ form: { "nobody/anything": 1.1 } })).toEqual(rank());
  });

  it("lets a proven understudy go first when it outscores its lead, for films and pictures", () => {
    const lead = video.find((m) => m.id === "alibaba/wan-3.0")!;
    const under = { ...video.find((m) => m.id === "alibaba/happywan")!, s: { ...lead.s, realism: 5, faces: 5, motion: 5 } };
    const pair = [lead, under];
    expect(rank({ models: pair }, pair)[0]).toBe(lead.id);
    expect(rank({ models: pair, proven: [under.id] }, pair)[0]).toBe(under.id);

    const imgs = datedImageModels();
    const ask = { kind: "photo" as const, text: null, refs: 0, aspect: "1:1", tier: "standard" as const };
    const nb = imgs.filter((m) => m.id === "google/gemini-nano-banana-2.1" || m.id === "google/gemini-nano-banana-3").map((m) => (m.id.endsWith("-3") ? { ...m, s: { ...m.s, realism: 5, faces: 5 } } : { ...m, s: { ...m.s, realism: 1 } }));
    expect(routeImage(ask, nb).map((c) => c.model.id)[0]).toBe("google/gemini-nano-banana-2.1");
    expect(routeImage(ask, nb, { proven: ["google/gemini-nano-banana-3"] }).map((c) => c.model.id)[0]).toBe("google/gemini-nano-banana-3");
    // And form moves a picture's rank too.
    const flip = routeImage(ask, nb, { form: { "google/gemini-nano-banana-2.1": 1.1, "google/gemini-nano-banana-3": 0.9 } });
    expect(flip[0]!.model.id).toBe("google/gemini-nano-banana-2.1");
  });
});

describe("the memory store's counts", () => {
  it("adds each check, its faults and its refusals, per model and work", async () => {
    const s = new MemoryCinemaStore();
    await s.seen({ model: "m", work: "take", pass: true, mean: 8, faults: [] });
    await s.seen({ model: "m", work: "take", pass: false, mean: 4, faults: ["anatomy", "text", "anatomy"] });
    await s.seen({ model: "m", work: "still", pass: true, mean: 9, faults: ["identity"] });
    await s.refused("m", "take");
    const all = await s.tallies();
    const t = all.find((x) => x.model === "m" && x.work === "take")!;
    expect(t).toMatchObject({ checks: 2, passes: 1, scoreSum: 12, refused: 1 });
    // Only the model's own faults are counted, once for each check that named them.
    expect(t.faults).toEqual({ identity: 0, anatomy: 1, morph: 0, physics: 0, artifact: 0 });
    expect(all.find((x) => x.work === "still")).toMatchObject({ checks: 1, passes: 1, refused: 0 });
    // What comes back is a copy.
    t.checks = 99;
    expect((await s.tallies()).find((x) => x.work === "take")!.checks).toBe(2);
  });
});

describe("the admin's view", () => {
  const view = recordView([tally("u", 40, 36), tally("lead", 60, 45), tally("p", 10, 9, "picture")], { take: { u: "lead" }, still: {}, picture: {} }, 123);

  it("has the pooled rates and a line per model, by work and then checks", () => {
    expect(view.at).toBe(123);
    expect(view.base.take).toBeCloseTo(81 / 100, 10);
    expect(view.base.still).toBe(0.7);
    expect(view.models.map((m) => `${m.work}:${m.model}`)).toEqual(["take:lead", "take:u", "picture:p"]);
    expect(view.models[1]).toMatchObject({ model: "u", under: "lead", proven: true, mean: 0, checks: 40, passes: 36 });
    expect(view.models[0]).toMatchObject({ under: null, proven: false });
  });

  it("is the admin's door: refused without the secret, the shape with it", async () => {
    resetConfigForTests();
    const a = Fastify();
    const service = { record: async () => view } as unknown as CinemaService;
    registerCinemaRoutes(a, { rateLimit: {}, bots: {}, service, quota: async () => null });
    await a.ready();
    expect((await a.inject({ method: "GET", url: "/v1/admin/cinema/record" })).statusCode).toBe(401);
    expect((await a.inject({ method: "GET", url: "/v1/admin/cinema/record", headers: { "x-admin-secret": "wrong" } })).statusCode).toBe(401);
    const ok = await a.inject({ method: "GET", url: "/v1/admin/cinema/record", headers: { "x-admin-secret": process.env.ADMIN_SECRET! } });
    expect(ok.statusCode).toBe(200);
    expect(Object.keys(ok.json())).toEqual(["at", "base", "models"]);
    expect(Object.keys(ok.json().models[0]).sort()).toEqual(["checks", "faults", "form", "mean", "model", "passes", "proven", "rate", "refused", "under", "work"]);
    await a.close();
  });
});
