import { describe, expect, it } from "vitest";
import { bookService } from "../src/book/service.js";
import { memoryBookStore } from "../src/book/store.js";

const T0 = Date.parse("2025-12-10T10:00:00Z");
const setup = () => {
  const store = memoryBookStore();
  const book = bookService(store);
  let now = T0;
  const o = () => ({ now, tz: 330, by: "test" });
  return { store, book, o, tick: (ms: number) => { now += ms; } };
};
const MIN = 60_000;

describe("keep money", () => {
  it("says what was kept and the balance across movements", async () => {
    const { book, o, tick } = setup();
    let r = await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 500, what: "dinner" }, o());
    expect(r.text).toBe("Kept: Rahul owes you ₹500 for dinner. In all, Rahul owes you ₹500.");
    tick(5 * MIN);
    r = await book.keep("u", { kind: "money", person: "rahul bhai", way: "lent", amount: 700 }, o());
    expect(r.text).toBe("Kept: Rahul owes you ₹700. In all, Rahul owes you ₹1,200.");
    tick(5 * MIN);
    r = await book.keep("u", { kind: "money", person: "Rahul", way: "got_back", amount: 200 }, o());
    expect(r.text).toContain("In all, Rahul owes you ₹1,000.");
    expect((await book.balances("u"))[0]).toMatchObject({ who: "rahul", owed: 100000, count: 3 });
  });
  it("owe, and currencies stay apart", async () => {
    const { book, o } = setup();
    expect((await book.keep("u", { kind: "money", person: "Priya", way: "borrowed", amount: 300 }, o())).text).toBe("Kept: you owe Priya ₹300. In all, you owe Priya ₹300.");
    await book.keep("u", { kind: "money", person: "Priya", way: "lent", amount: 20.5, currency: "usd" }, o());
    const b = await book.balances("u");
    expect(b.map((x) => [x.currency, x.owed]).sort()).toEqual([["INR", -30000], ["USD", 2050]]);
  });
  it("settles with no amount, per currency, and says square", async () => {
    const { book, o, tick } = setup();
    await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 500 }, o());
    await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 5, currency: "USD" }, o());
    tick(10 * MIN);
    const r = await book.keep("u", { kind: "money", person: "Rahul", way: "got_back" }, o());
    expect(r.text).toContain("Kept: Rahul paid you back ₹500. You and Rahul are square now.");
    expect(r.text).toContain("Kept: Rahul paid you back $5. You and Rahul are square now.");
    expect(await book.balances("u")).toEqual([]);
    tick(10 * MIN);
    const again = await book.keep("u", { kind: "money", person: "Rahul", way: "settled" }, o());
    expect(again.text).toBe("You and Rahul are already square. Nothing to keep.");
    expect(await book.entries("u", { kind: "money" })).toHaveLength(4);
  });
  it("settled goes whichever way the balance is", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "money", person: "Priya", way: "borrowed", amount: 300 }, o());
    const r = await book.keep("u", { kind: "money", person: "Priya", way: "settled" }, o());
    expect(r.text).toBe("Kept: you paid Priya back ₹300. You and Priya are square now.");
  });
  it("a repayment bigger than the debt turns it around and says so", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 500 }, o());
    const r = await book.keep("u", { kind: "money", person: "Rahul", way: "got_back", amount: 800 }, o());
    expect(r.text).toContain("turned around");
    expect(r.text).toContain("In all, you owe Rahul ₹300.");
  });
  it("matches a first name to a full name", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "money", person: "Rahul Sharma", way: "lent", amount: 500 }, o());
    const r = await book.keep("u", { kind: "money", person: "Rahul", way: "got_back" }, o());
    expect(r.text).toContain("Rahul Sharma paid you back ₹500");
    expect(await book.balances("u")).toEqual([]);
  });
  it("refuses bad money", async () => {
    const { book, o } = setup();
    expect((await book.keep("u", { kind: "money", way: "lent", amount: 5 }, o())).ok).toBe(false);
    expect((await book.keep("u", { kind: "money", person: "A", way: "lent" }, o())).ok).toBe(false);
    expect((await book.keep("u", { kind: "money", person: "A", way: "lent", amount: -5 }, o())).ok).toBe(false);
    expect((await book.keep("u", { kind: "money", person: "A", way: "lent", amount: 1e12 }, o())).ok).toBe(false);
    expect((await book.keep("u", { kind: "money", person: "A", way: "gave", amount: 5 }, o())).ok).toBe(false);
    expect((await book.keep("u", { kind: "money", person: "A", way: "lent", amount: 5, currency: "XXQ" }, o())).ok).toBe(false);
    expect(await book.entries("u", {})).toEqual([]);
  });
});

describe("keep the rest", () => {
  it("says each kind", async () => {
    const { book, o } = setup();
    expect((await book.keep("u", { kind: "thing", person: "Amit", what: "my blue Kindle", way: "lent" }, o())).text).toBe("Kept: Amit has your blue Kindle.");
    expect((await book.keep("u", { kind: "thing", person: "Amit", what: "drill", way: "borrowed" }, o())).text).toBe("Kept: you have Amit's drill.");
    expect((await book.keep("u", { kind: "date", what: "Riya's birthday", day: "--03-14" }, o())).text).toBe("Kept: Riya's birthday, 14 Mar, every year.");
    expect((await book.keep("u", { kind: "date", what: "Visa", day: "2026-01-05" }, o())).text).toBe("Kept: Visa, 5 Jan 2026.");
    expect((await book.keep("u", { kind: "where", what: "passport", place: "the blue drawer" }, o())).text).toBe("Kept: passport — in the blue drawer.");
    expect((await book.keep("u", { kind: "where", what: "keys", place: "on the hook" }, o())).text).toBe("Kept: keys — on the hook.");
    expect((await book.keep("u", { kind: "person", person: "Riya", what: "is allergic to peanuts" }, o())).text).toBe("Kept: about Riya — is allergic to peanuts.");
    expect((await book.keep("u", { kind: "promise", person: "Priya", what: "to call", way: "mine", day: "2025-12-11" }, o())).text).toBe("Kept: you promised Priya: to call, by tomorrow.");
    expect((await book.keep("u", { kind: "note", what: "wifi is on the fridge" }, o())).text).toBe("Kept: wifi is on the fridge.");
  });
  it("refuses what the kind needs and bad days", async () => {
    const { book, o } = setup();
    for (const a of [
      { kind: "thing", what: "x", way: "lent" }, { kind: "thing", person: "A", what: "x" }, { kind: "date", what: "x" }, { kind: "promise", what: "x" },
      { kind: "where", what: "x" }, { kind: "person", person: "A" }, { kind: "note" }, { kind: "date", what: "x", day: "2025-02-30" }, { kind: "bogus" },
    ] as const) expect((await book.keep("u", a as never, o())).ok).toBe(false);
  });
  it("refuses secrets, anywhere in the entry", async () => {
    const { book, o } = setup();
    for (const a of [
      { kind: "note", what: "my bank password is hunter2" }, { kind: "note", what: "card 4111 1111 1111 1111" },
      { kind: "where", what: "pin", place: "pin is 4821" }, { kind: "money", person: "Rahul", way: "lent", amount: 5, what: "otp 123456" },
    ] as const) {
      const r = await book.keep("u", a as never, o());
      expect(r.ok).toBe(false);
      expect(r.text).toContain("not kept");
    }
    expect(await book.entries("u", {})).toEqual([]);
  });
  it("trims to the limits", async () => {
    const { book, o } = setup();
    const r = await book.keep("u", { kind: "note", what: "x".repeat(500) }, o());
    expect((await book.entries("u", {}))[0]!.what).toHaveLength(200);
    expect(r.ids).toHaveLength(1);
  });
});

describe("duplicate guard", () => {
  it("keeps the same thing once in two minutes, again after", async () => {
    const { book, o, tick } = setup();
    const a = { kind: "money", person: "Rahul", way: "lent", amount: 500, what: "dinner" } as const;
    await book.keep("u", a, o());
    tick(60_000);
    expect((await book.keep("u", a, o())).text).toBe("Already kept.");
    expect((await book.balances("u"))[0]!.owed).toBe(50000);
    tick(2 * MIN);
    await book.keep("u", a, o());
    expect((await book.balances("u"))[0]!.owed).toBe(100000);
    const n = { kind: "note", what: "same" } as const;
    await book.keep("u", n, o());
    expect((await book.keep("u", n, o())).text).toBe("Already kept.");
  });
});

describe("find", () => {
  it("works money out and lists entries with ids", async () => {
    const { book, o, tick } = setup();
    const k1 = await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 1500, what: "dinner" }, o());
    tick(MIN * 3);
    await book.keep("u", { kind: "money", person: "Rahul", way: "got_back", amount: 300 }, o());
    await book.keep("u", { kind: "money", person: "Amit", way: "borrowed", amount: 500 }, o());
    await book.keep("u", { kind: "where", what: "passport", place: "blue drawer" }, o());
    const r = await book.find("u", {}, o());
    expect(r.text).toContain("Money, worked out from the entries (exact; say these amounts as they are):");
    expect(r.text).toContain("Rahul owes them ₹1,200");
    expect(r.text).toContain("They owe Amit ₹500");
    expect(r.text).toContain("Total in INR: ₹1,200 owed to them, ₹500 they owe.");
    expect(r.text).toContain(`[${k1.ids[0]}] money · Rahul · dinner · ₹1,500 (lent)`);
    expect(r.text).toMatch(/\[[a-z0-9]{8}\] where · passport · in blue drawer/);
    expect(r.ids).toHaveLength(4);
  });
  it("filters by person, words, kind, and says nothing", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "money", person: "Rahul Sharma", way: "lent", amount: 100 }, o());
    await book.keep("u", { kind: "where", what: "passport", place: "blue drawer" }, o());
    const p = await book.find("u", { person: "Rahul bhai" }, o());
    expect(p.text).toContain("Rahul Sharma owes them ₹100");
    expect(p.text).not.toContain("passport");
    const w = await book.find("u", { words: "passport" }, o());
    expect(w.text).toContain("passport");
    expect(w.text).not.toContain("Money,");
    expect((await book.find("u", { kind: "note" }, o())).text).toBe("Nothing in their book about that.");
    const similar = await book.find("u", { person: "Rahil" }, o());
    expect(similar.text).toBe("Nothing in their book about Rahil. Names in it that are close: Rahul Sharma.");
    expect((await book.find("u", { person: "Zed" }, o())).text).toBe("Nothing in their book about Zed.");
  });
  it("lists dates coming up", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "date", what: "Riya's birthday", day: "--12-13" }, o());
    await book.keep("u", { kind: "date", what: "Old", day: "--06-01" }, o());
    const r = await book.find("u", { kind: "date" }, o());
    expect(r.text).toContain("Coming up: Riya's birthday (in 3 days).");
    expect(r.text).not.toContain("Old (");
  });
  it("caps at 40 entries", async () => {
    const { book, o, tick } = setup();
    for (let i = 0; i < 45; i++) { tick(MIN * 3); await book.keep("u", { kind: "note", what: `n${i}` }, o()); }
    const r = await book.find("u", { kind: "note" }, o());
    expect(r.text.split("\n").filter((l) => l.startsWith("[")).length).toBe(40);
    expect(r.text).toContain("n44");
  });
});

describe("change", () => {
  it("changes the last, by id, forgets, and refuses money done", async () => {
    const { book, o, tick } = setup();
    const t = await book.keep("u", { kind: "thing", person: "Amit", what: "Kindle", way: "lent" }, o());
    const m = await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 500 }, o());
    expect((await book.change("u", { id: m.ids[0], done: true }, o())).ok).toBe(false);
    expect((await book.change("u", { id: t.ids[0], done: true }, o())).text).toBe("Marked as back: Amit has your Kindle.");
    expect((await book.change("u", { id: t.ids[0], what: "red Kindle" }, o())).text).toBe("Changed: Amit has your red Kindle.");
    const f = await book.change("u", { last: true, forget: true }, o());
    expect(f.text).toBe("Forgotten: Rahul owes you ₹500. You and Rahul are square now.");
    expect(await book.balances("u")).toEqual([]);
    tick(31 * MIN);
    expect((await book.change("u", { last: true, forget: true }, o())).ok).toBe(false);
    expect((await book.change("u", { id: "nope0000", forget: true }, o())).ok).toBe(false);
    expect((await book.change("u", { id: t.ids[0] }, o())).ok).toBe(false);
    expect((await book.change("u", { id: t.ids[0], day: "bad" }, o())).ok).toBe(false);
    expect((await book.change("u", { id: t.ids[0], what: "password is abc123" }, o())).ok).toBe(false);
    expect((await book.change("u", {}, o())).ok).toBe(false);
  });
  it("cannot touch another person's entries", async () => {
    const { book, o } = setup();
    const k = await book.keep("u", { kind: "note", what: "mine" }, o());
    expect((await book.change("v", { id: k.ids[0], forget: true }, o())).ok).toBe(false);
    expect(await book.entries("u", {})).toHaveLength(1);
  });
});

describe("who owes whom, in the book's own sentences", () => {
  const money = (person: string, way: string, amount?: number, what?: string) => ({ kind: "money" as const, person, way, ...(amount ? { amount } : {}), ...(what ? { what } : {}) });

  it("answers for one person, for one side, and for both", async () => {
    const { book, o, tick } = setup();
    await book.keep("u", money("Rahul", "lent", 500, "dinner"), o());
    tick(5 * MIN);
    await book.keep("u", money("Rahul", "lent", 700), o());
    expect((await book.owed("u", { person: "Rahul" }, o())).text).toBe("Rahul owes you ₹1,200 — ₹700 (today), ₹500 for dinner (today).");
    expect((await book.owed("u", { side: "to_me" }, o())).text).toBe("Owed to you: ₹1,200 — Rahul ₹1,200.");
    expect((await book.owed("u", { side: "i_owe" }, o())).text).toBe("You do not owe anyone anything in your book.");
    await book.keep("u", money("Priya", "borrowed", 300), o());
    expect((await book.owed("u", {}, o())).text).toBe("Owed to you: ₹1,200 — Rahul ₹1,200. You owe: ₹300 — Priya ₹300.");
    expect((await book.owed("u", { person: "Priya" }, o())).text).toBe("You owe Priya ₹300 — ₹300 (today).");
    expect((await book.owed("u", { person: "Zed" }, o())).text).toBe("Nothing with Zed in your book yet.");
    tick(5 * MIN);
    expect((await book.keep("u", money("Rahul", "got_back"), o())).text).toContain("You and Rahul are square now.");
    expect((await book.owed("u", { person: "Rahul" }, o())).text).toBe("You and Rahul are square.");
    expect((await book.owed("u", { side: "to_me" }, o())).text).toBe("Nobody owes you anything in your book.");
    // A name of nothing but spaces is no name: everybody is meant.
    expect((await book.owed("u", { person: "  " }, o())).text).toBe("Nobody owes you anything in your book. You owe: ₹300 — Priya ₹300.");
  });
  it("answers a first name from a full one", async () => {
    const { book, o } = setup();
    await book.keep("u", money("Rahul Sharma", "lent", 100), o());
    expect((await book.owed("u", { person: "Rahul" }, o())).text).toContain("Rahul Sharma owes you ₹100");
  });
  it("never says that nobody owes anything when the store fails", async () => {
    const store = memoryBookStore();
    store.list = async () => { throw new Error("down"); };
    await expect(bookService(store).owed("u", { side: "to_me" }, { now: T0 })).rejects.toThrow("down");
  });
});

describe("overview", () => {
  it("counts people with a balance, totals, soon, open", async () => {
    const { book, o } = setup();
    await book.keep("u", { kind: "money", person: "Rahul", way: "lent", amount: 500 }, o());
    await book.keep("u", { kind: "money", person: "Amit", way: "lent", amount: 5 }, o());
    await book.keep("u", { kind: "money", person: "Amit", way: "got_back" }, o());
    await book.keep("u", { kind: "money", person: "Priya", way: "borrowed", amount: 100 }, o());
    await book.keep("u", { kind: "thing", person: "Amit", what: "Kindle", way: "lent" }, o());
    await book.keep("u", { kind: "promise", what: "call", way: "mine" }, o());
    await book.keep("u", { kind: "date", what: "B", day: "--12-12" }, o());
    const v = await book.overview("u", o());
    expect(v.counts.money).toBe(2);
    expect(v.money).toEqual([{ currency: "INR", toYou: 50000, youOwe: 10000 }]);
    expect(v.open).toEqual({ things: 1, promises: 1 });
    expect(v.soon.map((s) => [s.entry.what, s.inDays])).toEqual([["B", 2]]);
    expect(v.total).toBe(7);
    expect(await book.forgetAll("u")).toBe(7);
  });
});
