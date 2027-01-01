/**
 * THE TOKEN LOG: EVERY MODEL CALL A PERSON'S USE MADE, AS TOKENS, FOR THE USAGE PAGE (screens/you/tokens.ts, docs/tokens.md).
 *
 * One row a call: whose, when, the TASK it was for, the REQUEST it was part of, why (its purpose), the model, and the tokens: read (in),
 * written (out), of those read how many came from the provider's cache, of those written how many were thinking. Never a word of what was
 * sent or answered.
 *
 *   TASK      a Xode job is a task of its own ("job:<id>", named by what was asked); anything else is the part of X0 Bot it was for
 *             ("f:cinema", "Cinema"), from the call's purpose (taskOf)
 *   REQUEST   what one tap or one message set off: the app's request (its id from the request's cost tally, usage/cost.ts), one step of a
 *             job ("job:<id>:<step>"), or for work with neither, the purpose and the minute it ran in
 *
 * Where it comes from: the brain's gateway (code/brain/gateway.ts) after each call, and every OpenRouter call outside it through
 * usage/cost.ts openRouterUsd (Keylessbord, notes) and agent/llm.ts (the old Ask). A call whose person is not known yet (a request that
 * names its person later) waits for it, up to two minutes.
 *
 * Rows are written in batches (every few seconds, or 200 at a time), never on the call's own time; a write that fails is dropped, not
 * retried: a gap in a list, never a slower answer. They are kept 90 days (sweep). The table is token_uses (migration 0125); with no
 * Supabase, memory.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { currentTally, setTokenListener } from "./cost.js";

export const KEEP_DAYS = 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const READ_MAX = 20_000;
const FLUSH_MS = 4_000;
const BATCH = 200;
const WAIT_FOR_PERSON_MS = 120_000;

export interface TokenUse {
  [k: string]: unknown;
  id: string;
  user_id: string;
  at_ms: number;
  task_key: string;
  task_label: string;
  request_id: string;
  purpose: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  tokens_cached: number;
  tokens_reasoning: number;
}

// ===================================================================== what a call was for

/** The parts of X0 Bot, by the first word of a call's purpose. */
export const PARTS: Array<[RegExp, string, string]> = [
  [/^cinema\.watch\b/, "watch", "Video checks"],
  [/^cinema\b/, "cinema", "Cinema"],
  [/^(code|work|agent|flow|care|team)\b/, "xode", "Xode"],
  [/^(ask|front|classify|user)\b/, "ask", "Ask"],
  [/^talk\b/, "talk", "Talk"],
  [/^bot\b/, "bots", "Your bots"],
  [/^wall\b/, "wall", "Wall"],
  [/^artifact\b/, "artifacts", "Artifacts"],
  [/^(site|discover)/, "sites", "Sites"],
  [/^lingo/, "lingo", "Lingo"],
  [/^notes\b/, "notes", "Notes"],
  [/^(meet|rooms?)\b/, "meetings", "Meetings"],
  [/^oracle\b/, "oracle", "Chamen"],
  [/^keybot\b/, "keybot", "Keylessbord"],
  [/^(plan|nudj)/, "plan", "Nudj"],
  [/^screen\b/, "screens", "Screens"],
  [/^widget\b/, "widget", "Widget"],
  [/^portrait\b/, "portrait", "Your portrait"],
];

/** The task a call was for: its job, or the part of X0 Bot. */
export function taskOf(purpose: string, job?: { id: string; label?: string }): { key: string; label: string } {
  if (job?.id) return { key: `job:${job.id}`, label: job.label?.trim() ? `Xode: ${oneLine(job.label, 70)}` : "Xode job" };
  const p = purpose.toLowerCase();
  for (const [re, key, label] of PARTS) if (re.test(p)) return { key: `f:${key}`, label };
  return { key: "f:other", label: "Other" };
}

/** What a call did, in words, from its purpose: "cinema.watch.describe" -> "Watch describe". */
export function stepWords(purpose: string): string {
  const words = purpose.replace(/[._-]+/g, " ").trim().split(/\s+/);
  const rest = words.length > 1 ? words.slice(1) : words;
  const s = rest.join(" ");
  return s ? s[0]!.toUpperCase() + s.slice(1) : "A call";
}

const oneLine = (s: string, n: number): string => {
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const count = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : 0);

// ===================================================================== the store

export interface TokenStore {
  insert(rows: TokenUse[]): Promise<void>;
  /** The person's rows at or after `since`, newest first, at most READ_MAX; only those of one task or one request when asked. */
  since(userId: string, since: number, o?: { task?: string; request?: string }): Promise<TokenUse[]>;
  sweep(before: number): Promise<number>;
}

export class MemoryTokenStore implements TokenStore {
  rows: TokenUse[] = [];
  async insert(rows: TokenUse[]): Promise<void> { this.rows.push(...rows); if (this.rows.length > 100_000) this.rows.splice(0, this.rows.length - 100_000); }
  async since(userId: string, since: number, o: { task?: string; request?: string } = {}): Promise<TokenUse[]> {
    return this.rows.filter((r) => r.user_id === userId && r.at_ms >= since && (!o.task || r.task_key === o.task) && (!o.request || r.request_id === o.request))
      .sort((a, b) => b.at_ms - a.at_ms).slice(0, READ_MAX);
  }
  async sweep(before: number): Promise<number> { const n = this.rows.length; this.rows = this.rows.filter((r) => r.at_ms >= before); return n - this.rows.length; }
}

class SupabaseTokenStore implements TokenStore {
  constructor(private readonly db: SupabaseClient) {}
  async insert(rows: TokenUse[]): Promise<void> {
    // Only accounts: a hand-minted desktop token's "static-…" id is no user in auth.users, and one such row would fail the whole batch.
    const real = rows.filter((r) => UUID.test(r.user_id));
    if (!real.length) return;
    const { error } = await this.db.from("token_uses").insert(real);
    if (error) throw new Error(`token_uses insert: ${error.message}`);
  }
  async since(userId: string, since: number, o: { task?: string; request?: string } = {}): Promise<TokenUse[]> {
    let q = this.db.from("token_uses").select("*").eq("user_id", userId).gte("at_ms", since);
    if (o.task) q = q.eq("task_key", o.task);
    if (o.request) q = q.eq("request_id", o.request);
    const { data, error } = await q.order("at_ms", { ascending: false }).limit(READ_MAX);
    if (error) throw new Error(`token_uses read: ${error.message}`);
    return (data ?? []) as TokenUse[];
  }
  async sweep(before: number): Promise<number> {
    const { data, error } = await this.db.from("token_uses").delete().lt("at_ms", before).select("id");
    if (error) throw new Error(`token_uses sweep: ${error.message}`);
    return data?.length ?? 0;
  }
}

let shared: TokenStore | null = null;
export function tokenStore(): TokenStore {
  if (!shared) { const db = supabase(); shared = db ? new SupabaseTokenStore(db) : new MemoryTokenStore(); }
  return shared;
}
/** Tests: a store of their own. */
export function setTokenStoreForTests(s: TokenStore | null): void { shared = s; }

// ===================================================================== recording

export interface CallTokens {
  /** Whose: given by the gateway; else the request's, once it is known. */
  userId?: string;
  purpose: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cached?: number;
  reasoning?: number;
  /** A Xode job's call: its id, what was asked (the task's name) and which step. */
  job?: { id: string; label?: string; step?: number };
}

interface Pending { row: Omit<TokenUse, "user_id">; userId?: string; tally: { readonly userId?: string } | null; queued: number }
let queue: Pending[] = [];
let timer: NodeJS.Timeout | null = null;
let now: () => number = Date.now;

/** One model call's tokens, onto the log. Never throws and never waits. */
export function recordTokens(c: CallTokens): void {
  try {
    const tin = count(c.tokensIn), tout = count(c.tokensOut);
    if (!tin && !tout) return;
    const tally = c.job ? null : currentTally();
    const at = now();
    const task = taskOf(c.purpose, c.job);
    const request = c.job ? `job:${c.job.id}:${c.job.step ?? 0}` : tally ? `r:${tally.rid}` : `bg:${task.key}:${Math.floor(at / 60_000)}`;
    queue.push({
      row: {
        id: randomUUID(), at_ms: at, task_key: task.key, task_label: task.label, request_id: request.slice(0, 120), purpose: oneLine(c.purpose, 60) || "call",
        model: oneLine(c.model, 80) || "model", tokens_in: tin, tokens_out: tout, tokens_cached: Math.min(count(c.cached), tin), tokens_reasoning: Math.min(count(c.reasoning), tout),
      },
      ...(c.userId ? { userId: c.userId } : {}), tally, queued: at,
    });
    if (queue.length >= BATCH) void flushTokens();
  } catch { /* a gap in a list, never a failed call */ }
}

/** Writes what is ready: rows whose person is known. Rows still waiting for theirs stay, up to two minutes. */
export async function flushTokens(store: TokenStore = tokenStore()): Promise<number> {
  const t = now();
  const ready: TokenUse[] = [];
  const keep: Pending[] = [];
  for (const p of queue) {
    const userId = p.userId ?? p.tally?.userId;
    if (userId) ready.push({ ...p.row, user_id: userId } as TokenUse);
    else if (t - p.queued < WAIT_FOR_PERSON_MS) keep.push(p);
  }
  queue = keep;
  for (let i = 0; i < ready.length; i += BATCH) await store.insert(ready.slice(i, i + BATCH)).catch(() => undefined);
  return ready.length;
}

/** The log switched on: OpenRouter calls outside the gateway feed it, a timer writes it, a daily sweep keeps 90 days. Returns the stop. */
export function startTokenLog(o: { store?: TokenStore; log?: { warn: (o: object, m: string) => void } } = {}): () => void {
  const store = o.store ?? tokenStore();
  setTokenListener((t) => recordTokens({ ...t }));
  timer = setInterval(() => { void flushTokens(store); }, FLUSH_MS);
  timer.unref?.();
  const sweep = setInterval(() => {
    void store.sweep(now() - KEEP_DAYS * 86_400_000).catch((err) => o.log?.warn({ err: (err as Error)?.message }, "tokens: sweep failed"));
  }, 24 * 3_600_000);
  sweep.unref?.();
  return () => { if (timer) clearInterval(timer); clearInterval(sweep); setTokenListener(null); void flushTokens(store); };
}

/** Tests: the clock, and the queue emptied. */
export function resetTokensForTests(clock: () => number = Date.now): void { now = clock; queue = []; }

// ===================================================================== reading

export interface Totals { tokens: number; tokensIn: number; tokensOut: number; calls: number }
export interface TaskSum extends Totals { key: string; label: string; requests: number; lastMs: number }
export interface RequestSum extends Totals { id: string; firstMs: number; lastMs: number; what: string; models: string[] }
export interface CallLine { atMs: number; what: string; model: string; tokensIn: number; tokensOut: number; cached: number; reasoning: number }

const totals = (rows: readonly TokenUse[]): Totals => {
  let i = 0, o = 0;
  for (const r of rows) { i += r.tokens_in; o += r.tokens_out; }
  return { tokens: i + o, tokensIn: i, tokensOut: o, calls: rows.length };
};

/** The start of today and of this month, in the person's time zone (offset in minutes east of UTC). */
export function windowsOf(at: number, tzMinutes: number): { day: number; month: number } {
  const local = new Date(at + tzMinutes * 60_000);
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - tzMinutes * 60_000;
  const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - tzMinutes * 60_000;
  return { day, month };
}

/** Today, this month, and the month's tasks, the biggest first. */
export async function tokenSummary(userId: string, tzMinutes: number, store: TokenStore = tokenStore()): Promise<{ today: Totals; month: Totals; tasks: TaskSum[]; capped: boolean }> {
  const w = windowsOf(now(), tzMinutes);
  const rows = await store.since(userId, w.month);
  const by = new Map<string, TokenUse[]>();
  for (const r of rows) (by.get(r.task_key) ?? by.set(r.task_key, []).get(r.task_key)!).push(r);
  const tasks = [...by.entries()].map(([key, rs]) => ({
    key, label: rs[0]!.task_label, ...totals(rs), requests: new Set(rs.map((r) => r.request_id)).size, lastMs: Math.max(...rs.map((r) => r.at_ms)),
  })).sort((a, b) => b.tokens - a.tokens);
  return { today: totals(rows.filter((r) => r.at_ms >= w.day)), month: totals(rows), tasks, capped: rows.length >= READ_MAX };
}

/** One task this month: its totals and its requests, the newest first. */
export async function tokenTask(userId: string, key: string, tzMinutes: number, store: TokenStore = tokenStore()): Promise<{ key: string; label: string; total: Totals; requests: RequestSum[] } | null> {
  const rows = await store.since(userId, windowsOf(now(), tzMinutes).month, { task: key });
  if (!rows.length) return null;
  const by = new Map<string, TokenUse[]>();
  for (const r of rows) (by.get(r.request_id) ?? by.set(r.request_id, []).get(r.request_id)!).push(r);
  const requests = [...by.entries()].map(([id, rs]) => {
    const first = rs.reduce((a, b) => (b.at_ms < a.at_ms ? b : a));
    return { id, ...totals(rs), firstMs: first.at_ms, lastMs: Math.max(...rs.map((r) => r.at_ms)), what: stepWords(first.purpose), models: [...new Set(rs.map((r) => r.model))].slice(0, 4) };
  }).sort((a, b) => b.lastMs - a.lastMs);
  return { key, label: rows[0]!.task_label, total: totals(rows), requests };
}

/** One request: its calls in the order they were made. Up to 90 days back. */
export async function tokenRequest(userId: string, id: string, store: TokenStore = tokenStore()): Promise<{ id: string; taskKey: string; taskLabel: string; total: Totals; calls: CallLine[] } | null> {
  const rows = await store.since(userId, now() - KEEP_DAYS * 86_400_000, { request: id });
  if (!rows.length) return null;
  const calls = [...rows].sort((a, b) => a.at_ms - b.at_ms).map((r) => ({
    atMs: r.at_ms, what: stepWords(r.purpose), model: r.model, tokensIn: r.tokens_in, tokensOut: r.tokens_out, cached: r.tokens_cached, reasoning: r.tokens_reasoning,
  }));
  return { id, taskKey: rows[0]!.task_key, taskLabel: rows[0]!.task_label, total: totals(rows), calls };
}
