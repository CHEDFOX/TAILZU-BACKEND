import { describe, expect, it } from "vitest";
import { bookService } from "../src/book/service.js";
import { memoryBookStore } from "../src/book/store.js";
import { BOOK_TOOLS, runBookTool } from "../src/book/tools.js";

const o = { now: Date.parse("2025-12-10T10:00:00Z"), tz: 330, by: "bot" };
const setup = () => bookService(memoryBookStore());

describe("BOOK_TOOLS", () => {
  it("are three tight tools", () => {
    expect(BOOK_TOOLS.map((t) => t.name)).toEqual(["book_keep", "book_find", "book_change"]);
    for (const t of BOOK_TOOLS) {
      expect(t.description.length).toBeLessThanOrEqual(460);
      expect((t.parameters as { additionalProperties: boolean }).additionalProperties).toBe(false);
    }
  });
});

describe("runBookTool", () => {
  it("keeps, finds, changes", async () => {
    const b = setup();
    const k = await runBookTool(b, "u", "book_keep", { kind: "money", person: "Rahul", way: "lent", amount: 500, what: "dinner" }, o);
    expect(k).toEqual({ ok: true, content: "Kept: Rahul owes you ₹500 for dinner. In all, Rahul owes you ₹500." });
    const f = await runBookTool(b, "u", "book_find", { person: "Rahul" }, o);
    expect(f.ok).toBe(true);
    expect(f.content).toContain("Rahul owes them ₹500");
    const id = /\[([a-z0-9]{8})\]/.exec(f.content)![1]!;
    expect((await runBookTool(b, "u", "book_change", { id, forget: true }, o)).content).toContain("Forgotten");
  });
  it("reads a string amount in the person's words", async () => {
    const b = setup();
    const k = await runBookTool(b, "u", "book_keep", { kind: "money", person: "Rahul", way: "lent", amount: "1.5k" }, o);
    expect(k.content).toContain("₹1,500");
    const d = await runBookTool(b, "u", "book_keep", { kind: "money", person: "Amit", way: "borrowed", amount: "$20" }, o);
    expect(d.content).toBe("Kept: you owe Amit $20. In all, you owe Amit $20.");
  });
  it("refuses bad args", async () => {
    const b = setup();
    for (const args of [
      {}, { kind: "nope" }, { kind: "money", person: "A", way: "lent", amount: "lots" }, { kind: "money", person: "A", way: "lent", amount: -1 },
      { kind: "money", person: "A", way: "lent", amount: {} }, { kind: "note" }, { kind: "note", what: "my pin is 4821" },
    ]) expect((await runBookTool(b, "u", "book_keep", args as never, o)).ok).toBe(false);
    expect((await runBookTool(b, "u", "book_find", { kind: "nope" }, o)).ok).toBe(false);
    expect((await runBookTool(b, "u", "book_change", {}, o)).ok).toBe(false);
    expect((await runBookTool(b, "u", "book_change", { id: "x", what: "" }, o)).ok).toBe(false);
  });
  it("knows only its own tools", async () => {
    expect(await runBookTool(setup(), "u", "book_burn", {}, o)).toEqual({ ok: false, content: "There is no tool called book_burn." });
  });
  it("turns a failing store into a plain sentence", async () => {
    const store = memoryBookStore();
    store.list = async () => { throw new Error("db down"); };
    const r = await runBookTool(bookService(store), "u", "book_find", {}, o);
    expect(r.ok).toBe(false);
    expect(r.content).not.toContain("db down");
  });
});
