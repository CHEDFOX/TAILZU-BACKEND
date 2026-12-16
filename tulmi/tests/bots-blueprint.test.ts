/**
 * A MADE BOT'S BLUEPRINT AT WORK (src/bots/blueprint): its rows checked against its fields, changing itself in its chat, its
 * jobs kept as routines, and steps on a site sealed for the phone and never paying.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CONNECTOR_TOKEN_KEY = "a".repeat(64); });

const { ALICE, BOB, rig, def, toolCall } = await import("./bots-rig.js");
const { Routines, MemoryRoutineStore } = await import("../src/routines/index.js");
const { readBlueprint, checkBlueprint } = await import("../src/bots/blueprint/types.js");
const { cleanRecord } = await import("../src/bots/blueprint/records.js");
const { openSiteAct, siteActStep } = await import("../src/bots/blueprint/siteAct.js");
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
    const paused = await r.bots.made.change(ALICE, bot, { op: "set_job", key: "low", on: false });
    expect(paused.ok && paused.said).toMatch(/Low stock check is paused/);
    expect((await routines.list(ALICE)).find((x) => x.task.includes("(low)"))!.status).toBe("paused");
    const gone = await r.bots.made.change(ALICE, paused.ok ? paused.value : bot, { op: "remove_job", key: "mail" });
    expect(gone.ok ? "" : gone.errors.join(" ")).toBe("");
    expect((await routines.list(ALICE)).some((x) => x.task.includes("(mail)"))).toBe(false);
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
    expect(first.user).toContain("Job low (\"Low stock check\", on)");
    const bot = (await r.store.getBot(ALICE, "shop-keeper"))!;
    expect((await r.bots.made.rows(ALICE, bot, "stock"))[0]!.data).toEqual({ item: "Sugar", qty: 4 });
  });
});

describe("steps on a site", () => {
  it("are sealed for their owner, said back, and never pay", async () => {
    const { r, bot } = await shopBot();
    const steps = [{ do: "open" as const, target: "https://seller.example.com/listings" }, { do: "click" as const, target: "Edit Rice" }, { do: "type" as const, target: "Stock", value: "12" }, { do: "click" as const, target: "Save" }];
    const ok = r.bots.made.siteAct(ALICE, bot, "seller.example.com", steps, "update rice stock");
    expect(ok.ok).toBe(true);
    const act = ok.ok ? openSiteAct(ok.value.token, ALICE, 0) : null;
    expect(act?.steps).toHaveLength(4);
    expect(ok.ok ? openSiteAct(ok.value.token, BOB, 0) : "x").toBeNull();
    const pay = r.bots.made.siteAct(ALICE, bot, "seller.example.com", [{ do: "click", target: "Proceed to pay" }], "pay");
    expect(!pay.ok && pay.errors[0]).toMatch(/always the person's own step/);
    const elsewhere = r.bots.made.siteAct(ALICE, bot, "amazon.in", steps, "x");
    expect(elsewhere.ok).toBe(false);
    // The phone's runner refuses to press paying whatever it is told.
    expect(siteActStep(act!)).toContain("PAYING.test(said(b))");
  });
});

describe("the steps screen", () => {
  async function setup() {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
    const { SCREENS } = await import("../src/experience/bots/kit.js");
    const { sealSiteAct } = await import("../src/bots/blueprint/siteAct.js");
    const s = sealSiteAct({ userId: ALICE, botId: "b", bot: "Shop keeper", site: "seller.example.com", steps: [{ do: "click", target: "Edit Rice" }, { do: "type", target: "Stock", value: "12" }], why: "update rice", now: Date.now() });
    const t = s.ok ? s.token : "";
    const id = t ? JSON.parse(Buffer.from(t.split(".")[0]!, "base64url").toString("utf8")).id as string : "";
    const run = (x: Record<string, unknown> = {}) => ({ id, site: "seller.example.com", state: "running", n: 1, total: 2, url: "https://www.seller.example.com/", start: "https://www.seller.example.com/", still: 0, tries: 0, stretches: 1, at: 1, ...x });
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const build = (client: "phone" | "desktop", o: { user?: string; can?: string[]; run?: unknown } = {}) => buildBotsScreen({ screenId: SCREENS.siteAct, client, params: { t }, tzOffsetMinutes: IST, user: { id: o.user ?? ALICE, name: "A" },
      can: new Set(o.can ?? ["BotsKit", "SiteView", "SiteViewWait"]) as never, desk: { pages: client === "desktop", notes: false } } as never,
      fakeDeps({ api: o.run ? { "POST /v1/botsapp/bots/sites/act/run": { run: o.run } } : {}, calls }));
    return { build, run, t, calls };
  }

  it("starts as it opens, with no Start: the steps ticked off as they are done, unseen, and nothing for them to do", async () => {
    const { build, run, t, calls } = await setup();
    const r = await build("phone", { run: run() });
    expect(calls.find((c) => c.path === "/v1/botsapp/bots/sites/act/run")?.body).toEqual({ t });
    const phone = JSON.stringify(r);
    // The site by its name, never its address (catalog.ts siteName).
    expect(phone).toContain("Shop keeper on Seller");
    expect(phone).not.toContain("on seller.example.com");
    expect(phone).toContain("Press \\\"Edit Rice\\\"");
    expect(phone).toContain("You don't need to do anything.");
    expect(phone).not.toContain("\"Start\"");
    expect(phone).toContain("x0-act-");
    expect(phone).toContain("/v1/botsapp/bots/sites/act/run/");
    expect(phone).toContain('"mode":"read"');
  });

  it("done, signed out, or could not: said plainly, and kindly", async () => {
    const { build, run } = await setup();
    expect(JSON.stringify(await build("phone", { run: run({ state: "done", n: 2 }) }))).toContain("Done on Seller");
    const out = JSON.stringify(await build("phone", { run: run({ state: "signin" }) }));
    expect(out).toContain("Sign in to Seller");
    expect(out).toContain("Carry on");
    const stuck = JSON.stringify(await build("phone", { run: run({ state: "stuck" }) }));
    expect(stuck).toContain("Sorry about this");
    expect(stuck).toContain("We're having a little trouble with Seller right now, so I couldn't finish this. 1 of the 2 steps is done. Please try again in a bit.");
  });

  it("an older phone runs them on the site's own page at once; the window sends them to the phone; not theirs, run out", async () => {
    const { build } = await setup();
    const old = await build("phone", { can: ["BotsKit", "SiteView"] });
    const sv = JSON.stringify(old);
    expect(sv).toContain('"mode":"signin"');
    expect(sv).toContain("x0-act-");
    expect(sv).not.toContain("\"Start\"");
    expect(JSON.stringify(await build("desktop"))).toContain("runs in the X0 app on your phone");
    expect(JSON.stringify(await build("phone", { user: BOB }))).toContain("These steps have run out");
  });
});

