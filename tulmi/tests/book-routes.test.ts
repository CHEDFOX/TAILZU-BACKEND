/**
 * YOUR BOOK'S ROUTES (routes/bots/botsYouBook.ts): signed in, only your own, 404 book_off while it is off.
 */
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => (h === `Bearer ${ME}` ? { id: ME, email: "a@example.in" } : h === `Bearer ${OTHER}` ? { id: OTHER, email: "b@example.in" } : null) };
});
const { registerYouBookRoutes } = await import("../src/routes/bots/botsYouBook.js");
const { bookService, memoryBookStore } = await import("../src/book/index.js");

async function app(on = true) {
  const book = bookService(memoryBookStore());
  const a = Fastify();
  registerYouBookRoutes(a, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } } } as never, { book: () => (on ? book : null) });
  await a.ready();
  const go = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, as: string | null = ME) =>
    a.inject({ method, url, headers: as ? { authorization: `Bearer ${as}` } : {}, ...(payload ? { payload } : {}) }).then((x) => ({ status: x.statusCode, body: x.json() as any }));
  return { go, book };
}

const owes = { kind: "money", person: "Rahul", way: "lent", amount: 1200 };

describe("your book's routes", () => {
  it("is empty at first, then adds by hand and says what is owed", async () => {
    const { go } = await app();
    expect((await go("GET", "/v1/bots/you/book")).body).toMatchObject({ total: 0, money: [] });
    const r = await go("POST", "/v1/bots/you/book", owes);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true });
    const o = (await go("GET", "/v1/bots/you/book")).body;
    expect(o.total).toBe(1);
    expect(o.money).toEqual([{ currency: "INR", toYou: 120000, youOwe: 0 }]);
  });

  it("money by kind has the balances; a person has theirs", async () => {
    const { go } = await app();
    await go("POST", "/v1/bots/you/book", owes);
    await go("POST", "/v1/bots/you/book", { kind: "money", person: "Rahul", way: "got_back", amount: 200 });
    const k = (await go("GET", "/v1/bots/you/book/kind/money")).body;
    expect(k.kind).toBe("money");
    expect(k.entries).toHaveLength(2);
    expect(k.balances).toMatchObject([{ person: "Rahul", owed: 100000 }]);
    const who = k.balances[0].who as string;
    const p = (await go("GET", `/v1/bots/you/book/person/${encodeURIComponent(who)}`)).body;
    expect(p).toMatchObject({ person: "Rahul", who });
    expect(p.entries).toHaveLength(2);
    expect(p.balances).toMatchObject([{ owed: 100000 }]);
    // Other kinds carry no balances.
    expect((await go("GET", "/v1/bots/you/book/kind/note")).body).toEqual({ kind: "note", entries: [] });
  });

  it("marks a thing done, forgets one, and forgets all", async () => {
    const { go, book } = await app();
    await go("POST", "/v1/bots/you/book", { kind: "thing", person: "Amit", what: "blue Kindle", way: "lent" });
    await go("POST", "/v1/bots/you/book", { kind: "note", what: "wifi is on the fridge" });
    const thing = (await book.entries(ME, { kind: "thing" }))[0]!;
    const done = await go("PATCH", `/v1/bots/you/book/entry/${thing.id}`, { done: true });
    expect(done.status).toBe(200);
    expect((await book.entries(ME, { kind: "thing" }))[0]!.done).toBe(true);
    const gone = await go("DELETE", `/v1/bots/you/book/entry/${thing.id}`);
    expect(gone.status).toBe(200);
    expect(await book.entries(ME, { kind: "thing" })).toEqual([]);
    const all = await go("DELETE", "/v1/bots/you/book");
    expect(all.body).toEqual({ ok: true, forgotten: 1 });
  });

  it("only ever your own", async () => {
    const { go, book } = await app();
    await go("POST", "/v1/bots/you/book", { kind: "note", what: "mine" });
    const id = (await book.entries(ME, {}))[0]!.id;
    expect((await go("GET", "/v1/bots/you/book", undefined, OTHER)).body.total).toBe(0);
    await go("DELETE", `/v1/bots/you/book/entry/${id}`, undefined, OTHER);
    expect(await book.entries(ME, {})).toHaveLength(1);
  });

  it("refuses what is not a kind, an id, or a number", async () => {
    const { go } = await app();
    expect((await go("GET", "/v1/bots/you/book/kind/nope")).status).toBe(404);
    expect((await go("PATCH", "/v1/bots/you/book/entry/xx", { done: true })).status).toBe(404);
    expect((await go("POST", "/v1/bots/you/book", { kind: "nope" })).status).toBe(400);
    expect((await go("POST", "/v1/bots/you/book", { kind: "money", person: "R", way: "lent", amount: "lots" })).status).toBe(400);
    expect((await go("POST", "/v1/bots/you/book", { kind: "note", what: "x".repeat(500) })).status).toBe(400);
  });

  it("is signed in only, and 404 book_off while it is off", async () => {
    const on = await app();
    expect((await on.go("GET", "/v1/bots/you/book", undefined, null)).status).toBe(401);
    const off = await app(false);
    for (const [m, u] of [["GET", "/v1/bots/you/book"], ["POST", "/v1/bots/you/book"], ["DELETE", "/v1/bots/you/book"]] as const) {
      const r = await off.go(m, u, m === "POST" ? owes : undefined);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("book_off");
    }
  });
});
