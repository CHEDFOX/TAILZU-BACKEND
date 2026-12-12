/**
 * ONE CHAT EACH (docs/talk-door.md): every bot keeps one chat throughout, talked to on Talk with the bot chosen on the switcher.
 *
 *   the door with `in` (routes/bots/botsTalk.ts): a message goes to the chosen bot's OWN chat route — the one its page uses, so
 *     its history, its tools and its budget — and is kept in that chat, never in Xobe's
 *   "@" rides along: the bot is told who it is for, and the person's turn keeps their own words and the name
 *   "/" naming ANOTHER bot from a bot's chat: that bot answers through the front door, in THIS chat
 *   an `in` that is not theirs is refused, never quietly put in Xobe's chat
 *   the read is the whole chat, every session of it; the screen draws a dotted line where each began (parts.ts threadBreak)
 *   the screen on a bot: its name, its chat, its empty state, and a box that sends to it with "/" and "@"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return {
    ...real,
    resolveUser: async (h: string | undefined) => {
      const id = h?.replace(/^Bearer\s+/i, "").trim();
      return id && !id.startsWith("tzb_") ? { id, email: "aanya.sharma@example.in" } : null;
    },
  };
});

const { registerBotRoutes } = await import("../src/routes/bots/bots.js");
const { registerBotsBotsRoutes, AREA } = await import("../src/routes/bots/botsBots.js");
const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
const { registerTalkRoutes, TALK_SLUG } = await import("../src/routes/bots/botsTalk.js");
const { botsAreaParts, resetAreaTablesForTests } = await import("../src/botsBots/index.js");
const { forLine } = await import("../src/botsBots/talkWords.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, FIXED_NOW } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree } = await import("../src/experience/bots/lint.js");
const { ALICE, rig } = await import("./bots-rig.js");
const { fakeReader } = await import("./bots-bots-data.js");

const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
const who = { authorization: `Bearer ${ALICE}` };

async function served() {
  resetAreaTablesForTests();
  // What the model was asked, each time: the chosen bot's own chat asks it, with that bot's history.
  const said: string[] = [];
  const r = await rig((sent) => { said.push(sent.user); return "Booked for Friday."; });
  const app = Fastify();
  // The front door, stubbed (front-*.test.ts tests it): reached only where "/" named another bot.
  const asked: Array<Record<string, unknown>> = [];
  app.post("/v1/ask", async (req, reply) => {
    asked.push(req.body as Record<string, unknown>);
    return reply.send({ result: { text: "Two trains at 7.", paise: 4 }, bot: { slug: "travel", name: "Nomaz", colour: "sea", builtin: true }, answer: { opens: [], approvals: [] } });
  });
  const parts = botsAreaParts({ bots: r.bots, connectors: null, reader: fakeReader(), now: () => (r.now.t += 1000) });
  // THE BOTS' OWN ROUTES, REAL, on an app of their own: they register Talk's door too (with the spaces' people), and Talk is
  // registered here with a person to "@". Talk's own call to a bot's chat is handed to the real route, with its headers.
  const inner = Fastify();
  registerBotRoutes(inner, { rateLimit: RL, bots: r.bots });
  registerBotsBotsRoutes(inner, { rateLimit: RL, ...NONE, bots: r.bots }, { parts });
  await inner.ready();
  app.post("/v1/botsapp/bots/chat/:slug", async (req, reply) => {
    const h = { authorization: String(req.headers.authorization ?? ""), "content-type": "application/json" };
    const out = await inner.inject({ method: "POST", url: req.url, headers: h, payload: req.body as Record<string, unknown> });
    return reply.code(out.statusCode).send(out.json());
  });
  registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots: r.bots } as never, { events: new MemoryEventStore() });
  const threads = { contacts: async () => ({ people: [{ userId: "u-mom", name: "Mom", spaces: ["s1"], bot: null }] }) } as never;
  registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots: r.bots }, { chat: parts.chat, sessions: parts.sessions, threads });
  await app.ready();
  return {
    app, said, asked, clock: r.now, sessions: parts.sessions,
    say: (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: who, payload }),
    read: (inSlug = "") => app.inject({ method: "GET", headers: who, url: `/v1/botsapp/talk?limit=40${inSlug ? `&in=${inSlug}` : ""}` }),
    page: (slug: string) => inner.inject({ method: "GET", headers: who, url: `${AREA}/chat/${slug}?limit=30` }),
  };
}

const texts = (turns: unknown) => (turns as Array<{ text: string }>).map((t) => t.text);

describe("a bot's own chat, on Talk", () => {
  beforeEach(() => resetAreaTablesForTests());

  it("a message goes to the chosen bot's OWN chat and is kept there — the chat its page reads — never in Xobe's", async () => {
    const t = await served();
    const r = await t.say({ message: "move the dentist to Friday", in: "plan" });
    expect(r.statusCode).toBe(200);
    expect(r.json().shell.bot).toMatchObject({ slug: "plan", name: "Nudj" });
    // Its own pipeline asked the model; the front door was never asked.
    expect(t.said.some((u) => u.includes("move the dentist to Friday"))).toBe(true);
    expect(t.asked).toHaveLength(0);
    const plan = (await t.read("plan")).json();
    expect(plan.in).toEqual({ slug: "plan", name: "Nudj" });
    expect(texts(plan.turns)).toEqual(["move the dentist to Friday", "Booked for Friday."]);
    // The same chat its own page reads: one chat with each bot, wherever it is opened.
    expect(texts((await t.page("plan")).json().turns)).toEqual(texts(plan.turns));
    // Xobe's chat is untouched.
    expect((await t.read()).json().turns).toEqual([]);
  });

  it('"@" rides along: the bot is told who it is for, and the person\'s turn keeps their own words and the name', async () => {
    const t = await served();
    await t.say({ message: "remind her about the advance", to: "u-mom", in: "plan" });
    expect(t.said.some((u) => u.includes(forLine("Mom")))).toBe(true);
    const [mine] = (await t.read("plan")).json().turns;
    expect(mine).toMatchObject({ role: "me", text: "remind her about the advance", forName: "Mom" });
  });

  it('"/" naming ANOTHER bot from a bot\'s chat: that bot answers, through the front door, in THIS chat', async () => {
    const t = await served();
    await t.say({ message: "/travel trains to Pune on Saturday", in: "plan" });
    expect(t.asked[0]).toMatchObject({ bot: "travel", message: "trains to Pune on Saturday" });
    const turns = (await t.read("plan")).json().turns as Array<{ text: string; by?: { slug: string } }>;
    expect(texts(turns)).toEqual(["/travel trains to Pune on Saturday", "Two trains at 7."]);
    expect(turns[1]!.by).toMatchObject({ slug: "travel" });
    expect((await t.read()).json().turns).toEqual([]);
  });

  it("an `in` that is not theirs is refused, never quietly put in Xobe's chat — and a read of one is Xobe's", async () => {
    const t = await served();
    expect((await t.say({ message: "hi", in: "someone-elses-bot" })).statusCode).toBe(404);
    // Xode is not a chat here either: it keeps its own page.
    expect((await t.say({ message: "hi", in: "code" })).statusCode).toBe(404);
    expect((await t.read()).json().turns).toEqual([]);
    expect(t.asked).toHaveLength(0);
    expect((await t.read("someone-elses-bot")).json().in).toBeNull();
    // Talk itself is Xobe's.
    expect((await t.say({ message: "hi", in: TALK_SLUG })).statusCode).toBe(200);
  });

  it("reads the whole chat, every session of it, in order", async () => {
    const t = await served();
    await t.say({ message: "plan my week", in: "plan" });
    // A second session, as an older build's "+" made them; and a long silence before the next words.
    await t.sessions.open(ALICE, "plan");
    t.clock.t += 7 * 3_600_000;
    await t.say({ message: "and next week?", in: "plan" });
    const turns = (await t.read("plan")).json().turns as Array<{ text: string; session: string }>;
    expect(texts(turns)).toEqual(["plan my week", "Booked for Friday.", "and next week?", "Booked for Friday."]);
    expect(new Set(turns.map((x) => x.session)).size).toBe(2);
  });
});

describe("the Talk screen on a bot", () => {
  const HOUR = 3_600_000;
  const turn = (id: string, role: "me" | "bot", text: string, at: number, session: string) =>
    ({ id, role, text, at, session, opens: [], approvals: [], paise: 0 });
  const CHAT = {
    turns: [
      turn("a1", "me", "plan my week", FIXED_NOW - 30 * HOUR, "s1"),
      turn("a2", "bot", "Three things on Monday.", FIXED_NOW - 30 * HOUR + 1, "s1"),
      turn("b1", "me", "and Friday?", FIXED_NOW - 2 * HOUR, "s2"),
      turn("b2", "bot", "Dentist at 10.", FIXED_NOW - 2 * HOUR + 1, "s2"),
    ],
    session: null, people: [], commands: [], in: { slug: "plan", name: "Nudj" },
  };
  const build = (api: Record<string, unknown>, client: "phone" | "desktop" = "phone") => buildBotsScreen({
    screenId: SCREENS.talk, client, params: { in: "plan" }, tzOffsetMinutes: IST, user: { id: ALICE, name: "Aanya" },
    can: { has: (c: string) => c !== "LaunchFace" } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
  }, fakeDeps({ api }));

  it("is the bot's own chat: its name, its turns, a dotted line where each session began, and a box that sends to it", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const s = await build({ "GET /v1/botsapp/talk?limit=40&in=plan": CHAT }, client);
      expect(lintTree(s.root!), client).toEqual([]);
      const json = JSON.stringify(s);
      expect(s.title).toBe("Nudj");
      expect(json).toContain("Talking to Nudj. Switch to another bot");
      expect(json).toContain("Dentist at 10.");
      // The line where the second session began: dotted, with when.
      expect(json).toContain('"dash":"1 7"');
      expect(json).toMatch(/Today, \d{1,2}:\d{2} (am|pm)/);
      // The box sends to this bot, through the door, with "/" and "@" as on Xobe.
      expect(json).toContain('"in":"plan"');
      expect(json).toContain("Message Nudj…");
      // A word half-typed to this bot waits in this bot's box, not in Xobe's (the field's `life` is the bot's).
      expect(json).toContain('"talk.compose.plan"');
    }
  });

  it('"/" there names ANOTHER bot: the chosen one is not in its own list', async () => {
    const s = JSON.stringify(await build({ "GET /v1/botsapp/talk?limit=40&in=plan": CHAT }));
    const field = s.match(/"type":"MentionField".*?"bots":(\[.*?\])/);
    expect(field).not.toBeNull();
    expect(field![1]).not.toContain('"slug":"plan"');
    expect(field![1]).toContain('"slug":"travel"');
  });

  it("empty, it says what the bot is for and offers things to say to it — never Xobe's welcome", async () => {
    const s = JSON.stringify(await build({ "GET /v1/botsapp/talk?limit=40&in=plan": { ...CHAT, turns: [] } }));
    expect(s).toContain("names another bot, to answer here");
    expect(s).toContain("Plan my week");
    expect(s).not.toContain("Whichever bot it belongs to answers here");
  });
});
