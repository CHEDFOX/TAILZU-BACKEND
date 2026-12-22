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

  it("a made bot has no page of its own data: it opens like any bot of theirs, with nothing of its tables or jobs on it", async () => {
    const api = {
      "GET /v1/bots/shop-stock": { bot: { slug: "shop-stock", name: "Shop stock", colour: "sand", purpose: "Keeps your stock.", builtin: false, principles: [], skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] }, knowledge: [], tone: "", visibility: "private", budgets: { perRequestPaise: 150, dailyPaise: 800 } } },
      "GET /v1/bots/shop-stock/made": { blueprint: { v: 1, tables: STOCK.blueprint.tables, connections: [], jobs: [], metrics: [], flows: [] }, numbers: [{ label: "Items", value: 2, money: false }], rows: { stock: [{ id: "r1", data: { item: "Rice", qty: 12 }, at: 1 }] }, jobs: [] },
    };
    for (const client of ["phone", "desktop"] as const) {
      const p = await build("bots.bot", client, { slug: "shop-stock", made: "1" }, api);
      expect(lintTree(p.root!), client).toEqual([]);
      const s = JSON.stringify(p);
      expect(s).toContain("Shop stock");
      for (const gone of ["is ready", "Undo", "Add to Stock", "Rice", "Does by itself", "/v1/bots/shop-stock/rows"]) expect(s, `${client}: ${gone}`).not.toContain(gone);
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

  it("the make page is one tall card: the bot on top, its name, a placeholder for what it is, and nothing else to read", async () => {
    const { MAKE_PLACEHOLDER, NAME_PLACEHOLDER } = await import("../src/experience/bots/screens/bots/makeAny.js");
    for (const client of ["phone", "desktop"] as const) {
      const d = await build("bots.make", client);
      expect(lintTree(d.root!), client).toEqual([]);
      const s = JSON.stringify(d);
      expect(s).toContain(MAKE_PLACEHOLDER);
      expect(s).toContain('"BotBuddy"');
      expect(s).toContain("Make it");
      // the card is tall; the bot is on top, then its name, then what it is
      expect(s).toContain(`"minHeight":${client === "desktop" ? 380 : 400}`);
      expect(s.indexOf('"BotBuddy"')).toBeLessThan(s.indexOf(NAME_PLACEHOLDER));
      expect(s.indexOf(NAME_PLACEHOLDER)).toBeLessThan(s.indexOf(MAKE_PLACEHOLDER));
      expect(d.state).toMatchObject({ name: "", sentence: "" });
      expect(s).toContain('"name":"$state.name"');
      for (const gone of ["For example", "tutor", "shop's stock", "Say who or what it should be"]) expect(s, gone).not.toContain(gone);
    }
  });

  it("Make it goes back to Xobe: no bot is opened on its own, and no page about the bot follows", async () => {
    const d = await build("bots.make", "phone");
    const s = JSON.stringify(d);
    expect(s).toContain("/v1/bots/make");
    expect(s).not.toContain('"screenId":"bots.bot"');
    expect(s).not.toContain('"screenId":"bots.chat"');
    const { toTalk } = await import("../src/experience/bots/screens/shell/modeHead.js");
    expect(s).toContain(JSON.stringify(toTalk));
  });

  it("Xobe says the bot is ready and how to reach it, in Xobe's chat, when it was made from its own screen; made from Talk, Xobe's turn already says it", async () => {
    const { readyWords } = await import("../src/bots/service.js");
    expect(readyWords("House money", "house-money", [])).toBe("House money is ready. Type /house-money to talk to it, or just ask me.");
    expect(readyWords("House money", "house-money", [{ name: "Gmail" }])).toBe("House money is ready. Type /house-money to talk to it, or just ask me. Connect Gmail so it can do its job.");
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: STOCK } : sent.purpose === "bot.run" ? "ok" : "-"));
    const told: Array<{ userId: string; text: string }> = [];
    r.bots.useMadeNote(async (userId, text) => { told.push({ userId, text }); });
    await r.bots.make(ALICE, { sentence: "a bot that keeps my shop stock and tells me what is low" }, undefined, { tell: true });
    expect(told).toEqual([{ userId: ALICE, text: "Shop stock is ready. Type /shop-stock to talk to it, or just ask me." }]);
    await r.bots.make(ALICE, { sentence: "a bot that keeps my other shop's stock" });
    expect(told).toHaveLength(1);
  });

  it("the name is theirs to choose: kept as given, its /name comes from it, and the design is told; left empty, the maker names it", async () => {
    const { makeName } = await import("../src/bots/service.js");
    expect(makeName("  /Dukaan   helper ")).toBe("Dukaan helper");
    expect(makeName("x")).toBe("");
    expect(makeName(7)).toBe("");
    expect(makeName("a".repeat(80))).toHaveLength(40);
    const { r } = await maker((sent) => (sent.purpose === "bot.blueprint" ? { json: STOCK } : sent.purpose === "bot.run" ? "ok" : "-"));
    const told: string[] = [];
    r.bots.useMadeNote(async (_u, text) => { told.push(text); });
    const made = await r.bots.make(ALICE, { sentence: "a bot that keeps my shop stock and tells me what is low", name: "Dukaan helper" }, undefined, { tell: true });
    expect(made.kind === "made" && made.bot).toMatchObject({ name: "Dukaan helper", slug: "dukaan-helper" });
    expect(told).toEqual(["Dukaan helper is ready. Type /dukaan-helper to talk to it, or just ask me."]);
    expect(r.model.of("bot.blueprint")[0]!.user).toContain("Its name, chosen by its owner (use it as given):\n<<<\nDukaan helper\n>>>");
    // no name given: the design's own
    const other = await r.bots.make(ALICE, { sentence: "a bot that keeps my other shop's stock", name: "" });
    expect(other.kind === "made" && other.bot.name).toBe("Shop stock");
    expect(r.model.of("bot.blueprint").at(-1)!.user).not.toContain("chosen by its owner");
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

  it("draws the made bot as a card under Talk's words, with nothing to open (and an old questions card as it was)", async () => {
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
    // said, with nothing to open: a bot is asked for through Xobe
    expect(m).not.toContain("Open Rent keeper");
    expect(m).not.toContain('"slug":"rent-keeper"');
  });
});
