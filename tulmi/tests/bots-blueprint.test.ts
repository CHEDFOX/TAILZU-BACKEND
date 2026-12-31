/**
 * A MADE BOT'S BLUEPRINT AT WORK (src/bots/blueprint): its rows checked against its fields, changing itself in its chat, its
 * jobs kept as routines, and a thing to do on a site sealed for the phone.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CONNECTOR_TOKEN_KEY = "a".repeat(64); });

const { ALICE, BOB, rig, def, toolCall } = await import("./bots-rig.js");
const { Routines } = await import("../src/routines/index.js");
const { MemoryRoutineStore } = await import("../src/routines/store.js");
const { readBlueprint, checkBlueprint } = await import("../src/bots/blueprint/types.js");
const { cleanRecord } = await import("../src/bots/blueprint/records.js");
const { openTask } = await import("../src/sites/act/token.js");
const { nextRun, scheduleWords } = await import("../src/routines/words.js");

const SHOP = readBlueprint({
  tables: [{ key: "stock", name: "Stock", title: "item", fields: [
    { key: "item", label: "Item", type: "text", required: true }, { key: "qty", label: "Quantity", type: "number" },
    { key: "price", label: "Price", type: "money" }, { key: "unit", label: "Unit", type: "choice", options: ["pcs", "kg"] },
  ] }],
  connections: [{ kind: "site", site: "seller.example.com", may: "act" }, { kind: "app", id: "gmail", may: "read" }],
  jobs: [{ key: "low", name: "Low stock check", task: "Tell me what is under 5.", trigger: { kind: "schedule", schedule: { every: "day", minute: 1200 } } },
    { key: "mail", name: "Supplier bills", task: "Add new supplier bills to stock.", trigger: { kind: "watch", source: "gmail", hours: 3 } }],
  metrics: [{ label: "Items", table: "stock", op: "count" }, { label: "Stock value", table: "stock", op: "sum", field: "price" }],
})!;

async function shopBot(answer?: Parameters<typeof rig>[0]) {
  const r = await rig(answer);
  const routines = new Routines({ store: new MemoryRoutineStore(), bots: r.bots as never, max: 20 });
  r.bots.useRoutines(routines);
  const { bot } = await r.bots.create(ALICE, def({ slug: "shop-keeper", name: "Shop keeper" }));
  const stored = (await r.store.getBot(ALICE, bot.slug))!;
  const synced = await r.bots.made.syncJobs(ALICE, stored, SHOP);
  await r.store.updateBot(ALICE, stored.id, { blueprint: synced.blueprint }, Date.now());
  return { r, routines, bot: (await r.store.getBot(ALICE, bot.slug))! };
}

describe("a blueprint", () => {
  it("holds together, and says what doesn't", () => {
    expect(checkBlueprint(SHOP)).toEqual([]);
    const bad = readBlueprint({ ...SHOP, metrics: [{ label: "Sum", table: "stock", op: "sum", field: "item" }], jobs: [{ key: "x", name: "X", task: "do it", trigger: { kind: "watch", source: "notion", hours: 2 } }] })!;
    const p = checkBlueprint(bad);
    expect(p.join(" ")).toMatch(/a sum needs a number or money field/);
    expect(p.join(" ")).toMatch(/watches notion/);
    expect(readBlueprint({ tables: [{ key: "Bad Key", name: "x", title: "a", fields: [] }] })).toBeNull();
  });

  it("checks a row against its fields", () => {
    const t = SHOP.tables[0]!;
    expect(cleanRecord(t, { item: "Rice", qty: "12", price: "₹1,200", unit: "KG", extra: 1 })).toEqual({ ok: true, data: { item: "Rice", qty: 12, price: 1200, unit: "kg" } });
    const bad = cleanRecord(t, { qty: "lots", unit: "boxes" });
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.errors.join(" ")).toMatch(/Item is needed.*Quantity is a number.*Unit is one of: pcs, kg/);
  });

  it("runs every few hours for a job that keeps an eye on something", () => {
    const s = { every: "hours" as const, minute: 0, hours: 3 };
    expect(scheduleWords(s)).toBe("Every 3 hours");
    const at = Date.UTC(2026, 10, 28, 4, 10); // 9:40 am IST
    expect(nextRun(s, 330, at)).toBe(Date.UTC(2026, 10, 28, 6, 30)); // noon IST
  });
});

describe("its rows, numbers and jobs", () => {
  it("adds, changes and removes rows, and works out its numbers", async () => {
    const { r, bot } = await shopBot();
    const a = await r.bots.made.add(ALICE, bot, "stock", { item: "Rice", qty: 12, price: 1200 });
    expect(a.ok && a.said).toBe("Added to Stock: Rice, Quantity 12, Price ₹1,200.");
    await r.bots.made.add(ALICE, bot, "stock", { item: "Dal", qty: 3, price: 300 });
    expect(await r.bots.made.numbers(ALICE, bot)).toEqual([{ label: "Items", value: 2, money: false }, { label: "Stock value", value: 1500, money: true }]);
    const id = a.ok ? a.value.id : "";
    expect((await r.bots.made.update(ALICE, bot, id, { qty: 10 })).ok).toBe(true);
    expect((await r.bots.made.remove(ALICE, bot, id)).ok).toBe(true);
    // Only its owner's rows.
    expect((await r.bots.made.rows(BOB, bot)).length).toBe(0);
  });

  it("keeps each job that runs by itself as a routine, and pauses or removes it with the job", async () => {
    const { r, routines, bot } = await shopBot();
    const list = await routines.list(ALICE);
    expect(list.map((x) => x.schedule.every).sort()).toEqual(["day", "hours"]);
    expect(list.every((x) => x.bot.slug === "shop-keeper")).toBe(true);
    // Each by the job's own name, with the way back to it.
    expect(list.map((x) => [x.task, x.job]).sort()).toEqual([["Low stock check", "low"], ["Supplier bills", "mail"]]);
    const paused = await r.bots.made.change(ALICE, bot, { op: "set_job", key: "low", on: false });
    expect(paused.ok && paused.said).toMatch(/Low stock check is paused/);
    expect((await routines.list(ALICE)).find((x) => x.task === "Low stock check")!.status).toBe("paused");
    const gone = await r.bots.made.change(ALICE, paused.ok ? paused.value : bot, { op: "remove_job", key: "mail" });
    expect(gone.ok ? "" : gone.errors.join(" ")).toBe("");
    expect((await routines.list(ALICE)).some((x) => x.task === "Supplier bills")).toBe(false);
  });

  it("changes itself, checked whole", async () => {
    const { r, bot } = await shopBot();
    const f = await r.bots.made.change(ALICE, bot, { op: "add_field", table: "stock", field: { key: "supplier", label: "Supplier", type: "text" } });
    expect(f.ok && f.said).toBe("Stock now keeps Supplier.");
    const bad = await r.bots.made.change(ALICE, bot, { op: "add_field", table: "stock", field: { key: "item", label: "Item again", type: "text" } });
    expect(!bad.ok && bad.errors.join(" ")).toMatch(/two fields in stock are called "item"/);
    const rule = await r.bots.made.change(ALICE, bot, { op: "add_rule", rule: "Ask before reordering anything over ₹5,000" });
    expect(rule.ok && rule.value.principles.at(-1)).toBe("Ask before reordering anything over ₹5,000");
  });
});

describe("its tools in a run", () => {
  it("gives the bot its rows and its blueprint, and adds a row it was told to", async () => {
    let n = 0;
    const { r } = await shopBot((sent) => (sent.purpose !== "bot.run" ? "-" : n++ === 0 ? { toolCalls: [toolCall("rows_add", { table: "stock", row: { item: "Sugar", qty: 4 } })] } : "Added sugar."));
    const answer = await r.bots.ask(ALICE, "shop-keeper", { message: "add 4 sugar" });
    expect(answer.text).toBe("Added sugar.");
    const first = r.model.of("bot.run")[0]!;
    expect(first.tools.map((t) => t.name)).toEqual(expect.arrayContaining(["rows_list", "rows_add", "rows_update", "rows_delete", "bot_change", "site_act"]));
    expect(first.user).toContain("Table stock (\"Stock\")");
    expect(first.user).toContain("Job low (\"Low stock check\", every day at 8 pm");
    const bot = (await r.store.getBot(ALICE, "shop-keeper"))!;
    expect((await r.bots.made.rows(ALICE, bot, "stock"))[0]!.data).toEqual({ item: "Sugar", qty: 4 });
  });
});

describe("a thing to do on a site", () => {
  it("is sealed for its owner, only on a site it may act on, and said back as not done yet", async () => {
    const { r, bot } = await shopBot();
    const ok = r.bots.made.siteAct(ALICE, bot, "seller.example.com", "Set the stock of Rice to 12 and save");
    expect(ok.ok && ok.said).toContain("has not been done yet");
    const token = ok.ok ? ok.value.token : "";
    expect(openTask(token, ALICE, 0)).toMatchObject({ site: "seller.example.com", task: "Set the stock of Rice to 12 and save", bot: { slug: "shop-keeper" } });
    expect(openTask(token, BOB, 0)).toBeNull();
    expect(r.bots.made.siteAct(ALICE, bot, "amazon.in", "Cancel it").ok).toBe(false);
    // What comes after is held to the same: every site of it one it may act on.
    expect(r.bots.made.siteAct(ALICE, bot, "seller.example.com", "Read the stock of Rice", [{ site: "amazon.in", task: "Order more" }])).toMatchObject({ ok: false, errors: [expect.stringContaining("amazon.in")] });
    expect(r.bots.made.siteAct(ALICE, bot, "seller.example.com", "Read the stock of Rice", [{ site: "https://www.seller.example.com/x", task: "Set it to 12" }]).ok).toBe(true);
  });
});
