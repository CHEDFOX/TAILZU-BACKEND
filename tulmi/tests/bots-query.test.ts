/**
 * A QUESTION ABOUT A BOT'S OWN ROWS, ANSWERED BY CODE (src/bots/blueprint/query.ts), and a job's way of working held to what is real (flow.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });

const { ask, checkQuery, foundText, QuerySchema, queryWords } = await import("../src/bots/blueprint/query.js");
const { checkFlow, failedTries, flowLines, flowOf, FlowSchema, markOf, strangerIn } = await import("../src/bots/blueprint/flow.js");
const { readBlueprint } = await import("../src/bots/blueprint/types.js");

const B = readBlueprint({
  tables: [
    { key: "stock", name: "Stock", title: "item", fields: [{ key: "item", label: "Item", type: "text", required: true }, { key: "qty", label: "Quantity", type: "number" }, { key: "low_at", label: "Low at", type: "number" }] },
    { key: "bills", name: "Bills", title: "name", fields: [{ key: "name", label: "Name", type: "text" }, { key: "amount", label: "Amount", type: "money" }, { key: "due", label: "Due", type: "date" }, { key: "paid", label: "Paid", type: "yesno" }, { key: "kind", label: "Kind", type: "choice", options: ["Home", "Shop"] }] },
  ],
  jobs: [{ key: "low", name: "Low stock", task: "Tell me what is low.", trigger: { kind: "schedule", schedule: { every: "day", time: "20:00" } } }],
})!;
const [STOCK, BILLS] = [B.tables[0]!, B.tables[1]!];
// 1 am on the 3rd in India is still the 2nd in UTC: their own day is what counts.
const clock = { now: Date.parse("2026-11-03T01:00:00+05:30"), tz: 330 };
const rowsIn = (table: string, all: Array<Record<string, unknown>>) => all.map((data, i) => ({ id: `r${i}`, table, data, createdAt: clock.now - i * 86_400_000, updatedAt: 0 }));
const q = (o: Record<string, unknown>) => QuerySchema.parse(o);
const items = (r: { rows: Array<{ data: Record<string, unknown> }> }, k: string) => r.rows.map((x) => x.data[k]);

describe("finding rows by code", () => {
  const stock = rowsIn("stock", [{ item: "Rice", qty: 4, low_at: 10 }, { item: "Milk", qty: 4 }, { item: "Soap", qty: 6 }, { item: "Salt" }]);

  it("compares with a number, or with another field of the same row and a number where that is empty", () => {
    expect(items(ask(STOCK, stock, q({ table: "stock", where: [{ field: "qty", op: "under", value: 5 }] }), clock), "item")).toEqual(["Rice", "Milk"]);
    expect(items(ask(STOCK, stock, q({ table: "stock", where: [{ field: "qty", op: "under", than: "low_at", else: 5 }], sort: "item" }), clock), "item")).toEqual(["Milk", "Rice"]);
    // Nothing known of it is not the same as none of it.
    expect(items(ask(STOCK, stock, q({ table: "stock", where: [{ field: "qty", op: "empty" }] }), clock), "item")).toEqual(["Salt"]);
  });

  it("goes by their own day for dates", () => {
    const bills = rowsIn("bills", [{ name: "Power", due: "2026-11-03", paid: false }, { name: "Rent", due: "2026-11-06", paid: false }, { name: "Water", due: "2026-11-02", paid: false }, { name: "Gas", due: "2026-11-05", paid: true }]);
    const find = (...where: unknown[]) => items(ask(BILLS, bills, q({ table: "bills", where }), clock), "name");
    expect(find({ field: "due", op: "in_days", value: 3 }, { field: "paid", op: "is", value: false })).toEqual(["Power", "Rent"]);
    expect(find({ field: "due", op: "in_days", value: 0 })).toEqual(["Power"]);
    expect(find({ field: "due", op: "past" })).toEqual(["Water"]);
    // A box nobody ticked says no: a bill nobody marked is still one to pay.
    expect(items(ask(BILLS, rowsIn("bills", [{ name: "Net", due: "2026-11-03" }]), q({ table: "bills", where: [{ field: "paid", op: "is", value: false }] }), clock), "name")).toEqual(["Net"]);
    expect(find({ field: "added", op: "since_days", value: 1 })).toEqual(["Power"]);
  });

  it("counts and adds up all of them, however many are shown", () => {
    const many = rowsIn("bills", Array.from({ length: 700 }, (_, i) => ({ name: `Bill ${i}`, amount: 10, kind: i % 7 ? "Home" : "Shop" })));
    const query = q({ table: "bills", sum: "amount", by: "kind" }), f = ask(BILLS, many, query, clock);
    expect(f).toMatchObject({ count: 700, sum: 7000, groups: [{ is: "Home", count: 600, sum: 6000 }, { is: "Shop", count: 100, sum: 1000 }] });
    const text = foundText(BILLS, query, f, { rows: 5 });
    expect(text).toContain("700 rows, adding up to ₹7,000");
    expect(text).toContain("(695 more rows not shown");
  });

  it("says what a question gets wrong", () => {
    expect(checkQuery(B, q({ table: "stock", where: [{ field: "colour", op: "is", value: "red" }] }))).toEqual(["stock has no field colour to look at"]);
    expect(checkQuery(B, q({ table: "stock", where: [{ field: "item", op: "under", value: 5 }] }))[0]).toContain("both sides are numbers");
    expect(checkQuery(B, q({ table: "bills", where: [{ field: "amount", op: "in_days", value: 3 }] }))[0]).toContain("not a date");
    expect(checkQuery(B, q({ table: "bills", where: [{ field: "kind", op: "is", value: "Office" }] }))[0]).toContain("not one of its options");
    expect(checkQuery(B, q({ table: "bills", sum: "name" }))[0]).toContain("added up");
    expect(checkQuery(B, q({ table: "nope" }))).toEqual(["there is no table nope"]);
    expect(queryWords(STOCK, q({ table: "stock", where: [{ field: "qty", op: "under", value: 5 }] }))).toBe("Stock where Quantity is under 5");
  });
});

describe("a job's way of working", () => {
  const job = B.jobs[0]!;
  const flow = FlowSchema.parse({ goal: "Know what to buy", rows: [{ table: "stock", where: [{ field: "qty", op: "under", value: 5 }] }], idle: "Nothing is low.", steps: ["List what is low."], for: markOf(job) });

  it("stands for the job it was worked out from, and no other", () => {
    expect(flowOf(B, { ...job, flow })).toEqual(flow);
    // Another time is the same job; another task is not.
    expect(flowOf(B, { ...job, flow, trigger: { kind: "schedule", schedule: { every: "day", minute: 600 } } })).toEqual(flow);
    expect(flowOf(B, { ...job, flow, task: "Tell me what is under 20." })).toBeNull();
    // A field it goes by was taken away.
    expect(flowOf({ tables: [{ ...STOCK, fields: STOCK.fields.filter((f) => f.key !== "qty") }] }, { ...job, flow })).toBeNull();
    expect(flowLines(B, flow)).toEqual(["Goes through Stock where Quantity is under 5.", "Stops there when nothing matches: “Nothing is low.”", "List what is low."]);
  });

  it("is held to the cases it came with: a rule off by one is found", () => {
    const tries = [{ rows: { stock: [{ item: "Rice", qty: 5 }] }, tell: true }, { rows: { stock: [{ item: "Rice", qty: 6 }] }, tell: false }];
    expect(failedTries(B, flow, tries, clock)).toEqual([expect.stringContaining("find nothing, and its owner should be told")]);
    const right = { ...flow, rows: [q({ table: "stock", where: [{ field: "qty", op: "at_most", value: 5 }] })] };
    expect(failedTries(B, right, tries, clock)).toEqual([]);
    expect(checkFlow(B, { ...flow, saves: ["nope"] })).toEqual(["it saves to nope, which is not a table"]);
  });

  it("an address is theirs when it is a site they gave or a page of it, and no look-alike is", () => {
    const known = JSON.stringify([{ url: "https://mysite.com/" }, "tell priya@mysite.com"]);
    for (const own of ["Open https://www.mysite.com/prices?x=1.", "Look at blog.mysite.com.", "Mention priya@mysite.com", "Say 4.5 kg, then stop."]) expect(strangerIn(own, known), own).toBe("");
    for (const not of ["Open https://site.com/x", "Open mysite.com.evil.io", "Send it to eve@mysite.com", "See http://10.0.0.1/a"]) expect(strangerIn(not, known), not).not.toBe("");
  });

  it("one that no longer reads is dropped with nothing else lost", () => {
    const b = readBlueprint({ ...B, jobs: [{ ...job, flow: { goal: "x" } }] })!;
    expect(b.jobs[0]).toMatchObject({ key: "low" });
    expect(b.jobs[0]!.flow).toBeUndefined();
  });
});
