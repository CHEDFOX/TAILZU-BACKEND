/**
 * What other parts of X0 lend the portrait (src/portrait/outside.ts): the usual food order, the taste in trips, the language being learned.
 * Never what a chemist, a shop or a bank knows, never money, never somebody else.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY ??= "k";
process.env.GROQ_API_KEY ??= "k";
process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
const { outsideLines } = await import("../src/portrait/outside.js");
const { pickFor } = await import("../src/portrait/pick.js");
import type { FoodSite, OutsideReads } from "../src/portrait/outside.js";

const NOW = Date.parse("2026-12-30T10:00:00Z"), DAY = 86_400_000;
const site = (o: Partial<FoodSite> = {}): FoodSite => ({ site: "swiggy.com", name: "Swiggy", orders: 30, readAt: NOW, usual: { place: "Meghana Foods", items: [{ name: "Chicken Biryani", qty: 1 }], count: 8, slot: "dinner" }, ...o });
const course = (o = {}) => ({ target: "es", goalMin: 15, streakDays: 12, why: "work" as const, updatedMs: NOW - DAY, ...o });
const read = async (o: { food?: FoodSite[]; trips?: Array<[string, number]>; courses?: ReturnType<typeof course>[] } = {}) =>
  outsideLines("u", NOW, { food: async () => o.food ?? [], trips: async () => (o.trips ?? []).map(([tag, sure]) => ({ tag, sure, score: 1 })) as never, courses: async () => o.courses ?? [] } as OutsideReads);
const texts = async (o: Parameters<typeof read>[0]) => (await read(o)).map((l) => l.text);

describe("what is lent", () => {
  it("one line of each, seen and not guessed", async () => {
    const all = await read({ food: [site()], trips: [["mountains", 0.8], ["history", 0.6]], courses: [course()] });
    expect(all.map((l) => [l.id, l.part, l.text])).toEqual([
      ["food.usual", "interacting", "Usual order is Chicken Biryani from Meghana Foods, for dinner"],
      ["travel.likes", "drivers", "On a trip, goes for mountains and places with a past"],
      ["lingo.course", "doing", "Learning Spanish for work, 15 minutes a day, 12 days in a row"],
    ]);
    expect(all.every((l) => l.mark === "seen")).toBe(true);
  });
  it("food alone, of everything they buy", async () => {
    for (const s of ["amazon.in", "1mg.com", "pharmeasy.in", "irctc.co.in", "somewhere-nobody-listed.example"]) expect(await texts({ food: [site({ site: s })] }), s).toEqual([]);
    expect(await texts({ food: [site({ usual: { place: "Apollo", items: [{ name: "Diabetes meal plan", qty: 1 }], count: 9 } })] })).toEqual([]);
  });
  it("twice is not a usual, being looked after is about money, and a taste hardly known is not said", async () => {
    expect(await texts({ food: [site({ usual: { ...site().usual!, count: 2 } })] })).toEqual([]);
    expect(await texts({ trips: [["luxury", 0.9], ["beach", 0.1]] })).toEqual([]);
  });
  it("a course left for a month is one they were doing, and who it is for is not said", async () => {
    expect(await read({ courses: [course({ updatedMs: NOW - 40 * DAY })] })).toMatchObject([{ text: "Was learning Spanish for work", past: true }]);
    expect((await read({ courses: [course()] }))[0]).not.toHaveProperty("past");
    for (const why of ["someone", "family"]) expect(await texts({ courses: [course({ why, streakDays: 0 })] }), why).toEqual(["Learning Spanish, 15 minutes a day"]);
  });
  it("one part that cannot be read leaves the others", async () => {
    const out = await outsideLines("u", NOW, { food: async () => { throw new Error("down"); }, trips: async () => { throw new Error("down"); }, courses: async () => [course()] });
    expect(out.map((l) => l.id)).toEqual(["lingo.course"]);
  });
});

describe("when it is used", () => {
  it("each for its own kind of question, and no other", async () => {
    const all = await read({ food: [site()], trips: [["mountains", 0.8]], courses: [course()] });
    const ids = (q: string) => pickFor(all, q).map((l) => l.id);
    expect(ids("what should I order for dinner?")).toEqual(["food.usual"]);
    expect(ids("where should we go for a trip in March?")).toEqual(["travel.likes"]);
    expect(ids("help me practise ordering coffee, it is a new language to me")).toContain("lingo.course");
    expect(ids("fix the login page, it is slow on phones")).toEqual([]);
  });
});
