/**
 * WHAT THE SERVER TELLS THE TEAM, SWITCHED ON (src/insights/publish.ts):
 *
 *   - the map is written shortly after boot and every six hours, as the one row of its app, built fresh each time
 *   - the call log starts with it and stops with it; the one stop clears every timer and writes the counts a last time
 *   - a map that cannot be built or written is one line of the log and the next try, never an error out of here
 *   - with no Supabase nothing is started and nothing is counted
 *   - the real store writes the row insight_manifest (app, body, at_ms), replacing the app's row
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

/** The database, when a test gives one: what was upserted where. */
const db = vi.hoisted(() => ({ client: null as unknown, writes: [] as Array<{ table: string; row: Record<string, unknown>; o: unknown }>, error: null as { message: string } | null }));
vi.mock("../src/auth/supabase.js", async (orig) => ({ ...(await orig<typeof import("../src/auth/supabase.js")>()), supabase: () => db.client }));
/** The map's builder is another file's work: here it is a small map that says when it was built, or a builder that breaks. */
const map = vi.hoisted(() => ({ built: [] as number[], breaks: false }));
vi.mock("../src/insights/manifest.js", () => ({
  buildManifest: (now: number = Date.now()) => {
    if (map.breaks) throw new Error("a setting could not be read");
    map.built.push(now);
    return { v: 1, app: "x0", name: "X0 Bot", version: "9.9.9", atMs: now, usdInr: 88, areas: [], slots: [], parts: [], prices: { sttUsdPerMinute: {}, ttsUsdPerMChars: 15, unlisted: { usdPerMIn: 3, usdPerMOut: 15 } }, plans: { freeForAll: false, freeMonthUsd: 3, liteMonthUsd: 0, eliteMonthUsd: 0 }, callLog: true };
  },
}));

const P = await import("../src/insights/publish.js");
const C = await import("../src/insights/calls.js");

const NOW = Date.UTC(2026, 11, 27, 10, 0, 0);
let store: InstanceType<typeof P.MemoryManifestStore>;
let calls: InstanceType<typeof C.MemoryCallStore>;
let warned: Array<{ o: Record<string, unknown>; m: string }>;
const log = { warn: (o: object, m: string) => { warned.push({ o: o as Record<string, unknown>, m }); } };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  store = new P.MemoryManifestStore();
  calls = new C.MemoryCallStore();
  warned = [];
  map.built.length = 0;
  map.breaks = false;
  db.client = null;
  db.writes.length = 0;
  db.error = null;
  C.resetCallsForTests(Date.now, false);
  C.setCallStoreForTests(null);
  P.setManifestStoreForTests(undefined);
});
afterEach(() => { vi.useRealTimers(); C.resetCallsForTests(Date.now, false); C.setCallStoreForTests(null); P.setManifestStoreForTests(undefined); });

describe("the map", () => {
  it("is written shortly after boot and every six hours, built fresh each time", async () => {
    const stop = P.startInsights({ log, store, calls });
    expect(store.puts).toBe(0);
    await vi.advanceTimersByTimeAsync(P.FIRST_MAP_MS - 1);
    expect(store.puts).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.puts).toBe(1);
    expect(store.last).toMatchObject({ v: 1, app: "x0", atMs: NOW + P.FIRST_MAP_MS });
    await vi.advanceTimersByTimeAsync(P.MAP_EVERY_MS);
    expect(store.puts).toBe(2);
    expect(store.last!.atMs).toBe(NOW + P.MAP_EVERY_MS);
    await vi.advanceTimersByTimeAsync(P.MAP_EVERY_MS);
    expect(store.puts).toBe(3);
    expect(map.built).toHaveLength(3);
    stop();
  });

  it("that cannot be built or written is one line of the log and the next try, never an error", async () => {
    map.breaks = true;
    const stop = P.startInsights({ log, store, calls, firstMs: 10, everyMs: 1_000 });
    await vi.advanceTimersByTimeAsync(10);
    expect(store.puts).toBe(0);
    expect(warned).toHaveLength(1);
    expect(warned[0]!.m).toMatch(/map was not written/);
    map.breaks = false;
    const refusing = { put: vi.fn(async () => { throw new Error("relation \"insight_manifest\" does not exist"); }) };
    expect(await P.publishManifest(refusing, log)).toBe(false);
    expect(warned).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.puts).toBe(1);
    expect(await P.publishManifest(store, log, 42)).toBe(true);
    expect(store.last!.atMs).toBe(42);
    stop();
  });

  it("is not written twice at once when a write is slow", async () => {
    let release!: () => void;
    const slow = { puts: 0, put: vi.fn(async () => { slow.puts += 1; await new Promise<void>((r) => { release = r; }); }) };
    const stop = P.startInsights({ log, store: slow, calls, firstMs: 10, everyMs: 100 });
    await vi.advanceTimersByTimeAsync(10 + 500);
    expect(slow.puts).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(100);
    expect(slow.puts).toBe(2);
    release();
    stop();
  });
});

describe("the call log starts and stops with it", () => {
  it("counts from the start, writes on its timer, and the one stop clears every timer and writes what waits", async () => {
    expect(C.callLogState().on).toBe(false);
    const stop = P.startInsights({ log, store, calls });
    expect(C.callLogState().on).toBe(true);
    C.noteCall({ door: "brain", purpose: "talk.reply", model: "a/one", outcome: "ok" });
    await vi.advanceTimersByTimeAsync(C.FLUSH_MS);
    expect([...calls.rows.values()][0]).toMatchObject({ day: "2026-12-27", calls: 1 });
    C.noteCall({ door: "brain", purpose: "talk.reply", model: "a/one", outcome: "ok" });
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect([...calls.rows.values()][0]).toMatchObject({ calls: 2 });
    expect(C.callLogState().on).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    const puts = store.puts;
    await vi.advanceTimersByTimeAsync(P.MAP_EVERY_MS * 2);
    expect(store.puts).toBe(puts);
  });
});

describe("with no Supabase", () => {
  it("starts nothing, counts nothing, and its stop is safe to call", async () => {
    expect(P.manifestStore()).toBeNull();
    const stop = P.startInsights({ log });
    expect(vi.getTimerCount()).toBe(0);
    expect(C.callLogState().on).toBe(false);
    C.noteCall({ door: "brain", purpose: "talk.reply", model: "a/one", outcome: "ok" });
    expect(C.callLogState().waiting).toBe(0);
    await vi.advanceTimersByTimeAsync(P.MAP_EVERY_MS);
    expect(map.built).toHaveLength(0);
    expect(() => stop()).not.toThrow();
    expect(warned).toHaveLength(0);
  });

  it("a test's own store, or none, takes the real one's place", () => {
    P.setManifestStoreForTests(store);
    expect(P.manifestStore()).toBe(store);
    P.setManifestStoreForTests(null);
    expect(P.manifestStore()).toBeNull();
  });
});

describe("with Supabase", () => {
  const client = () => ({
    from: (table: string) => ({ upsert: async (row: Record<string, unknown>, o: unknown) => { db.writes.push({ table, row, o }); return { error: db.error }; } }),
    rpc: async () => ({ error: null }),
  });

  it("writes the map as the app's one row, with when this server wrote it", async () => {
    db.client = client();
    const stop = P.startInsights({ log, calls });
    await vi.advanceTimersByTimeAsync(P.FIRST_MAP_MS);
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0]).toMatchObject({ table: "insight_manifest", row: { app: "x0", at_ms: NOW + P.FIRST_MAP_MS }, o: { onConflict: "app" } });
    expect(db.writes[0]!.row.body).toMatchObject({ v: 1, app: "x0", version: "9.9.9", atMs: NOW + P.FIRST_MAP_MS });
    stop();
  });

  it("says so once when the table refuses, and goes on", async () => {
    db.client = client();
    db.error = { message: "relation \"public.insight_manifest\" does not exist" };
    const stop = P.startInsights({ log, calls, firstMs: 10 });
    await vi.advanceTimersByTimeAsync(10);
    expect(warned).toHaveLength(1);
    expect(warned[0]!.o.err).toMatch(/insight_manifest/);
    stop();
  });
});
