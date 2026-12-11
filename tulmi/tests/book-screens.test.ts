/**
 * YOUR BOOK'S SCREENS (experience/bots/screens/you/book.ts): the hub, one kind, one person, each drawn from the routes' answers.
 */
import { describe, expect, it } from "vitest";
import type { Node } from "../../shared/types/sdui.js";
import { buildBotsScreen } from "../src/experience/bots/index.js";
import { SCREENS } from "../src/experience/bots/ids.js";
import { fakeDeps, IST } from "../src/experience/bots/fixtures.js";
import { lintTree, walk } from "../src/experience/bots/lint.js";
import type { BookEntry, BookOverview } from "../src/book/index.js";

const NOW = 1_800_000_000_000;
const entry = (o: Partial<BookEntry>): BookEntry => ({
  id: "ab12cd34", kind: "note", person: null, who: null, what: "", amount: null, currency: null, way: null, place: null, day: null, yearly: false, done: false, at: NOW, by: "talk", ...o,
});
const money = entry({ id: "m0000001", kind: "money", person: "Rahul", who: "rahul", what: "dinner", amount: 120000, currency: "INR", way: "lent" });
const thing = entry({ id: "t0000001", kind: "thing", person: "Amit", who: "amit", what: "blue Kindle", way: "lent" });
const birthday = entry({ id: "d0000001", kind: "date", person: "Riya", who: "riya", what: "Riya's birthday", day: "--03-14", yearly: true });

const OVERVIEW: BookOverview = {
  total: 3, counts: { money: 1, thing: 1, date: 1, promise: 0, where: 0, person: 0, note: 0 },
  money: [{ currency: "INR", toYou: 350000, youOwe: 50000 }], soon: [{ entry: birthday, inDays: 3 }], open: { things: 1, promises: 0 },
};
const EMPTY: BookOverview = { total: 0, counts: { money: 0, thing: 0, date: 0, promise: 0, where: 0, person: 0, note: 0 }, money: [], soon: [], open: { things: 0, promises: 0 } };

async function build(screenId: string, api: Record<string, unknown>, params: Record<string, string> = {}) {
  return buildBotsScreen({ screenId, client: "phone", params, tzOffsetMinutes: IST, user: { id: "u1" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false } }, fakeDeps({ jobs: [], tasks: [], api }));
}
const texts = (root: unknown): string[] => walk(root as never).map((n) => String((n as { props?: { content?: unknown } }).props?.content ?? ""));

describe("your book's screens", () => {
  it("the hub says what you are owed and owe, what is coming, and has a tile for each kind", async () => {
    const s = await build(SCREENS.youBook, { [`GET /v1/bots/you/book?tz=${IST}`]: OVERVIEW });
    const t = texts(s.root).join(" | ");
    expect(t).toContain("Owed to you ₹3,500 · You owe ₹500");
    expect(t).toContain("Riya's birthday");
    expect(t).toContain("in 3 days");
    for (const k of ["Money", "Things lent", "Dates", "Promises", "Where things are", "People", "Notes"]) expect(t).toContain(k);
    expect(lintTree(s.root as Node)).toEqual([]);
  });

  it("the hub, empty, says what to tell X0", async () => {
    const s = await build(SCREENS.youBook, { [`GET /v1/bots/you/book?tz=${IST}`]: EMPTY });
    const t = texts(s.root).join(" | ");
    expect(t).toContain("Rahul owes me 500");
    expect(t).toContain("Riya's birthday is 14 March");
  });

  it("money is one row per person with their balance", async () => {
    const balances = [
      { person: "Rahul", who: "rahul", currency: "INR", owed: 120000, last: NOW, count: 1 },
      { person: "Amit", who: "amit", currency: "INR", owed: -50000, last: NOW, count: 1 },
    ];
    const s = await build(SCREENS.youBookKind, { "GET /v1/bots/you/book/kind/money": { kind: "money", entries: [money], balances } }, { kind: "money" });
    const t = texts(s.root).join(" | ");
    expect(t).toContain("owes you ₹1,200");
    expect(t).toContain("you owe ₹500");
    expect(lintTree(s.root as Node)).toEqual([]);
  });

  it("things show a Done toggle and Forget on every row", async () => {
    const s = await build(SCREENS.youBookKind, { "GET /v1/bots/you/book/kind/thing": { kind: "thing", entries: [thing] } }, { kind: "thing" });
    const json = JSON.stringify(s.root);
    expect(json).toContain("blue Kindle");
    expect(json).toContain("Got it back");
    expect(json).toContain("Forget");
    expect(json).toContain("/v1/bots/you/book/entry/t0000001");
  });

  it("a person's screen has their balance and everything kept about them", async () => {
    const s = await build(SCREENS.youBookPerson, {
      "GET /v1/bots/you/book/person/rahul": { person: "Rahul", who: "rahul", entries: [money], balances: [{ person: "Rahul", who: "rahul", currency: "INR", owed: 120000, last: NOW, count: 1 }] },
    }, { who: "rahul" });
    const t = texts(s.root).join(" | ");
    expect(t).toContain("Owes you ₹1,200");
    expect(t).toContain("dinner");
    expect(lintTree(s.root as Node)).toEqual([]);
  });

  it("an empty kind says how to fill it", async () => {
    const s = await build(SCREENS.youBookKind, { "GET /v1/bots/you/book/kind/date": { kind: "date", entries: [] } }, { kind: "date" });
    expect(texts(s.root).join(" ")).toContain("Riya's birthday is 14 March");
  });
});
