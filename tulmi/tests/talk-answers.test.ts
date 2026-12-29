/**
 * WHERE AN ASK IN TALK GOES, AND WHAT ITS ANSWER HAS TO WORK WITH (docs/talk-door.md sections 6f and 6p, docs/bots.md).
 *
 *   - what nobody was picked for goes to Talk's own bot, which has tools: a word in the message ("screen", "card", "error") sends it
 *     nowhere on its own once the picker has read it. A page is made when the picker says one was asked for, and only where pages are made
 *   - a page made in an answer has a button that opens it
 *   - an ask judged to need thought gets a tier that thinks, room for the thinking on top of the answer's, and money for a look at the
 *     web and an answer after it
 *   - the bots' own message says what to do with a poor result, and keeps the last rules when there are many
 *   - Nudj and Keylessbord can look something up in Talk, and only there
 *   - something asked as a statement is not small talk
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { talkRig, ALICE } = await import("./talk-rig.js");
const { rig, toolCall, def } = await import("./bots-rig.js");
const { getConfig } = await import("../src/config.js");
const { pickerUser, roadOf } = await import("../src/bots/door.js");
const { lookLines } = await import("../src/bots/look.js");
const { botUserMessage } = await import("../src/bots/prompt.js");
const { builtinBot, builtinBots } = await import("../src/bots/builtin.js");
const { scopeMessage } = await import("../src/bots/scope.js");
const { REPLY_TOKENS } = await import("../src/front/path.js");
const { REASONING_ALLOWANCE } = await import("../src/agent/reasoning.js");
const { tierTable } = await import("../src/code/brain/tiers.js");
type Sent = import("./bots-rig.js").Sent;
type Answer = import("./bots-rig.js").Answer;

const NOON = Date.UTC(2026, 11, 26, 6, 30, 0);
const none = { attachments: [], recent: [], mode: "text" as const };
const XOBE = { everyApp: true, own: true };
const PAGES = { service: {} } as never;
const picks = (bot: string | null, o: Record<string, unknown> = {}, run: (s: Sent, n: number) => Answer = () => "Here you go.") => (s: Sent, n: number): Answer => (s.purpose === "bot.pick" ? { json: { bot, confidence: 0.9, ...o } } : run(s, n));

describe("what nobody was picked for", () => {
  // Each of these holds a word that used to send it to a road with no tools, though the model had read it and named nobody.
  it.each([
    "which SIM card is best for Goa", "show me the menu of that place near me", "my phone screen is cracked, how much to fix it", "my income tax return shows an error",
    "make a card for my mother's birthday", "poster colour ya acrylic, bachche ke liye kya le", "what is the best website to book a train",
  ])("goes to Talk's own bot: %s", async (said) => {
    const r = await rig(picks(null), { artifacts: PAGES });
    expect(await r.bots.target(ALICE, "any", said, none, undefined, XOBE)).toMatchObject({ kind: "bot", bot: { slug: "talk" }, by: "model" });
  });

  it("a page is made when the picker says one was asked for, in whatever words, and only where pages can be made", async () => {
    const said = "mujhe apni dukaan ke liye kuch chahiye jo log phone pe dekh sakein";
    const on = await rig(picks("page"), { artifacts: PAGES });
    expect(await on.bots.target(ALICE, "any", said, none, undefined, XOBE)).toMatchObject({ kind: "front", bot: null, reasons: expect.arrayContaining(["model:page"]) });
    const off = await rig(picks("page"));
    expect(await off.bots.target(ALICE, "any", said, none, undefined, XOBE)).toMatchObject({ kind: "bot", bot: { slug: "talk" } });
    // With no front door there is no road at all, not even for a hello.
    expect(await on.bots.target(ALICE, "any", said, none, undefined, { ...XOBE, noRoads: true })).toMatchObject({ kind: "bot", bot: { slug: "talk" } });
  });

  it("the picker is told it can say so, and what it said is the road: the words are read by rules only when it could not be asked", () => {
    expect(pickerUser("anything", builtinBots(), { make: true })).toContain("page");
    const after = { ...none, recent: [{ said: "design a landing page for my bakery", by: "tailzu" }] };
    expect(roadOf("make it blue", after, ["model:page"])).toBe("design");
    expect(roadOf("make it blue", after, ["model:none"])).toBeNull();
    // With a file sent along, whoever reads the file answers.
    expect(roadOf("turn this into a page", { ...none, attachments: [{ name: "a.pdf", mime: "application/pdf" }] as never }, ["model:page"])).toBeNull();
    // With a project in hand a page is that project's own, not a new one beside it.
    expect(roadOf("make the settings page blue", { ...none, projectId: "p1" }, ["model:page"])).toBe("code");
    expect(roadOf("which EV is best for a family of five", none, ["model:research"])).toBe("research");
    expect(roadOf("shukriya bhai", none, ["model:hello"])).toBe("hello");
    // Words that look like a road are none when it read them and named none.
    for (const said of ["design a landing page for my bakery", "research the best EV cars in India with sources", "thanks!"]) expect(roadOf(said, none, ["model:none"]), said).toBeNull();
    // The rules decide only when the model could not be asked.
    const down = ["model:down:unavailable"];
    expect(roadOf("design a landing page for my bakery", none, down)).toBe("design");
    expect(roadOf("make it blue", after, down)).toBe("design");
    expect(roadOf("make it blue", none, down)).toBeNull();
    expect(roadOf("research the best EV cars in India with sources", none, down)).toBe("research");
    expect(roadOf("thanks!", none, down)).toBe("hello");
  });

  it("whole, from Talk: the front door makes the page whatever the words, and the thread has a button that opens it", async () => {
    const t = await talkRig(picks("page"), { at: NOON, artifacts: PAGES });
    const r = await t.say("mujhe apni dukaan ke liye kuch chahiye jo log phone pe dekh sakein");
    expect(t.handlers.calls.artifact).toHaveLength(1);
    expect(r.bot.opens).toEqual([{ label: "Open the page", url: expect.stringMatching(/^x0-page:/) }]);
    const drawn = await t.screen();
    expect(drawn).toContain("Open the page");
    // Its own screen, not a link the phone would hand to a browser.
    expect(drawn).not.toContain('"url":"x0-page:');
    expect(drawn).toContain(r.bot.opens[0]!.url.slice("x0-page:".length));
  });

  it("whole, with a project in hand: a page asked for there is not made beside it", async () => {
    const t = await talkRig(picks("page"), { at: NOON, artifacts: PAGES });
    const r = await t.say("make the settings page blue", { projectId: "11111111-1111-4111-8111-111111111111" });
    expect(t.r.model.of("bot.pick")).toHaveLength(1);
    expect(t.handlers.calls.artifact, JSON.stringify(r)).toHaveLength(0);
  });

  it("whole, with the front door off: Talk's bot answers instead of an error", async () => {
    const t = await talkRig(picks(null), { at: NOON, front: false });
    const r = await t.say("which SIM card is best for Goa");
    expect(r.status).toBe(200);
    expect(r.bot).toMatchObject({ text: "Here you go.", by: { slug: "talk" } });
  });
});

describe("an ask that needs thought", () => {
  const T = tierTable();
  const room = REASONING_ALLOWANCE[T.code.reasoning as keyof typeof REASONING_ALLOWANCE];

  it("thinks on a tier that thinks, with that room on top of the answer's, and money for the call after a look", async () => {
    expect(T.code.reasoning).not.toBe("none");
    const r = await rig(picks("talk", { deep: true }, (s) => (s.messages.at(-1)!.role === "tool" ? "Repair it." : { toolCalls: [toolCall("web_search", { query: "ac repair or replace" })] })), { paise: 90 });
    const a = await r.bots.ask(ALICE, "talk", { message: "should I repair my ten year old AC or replace it", everyApp: true, deep: true });
    const [first, second] = r.model.of("bot.run");
    expect([first!.tier, second!.tier]).toEqual(["code", "code"]);
    expect(second!.maxTokens).toBeGreaterThanOrEqual(REPLY_TOKENS.medium + room);
    // 90 for the look and 90 for the answer pass what an ordinary ask of this bot may cost when a call has to leave room for its worst case.
    expect(first!.capPaise).toBeGreaterThan(builtinBot("talk")!.budgets.perRequestPaise);
    expect(a.text).toBe("Repair it.");
    // An ordinary ask is as it was: its own tier, no more room, no more money.
    const plain = await rig();
    await plain.bots.ask(ALICE, "talk", { message: "should I repair my ten year old AC or replace it", everyApp: true });
    expect(plain.model.of("bot.run")[0]).toMatchObject({ tier: "cheap" });
    expect(plain.model.of("bot.run")[0]!.capPaise).toBeLessThanOrEqual(builtinBot("talk")!.budgets.perRequestPaise);
  });

  it("goes to the strong tier for the people BOT_STRONG names, and down a step at a time when one ask cannot hold it", async () => {
    const { BudgetExceeded } = await import("../src/code/brain/gateway.js");
    const c = getConfig();
    const was = c.BOT_STRONG;
    const ask = { message: "should I rent or buy", everyApp: true, deep: true };
    const tiers = async (who: typeof was, o: { pays?: boolean; deep?: boolean; over?: string[]; pictures?: boolean } = {}) => {
      c.BOT_STRONG = who;
      const over = () => new BudgetExceeded({ needPaise: 900, spentPaise: 0, budgetPaise: 400, scope: "call", purpose: "bot.run" });
      const r = await rig((s) => (o.over?.includes(s.tier) ? over() : "Rent."), { pays: o.pays === true });
      const a = await r.bots.ask(ALICE, "talk", { ...ask, deep: o.deep !== false, ...(o.pictures ? { pictures: [{ name: "a.png", mime: "image/png", data: Buffer.from("x") }] } : {}) });
      expect(a.text).toBe("Rent.");
      return r.model.of("bot.run").map((s) => s.tier);
    };
    try {
      expect(await tiers("off", { pays: true })).toEqual(["code"]);
      expect(await tiers("paid")).toEqual(["code"]);
      expect(await tiers("paid", { pays: true })).toEqual(["strong"]);
      expect(await tiers("all")).toEqual(["strong"]);
      expect(await tiers("all", { deep: false })).toEqual(["cheap"]);
      expect(await tiers("all", { over: ["strong"] })).toEqual(["strong", "code"]);
      expect(await tiers("all", { over: ["strong", "code"] })).toEqual(["strong", "code", "cheap"]);
      expect(await tiers("all", { pictures: true, over: ["strong"] })).toEqual(["strong", "vision"]);
      c.BOT_STRONG = "all";
      const r = await rig();
      await r.bots.ask(ALICE, "talk", ask);
      expect(r.model.of("bot.run")[0]!.capPaise).toBeGreaterThan(1_400);
      // Theirs has its own day: the bot's is untouched. And a bot of their own keeps to its budget.
      expect(await r.bots.leftToday(ALICE, "talk")).toBe(builtinBot("talk")!.budgets.dailyPaise);
      const { bot } = await r.bots.create(ALICE, def({ slug: "buddy", budgets: { perRequestPaise: 60, dailyPaise: 500 } }));
      await r.bots.ask(ALICE, bot.slug, { message: "should I train today or rest", deep: true });
      expect(r.model.of("bot.run").at(-1)!.tier).toBe("code");
      // Four dear ones, and the day has no room for a fifth.
      const dear = await rig(() => "Rent.", { paise: 1_300 });
      for (let i = 0; i < 5; i += 1) await dear.bots.ask(ALICE, "talk", ask).catch(() => null);
      expect(dear.model.of("bot.run").map((s) => s.tier)).toEqual(["strong", "strong", "strong", "strong"]);
    } finally { c.BOT_STRONG = was; }
  });

  it("a bot of their own keeps the budget they gave it, and the day still holds everyone", async () => {
    const r = await rig();
    const { bot } = await r.bots.create(ALICE, def({ slug: "buddy", budgets: { perRequestPaise: 60, dailyPaise: 500 } }));
    await r.bots.ask(ALICE, bot.slug, { message: "should I train today or rest", deep: true });
    expect(r.model.of("bot.run").at(-1)!.capPaise).toBeLessThanOrEqual(60);
    r.bots.spendToday(ALICE, "talk", builtinBot("talk")!.budgets.dailyPaise - 230);
    await r.bots.ask(ALICE, "talk", { message: "should I rent or buy", everyApp: true, deep: true });
    expect(r.model.of("bot.run").at(-1)!.capPaise).toBeLessThanOrEqual(230);
  });

  it("when the money is nearly gone it writes what it found on a tier that does not think", async () => {
    // After the look, the gateway refuses a call whose worst case (the thinking included) passes what is left.
    const { BudgetExceeded } = await import("../src/code/brain/gateway.js");
    const over = () => new BudgetExceeded({ needPaise: 200, spentPaise: 250, budgetPaise: 400, scope: "call", purpose: "bot.run" });
    const r = await rig((s) => (s.messages.at(-1)!.role !== "tool" ? { toolCalls: [toolCall("web_search", { query: "rent or buy pune" })] } : s.tier === "code" ? over() : "From what I found."));
    const a = await r.bots.ask(ALICE, "talk", { message: "should I rent or buy in Pune", everyApp: true, deep: true });
    const last = r.model.of("bot.run").at(-1)!;
    expect(last.toolChoice).toBe("none");
    expect(last.tier).toBe("cheap");
    expect(a.text).toBe("From what I found.");
  });

  it("is given more than a few lines to answer in", async () => {
    const said = "which one, a term plan or a ULIP";
    // How long a question's answer is, is the bot's to judge, in room enough for either.
    expect(scopeMessage(builtinBot("talk")!, said)).toMatchObject({ length: "medium", told: false, maxTokens: REPLY_TOKENS.medium });
    const r = await rig();
    await r.bots.ask(ALICE, "talk", { message: said, everyApp: true });
    await r.bots.ask(ALICE, "talk", { message: said, everyApp: true, deep: true });
    // Said out loud it is told to be short, unless it needs thought.
    const aloud = { attachments: [], recent: [], mode: "voice" as const };
    await r.bots.ask(ALICE, "talk", { message: said, everyApp: true, ctx: aloud });
    await r.bots.ask(ALICE, "talk", { message: said, everyApp: true, deep: true, ctx: aloud });
    const [plain, deep, spoken, spokenDeep] = r.model.of("bot.run").map((s) => s.user);
    expect(plain).toContain("Answer length: yours to judge: a line or two for a small question");
    expect(deep).toContain("Answer length: yours to judge");
    expect(spoken).toContain("Answer length: short: a few lines");
    expect(spokenDeep).toContain("Answer length: medium: a few short paragraphs");
  });
});

describe("the bots' own message", () => {
  const ALL = ["flights_search", "hotels_search", "weather", "currency_convert", "book_find", "site_orders", "site_places", "site_about", "site_watch", "order_options", "make_picture", "code_ask", "gmail__search_mail", "web_search", "read_page", "search_knowledge", "row_find"];
  const full = lookLines({ tools: ALL, apps: ["Gmail"], has: { attached: true, history: true, earlier: true, reach: true, files: true, memory: true } as never });

  it("says to look again before judging, to do what a tool can do, and to answer from what it knows where nothing of theirs is asked", () => {
    const said = full.join("\n");
    expect(said).toContain("search again in other words, and open the best page before you judge");
    expect(said).toContain("order_options, right away");
    expect(said).toContain("never tell them words to say or type to get it");
    expect(full.at(-1)).toContain("answer from what you know");
    // Without the web there is no line about its results, and with no tools none about doing.
    const bare = lookLines({ tools: [], has: { history: true } });
    expect(bare.join("\n")).not.toMatch(/search again|never tell them words/);
  });

  it("fits what the prompt shows, whole, however much the bot has", () => {
    expect(full.length).toBeLessThanOrEqual(10);
    for (const l of full) expect(l.length, l).toBeLessThanOrEqual(160);
    const msg = botUserMessage({ bot: builtinBot("talk")!, look: full, message: "hi" });
    for (const l of full) expect(msg, l).toContain(l);
  });
});

describe("what a bot can look up, asked in Talk", () => {
  const toolsOf = async (slug: string, o: Record<string, unknown>) => {
    const r = await rig();
    await r.bots.ask(ALICE, slug, { message: "plan Saturday around the new film", ...o });
    return r.model.of("bot.run")[0]!.tools.map((t) => t.name);
  };

  it("Nudj and Keylessbord have the search and the page reader there, and nothing else of the web's", async () => {
    for (const slug of ["plan", "keybot"]) {
      const inTalk = await toolsOf(slug, { everyApp: true });
      expect(inTalk, slug).toEqual(expect.arrayContaining(["web_search", "read_page"]));
      expect(inTalk.some((n) => /flights|hotels|research/.test(n)), slug).toBe(false);
      expect(await toolsOf(slug, {}), slug).not.toContain("web_search");
    }
  });

  it("the bot that reads their mail, the comic one and the film one stay without it", async () => {
    for (const slug of ["mail", "comic", "cinema"].filter((s) => builtinBot(s))) expect(await toolsOf(slug, { everyApp: true }), slug).not.toContain("web_search");
  });
});

describe("how long an answer may be", () => {
  const len = (said: string) => scopeMessage(builtinBot("talk")!, said);
  it("something asked as a statement is asked; a few words the rules do not know are still small talk", () => {
    for (const said of ["my AC is leaking and the man says replace it", "landlord deposit wapas nahi de raha hai yaar", "घर की छत से पानी टपक रहा है"]) {
      expect(len(said).reasons, said).toContain("no_rule:asked");
      expect(len(said).maxTokens, said).toBeGreaterThanOrEqual(REPLY_TOKENS.medium);
    }
    expect(len("so tired yaar").reasons).not.toContain("no_rule:asked");
  });
});

describe("the answer before this one", () => {
  it("reaches the next bot whole: the seventh of ten is there to be asked about", async () => {
    const list = Array.from({ length: 10 }, (_, i) => `${i + 1}. Place number ${i + 1}, with a line or two about why it is worth the drive on a Sunday morning and what to eat there.`).join("\n");
    const t = await talkRig(picks("talk", {}, (_s, n) => (n <= 1 ? list : "It has the best view.")), { at: NOON });
    await t.say("ten places to drive to from Pune this weekend");
    await t.say("tell me more about the seventh");
    expect(JSON.stringify(t.r.model.of("bot.run")[1]!.messages)).toContain("Place number 7,");
    expect(JSON.stringify(t.r.model.of("bot.run")[1]!.messages)).toContain("Place number 10,");
  });
});
