/**
 * MAKING ANY KIND OF BOT FROM ONE SENTENCE (Bots.make, bots/blueprint/maker.ts): designed, asked about only what can't be
 * worked out, held to what is real, tried in a sandbox, repaired once, then made with its tables and jobs.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { ALICE, rig, toolCall } = await import("./bots-rig.js");
const { Routines } = await import("../src/routines/index.js");
const { MemoryRoutineStore } = await import("../src/routines/store.js");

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
  it("asks what it can't work out, then makes the bot, its table and its job", async () => {
    const { r, routines } = await maker((sent) => {
      if (sent.purpose === "bot.blueprint") return { json: STOCK };
      if (sent.purpose === "bot.run") return "ok";
      return "-";
    });
    const first = await r.bots.make(ALICE, { sentence: "a bot that keeps my shop stock and tells me what is low" });
    expect(first.kind).toBe("questions");
    if (first.kind !== "questions") return;
    expect(first.questions[0]!.options).toEqual(["7 pm", "9 pm"]);
    const made = await r.bots.make(ALICE, { token: first.token, answers: { time: "7 pm" } });
    expect(made.kind).toBe("made");
    if (made.kind !== "made") return;
    expect(made.said[0]).toBe("Made Shop stock.");
    expect(made.said).toContain("Low stock: every day at 8 pm.");
    const bot = (await r.store.getBot(ALICE, made.bot.slug))!;
    expect(bot.blueprint!.tables[0]!.key).toBe("stock");
    expect(bot.blueprint!.jobs[0]!.routine).toBeTruthy();
    expect((await routines.list(ALICE))[0]!.bot.slug).toBe(made.bot.slug);
    // The answers reached the design.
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
  const { fakeDeps, IST } = await import("./support/fixtures.js");
  const { lintTree } = await import("./support/lint.js");
  const { sealMakeToken } = await import("../src/bots/blueprint/maker.js");
  const can = { has: () => true } as unknown as Set<string>;
  const build = (screenId: string, client: "phone" | "desktop", params: Record<string, unknown>, api: Record<string, unknown> = {}) =>
    buildBotsScreen({ screenId, client, params, tzOffsetMinutes: IST, user: { id: ALICE, name: "A" }, can, desk: { pages: client === "desktop", notes: true } } as never, fakeDeps({ api }));

  it("make: one box, examples, and the questions drawn from the token", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const d = await build("bots.make", client, {});
      expect(lintTree(d.root!), client).toEqual([]);
      const ask = await build("bots.make", client, { step: "ask", token: sealMakeToken("keep my stock", [{ id: "time", ask: "When should it tell you?", options: ["7 pm", "9 pm"] }]) });
      expect(lintTree(ask.root!), client).toEqual([]);
      const s = JSON.stringify(ask);
      expect(s).toContain("When should it tell you?");
      expect(s).toContain("9 pm");
      expect(s).toContain("$state.a_time");
    }
  });

  it("a made bot's page is drawn from its blueprint: numbers, a form for each table, its rows, its jobs and where it works", async () => {
    const view = {
      blueprint: { v: 1, tables: STOCK.blueprint.tables, connections: [{ kind: "app", id: "gmail", may: "read" }, { kind: "site", site: "seller.example.com", may: "act" }], jobs: [{ ...STOCK.blueprint.jobs[0], on: true }], metrics: STOCK.blueprint.metrics },
      numbers: [{ label: "Items", value: 2, money: false }],
      rows: { stock: [{ id: "r1", data: { item: "Rice", qty: 12 }, at: 1 }] },
      jobs: [{ key: "low", name: "Low stock", task: "x", on: true, when: "every day at 8 pm", next: "Today at 8 pm", last: null, paused: "", tell: "each" }],
      finds: [{ job: "Low stock", text: "Rice is down to 3.", words: "Today at 2 pm" }], offers: [{ source: "google-calendar", name: "Google Calendar" }], names: { gmail: "Gmail" },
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
      for (const want of ["Shop stock is ready", "Undo", "Items", "Add to Stock", "Rice", "Low stock", "Every day at 8 pm", "Where it works", "Connect", "seller.example.com", "Found lately", "Rice is down to 3.", "+ Google Calendar", "Add a page, like mysite.com/prices", "Ask Shop stock"]) expect(s, `${client}: ${want}`).toContain(want);
      expect(s).toContain("POST");
      expect(s).toContain("/v1/bots/shop-stock/rows");
      expect(s).toContain("/v1/bots/shop-stock/jobs/low");
      expect(s).toContain("/v1/bots/shop-stock/where");
      expect(s).toContain('"screenId":"bots.job"');
    }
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
  const { fakeDeps, IST } = await import("./support/fixtures.js");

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
