/**
 * THE CALL LOG (src/insights/calls.ts) AND THE DOORS THAT FEED IT:
 *
 *   - a try is counted under its UTC day, door, purpose, model, outcome and status; tries of one key add up (calls, fallbacks, tokens,
 *     dollars, milliseconds, the latest time)
 *   - what a door hands over is cleaned: a purpose of 60 characters at most, lowercased; a model of 80; counts that are not plain
 *     non-negative numbers are nothing; a door or an outcome that is not one is not counted
 *   - noteCall never throws, whatever it is handed, and counts nothing until the log is started
 *   - a flush writes what waits; a write that fails is tried once more with the next flush and then dropped, and counted as lost
 *   - no more than MAX_KEYS different counts wait; the sweep deletes days older than 180
 *   - the timer writes every 15 seconds and at stop; a table that is not there is said at most once an hour
 *   - an error is read for "gone", "timeout" and its status, and nothing of its words is kept
 *   - a request refused here because the person has not agreed to AI is no try at a model: nothing is counted
 *   - each door notes each try once: the brain's gateway, Ask's planner, the writer, the readers priced by openRouterUsd, notes, speech
 *     heard and read aloud, pictures, takes and sound
 *   - a try the device cancelled is "stopped", and an answer with no words is "empty": neither is counted as the model answering or failing
 *   - a note never changes what a call gives back or throws
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.STT_PROVIDER = "groq";
  process.env.WRITER_FALLBACK_MODELS = "w/second,w/third";
});

/** A scripted OpenRouter behind the SDK: what a model answers to a chat request, by model, and what the voice answers. */
const sdk = vi.hoisted(() => ({
  chat: new Map<string, (body: Record<string, unknown>) => unknown>(),
  speech: (_params: Record<string, unknown>): unknown => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
  asked: [] as string[],
}));
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (body: Record<string, unknown> & { model: string }) => {
          sdk.asked.push(body.model);
          const f = sdk.chat.get(body.model);
          if (!f) throw Object.assign(new Error(`${body.model} is not scripted`), { status: 500 });
          return f(body);
        },
      },
    };
    audio = { speech: { create: async (params: Record<string, unknown>) => sdk.speech(params) } };
  },
  toFile: async (b: Buffer, name: string) => ({ b, name }),
}));
vi.mock("../src/auth/supabase.js", async (orig) => ({ ...(await orig<typeof import("../src/auth/supabase.js")>()), supabase: () => null }));

/** The speech engines, scripted: what each leg answers. */
const ears = vi.hoisted(() => ({ groq: async (): Promise<unknown> => ({ text: "", durationSeconds: 0 }), openai: async (): Promise<unknown> => ({ text: "", durationSeconds: 0 }) }));
vi.mock("../src/pipeline/stt/groq.js", async (orig) => ({ ...(await orig<typeof import("../src/pipeline/stt/groq.js")>()), transcribeGroq: () => ears.groq() }));
vi.mock("../src/pipeline/stt/openai.js", async (orig) => ({ ...(await orig<typeof import("../src/pipeline/stt/openai.js")>()), transcribeOpenAI: () => ears.openai() }));

const C = await import("../src/insights/calls.js");
type CallDay = import("../src/insights/types.js").CallDay;
type CallNote = import("../src/insights/types.js").CallNote;

// 27 Dec 2026, 10:00 UTC
const NOW = Date.UTC(2026, 11, 27, 10, 0, 0);
let clock = NOW;
let store: InstanceType<typeof C.MemoryCallStore>;

beforeEach(() => {
  clock = NOW;
  store = new C.MemoryCallStore();
  C.setCallStoreForTests(store);
  C.resetCallsForTests(() => clock);
  sdk.chat.clear();
  sdk.asked.length = 0;
});
afterEach(() => { C.setCallStoreForTests(null); C.resetCallsForTests(Date.now, false); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** What is written when everything waiting is flushed, in a steady order. */
async function written(): Promise<CallDay[]> {
  await C.flushCalls(store);
  return [...store.rows.values()].sort((a, b) => `${a.day}${a.door}${a.model}${a.outcome}${a.status}`.localeCompare(`${b.day}${b.door}${b.model}${b.outcome}${b.status}`));
}
const ok = (over: Partial<CallNote> = {}): CallNote => ({ door: "brain", purpose: "talk.reply", model: "a/one", outcome: "ok", ...over });
/** Lets the notes hung on a promise run. */
const settle = async (): Promise<void> => { await new Promise((r) => setImmediate(r)); };

// ------------------------------------------------------------------ adding up

describe("adding up", () => {
  it("adds the tries of one key into one count", async () => {
    C.noteCall(ok({ tokensIn: 100, tokensOut: 20, usd: 0.001, ms: 400 }));
    clock += 5_000;
    C.noteCall(ok({ tokensIn: 50, tokensOut: 5, usd: 0.0005, ms: 100, fallback: true }));
    clock += 5_000;
    C.noteCall(ok());
    const rows = await written();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      day: "2026-12-27", door: "brain", purpose: "talk.reply", model: "a/one", outcome: "ok", status: 0,
      calls: 3, fallbacks: 1, tokens_in: 150, tokens_out: 25, ms_total: 500, last_ms: NOW + 10_000,
    });
    expect(rows[0]!.usd).toBeCloseTo(0.0015, 9);
  });

  it("keeps a count apart for each day, door, purpose, model, outcome and status", async () => {
    C.noteCall(ok());
    C.noteCall(ok({ door: "ask" }));
    C.noteCall(ok({ purpose: "talk.think" }));
    C.noteCall(ok({ model: "b/two" }));
    C.noteCall(ok({ outcome: "failed", status: 429 }));
    C.noteCall(ok({ outcome: "failed", status: 500 }));
    C.noteCall(ok({ outcome: "failed", status: 500 }));
    const rows = await written();
    expect(rows).toHaveLength(6);
    expect(rows.find((r) => r.status === 500)?.calls).toBe(2);
    expect(rows.find((r) => r.status === 429)?.calls).toBe(1);
  });

  it("files a try under the UTC day it ended in", async () => {
    clock = Date.UTC(2026, 11, 27, 23, 59, 59);
    C.noteCall(ok());
    clock += 2_000;
    C.noteCall(ok());
    expect((await written()).map((r) => [r.day, r.calls])).toEqual([["2026-12-27", 1], ["2026-12-28", 1]]);
  });

  it("counts a fallback only when the door says the model was not the first choice", async () => {
    C.noteCall(ok());
    C.noteCall(ok({ fallback: false }));
    C.noteCall(ok({ fallback: true }));
    C.noteCall(ok({ fallback: "yes" as unknown as boolean }));
    expect((await written())[0]).toMatchObject({ calls: 4, fallbacks: 1 });
  });
});

// ------------------------------------------------------------------ cleaning

describe("what a door hands over is cleaned", () => {
  it("cuts a purpose to 60 characters and lowercases it, a model to 80, and names what has none", async () => {
    C.noteCall(ok({ purpose: `  Talk.Reply\n${"x".repeat(100)}`, model: `m/${"y".repeat(200)}` }));
    C.noteCall(ok({ purpose: "", model: "   " }));
    const rows = await written();
    const long = rows.find((r) => r.model.startsWith("m/"))!;
    expect(long.purpose).toHaveLength(60);
    expect(long.purpose.startsWith("talk.reply x")).toBe(true);
    expect(long.model).toHaveLength(80);
    expect(rows.find((r) => r.model === "model")).toMatchObject({ purpose: "call" });
  });

  it("counts nothing for a number that is not a plain amount", async () => {
    C.noteCall(ok({ tokensIn: -5, tokensOut: Number.NaN, usd: Number.POSITIVE_INFINITY, ms: -1, status: -3 }));
    C.noteCall(ok({ tokensIn: "9" as unknown as number, usd: null as unknown as number, ms: 12.6, status: 99_999 }));
    expect((await written())[0]).toMatchObject({ calls: 2, tokens_in: 0, tokens_out: 0, usd: 0, ms_total: 13, status: 0 });
  });

  it("does not count a door or an outcome that is not one", async () => {
    C.noteCall(ok({ door: "kitchen" as never }));
    C.noteCall(ok({ outcome: "exploded" as never }));
    expect(await written()).toEqual([]);
  });

  it("never throws, whatever it is handed", () => {
    const bad = { get door(): never { throw new Error("no"); } };
    for (const x of [null, undefined, 7, "x", {}, [], bad, { door: "brain", outcome: "ok", purpose: { toString() { throw new Error("no"); } }, model: 5 }]) {
      expect(() => C.noteCall(x as never)).not.toThrow();
    }
    expect(() => C.noteStarted({} as never, null as never)).not.toThrow();
    expect(() => C.noteEnded(null as never, null as never)).not.toThrow();
    expect(C.failureOf({ get message(): never { throw new Error("no"); } })).toEqual({ outcome: "failed" });
    expect(C.saysGone({ get status(): never { throw new Error("no"); } })).toBe(false);
  });

  it("counts nothing until the log is started", async () => {
    C.resetCallsForTests(() => clock, false);
    C.noteCall(ok());
    const work = Promise.resolve(1);
    expect(C.noteWhenDone(work, { door: "speech", purpose: "stt", model: "m" })).toBe(work);
    expect(C.callLogState()).toMatchObject({ on: false, waiting: 0 });
    expect(await written()).toEqual([]);
  });
});

// ------------------------------------------------------------------ writing

describe("writing the counts", () => {
  it("writes what waits and starts again from nothing", async () => {
    C.noteCall(ok());
    expect(C.callLogState().waiting).toBe(1);
    expect(await C.flushCalls(store)).toBe(1);
    expect(C.callLogState()).toMatchObject({ waiting: 0, held: 0 });
    C.noteCall(ok());
    await C.flushCalls(store);
    expect([...store.rows.values()][0]).toMatchObject({ calls: 2 });
  });

  it("tries a failed write once more with the next flush, then drops it and counts what was lost", async () => {
    const failing = { add: vi.fn(async () => { throw new Error("relation \"insight_calls\" does not exist"); }), sweep: async () => 0 };
    const said: unknown[] = [];
    C.noteCall(ok());
    C.noteCall(ok());
    expect(await C.flushCalls(failing, (e) => said.push(e))).toBe(0);
    expect(C.callLogState()).toMatchObject({ waiting: 0, held: 1, dropped: 0 });
    // The second flush: the held batch fails again and is dropped (2 tries lost); what came since is held in its turn.
    C.noteCall(ok({ model: "b/two" }));
    expect(await C.flushCalls(failing, (e) => said.push(e))).toBe(0);
    expect(C.callLogState()).toMatchObject({ waiting: 0, held: 1, dropped: 2 });
    expect(said).toHaveLength(3);
    // The table is there now: the held batch is written, and nothing of the dropped one comes back.
    expect(await C.flushCalls(store)).toBe(1);
    expect([...store.rows.values()].map((r) => [r.model, r.calls])).toEqual([["b/two", 1]]);
    expect(C.callLogState()).toMatchObject({ held: 0, dropped: 2 });
  });

  it("writes a held batch when the second try works", async () => {
    let fail = true;
    const flaky = { add: async (rows: CallDay[]) => { if (fail) throw new Error("down"); await store.add(rows); }, sweep: async () => 0 };
    C.noteCall(ok({ tokensIn: 10 }));
    await C.flushCalls(flaky);
    fail = false;
    C.noteCall(ok({ tokensIn: 5 }));
    expect(await C.flushCalls(flaky)).toBe(2);
    expect([...store.rows.values()][0]).toMatchObject({ calls: 2, tokens_in: 15 });
    expect(C.callLogState().dropped).toBe(0);
  });

  it("keeps at most MAX_KEYS different counts waiting and counts what did not fit", () => {
    for (let i = 0; i < C.MAX_KEYS + 25; i += 1) C.noteCall(ok({ model: `m/${i}` }));
    C.noteCall(ok({ model: "m/0" }));
    expect(C.callLogState()).toMatchObject({ waiting: C.MAX_KEYS, dropped: 25 });
  });

  it("sweeps the days older than 180", async () => {
    const row = (day: string): CallDay => ({ day, door: "brain", purpose: "p", model: "m", outcome: "ok", status: 0, calls: 1, fallbacks: 0, tokens_in: 0, tokens_out: 0, usd: 0, ms_total: 0, last_ms: 0 });
    // 180 days before 27 Dec 2026 is 30 Jun 2026.
    await store.add([row("2026-06-29"), row("2026-06-30"), row("2026-12-27")]);
    expect(await C.sweepCalls(store)).toBe(1);
    expect([...store.rows.values()].map((r) => r.day)).toEqual(["2026-06-30", "2026-12-27"]);
  });
});

describe("the log, started", () => {
  it("writes every 15 seconds and once more at stop, and counts nothing after", async () => {
    vi.useFakeTimers();
    C.resetCallsForTests(() => clock, false);
    const stop = C.startCallLog({ store });
    expect(C.callLogState().on).toBe(true);
    C.noteCall(ok());
    await vi.advanceTimersByTimeAsync(C.FLUSH_MS - 1);
    expect(store.rows.size).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect([...store.rows.values()][0]).toMatchObject({ calls: 1 });
    C.noteCall(ok());
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect([...store.rows.values()][0]).toMatchObject({ calls: 2 });
    C.noteCall(ok());
    expect(C.callLogState()).toMatchObject({ on: false, waiting: 0 });
  });

  it("says a table that is not there at most once an hour, and sweeps after boot and daily", async () => {
    vi.useFakeTimers();
    C.resetCallsForTests(() => clock, false);
    const warned: Array<{ o: Record<string, unknown>; m: string }> = [];
    const sweeps: string[] = [];
    const missing = { add: async () => { throw new Error("Could not find the function public.insight_calls_add"); }, sweep: async (day: string) => { sweeps.push(day); return 0; } };
    const stop = C.startCallLog({ store: missing, log: { warn: (o, m) => warned.push({ o: o as Record<string, unknown>, m }) } });
    for (let i = 0; i < 20; i += 1) {
      C.noteCall(ok());
      clock += C.FLUSH_MS;
      await vi.advanceTimersByTimeAsync(C.FLUSH_MS);
    }
    expect(warned).toHaveLength(1);
    expect(warned[0]!.m).toMatch(/0146/);
    expect(sweeps).toEqual(["2026-06-30"]);
    clock += 3_600_000;
    C.noteCall(ok());
    await vi.advanceTimersByTimeAsync(C.FLUSH_MS);
    expect(warned).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(sweeps.length).toBe(2);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ------------------------------------------------------------------ reading an error

describe("how a failed try ended, read off the error", () => {
  it("is gone on a 404 or the provider's words for a model that is not there", () => {
    expect(C.failureOf({ status: 404, message: "No endpoints found for a/one." })).toEqual({ outcome: "gone", status: 404 });
    expect(C.failureOf(Object.assign(new Error("400 x-ai/foo is not a valid model ID"), { status: 400 }))).toEqual({ outcome: "gone", status: 400 });
    expect(C.saysGone(new Error("wrapped", { cause: Object.assign(new Error("no provider serves this model anymore"), { status: 400 }) }))).toBe(true);
    for (const status of [400, 401, 402, 429, 500, 503]) expect(C.saysGone({ status, message: "nope" }), String(status)).toBe(false);
  });

  it("is a timeout when nothing answered in time, and a failure with its status otherwise", () => {
    expect(C.failureOf(Object.assign(new Error("Request timed out."), { name: "APIConnectionTimeoutError" }))).toEqual({ outcome: "timeout" });
    expect(C.failureOf(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }))).toEqual({ outcome: "timeout" });
    expect(C.failureOf({ status: 408, message: "slow" })).toEqual({ outcome: "timeout", status: 408 });
    expect(C.failureOf({ status: 429, message: "busy" })).toEqual({ outcome: "failed", status: 429 });
    expect(C.failureOf(new Error("sarvam stt failed: 503 upstream"))).toEqual({ outcome: "failed", status: 503 });
    expect(C.failureOf(new Error("socket hang up"))).toEqual({ outcome: "failed" });
    expect(C.failureOf(undefined)).toEqual({ outcome: "failed" });
  });

  it("a request refused here, before it left (the person has not agreed to AI), is no try at a model", async () => {
    const { AiConsentNeeded, AI_CONSENT_CODE, AI_CONSENT_TEXT } = await import("../src/privacy/aiGate.js");
    // As a raw caller throws it, as the SDK throws the gate's 403, and wrapped as the gateway wraps what the SDK threw.
    const asSdk = Object.assign(new Error(`403 ${AI_CONSENT_TEXT}`), { status: 403, error: { code: AI_CONSENT_CODE } });
    for (const err of [new AiConsentNeeded(), asSdk, new Error("model call failed (http 403)", { cause: asSdk })]) {
      expect(C.refusedHere(err)).toBe(true);
      expect(C.failureOf(err)).toEqual({ outcome: "none" });
      expect(C.failedAs(err)).toBe("none");
    }
    expect(C.refusedHere(Object.assign(new Error("forbidden by the provider"), { status: 403 }))).toBe(false);
    expect(C.failedAs(Object.assign(new Error("forbidden by the provider"), { status: 403 }))).toBeUndefined();
    expect(C.failedAs({ status: 404 })).toBe("gone");
    C.noteCall({ door: "writer", purpose: "keybot", model: "w/one", ...C.failureOf(asSdk) });
    await expect(C.noteWhenDone(Promise.reject(asSdk), { door: "speech", purpose: "tts", model: "e/voice" })).rejects.toBe(asSdk);
    await settle();
    expect(await written()).toEqual([]);
  });

  it("reads cinema's own error by its code, as the provider's status", () => {
    const media = (code: string, message = "x", status = 502) => Object.assign(new Error(message), { name: "MediaError", code, status });
    expect(C.failureOf(media("gone", "x", 404))).toEqual({ outcome: "gone", status: 404 });
    expect(C.failureOf(media("busy", "x", 503))).toEqual({ outcome: "failed", status: 429 });
    expect(C.failureOf(media("no_credit", "x", 503))).toEqual({ outcome: "failed", status: 402 });
    expect(C.failureOf(media("bad_request", "x", 400))).toEqual({ outcome: "failed", status: 400 });
    expect(C.failureOf(media("bad_request", "kling/v9 is not a valid model ID", 400))).toEqual({ outcome: "gone", status: 404 });
    expect(C.failureOf(media("upstream"))).toEqual({ outcome: "failed", status: 502 });
    expect(C.failureOf(media("failed", "The picture did not come back."))).toEqual({ outcome: "empty" });
    expect(C.failureOf(media("too_big"))).toEqual({ outcome: "failed" });
  });
});

// ------------------------------------------------------------------ work noted when it ends

describe("work noted when it ends", () => {
  it("hands back the same promise, and notes an answer with how long it took", async () => {
    let done!: (v: { usd: number } | null) => void;
    const work = new Promise<{ usd: number } | null>((r) => { done = r; });
    const got = C.noteWhenDone(work, { door: "media", purpose: "cinema.sound", model: "g/lyria" }, (out) => (out ? { usd: out.usd } : { outcome: "empty" }));
    expect(got).toBe(work);
    clock += 1_200;
    done({ usd: 0.04 });
    expect(await got).toEqual({ usd: 0.04 });
    await settle();
    expect((await written())[0]).toMatchObject({ door: "media", purpose: "cinema.sound", model: "g/lyria", outcome: "ok", calls: 1, usd: 0.04, ms_total: 1_200 });
  });

  it("notes an answer with nothing in it as empty, and still notes when the reading of it throws", async () => {
    await C.noteWhenDone(Promise.resolve(null), { door: "media", purpose: "cinema.sound", model: "g/lyria" }, (out: { usd: number } | null) => (out ? { usd: out.usd } : { outcome: "empty" }));
    await C.noteWhenDone(Promise.resolve(1), { door: "media", purpose: "cinema.sound", model: "g/lyria" }, () => { throw new Error("no"); });
    await settle();
    expect((await written()).map((r) => [r.outcome, r.calls])).toEqual([["empty", 1], ["ok", 1]]);
  });

  it("leaves a rejection the caller's to catch, and notes it without its words", async () => {
    const boom = Object.assign(new Error("429 slow down, Aanya"), { status: 429 });
    const work = Promise.reject(boom);
    const got = C.noteWhenDone(work, { door: "speech", purpose: "tts", model: "e/voice", fallback: true });
    await expect(got).rejects.toBe(boom);
    await expect(C.noteIfFails(Promise.reject(boom), { door: "reader", purpose: "notes", model: "n/one" })).rejects.toBe(boom);
    expect(await C.noteIfFails(Promise.resolve("fine"), { door: "reader", purpose: "notes", model: "n/one" })).toBe("fine");
    await settle();
    const rows = await written();
    expect(rows.map((r) => [r.door, r.model, r.outcome, r.status, r.calls, r.fallbacks])).toEqual([
      ["reader", "n/one", "failed", 429, 1, 0], ["speech", "e/voice", "failed", 429, 1, 1],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/Aanya|slow down/);
  });

  it("notes work that was started when it is heard to have ended, once", async () => {
    C.noteStarted("job-1", { door: "media", purpose: "cinema.video", model: "k/take" });
    clock += 90_000;
    C.noteEnded("job-1", { outcome: "ok", usd: 0.5 });
    C.noteEnded("job-1", { outcome: "ok", usd: 0.5 });
    C.noteEnded("job-nobody-started", { outcome: "failed" });
    C.noteStarted(undefined, { door: "media", purpose: "cinema.video", model: "k/take" });
    expect((await written()).map((r) => [r.outcome, r.calls, r.usd, r.ms_total])).toEqual([["empty", 1, 0, 0], ["ok", 1, 0.5, 90_000]]);
  });
});

// ------------------------------------------------------------------ the doors

const answer = (text: string, usage: Record<string, unknown> = { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 }) => ({
  choices: [{ message: { content: text }, finish_reason: "stop" }], usage, provider: "Test",
});
const refuses = (status: number, message = "nope") => () => { throw Object.assign(new Error(message), { status }); };
const view = (rows: CallDay[]) => rows.map((r) => `${r.door} ${r.purpose} ${r.model} ${r.outcome} ${r.status} x${r.calls} f${r.fallbacks}`);

describe("the brain's gateway notes each try", async () => {
  const { callModel, ModelUnavailable } = await import("../src/code/brain/gateway.js");
  const { buildTierTable } = await import("../src/code/brain/tiers.js");
  const { Breakers } = await import("../src/guard/breaker.js");
  const table = buildTierTable({ tiers: JSON.stringify({ code: { models: ["a/one", "b/two", "c/three"], maxTokens: 1000, reasoning: "low", timeoutMs: 5000, usdPerMIn: 2, usdPerMOut: 10 } }) });
  type Reply = unknown | Error;
  const gate = (script: Record<string, Reply[]>, more: Record<string, unknown> = {}) => {
    const at: Record<string, number> = {};
    const client = { chat: { completions: { create: async (body: { model: string }) => {
      const list = script[body.model] ?? [new Error("not scripted")];
      const r = list[Math.min(at[body.model] ?? 0, list.length - 1)];
      at[body.model] = (at[body.model] ?? 0) + 1;
      if (r instanceof Error) throw r;
      return r;
    } } } };
    const quiet = { info: () => undefined, warn: () => undefined };
    return { client: client as never, tiers: table, fx: 88, ledger: null, log: quiet, random: () => 0.5, sleep: async () => undefined, breakers: null, now: () => clock, ...more };
  };
  const ask = (over: Record<string, unknown> = {}) => ({ tier: "code" as const, messages: [{ role: "user" as const, content: "write a haiku" }], purpose: "test.write", budget: "none" as const, ...over });

  it("an answer from the first model: ok, its tokens and what OpenRouter charged, not a fallback", async () => {
    const got = await callModel(ask(), gate({ "a/one": [answer("hi")] }));
    expect(got.text).toBe("hi");
    const rows = await written();
    expect(view(rows)).toEqual(["brain test.write a/one ok 0 x1 f0"]);
    expect(rows[0]).toMatchObject({ tokens_in: 100, tokens_out: 20, usd: 0.001 });
  });

  it("a model that is gone, one that is busy twice (its one retry), and the one that answers: each try once, the later ones as fallbacks", async () => {
    const got = await callModel(ask(), gate({
      "a/one": [Object.assign(new Error("400 a/one is not a valid model ID"), { status: 400 })],
      "b/two": [Object.assign(new Error("busy"), { status: 429 })],
      "c/three": [answer("at last")],
    }));
    expect(got.model).toBe("c/three");
    expect(view(await written())).toEqual([
      "brain test.write a/one gone 400 x1 f0",
      "brain test.write b/two failed 429 x2 f2",
      "brain test.write c/three ok 0 x1 f1",
    ]);
  });

  it("a 404 is gone, an empty answer is empty, and every model failing still throws what it threw", async () => {
    const call = callModel(ask(), gate({
      "a/one": [Object.assign(new Error("No endpoints found"), { status: 404 })],
      "b/two": [answer("   ")],
      "c/three": [{ error: { code: 503, message: "upstream" } }],
    }));
    await expect(call).rejects.toBeInstanceOf(ModelUnavailable);
    expect(view(await written())).toEqual([
      "brain test.write a/one gone 404 x1 f0",
      "brain test.write b/two empty 0 x1 f1",
      "brain test.write c/three failed 503 x2 f2",
    ]);
  });

  it("a request the person has not agreed to is not counted against any model, and fails as it did", async () => {
    const { AI_CONSENT_CODE, AI_CONSENT_TEXT } = await import("../src/privacy/aiGate.js");
    const no = Object.assign(new Error(`403 ${AI_CONSENT_TEXT}`), { status: 403, error: { code: AI_CONSENT_CODE } });
    await expect(callModel(ask(), gate({ "a/one": [no], "b/two": [no], "c/three": [no] }))).rejects.toBeInstanceOf(ModelUnavailable);
    expect(await written()).toEqual([]);
  });

  it("a model whose breaker is open is skipped, and JSON that is wrong twice is invalid", async () => {
    const breakers = new Breakers({ minCalls: 1, failureRate: 0.5, now: () => clock });
    const open = breakers.admit(["model:a/one", "provider:a"]);
    if (open.ok) breakers.failure(open.ticket);
    const got = await callModel(ask({ json: z.object({ n: z.number() }) }), gate({ "b/two": [answer("not json")], "c/three": [answer('{"n":1}')] }, { breakers }));
    expect(got.json).toEqual({ n: 1 });
    expect(view(await written())).toEqual([
      "brain test.write a/one skipped 0 x1 f0",
      "brain test.write b/two invalid 0 x1 f1",
      "brain test.write b/two ok 0 x2 f2",
      "brain test.write c/three ok 0 x1 f1",
    ]);
  });
});

describe("Ask's planner notes each try", async () => {
  const { planStream, PlannerUnavailable } = await import("../src/agent/llm.js");
  const { Breakers } = await import("../src/guard/breaker.js");
  const stream = (pieces: string[], usage?: Record<string, unknown>) => () => (async function* () {
    for (const p of pieces) yield { choices: [{ delta: { content: p } }] };
    if (usage) yield { choices: [], usage };
  })();
  const read = async (models: string[], breakers: InstanceType<typeof Breakers> | null = null): Promise<string> => {
    let text = "";
    for await (const c of planStream("sys", "u", { models, breakers })) text += c.delta;
    return text;
  };

  it("a model that refuses and the one that writes: failed with its status, then ok as a fallback with its tokens and charge", async () => {
    sdk.chat.set("a/one", refuses(503));
    sdk.chat.set("b/two", stream(["hel", "lo"], { prompt_tokens: 40, completion_tokens: 6, cost: 0.0004 }));
    expect(await read(["a/one", "b/two"])).toBe("hello");
    const rows = await written();
    expect(view(rows)).toEqual(["ask ask a/one failed 503 x1 f0", "ask ask b/two ok 0 x1 f1"]);
    expect(rows[1]).toMatchObject({ tokens_in: 40, tokens_out: 6, usd: 0.0004 });
  });

  it("a model that is gone, one that writes nothing, a breaker that is open, and nobody left: each once, and the ladder's error is thrown as before", async () => {
    const breakers = new Breakers({ minCalls: 1, failureRate: 0.5 });
    const open = breakers.admit(["model:c/three", "provider:c"]);
    if (open.ok) breakers.failure(open.ticket);
    sdk.chat.set("a/one", refuses(404, "no longer available"));
    sdk.chat.set("b/two", refuses(400, "b/two is not a valid model ID"));
    await expect(read(["a/one", "b/two", "c/three"], breakers)).rejects.toBeInstanceOf(PlannerUnavailable);
    expect(view(await written())).toEqual(["ask ask a/one gone 404 x1 f0", "ask ask b/two gone 400 x1 f1", "ask ask c/three skipped 0 x1 f1"]);
    sdk.chat.set("a/one", stream([]));
    expect(await read(["a/one"])).toBe("");
    expect(view(await written())).toContain("ask ask a/one empty 0 x1 f0");
  });

  it("a try the device cancelled is stopped, not the model's failure, and nobody else is asked", async () => {
    const device = new AbortController();
    sdk.chat.set("a/one", () => { device.abort(); throw Object.assign(new Error("Request was aborted."), { name: "APIUserAbortError" }); });
    sdk.chat.set("b/two", stream(["never"]));
    let text = "";
    for await (const c of planStream("sys", "u", { models: ["a/one", "b/two"], breakers: null, signal: device.signal })) text += c.delta;
    expect(text).toBe("");
    expect(sdk.asked).toEqual(["a/one"]);
    expect(view(await written())).toEqual(["ask ask a/one stopped 0 x1 f0"]);
  });
});

describe("the writer notes each model it tried", async () => {
  const { complete } = await import("../src/pipeline/writing/model.js");

  it("the model asked for answers: one ok, with its tokens and charge", async () => {
    sdk.chat.set("w/first", () => answer("written", { prompt_tokens: 30, completion_tokens: 9, cost: 0.0002 }));
    const res = await complete({ model: "w/first", max_tokens: 100, messages: [] });
    expect(res.choices[0]!.message.content).toBe("written");
    const rows = await written();
    expect(view(rows)).toEqual(["writer keybot w/first ok 0 x1 f0"]);
    expect(rows[0]).toMatchObject({ tokens_in: 30, tokens_out: 9, usd: 0.0002 });
  });

  it("a model that is gone and one that is down, then the one that writes: gone, failed with its status, ok as a fallback", async () => {
    sdk.chat.set("w/retired", refuses(404, "w/retired is no longer available"));
    sdk.chat.set("w/second", refuses(503));
    sdk.chat.set("w/third", () => answer("written"));
    const res = await complete({ model: "w/retired", max_tokens: 100, messages: [] });
    expect(res.choices[0]!.message.content).toBe("written");
    expect(view(await written())).toEqual(["writer keybot w/retired gone 404 x1 f0", "writer keybot w/second failed 503 x1 f1", "writer keybot w/third ok 0 x1 f1"]);
  });

  it("a request every model would refuse is noted and thrown as it was", async () => {
    const boom = Object.assign(new Error("bad request"), { status: 400 });
    sdk.chat.set("w/strict", () => { throw boom; });
    await expect(complete({ model: "w/strict", max_tokens: 100, messages: [] })).rejects.toBe(boom);
    expect(view(await written())).toEqual(["writer keybot w/strict failed 400 x1 f0"]);
  });

  it("an answer with no words is empty, and the larger try after it is noted whether it writes or fails", async () => {
    const ranOut = { choices: [{ message: { content: "" }, finish_reason: "length" }], usage: { prompt_tokens: 30, completion_tokens: 100, cost: 0.0003 } };
    let tries = 0;
    sdk.chat.set("w/first", () => ((tries += 1) === 1 ? ranOut : answer("written")));
    const res = await complete({ model: "w/first", max_tokens: 100, messages: [] });
    expect(res.choices[0]!.message.content).toBe("written");
    expect(view(await written())).toEqual(["writer keybot w/first empty 0 x1 f0", "writer keybot w/first ok 0 x1 f0"]);

    const boom = Object.assign(new Error("busy"), { status: 429 });
    tries = 0;
    sdk.chat.set("w/first", () => { if ((tries += 1) === 1) return ranOut; throw boom; });
    await expect(complete({ model: "w/first", max_tokens: 100, messages: [] })).rejects.toBe(boom);
    await settle();
    expect(view(await written())).toEqual(["writer keybot w/first empty 0 x2 f0", "writer keybot w/first failed 429 x1 f0", "writer keybot w/first ok 0 x1 f0"]);
  });
});

describe("an answer priced outside the doors is a reader's", async () => {
  const { openRouterUsd } = await import("../src/usage/cost.js");

  it("notes it under where it was for, unless the caller notes its own tries", async () => {
    expect(openRouterUsd({ usage: { prompt_tokens: 200, completion_tokens: 50, cost: 0.002 } }, { where: "plan:capture", model: "r/one" })).toBe(0.002);
    expect(openRouterUsd({ usage: { prompt_tokens: 200, completion_tokens: 50, cost: 0.002 } }, { where: "keybot", model: "r/one", noted: true })).toBe(0.002);
    expect(openRouterUsd({}, { where: "notes", model: "r/two" })).toBe(0);
    const rows = await written();
    expect(view(rows)).toEqual(["reader plan:capture r/one ok 0 x1 f0", "reader notes r/two ok 0 x1 f0"]);
    expect(rows[0]).toMatchObject({ tokens_in: 200, tokens_out: 50, usd: 0.002 });
  });
});

describe("speech notes each engine's leg", async () => {
  const { transcribe } = await import("../src/pipeline/stt.js");
  const { synthesize } = await import("../src/pipeline/tts.js");
  const { getConfig } = await import("../src/config.js");
  const { sttModelName } = await import("../src/pipeline/stt/openai.js");
  const clip = { audio: Buffer.alloc(4096), format: "wav" as const };

  it("the engine that failed and the one that heard it after: failed with its status, then ok as a fallback", async () => {
    ears.groq = async () => { throw new Error("groq stt failed: 503 unavailable"); };
    ears.openai = async () => ({ text: "", durationSeconds: 1, engine: "openai" });
    const out = await transcribe(clip);
    expect(out.text).toBe("");
    await settle();
    const cfg = getConfig();
    expect(view(await written())).toEqual([
      // OpenAI's recogniser goes through OpenRouter by default, and is noted by the name its endpoint knows it.
      `speech stt ${sttModelName(cfg.OPENAI_STT_MODEL, true)} ok 0 x1 f1`,
      `speech stt ${cfg.GROQ_STT_MODEL} failed 503 x1 f0`,
    ].sort());
    expect(sttModelName(cfg.OPENAI_STT_MODEL, true)).toBe("openai/gpt-4o-mini-transcribe");
  });

  it("an engine that hears is one ok, and what it gives back is untouched", async () => {
    const heard = { text: "", durationSeconds: 2, engine: "groq" };
    ears.groq = async () => heard;
    await transcribe(clip);
    await settle();
    expect(view(await written())).toEqual([`speech stt ${getConfig().GROQ_STT_MODEL} ok 0 x1 f0`]);
  });

  it("a read aloud is one ok on the voice's model, and a refused one is failed and thrown as it was", async () => {
    const cfg = getConfig();
    const out = await synthesize({ text: "hello", format: "mp3" });
    expect(out.audio.length).toBe(3);
    const boom = Object.assign(new Error("voice refused"), { status: 402 });
    sdk.speech = () => { throw boom; };
    await expect(synthesize({ text: "hello", format: "mp3" })).rejects.toBe(boom);
    await settle();
    expect(view(await written())).toEqual([`speech tts ${cfg.OPENROUTER_TTS_MODEL} failed 402 x1 f0`, `speech tts ${cfg.OPENROUTER_TTS_MODEL} ok 0 x1 f0`]);
  });
});

describe("pictures, takes and sound note each try", async () => {
  const M = await import("../src/cinema/openrouter.js");
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const web = (f: (url: string, init?: RequestInit) => Response) => vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: RequestInit) => f(String(url), init)));

  it("a picture: ok with its cost, empty when none came back, gone on a 404, failed with the provider's status", async () => {
    const b64 = Buffer.from("png").toString("base64");
    web(() => json(200, { data: [{ b64_json: b64 }], usage: { cost: 0.03 } }));
    expect((await M.makeImage({ model: "i/one", prompt: "a hill", aspect: "1:1" })).usd).toBe(0.03);
    web(() => json(200, { data: [] }));
    await expect(M.makeImage({ model: "i/one", prompt: "a hill", aspect: "1:1" })).rejects.toMatchObject({ code: "failed" });
    web(() => json(404, { error: { message: "No endpoints found for i/old" } }));
    await expect(M.makeImage({ model: "i/old", prompt: "a hill", aspect: "1:1" })).rejects.toMatchObject({ code: "gone" });
    web(() => json(429, { error: { message: "slow down" } }));
    await expect(M.makeImage({ model: "i/one", prompt: "a hill", aspect: "1:1" })).rejects.toMatchObject({ code: "busy" });
    await settle();
    const rows = await written();
    expect(view(rows)).toEqual([
      "media cinema.image i/old gone 404 x1 f0", "media cinema.image i/one empty 0 x1 f0", "media cinema.image i/one failed 429 x1 f0", "media cinema.image i/one ok 0 x1 f0",
    ]);
    expect(rows[3]).toMatchObject({ usd: 0.03 });
    expect(JSON.stringify(rows)).not.toMatch(/hill|slow down/);
  });

  it("a take: nothing while it runs, one note when it is heard to have ended, a refused start at once", async () => {
    const ask = { model: "v/one", prompt: "a wave", seconds: 5, res: "", aspect: "" as const, first: "", audio: false };
    web((url) => (url.endsWith("/videos") ? json(202, { id: "job-7" }) : json(200, { status: "in_progress" })));
    expect(await M.startVideo(ask)).toBe("job-7");
    expect(await M.videoStatus("job-7")).toEqual({ status: "running" });
    expect(await written()).toEqual([]);
    clock += 60_000;
    web(() => json(200, { status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-7/content"], usage: { cost: 0.4 } }));
    expect(await M.videoStatus("job-7")).toMatchObject({ status: "done", usd: 0.4 });
    expect(await M.videoStatus("job-7")).toMatchObject({ status: "done" });
    web((url) => (url.endsWith("/videos") ? json(202, { id: "job-8" }) : json(200, { status: "failed", error: "the model refused the prompt about Aanya" })));
    await M.startVideo(ask);
    expect(await M.videoStatus("job-8")).toMatchObject({ status: "failed" });
    web(() => json(402, {}));
    await expect(M.startVideo(ask)).rejects.toMatchObject({ code: "no_credit" });
    web(() => json(202, {}));
    await expect(M.startVideo(ask)).rejects.toMatchObject({ code: "failed" });
    await settle();
    const rows = await written();
    expect(view(rows)).toEqual([
      "media cinema.video v/one empty 0 x1 f0", "media cinema.video v/one failed 0 x1 f0", "media cinema.video v/one failed 402 x1 f0", "media cinema.video v/one ok 0 x1 f0",
    ]);
    expect(rows[3]).toMatchObject({ usd: 0.4, ms_total: 60_000 });
    expect(JSON.stringify(rows)).not.toMatch(/Aanya|wave/);
  });

  it("sound: ok with its cost, empty when no sound came, failed when refused", async () => {
    const sse = (body: string, status = 200) => new Response(body, { status });
    const sound = Buffer.from("mp3").toString("base64");
    web(() => sse(`data: ${JSON.stringify({ choices: [{ delta: { audio: { data: sound } } }], usage: { cost: 0.05 } })}\n\ndata: [DONE]\n`));
    expect((await M.makeMusic("strings", 20))?.usd).toBe(0.05);
    web(() => sse("data: [DONE]\n"));
    expect(await M.makeSound("rain", 10)).toBeNull();
    web(() => sse(JSON.stringify({ error: { message: "bad" } }), 500));
    await expect(M.makeMusic("strings", 60)).rejects.toMatchObject({ code: "upstream" });
    await settle();
    expect(view(await written())).toEqual([
      "media cinema.sound google/lyria-3-clip-preview empty 0 x1 f0", "media cinema.sound google/lyria-3-clip-preview ok 0 x1 f0", "media cinema.sound google/lyria-3-pro-preview failed 502 x1 f0",
    ]);
  });
});
