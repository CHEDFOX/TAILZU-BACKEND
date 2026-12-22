/**
 * MAKING ANY KIND OF BOT FROM ONE SENTENCE (Bots.make, bots/blueprint/maker.ts): designed, asked about only what can't be
 * worked out, held to what is real, tried in a sandbox, repaired once, then made with its tables and jobs.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { ALICE, rig, toolCall } = await import("./bots-rig.js");
const { Routines, MemoryRoutineStore } = await import("../src/routines/index.js");

const STOCK = {
  name: "Shop stock", purpose: "Keeps your shop's stock and tells you each evening what is low.", colour: "sand", rules: ["Ask before ordering more"],
  skills: { web: false, files: false, artifacts: false, research: false }, tone: "brief",
  blueprint: {
    tables: [{ key: "stock", name: "Stock", title: "item", fields: [{ key: "item", label: "Item", type: "text", required: true }, { key: "qty", label: "Quantity", type: "number" }] }],
    connections: [], jobs: [{ key: "low", name: "Low stock", task: "Tell me what is under 5.", trigger: { kind: "schedule", schedule: { every: "day", minute: 1200 } } }],
    metrics: [{ label: "Items", table: "stock", op: "count" }],
  },
  questions: [{ id: "time", ask: "When should it tell you?", options: ["7 pm", "9 pm"] }],
  tests: ["Add 10 rice"],
};

async function maker(answer: Parameters<typeof rig>[0]) {
  const r = await rig(answer);
  const routines = new Routines({ store: new MemoryRoutineStore(), bots: r.bots as never, max: 20 });
  r.bots.useRoutines(routines);
  return { r, routines };
}

describe("making a bot from a sentence", () => {
  it("asks nothing back: one sentence makes the bot, its table and its job", async () => {
    const { r, routines } = await maker((sent) => {
      if (sent.purpose === "bot.blueprint") return { json: STOCK };
      if (sent.purpose === "bot.run") return "ok";
      return "-";
    });
    // The design still carries questions (an older model's habit): nothing is asked back, the bot is made in one step.
    const made = await r.bots.make(ALICE, { sentence: "a bot that keeps my shop stock and tells me what is low" });
    expect(made.kind).toBe("made");
    if (made.kind !== "made") return;
    expect(made.said[0]).toBe("Made Shop stock.");
    expect(made.said).toContain("Low stock: every day at 8 pm.");
    const bot = (await r.store.getBot(ALICE, made.bot.slug))!;
    expect(bot.blueprint!.tables[0]!.key).toBe("stock");
    expect(bot.blueprint!.jobs[0]!.routine).toBeTruthy();
    expect((await routines.list(ALICE))[0]!.bot.slug).toBe(made.bot.slug);
    expect(r.model.of("bot.blueprint")).toHaveLength(1);
    // The maker is told to decide, not to ask.
    expect(r.model.of("bot.blueprint")[0]!.system).toContain("Ask nothing back");
    expect(r.model.of("bot.blueprint")[0]!.system).not.toContain('"questions"');
  });

  it("whoever makes a bot is given their daily update, for their own midnight", async () => {
    const r = await rig((sent) => (sent.purpose === "bot.blueprint" ? { json: STOCK } : sent.purpose === "bot.run" ? "ok" : "-"));
    const store = new MemoryRoutineStore();
    r.bots.useRoutines(new Routines({ store, bots: r.bots as never, max: 20, daily: { minute: 0 } }));
    await r.bots.make(ALICE, { sentence: "a bot that keeps my shop stock and tells me what is low", tz: 330 });
    await new Promise((x) => setTimeout(x, 10));
    const daily = (await store.list(ALICE)).filter((x) => x.bot === "talk");
    expect(daily).toMatchObject([{ task: "Daily update", schedule: { every: "day", minute: 0 }, tz: 330, status: "on" }]);
  });

  it("a link from the old two-step make still works: its sentence and answers are taken, and the bot is made", async () => {
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: STOCK } : sent.purpose === "bot.run" ? "ok" : "-"));
    const { sealMakeToken } = await import("../src/bots/blueprint/maker.js");
    const made = await r.bots.make(ALICE, { token: sealMakeToken("a bot that keeps my shop stock", []), answers: { time: "7 pm" } });
    expect(made.kind).toBe("made");
    expect(r.model.of("bot.blueprint").at(-1)!.user).toContain("- time: 7 pm");
  });

  it("tries its sample tasks in a sandbox and repairs what failed before making it", async () => {
    let designs = 0;
    const { r } = await maker((sent) => {
      if (sent.purpose === "bot.blueprint") { designs++; return { json: { ...STOCK, questions: [] } }; }
      // The sandbox run tries a field the table does not have.
      if (sent.purpose === "bot.run") return sent.messages.some((m) => m.role === "tool") ? "done" : { toolCalls: [toolCall("rows_add", { table: "stock", row: { colour: "red" } })] };
      return "-";
    });
    const made = await r.bots.make(ALICE, { sentence: "keep my shop stock" });
    expect(made.kind).toBe("made");
    expect(designs).toBe(2);
    expect(r.model.of("bot.blueprint").at(-1)!.user).toContain("Fix these in the design");
    // Nothing the sandbox wrote was kept.
    const bot = (await r.store.getBot(ALICE, made.kind === "made" ? made.bot.slug : ""))!;
    expect((await r.bots.made.rows(ALICE, bot)).length).toBe(0);
  });

  it("holds the design to what is real: an app that isn't there is repaired out, one not connected is said", async () => {
    const withApps = { ...STOCK, questions: [], blueprint: { ...STOCK.blueprint, connections: [{ kind: "app", id: "nope-app", may: "read" }] } };
    let n = 0;
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: n++ === 0 ? withApps : { ...STOCK, questions: [] } } : sent.purpose === "bot.run" ? "ok" : "-"));
    const made = await r.bots.make(ALICE, { sentence: "keep my stock" });
    expect(made.kind).toBe("made");
    expect(r.model.of("bot.blueprint")[1]!.user).toContain('there is no app "nope-app"');
  });

  it("says why when the design can't be made, and makes nothing", async () => {
    const { r } = await maker(() => new Error("down"));
    await expect(r.bots.make(ALICE, { sentence: "keep my stock" })).rejects.toMatchObject({ code: "model_down" });
    expect(await r.store.listBots(ALICE)).toHaveLength(0);
  });
});

describe("the screens", async () => {
  const { buildBotsScreen } = await import("../src/experience/bots/index.js");
  const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
  const { lintTree } = await import("../src/experience/bots/lint.js");
  const { sealMakeToken } = await import("../src/bots/blueprint/maker.js");
  const can = { has: () => true } as unknown as Set<string>;
  const build = (screenId: string, client: "phone" | "desktop", params: Record<string, unknown>, api: Record<string, unknown> = {}) =>
    buildBotsScreen({ screenId, client, params, tzOffsetMinutes: IST, user: { id: ALICE, name: "A" }, can, desk: { pages: client === "desktop", notes: true } } as never, fakeDeps({ api }));

  it("make: one box and one step; an old second-step link opens it with the sentence it carried, and no questions", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const d = await build("bots.make", client, {});
      expect(lintTree(d.root!), client).toEqual([]);
      const old = await build("bots.make", client, { step: "ask", token: sealMakeToken("keep my stock", [{ id: "time", ask: "When should it tell you?", options: ["7 pm", "9 pm"] }]) });
      expect(lintTree(old.root!), client).toEqual([]);
      const s = JSON.stringify(old);
      expect(old.state).toMatchObject({ sentence: "keep my stock" });
      for (const gone of ["When should it tell you?", "9 pm", "quick thing"]) expect(s, gone).not.toContain(gone);
    }
  });

  it("a made bot's page is drawn from its blueprint: numbers, a form for each table, its rows, its jobs and where it works", async () => {
    const view = {
      blueprint: { v: 1, tables: STOCK.blueprint.tables, connections: [{ kind: "app", id: "gmail", may: "read" }, { kind: "site", site: "seller.example.com", may: "act" }], jobs: [{ ...STOCK.blueprint.jobs[0], on: true }], metrics: STOCK.blueprint.metrics },
      numbers: [{ label: "Items", value: 2, money: false }],
      rows: { stock: [{ id: "r1", data: { item: "Rice", qty: 12 }, at: 1 }] },
      jobs: [{ key: "low", name: "Low stock", task: "x", on: true, when: "every day at 8 pm", next: "Today at 8 pm", last: null, paused: "" }],
    };
    const api = {
      "GET /v1/bots/shop-stock": { bot: { slug: "shop-stock", name: "Shop stock", colour: "sand", purpose: "Keeps your stock.", builtin: false, principles: [], skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: ["gmail"] } } },
      "GET /v1/bots/shop-stock/made": view,
      "GET /v1/bots/shop-stock/connectors": { connectors: [{ id: "gmail", name: "Gmail", status: "not_connected" }] },
    };
    for (const client of ["phone", "desktop"] as const) {
      const p = await build("bots.bot", client, { slug: "shop-stock", made: "1", said: ["Made Shop stock.", "Low stock: every day at 8 pm."] }, api);
      expect(lintTree(p.root!), client).toEqual([]);
      const s = JSON.stringify(p);
      for (const want of ["Shop stock is ready", "Undo", "Items", "Add to Stock", "Rice", "Low stock", "Every day at 8 pm", "Connect Gmail", "Does by itself", "Ask Shop stock"]) expect(s, `${client}: ${want}`).toContain(want);
      expect(s).toContain("POST");
      expect(s).toContain("/v1/bots/shop-stock/rows");
      expect(s).toContain("/v1/bots/shop-stock/jobs/low");
    }
  });
});

describe("any kind of bot, and how it works (docs/bots.md section 12)", async () => {
  const { buildBotsScreen } = await import("../src/experience/bots/index.js");
  const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
  const { lintTree } = await import("../src/experience/bots/lint.js");
  const can = { has: () => true } as unknown as Set<string>;
  const build = (screenId: string, client: "phone" | "desktop", params: Record<string, unknown> = {}, api: Record<string, unknown> = {}) =>
    buildBotsScreen({ screenId, client, params, tzOffsetMinutes: IST, user: { id: ALICE, name: "A" }, can, desk: { pages: client === "desktop", notes: true } } as never, fakeDeps({ api }));

  it("the make page is the box: three short examples unlike each other, and no paragraph explaining what a bot is", async () => {
    const { MAKE_EXAMPLES } = await import("../src/experience/bots/screens/bots/makeAny.js");
    expect(MAKE_EXAMPLES).toHaveLength(3);
    expect(MAKE_EXAMPLES[0]).toMatch(/tutor/);
    for (const e of MAKE_EXAMPLES) expect(e.length).toBeLessThanOrEqual(48);
    for (const client of ["phone", "desktop"] as const) {
      const d = await build("bots.make", client);
      expect(lintTree(d.root!), client).toEqual([]);
      const s = JSON.stringify(d);
      for (const e of MAKE_EXAMPLES) expect(s).toContain(e);
      expect(s).toContain("Making it…");
      for (const gone of ["Say who or what it should be", "For example", "its own way of working", "working out how it should do its job"]) expect(s, gone).not.toContain(gone);
    }
  });

  it("a made bot's page is what it is and one way in: the rest is folded, and how it works is not on it", async () => {
    const flow = { key: "restock", name: "Restock check", for: "working out what to reorder", done: ["Names every item under five"],
      stages: [{ key: "gather", name: "Gather", does: "Read the stock.", hands: "the low items" }, { key: "tell", name: "Tell", does: "Say it.", hands: "" }] };
    const view = {
      blueprint: { v: 1, tables: STOCK.blueprint.tables, connections: [{ kind: "app", id: "gmail", may: "read" }, { kind: "app", id: "sheets", may: "read" }, { kind: "site", site: "seller.example.com", may: "read" }], jobs: [], metrics: [], flows: [flow], look: { avatar: "scout", moment: "juggle", work: "sweat" } },
      numbers: [], rows: { stock: [{ id: "r1", data: { item: "Rice", qty: 12 }, at: 1 }] },
      jobs: [{ key: "low", name: "Low stock", task: "x", on: true, when: "every day at 8 pm", next: "Today at 8 pm", last: { words: "Today at noon", status: "done", text: "ok" }, paused: "" }],
    };
    const api = {
      "GET /v1/bots/shop-stock": { bot: { slug: "shop-stock", name: "Shop stock", colour: "sand", purpose: "Keeps your stock.", builtin: false, principles: [], skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] }, knowledge: [], tone: "", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 800 } } },
      "GET /v1/bots/shop-stock/made": view,
      "GET /v1/bots/shop-stock/connectors": { connectors: [{ id: "gmail", name: "Gmail", status: "not_connected" }, { id: "sheets", name: "Sheets", status: "connected" }] },
    };
    for (const client of ["phone", "desktop"] as const) {
      const p = await build("bots.bot", client, { slug: "shop-stock", made: "1", said: ["Made Shop stock.", "Low stock: every day at 8 pm."] }, api);
      expect(lintTree(p.root!), client).toEqual([]);
      const s = JSON.stringify(p);
      // folded until tapped: the table and the jobs each start shut
      expect(p.state).toMatchObject({ show_stock: false, show_jobs: false });
      // only what needs the person: the app that is not connected. The connected one and the site say nothing
      expect(s).toContain("Connect Gmail");
      for (const gone of ["How it works", "Restock check", "Gather", "then checked", "Where it works", "Sheets", "seller.example.com", "Low stock: every day at 8 pm.", "Last: ", "Next: "]) expect(s, `${client}: ${gone}`).not.toContain(gone);
      // Ask is the footer, always in reach
      expect(JSON.stringify(p.footer ?? (p as { root: unknown }).root)).toContain("Ask Shop stock");
    }
  });

  it("a row reads as its values: no labels in front, and a date as a day", async () => {
    const tables = [{ key: "spent", name: "Spent", title: "what", fields: [{ key: "what", label: "What", type: "text", required: true }, { key: "amount", label: "Amount", type: "money" }, { key: "on", label: "Date", type: "date" }, { key: "paid", label: "Paid", type: "yesno" }] }];
    const view = { blueprint: { v: 1, tables, connections: [], jobs: [], metrics: [], flows: [], look: { avatar: "scout", moment: "juggle", work: "sweat" } }, numbers: [], rows: { spent: [{ id: "r1", data: { what: "Rent", amount: 6000, on: "2026-12-01", paid: true }, at: 1 }] }, jobs: [] };
    const api = {
      "GET /v1/bots/shop-stock": { bot: { slug: "shop-stock", name: "Shop stock", colour: "sand", purpose: "Keeps your stock.", builtin: false, principles: [], skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] }, knowledge: [], tone: "", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 800 } } },
      "GET /v1/bots/shop-stock/made": view, "GET /v1/bots/shop-stock/connectors": { connectors: [] },
    };
    const s = JSON.stringify(await build("bots.bot", "phone", { slug: "shop-stock" }, api));
    expect(s).toContain("₹6,000 · 1 Dec · Paid");
    expect(s).not.toContain("2026-12-01");
  });

  it("making keeps the bot's workflow, and does not recite it: what it says is its jobs and what it needs", async () => {
    const withFlow = { ...STOCK, questions: [], blueprint: { ...STOCK.blueprint, flows: [{ key: "restock", name: "Restock check", for: "working out what to reorder", stages: [{ key: "gather", name: "Gather", does: "Read the stock.", hands: "" }, { key: "tell", name: "Tell", does: "Say it.", hands: "" }], done: [] }] } };
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: withFlow } : sent.purpose === "bot.run" ? "ok" : "-"));
    const made = await r.bots.make(ALICE, { sentence: "keep my shop's stock and tell me what to reorder" });
    expect(made.kind === "made" && made.said.join(" ")).not.toMatch(/Gather|Restock check/);
    const bot = (await r.store.getBot(ALICE, made.kind === "made" ? made.bot.slug : ""))!;
    expect(bot.blueprint!.flows.map((f) => f.key)).toEqual(["restock"]);
    // designed on the tier that thinks
    expect(r.model.of("bot.blueprint")[0]!.tier).toBe("strong");
  });
});

describe("its Blip and its colour", async () => {
  const { readBlueprint } = await import("../src/bots/blueprint/types.js");
  const { botLook } = await import("../src/experience/bots/palette.js");
  const { botTileSpec } = await import("../src/experience/bots/kit.js");

  it("is one of the Blip characters with moments of its own; anything else is Blip juggling", () => {
    expect(readBlueprint({ look: { avatar: "scout", moment: "sweat", work: "juggle" } })!.look).toEqual({ avatar: "scout", moment: "sweat", work: "juggle" });
    expect(readBlueprint({ look: { avatar: "postie", moment: "m.sort" } })!.look).toEqual({ avatar: "blip", moment: "juggle", work: "sweat" });
    expect(readBlueprint({})!.look.avatar).toBe("blip");
  });

  it("is made neutral, whatever colour it was designed with, and its card plays its moments", async () => {
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: { ...STOCK, questions: [], colour: "plum", blueprint: { ...STOCK.blueprint, look: { avatar: "sage", moment: "juggle", work: "sweat" } } } } : sent.purpose === "bot.run" ? "ok" : "-"));
    const made = await r.bots.make(ALICE, { sentence: "keep my stock" });
    expect(made.kind === "made" && made.bot.colour).toBe("stone");
    expect(botLook("shop-stock", "plum").color).toBe("#6E6E6E");
    const live = { slug: "shop-stock", name: "Shop stock", builtin: false, state: "idle", working: false, needs: 0, purpose: "x", color: "#6E6E6E", icon: "spark", look: { avatar: "sage", moment: "juggle", work: "sweat" } } as never;
    expect(botTileSpec(live, { idle: "x" })).toMatchObject({ avatar: "sage", moment: "juggle", momentMode: "loop" });
    expect(botTileSpec({ ...(live as object), working: true } as never, { idle: "x" })).toMatchObject({ moment: "sweat" });
  });
});

describe("making a bot from Talk", async () => {
  const { buildBotsScreen } = await import("../src/experience/bots/index.js");
  const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");

  it("the router understands an ask to make a bot, in Talk only", async () => {
    const { r } = await maker((sent) => (sent.purpose === "bot.pick" ? { json: { bot: "make", confidence: 0.9 } } : "-"));
    const ctx = { attachments: [], recent: [], mode: "text" as const };
    const t = await r.bots.target(ALICE, "any", "make me a bot that tracks my rent", ctx, undefined, { everyApp: true });
    expect(t.kind).toBe("front");
    expect(t.reasons).toContain("model:make");
    expect(r.model.of("bot.pick")[0]!.user).toContain("Also: make");
  });

  it("draws the questions or the made bot as a card under Talk's words", async () => {
    const thread = (made: unknown) => ({ "GET /v1/botsapp/talk?limit=40&window=1": { turns: [
      { id: "m1", role: "me", text: "make me a bot that tracks my rent", at: 1 },
      { id: "b1", role: "bot", text: "I can make that.", at: 2, did: { made: JSON.stringify(made) } },
    ], session: "s", people: [] } });
    const build = (api: Record<string, unknown>) => buildBotsScreen({ screenId: "bots.talk", client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ALICE, name: "A" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true } } as never, fakeDeps({ api }));
    const q = JSON.stringify(await build(thread({ kind: "questions", token: "tok123", asks: ["What day is rent due?"] })));
    expect(q).toContain("Two quick things");
    expect(q).toContain("What day is rent due?");
    expect(q).toContain("tok123");
    const m = JSON.stringify(await build(thread({ kind: "made", slug: "rent-keeper", name: "Rent keeper", said: ["Made Rent keeper."] })));
    expect(m).toContain("Rent keeper is ready");
    expect(m).toContain("Open Rent keeper");
    expect(m).toContain("rent-keeper");
  });
});
