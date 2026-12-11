import { describe, expect, it } from "vitest";
import { balances, settleAmount, totals } from "../src/book/ledger.js";
import type { BookEntry } from "../src/book/types.js";
import { personKey } from "../src/book/words.js";

let n = 0;
const m = (person: string, amount: number, at: number, currency = "INR"): BookEntry => ({
  id: `id${n++}`, kind: "money", person, who: personKey(person), what: "", amount, currency, way: amount > 0 ? "lent" : "got_back",
  place: null, day: null, yearly: false, done: false, at, by: "you",
});

describe("ledger", () => {
  const entries = [m("Rahul", 50000, 1), m("rahul bhai", -20000, 2), m("Priya", -30000, 3), m("Amit", 10000, 4), m("Amit", -10000, 5), m("Rahul", 2000, 6, "USD")];
  it("adds up per person and currency, drops the square, biggest first", () => {
    const b = balances(entries);
    expect(b.map((x) => [x.who, x.currency, x.owed])).toEqual([["priya", "INR", -30000], ["rahul", "INR", 30000], ["rahul", "USD", 2000]]);
    expect(b[1]).toMatchObject({ person: "rahul bhai", last: 2, count: 2 });
  });
  it("totals", () => {
    expect(totals(balances(entries))).toEqual([{ currency: "INR", toYou: 30000, youOwe: 30000 }, { currency: "USD", toYou: 2000, youOwe: 0 }]);
  });
  it("settleAmount", () => {
    expect(settleAmount(entries, "rahul")).toEqual([{ currency: "INR", minor: -30000 }, { currency: "USD", minor: -2000 }]);
    expect(settleAmount(entries, "rahul", "USD")).toEqual([{ currency: "USD", minor: -2000 }]);
    expect(settleAmount(entries, "priya")).toEqual([{ currency: "INR", minor: 30000 }]);
    expect(settleAmount(entries, "amit")).toEqual([]);
  });
});
