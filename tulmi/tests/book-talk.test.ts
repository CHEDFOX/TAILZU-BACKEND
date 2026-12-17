/**
 * TALK'S QUICK ROAD FOR THE BOOK (routes/bots/botsTalk.ts, docs/book.md section 4): a plain money statement or question is kept or
 * answered by the book's rules, no model; anything it is not sure of goes through the door.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id, email: "aanya@example.in" } : null; } };
});

const { registerTalkRoutes } = await import("../src/routes/bots/botsTalk.js");
const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
const { botsAreaParts, resetAreaTablesForTests } = await import("../src/botsBots/index.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { bookService, memoryBookStore } = await import("../src/book/index.js");

const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
const U = "u-aanya";
const who = { authorization: `Bearer ${U}` };

describe("Talk's quick road for the book", () => {
  beforeEach(() => resetAreaTablesForTests());

  function served(o: { book?: boolean } = {}) {
    const app = Fastify();
    const asked: Array<Record<string, unknown>> = [];
    // The front door, stubbed: a message that reaches it was not taken by the book.
    app.post("/v1/ask", async (req, reply) => {
      asked.push(req.body as Record<string, unknown>);
      return reply.send({ result: { text: "Through the door.", paise: 3 }, bot: { slug: "talk", name: "Talk", colour: "slate", builtin: true }, answer: { opens: [], approvals: [] } });
    });
    const bots = { list: async () => [{ slug: "talk", name: "Talk", colour: "slate" }] } as never;
    registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots } as never, { events: new MemoryEventStore() });
    let clock = Date.UTC(2026, 10, 2, 9, 0, 0);
    const parts = botsAreaParts({ bots, connectors: null, now: () => (clock += 1000) });
    const book = bookService(memoryBookStore());
    const threads = { contacts: async () => ({ people: [] }) } as never;
    registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots }, { chat: parts.chat, sessions: parts.sessions, threads, ...(o.book === false ? {} : { book: () => book }) });
    const say = (message: string) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: who, payload: { message } });
    const turns = async () => (await app.inject({ method: "GET", url: "/v1/botsapp/talk?limit=40&window=1", headers: who })).json().turns as Array<Record<string, any>>;
    return { app, asked, say, turns, book };
  }

  it("keeps \"Rahul owes me 500\" with no model call, on the thread as Talk's", async () => {
    const t = served();
    const r = await t.say("Rahul owes me 500");
    expect(r.statusCode).toBe(200);
    expect(t.asked.length).toBe(0);
    expect(r.json().shell.bot).toMatchObject({ slug: "talk", name: "Talk" });
    const turns = await t.turns();
    expect(turns.map((x) => x.role)).toEqual(["me", "bot"]);
    expect(turns[1]).toMatchObject({ by: { slug: "talk" } });
    expect(String(turns[1]!.text)).toContain("500");
    expect(await t.book.balances(U)).toMatchObject([{ person: "Rahul", currency: "INR", owed: 50000 }]);
  });

  it("then answers \"how much does Rahul owe me\" with the total, no model", async () => {
    const t = served();
    await t.say("Rahul owes me 500");
    const r = await t.say("how much does Rahul owe me");
    expect(t.asked.length).toBe(0);
    expect(r.json().shell.text).toContain("₹500");
    expect((await t.turns()).length).toBe(4);
  });

  it("a compound message goes through the door, and the book keeps nothing", async () => {
    const t = served();
    await t.say("Rahul owes me 500 and Amit has my Kindle and remind me to call the bank");
    expect(t.asked.length).toBe(1);
    expect(await t.book.entries(U, {})).toEqual([]);
  });

  it("an ordinary message goes through the door", async () => {
    const t = served();
    await t.say("what's on tomorrow?");
    expect(t.asked.length).toBe(1);
  });

  it("with no book (BOOK off) the same words go through the door", async () => {
    const t = served({ book: false });
    await t.say("Rahul owes me 500");
    expect(t.asked.length).toBe(1);
  });
});
