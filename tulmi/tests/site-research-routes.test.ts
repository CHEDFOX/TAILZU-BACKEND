/**
 * RESEARCHING A THING TO ORDER, OVER HTTP (routes/bots/botsSiteResearch.ts).
 *
 * What these hold: a run started for one person is read, fed its search page and reviewed through the routes, ending with the
 * best pick first; another person's run, and an id that cannot be one, are not found; a page from another site is refused, and
 * a body past a read's own size is refused rather than clipped; and the routes stand behind the same gate as the history
 * routes (404 while off or not for this person, 401 with no sign-in).
 *
 * No model and no web: the one call is a function here, and with no reviews the ranking is by rules.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { registerSiteResearchRoutes } = await import("../src/routes/bots/botsSiteResearch.js");
const { SiteResearch } = await import("../src/sites/research/service.js");
const { ResearchStore } = await import("../src/sites/research/store.js");
const { readOrderAsk } = await import("../src/sites/history/ask.js");
const { resetConfigForTests } = await import("../src/config.js");
import type { ResearchView } from "../src/sites/research/types.js";

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const V = "bbbbbbbb-0000-4000-8000-000000000002";
const KEY = Buffer.alloc(32, 9).toString("base64");
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const as = (u: string) => ({ authorization: `Bearer ${u}` });
const AT = "/v1/botsapp/bots/sites/research";

const SEARCH_PAGE = [
  "[x0-links]",
  "Mi 20W Fast Charger\thttps://www.amazon.in/dp/B001",
  "Anker Nano 30W\thttps://www.amazon.in/dp/B003",
  "[/x0-links]",
  "Results for phone charger",
  "Mi 20W Fast Charger by Xiaomi ₹1,299 4.4 out of 5 9,120 ratings",
  "Anker Nano 30W ₹1,799 4.6 out of 5 800 ratings",
  "Generic Charger ₹299 3.9 out of 5 40 ratings",
].join("\n");
const REPLY = { candidates: [
  { name: "Mi 20W Fast Charger", by: "Xiaomi", price: 1299, rating: 4.4, ratings: 9120, link: 1 },
  { name: "Anker Nano 30W", price: 1799, rating: 4.6, ratings: 800, link: 2 },
  { name: "Generic Charger", price: 299, rating: 3.9, ratings: 40 },
] };

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

async function rig() {
  const research = new SiteResearch({
    store: new ResearchStore(null), reviewMs: 60,
    histories: async () => [], taste: async () => undefined, near: async () => undefined, saveNear: async () => undefined,
    logins: async () => [{ site: "amazon.in", onPhone: true }],
    candidates: { call: (async () => ({ json: REPLY, paise: 1, model: "m" })) as never },
  });
  const app = Fastify();
  registerSiteResearchRoutes(app, RL as never, { research });
  await app.ready();
  const words = "order a phone charger";
  const row = (await research.start(U, readOrderAsk(words)!, words, 330))!;
  const read = (x: Record<string, unknown> = {}) => ({ url: "https://www.amazon.in/s?k=phone%20charger", title: "Results", text: SEARCH_PAGE, elements: [], ...x });
  return { app, id: row.id, read };
}

describe("the research routes", () => {
  it("reads, is fed the search page, reviews and ends with the best first", async () => {
    const { app, id, read } = await rig();
    const first = await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(U) });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { research: ResearchView }).research).toMatchObject({
      id, site: "amazon.in", state: "reading", want: "phone charger", options: [],
      reader: { site: "amazon.in", url: "https://www.amazon.in/s?k=phone%20charger" },
    });

    const fed = await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(U), payload: read() });
    expect(fed.statusCode).toBe(200);
    expect((fed.json() as { research: ResearchView }).research.state).toBe("reviewing");

    const done = await app.inject({ method: "POST", url: `${AT}/${id}/review`, headers: as(U) });
    expect(done.statusCode).toBe(200);
    const view = (done.json() as { research: ResearchView }).research;
    expect(view.state).toBe("done");
    expect(view.options.length).toBeGreaterThan(0);
    expect(view.options[0]!.best).toBe(true);
    expect(view.looked).toBe("Compared 3 on Amazon");

    // Reviewed again: the same answer, and nothing runs twice.
    const again = await app.inject({ method: "POST", url: `${AT}/${id}/review`, headers: as(U) });
    expect((again.json() as { research: ResearchView }).research).toEqual(view);
  });

  it("is not found for another person, for an id that does not exist, and for one that cannot be an id", async () => {
    const { app, id, read } = await rig();
    for (const r of [
      await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(V) }),
      await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(V), payload: read() }),
      await app.inject({ method: "POST", url: `${AT}/${id}/review`, headers: as(V) }),
      await app.inject({ method: "GET", url: `${AT}/not-a-run`, headers: as(U) }),
      await app.inject({ method: "GET", url: `${AT}/${"x".repeat(65)}`, headers: as(U) }),
      await app.inject({ method: "GET", url: `${AT}/a.b`, headers: as(U) }),
    ]) expect(r.statusCode).toBe(404);
    // Nothing they did moved it.
    expect(((await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(U) })).json() as { research: ResearchView }).research.state).toBe("reading");
  });

  it("refuses a page from another site and a body bigger than a read", async () => {
    const { app, id, read } = await rig();
    const elsewhere = await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(U), payload: read({ url: "https://www.flipkart.com/search?q=x" }) });
    expect(elsewhere.statusCode).toBe(400);
    expect(elsewhere.json()).toMatchObject({ code: "wrong_site" });
    const big = await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(U), payload: read({ text: "x".repeat(20_001) }) });
    expect(big.statusCode).toBe(413);
    const many = await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(U), payload: read({ elements: Array.from({ length: 2001 }, () => ({})) }) });
    expect(many.statusCode).toBe(413);
    expect(((await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(U) })).json() as { research: ResearchView }).research.state).toBe("reading");
  });

  it("answers 404 while off or not for this person, and 401 with no sign-in", async () => {
    const { app, id, read } = await rig();
    expect((await app.inject({ method: "GET", url: `${AT}/${id}` })).statusCode).toBe(401);
    vi.stubEnv("CLOUD_BROWSER_USERS", "someone-else");
    resetConfigForTests();
    expect((await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(U) })).statusCode).toBe(404);
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    expect((await app.inject({ method: "GET", url: `${AT}/${id}`, headers: as(U) })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `${AT}/${id}/read`, headers: as(U), payload: read() })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `${AT}/${id}/review`, headers: as(U) })).statusCode).toBe(404);
  });
});
