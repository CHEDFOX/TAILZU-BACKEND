/**
 * THE CALL LOG: HOW EVERY TRY AT A MODEL ENDED, COUNTED, FOR THE TEAM (docs/insights.md; the dashboard's "App insights").
 *
 * A door to a model says how each try went (noteCall), and this adds it up: one count per UTC DAY, DOOR, PURPOSE, MODEL, OUTCOME and the
 * provider's STATUS, with how many of those tries were not the first choice for their call, their tokens, their dollars, their
 * milliseconds and when the latest ended. It is what answers "which model is failing, how, since when, and what does each cost us".
 *
 * NOTHING HERE NAMES A PERSON OR CARRIES A WORD. No id, nothing sent, nothing answered, and never an error's message: a failure is its
 * outcome and its status. An error may be READ to tell a model that is gone from one that is busy (failureOf, saysGone), and nothing of
 * it is kept. A request this server refused to send (the person has not agreed to AI: privacy/aiGate.ts) is no try at a model, and is
 * not counted against one.
 *
 * NEVER ON THE CALL'S TIME, NEVER IN ITS WAY. noteCall is a few additions in memory and cannot throw. The counts are written every 15
 * seconds and at stop, as one batch added onto the table's rows (insight_calls_add: two servers adding together both count). A write
 * that fails is tried ONCE more with the next and then dropped: a gap in a chart, never a slower answer and never memory that grows. At
 * most MAX_KEYS different counts wait at a time; what does not fit is dropped and counted (callLogState). Days older than 180 are swept
 * daily.
 *
 * Until startCallLog (insights/publish.ts, the INSIGHTS switch) nothing is counted at all: a note is one check and a return. The table
 * is insight_calls (migration 0146); until it is run each write fails, which the log says at most once an hour.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { isAiConsentError } from "../privacy/aiGate.js";
import type { CallDay, CallNote, Door, Outcome } from "./types.js";

export const KEEP_DAYS = 180;
export const FLUSH_MS = 15_000;
/** The most different counts (day, door, purpose, model, outcome, status) kept waiting for a write. */
export const MAX_KEYS = 5_000;
const BATCH = 500;
const FIRST_SWEEP_MS = 90_000;
const SWEEP_MS = 24 * 3_600_000;
const SAY_MS = 3_600_000;

const DOORS: ReadonlySet<string> = new Set<Door>(["brain", "ask", "writer", "reader", "speech", "media"]);
const OUTCOMES: ReadonlySet<string> = new Set<Outcome>(["ok", "failed", "timeout", "empty", "gone", "invalid", "stopped", "skipped"]);

// ===================================================================== the store

export interface CallStore {
  /** Adds each row's counts onto the row of its key. */
  add(rows: CallDay[]): Promise<void>;
  /** Deletes the days before `day` ("2026-06-30"); how many rows went. */
  sweep(day: string): Promise<number>;
}

const keyOf = (r: Pick<CallDay, "day" | "door" | "purpose" | "model" | "outcome" | "status">): string =>
  `${r.day}\n${r.door}\n${r.purpose}\n${r.model}\n${r.outcome}\n${r.status}`;

const addOnto = (to: CallDay, r: CallDay): void => {
  to.calls += r.calls;
  to.fallbacks += r.fallbacks;
  to.tokens_in += r.tokens_in;
  to.tokens_out += r.tokens_out;
  to.usd += r.usd;
  to.ms_total += r.ms_total;
  if (r.last_ms > to.last_ms) to.last_ms = r.last_ms;
};

export class MemoryCallStore implements CallStore {
  rows = new Map<string, CallDay>();
  async add(rows: CallDay[]): Promise<void> {
    for (const r of rows) {
      const have = this.rows.get(keyOf(r));
      if (have) addOnto(have, r);
      else this.rows.set(keyOf(r), { ...r });
    }
  }
  async sweep(day: string): Promise<number> {
    let n = 0;
    for (const [k, r] of this.rows) if (r.day < day) { this.rows.delete(k); n += 1; }
    return n;
  }
}

class SupabaseCallStore implements CallStore {
  constructor(private readonly db: SupabaseClient) {}
  async add(rows: CallDay[]): Promise<void> {
    if (!rows.length) return;
    const { error } = await this.db.rpc("insight_calls_add", { rows });
    if (error) throw new Error(`insight_calls add: ${error.message}`);
  }
  async sweep(day: string): Promise<number> {
    const { count, error } = await this.db.from("insight_calls").delete({ count: "exact" }).lt("day", day);
    if (error) throw new Error(`insight_calls sweep: ${error.message}`);
    return count ?? 0;
  }
}

let shared: CallStore | null = null;
export function callStore(): CallStore {
  if (!shared) { const db = supabase(); shared = db ? new SupabaseCallStore(db) : new MemoryCallStore(); }
  return shared;
}
/** Tests: a store of their own. */
export function setCallStoreForTests(s: CallStore | null): void { shared = s; }

// ===================================================================== counting

let on = false;
let now: () => number = Date.now;
/** The counts not yet written, by key. */
let fresh = new Map<string, CallDay>();
/** The batch whose write failed once: tried once more with the next flush, then dropped. */
let held: CallDay[] = [];
/** Tries that were not counted (no room) or whose count was never written (two failed writes), since the log started. */
let dropped = 0;
let saidAt = 0;

/** A number that can be counted: finite and not below nothing; anything else is nothing. */
const amount = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
// eslint-disable-next-line no-control-regex
const clean = (s: unknown, max: number): string => (typeof s === "string" ? s : "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * What a door hands over. Its outcome may also be "none": no try was made at a model at all (the request was refused here, before it
 * left: the person has not agreed to AI), so there is nothing to count.
 */
export type Noted = Omit<CallNote, "outcome"> & { outcome: Outcome | "none" };

/** One try at one model, onto the count of its day. Never throws, never waits, and does nothing until the log is started. */
export function noteCall(note: Noted): void {
  if (!on) return;
  try {
    if (!note || !DOORS.has(note.door) || !OUTCOMES.has(note.outcome)) return;
    const at = now();
    const status = amount(note.status);
    const row: CallDay = {
      day: dayOf(at), door: note.door, purpose: clean(note.purpose, 60).toLowerCase() || "call", model: clean(note.model, 80) || "model",
      outcome: note.outcome as Outcome, status: status < 1000 ? Math.round(status) : 0,
      calls: 1, fallbacks: note.fallback === true ? 1 : 0, tokens_in: Math.round(amount(note.tokensIn)), tokens_out: Math.round(amount(note.tokensOut)),
      usd: amount(note.usd), ms_total: Math.round(amount(note.ms)), last_ms: at,
    };
    const key = keyOf(row);
    const have = fresh.get(key);
    if (have) addOnto(have, row);
    else if (fresh.size < MAX_KEYS) fresh.set(key, row);
    else dropped += 1;
  } catch { /* a gap in a chart, never a failed call */ }
}

/**
 * How a failed try ended, read off what was thrown: the model is GONE (saysGone), it did not answer in TIME, or it FAILED, with the
 * provider's status when the error carries one; or it was no try at all ("none": refusedHere). The error's words are read and never kept.
 */
export function failureOf(err: unknown): { outcome: "gone" | "timeout" | "failed" | "empty" | "none"; status?: number } {
  try {
    if (refusedHere(err)) return { outcome: "none" };
    const e = (err ?? {}) as { name?: unknown; status?: unknown; code?: unknown; message?: unknown };
    const msg = typeof e.message === "string" ? e.message : "";
    // Cinema's own error (cinema/openrouter.ts MediaError) names what the provider answered by a code; its status is ours, for the app.
    if (e.name === "MediaError" && typeof e.code === "string") {
      if (e.code === "gone" || GONE_WORDS.test(msg)) return { outcome: "gone", status: 404 };
      if (e.code === "failed") return { outcome: "empty" };
      const said = MEDIA_STATUS[e.code];
      return said ? { outcome: "failed", status: said } : { outcome: "failed" };
    }
    const status = typeof e.status === "number" && Number.isFinite(e.status) ? e.status
      // The speech engines' own fetches put the status in the message ("sarvam stt failed: 400 …").
      : Number(/\bfailed: ([45]\d{2})\b/.exec(msg)?.[1]) || undefined;
    if (saysGone(err)) return { outcome: "gone", ...(status !== undefined ? { status } : {}) };
    if (status === 408 || e.name === "TimeoutError" || e.name === "APIConnectionTimeoutError" || /timed? ?out|ETIMEDOUT/i.test(msg)) {
      return { outcome: "timeout", ...(status !== undefined ? { status } : {}) };
    }
    return { outcome: "failed", ...(status !== undefined ? { status } : {}) };
  } catch {
    return { outcome: "failed" };
  }
}
const GONE_WORDS = /no longer available|no provider serves|not a valid model|no endpoints found|model .* (?:not found|does not exist)/i;
const MEDIA_STATUS: Readonly<Record<string, number>> = { bad_request: 400, no_credit: 402, busy: 429, upstream: 502 };

/**
 * The provider saying a model is not there any more (retired, renamed, nobody serves it): a 404, or its words for it, the same ones the
 * writer reads (pipeline/writing/model.ts modelGone). The cause is read too, since the gateway wraps what the SDK threw.
 */
export function saysGone(err: unknown): boolean {
  try {
    for (const e of [err, (err as { cause?: unknown } | null)?.cause] as Array<{ status?: unknown; message?: unknown } | null | undefined>) {
      if (!e) continue;
      if (e.status === 404 || (typeof e.message === "string" && GONE_WORDS.test(e.message))) return true;
    }
  } catch { /* not readable: not known to be gone */ }
  return false;
}

/** The request never left this server: the person has not agreed to AI (privacy/aiGate.ts), which is no model's failing. */
export function refusedHere(err: unknown): boolean {
  try {
    return isAiConsentError(err) || isAiConsentError((err as { cause?: unknown } | null)?.cause);
  } catch {
    return false;
  }
}

/**
 * For a door that keeps its own record of a failure: what the failure really was when it was not the model failing a request. "gone":
 * the model is not there any more. "none": no request was made. Nothing: a failure, as the door's record says.
 */
export function failedAs(err: unknown): "gone" | "none" | undefined {
  return refusedHere(err) ? "none" : saysGone(err) ? "gone" : undefined;
}

/** What a door knows of a try before it ends: everything of a note but how it went. */
export type NoteStart = Omit<CallNote, "outcome" | "status" | "ms">;

/**
 * Notes how a piece of work at a model ended, when it ends, and hands back THE SAME promise: what the caller awaits, gets and catches is
 * untouched, and nothing waits for the note. `about` may be a function, asked only while the log is on (so naming the model costs a
 * door nothing when it is off, and cannot break it). `read` may say more of an answer (what it cost, or that it was empty); if it
 * throws, the try is noted as it would have been without it.
 */
export function noteWhenDone<P extends PromiseLike<unknown>>(
  work: P, about: NoteStart | (() => NoteStart), read?: (answer: Awaited<P>) => Partial<Pick<CallNote, "outcome" | "usd" | "tokensIn" | "tokensOut">> | undefined,
): P {
  if (!on) return work;
  try {
    const note = typeof about === "function" ? about() : about;
    const t0 = now();
    void work.then(
      (answer) => {
        let more: ReturnType<NonNullable<typeof read>>;
        try { more = read?.(answer as Awaited<P>); } catch { more = undefined; }
        noteCall({ ...note, outcome: "ok", ...more, ms: now() - t0 });
      },
      (err: unknown) => { noteCall({ ...note, ...failureOf(err), ms: now() - t0 }); },
    );
  } catch { /* a gap in a chart */ }
  return work;
}

/** As noteWhenDone, for work whose answer is noted elsewhere (usage/cost.ts openRouterUsd): only a failure is noted here. */
export function noteIfFails<P extends PromiseLike<unknown>>(work: P, note: NoteStart): P {
  if (!on) return work;
  try {
    const t0 = now();
    void work.then(undefined, (err: unknown) => { noteCall({ ...note, ...failureOf(err), ms: now() - t0 }); });
  } catch { /* a gap in a chart */ }
  return work;
}

/**
 * What cinema's making is filed under: a picture, a take or a sound from `model`. Said here and not in cinema/openrouter.ts, where a
 * purpose written out would read as a model being asked in words (tests/principles-sweep.test.ts looks for those).
 */
export const mediaNote = (what: "image" | "video" | "sound", model: string): NoteStart => ({ door: "media", purpose: `cinema.${what}`, model });

// --------------------------------------------------------------------- work that ends later (a take is started, then asked about)

interface Started { note: NoteStart; at: number }
const MAX_STARTED = 2_000;
const started = new Map<string, Started>();

/**
 * A piece of work that was started and will be asked about by `id` (a take's job): remembered until noteEnded, the oldest forgotten
 * first. A start that gave no id did not start: that is the provider answering with nothing, noted now.
 */
export function noteStarted(id: unknown, note: NoteStart): void {
  if (!on) return;
  try {
    if (typeof id !== "string" || !id) { noteCall({ ...note, outcome: "empty" }); return; }
    if (started.size >= MAX_STARTED && !started.has(id)) started.delete(started.keys().next().value as string);
    started.set(id, { note, at: now() });
  } catch { /* a gap in a chart */ }
}

/** How the work started under `id` ended: noted once, with how long it took. Work nobody remembers (a restart since) is not noted. */
export function noteEnded(id: string, end: Pick<CallNote, "outcome" | "status" | "usd">): void {
  if (!on) return;
  try {
    const s = started.get(id);
    if (!s) return;
    started.delete(id);
    noteCall({ ...s.note, ...end, ms: now() - s.at });
  } catch { /* a gap in a chart */ }
}

// ===================================================================== writing

/** Whether the log is counting, how many counts wait for a write, and how many tries were lost since it started. */
export function callLogState(): { on: boolean; waiting: number; held: number; dropped: number } {
  return { on, waiting: fresh.size, held: held.length, dropped };
}

const callsIn = (rows: readonly CallDay[]): number => rows.reduce((n, r) => n + r.calls, 0);

/**
 * Writes what waits. The batch that failed last time goes first: if it fails again it is dropped. Then the new counts: if they fail
 * they are held for the next flush. Returns how many rows were written. Never throws; `said` hears of a failed write.
 */
export async function flushCalls(store: CallStore = callStore(), said?: (err: unknown) => void): Promise<number> {
  const again = held;
  held = [];
  const rows = [...fresh.values()];
  fresh = new Map();
  let wrote = 0;
  for (let i = 0; i < again.length; i += BATCH) {
    const part = again.slice(i, i + BATCH);
    try { await store.add(part); wrote += part.length; } catch (err) { dropped += callsIn(part); said?.(err); }
  }
  for (let i = 0; i < rows.length; i += BATCH) {
    const part = rows.slice(i, i + BATCH);
    try { await store.add(part); wrote += part.length; } catch (err) { held.push(...part); said?.(err); }
  }
  return wrote;
}

/** Deletes the counts of days older than KEEP_DAYS. */
export function sweepCalls(store: CallStore = callStore()): Promise<number> {
  return store.sweep(dayOf(now() - KEEP_DAYS * 86_400_000));
}

/**
 * The log switched on: the doors' notes are counted, a timer writes them, a sweep keeps 180 days. Returns the stop, which writes what
 * waits one last time. A write that fails is said at most once an hour (the table not being there yet fails every one).
 */
export function startCallLog(o: { store?: CallStore; log?: { warn: (o: object, m: string) => void } } = {}): () => void {
  const store = o.store ?? callStore();
  const said = (err: unknown): void => {
    const t = now();
    if (saidAt && t - saidAt < SAY_MS) return;
    saidAt = t;
    try { o.log?.warn({ err: (err as Error)?.message, dropped }, "insights: the call log's table could not be written (said once an hour; is migration 0146 run?)"); } catch { /* the log is not ours to fix */ }
  };
  on = true;
  // One write at a time: while one is still out (a database that does not answer), the counts go on adding up in memory, up to MAX_KEYS.
  let busy = false;
  const flush = (): void => {
    if (busy) return;
    busy = true;
    void flushCalls(store, said).catch(() => undefined).finally(() => { busy = false; });
  };
  const sweep = (): void => { void sweepCalls(store).catch(said); };
  const timer = setInterval(flush, FLUSH_MS);
  timer.unref?.();
  const first = setTimeout(sweep, FIRST_SWEEP_MS);
  first.unref?.();
  const daily = setInterval(sweep, SWEEP_MS);
  daily.unref?.();
  return () => {
    clearInterval(timer);
    clearTimeout(first);
    clearInterval(daily);
    on = false;
    void flushCalls(store, said).catch(() => undefined);
  };
}

/** Tests: the clock, everything waiting forgotten, and the counting on (or off) without a timer. */
export function resetCallsForTests(clock: () => number = Date.now, counting = true): void {
  now = clock;
  fresh = new Map();
  held = [];
  started.clear();
  dropped = 0;
  saidAt = 0;
  on = counting;
}
