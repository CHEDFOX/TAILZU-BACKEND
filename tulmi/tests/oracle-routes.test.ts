/**
 * THE ORACLE'S CARDS OVER HTTP (routes/bots/oracle.ts): off unless Chamen is set up, birth details read and kept (whole, or in parts as the
 * cards ask: the when, then the place), a place not found said in words, places suggested as they type, and forgotten on request.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const Fastify = (await import("fastify")).default;
const { registerOracleRoutes } = await import("../src/routes/bots/oracle.js");
const { MemoryOracleStore } = await import("../src/oracle/store.js");
const { resetConfigForTests } = await import("../src/config.js");

const ON = { ORACLE_WORKER_URL: "http://oracle-worker:8000", ORACLE_WORKER_SECRET: "oracle-secret-0123456789abcdef0123456789" };
afterEach(() => { for (const k of Object.keys(ON)) delete process.env[k]; resetConfigForTests(); });

type BirthPlaces = import("../src/oracle/places.js").BirthPlaces;

async function app(o: { on?: boolean; birthPlaces?: BirthPlaces; worker?: unknown; now?: () => number; bots?: unknown; events?: unknown } = {}) {
  if (o.on !== false) { Object.assign(process.env, ON); resetConfigForTests(); }
  const a = Fastify();
  const store = new MemoryOracleStore();
  registerOracleRoutes(a, {
    rateLimit: {}, bots: o.bots ?? {}, store, ...(o.events ? { events: o.events as never } : {}), places: { place: async (q) => (/mumbai/i.test(q) ? { lat: 19.07, lon: 72.87, label: "Mumbai, Maharashtra, India" } : null) },
    ...(o.birthPlaces ? { birthPlaces: o.birthPlaces } : {}),
    ...(o.worker !== undefined ? { worker: o.worker as never } : {}), ...(o.now ? { now: o.now } : {}),
  });
  await a.ready();
  return { a, store };
}
const put = (a: Awaited<ReturnType<typeof app>>["a"], payload: Record<string, unknown>) => a.inject({ method: "PUT", url: "/v1/oracle/sky", payload });

describe("Chamen's card", () => {
  it("a whole chart kept tells Talk, which picks up a reading asked before it (botsBots/needs.ts)", async () => {
    const { onNeedMet } = await import("../src/botsBots/needs.js");
    const met: unknown[] = [];
    onNeedMet((_u, n) => { met.push(n); });
    try {
      const { a } = await app();
      expect((await put(a, { words: "13 July 1994, 9:30 am, Mumbai" })).statusCode).toBe(200);
      expect(met).toEqual([{ kind: "birth" }]);
    } finally { onNeedMet(null); }
  });

  it("is off unless Chamen is set up", async () => {
    const { a } = await app({ on: false });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/sky" })).json()).toMatchObject({ code: "oracle_off" });
  });

  it("reads the date, the time and the place, keeps them, and says them back", async () => {
    const { a } = await app();
    expect((await a.inject({ method: "GET", url: "/v1/oracle/sky" })).json()).toEqual({ sky: null, line: null, place: null, when: null, parts: null });
    const put = await a.inject({ method: "PUT", url: "/v1/oracle/sky", payload: { date: "13 July 1994", time: "9:30 am", place: "Mumbai" } });
    expect(put.statusCode).toBe(200);
    expect(put.json().line).toBe("13 July 1994, 9:30 am, Mumbai");
    expect((await a.inject({ method: "GET", url: "/v1/oracle/sky" })).json().sky).toMatchObject({ lat: 19.07, lng: 72.87, timeKnown: true });
    expect((await a.inject({ method: "DELETE", url: "/v1/oracle/sky" })).json()).toEqual({ ok: true });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/sky" })).json().sky).toBeNull();
  });

  it("keeps the cards' answers as they come: the when first, then the place, and a later change of one keeps the other", async () => {
    const { a } = await app();
    const when = await put(a, { date: "13 July 1994", time: "9:30 am" });
    expect(when.statusCode).toBe(200);
    expect(when.json()).toEqual({ sky: null, line: null, place: null, when: { date: "13 July 1994", time: "9:30 am", line: "13 July 1994, 9:30 am" },
      parts: { day: "13", month: "July", year: "1994", hour: "9", minute: "30", ampm: "am" } });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/sky" })).json().when.line).toBe("13 July 1994, 9:30 am");

    const where = await put(a, { placeId: "c:19.0760,72.8777", place: "Mumbai", session: "0b6c1d0e-6a0f-4a43-9c1e-6f5b1a2c3d4e" });
    expect(where.statusCode).toBe(200);
    expect(where.json().line).toBe("13 July 1994, 9:30 am, Mumbai");
    expect(where.json().sky).toMatchObject({ lat: 19.076, lng: 72.8777, timeKnown: true });

    // The time taken away: the engine would only get a noon nobody gave, so there is no sky and no line until it is back —
    // and the place they already answered is kept, so they are asked for the time alone.
    const changed = await put(a, { date: "14 July 1994", time: "" });
    expect(changed.json().line).toBe(null);
    expect(changed.json().sky).toBe(null);
    expect(changed.json().place).toBe("Mumbai");
    const again = await put(a, { date: "14 July 1994", time: "6:05 pm" });
    expect(again.json().line).toBe("14 July 1994, 6:05 pm, Mumbai");
  });

  it("asks for the when before the place, and says an unreadable time in words", async () => {
    const { a } = await app();
    expect((await put(a, { place: "Mumbai" })).json().message).toMatch(/when you were born first/);
    expect((await put(a, { date: "13 July 1994", time: "teatime" })).json().message).toMatch(/couldn't read that time/);
    expect((await put(a, { time: "9:30 am" })).json().message).toMatch(/date of birth/);
  });

  it("suggests towns and cities as they type, and keeps the one picked", async () => {
    const asked: Array<{ q: string; session?: string }> = [];
    const birthPlaces: BirthPlaces = {
      google: true,
      async suggest(q, session) { asked.push({ q, ...(session ? { session } : {}) }); return q.length < 2 ? [] : [{ id: "g:ChIJwe1EZjDG5zsRaYxkjY_tpF0", label: "Mumbai", sub: "Maharashtra, India" }]; },
      async resolve(pick) { return pick.id === "g:ChIJwe1EZjDG5zsRaYxkjY_tpF0" ? { lat: 19.076, lon: 72.8777, label: "Mumbai, Maharashtra, India" } : null; },
    };
    const { a } = await app({ birthPlaces });
    const found = await a.inject({ method: "GET", url: "/v1/oracle/places?q=mum&s=0b6c1d0e-6a0f-4a43-9c1e-6f5b1a2c3d4e" });
    expect(found.json()).toEqual({ q: "mum", places: [{ id: "g:ChIJwe1EZjDG5zsRaYxkjY_tpF0", label: "Mumbai", sub: "Maharashtra, India" }] });
    expect(asked).toEqual([{ q: "mum", session: "0b6c1d0e-6a0f-4a43-9c1e-6f5b1a2c3d4e" }]);
    await put(a, { date: "13 July 1994", time: "" });
    const kept = await put(a, { placeId: "g:ChIJwe1EZjDG5zsRaYxkjY_tpF0", place: "Mumbai", session: "0b6c1d0e-6a0f-4a43-9c1e-6f5b1a2c3d4e" });
    // The place is kept and said back; with no time there is still no sky to read.
    expect(kept.json().place).toBe("Mumbai, Maharashtra, India");
    expect(kept.json().line).toBe(null);
    expect((await put(a, { placeId: "g:nowhere", place: "" })).json().message).toMatch(/couldn't find that place/);
  });

  it("says what is missing in words", async () => {
    const { a } = await app();
    expect((await a.inject({ method: "PUT", url: "/v1/oracle/sky", payload: { date: "someday", place: "Mumbai" } })).json().message).toMatch(/date of birth/);
    expect((await a.inject({ method: "PUT", url: "/v1/oracle/sky", payload: { date: "13 July 1994", place: "Atlantis" } })).json().message).toMatch(/couldn't find that place/);
  });
});

describe("today, for Chamen's page", () => {
  const DAY = { date: "2026-12-03", line: "A plain day. Finish one thing.", written: true, dead: { start: "13:51", end: "15:14", startHour: 13.85, endHour: 15.23, why: "w" }, sun: { rise: null, set: null }, receipt: ["r"] };
  const worker = () => {
    const asked: Array<Record<string, unknown>> = [];
    return { asked, w: { answer: async () => { throw new Error("not this"); }, today: async (o: Record<string, unknown>) => { asked.push(o); return DAY; } } };
  };

  it("nothing until their chart is whole, then their own day from the worker, kept a while", async () => {
    const f = worker();
    let t = 1_000_000;
    const { a } = await app({ worker: f.w, now: () => t });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/today" })).json()).toEqual({ today: null });
    expect(f.asked).toHaveLength(0);
    await put(a, { date: "13 July 1994", time: "9:30 am", place: "Mumbai" });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/today" })).json()).toEqual({ today: DAY });
    expect(f.asked[0]).toMatchObject({ sky: { lat: 19.07, lng: 72.87 }, language: "en" });
    expect(String(f.asked[0]!.session)).toMatch(/^oracle:[0-9a-f]{24}$/);
    await a.inject({ method: "GET", url: "/v1/oracle/today" });
    expect(f.asked).toHaveLength(1);
    t += 31 * 60_000;
    await a.inject({ method: "GET", url: "/v1/oracle/today" });
    expect(f.asked).toHaveLength(2);
  });

  it("the page draws without it when the worker can't answer, or isn't there", async () => {
    for (const w of [{ answer: async () => ({}), today: async () => { throw new Error("down"); } }, null]) {
      const { a } = await app({ worker: w });
      await put(a, { date: "13 July 1994", time: "9:30 am", place: "Mumbai" });
      const r = await a.inject({ method: "GET", url: "/v1/oracle/today" });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ today: null });
    }
  });

  it("is off unless Chamen is set up", async () => {
    const { a } = await app({ on: false });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/today" })).json()).toMatchObject({ code: "oracle_off" });
  });

  it("in their app language, English for auto", async () => {
    const { todayLanguage } = await import("../src/routes/bots/oracle.js");
    expect(todayLanguage("auto")).toBe("en");
    expect(todayLanguage(null)).toBe("en");
    expect(todayLanguage("hi")).toBe("hi");
    expect(todayLanguage("Hinglish")).toBe("hinglish");
  });
});


describe("suggestions and reels over HTTP", () => {
  const YOGAS = { id: "bphs.yogas", label: "Yogas", line: "The classical combinations", system: "Vedic (BPHS)", group: "bphs", fresh: "day" };
  const PAGES = Array.from({ length: 5 }, (_, i) => ({ heading: `P${i}`, body: "b" }));

  it("the suggestions are the last answer's, while the same chart is picked", async () => {
    const { a, store } = await app();
    expect((await a.inject({ method: "GET", url: "/v1/oracle/suggestions" })).json()).toEqual({ items: [] });
    await store.setSuggest("dev-user", { ref: "me", items: [YOGAS as never], at: 1 }, 1);
    expect((await a.inject({ method: "GET", url: "/v1/oracle/suggestions" })).json()).toEqual({ items: [YOGAS] });
    await store.setSuggest("dev-user", { ref: "p:m1", items: [YOGAS as never], at: 1 }, 1);
    expect((await a.inject({ method: "GET", url: "/v1/oracle/suggestions" })).json()).toEqual({ items: [] });
  });

  it("GET reads and never writes; POST writes, charges Chamen's day and keeps it", async () => {
    const { resetReelCatalog } = await import("../src/oracle/reels.js");
    resetReelCatalog();
    const asked: unknown[] = [];
    const spent: unknown[] = [];
    const w = { answer: async () => ({}), catalog: async () => [YOGAS], reel: async (x: unknown) => { asked.push(x); return { title: "Your Yogas", cover: "c", pages: PAGES, item: YOGAS, usd: 0.01 }; } };
    const { a } = await app({ worker: w, bots: { leftToday: () => 1000, spendToday: (...x: unknown[]) => spent.push(x) }, events: { add: async () => undefined } });
    await put(a, { date: "13 July 1994", time: "9:30 am", place: "Mumbai" });
    const look = await a.inject({ method: "GET", url: "/v1/oracle/reel?item=bphs.yogas&tz=330" });
    expect(look.json()).toMatchObject({ item: YOGAS, reel: null, price: 100 });
    expect(asked).toHaveLength(0);
    const wrote = await a.inject({ method: "POST", url: "/v1/oracle/reel", payload: { item: "bphs.yogas", tz: 330 } });
    expect(wrote.statusCode).toBe(200);
    expect(wrote.json()).toMatchObject({ reel: { title: "Your Yogas" }, paise: 88 });
    expect(spent).toEqual([["dev-user", "oracle", 88]]);
    expect((await a.inject({ method: "GET", url: "/v1/oracle/reel?item=bphs.yogas" })).json()).toMatchObject({ reel: { title: "Your Yogas" }, paise: 0 });
    expect((await a.inject({ method: "GET", url: "/v1/oracle/reel?item=../x" })).statusCode).toBe(400);
    expect((await a.inject({ method: "GET", url: "/v1/oracle/reel?item=no.such" })).statusCode).toBe(404);
  });
});
