import { describe, expect, it } from "vitest";
import { memoryBookStore } from "../src/book/store.js";
import { LIMITS, type NewEntry } from "../src/book/types.js";

const e = (o: Partial<NewEntry> = {}): NewEntry => ({
  kind: "note", person: null, what: "x", amount: null, currency: null, way: null, place: null, day: null, yearly: false, done: false, at: 1, by: "you", ...o,
});

describe("memoryBookStore", () => {
  it("gives short unique ids and keys the person", async () => {
    const s = memoryBookStore();
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) ids.add((await s.add("u", e({ at: i }))).id);
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]{8}$/);
    expect((await s.add("u", e({ person: "Rahul bhai" }))).who).toBe("rahul");
  });
  it("lists newest first and filters", async () => {
    const s = memoryBookStore();
    await s.add("u", e({ kind: "money", person: "Rahul Sharma", what: "dinner", amount: 100, currency: "INR", at: 1 }));
    await s.add("u", e({ kind: "thing", person: "Rahul", what: "Kindle", at: 2, done: true }));
    await s.add("u", e({ kind: "where", what: "passport", place: "Blue drawer", at: 3 }));
    await s.add("u", e({ kind: "money", person: "Rahulk", amount: 5, currency: "INR", at: 4, done: true }));
    expect((await s.list("u")).map((x) => x.at)).toEqual([4, 3, 2, 1]);
    expect((await s.list("u", { who: "rahul" })).map((x) => x.at)).toEqual([2, 1]);
    expect((await s.list("u", { words: "DRAWER" })).map((x) => x.at)).toEqual([3]);
    expect((await s.list("u", { words: "nothing kindle" })).map((x) => x.at)).toEqual([2]);
    expect((await s.list("u", { open: true })).map((x) => x.at)).toEqual([4, 3, 1]);
    expect((await s.list("u", { kind: "money", limit: 1 })).map((x) => x.at)).toEqual([4]);
    expect(await s.list("other")).toEqual([]);
  });
  it("changes, forgets, and keeps people apart", async () => {
    const s = memoryBookStore();
    const a = await s.add("u", e({ person: "Amit" }));
    expect((await s.change("u", a.id, { done: true, person: "Riya di" }))?.who).toBe("riya");
    expect(await s.change("v", a.id, { done: true })).toBeNull();
    expect(await s.forget("v", a.id)).toBe(false);
    expect(await s.forget("u", a.id)).toBe(true);
    expect(await s.get("u", a.id)).toBeNull();
    await s.add("u", e());
    expect(await s.forgetAll("u")).toBe(1);
  });
  it("is bounded: the oldest done one goes first, else the oldest", async () => {
    const s = memoryBookStore();
    const first = await s.add("u", e({ at: 1 }));
    const done = await s.add("u", e({ at: 2, done: true }));
    for (let i = 0; i < LIMITS.entries - 2; i++) await s.add("u", e({ at: 10 + i }));
    expect((await s.list("u", { limit: LIMITS.entries })).length).toBe(LIMITS.entries);
    await s.add("u", e({ at: 99999 }));
    expect(await s.get("u", done.id)).toBeNull();
    expect(await s.get("u", first.id)).not.toBeNull();
    await s.add("u", e({ at: 100000 }));
    expect(await s.get("u", first.id)).toBeNull();
  });
});
