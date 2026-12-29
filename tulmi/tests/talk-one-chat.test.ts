/**
 * XOBE IS THE ONE DOOR (docs/talk-door.md section 4): no bot is picked to talk to on Talk. Every message is Xobe's, routed by
 * the door to the bot whose workflow it is, and kept in Xobe's one thread. "/" and "@" stay.
 *
 *   the door (routes/bots/botsTalk.ts): a message that still says `in` (an old screen, an old link) is Xobe's like any other:
 *     through the front door, kept in Xobe's thread, never in that bot's own chat, and never refused
 *   "@" rides along: the bot is told who it is for, and the person's turn keeps their own words and the name
 *   "/" still names a bot: that bot answers through the front door, in Xobe's thread
 *   the read is the whole chat, every session of it, and `in` is always null
 *   the screen opened with `in`: Xobe, its thread, its box, and "/" offering every bot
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
const { botsAreaParts } = await import("../src/botsBots/index.js");
const { resetAreaTablesForTests } = await import("../src/botsBots/rows.js");
const { forLine } = await import("../src/botsBots/talkWords.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, FIXED_NOW } = await import("./support/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree } = await import("./support/lint.js");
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

describe("no bot's own chat on Talk: every message is Xobe's", () => {
  beforeEach(() => resetAreaTablesForTests());

  it("a message that still says `in` is routed by the door and kept in Xobe's thread — never in that bot's own chat", async () => {
    const t = await served();
    const r = await t.say({ message: "move the dentist to Friday", in: "plan" });
    expect(r.statusCode).toBe(200);
    // The front door was asked, to pick: nobody was chosen for it.
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatchObject({ bot: "any", message: "move the dentist to Friday" });
    const xobe = (await t.read()).json();
    expect(xobe.in).toBeNull();
    expect(texts(xobe.turns)).toEqual(["move the dentist to Friday", "Two trains at 7."]);
    // The bot's own chat, which its page reads, is untouched.
    expect((await t.page("plan")).json().turns).toEqual([]);
  });

  it('"@" rides along: the bot is told who it is for, and the person\'s turn keeps their own words and the name', async () => {
    const t = await served();
    await t.say({ message: "remind her about the advance", to: "u-mom" });
    expect(String(t.asked[0]!.message)).toContain(forLine("Mom"));
    const [mine] = (await t.read()).json().turns;
    expect(mine).toMatchObject({ role: "me", text: "remind her about the advance", forName: "Mom" });
  });

  it('"/" still names a bot: that bot answers, through the front door, in Xobe\'s thread', async () => {
    const t = await served();
    await t.say({ message: "/travel trains to Pune on Saturday" });
    expect(t.asked[0]).toMatchObject({ bot: "travel", message: "trains to Pune on Saturday" });
    const turns = (await t.read()).json().turns as Array<{ text: string; by?: { slug: string } }>;
    expect(texts(turns)).toEqual(["/travel trains to Pune on Saturday", "Two trains at 7."]);
    expect(turns[1]!.by).toMatchObject({ slug: "travel" });
    expect((await t.page("travel")).json().turns).toEqual([]);
  });

  it("an `in` that is not theirs, or Xode, is never refused: it is Xobe's too, and a read with one is Xobe's", async () => {
    const t = await served();
    for (const inSlug of ["someone-elses-bot", "code", TALK_SLUG]) expect((await t.say({ message: "hi", in: inSlug })).statusCode, inSlug).toBe(200);
    expect(t.asked.map((a) => a.bot)).toEqual(["any", "any", "any"]);
    const read = (await t.read("someone-elses-bot")).json();
    expect(read.in).toBeNull();
    expect(texts(read.turns)).toHaveLength(6);
  });

  it("reads the chat you are in: a new one starts empty, and the earlier one is still in Your chats", async () => {
    const t = await served();
    await t.say({ message: "plan my week" });
    // A new chat (Start new), and a long silence before the next words.
    await t.sessions.open(ALICE, TALK_SLUG);
    t.clock.t += 7 * 3_600_000;
    await t.say({ message: "and next week?" });
    const body = (await t.read()).json() as { turns: Array<{ text: string; session: string }>; sessions: Array<{ id: string }> };
    expect(texts(body.turns)).toEqual(["and next week?", "Two trains at 7."]);
    expect(new Set(body.turns.map((x) => x.session)).size).toBe(1);
    expect(body.sessions.length).toBe(2);
  });
});

describe("the Talk screen opened with `in` (an old link to a bot's chat)", () => {
  const HOUR = 3_600_000;
  const turn = (id: string, role: "me" | "bot", text: string, at: number, session: string) =>
    ({ id, role, text, at, session, opens: [], approvals: [], paise: 0 });
  // A server from before still answering with `in`: the screen does not read it.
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

  it("is Xobe: its name, Xobe's thread with a dotted line where each session began, and a box that sends to Xobe", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const s = await build({ "GET /v1/botsapp/talk?limit=40&window=1": CHAT }, client);
      expect(lintTree(s.root!), client).toEqual([]);
      const json = JSON.stringify(s);
      expect(s.title).toBe("Xobe");
      expect(json).not.toContain("Switch to another bot");
      expect(json).toContain("Dentist at 10.");
      expect(json).toContain('"dash":"1 7"');
      expect(json).toMatch(/Today, \d{1,2}:\d{2} (am|pm)/);
      // Nothing sends to a bot's own chat.
      expect(json).not.toContain('"in":"plan"');
      expect(json).not.toContain("/v1/botsapp/bots/chat/");
      expect(json).not.toContain("Message Nudj");
      expect(json).toContain('"talk.compose"');
      expect(json).not.toContain('"talk.compose.plan"');
    }
  });

  it('"/" offers every bot of theirs, as on any Xobe', async () => {
    const s = JSON.stringify(await build({ "GET /v1/botsapp/talk?limit=40&window=1": CHAT }));
    const field = s.match(/"type":"MentionField".*?"bots":(\[.*?\])/);
    expect(field).not.toBeNull();
    expect(field![1]).toContain('"slug":"plan"');
    expect(field![1]).toContain('"slug":"travel"');
  });

  it("empty, it is Xobe's empty thread — never a bot's own starters", async () => {
    const s = JSON.stringify(await build({ "GET /v1/botsapp/talk?limit=40&window=1": { ...CHAT, turns: [] } }));
    expect(s).toContain("Whichever bot it belongs to answers here");
    expect(s).not.toContain("names another bot, to answer here");
  });
});
