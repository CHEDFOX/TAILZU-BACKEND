/**
 * THE ORACLE'S SERVICE, FROM THE VPS'S SIDE (src/oracle/worker.ts): signed like the media worker, streamed, and a failure said in words.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { oracleWorker, OracleUnavailable } = await import("../src/oracle/worker.js");
const { workerSignature } = await import("../src/media/worker.js");

const SECRET = "oracle-secret-0123456789abcdef0123456789";
const SKY = { year: 1994, month: 7, day: 13, hour: 9, minute: 30, lat: 19.07, lng: 72.87, place: "Mumbai", timeKnown: true };

function ndjson(lines: unknown[], status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      const enc = new TextEncoder();
      // Split across chunks the way a network does.
      const all = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
      for (let i = 0; i < all.length; i += 17) c.enqueue(enc.encode(all.slice(i, i + 17)));
      c.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "application/x-ndjson" } });
}

const ASK = { message: "When will I marry?", history: [{ role: "user" as const, content: "hi" }], sky: SKY, route: { picks: ["bphs.navamsa"] }, session: "oracle:abc" };

describe("the oracle's service", () => {
  it("is nothing without its address and secret", () => {
    expect(oracleWorker({ url: "", secret: "" })).toBeNull();
  });

  it("signs every call the media worker's way and sends the sky, the turns and the last route", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      seen = { url, init };
      return ndjson([{ t: "status", stage: "reading" }, { t: "text", text: "Yes, " }, { t: "text", text: "and soon." },
        { t: "result", result: { text: "Yes, and soon.", route_state: { picks: ["bphs.navamsa"] }, cast: null, chart: true, model: "anthropic/claude-sonnet-5.5@low", usd: 0.025 } }]);
    }) as unknown as typeof fetch;
    const w = oracleWorker({ url: "http://oracle-worker:8000/", secret: SECRET, fetchFn, now: () => 1_700_000_000_000 })!;
    const events: unknown[] = [];
    const got = await w.answer(ASK, (e) => events.push(e));
    expect(got).toEqual({ text: "Yes, and soon.", route: { picks: ["bphs.navamsa"] }, cast: null, shells: null, moment: null, chart: true, suggestions: [], model: "anthropic/claude-sonnet-5.5@low", usd: 0.025 });
    expect(events).toEqual([{ t: "status", stage: "reading" }, { t: "text", text: "Yes, " }, { t: "text", text: "and soon." }]);
    const s = seen!;
    expect(s.url).toBe("http://oracle-worker:8000/v1/answer");
    const h = s.init.headers as Record<string, string>;
    const body = s.init.body as Buffer;
    expect(h["x-tailzu-signature"]).toBe(workerSignature(SECRET, { timestamp: 1_700_000_000, nonce: h["x-tailzu-nonce"]!, method: "POST", pathWithQuery: "/v1/answer", body }));
    const sent = JSON.parse(body.toString("utf8"));
    expect(sent).toMatchObject({ message: "When will I marry?", session: "oracle:abc", stream: true, last_route: { picks: ["bphs.navamsa"] } });
    expect(sent.birth).toEqual({ year: 1994, month: 7, day: 13, hour: 9, minute: 30, lat: 19.07, lng: 72.87, place: "Mumbai" });

    // Their name and gender go with the birth details, and only with them.
    await w.answer({ ...ASK, person: { name: "Aanya Sharma", gender: "female" } }, () => undefined);
    expect(JSON.parse((seen!.init.body as Buffer).toString("utf8")).birth).toMatchObject({ name: "Aanya Sharma", gender: "female", place: "Mumbai" });
    await w.answer({ ...ASK, sky: null, person: { name: "Aanya Sharma", gender: "female" } }, () => undefined);
    expect(JSON.parse((seen!.init.body as Buffer).toString("utf8")).birth).toBeNull();

    // One system, by name: sent only when asked for.
    expect(sent.system).toBeUndefined();
    await w.answer({ ...ASK, system: "kabbalah" }, () => undefined);
    expect(JSON.parse((seen!.init.body as Buffer).toString("utf8")).system).toBe("kabbalah");
  });

  it("says in words when the service cannot answer", async () => {
    const down = oracleWorker({ url: "http://w", secret: SECRET, fetchFn: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch })!;
    await expect(down.answer(ASK, () => undefined)).rejects.toBeInstanceOf(OracleUnavailable);
    const busy = oracleWorker({ url: "http://w", secret: SECRET, fetchFn: (async () => new Response(JSON.stringify({ code: "busy", message: "The oracle is busy. Try again in a moment." }), { status: 503 })) as unknown as typeof fetch })!;
    await expect(busy.answer(ASK, () => undefined)).rejects.toMatchObject({ code: "busy", message: "The oracle is busy. Try again in a moment." });
    const midway = oracleWorker({ url: "http://w", secret: SECRET, fetchFn: (async () => ndjson([{ t: "text", text: "Hm" }, { t: "error", code: "models_down", message: "No model now." }])) as unknown as typeof fetch })!;
    await expect(midway.answer(ASK, () => undefined)).rejects.toMatchObject({ code: "models_down", message: "No model now." });
  });

  it("hands on the shells as they fell and the minute a yes-or-no question was read from", async () => {
    const shells = Array.from({ length: 16 }, (_, i) => i < 9);
    const fetchFn = (async () => ndjson([{ t: "result", result: { text: "Nine up.", route_state: null, chart: true, model: "m", usd: 0.02,
      cast: { deck: "shells", title: "The shells", spread_name: "Sixteen cowries", picks: [{ position: "9 of 16 mouth up", name: "Osa", reversed: false }] },
      shells, moment: { at_ms: 1_700_000_000_000, verdict: "Yes, after a delay" } } }])) as unknown as typeof fetch;
    const got = await oracleWorker({ url: "http://w", secret: SECRET, fetchFn })!.answer(ASK, () => undefined);
    expect(got.shells).toEqual(shells);
    expect(got.moment).toEqual({ atMs: 1_700_000_000_000, verdict: "Yes, after a delay" });
    // a throw that isn't sixteen is not a throw
    const odd = (async () => ndjson([{ t: "result", result: { text: "x", shells: [true], moment: { verdict: "no time" } } }])) as unknown as typeof fetch;
    const bad = await oracleWorker({ url: "http://w", secret: SECRET, fetchFn: odd })!.answer(ASK, () => undefined);
    expect(bad.shells).toBeNull();
    expect(bad.moment).toBeNull();
  });

  it("today: signed, one JSON, the hour in 24-hour words kept only when it reads as one", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ date: "2026-12-03", line: "A plain day. Finish one thing.", written: true,
        dead: { start: "13:51", end: "15:14", start_hour: 13.85, end_hour: 15.23, why: "Not a time to begin anything new." },
        sun: { rise: "06:58", set: "17:59" }, receipt: ["one", 2, "three"] }), { status: 200 });
    }) as unknown as typeof fetch;
    const w = oracleWorker({ url: "http://oracle-worker:8000", secret: SECRET, fetchFn, now: () => 1_700_000_000_000 })!;
    const t = await w.today!({ sky: SKY, person: { name: "Aanya" }, session: "oracle:abc", language: "hi" });
    expect(t).toEqual({ date: "2026-12-03", line: "A plain day. Finish one thing.", written: true,
      dead: { start: "13:51", end: "15:14", startHour: 13.85, endHour: 15.23, why: "Not a time to begin anything new." },
      sun: { rise: "06:58", set: "17:59" }, receipt: ["one", "three"] });
    const s = seen!;
    expect(s.url).toBe("http://oracle-worker:8000/v1/today");
    const h = s.init.headers as Record<string, string>;
    expect(h["x-tailzu-signature"]).toBe(workerSignature(SECRET, { timestamp: 1_700_000_000, nonce: h["x-tailzu-nonce"]!, method: "POST", pathWithQuery: "/v1/today", body: s.init.body as Buffer }));
    expect(JSON.parse((s.init.body as Buffer).toString("utf8"))).toEqual({ birth: { year: 1994, month: 7, day: 13, hour: 9, minute: 30, lat: 19.07, lng: 72.87, place: "Mumbai", name: "Aanya" }, session: "oracle:abc", language: "hi" });

    const noHour = (async () => new Response(JSON.stringify({ line: "x", dead: { start: "soon", end: "15:14", start_hour: 1, end_hour: 2 } }))) as unknown as typeof fetch;
    expect((await oracleWorker({ url: "http://w", secret: SECRET, fetchFn: noHour })!.today!({ sky: SKY, session: "s" })).dead).toBeNull();
    const down = (async () => new Response(JSON.stringify({ code: "failed" }), { status: 502 })) as unknown as typeof fetch;
    await expect(oracleWorker({ url: "http://w", secret: SECRET, fetchFn: down })!.today!({ sky: SKY, session: "s" })).rejects.toBeInstanceOf(OracleUnavailable);
  });
});

describe("suggestions, the catalog and a reel", () => {
  const ITEM = { id: "kabbalah#path_letter", label: "Path letter", line: "The Hebrew letter of your path", system: "Kabbalah", group: "kabbalah", fresh: "day" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("hands on the answer's suggestions, held to their shape", async () => {
    const fetchFn = vi.fn(async () => ndjson([{ t: "result", result: { text: "x", route_state: null, cast: null, chart: true, usd: 0.02,
      suggestions: [ITEM, { id: "BAD ID", label: "x" }, { ...ITEM, id: "draw.tarot", fresh: "hour" }] } }])) as unknown as typeof fetch;
    const w = oracleWorker({ url: "http://w", secret: SECRET, fetchFn })!;
    const got = await w.answer(ASK, () => undefined);
    expect(got.suggestions!.map((s) => [s.id, s.fresh])).toEqual([["kabbalah#path_letter", "day"], ["draw.tarot", "hour"]]);
  });

  it("the catalog and a reel, signed, with what it cost; a reel that isn't one is said in words", async () => {
    let path = "";
    let sent: Record<string, unknown> = {};
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      path = new URL(url).pathname;
      sent = JSON.parse((init.body as Buffer).toString("utf8"));
      return path === "/v1/catalog" ? json({ items: [ITEM, { nope: 1 }] })
        : json({ title: "Aleph", cover: "c", pages: [{ heading: "a", body: "b" }, { heading: "c", body: "d" }, { heading: "e", body: "f" }], item: ITEM, usd: 0.0088 });
    }) as unknown as typeof fetch;
    const w = oracleWorker({ url: "http://w", secret: SECRET, fetchFn })!;
    expect(await w.catalog!()).toEqual([ITEM]);
    const r = await w.reel!({ item: ITEM.id, sky: ASK.sky!, person: { name: "Aanya" }, session: "oracle:abc", language: "hi" });
    expect(path).toBe("/v1/reel");
    expect(sent).toMatchObject({ item: "kabbalah#path_letter", session: "oracle:abc", language: "hi", birth: { lat: 19.07, name: "Aanya" } });
    expect(r).toMatchObject({ title: "Aleph", usd: 0.0088, item: ITEM });
    expect(r.pages).toHaveLength(3);
    const bad = oracleWorker({ url: "http://w", secret: SECRET, fetchFn: (async () => json({ title: "x", pages: [], item: ITEM })) as unknown as typeof fetch })!;
    await expect(bad.reel!({ item: ITEM.id, sky: ASK.sky!, session: "s" })).rejects.toThrow("couldn't be written");
    const no = oracleWorker({ url: "http://w", secret: SECRET, fetchFn: (async () => json({ code: "no_data", message: "This reading can't be made from your chart." }, 422)) as unknown as typeof fetch })!;
    await expect(no.reel!({ item: ITEM.id, sky: ASK.sky!, session: "s" })).rejects.toThrow("This reading can't be made from your chart.");
  });
});
