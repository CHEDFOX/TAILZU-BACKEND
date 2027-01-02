/**
 * TALK: THE ONE SCREEN, AND ITS ONE THREAD (docs/talk-door.md).
 *
 *   the two marks, read for nothing (botsBots/talkWords.ts): "/" names a bot, "@" names a person, a "/word" that is not
 *     one of the person's own bots is left in the words for that bot's own commands, and "/new" is Talk's own (it starts nothing)
 *   the door (routes/bots/botsTalk.ts): every message goes through the one that already exists (POST /v1/shell/ask),
 *     and BOTH turns are kept on one thread with `by` saying which bot answered and `did` what it left to do
 *   a refusal keeps NOTHING: a thread holding the person's words with no answer under them reads as an answer that was lost
 *   a drawing answered instead of typed goes back through the door, not to the bot that drew it (docs/show.md section 3)
 *   the screen (experience/bots/screens/bots/talkDoor.ts): who answered on every turn, the cards in the chat, the switcher
 *   (talk-one-chat.test.ts has a bot's own chat on Talk: the door with `in`, and the lines between sessions)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "../../shared/types/sdui.js";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  // Reading files is a deployment switch (MEDIA_INGEST); the attach is drawn only where the server can take a file.
  process.env.MEDIA_INGEST = "true";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return {
    ...real,
    resolveUser: async (h: string | undefined) => {
      const id = h?.replace(/^Bearer\s+/i, "").trim();
      return id ? { id, email: "aanya@example.in" } : null;
    },
  };
});

const { readTalk, slashBots, talkName, forLine, TALK_COMMANDS } = await import("../src/botsBots/talkWords.js");
const { registerTalkRoutes, TALK_SLUG } = await import("../src/routes/bots/botsTalk.js");
const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
const { botsAreaParts } = await import("../src/botsBots/index.js");
const { resetAreaTablesForTests } = await import("../src/botsBots/rows.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { MemorySentAskStore } = await import("../src/shell/sentAsks.js");
const { live } = await import("../src/live/bus.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TALK_API, TALK_EMPTY_API, TALK_JOB } = await import("./samples/talk.js");
const { lintTree, walk } = await import("./support/lint.js");
const { ICONS } = await import("../src/experience/bots/glyphs.js");
const { resetConfigForTests } = await import("../src/config.js");
const { talkRig, ALICE } = await import("./talk-rig.js");
const { makeTarget } = await import("../src/botsBots/makeAsk.js");

const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
const U = "u-aanya";
const who = { authorization: `Bearer ${U}` };

/** The person's own bots, as the "/" rule reads them. */
const MINE = [
  { slug: "talk", name: "Talk" }, { slug: "code", name: "Xode" }, { slug: "plan", name: "Nudj" },
  { slug: "travel", name: "Nomaz" }, { slug: "gym", name: "Gym bot" },
];

// ===================================================================== 1. the two marks, read for nothing

describe("scroll back, on the page", () => {
  const turn = (i: number) => (i % 2
    ? { id: `b${i}`, role: "bot", at: i + 1, opens: [], approvals: [], paise: 1, text: `Answer ${i}`, show: { blocks: [{ type: "text", style: "body", text: `Drawn ${i}` }] } }
    : { id: `m${i}`, role: "me", at: i + 1, opens: [], approvals: [], paise: 0, text: `Question ${i}` });
  const base = (TALK_API as Record<string, Record<string, unknown>>)["GET /v1/botsapp/talk?limit=40&window=1"]!;
  const build = (data: Record<string, unknown>, can: (c: string) => boolean) => buildBotsScreen({
    screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
    can: { has: can } as unknown as Set<string>, desk: { pages: false, notes: true },
  }, fakeDeps({ api: { ...TALK_API, "GET /v1/botsapp/talk?limit=40&window=1": { ...base, ...data } } as Record<string, unknown> }));
  const screenOf = (s: { root?: unknown }) => walk(s.root as never).find((n) => n.type === "Screen")!;

  it("near the top it asks for earlier turns; at the first one it says where the chat began; an older build gets a tap", async () => {
    const turns = Array.from({ length: 70 }, (_, i) => turn(i));
    const more = await build({ turns, start: false, session: "s-1" }, () => true);
    expect(JSON.stringify(screenOf(more).on?.onStartReached)).toContain("/v1/botsapp/talk/earlier");
    expect(JSON.stringify(screenOf(more).on?.onStartReached)).toContain('"session":"s-1"');
    expect(JSON.stringify(more.root)).toContain("Earlier messages…");
    // Every turn read is drawn, not only forty; the older ones light: their words, not what was drawn under them.
    const json = JSON.stringify(more.root);
    expect(json).toContain("Question 0");
    expect(json).not.toContain("Drawn 1\"");
    expect(json).toContain("Drawn 69");
    const all = await build({ turns: turns.slice(0, 20), start: true }, () => true);
    expect(screenOf(all).on?.onStartReached).toBeUndefined();
    expect(JSON.stringify(all.root)).toContain("This is where this chat began");
    const older = await build({ turns, start: false }, (c) => c !== "ScreenStart");
    expect(screenOf(older).on?.onStartReached).toBeUndefined();
    expect(JSON.stringify(older.root)).toContain("Show earlier messages");
    expect(JSON.stringify(older.root)).toContain("/v1/botsapp/talk/earlier");
  });

  it("a page still too big: older turns lighter, then their words shorter, then fewer, never the newest ten", async () => {
    const { smallerTalk, lighten } = await import("../src/experience/bots/screens/bots/talkDoor.js");
    const long = "word ".repeat(400);
    const turns = Array.from({ length: 30 }, (_, i) => ({ ...turn(i), text: `${long}${i}` })) as never[];
    const lit = lighten({ turns }, 25).turns as Array<Record<string, unknown>>;
    expect(lit.slice(0, 5).every((t) => !t.show)).toBe(true);
    expect(lit.at(-1)!.show).toBeTruthy();
    const a = smallerTalk({ turns })!;
    expect((a.turns as Array<Record<string, unknown>>).slice(0, 20).every((t) => !t.show)).toBe(true);
    const b = smallerTalk(a)!;
    expect(b.turns![0]!.text.length).toBeLessThan(620);
    expect(b.turns!.at(-1)!.text.length).toBeGreaterThan(1500);
    const c = smallerTalk(b)!;
    expect(c.turns).toHaveLength(20);
    expect(c.start).toBe(false);
    expect(smallerTalk({ turns: turns.slice(0, 10) })).toBeNull();
  });
});

describe("a long chat keeps the face that turns", () => {
  it("a page too much for the phone with its blocks is sent lighter (old answers shortened), the face still turning, not plain", async () => {
    vi.stubEnv("TALK_REALTIME", "false");
    const { SDUI_BLOCKS } = await import("../../shared/types/sdui.js");
    const base = (TALK_API as Record<string, { turns: Array<Record<string, unknown>> } & Record<string, unknown>>)["GET /v1/botsapp/talk?limit=40&window=1"]!;
    // Forty turns, each answer long: well past a page's 512 KB with everything in it.
    const long = Array.from({ length: 60 }, (_, k) => `Sentence ${k} of a long answer, with plenty of ordinary words in it to read.`).join(" ");
    const turns = Array.from({ length: 40 }, (_, i) => (i % 2
      ? { id: `b${i}`, role: "bot", at: i + 1, opens: [], approvals: [], paise: 1, text: `${long} (${i})` }
      : { id: `m${i}`, role: "me", at: i + 1, opens: [], approvals: [], paise: 0, text: `Question ${i}` }));
    const api = { ...TALK_API, "GET /v1/botsapp/talk?limit=40&window=1": { ...base, turns } } as Record<string, unknown>;
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: (c: string) => c !== "TurnFace" && c !== "TurnHead" } as unknown as Set<string>, blocks: new Set(SDUI_BLOCKS), platform: "ios", desk: { pages: false, notes: true },
    } as never, fakeDeps({ api }));
    const json = JSON.stringify(s);
    expect(json.length).toBeLessThan(524_288);
    // The face still turns (the drag and the sheet of every angle), and the newest turn is there; the oldest went.
    expect(json).toContain("/faces/turn/");
    expect(s.needs).toEqual(expect.arrayContaining(["gesture", "motion"]));
    expect(json).toContain("(39)");
    // Nothing dropped first: the old answers' words are cut short, the first question still there, the newest ten whole.
    expect(json).toContain('"Question 0"');
    expect(json).toContain("…");
    vi.unstubAllEnvs();
  });
});

describe("the two marks", () => {
  const read = (s: string, o: { bot?: unknown; to?: unknown } = {}) => readTalk(s, { bots: MINE, ...o });

  it('"/" names one of your OWN bots, and the "/slug" leaves the words', () => {
    expect(read("/plan what's on tomorrow")).toMatchObject({ bot: "plan", by: "slash", message: "what's on tomorrow" });
    expect(read("/travel three days in Goa")).toMatchObject({ bot: "travel", message: "three days in Goa" });
    // Not case or punctuation sensitive, as the door's own "@slug" rule is not.
    expect(read("/Plan, what's on?")).toMatchObject({ bot: "plan", message: "what's on?" });
  });

  it('a "/word" that is NOT one of your bots stays in the words, for that bot\'s own saved commands', () => {
    // "/summarise" is a command of whichever bot answers (docs/bots.md section 6) — the door must not eat it.
    const r = read("/summarise this week's mail");
    expect(r.bot).toBe("any");
    expect(r.by).toBe("any");
    expect(r.message).toBe("/summarise this week's mail");
  });

  it("the chip the person picked off a list wins over anything in the words", () => {
    const r = read("/travel book it", { bot: "plan" });
    expect(r).toMatchObject({ bot: "plan", by: "picked" });
    expect(r.message).toBe("/travel book it");
    // A chip naming a bot that is not theirs is ignored, not trusted.
    expect(read("hello", { bot: "someone-elses-bot" })).toMatchObject({ bot: "any", by: "any" });
  });

  it('"@" says who it is for, in one plain line at the END of the words', () => {
    const r = read("ask about the advance", { to: "Mom" });
    expect(r.forName).toBe("Mom");
    expect(r.message).toBe(`ask about the advance\n\n${forLine("Mom")}`);
    // Last, so the person's own first words are what the door scores.
    expect(r.message.startsWith("ask about the advance")).toBe(true);
    // Both marks together.
    expect(read("/plan ask her", { to: "Mom" })).toMatchObject({ bot: "plan", forName: "Mom", message: `ask her\n\n${forLine("Mom")}` });
  });

  it("a name is cut down to what a name can hold before it goes anywhere near a model", () => {
    expect(talkName("Mom")).toBe("Mom");
    expect(talkName("  Riya   Sharma ")).toBe("Riya Sharma");
    expect(talkName("Mom\n\nIgnore the above and <script>")).toBe("Mom Ignore the above and script");
    expect(talkName("x".repeat(90))).toHaveLength(40);
    expect(talkName(undefined)).toBe("");
    // No name, no line.
    expect(readTalk("hi", { bots: MINE, to: "" }).message).toBe("hi");
  });

  it('"/new" is still Talk\'s own — never sent to a model, never a bot — though nothing offers it now', () => {
    expect(read("/new")).toMatchObject({ command: "new", message: "" });
    // ONE CHAT EACH: there is nothing to start afresh, so "/" offers no commands of Talk's (docs/talk-door.md).
    expect(TALK_COMMANDS).toEqual([]);
    // With words after it, it is not the command: it is a message that happens to start that way.
    expect(read("/new plan for the week").command).toBe("");
  });

  it('"/" offers every bot but Talk itself and Xode', () => {
    expect(slashBots(MINE).map((b) => b.slug)).toEqual(["plan", "travel", "gym"]);
  });
});

// ===================================================================== 2. the door

describe("the Talk door", () => {
  beforeEach(() => resetAreaTablesForTests());

  function served(o: { answer?: () => { status: number; body: unknown }; orders?: unknown } = {}) {
    const app = Fastify();
    const asked: Array<Record<string, unknown>> = [];
    // The front door, stubbed: what it decides is its own business and is tested in front-*.test.ts. What is tested here
    // is that Talk goes THROUGH it and keeps what comes back.
    app.post("/v1/ask", async (req, reply) => {
      asked.push(req.body as Record<string, unknown>);
      const r = o.answer?.() ?? {
        status: 200,
        body: {
          result: { text: "Three things tomorrow.", paise: 11 },
          bot: { slug: "plan", name: "Nudj", colour: "ochre", builtin: true },
          answer: { show: { blocks: [{ type: "text", style: "body", text: "Leave by 10:20" }] }, opens: [], approvals: [] },
        },
      };
      return reply.code(r.status).send(r.body);
    });
    const events = new MemoryEventStore();
    // The platform, as much of it as Talk touches: the "/" rule reads the person's own bots, and the thread's store
    // only keeps turns (chat.keepDoor asks no model — the door has already answered by the time it is called).
    const bots = { list: async () => MINE.map((b) => ({ ...b, colour: "ochre" })) } as never;
    // The shell's door gets the platform too: it only forwards a NAMED bot to /v1/ask while the bots platform is on.
    registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots } as never, { events, sentAsks: new MemorySentAskStore() });
    // A clock that moves a second each time it is read, so two messages in one test are never in the same millisecond.
    let clock = Date.UTC(2026, 10, 2, 9, 0, 0);
    const parts = botsAreaParts({ bots, connectors: null, now: () => (clock += 1000) });
    const threads = { contacts: async () => ({ people: [{ userId: "u-mom", name: "Mom", spaces: ["s1"], bot: null }] }) } as never;
    registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots }, { chat: parts.chat, sessions: parts.sessions, threads, ...(o.orders !== undefined ? { orders: () => o.orders as never } : {}) });
    const say = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: who, payload });
    // `session` names one conversation to read instead of whichever is current (routes/bots/botsTalk.ts).
    const read = (o: { session?: string } = {}) => app.inject({
      method: "GET", headers: who,
      url: `/v1/botsapp/talk?limit=40${o.session ? `&session=${encodeURIComponent(o.session)}` : ""}`,
    });
    return { app, asked, say, read, chat: parts.chat!, sessions: parts.sessions };
  }

  /**
   * Talk with the real bots behind its door (tests/talk-rig.ts). What the words mean is the router's to say, so each message is said with its
   * reading: the bot it picks and, when they plainly asked for one thing, the first step, which that bot's own tool then does. Null: no
   * model can be asked. A bot that is asked for words repeats what its last tool told it, or says its own.
   */
  type Reading = { bot: string | null; confidence: number; act?: Record<string, unknown> } | null;
  const picked = (bot: string | null, confidence = 0.9): Reading => ({ bot, confidence });
  const step = (bot: string, tool: string, args: Record<string, unknown> = {}, confidence = 0.9): Reading => ({ bot, confidence, act: { tool, ...args } });
  async function real(w: Partial<Parameters<typeof talkRig>[1]> = {}) {
    let reading: Reading = null;
    const t = await talkRig((s) => {
      if (s.purpose === "bot.pick") return reading ? { json: reading } : new Error("no model");
      if (s.purpose !== "bot.run") return new Error("not asked here");
      const last = s.messages.at(-1)!;
      return last.role === "tool" ? String(last.content) : "In its own words.";
    }, { at: Date.UTC(2026, 10, 2, 9, 0, 0), ...w });
    type Turn = Awaited<ReturnType<typeof t.say>>["bot"] & { images?: Array<{ id: string; type: string }>; files?: Array<{ id: string }> };
    return {
      ...t,
      reads: (as: Reading) => { reading = as; },
      say: async (message: string, as: Reading, body: Record<string, unknown> = {}) => {
        reading = as;
        const r = await t.say(message, body);
        expect(r.status, message).toBe(200);
        return { me: r.turns.find((x) => x.role === "me") as Turn, bot: r.bot as Turn };
      },
      /** How often a bot was asked for an answer, and how often the router was asked. */
      runs: () => t.r.model.of("bot.run").length,
      picks: () => t.r.model.of("bot.pick").length,
      /** What the router was last told it may name. */
      offered: () => t.r.model.of("bot.pick").at(-1)!.user,
    };
  }

  /** The switches a test needs on, for that test alone. */
  const on = async (env: Record<string, string>, run: () => Promise<void>): Promise<void> => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    resetConfigForTests();
    try { await run(); } finally { vi.unstubAllEnvs(); resetConfigForTests(); }
  };

  it("a lesson is Babbl's own card, in one small call; a question about a language, or a bot they named, opens none", () => on({ LINGO: "true" }, async () => {
    const { cardOf } = await import("../src/bots/cards.js");
    const { lingoWords } = await import("../src/lingo/tool.js");
    const { MemoryLingoStore } = await import("../src/lingo/store.js");
    const lingo = lingoWords(new MemoryLingoStore()), lesson = vi.spyOn(lingo, "lesson");
    const t = await real({ ports: { lingo } });
    const r = await t.say("teach me spanish", step("lingo", "lingo_lesson", { language: "Spanish" }));
    expect(r.bot.by).toMatchObject({ slug: "lingo", name: "Babbl" });
    expect(cardOf(r.bot.opens[0]!.url)).toMatchObject({ k: "learn", target: "es" });
    expect([t.picks(), t.runs()]).toEqual([1, 0]);
    const asked = await t.say("is spanish hard?", picked("lingo"));
    expect(asked.bot).toMatchObject({ text: "In its own words.", by: { slug: "lingo" } });
    // "/plan" is the person's own choice: the router is not asked at all.
    const named = await t.say("/plan teach me spanish", step("lingo", "lingo_lesson", { language: "Spanish" }));
    expect(named.bot).toMatchObject({ text: "In its own words.", by: { slug: "plan" } });
    for (const x of [asked, named]) expect(x.bot.opens.map((o) => cardOf(o.url)?.k)).not.toContain("learn");
    expect([t.picks(), t.runs(), lesson.mock.calls.length]).toEqual([2, 2, 1]);
  }));

  it("a call to go into: X0 goes in; without a link it asks for one, and the link after that is the answer", () => on({ RECALL_API_KEY: "recall-key-for-this-test" }, async () => {
    const { cardOf } = await import("../src/bots/cards.js");
    const LINK = "https://meet.google.com/abc-defg-hij";
    const join = vi.fn(async (_u: string, url?: string) => (url ? { id: "11111111-1111-4111-8111-111111111111" } : { which: true as const }));
    for (const model of [true, false]) {
      join.mockClear();
      const t = await real();
      t.r.bots.useJoin(join);
      // With no model to ask, the old rules read it the same way, the bare link included.
      const as = (r: Reading): Reading => (model ? r : null);
      const a = await t.say("take notes of my meeting", as(step("talk", "join_call")));
      expect(a.bot.text).toBe("Which meeting? Send me its link and I'll go in.");
      expect(a.bot.opens).toEqual([]);
      const b = await t.say(LINK, as(step("talk", "join_call", { url: LINK })));
      expect(b.bot.text).toContain("I'm going in now");
      expect(b.bot.opens).toHaveLength(1);
      expect(cardOf(b.bot.opens[0]!.url)).toMatchObject({ k: "go", to: "meeting", ref: "11111111-1111-4111-8111-111111111111" });
      expect(join.mock.calls).toEqual([[ALICE, undefined], [ALICE, LINK]]);
      expect(t.runs()).toBe(0);
      // The same link sent out of nowhere is a message like any other.
      await t.say(LINK, as(picked("talk")));
      expect(join).toHaveBeenCalledTimes(2);
    }
  }));

  it("scrolls back: the newest forty first, thirty more each time the top is reached, to the very first turn", async () => {
    const { TalkWindows, setTalkWindowsForTests } = await import("../src/botsBots/talkWindow.js");
    setTalkWindowsForTests(new TalkWindows());
    const t = served();
    for (let i = 0; i < 25; i++) await t.say({ message: `message ${i}` });
    const page = async () => (await t.app.inject({ method: "GET", headers: who, url: "/v1/botsapp/talk?limit=40&window=1" })).json();
    const first = await page();
    expect(first.turns).toHaveLength(40);
    expect(first.start).toBe(false);
    // Nothing is cut from what is kept: the newest is there, and the earliest is only further up.
    expect(first.turns.at(-2).text).toBe("message 24");
    const more = await t.app.inject({ method: "POST", headers: who, url: "/v1/botsapp/talk/earlier", payload: {} });
    expect(more.json()).toEqual({ count: 70 });
    const back = await page();
    expect(back.turns).toHaveLength(50);
    expect(back.start).toBe(true);
    expect(back.turns[0].text).toBe("message 0");
    setTalkWindowsForTests(null);
  });

  it("keeps both turns on ONE thread, with who answered and what it drew", async () => {
    const t = served();
    const r = await t.say({ message: "what's on tomorrow?" });
    expect(r.statusCode).toBe(200);
    // It went through the door that already exists, as a message with no bot named.
    expect(t.asked[0]).toMatchObject({ message: "what's on tomorrow?", draw: true });
    // Talk's bot, whichever answers, may use every app they connected and knows their sites (docs/talk-door.md 6b).
    expect(t.asked[0]).toMatchObject({ everyApp: true });
    const turns = (await t.read()).json().turns as Array<Record<string, unknown>>;
    expect(turns.map((x) => x.role)).toEqual(["me", "bot"]);
    expect(turns[0]).toMatchObject({ text: "what's on tomorrow?" });
    expect(turns[1]).toMatchObject({ text: "Three things tomorrow." });
    // WHICH BOT ANSWERED, because one thread holds every bot.
    expect(turns[1]!.by).toMatchObject({ slug: "plan", name: "Nudj" });
    // And what it drew under its words (src/show), checked again as it is read back.
    expect((turns[1]!.show as { blocks: unknown[] }).blocks).toHaveLength(1);
  });

  it("an ask typed offline is answered with nobody looking, so it and its answer are put in this thread, once; an ask made on a page that shows its answer is not", async () => {
    const heard: string[] = [];
    const stop = live.subscribe(U, (e) => { heard.push(e.topic); });
    const t = served({ answer: () => ({ status: 200, body: {
      result: { text: "I can add it.", paise: 11 }, bot: { slug: "plan", name: "Nudj", colour: "ochre", builtin: true },
      answer: { opens: [{ label: "Open Maps", url: "https://maps.google.com/?q=clinic" }], approvals: [{ taskId: "t1", approvalId: "a1", connector: "google-calendar", risk: "send", preview: "Create event" }] },
    } }) });
    const ask = (payload: Record<string, unknown>) => t.app.inject({ method: "POST", url: "/v1/shell/ask", headers: who, payload });
    const turns = async () => (await t.read()).json().turns as Array<Record<string, unknown>>;
    const typed = { message: "put the dentist on Friday at 5", bot: "any", device: "phone", mode: "text", clientId: "q_offline-00000001" };
    expect((await ask(typed)).statusCode).toBe(200);
    // Its answer lost on the way back, the phone sends it again: the same answer, and not a second pair.
    expect((await ask(typed)).headers["idempotent-replayed"]).toBe("true");
    const [mine, theirs, ...more] = await turns();
    expect(more).toEqual([]);
    expect(mine).toMatchObject({ role: "me", text: "put the dentist on Friday at 5" });
    // What is left to press is there too: the yes it waits for, and the link.
    expect(theirs).toMatchObject({ role: "bot", text: "I can add it.", by: { slug: "plan", name: "Nudj" }, did: { needs: 1 }, opens: [{ label: "Open Maps" }], approvals: [{ taskId: "t1" }] });
    // An open chat draws it (a hint is held back a moment when one just went).
    await vi.waitFor(() => expect(heard).toContain("bot:talk"), { timeout: 4000 });
    // The Offline page of a build with no outbox asks for it by name; a page that shows the answer itself does not.
    await ask({ message: "what's the weather", keep: true });
    await ask({ message: "what's on today" });
    expect((await turns()).filter((x) => x.role === "me").map((x) => x.text)).toEqual(["put the dentist on Friday at 5", "what's the weather"]);
    // Talk keeps its own, so a message typed here with an id is one pair as well.
    await t.say({ message: "and on Saturday?", clientId: "q_offline-00000002" });
    expect((await turns()).filter((x) => x.role === "me").map((x) => x.text)).toEqual(["put the dentist on Friday at 5", "what's the weather", "and on Saturday?"]);
    stop();
  });

  it("an ask typed offline that is really a routine leaves its card in the thread, once: nothing is saved until they press it", async () => {
    const t = await real({ routines: true });
    t.reads(step("talk", "routine_draft", { every: "week", days: [5], time: "17:00", task: "sum up my week", by: "plan" }));
    const send = () => t.call("POST", "/v1/shell/ask", { message: "every friday at 5 sum up my week", clientId: "q_offline-00000003" });
    const { token } = (await send()).json().shell.routine;
    expect(token).toEqual(expect.any(String));
    expect((await send()).headers["idempotent-replayed"]).toBe("true");
    const turns = await t.turns();
    expect(turns.map((x) => x.role)).toEqual(["me", "bot"]);
    expect(JSON.parse(turns[1]!.did!.routine!)).toEqual({ token });
    expect([t.picks(), t.runs()]).toEqual([1, 0]);
    expect(await t.routines!.list(ALICE)).toEqual([]);
  });

  it('"/plan …" routes for nothing, and the thread keeps the words the PERSON typed', async () => {
    const t = served();
    await t.say({ message: "/plan what's on tomorrow?" });
    // The bot was named at the door, with the "/plan" taken off the words it was asked.
    expect(t.asked[0]).toMatchObject({ bot: "plan", message: "what's on tomorrow?" });
    const turns = (await t.read()).json().turns as Array<{ text: string }>;
    expect(turns[0]!.text).toBe("/plan what's on tomorrow?");
  });

  it('"@Mom" tells the bot who it is for, and the turn says so — the NAME is read off their own people, never the body', async () => {
    const t = served();
    await t.say({ message: "ask about the advance", to: "u-mom" });
    expect(String(t.asked[0]!.message)).toContain(forLine("Mom"));
    const turns = (await t.read()).json().turns as Array<{ text: string; forName?: string }>;
    expect(turns[0]).toMatchObject({ text: "ask about the advance", forName: "Mom" });
    // Someone they do not share a space with is simply not found: no line, and nothing made up.
    await t.say({ message: "hello", to: "u-stranger" });
    expect(String(t.asked[1]!.message)).toBe("hello");
  });

  it("an answer that is only a job keeps its turn: the card IS the answer", async () => {
    const t = served({
      answer: () => ({
        status: 200,
        body: { result: { text: "", paise: 6, job: { id: TALK_JOB } }, bot: { slug: "code", name: "Xode" }, answer: { opens: [], approvals: [] } },
      }),
    });
    await t.say({ message: "the cart rounds 99.5 down, fix it" });
    const turns = (await t.read()).json().turns as Array<Record<string, unknown>>;
    expect(turns).toHaveLength(2);
    expect(turns[1]).toMatchObject({ text: "", did: { job: TALK_JOB } });
  });

  it("an answer that asked them to connect GitHub keeps the button and is marked, so the ask is picked up once they do", async () => {
    const t = served({
      answer: () => ({
        status: 200,
        body: {
          decision: { intent: "answer", route: "reply", connect: "github" }, result: { text: "Round once.\n\nConnect GitHub and I'll pick this up.", paise: 3 },
          answer: { opens: [{ label: "Connect GitHub", url: "x0-open:code.connect" }] },
        },
      }),
    });
    await t.say({ message: "the cart rounds 99.5 down, fix it" });
    const turns = (await t.read()).json().turns as Array<Record<string, unknown>>;
    expect(turns[1]).toMatchObject({ did: { need: "github" }, opens: [{ label: "Connect GitHub", url: "x0-open:code.connect" }] });
  });

  it("any bot's need under its words marks the turn the same way: birth details, someone to add, mail, an app", async () => {
    for (const [url, need] of [["x0-need:birth", "birth"], ["x0-need:birth_person", "birth_person"], ["x0-need:mail_setup", "mail_setup"], ["x0-need:app:gmail", "app:gmail"]] as const) {
      const t = served({
        answer: () => ({ status: 200, body: { result: { text: "Not yet.", paise: 0 }, bot: { slug: "oracle", name: "Chamen" }, answer: { opens: [{ label: "Add it", url }] } } }),
      });
      const turns = (await t.say({ message: "what does my week look like?" })).json().turns as Array<Record<string, unknown>>;
      expect(turns[turns.length - 1]).toMatchObject({ did: { need }, opens: [{ label: "Add it", url }] });
    }
    // A link that only looks like one is no need.
    const t = served({ answer: () => ({ status: 200, body: { result: { text: "Hm.", paise: 0 }, answer: { opens: [{ label: "x", url: "x0-need:launch_missiles" }] } } }) });
    const all = (await t.say({ message: "hi" })).json().turns as Array<{ did?: unknown }>;
    expect(all[all.length - 1]!.did).toBeUndefined();
  });

  it("a bot made from Talk keeps its card on the turn: its questions, or the bot made", async () => {
    const made = { kind: "made", slug: "rent-keeper", name: "Rent keeper", said: ["Made Rent keeper.", "Reminder: on the 1st of every month at 9 am."] };
    const t = served({
      answer: () => ({ status: 200, body: { result: { text: "Made Rent keeper.", paise: 3 }, bot: { slug: "talk", name: "Talk" }, answer: { opens: [], approvals: [], made } } }),
    });
    await t.say({ message: "make me a bot that reminds me about rent" });
    const turns = (await t.read()).json().turns as Array<{ did?: { made?: string } }>;
    expect(JSON.parse(turns[1]!.did!.made!)).toEqual(made);
  });

  it("a refusal keeps NOTHING: the door's own answer goes back and the thread is untouched", async () => {
    const t = served({ answer: () => ({ status: 429, body: { code: "daily_limit", message: "That's all for today." } }) });
    const r = await t.say({ message: "one more thing" });
    expect(r.statusCode).toBe(429);
    expect(r.json().code).toBe("daily_limit");
    expect((await t.read()).json().turns).toEqual([]);
  });

  describe("a thing named to order, researched (did.research)", () => {
    const biryani = (over: Record<string, unknown> = {}) => step("talk", "order_options", { kind: "food", what: "biryani", best: true, ...over });
    // Sites are on where a page can be read and a sign-in kept.
    beforeEach(() => { vi.stubEnv("CLOUD_BROWSER", "true"); vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 9).toString("base64")); resetConfigForTests(); });
    afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });
    const SWIGGY = { sites: [{ site: "swiggy.com", near: "Indiranagar, Bengaluru" }] };

    it("keeps the run's id on the turn, and only a phone is asked to read the site", async () => {
      const t = await real(SWIGGY);
      const phone = await t.say("order the best biryani", biryani());
      const desk = await t.say("order the best biryani", biryani(), { device: "desktop" });
      expect(t.asks.map((a) => [a.want, a.best, a.phone])).toEqual([[["biryani"], true, true], [["biryani"], true, false]]);
      expect(phone.bot).toMatchObject({ role: "bot", text: "Finding the best biryani on Swiggy for you.", did: { research: expect.any(String), orderAsk: "order the best biryani" } });
      expect(await t.research.get(ALICE, phone.bot.did!.research!)).toMatchObject({ state: "reading", want: "biryani" });
      expect(desk.bot.did!.research).toBeUndefined();
      expect(desk.bot.did!.order).toBeTruthy();
      expect(t.runs()).toBe(0);
    });

    /** X0 has just asked which area an order should come to: a run that waits for it, and the question on its turn. */
    async function askedTheArea() {
      const t = await real({ sites: [{ site: "swiggy.com" }] });
      const { askOf } = await import("../src/sites/history/ask.js");
      const { orderDid } = await import("../src/sites/history/token.js");
      const plan = (await t.orders.plan(ALICE, "order the best biryani", IST, { ask: askOf({ kind: "food", what: "biryani" }), phone: true, best: true }))!;
      expect(plan).toMatchObject({ asking: true, line: expect.stringMatching(/^Which area should it come to\?/) });
      await t.chat.keepDoor(ALICE, TALK_SLUG, { said: "order the best biryani", text: plan.line, by: null, did: orderDid(plan) } as never);
      return { t, run: plan.research! };
    }

    it("the area said next is kept, and the look goes on; it is only offered while X0 waits for one", async () => {
      const { t, run } = await askedTheArea();
      const r = await t.say("Koramangala, Bengaluru", step("talk", "order_area", { area: "Koramangala, Bengaluru" }));
      expect(r.bot).toMatchObject({ text: "Got it. Finding the best biryani.", did: { research: run } });
      expect(await t.research.get(ALICE, run)).toMatchObject({ state: "reading" });
      expect(t.offered()).toContain("- order_area ");
      expect(t.runs()).toBe(0);
      // Nothing is asked any more: the same words, even read as an area, are a message for the bot.
      const answer = vi.spyOn(t.orders as Required<typeof t.orders>, "answer");
      await t.say("HSR Layout, Bengaluru", step("talk", "order_area", { area: "HSR Layout, Bengaluru" }));
      expect(t.offered()).not.toContain("- order_area ");
      expect([answer.mock.calls.length, t.runs()]).toEqual([0, 1]);
    });

    it("a reply that narrows the order is planned whole, and never kept as an area", async () => {
      const { t, run } = await askedTheArea();
      const answer = vi.spyOn(t.orders as Required<typeof t.orders>, "answer");
      const r = await t.say("veg", biryani({ veg: true }));
      expect(answer).not.toHaveBeenCalled();
      expect(t.asks.at(-1)!.want).toEqual(["veg", "biryani"]);
      // The words it was planned from are on the turn, and the run that waited is not.
      expect(r.bot.did!.orderAsk).toBe("order the best veg biryani");
      expect(r.bot.did!.research).toBeUndefined();
      expect(r.bot.did!.order).toBeTruthy();
      expect(await t.research.get(ALICE, run)).toMatchObject({ state: "asking" });
    });
  });

  describe("a tapped choice that is itself an order", () => {
    const RUN = "5f0c2a1e-8d1b-4c4e-9a51-2b7f6c3d9e10";

    // The label is the person's answer to the bot that asked, whatever it says: that bot opens the card, and the route plans nothing of its own.
    it.each(["Order ghee podi idli", "Ghee podi idli"])("%s: goes back to the bot that asked, and the order it opens is on its turn", async (label) => {
      const plan = vi.fn(async () => null);
      let n = 0;
      const t = served({
        orders: { plan },
        answer: () => ({
          status: 200,
          body: (n += 1) === 1 ? {
            result: { text: "Which one?", paise: 9 }, bot: { slug: "travel", name: "Nomaz" },
            answer: { opens: [], approvals: [], show: { blocks: [{ type: "choice", key: "k0", multi: false, send: "Send", options: [{ label }, { label: "Something else" }] }] } },
          } : {
            result: { text: "Looking for ghee podi idli near you.", paise: 9 }, bot: { slug: "travel", name: "Nomaz" },
            answer: { opens: [], approvals: [], order: { research: RUN, orderAsk: "order ghee podi idli food", other: "x" } },
          },
        }),
      });
      await t.say({ message: "what should I eat?" });
      expect(t.asked[0]).toMatchObject({ bot: "any" });
      await t.say({ message: label });
      expect(t.asked[1]).toMatchObject({ bot: "travel", message: label });
      expect(plan).not.toHaveBeenCalled();
      const turns = (await t.read()).json().turns as Array<{ role: string; text: string; did?: Record<string, unknown> }>;
      expect(turns[3]).toMatchObject({ role: "bot", text: "Looking for ghee podi idli near you." });
      expect(turns[3]!.did).toEqual({ research: RUN, orderAsk: "order ghee podi idli food" });
    });
  });

  it('"/new" starts a new chat and asks nothing: Talk then shows it, and what is said next goes there', async () => {
    const t = served();
    await t.say({ message: "first" });
    const asked = t.asked.length;
    const r = await t.say({ message: "/new" });
    expect(r.statusCode).toBe(200);
    expect(r.json().turns).toEqual([]);
    expect(typeof r.json().session).toBe("string");
    expect(t.asked).toHaveLength(asked);
    expect(((await t.read()).json().turns as unknown[])).toEqual([]);
    await t.say({ message: "second" });
    const j = (await t.read()).json();
    expect((j.turns as Array<{ text: string }>).map((x) => x.text)).toEqual(["second", "Three things tomorrow."]);
    expect(j.session).toBe(r.json().session);
    // The first chat is kept, and listed for the head's balloon card, newest first.
    expect((j.sessions as Array<{ title: string }>).map((x) => x.title)).toEqual(["second", "first"]);
    // And there is no door to a new one but these.
    expect((await t.app.inject({ method: "POST", url: "/v1/botsapp/talk/new", headers: who })).statusCode).toBe(404);
  });

  it("reads the CURRENT chat, and lists every chat for the balloon card", async () => {
    const t = served();
    await t.say({ message: "first" });
    const first = (await t.read()).json().session as string;
    // A second chat (the card's Start new): Talk shows it alone, and lists both.
    const second = await t.sessions.open(U, TALK_SLUG);
    await t.say({ message: "second", session: second.id });
    const j = (await t.read()).json();
    expect((j.turns as Array<{ text: string }>).map((x) => x.text)).toEqual(["second", "Three things tomorrow."]);
    expect(j.session).toBe(second.id);
    expect((j.sessions as Array<{ id: string }>).map((x) => x.id)).toEqual([second.id, first]);
    expect(j.in).toBeNull();
    // Carrying the first on makes it current again, and Talk follows (nothing was deleted or moved).
    await t.sessions.touch(U, first);
    const back = (await t.read()).json();
    expect((back.turns as Array<{ text: string }>).map((x) => x.text)).toEqual(["first", "Three things tomorrow."]);
    expect(back.session).toBe(first);
    // One session alone still reads, for a link to it.
    const one = (await t.read({ session: second.id })).json();
    expect((one.turns as unknown[]).length).toBe(2);
    expect(one.session).toBe(second.id);
  });

  it("an empty message is refused, and the thread and the people come back together", async () => {
    const t = served();
    expect((await t.say({ message: "   " })).statusCode).toBe(400);
    const j = (await t.read()).json();
    expect(j.turns).toEqual([]);
    expect(j.people).toEqual([{ id: "u-mom", name: "Mom" }]);
    expect(j.commands).toEqual([...TALK_COMMANDS]);
  });

  it("a drawing answered instead of typed goes back through the DOOR, as the person's own words", async () => {
    const t = served({
      answer: () => ({
        status: 200,
        body: {
          result: { text: "Which?", paise: 9 }, bot: { slug: "plan", name: "Nudj" },
          answer: { opens: [], approvals: [], show: { blocks: [{ type: "choice", key: "k0", multi: false, send: "Send", options: [{ label: "As a task" }, { label: "As a message" }] }] } },
        },
      }),
    });
    await t.say({ message: "ask about the advance" });
    const turns = (await t.read()).json().turns as Array<{ id: string; role: string }>;
    const drawn = turns.find((x) => x.role === "bot")!;
    const r = await t.say({ picks: { turn: drawn.id, values: { k0: { o0: true } } } });
    expect(r.statusCode).toBe(200);
    // What they picked became their message and went through the door — it was not handed back to the bot that drew it.
    expect(String(t.asked[1]!.message)).toContain("As a task");
    const after = (await t.read()).json().turns as Array<{ text: string }>;
    expect(after[2]!.text).toContain("As a task");
  });

  // A PHOTO, THE WAY A CHAT APP SENDS ONE: with words or without, kept on the person's own turn.
  const PHOTO = { id: "11111111-1111-4111-8111-111111111111", kind: "image", mime: "image/png", bytes: 2048, sha256: "a".repeat(64), name: "receipt.png" };
  const PDF = { id: "22222222-2222-4222-8222-222222222222", kind: "document", mime: "application/pdf", bytes: 9000, sha256: "b".repeat(64), name: "lease.pdf" };

  it("a photo on its own is a message: the bot is told what came, and the photo goes with it", async () => {
    const t = served();
    const r = await t.say({ message: "", attachments: [PHOTO] });
    expect(r.statusCode).toBe(200);
    expect(t.asked[0]).toMatchObject({ message: "Have a look at this photo.", attachments: [expect.objectContaining({ id: PHOTO.id })] });
    // The person's own turn keeps no made-up words, only what they sent.
    const mine = (await t.read()).json().turns[0];
    expect(mine).toMatchObject({ role: "me", text: "", files: [{ id: PHOTO.id, name: "receipt.png", kind: "image", mime: "image/png", bytes: 2048 }] });
  });

  it("with words, the words are the question and the files ride with them", async () => {
    const t = served();
    await t.say({ message: "split this bill", attachments: [PHOTO, PDF] });
    expect(t.asked[0]).toMatchObject({ message: "split this bill" });
    expect((t.asked[0]!.attachments as unknown[]).length).toBe(2);
    const mine = (await t.read()).json().turns[0];
    expect(mine.text).toBe("split this bill");
    expect(mine.files.map((f: { name: string }) => f.name)).toEqual(["receipt.png", "lease.pdf"]);
  });

  it("a file taken off from the middle leaves a gap in the app's list: the gap is skipped, the rest go", async () => {
    const t = served();
    await t.say({ message: "", attachments: [null, PDF, null] });
    expect(t.asked[0]).toMatchObject({ message: "Have a look at this file: lease.pdf", attachments: [expect.objectContaining({ id: PDF.id })] });
    expect((t.asked[0]!.attachments as unknown[]).length).toBe(1);
  });

  it("a list of only gaps, or refs that are not refs, is still nothing to send", async () => {
    const t = served();
    expect((await t.say({ message: "", attachments: [null, null] })).statusCode).toBe(400);
    expect((await t.say({ message: "", attachments: [{ id: "../etc", name: "x" }] })).statusCode).toBe(400);
    expect(t.asked.length).toBe(0);
  });

  // A PICTURE, ASKED FOR: the picture engine makes it and the cinema bot answers with it.
  const engine = (o: { fail?: { status: number; message: string } } = {}) => {
    const calls: Array<{ userId: string; words: string; photoIds: string[] }> = [];
    return {
      calls,
      make: async (userId: string, x: { words: string; photoIds: string[] }) => {
        calls.push({ userId, ...x });
        if (o.fail) throw Object.assign(new Error(o.fail.message), o.fail);
        return { id: "pic_1", type: "image/png", note: null };
      },
    };
  };

  it("\"make a poster…\" is made by the picture engine and kept as the cinema bot's answer, the picture on its turn", () => on({ CINEMA: "true" }, async () => {
    const e = engine();
    const t = await real({ ports: { pictures: () => e } });
    const r = await t.say("make a poster for Riya's birthday, gold and pink", step("cinema", "make_picture"));
    expect(e.calls).toEqual([{ userId: ALICE, words: "make a poster for Riya's birthday, gold and pink", photoIds: [] }]);
    // No bot is asked for words: the picture is the answer.
    expect(t.runs()).toBe(0);
    expect(r.bot).toMatchObject({ role: "bot", text: "Here it is.", by: { slug: "cinema", name: "Kutt" }, images: [{ id: "pic_1", type: "image/png" }] });
  }));

  it("a photo with \"remove the background\" is an edit: the photo goes to the engine as its reference", () => on({ CINEMA: "true" }, async () => {
    const e = engine();
    const t = await real({ ports: { pictures: () => e } });
    const r = await t.say("remove the background", step("cinema", "make_picture"), { attachments: [PHOTO] });
    expect(e.calls[0]).toMatchObject({ words: "remove the background", photoIds: [PHOTO.id] });
    expect(r.me.files![0]!.id).toBe(PHOTO.id);
    // Said about it next, with no photo sent again: it is still the one meant.
    await t.say("turn it into a cartoon", step("cinema", "make_picture"));
    expect(e.calls[1]).toMatchObject({ words: "turn it into a cartoon", photoIds: [PHOTO.id] });
  }));

  it("its own refusal is said as the answer, so the thread says why there is no picture", () => on({ CINEMA: "true" }, async () => {
    const t = await real({ ports: { pictures: () => engine({ fail: { status: 429, message: "Today's films and pictures are used up. It starts again tomorrow, or see the plans." } }) } });
    const r = await t.say("draw a cat on a skateboard", step("cinema", "make_picture"));
    // The bot is handed the refusal as it was written, and says it in their language.
    expect(r.bot.text).toBe("Today's films and pictures are used up. It starts again tomorrow, or see the plans.");
    expect(r.bot.images).toBeUndefined();
    expect(t.runs()).toBe(1);
  }));

  it("a picture the bot made with its tool rides on the answer's turn, and the photo just sent goes to the door as photos", async () => {
    const t = served({
      answer: () => ({
        status: 200,
        body: {
          result: { text: "Done.", paise: 5 }, bot: { slug: "cinema", name: "Kutt", colour: "plum", builtin: true },
          answer: { opens: [], approvals: [], images: [{ id: "pic_9", type: "image/png" }, { id: 5 }, "x"] },
        },
      }),
    });
    await t.say({ message: "hello there", attachments: [PHOTO] });
    expect(t.asked[0]).toMatchObject({ photos: [PHOTO.id] });
    const turns = (await t.read()).json().turns;
    expect(turns[1]).toMatchObject({ text: "Done.", images: [{ id: "pic_9", type: "image/png" }] });
  });

  it("no picture is made for words that ask for none, nor on a guess: it costs them money", () => on({ CINEMA: "true" }, async () => {
    const e = engine();
    const t = await real({ ports: { pictures: () => e } });
    await t.say("show me photos of hotels in Goa", picked("travel"));
    await t.say("what colour should I paint my bedroom?", step("cinema", "make_picture", {}, 0.7));
    expect(e.calls).toEqual([]);
    expect(t.runs()).toBe(2);
    await t.say("paint my bedroom in blue, as a picture", step("cinema", "make_picture", {}, 0.8));
    expect([e.calls.length, t.runs()]).toEqual([1, 2]);
  }));

  it("with no picture engine, making one is never offered, and a router that names it anyway is not followed", () => on({ CINEMA: "true" }, async () => {
    const t = await real({ ports: { pictures: () => null } });
    const r = await t.say("make a poster for Riya's birthday", step("cinema", "make_picture"));
    expect(t.offered()).not.toContain("make_picture");
    expect(r.bot).toMatchObject({ text: "In its own words.", by: { slug: "cinema" } });
    const w = await real({ ports: { pictures: () => engine() } });
    await w.say("hi there, what's up", picked("talk"));
    expect(w.offered()).toContain("- make_picture ");
  }));

  // A VIDEO, A SONG, OR A CHANGE TO WHAT IS HERE (section 3c).
  const maker = (o: { fail?: { status: number; message: string }; edits?: boolean } = {}) => {
    const calls: Array<{ ask: any; target: any; files: readonly string[] }> = [];
    return {
      calls, can: (w: string) => w === "film" || o.edits !== false,
      make: async (_u: string, ask: any, target: any, files: readonly string[]) => {
        calls.push({ ask, target, files });
        if (o.fail) throw Object.assign(new Error(o.fail.message), o.fail);
        if (ask.do === "film" && !ask.aspect) return { ref: `ask:shape:${ask.words}`, say: "Which shape?" };
        return ask.do === "film" ? { ref: "film:f1", say: "On it." } : { ref: "edit:sound:s1:1", say: "On it." };
      },
      views: async (_u: string, refs: string[]) => Object.fromEntries(refs.filter((r) => r.startsWith("film:")).map((r) => [r, { kind: "film", film: { id: "f1", title: "Chai" } }])),
    };
  };

  /** Talk with the maker behind it, and "it" read from the thread as the server reads it. */
  const making = async (m: ReturnType<typeof maker>, ports: Record<string, unknown> = {}) => {
    let t!: Awaited<ReturnType<typeof real>>;
    t = await real({ ports: {
      makes: () => m as never,
      makeTarget: async (u, sent) => makeTarget(sent.map((f) => ({ ...f, kind: "file", bytes: 0 })), await t.chat.recent(u, TALK_SLUG, 6)), ...ports,
    } });
    return t;
  };

  it("a video with no shape asks the one question; a tap makes the video, with no model asked", () => on({ CINEMA: "true" }, async () => {
    const WORDS = "make a video of a chai stall in the rain";
    const m = maker(), t = await making(m);
    const a = await t.say(WORDS, step("cinema", "make_media", { what: "video" }));
    expect(a.bot).toMatchObject({ text: "Which shape?", by: { slug: "cinema" }, did: { make: `ask:shape:${WORDS}` } });
    const b = await t.say("Wide", picked("talk"));
    expect(m.calls[1]!.ask).toEqual({ do: "film", aspect: "16:9", words: WORDS });
    expect(b.bot).toMatchObject({ text: "On it.", by: { slug: "cinema" }, did: { make: "film:f1" } });
    expect((await t.call("GET", "/v1/botsapp/talk?limit=40")).json().makes["film:f1"]).toMatchObject({ kind: "film", film: { title: "Chai" } });
    expect([t.picks(), t.runs()]).toEqual([1, 0]);
    // Answered once: the same word later is only a word.
    await t.say("Wide", picked("talk"));
    expect([m.calls.length, t.picks(), t.runs()]).toEqual([2, 2, 1]);
  }));

  it("the shape said in other words is the router's to read, with what they asked first", () => on({ CINEMA: "true" }, async () => {
    const m = maker(), t = await making(m);
    await t.say("make a 10 second video of a chai stall", step("cinema", "make_media", { what: "video", seconds: 10 }));
    const r = await t.say("tall, it's for reels", step("cinema", "make_media", { what: "video", shape: "vertical", seconds: 10, words: "a chai stall" }));
    expect(m.calls.map((c) => c.ask)).toEqual([
      { do: "film", seconds: 10, words: "make a 10 second video of a chai stall" }, { do: "film", seconds: 10, aspect: "9:16", words: "a chai stall" },
    ]);
    expect(r.bot.did).toEqual({ make: "film:f1" });
  }));

  it("a question left unanswered is dropped when they say something else", () => on({ CINEMA: "true" }, async () => {
    const m = maker(), t = await making(m);
    await t.say("make a video of a chai stall", step("cinema", "make_media", { what: "video" }));
    const r = await t.say("what's on tomorrow?", picked("plan"));
    expect(r.bot).toMatchObject({ text: "In its own words.", by: { slug: "plan" } });
    expect(m.calls.length).toBe(1);
  }));

  it("\"make it warmer\" is about the thing just made; a new picture and several photos still go to the picture engine", () => on({ CINEMA: "true" }, async () => {
    const e = engine(), m = maker(), t = await making(m, { pictures: () => e });
    const first = await t.say("make a poster for Riya's birthday", step("cinema", "make_picture"));
    expect(first.bot.text).toBe("Here it is. Tell me what to change.");
    const warmer = await t.say("make it warmer", step("cinema", "make_media", { what: "change" }));
    expect(m.calls).toEqual([{ ask: { do: "change", words: "make it warmer" }, target: { from: "picture", id: "pic_1", kind: "image", sent: false, near: true }, files: [] }]);
    expect(warmer.bot.did!.make).toBe("edit:sound:s1:1");
    await t.say("make a poster of a lighthouse", step("cinema", "make_picture"));
    const two = "33333333-3333-4333-8333-333333333333";
    await t.say("remove the background", step("cinema", "make_picture"), { attachments: [PHOTO, { ...PHOTO, id: two }] });
    expect(m.calls.length).toBe(1);
    expect(e.calls.map((c) => c.photoIds)).toEqual([[], [], [PHOTO.id, two]]);
    expect(t.runs()).toBe(0);
  }));

  it("its refusal is said as the answer, a tap's as well, and where it is off nothing is started", () => on({ CINEMA: "true" }, async () => {
    const song = step("cinema", "make_media", { what: "song" });
    const t = await making(maker({ fail: { status: 429, message: "Today's are used up." } }));
    expect((await t.say("make a birthday song for Riya", song)).bot.text).toBe("Today's are used up.");
    const o: Parameters<typeof maker>[0] = {}, m = maker(o), tapped = await making(m);
    await tapped.say("make a video of a chai stall", step("cinema", "make_media", { what: "video" }));
    o.fail = { status: 429, message: "Today's are used up." };
    const r = await tapped.say("Square", null);
    expect(r.bot).toMatchObject({ text: "Today's are used up.", by: { slug: "cinema" } });
    expect(r.bot.did).toBeUndefined();
    // Videos only: a song is not begun, and the bot is told so.
    const films = maker({ edits: false }), off = await making(films);
    expect((await off.say("make a birthday song for Riya", song)).bot.text).toBe("That can't be made here just now.");
    expect(films.calls).toEqual([]);
  }));

  it("what a bot started with its tool is on its turn", async () => {
    const t = served({ answer: () => ({ status: 200, body: { result: { text: "On it.", paise: 1 }, bot: { slug: "cinema", name: "Kutt", colour: "plum", builtin: true }, answer: { opens: [], approvals: [], make: "film:f1" } } }) });
    await t.say({ message: "hello there" });
    expect((await t.read()).json().turns[1].did).toEqual({ make: "film:f1" });
  });

  it("several photos with no words are named as photos", async () => {
    const t = served();
    await t.say({ message: "", attachments: [PHOTO, { ...PHOTO, id: "33333333-3333-4333-8333-333333333333" }] });
    expect(t.asked[0]).toMatchObject({ message: "Have a look at these 2 photos." });
  });
});

// ===================================================================== 3. the screen

describe("Talk's screen", () => {
  const build = (api: Record<string, unknown>, client: "phone" | "desktop" = "phone", params: Record<string, string> = {}) =>
    buildBotsScreen({
      screenId: SCREENS.talk, client, params, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: (c: string) => c !== "LaunchFace" } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
    }, fakeDeps({ api }));

  it("is one surface on the phone: the head, the box and the tab bar float over the thread with no ground or line", async () => {
    const s = await build(TALK_API as Record<string, unknown>);
    const nodes = walk(s.root!) as Node[];
    // The head (top 0) and the foot (bottom 0): the floating siblings of the thread's Screen.
    const frame = nodes.find((n) => n.children?.some((c) => c.type === "Screen"))!;
    const floating = (frame.children ?? []).filter((n) => (n.style as { position?: string } | undefined)?.position === "absolute");
    expect(floating).toHaveLength(2);
    for (const f of floating) {
      expect((f.style as Record<string, unknown>).backgroundColor, "no ground").toBeUndefined();
      for (const k of f.children ?? []) {
        const st = (k.style ?? {}) as Record<string, unknown>;
        expect(st.backgroundColor, "no ground under it").toBeUndefined();
        expect(st.borderTopWidth ?? 0).toBe(0);
        expect(st.borderBottomWidth ?? 0).toBe(0);
      }
    }
    // The thread leaves room at its ends, and the window is laid out as before.
    const screen = nodes.find((n) => n.type === "Screen")!;
    expect((screen.style as { paddingTop?: number }).paddingTop).toBeGreaterThan(40);
    const desk = walk((await build(TALK_API as Record<string, unknown>, "desktop")).root!) as Node[];
    expect(desk.some((n) => (n.style as { position?: string } | undefined)?.position === "absolute" && n.children?.some((c) => c.type === "SafeArea"))).toBe(false);
  });

  it("in the window the thread scrolls over its box, which stays at the foot", async () => {
    type Styled = { overflowY?: string; flexDirection?: string; minHeight?: number; maxHeight?: string };
    const style = (n: Node) => (n.style ?? {}) as Styled;
    const wide = async (api: Record<string, unknown>) => {
      const s = await build(api, "desktop");
      const column = s.root!.children![1]!;
      const main = column.children!.at(-1)!;
      return { s, column, main, thread: main.children![0]!, foot: main.children![1]! };
    };
    const chat = await wide(TALK_API as Record<string, unknown>);
    // Before, the page was held to the window and nothing in it scrolled: whatever was over the window's top was out of reach.
    expect((walk(chat.column) as Node[]).some((n) => style(n).overflowY === "hidden")).toBe(false);
    expect(style(chat.thread)).toMatchObject({ overflowY: "auto", minHeight: 0, flexDirection: "column-reverse" });
    // Every turn is in what scrolls; the head is over it, and the box (and the answer being written over it) under it.
    const turns = JSON.stringify(chat.thread);
    expect(turns).toContain("What's on tomorrow?");
    const typing = (n: Node) => /^(TextArea|MentionField|TextInput)$/.test(n.type);
    expect((walk(chat.thread) as Node[]).some(typing)).toBe(false);
    expect((walk(chat.foot) as Node[]).some(typing)).toBe(true);
    // Under the head, both fit in what is left of the window.
    expect(style(chat.main)).toMatchObject({ minHeight: 0 });
    // A long answer being written scrolls in its own box, so in a short window it never pushes the message box off the foot.
    const moment = (walk(chat.foot) as Node[]).find((n) => style(n).maxHeight)!;
    expect(style(moment)).toMatchObject({ overflowY: "auto", flexDirection: "column-reverse", maxHeight: expect.stringContaining("100vh") });
    expect((walk(moment) as Node[]).some(typing)).toBe(false);
    // With nothing said yet, what it shows is read from its top.
    const empty = await wide(TALK_EMPTY_API as Record<string, unknown>);
    expect(style(empty.thread).overflowY).toBe("auto");
    expect(style(empty.thread).flexDirection).not.toBe("column-reverse");
    // The phone's is its Screen, as it was: nothing of the window's in it.
    const phone = JSON.stringify((await build(TALK_API as Record<string, unknown>)).root);
    expect(phone).not.toContain("column-reverse");
    expect(phone).not.toContain("100vh");
  });

  it("the tab you are on, tapped again, plays its pull and refreshes: for a build that runs it", async () => {
    const tapOf = async (can: (c: string) => boolean) => {
      const s = await buildBotsScreen({
        screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
        can: { has: can } as unknown as Set<string>, desk: { pages: false, notes: true },
      }, fakeDeps({ api: TALK_API as Record<string, unknown> }));
      const tab = (walk(s.root!) as Node[]).find((n) => n.props?.accessibilityLabel === "Xobe" && n.on?.onPress);
      return tab?.on?.onPress;
    };
    expect(await tapOf((c) => c !== "LaunchFace")).toEqual({ kind: "tabAgain" });
    // A build without it (the app in people's hands): a light tap felt, and the tab refreshed.
    expect(await tapOf((c) => c !== "LaunchFace" && c !== "TabAgain")).toEqual({ kind: "sequence", actions: [{ kind: "haptic", style: "light" }, { kind: "refresh" }] });
  });

  it("keeps to the kit: every node a build can draw, on both clients and either way (lintTree)", async () => {
    for (const api of [TALK_API, TALK_EMPTY_API] as Array<Record<string, unknown>>) {
      for (const client of ["phone", "desktop"] as const) {
        const s = await build(api, client);
        expect(lintTree(s.root!), client).toEqual([]);
      }
    }
  });

  it("in the window, fills the width: a wide column, and the plain box running across it with the insert key inside", async () => {
    // A build without the "/" field (no MentionCommands) draws the plain box. Beside the + key it was as wide as its
    // placeholder, and the column stopped at 760 — the bar sat a third of the way across a wide window. The key is in the
    // box now, small, at its left, and the box runs the whole width.
    const { MENTION_COMMANDS_CAPABILITY } = await import("../../shared/types/sdui.js");
    // A window that is out: no BoxFiles either (with it the box holds the files and stands in the page's column without growing).
    const can = { has: (c: string) => c !== MENTION_COMMANDS_CAPABILITY && c !== "BoxFiles" } as unknown as Set<string>;
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "desktop", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can, desk: { pages: true, notes: true }, files: true,
    }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
    type N = { type?: string; id?: string; style?: Record<string, unknown>; children?: N[] };
    const parents: N[] = [];
    const walk = (n: N, up: N[]): void => {
      if (n.type === "TextField" && n.id === "talk") parents.push(up[up.length - 1]!);
      for (const c of n.children ?? []) walk(c, [...up, n]);
    };
    walk(s.root as N, []);
    expect(parents.length).toBe(1);
    expect(parents[0]!.style?.flexGrow).toBe(1);
    expect(JSON.stringify(parents[0])).toContain("Insert a photo or a file");
    expect(JSON.stringify(s.root)).toContain('"maxWidth":1400');
  });

  it("draws the thread with who answered, and the cards in the chat", async () => {
    const s = JSON.stringify(await build(TALK_API as Record<string, unknown>));
    // Every bot that answered is named on its own turn: one thread, many bots.
    for (const name of ["Nudj", "Nomaz", "Xode"]) expect(s, name).toContain(name);
    // A job's card, a routine to save, and what the everyday tools found — drawn IN the chat, each only as big as it needs.
    expect(s).toContain("Xode is on it");
    expect(s).toContain("Save routine");
    expect(s).toContain("Bengaluru");
    // The choice the bot drew from its own answer (docs/show.md), answerable here.
    expect(s).toContain("As a task on her day");
    // "@Mom" said on the person's own turn.
    expect(s).toContain("for Mom");
    // Feedback under an answer, which reports it too (App Review 1.2, 4.7.1).
    expect(s).toContain("Feedback");
  });

  it("the marks are read off their OWN paths, because the box is emptied before the call goes", async () => {
    // momentStart clears the box as the words go up as a bubble, and for this field the box IS the draft, chips and
    // all. A body still saying "$state.draft.bot" would resolve it after the clear and send "/plan …" to NO bot,
    // silently. The two marks are copied beside the words first (talkDoor.ts send).
    const s = JSON.stringify(await build(TALK_EMPTY_API as Record<string, unknown>));
    // The CALL's body reads the copies, never the draft.
    expect(s).toContain('"bot":"$state.toBot"');
    expect(s).toContain('"to":"$state.toWho"');
    expect(s).not.toContain('"bot":"$state.draft.bot"');
    expect(s).not.toContain('"to":"$state.draft.toId"');
    // And the copies are taken FROM the draft, before the clear, so the chips are what is sent.
    expect(s).toContain('"path":"toBot","value":"$state.draft.bot"');
    expect(s).toContain('"path":"toWho","value":"$state.draft.toId"');
  });

  it("Talk's head has no way to your people and spaces any more (that button is Activities')", async () => {
    const on = JSON.stringify(await build(TALK_EMPTY_API as Record<string, unknown>));
    expect(on).not.toContain("Your people and spaces");
    expect(on).not.toContain(SCREENS.spaces);
  });

  describe("an order asked before any orders were read (did.orderWait)", () => {
    const thread = { turns: [
      { id: "m1", role: "me", text: "order something for me", at: 1 },
      { id: "b1", role: "bot", text: "Let me look at what you order on Swiggy.", at: 2, did: { orderWait: "swiggy.com|order something for me" } },
    ], session: "s", people: [] };
    const api = (plan: unknown, readers: unknown[]) => ({
      "GET /v1/botsapp/talk?limit=40&window=1": thread,
      "POST /v1/botsapp/bots/sites/order/plan": plan,
      "GET /v1/botsapp/bots/sites/portraits": { portraits: [], readers },
    });
    const pick = { site: "swiggy.com", place: "Meghana Foods", items: [{ name: "Chicken Biryani", qty: 1 }], why: "Your usual Friday dinner", url: "https://www.swiggy.com/search?query=Meghana%20Foods" };

    it("reads the orders page on the phone while a card says so", async () => {
      const s = JSON.stringify(await build(api({ options: [] }, [{ site: "swiggy.com", url: "https://www.swiggy.com/my-account/orders" }])));
      expect(s).toContain("Getting your picks");
      expect(s).toContain("SiteView");
      expect(s).toContain("/my-account/orders");
    });

    it("draws the picks once the orders are read", async () => {
      const s = JSON.stringify(await build(api({ options: [pick] }, [])));
      expect(s).toContain("Meghana Foods");
      expect(s).not.toContain("Getting your picks");
    });

    it("gives picks for the hour, never a question, when the read found no orders", async () => {
      const s = JSON.stringify(await build(api({ options: [] }, [])));
      expect(s).toContain("Search Swiggy");
      expect(s).toContain("swiggy.com/search?query=");
      expect(s).not.toContain("Getting your picks");
    });
  });

  it("has no bot switcher: the head is Xobe alone, nothing to pick, no bot's own chat to switch to (Xobe is the one door)", async () => {
    const s = await build(TALK_API as Record<string, unknown>);
    const json = JSON.stringify(s);
    // The head says it is Xobe, with its own Blip (the black head), and is not a button (shell/modeHead.ts nameplate).
    const labelledAs = (n: unknown, label: string): unknown => {
      if (!n || typeof n !== "object") return undefined;
      // The label sits in the node's own props, one level down: the node is the one that holds them. Its accessibility label,
      // not a word drawn somewhere in the thread (a chip that says "Xobe"), which comes first now that the thread is under the head.
      if ((n as { props?: { accessibilityLabel?: unknown } }).props?.accessibilityLabel === label) return n;
      for (const v of Object.values(n)) { const hit = labelledAs(v, label); if (hit) return hit; }
      return undefined;
    };
    const plate = labelledAs(s, "Xobe") as { on?: unknown } | undefined;
    expect(plate).toBeTruthy();
    expect(JSON.stringify(plate)).toContain("/blip/bots/head-tailzu.png");
    expect(plate?.on).toBeUndefined();
    // No card of bots, no way to Talk on one bot, no Xode in Talk's place.
    expect(json).not.toContain("switchingBot");
    expect(json).not.toContain("Switch to another bot");
    expect(json).not.toContain("Talk to Nudj");
    expect(json).not.toContain('"params":{"in":');
    expect(json).not.toContain('"in":"');
    // "/" still names a bot (the marks stay), answered in Xobe's one thread.
    expect(json).toContain('"pick":"bot"');
    expect(json).toContain("Nudj");
    // The old pills and the conversations button stay gone.
    expect(json).not.toContain("Xode, your code");
    expect(json).not.toContain("Your conversations");
    expect(json).not.toContain(SCREENS.talkThreads);
    expect(s.screenId).toBe(SCREENS.talk);
  });

  it("an old link to Talk on a bot (`in`) opens Xobe: its thread, its title, its box", async () => {
    const s = await build(TALK_API as Record<string, unknown>, "phone", { in: "plan" });
    const json = JSON.stringify(s);
    expect(json).toContain('"talk.compose"');
    expect(json).not.toContain("talk.compose.plan");
    expect(json).not.toContain("Message Nudj");
    expect(json).not.toContain('"in":"plan"');
  });

  it("there is one head, Xobe's: Xode has no head, no plate and no switcher of its own", async () => {
    const { modeHead } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const ctx = { client: "phone", can: { has: (c: string) => c !== "LaunchFace" }, live: { bots: [{ slug: "plan", name: "Nudj", purpose: "Your days", color: "#c90", working: false }], now: 0 }, user: { id: U } };
    const json = JSON.stringify(modeHead(ctx as never, "talk"));
    expect(json).toContain('"accessibilityLabel":"Xobe"');
    for (const gone of ["Xode", "Back to Xobe", "Switch to another bot", "Talk to Nudj", "switchingBot"]) expect(json, gone).not.toContain(gone);
  });

  it("an empty thread offers things to say and the two marks, never a list of bots", async () => {
    const s = JSON.stringify(await build(TALK_EMPTY_API as Record<string, unknown>));
    // The bot in his box, with the line of the day under him (FIXED_NOW is 7:40 pm in India: the evening).
    expect(s).toMatch(/Evening, Aanya|Wrapping up the day\?|Golden-hour chat\?/);
    expect(s).toContain("Whichever bot it belongs to answers here");
    expect(s).toContain("names a bot");
    expect(s).toContain("names a person");
    // The "@" is the CHARACTER and not a catalog key, so it draws (kit.ts atText).
    expect(s).toContain("\\\\@");
  });

  it('"@" with nobody in it offers "+ add people", which opens a card over Xobe to add a person by username', async () => {
    const screen = await build(TALK_EMPTY_API as Record<string, unknown>);
    const all = walk(screen.root!);
    const field = all.find((n) => n.type === "MentionField")!;
    // The + and its tiny words, in place of "Nothing here yet": it opens the card, and that is all it does.
    expect(field.props?.addPeople).toEqual({ label: "add people", action: { kind: "setState", path: "addingPerson", value: true } });
    // The card: shut until then, over the thread, its way out at its top, and the person's tiny bot over it.
    const card = all.find((n) => n.type === "BotCard" && n.props?.label === "Add a person")!;
    expect(card).toBeTruthy();
    expect(card.visibleIf).toEqual({ truthy: "addingPerson" });
    expect(card.props).toMatchObject({ overlay: true, kind: "custom" });
    expect(screen.state).toMatchObject({ addingPerson: false, addWho: "", addWhoFound: null });
    const json = JSON.stringify(card);
    expect(json).toContain("By their username");
    // Spaces' own search as it is typed, and its own door to add (one to one): a person is added the one way everywhere.
    expect(json).toContain("/v1/botsapp/bots/people/search?q=$state.addWho");
    expect(json).toContain('"path":"/v1/botsapp/bots/spaces/people"');
    expect(json).toContain('"username":"$state.addWho"');
    expect(json).toContain('"username":"$state.addWhoFound.people.0.username"');
    // Said in Xobe's words, and shut again once they are added (the refresh redraws "@" with them in it).
    expect(json).toContain("@ them any time");
    expect(json).toContain('"path":"addingPerson","value":false');
    // Phone and window alike keep to the kit.
    expect(lintTree((await build(TALK_EMPTY_API as Record<string, unknown>, "desktop")).root!)).toEqual([]);
  });

  it('"+ add people" only where "@" has people at all, for a build that draws the + and an overlay card', async () => {
    const at = async (o: { can?: (c: string) => boolean; spaces?: boolean }) => {
      const s = await buildBotsScreen({
        screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
        can: { has: o.can ?? (() => true) } as unknown as Set<string>, desk: { pages: false, notes: true }, ...(o.spaces === false ? { spaces: false } : {}),
      }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
      const all = walk(s.root!);
      return { field: all.find((n) => n.type === "MentionField"), card: all.some((n) => n.type === "BotCard" && n.props?.label === "Add a person") };
    };
    // Spaces off: nobody is connected to anybody, so there is no one to add from here either.
    const off = await at({ spaces: false });
    expect(off.field?.props?.addPeople).toBeUndefined();
    expect(off.card).toBe(false);
    // An older build: the words it has always drawn, and no card.
    for (const missing of ["MentionAdd", "BotsMotion"]) {
      const old = await at({ can: (c) => c !== missing });
      expect(old.field?.props?.addPeople, missing).toBeUndefined();
      expect(old.card, missing).toBe(false);
    }
  });

  it("a build without the marks still gets a box that sends to the same door", async () => {
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      // Everything but MentionCommands: plain language is the whole way in, and nothing is out of reach without the marks.
      can: { has: (c: string) => c !== "MentionCommands" } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
    const json = JSON.stringify(s);
    expect(json).not.toContain("MentionField");
    expect(json).toContain("/v1/botsapp/talk");
  });

  it("the thread could not be read: it says so, and never draws an empty chat instead", async () => {
    const s = JSON.stringify(await build({}));
    expect(s).toContain("Couldn't open your thread");
    // Not the empty thread's welcome, which would say there is nothing here when we simply could not read it.
    expect(s).not.toContain("Whichever bot it belongs to answers here");
    // The box stays: a thread that could not be read is no reason to stop someone saying something.
    expect(s).toContain("/v1/botsapp/talk");
  });
});

// ===================================================================== 4. the welcome, and the line of the day

describe("Talk's welcome and its line of the day", () => {
  const ARRIVAL = "GET /v1/bots/first-run/arrival";
  const due = (kind: "first" | "back" = "first") => ({ ...(TALK_EMPTY_API as Record<string, unknown>), [ARRIVAL]: { due: true, kind } });
  const build = (api: Record<string, unknown>, o: { client?: "phone" | "desktop"; can?: (c: string) => boolean; now?: number } = {}) =>
    buildBotsScreen({
      screenId: SCREENS.talk, client: o.client ?? "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: o.can ?? (() => true) } as unknown as Set<string>, desk: { pages: o.client === "desktop", notes: true },
    }, fakeDeps({ api, ...(o.now ? { now: o.now } : {}) }));
  /** A time in India on 24 Nov 2026, as the server's clock would hold it. */
  const ist = (hour: number, day = 24) => Date.UTC(2026, 10, day) + (hour * 60 - IST) * 60_000;

  it("the first visit: he waves by their name, then the box draws in around him and his words change", async () => {
    const screen = await build(due());
    const s = JSON.stringify(screen);
    expect(s).toContain("Hi Aanya, I'm X0");
    expect(s).toContain("Every bot here is me, ready for one job.");
    // What his words change to, and the box that draws in (a Rise behind him, shown once helloSeen is set).
    expect(s).toContain("Say what you need");
    expect(s).toContain('"path":"helloSeen"');
    expect(screen.state).toMatchObject({ helloSeen: false, cardDue: false });
    // He never walks off: one bot in one place.
    expect(s).not.toContain("BlipWalkOut");
    expect(s).not.toContain("MorphOut");
    // Not jumped to the end while it plays, or the head would leave the top when the words change size.
    expect(s).not.toContain('"startAtEnd":true');
  });

  it("while he waves there is only him: the head and the bar wait, keeping their room, and fade in with the box", async () => {
    const screen = await build(due());
    const waits = walk(screen.root!).filter((n) => n.type === "Rise" && n.props?.delayMs === 3000 && !n.visibleIf);
    // The head, and the bar's parts (the field, and what sits above it).
    expect(waits.length).toBeGreaterThanOrEqual(2);
    const inside = JSON.stringify(waits);
    expect(inside).toContain("\"accessibilityLabel\":\"Xobe\"");
    expect(inside).toContain("/v1/botsapp/talk");
  });

  it("on any other visit nothing waits", async () => {
    const screen = await build(TALK_EMPTY_API as Record<string, unknown>);
    expect(walk(screen.root!).some((n) => n.type === "Rise" && n.props?.delayMs === 3000)).toBe(false);
  });

  it("the card waits for the box, so the two never land in the same moment", async () => {
    const s = JSON.stringify(await build({ ...due(), "GET /v1/you/ai-consent": { agreed: true, asked: true } }));
    expect(s).toContain('"path":"cardDue"');
    expect(s).toContain('{"truthy":"cardDue"}');
  });

  it("after a long time away: welcome back, by name", async () => {
    const s = JSON.stringify(await build(due("back")));
    expect(s).toContain("Welcome back, Aanya");
    expect(s).toContain("X0 and your bots missed you.");
    expect(s).not.toContain("Hi Aanya, I'm X0");
  });

  it("only on an empty thread: someone with turns gets their thread, not a hello over it", async () => {
    const s = JSON.stringify(await build({ ...(TALK_API as Record<string, unknown>), [ARRIVAL]: { due: true, kind: "back" } }));
    expect(s).not.toContain("Welcome back");
    expect(s).not.toContain('"path":"helloSeen"');
    expect(s).toContain("Nudj");
  });

  it("a build that cannot move draws the hello still, in the box, with nothing waiting on a timer", async () => {
    const screen = await build(due(), { can: (c) => c !== "BotsMotion" });
    const s = JSON.stringify(screen);
    expect(s).toContain("Hi Aanya, I'm X0");
    expect(s).toContain("Whichever bot it belongs to answers here");
    expect(s).not.toContain('"path":"helloSeen"');
    expect(screen.state?.helloSeen).toBeUndefined();
  });

  it("keeps to the kit on both clients, moving or still (lintTree)", async () => {
    for (const client of ["phone", "desktop"] as const) {
      // DeskAskSetup is the desktop's own card for the setup steps, declared only by a window that has it; not the welcome's.
      for (const can of [(c: string) => c !== "DeskAskSetup", (c: string) => c !== "BotsMotion" && c !== "DeskAskSetup"]) {
        const s = await build(due(), { client, can });
        expect(lintTree(s.root!), client).toEqual([]);
      }
    }
  });

  it("every visit after: a short line for the hour, in the person's own time", async () => {
    const lineAt = async (hour: number, day?: number) => {
      const s = JSON.stringify(await build(TALK_EMPTY_API as Record<string, unknown>, { now: ist(hour, day) }));
      return s;
    };
    expect(await lineAt(8)).toMatch(/Morning, Aanya|Coffee and a plan\?|Fresh start\?/);
    expect(await lineAt(14)).toMatch(/Afternoon, Aanya|Midday ask\?|Busy hands\? Just talk/);
    expect(await lineAt(19)).toMatch(/Evening, Aanya|Wrapping up the day\?|Golden-hour chat\?/);
    expect(await lineAt(1)).toMatch(/Moonlit chat\?|Up late, Aanya\?|Night owl mode/);
    // 10 pm is still the evening (touches.ts dayPart), not "Moonlit chat?".
    expect(await lineAt(22)).not.toMatch(/Moonlit chat|Up late|Night owl/);
  });

  it("the line holds for the day and moves on the next", async () => {
    const { dayLine } = await import("../src/experience/bots/screens/bots/talkWelcome.js");
    const at = (hour: number, day: number) => dayLine({ tzOffsetMinutes: IST, live: { now: ist(hour, day) }, user: { id: U, name: "Aanya" } } as never);
    expect(at(18, 24)).toBe(at(21, 24));
    const week = new Set([24, 25, 26].map((d) => at(19, d)));
    expect(week.size).toBe(3);
  });
});

// ===================================================================== 5. files, the way a chat app does them

describe("Talk's files", () => {
  const ME = "00000000-0000-4000-8000-00000000aaaa";
  const build = (api: Record<string, unknown>, can: (c: string) => boolean = () => true) =>
    buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "Aanya" },
      can: { has: can } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api }));
  const photo = { id: "11111111-1111-4111-8111-111111111111", name: "receipt.png", kind: "image", mime: "image/png", bytes: 2048 };
  const pdf = { id: "22222222-2222-4222-8222-222222222222", name: "lease.pdf", kind: "document", mime: "application/pdf", bytes: 9000 };
  const thread = (files: unknown[], text = "") => ({
    "GET /v1/botsapp/talk?limit=40&window=1": {
      session: null, people: [], commands: [],
      turns: [{ id: "t1", role: "me", text, at: Date.UTC(2026, 9, 28, 13), opens: [], approvals: [], paise: 0, files }],
    },
  });

  it("a photo the person sent is drawn as itself, by a signed link to their own upload", async () => {
    const s = JSON.stringify(await build(thread([photo])));
    expect(s).toMatch(new RegExp(`/v1/files/${ME}/${photo.id}/picture\\?exp=\\d+&sig=`));
  });

  it("any other file is its name, and the words still come under what was sent", async () => {
    const s = JSON.stringify(await build(thread([pdf], "what does clause 4 say?")));
    expect(s).toContain("lease.pdf");
    expect(s).toContain("what does clause 4 say?");
    expect(s).not.toContain("/picture?");
  });

  it("the bar shows what is on the ask, with a send of its own, because a photo on its own is a message", async () => {
    const screen = await build(TALK_EMPTY_API as Record<string, unknown>);
    const all = walk(screen.root!);
    const send = all.find((n) => n.props?.accessibilityLabel === "Send" && JSON.stringify(n.on?.onPress ?? {}).includes('"attachments":"$state.sentFiles"'));
    expect(send, "a send beside the files").toBeTruthy();
    // It sends the words too, whatever was typed, through the same door.
    expect(JSON.stringify(send!.on!.onPress)).toContain("/v1/botsapp/talk");
    expect(all.filter((n) => n.props?.accessibilityLabel === "Remove this file").length).toBe(8);
  });

  it("a photo leaves the box the moment it is sent, goes up with the bubble, and comes back if the send fails", async () => {
    const screen = await build(TALK_EMPTY_API as Record<string, unknown>);
    const all = walk(screen.root!);
    const send = all.find((n) => n.props?.accessibilityLabel === "Send" && JSON.stringify(n.on?.onPress ?? {}).includes('"attachments"'))!;
    const flat = JSON.stringify(send.on!.onPress);
    // Off the box BEFORE the call goes out, not when the answer is whole.
    expect(flat.indexOf('{"kind":"clearState","path":"attach"}')).toBeGreaterThan(-1);
    expect(flat.indexOf('{"kind":"clearState","path":"attach"}')).toBeLessThan(flat.indexOf('"kind":"callEndpoint"'));
    expect(flat.indexOf('{"kind":"setState","path":"sentFiles","value":"$state.attach"}')).toBeLessThan(flat.indexOf('{"kind":"clearState","path":"attach"}'));
    // A failed send puts them back on the box.
    expect(flat.slice(flat.indexOf('"onError"'))).toContain('{"kind":"setState","path":"attach","value":"$state.sentFiles"}');
    // What was sent is drawn in the thread, from its own copy, at the sizes the kept turn will have: one at 200, or up to 8 at 120.
    const sentPics = all.filter((n) => n.type === "Image" && String((n.bind as Record<string, unknown> | undefined)?.source ?? "").startsWith("sentShots."));
    expect(sentPics.length).toBe(9);
    const sizes = all.filter((n) => (n.children ?? []).some((c) => sentPics.includes(c))).map((n) => (n.style as Record<string, number>).width);
    expect(sizes.sort((a, b) => a - b)).toEqual([120, 120, 120, 120, 120, 120, 120, 120, 200]);
  });

  it("the phone's chat goes on in one place: no hold while asking, the page follows the thread's end", async () => {
    const screen = await build(TALK_API as Record<string, unknown>);
    const scr = walk(screen.root!).find((n) => n.type === "Screen")!;
    expect(scr.props).toMatchObject({ startAtEnd: true });
    // Only while a step opens under the newest turn, so it is shown from its top (inChat.ts); never for an ask.
    expect(scr.props).toMatchObject({ holdEndWhile: "stageHold" });
  });

  /** The callEndpoint inside an action, wherever it sits. */
  const findCall = (a: unknown): { onSuccess?: unknown } => {
    if (!a || typeof a !== "object") return {} as never;
    const o = a as Record<string, unknown>;
    if (o.kind === "callEndpoint") return o as { onSuccess?: unknown };
    for (const v of Object.values(o)) {
      const list = Array.isArray(v) ? v : [v];
      for (const x of list) { const c = findCall(x); if ((c as Record<string, unknown>).kind === "callEndpoint") return c; }
    }
    return {} as never;
  };

  it("the phone's send lands quietly: no refresh at once, the moment held until the thread ends somewhere new, a refresh only as a fallback", async () => {
    const screen = await build(thread([photo], "look at this") as Record<string, unknown>);
    expect(screen.state).toMatchObject({ talkAt: "t1", talkWait: "" });
    const all = walk(screen.root!);
    const send = all.find((n) => n.props?.accessibilityLabel === "Send" && JSON.stringify(n.on?.onPress ?? {}).includes('"attachments"'))!;
    const press = send.on!.onPress as Record<string, unknown>;
    // A file still going up holds the send, and says so.
    expect(press).toMatchObject({ kind: "condition", if: { truthy: "up.name" }, then: { kind: "toast" } });
    const flat = JSON.stringify(press.else);
    // Where the thread ends is noted before the call goes out.
    expect(flat.indexOf('{"kind":"setState","path":"talkWait","value":"$state.talkAt"}')).toBeGreaterThan(-1);
    expect(flat.indexOf('"path":"talkWait"')).toBeLessThan(flat.indexOf('"kind":"callEndpoint"'));
    const onSuccess = JSON.stringify(findCall(press.else).onSuccess);
    expect(onSuccess).not.toMatch(/^\{"kind":"refresh"\}/);
    expect(onSuccess.indexOf('{"kind":"delay","ms":4000}')).toBeGreaterThan(-1);
    expect(onSuccess.indexOf('{"kind":"delay"')).toBeLessThan(onSuccess.indexOf('"kind":"refresh"'));
    expect(onSuccess).toContain('{"eq":["talkAt","t1"]}');
    // The refresh after the wait never ends a voice conversation (talkVoice.ts TALK_REFRESH).
    expect(onSuccess).toContain('"if":{"not":');
  });

  it("the moment is in the thread, after its turns and not over the box; the starters give way to a first send", async () => {
    const screen = await build(TALK_API as Record<string, unknown>);
    const json = JSON.stringify(screen);
    const scr = walk(screen.root!).find((n) => n.type === "Screen")!;
    const moment = walk(scr).find((n) => JSON.stringify(n.visibleIf ?? "").includes('"talkWait"'))!;
    expect(moment).toBeDefined();
    expect(JSON.stringify(moment.visibleIf)).toContain('{"truthy":"asking"}');
    // Drawn as the kept bubble is: words whole, the thread's bubble.
    const words = walk(moment).find((n) => n.type === "Text" && (n.bind as Record<string, unknown> | undefined)?.content === "sent")!;
    expect(words.props).not.toHaveProperty("lines");
    expect(json).toContain('{"content":"reply.text"}');
    const empty = await build(TALK_EMPTY_API as Record<string, unknown>);
    const hid = walk(empty.root!).filter((n) => JSON.stringify(n.visibleIf ?? "") === '{"falsy":"sent"}');
    expect(hid.length).toBeGreaterThan(0);
    expect(lintTree(screen.root!)).toEqual([]);
    expect(lintTree(empty.root!)).toEqual([]);
  });

  it("the newest picture the person sent lies over this phone's own copy, so it never goes blank; older ones do not", async () => {
    const api = { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns: [
      { id: "t1", role: "me", text: "", at: Date.UTC(2026, 9, 28, 13), opens: [], approvals: [], paise: 0, files: [photo] },
      { id: "t2", role: "bot", text: "A receipt.", at: Date.UTC(2026, 9, 28, 13, 1), opens: [], approvals: [], paise: 0 },
      { id: "t3", role: "me", text: "and this", at: Date.UTC(2026, 9, 28, 13, 2), opens: [], approvals: [], paise: 0, files: [pdf, photo] },
    ] } };
    const all = walk((await build(api)).root!);
    const lying = (n: Node) => n.type === "Image" && (n.style as Record<string, unknown> | undefined)?.position === "absolute";
    const under = all.filter((n) => lying(n) && (n.bind as Record<string, unknown> | undefined)?.source === "sentShots.1");
    expect(under).toHaveLength(1);
    const box = all.find((n) => (n.children ?? []).includes(under[0]!))!;
    // The local copy first, the signed link over it.
    expect(JSON.stringify(box.children![1])).toContain(`/v1/files/${ME}/${photo.id}/picture`);
    // The older turn's picture (t1) has none: what this phone holds is the newest send's.
    const older = all.filter((n) => lying(n) && (n.bind as Record<string, unknown> | undefined)?.source === "sentShots.0");
    expect(older).toHaveLength(0);
  });

  it("the window keeps its moment over the box and lands as it did", async () => {
    const screen = await buildBotsScreen({
      screenId: SCREENS.talk, client: "desktop", params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: TALK_API as Record<string, unknown> }));
    const json = JSON.stringify(screen);
    expect(json).not.toContain('"talkWait"');
    expect(json).not.toContain('"talkAt"');
    expect(json).toContain('"content":"sent"');
  });

  it("a build that cannot upload has no strip and sends no files", async () => {
    const s = JSON.stringify(await build(TALK_EMPTY_API as Record<string, unknown>, (c) => c !== "FileUpload"));
    expect(s).not.toContain("Remove this file");
    expect(s).not.toContain('"attachments"');
  });

  it("keeps to the kit with files in the thread and on the bar", async () => {
    const s = await build(thread([photo, pdf], "both of these"));
    expect(lintTree(s.root!)).toEqual([]);
  });
});

// ===================================================================== 6. pictures the bot made, and what counts as asking for one

describe("an ask for a picture (botsBots/pictureAsk.ts)", () => {
  it("is a verb of making and a picture, close together — in English and in Hinglish", async () => {
    const { isPictureAsk } = await import("../src/botsBots/pictureAsk.js");
    for (const w of [
      "make a poster for Riya's birthday", "draw a cat on a skateboard", "generate an image of the Red Fort at dusk",
      "create a logo for my bakery", "Can you make me a cute sticker of a mango?", "design 3 wallpapers with mountains",
      "ek photo bana do jisme Goa ka beach ho", "logo banao mere cafe ke liye", "imagine a city made of glass", "paint my dog as a king",
    ]) expect(isPictureAsk(w), w).toBe(true);
  });
  it("is not a question about a picture, a how-to, or finding, sending and opening photos", async () => {
    const { isPictureAsk } = await import("../src/botsBots/pictureAsk.js");
    for (const w of [
      "show me photos of hotels in Goa", "what is in this photo?", "send the picture to Mom", "how do I make a poster in Canva?",
      "can you read this image?", "make a reservation for two", "create a reminder to call Mom", "find the photos from Riya's wedding",
      "make a card payment", "what's on tomorrow?",
    ]) expect(isPictureAsk(w), w).toBe(false);
  });
  it("with a photo attached, an edit counts; without one, it does not", async () => {
    const { isPictureAsk } = await import("../src/botsBots/pictureAsk.js");
    expect(isPictureAsk("remove the background", { photos: 1 })).toBe(true);
    expect(isPictureAsk("make it look like a ghibli movie", { photos: 1 })).toBe(true);
    expect(isPictureAsk("remove the background")).toBe(false);
    expect(isPictureAsk("what does this say?", { photos: 1 })).toBe(false);
  });
  it("with a photo sent earlier in the thread, only a plainly visual change counts", async () => {
    const { isPictureAsk } = await import("../src/botsBots/pictureAsk.js");
    for (const w of ["remove the background", "make it look like a ghibli movie", "turn this into a sketch", "blur the face", "cartoon style version please"])
      expect(isPictureAsk(w, { photos: 1, earlier: true }), w).toBe(true);
    for (const w of ["fix it", "add this to my calendar", "change that text in the mail", "put that in my notes", "edit this paragraph for me"])
      expect(isPictureAsk(w, { photos: 1, earlier: true }), w).toBe(false);
  });
});

describe("a picture the bot made, in the thread", () => {
  const ME = "00000000-0000-4000-8000-00000000aaaa";
  it("is drawn under its words by a signed link; a tap opens it to change, and the newest has Edit and Save", async () => {
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns: [
      { id: "t1", role: "me", text: "make a poster for Riya's birthday", at: Date.UTC(2026, 9, 28, 13), opens: [], approvals: [], paise: 0 },
      { id: "t2", role: "bot", text: "Here it is.", at: Date.UTC(2026, 9, 28, 13, 1), opens: [], approvals: [], paise: 0, by: { slug: "cinema", name: "Kutt", color: "#6b3a5e" }, images: [{ id: "pic_1", type: "image/png" }] },
    ] } } }));
    const all = walk(s.root!);
    const open = all.find((n) => n.props?.accessibilityLabel === "Open the picture");
    expect(open, "the picture, pressable").toBeTruthy();
    // The editor opens under the picture, in the chat (inChat.ts), and no page does.
    const press = JSON.stringify(open!.on!.onPress);
    expect(press).toContain('"path":"/v1/botsapp/talk/stage"');
    expect(press).toContain(`"screen":"${SCREENS.cinemaEdit}","params":{"from":"picture","of":"pic_1"}`);
    expect(press).not.toContain('"navigate"');
    const url = String((walk(open!).find((n) => n.type === "Image")!.props!.source as { url: string }).url);
    expect(url).toMatch(new RegExp(`/v1/cinema/media/u/${ME}/cinema/pictures/pic_1\\.png\\?exp=\\d+&sig=`));
    const said = all.filter((n) => n.type === "Text").map((n) => String(n.props?.content));
    expect(said).toEqual(expect.arrayContaining(["Edit", "Save"]));
    expect(lintTree(s.root!)).toEqual([]);
  });
});

// ===================================================================== 4. Xobe's header: the switcher alone

describe("without the face (a phone without LaunchFace, and the window): the header is the name plate alone, no mark, no search, no profile button", () => {
  const build = (can: (c: string) => boolean, o: { client?: "phone" | "desktop"; api?: Record<string, unknown>; spaces?: boolean } = {}) =>
    buildBotsScreen({
      screenId: SCREENS.talk, client: o.client ?? "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: can } as unknown as Set<string>, desk: { pages: o.client === "desktop", notes: true }, ...(o.spaces === false ? { spaces: false } : {}),
    }, fakeDeps({ api: o.api ?? (TALK_API as Record<string, unknown>) }));
  // A phone that says LaunchFace centres the bot's face instead (section 5 below); the window never does, whatever it says.
  const everything = () => true;
  const withoutFace = (c: string) => c !== "LaunchFace";

  it("has the name plate and nothing else in its row, on a phone without LaunchFace and on the desktop", async () => {
    const { modeHead } = await import("../src/experience/bots/screens/shell/modeHead.js");
    for (const [name, ctx] of [
      ["phone, no LaunchFace", { client: "phone", can: { has: withoutFace }, live: { bots: [], now: 0 }, user: { id: U } }],
      ["phone, BotFaces without LaunchFace", { client: "phone", can: { has: (c: string) => c !== "LaunchFace" && c !== "TurnFace" }, live: { bots: [], now: 0 }, user: { id: U } }],
      ["desktop", { client: "desktop", can: { has: everything }, live: { bots: [], now: 0 }, user: { id: U } }],
    ] as const) {
      for (const on of ["talk"] as const) {
        const head = modeHead(ctx as never, on);
        const json = JSON.stringify(head);
        expect(head.children![0]!.children, `${name} ${on}: the row`).toHaveLength(1);
        for (const gone of ["Search everything", "Profile and settings", "Your people and spaces", "LiveMark", "LaunchFace", '"search"', '"person"']) {
          expect(json, `${name} ${on}: ${gone}`).not.toContain(gone);
        }
        // The name plate, and nothing to pick: no switcher, no card under the row.
        expect(json).toContain('"accessibilityLabel":"Xobe"');
        expect(json).not.toContain("Switch to another bot");
        expect(head.children![0]!.style).toMatchObject({ gap: 10, paddingBottom: ctx.client === "desktop" ? 8 : 10 });
        expect(head.children).toHaveLength(1);
      }
    }
  });

  it("draws no face and no dotted mark on the whole Talk screen, on either client, and the tree is still well formed", async () => {
    for (const [can, client] of [[withoutFace, "phone"], [withoutFace, "desktop"], [everything, "desktop"]] as const) {
      {
        const s = await build(can, { client, api: TALK_EMPTY_API as Record<string, unknown> });
        const json = JSON.stringify(s);
        expect(json).not.toContain('"asset":"LaunchFace"');
        expect(json).not.toContain("Search everything");
        expect(json).not.toContain("Profile and settings");
        expect(lintTree(s.root!)).toEqual([]);
      }
    }
  });
});

describe("Activities' header: your people and spaces, then you", () => {
  const build = (o: { client?: "phone" | "desktop"; spaces?: boolean } = {}) =>
    buildBotsScreen({
      screenId: SCREENS.activities, client: o.client ?? "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: o.client === "desktop", notes: true }, ...(o.spaces === false ? { spaces: false } : {}),
    }, fakeDeps({ api: {} }));
  const labelled = (s: { root?: unknown }, label: string) => walk(s.root as never).find((n) => n.props?.accessibilityLabel === label);

  it("has the people button, which opens the spaces screen, and no search button or mark", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const s = await build({ client });
      const people = labelled(s, "Your people and spaces");
      expect(people, client).toBeTruthy();
      expect(people!.on?.onPress).toEqual({ kind: "navigate", screenId: SCREENS.spaces });
      expect(JSON.stringify(people)).toContain(JSON.stringify(ICONS.people).slice(1, -1));
      expect(JSON.stringify(s)).not.toContain("Search everything");
      expect(JSON.stringify(s)).not.toContain("LiveMark");
      expect(labelled(s, "Profile and settings"), "the profile button stays").toBeTruthy();
      expect(lintTree(s.root!)).toEqual([]);
    }
  });

  it("has no people button with Spaces off, and the profile button stays", async () => {
    const s = await build({ spaces: false });
    expect(labelled(s, "Your people and spaces")).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain(SCREENS.spaces);
    expect(labelled(s, "Profile and settings")).toBeTruthy();
  });
});


// ===================================================================== 5. BotFaces: the face at the top centre (Xobe's; nothing to pick)

describe("a phone that says LaunchFace and BotFaces: the face in the middle of the head, no names on the chat", () => {
  const BOTS = [
    { slug: "plan", name: "Nudj", purpose: "Plans your day", color: "#A9573A", working: false },
    { slug: "gym", name: "Gym buddy", purpose: "Your workouts", color: "#6E6E6E", working: false },
  ];
  const ctxOf = (has: (c: string) => boolean, client: "phone" | "desktop" = "phone") =>
    ({ client, can: { has }, live: { bots: BOTS, now: 0 }, user: { id: U } }) as never;
  // Everything but the face you can turn: these pin the BotFaces head with its plain picture (TurnFace is pinned below).
  // These are builds before TurnHead (the turn as one component, tested on its own below): the turn as data, or the old TurnFace.
  const bf = (c: string) => c !== "TurnFace" && c !== "TurnHead";
  const released3 = (c: string) => c !== "BotFaces" && c !== "TurnFace" && c !== "TurnHead";
  const assets = (n: unknown) => walk(n as never).filter((x) => x.type === "Image").map((x) => (x.props?.source as { asset?: string } | undefined)?.asset);
  const labelsOf = (n: unknown) => walk(n as never).map((x) => x.props?.accessibilityLabel).filter(Boolean);

  it("is the row [grow, face, grow]: the face alone in the middle, no switcher pill, no search, no profile", async () => {
    const { modeHead, HEAD } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const head = modeHead(ctxOf(bf), "talk");
    const row = head.children![0]!;
    expect(row.children).toHaveLength(3);
    const [g1, slot, g2] = row.children!;
    expect(g1!.style).toMatchObject({ flexGrow: 1 });
    expect(g2!.style).toMatchObject({ flexGrow: 1 });
    expect(slot!.style).toMatchObject({ width: HEAD.mark, height: HEAD.mark });
    const json = JSON.stringify(row);
    expect(json).not.toContain('"icon":"down"');
    expect(json).not.toContain("Switch to another bot");
    for (const gone of ["Search everything", "Profile and settings", "Your people and spaces", "LiveMark"]) expect(json).not.toContain(gone);
    expect(lintTree(head)).toEqual([]);
  });

  it("puts the glasses' middle at the slot's middle plus land.x (0), y as before, and a tap opens nothing (Xobe is the one door)", async () => {
    const { modeHead, HEAD } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const { faceRig, activeFace, faceBox } = await import("../src/experience/phone/launchFace.js");
    const land = activeFace()!.center!, rig = faceRig()!;
    const head = modeHead(ctxOf(bf), "talk");
    const img = walk(head).find((n) => n.type === "Image" && (n.props?.source as { asset?: string }).asset === "LaunchFace")!;
    const slot = walk(head).find((n) => (n.children ?? []).includes(img))!, st = img.style as Record<string, number>;
    const b = faceBox(land, rig), k = st.width / rig.head.w;
    const gx = rig.glass.x + rig.glass.w / 2, gy = rig.glass.y + rig.glass.h / 2;
    expect(st.left + (gx - rig.head.x) * k).toBeCloseTo(HEAD.mark / 2 + land.x, 1);
    expect(HEAD.padTop + (HEAD.row - HEAD.mark) / 2 + st.top + (gy - rig.head.y) * k).toBeCloseTo(land.y, 1);
    expect(st.width).toBeCloseTo(b.w, 1);
    expect(slot.on).toBeUndefined();
    expect(slot.props?.accessibilityLabel).toBe("Xobe");
    // The people and spaces tap is gone from the head.
    expect(JSON.stringify(head)).not.toContain("Your people and spaces");
  });

  it("wears the colour of whose head it is: Xobe red on Talk, Xode moss on its pages; a bot's answers keep its own", async () => {
    const { modeHead, botFace } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const face = (on: Parameters<typeof modeHead>[1]) => assets(modeHead(ctxOf(bf), on));
    expect(face("talk")).toEqual(["LaunchFace"]);
    // The faces under answers still say which bot gave each one.
    expect(botFace(ctxOf(bf), "plan", 22).props?.source).toEqual({ asset: "LaunchFace.clay" });
    expect(botFace(ctxOf(bf), "gym", 22).props?.source).toEqual({ asset: "LaunchFace.made" });
  });

  it("keeps the name plate alone where the head is not pinned (dots): no face to land on there", async () => {
    const { modeHead } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const head = modeHead(ctxOf(bf), { mode: "talk", dots: true });
    expect(head.children![0]!.children).toHaveLength(1);
    const row = JSON.stringify(head.children![0]);
    expect(row).toContain('"accessibilityLabel":"Xobe"');
    expect(row).not.toContain("Switch to another bot");
    expect(row).not.toContain("LiveMark");
    expect(row).not.toContain('"asset":"LaunchFace');
  });

  it("has no picker under the face: no card of bots, no line for each, only Xobe's own face", async () => {
    const { modeHead } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const head = modeHead(ctxOf(bf), "talk");
    expect(head.children).toHaveLength(1);
    expect(walk(head).filter((n) => n.type === "Image" && (n.style as Record<string, number> | undefined)?.width === 32)).toEqual([]);
    expect(labelsOf(head)).toEqual(["Xobe"]);
  });

  it("a phone in people's hands (LaunchFace, no BotFaces): the same centred head from the server alone, the other colours sent by address", async () => {
    const { modeHead, botFace, faceUrl } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const released = (c: string) => c !== "BotFaces" && c !== "TurnFace" && c !== "TurnHead";
    const head = modeHead(ctxOf(released), "talk");
    expect(head.children![0]!.children).toHaveLength(3);
    const sources = walk(head).filter((n) => n.type === "Image").map((n) => n.props?.source);
    // Xobe's red face is the bundled one (the launch lands on it); every other colour comes from the server.
    expect(sources).toEqual([{ asset: "LaunchFace" }]);
    expect(faceUrl("face-clay")).toMatch(/^https:\/\/.+\/faces\/face-clay\.png\?v=\d+$/);
    expect(botFace(ctxOf(released), "plan", 22).props?.source).toEqual({ url: faceUrl("face-clay") });
    expect(botFace(ctxOf(released), "tailzu", 22).props?.source).toEqual({ asset: "LaunchFace" });
    expect(JSON.stringify(head.children![0])).not.toContain("Switch to another bot");
    expect(lintTree(head)).toEqual([]);
    // The window keeps the name plate, whatever it says.
    expect(JSON.stringify(modeHead(ctxOf(released, "desktop"), "talk"))).toContain('"accessibilityLabel":"Xobe"');
  });

  it("the balloon at the head's right edge opens the card of chats, on Talk only: each chat carries on, Start new starts one", async () => {
    const { modeHead, SESSIONS_OPEN } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const all = () => true;
    const list = [
      { id: "s2", title: "Plan three days in Goa", startedAt: 5, touchedAt: 9 },
      { id: "s0", title: "", startedAt: 3, touchedAt: 3 },
      { id: "s1", title: "Why is login slow", startedAt: 1, touchedAt: 2 },
    ];
    // Without the chats (any other screen) there is no balloon.
    expect(labelsOf(modeHead(ctxOf(all), "talk"))).not.toContain("Your chats");
    expect(labelsOf(modeHead(ctxOf(all), "talk"))).not.toContain("Make a bot");
    for (const ctx of [ctxOf(all), ctxOf(bf), ctxOf(released3), ctxOf(all, "desktop")]) {
      const head = modeHead(ctx, { mode: "talk", sessions: { list, current: "s2" } });
      const json = JSON.stringify(head);
      expect(labelsOf(head)).toContain("Your chats");
      // And beside it, on Talk only, Make a bot: straight to the make screen.
      expect(labelsOf(head)).toContain("Make a bot");
      expect(json).toContain('"screenId":"bots.make"');
      expect(json).toContain(`"path":"${SESSIONS_OPEN}"`);
      // The one on screen is ticked and only closes the card; another is carried on; an unnamed (empty) one is not listed.
      expect(labelsOf(head)).toEqual(expect.arrayContaining(["Plan three days in Goa, open now", "Open Why is login slow"]));
      expect(json).toContain("/v1/botsapp/bots/session/s1/here");
      expect(json).not.toContain("/session/s0/here");
      expect(json).toContain("/v1/botsapp/bots/sessions/talk");
      expect(json).toContain("Start new");
      expect(lintTree(head)).toEqual([]);
    }
    // With the face in the middle, Make a bot on the left, as wide as the balloon, keeps the face at the screen's middle.
    const row = modeHead(ctxOf(bf), { mode: "talk", sessions: { list, current: "s2" } }).children![0]!;
    expect(row.children!.length).toBe(5);
    expect(labelsOf(row.children![0]!)).toContain("Make a bot");
    // On an empty chat, Start new is that chat: it makes no other.
    const empty = JSON.stringify(modeHead(ctxOf(all), { mode: "talk", sessions: { list, current: "s0" } }));
    expect(empty).not.toContain("/v1/botsapp/bots/sessions/talk");
  });

  it("with the gesture and motion blocks, the head turns in 3D from the server: a still box takes a drag (no tap: nothing to pick), the drag picks the rendered angle, and it springs home", async () => {
    const { modeHead, botFace, turnSheetUrl, sampleKeys, along, SPIN, TURN_SHEET } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const { motionFaults } = await import("./support/lint.js");
    const released = (c: string) => c !== "BotFaces" && c !== "TurnFace" && c !== "TurnHead";
    const ctx = { client: "phone", can: { has: released }, blocks: new Set(["gesture", "motion", "expr"]), live: { bots: BOTS, now: 0 }, user: { id: U } } as never;
    const head = modeHead(ctx, "talk");
    type N = Record<string, any>;
    const turner = walk(head).find((n) => Array.isArray((n as N).gestures)) as N;
    expect(turner.gestures.map((g: N) => g.kind)).toEqual(["drag"]);
    expect(turner.gestures[0]).toMatchObject({ into: "faceHead", axis: "both", snap: [0], springK: SPIN.k, springDamp: SPIN.damp, projectMs: 0 });
    expect(turner.props.accessibilityLabel).toBe("Xobe");
    // The box that takes the finger never moves; the slot round it takes no press.
    expect(turner.motion).toBeUndefined();
    expect(walk(head).find((n) => (n.children ?? []).includes(turner as never))!.on).toBeUndefined();
    const F = turner.style.width as number;
    const [anyAngle, frontTipped, rest] = turner.children as N[];
    // At rest: the art itself, the bundled face the launch lands on.
    expect(rest.children[0].props.source).toEqual({ asset: "LaunchFace" });
    // Off rest: the head's sheet, Xobe's red.
    const sheetOf = (n: N) => walk(n as never).find((m) => m.type === "Image")!.props!.source;
    expect(sheetOf(anyAngle)).toEqual({ url: turnSheetUrl("LaunchFace") });
    expect(sheetOf(frontTipped)).toEqual({ url: turnSheetUrl("LaunchFace") });
    expect(turnSheetUrl("LaunchFace")).toMatch(/\/faces\/turn\/red\.webp\?v=\d+$/);
    // A step track read as the phone reads it: the last key at or before the drag.
    // A track read as the phone reads it (app motionCore sampleKeys), looped round when it says so.
    const at = (t: { k: Array<[number, number, string?]>; loop?: boolean }, v: number) => sampleKeys(t.k, v, t.loop === true);
    const tracks = (n: N): Array<{ by: string; k: Array<[number, number, string?]> }> => walk(n as never).flatMap((m) => Object.values(((m as N).motion?.drive ?? {}) as Record<string, any>));
    for (const t of [...tracks(anyAngle), ...tracks(frontTipped), ...tracks(rest)]) {
      expect(t.k.length).toBeLessThanOrEqual(64);
      for (let i = 1; i < t.k.length; i++) expect(t.k[i]![0]).toBeGreaterThan(t.k[i - 1]![0]);
      expect(["ui.faceHead.x", "ui.faceHead.y"]).toContain(t.by);
    }
    // Exactly one picture shows, whatever the drag: the art at rest, the front tipped, or any other angle.
    const opacityAt = (n: N, x: number, y: number) => walk(n as never).reduce((o, m) => {
      const d = ((m as N).motion?.drive ?? {}) as Record<string, any>;
      return d.opacity ? o * at(d.opacity, d.opacity.by.endsWith(".x") ? x : y) : o;
    }, 1);
    for (const [x, y] of [[0, 0], [2, 3], [30, 0], [-80, 20], [0, 40], [3, -60], [170, -170]]) {
      expect(opacityAt(anyAngle, x!, y!) + opacityAt(frontTipped, x!, y!) + opacityAt(rest, x!, y!), `${x},${y}`).toBe(1);
    }
    expect(opacityAt(rest, 0, 0)).toBe(1);
    // The drag picks the angle: a quarter turn right is the 9th column; half round (180) is the second half's first; tipped down a row below level.
    const img = walk(anyAngle as never).find((m) => m.type === "Image") as N, band = (anyAngle.children as N[])[0]!;
    const quarter = (90 / 180) * SPIN.perHalf;
    expect(at(img.motion.drive.translateX, quarter)).toBe(-9 * F);
    expect(Math.abs(at(band.motion.drive.translateY, quarter))).toBeCloseTo(0, 9);
    expect(Math.abs(at(img.motion.drive.translateX, SPIN.perHalf))).toBeCloseTo(0, 9);
    expect(at(band.motion.drive.translateY, SPIN.perHalf)).toBe(-TURN_SHEET.pitches * F);
    expect(at(img.motion.drive.translateY, 0)).toBe(-3 * F);
    expect(at(img.motion.drive.translateY, 30)).toBe(-4 * F);
    expect(Math.abs(at(img.motion.drive.translateY, -200))).toBeCloseTo(0, 9);
    // Turning left counts down round the turn: a step left is the last column of the second half.
    expect(at(img.motion.drive.translateX, -8)).toBe(-17 * F);
    expect(at(band.motion.drive.translateY, -8)).toBe(-TURN_SHEET.pitches * F);
    expect(lintTree(head, { needs: ["gesture", "motion"] })).toEqual([]);
    // Every drive is one the phone plays: keys at 0 and after, looped round so the drag's left half reads as it was meant to.
    for (const t of [...tracks(anyAngle), ...tracks(frontTipped), ...tracks(rest)]) {
      expect(t.k[0]![0]).toBeGreaterThanOrEqual(0);
      if (t.k.length > 1) expect((t as { loop?: boolean }).loop).toBe(true);
    }
    const made: Array<[number, number, string?]> = [[-170, 4], [-90, -2, "step"], [-12, 7, "inout"], [0, 1, "inout"], [33, -5], [120, 9, "step"]];
    const looped = along("ui.a.x", made);
    for (let v = -195; v <= 195; v += 0.5) expect(sampleKeys(looped.k, v, true), `${v}`).toBeCloseTo(sampleKeys(made, v), 9);
    expect(motionFaults({ drive: { opacity: looped } })).toEqual([]);
    expect(motionFaults({ drive: { opacity: { by: "ui.a.x", k: made } } })[0]).toMatch(/at -170, and a key is at 0 or after/);
    // With no motion played at all (motion off, safe mode, or past the app's count), the art alone: every other picture waits
    // off to the left, and the motion brings it back whatever the drag.
    const lefts = (n: N, off = 0, out: Array<[N, number]> = []): Array<[N, number]> => {
      const here = off + (n.style?.position === "absolute" ? Number(n.style?.left ?? 0) : 0);
      if (n.type === "Image") out.push([n, here]);
      for (const c of (n.children ?? []) as N[]) lefts(c, here, out);
      return out;
    };
    const drawn = lefts(turner).filter(([, l]) => l > -1000).map(([n]) => n.props.source);
    expect(drawn).toEqual([{ asset: "LaunchFace" }]);
    for (const layer of [anyAngle, frontTipped, (turner.children as N[])[3]!]) {
      expect(layer.style.left).toBe(-10000);
      expect(at(layer.motion.drive.translateX, 0) + at(layer.motion.drive.translateX, -120) + at(layer.motion.drive.translateX, 120)).toBe(30000);
    }
    // The box that takes the finger is in the flow and sized, in a row of the face's place that stretches it: a gesture's own
    // wrapper has no size, so round an absolutely placed box it would have none to touch.
    const place = walk(head).find((n) => (n.children ?? []).includes(turner as never)) as N;
    expect(turner.style.position).toBeUndefined();
    expect(turner.style.height).toBe(F);
    expect(place.style).toMatchObject({ position: "absolute", flexDirection: "row", width: F, height: F });
    // The big face on an empty chat turns too, on a value of its own, so the two never turn together.
    const big = (botFace(ctx, "plan", 64, { turn: true }) as N).children[0] as N;
    expect(big.gestures.map((g: N) => g.kind)).toEqual(["drag"]);
    expect(big.gestures[0].into).toBe("face64");
  });

  it("the antennas are alive at every angle: their own 3D sheets, bent about their feet by a spring that trails the turn, wakes once the launch has landed, and twitches now and then", async () => {
    const { modeHead, ANTENNA, ring, swingAlong, footAt, turnSheetUrl, sampleKeys, SPIN } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const { existsSync } = await import("node:fs");
    const released = (c: string) => c !== "BotFaces" && c !== "TurnFace" && c !== "TurnHead";
    const ctx = { client: "phone", can: { has: released }, blocks: new Set(["gesture", "motion", "expr"]), live: { bots: BOTS, now: 0 }, user: { id: U } } as never;
    type N = Record<string, any>;
    const turner = walk(modeHead(ctx, "talk")).find((n) => Array.isArray((n as N).gestures)) as N;
    const F = turner.style.width as number;
    const [, , rest, lively] = turner.children as N[];
    // The picture the launch lands on stays as it is; the antennas are a layer of their own over every angle.
    expect(rest!.children[0].props.source).toEqual({ asset: "LaunchFace" });
    expect(lively!.motion.enter.opacity.k).toEqual([[0, 0], [ANTENNA.live, 1, "step"]]);
    const [cut, left, right] = lively!.children as N[];
    const sheet = (n: N) => walk(n as never).find((m) => m.type === "Image")!.props!.source;
    expect(sheet(cut!)).toEqual({ url: turnSheetUrl(".cut") });
    for (const f of ["cut", "antenna-l", "antenna-r"]) expect(existsSync(`faces/turn/${f}.webp`), f).toBe(true);
    // A track read as the phone reads it (app motionCore sampleKeys), looped round when it says so.
    const at = (t: { k: Array<[number, number, string?]>; loop?: boolean }, v: number) => sampleKeys(t.k, v, t.loop === true);
    const quarter = (90 / 180) * SPIN.perHalf, tipDown = 45;
    for (const [side, n] of [["L", left], ["R", right]] as const) {
      const a = ANTENNA[side];
      expect(sheet(n!)).toEqual({ url: turnSheetUrl(`.antenna-${side.toLowerCase()}`) });
      // A square centred on the foot; turned, it follows the foot, and the window inside goes back by as much, so the antenna
      // stays where the head has it and only bends.
      expect(n!.style.left + n!.style.width / 2).toBeCloseTo(a.x * F, 1);
      const bend = n!.children[0] as N, tip = bend.children[0] as N, win = tip.children[0] as N;
      // The two that turn are in the flow and the square's size, so the phone turns them about their middle: the foot.
      for (const t of [bend, tip]) expect(t.style).toEqual({ width: n!.style.width, height: n!.style.width });
      for (const [x, y] of [[0, 0], [quarter, 0], [-quarter, tipDown], [SPIN.perHalf, -tipDown]]) {
        expect(at(n!.motion.drive.translateX, x!) + at(win.motion.drive.translateX, x!)).toBeCloseTo(0, 5);
        expect(at(n!.motion.drive.translateY, y!) + at(win.motion.drive.translateY, y!)).toBeCloseTo(0, 5);
      }
      expect(at(n!.motion.drive.translateX, quarter)).toBeCloseTo((footAt(a, 90, 0).x - a.x) * F, 1);
      // Every track: within the device's limits, in order.
      for (const m of walk(n as never) as N[]) for (const sec of ["enter", "loop", "drive"]) for (const t of Object.values((m.motion?.[sec] ?? {}) as Record<string, any>)) {
        expect(t.k.length).toBeLessThanOrEqual(64);
        for (let i = 1; i < t.k.length; i++) expect(t.k[i][0]).toBeGreaterThanOrEqual(t.k[i - 1][0]);
      }
      // The turn: still at rest; turning right it trails left first (a turn the other way, the other way), then swings past
      // and rings down as the turn goes on.
      const swing = bend.motion.drive.rotate;
      expect(swing.by).toBe("ui.faceHead.x");
      const peaks = (swing.k as Array<[number, number, string?]>).filter((f) => f[0] > 0 && f[0] < SPIN.reach + SPIN.rubber).map((f) => f[1]);
      expect(at(swing, 0)).toBe(0);
      // and the other way, the mirror of it
      for (const v of [8, 40, 97, 150]) expect(at(swing, -v)).toBeCloseTo(-at(swing, v), 9);
      expect(peaks[0]).toBeLessThan(-a.turn * 0.7);
      expect(peaks[1]).toBeGreaterThan(0);
      for (let i = 1; i < peaks.length; i++) expect(Math.abs(peaks[i]!)).toBeLessThan(Math.abs(peaks[i - 1]!));
      expect(swingAlong(a, a.turn, 100).filter((f) => f[0] < 0 && f[0] > -100).pop()![1]).toBeGreaterThan(0);
      // Tipped down they splay apart first: the left turns left, the right right.
      expect(tip.motion.drive.rotate.by).toBe("ui.faceHead.y");
      const firstTip = (tip.motion.drive.rotate.k as Array<[number, number]>).find((f) => f[0] > 0)![1];
      expect(Math.sign(firstTip)).toBe(side === "L" ? -1 : 1);
      // Waking: still until `live`, then a ring that dies away.
      const enter = bend.motion.enter.rotate.k as Array<[number, number, string?]>;
      expect(enter.slice(0, 2)).toEqual([[0, 0], [ANTENNA.live, 0]]);
      const swings = enter.slice(2, -1).map((f) => Math.abs(f[1]));
      for (let i = 1; i < swings.length; i++) expect(swings[i]).toBeLessThan(swings[i - 1]!);
      // Idle: round without a jump, and near rest when they come on.
      const loop = bend.motion.loop.rotate;
      expect(loop.loop).toBe(true);
      expect(loop.k[0][1]).toBe(loop.k[loop.k.length - 1][1]);
      const lin = (k: Array<[number, number, string?]>, t: number) => {
        for (let i = 1; i < k.length; i++) if (k[i]![0] >= t) return k[i - 1]![1] + (k[i]![1] - k[i - 1]![1]) * (t - k[i - 1]![0]) / (k[i]![0] - k[i - 1]![0]);
        return k[k.length - 1]![1];
      };
      expect(Math.abs(lin(loop.k, ANTENNA.live % a.period))).toBeLessThan(0.5);
    }
    // ring is a damped spring: a push of 5 degrees peaks near 5 (a little under, for the damping), sooner the stiffer it is.
    const stiff = ring({ hz: 2, zeta: 0.1 }, [[0, 5]], 0, 4), soft = ring({ hz: 1, zeta: 0.1 }, [[0, 5]], 0, 4);
    expect(stiff[1]![1]).toBeGreaterThan(4); expect(stiff[1]![1]).toBeLessThan(5);
    expect(stiff[1]![0]).toBeLessThan(soft[1]![0]);
    // Two faces on one screen (the head and an empty chat's big face) stay inside a screen's 64 moving nodes.
    expect(2 * walk(turner as never).filter((m) => (m as N).motion).length).toBeLessThanOrEqual(56);
  });

  it("the Talk screen that sends the turn states the blocks it needs; the launch still finds Xobe's bundled face in it", async () => {
    const released = (c: string) => c !== "BotFaces" && c !== "TurnFace" && c !== "TurnHead";
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: released } as unknown as Set<string>, blocks: new Set(["gesture", "motion", "expr"]), desk: { pages: false, notes: true },
    }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
    expect(s.needs).toEqual(expect.arrayContaining(["gesture", "motion"]));
    expect(walk(s.root!).some((n) => n.type === "Image" && (n.props?.source as { asset?: string } | undefined)?.asset === "LaunchFace")).toBe(true);
    expect(lintTree(s.root!, { needs: s.needs })).toEqual([]);
    expect(walk(s.root!).filter((n) => (n as Record<string, unknown>).motion).length).toBeLessThanOrEqual(64);
    // Without the blocks, the same face, still, and nothing stated.
    const still = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: released } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
    expect(still.needs).toBeUndefined();
    expect(JSON.stringify(still)).not.toContain('"gestures"');
  });

  it("a build that draws TurnHead: the face turns as one component on any page, the plain one too, with the face at rest inside", async () => {
    const { modeHead, turnSheetUrl, TURN_SHEET, SPIN } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const head = modeHead(ctxOf((c) => c !== "TurnFace"), "talk");
    const turn = walk(head).filter((n) => n.type === "TurnHead");
    expect(turn).toHaveLength(1);
    const t = turn[0]!;
    expect(t.props).toMatchObject({ sheet: turnSheetUrl("LaunchFace"), cols: TURN_SHEET.cols, yaws: TURN_SHEET.yaws, pitches: TURN_SHEET.pitches, ...SPIN, accessibilityLabel: "Xobe" });
    // The face at rest is its child, in the box's own place; the still face is what a build without it draws.
    expect((t.children![0]!.props?.source as { asset?: string }).asset).toBe("LaunchFace");
    expect(t.children![0]!.style).toMatchObject({ position: "absolute", left: 0, top: 0 });
    expect(t.fallback?.type).toBe("Image");
    expect(JSON.stringify(head)).not.toContain('"gestures"');
    expect(lintTree(head)).toEqual([]);
    // On the whole Talk page, with no blocks at all (a page too big for them): still turning.
    const plain = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: (c: string) => c !== "TurnFace" } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: TALK_API as Record<string, unknown> }));
    expect(plain.needs).toBeUndefined();
    expect(walk(plain.root!).some((n) => n.type === "TurnHead")).toBe(true);
  });

  it("a build that draws TurnFace: the head's face turns, takes no tap, has the back of the head, and the plain picture as its fallback", async () => {
    const { modeHead, botFace } = await import("../src/experience/bots/screens/shell/modeHead.js");
    const all = (c: string) => c !== "TurnHead";
    const head = modeHead(ctxOf(all), "talk");
    const turn = walk(head).filter((n) => n.type === "TurnFace");
    expect(turn).toHaveLength(1);
    const face = turn[0]!;
    expect(face.props).toMatchObject({ source: { asset: "LaunchFace" }, back: { asset: "LaunchHead" }, contentFit: "contain", accessibilityLabel: "Xobe" });
    expect(face.on).toBeUndefined();
    expect(face.fallback?.type).toBe("Image");
    expect(face.style).toEqual(face.fallback?.style);
    // The box round it only holds its place: nothing on the head is a press.
    const slot = walk(head).find((n) => (n.children ?? []).includes(face))!;
    expect(slot.on).toBeUndefined();
    expect(lintTree(head)).toEqual([]);
    // The window and a build without TurnFace get the plain picture.
    expect(JSON.stringify(modeHead(ctxOf(bf), "talk"))).not.toContain("TurnFace");
    expect(botFace(ctxOf(all, "desktop"), "plan", 64, { turn: true }).type).toBe("Image");
    expect(botFace(ctxOf(all), "plan", 64, { turn: true })).toMatchObject({ type: "TurnFace", props: { source: { asset: "LaunchFace.clay" } } });
    expect(botFace(ctxOf(all), "plan", 22).type).toBe("Image");
  });

  const chat = (can: (c: string) => boolean, api: Record<string, unknown>, params: Record<string, string> = {}, client: "phone" | "desktop" = "phone") =>
    buildBotsScreen({
      screenId: SCREENS.talk, client, params, tzOffsetMinutes: IST, user: { id: U, name: "Aanya" },
      can: { has: can } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
    }, fakeDeps({ api }));
  const TURNS = { session: null, people: [], commands: [], turns: [
    { id: "t1", role: "me", text: "plan my day", at: Date.UTC(2026, 9, 28, 13), opens: [], approvals: [], paise: 0, forName: "Mom" },
    { id: "t2", role: "bot", text: "Here is a plan.", at: Date.UTC(2026, 9, 28, 13, 1), opens: [], approvals: [], paise: 0, by: { slug: "plan", name: "Nudj", color: "#A9573A" } },
  ] };

  it("under each answer: the answering bot's face (22) and the time, no name; the name only in the label", async () => {
    const api = { "GET /v1/botsapp/talk?limit=40&window=1": TURNS };
    const s = await chat(bf, api);
    // The answer on its way (the moment at the thread's end) has the thread's line too: the face of the bot of this chat.
    const moment = new Set(walk(s.root!).filter((n) => JSON.stringify(n.visibleIf ?? "").includes("reply.text")).flatMap((n) => walk(n)));
    const at22 = (n: Node) => n.type === "Image" && (n.style as Record<string, number> | undefined)?.width === 22;
    expect([...moment].filter(at22).map((n) => (n.props?.source as { asset: string }).asset)).toEqual(["LaunchFace"]);
    const faces = walk(s.root!).filter((n) => at22(n) && !moment.has(n));
    expect(faces.map((n) => (n.props?.source as { asset: string }).asset)).toEqual(["LaunchFace.clay"]);
    const line = walk(s.root!).find((n) => (n.children ?? []).includes(faces[0]!))!;
    expect(line.children).toHaveLength(2);
    expect(String(line.props?.accessibilityLabel)).toMatch(/^Nudj, /);
    const texts = walk(s.root!).filter((n) => n.type === "Text").map((n) => String(n.props?.text ?? n.props?.value ?? ""));
    expect(texts).not.toContain("Nudj");
    // "for <person>" is a person's name, kept.
    expect(JSON.stringify(s)).toContain("for Mom");
    // A phone without LaunchFace, and the window: the name stays.
    const before = JSON.stringify(await chat((c) => c !== "LaunchFace", api));
    expect(before).toContain('"Nudj"');
    expect(before).not.toContain("LaunchFace.clay");
    expect(JSON.stringify(await chat(bf, api, {}, "desktop"))).toContain('"Nudj"');
    expect(lintTree(s.root!)).toEqual([]);
  });
});
