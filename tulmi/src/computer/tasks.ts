/**
 * WHAT THE PHONE ASKED THE COMPUTER TO DO (migrations 0143 and 0148, computer_tasks), with a memory twin for tests and a server with no
 * Supabase. The service around it is service.ts; the phone's words become one here in intent.ts.
 *
 * NOTHING STAYS OPEN FOR EVER (overOf). A computer that is never turned on again never says so, and neither does a run that nobody answered: a task that has stood
 * still too long is over, and whoever reads the list writes that down (settleTasks). So it stops counting against how many may wait at once, it does not start on a
 * computer weeks after everybody forgot it, and Activities never says "working" of something nothing is happening to.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";

export type ComputerTaskState = "waiting" | "starting" | "running" | "done" | "needs" | "failed" | "cancelled";
export const OPEN_STATES: readonly ComputerTaskState[] = ["waiting", "starting", "running"];

export interface ComputerTask {
  id: string;
  userId: string;
  goal: string;
  source: "phone" | "desktop" | "web";
  /** They asked for Blip himself there (migration 0148): he comes out for it. Otherwise it is done quietly. */
  blip?: boolean;
  state: ComputerTaskState;
  runId: string | null;
  result: string;
  why: string;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  updatedAt: number;
}
export type ComputerTaskPatch = Partial<Pick<ComputerTask, "state" | "runId" | "result" | "why" | "startedAt" | "endedAt">>;

const HOUR = 3_600_000;
/** A Go is bound to the next Ask run within this long; after it, the task goes back to waiting. */
export const START_MS = 2 * 60_000;
/** A computer that has not taken it in a week is not going to. */
export const WAIT_MS = 7 * 24 * HOUR;
/** No run on a computer goes on for this long: its end was never told (it asked something there that nobody answered, or the machine was shut). */
export const RUN_MS = 3 * HOUR;

/** What a task that has stood still really is by now; null: as it says. Pure. */
export function overOf(t: Pick<ComputerTask, "state" | "createdAt" | "updatedAt"> & { startedAt?: number | null }, now: number): ComputerTaskPatch | null {
  if (t.state === "running") return now - t.updatedAt >= RUN_MS ? { state: "failed", why: "lost", endedAt: t.updatedAt } : null;
  // A Go that no Ask run took up in time (the window was private, the machine locked) is waiting again.
  const back = t.state === "starting" && now - (t.startedAt ?? t.updatedAt) > START_MS;
  if (t.state !== "waiting" && !back) return null;
  if (now - t.createdAt >= WAIT_MS) return { state: "failed", why: "expired", endedAt: t.createdAt + WAIT_MS };
  return back ? { state: "waiting", startedAt: null, why: "it did not start" } : null;
}

/** These tasks as they stand now, what has changed written down on the way. Given back right even where it could not be written. */
export function settleTasks(store: Pick<ComputerTaskStore, "move">, tasks: readonly ComputerTask[], now: number): Promise<ComputerTask[]> {
  return Promise.all(tasks.map(async (t) => {
    const over = overOf(t, now);
    if (!over) return t;
    return await store.move(t.userId, t.id, [t.state], over, now).catch(() => null) ?? { ...t, ...over };
  }));
}

export interface ComputerTaskStore {
  add(t: ComputerTask): Promise<void>;
  get(userId: string, id: string): Promise<ComputerTask | null>;
  /** The person's tasks in these states, oldest first. */
  list(userId: string, states: readonly ComputerTaskState[], limit?: number): Promise<ComputerTask[]>;
  /** The person's latest tasks, whatever became of them, newest first (Activities). */
  recent(userId: string, limit?: number): Promise<ComputerTask[]>;
  /** Moved on only from one of `from`: false when it had moved already (two computers, two presses). */
  move(userId: string, id: string, from: readonly ComputerTaskState[], patch: ComputerTaskPatch, now: number): Promise<ComputerTask | null>;
}

export class MemoryComputerTaskStore implements ComputerTaskStore {
  private rows = new Map<string, ComputerTask>();
  async add(t: ComputerTask) { this.rows.set(t.id, structuredClone(t)); }
  async get(userId: string, id: string) { const t = this.rows.get(id); return t && t.userId === userId ? structuredClone(t) : null; }
  async list(userId: string, states: readonly ComputerTaskState[], limit = 50) {
    return [...this.rows.values()].filter((t) => t.userId === userId && states.includes(t.state))
      .sort((a, b) => a.createdAt - b.createdAt).slice(0, limit).map((t) => structuredClone(t));
  }
  async recent(userId: string, limit = 20) {
    return [...this.rows.values()].filter((t) => t.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((t) => structuredClone(t));
  }
  async move(userId: string, id: string, from: readonly ComputerTaskState[], patch: ComputerTaskPatch, now: number) {
    const t = this.rows.get(id);
    if (!t || t.userId !== userId || !from.includes(t.state)) return null;
    const next = { ...t, ...patch, updatedAt: now };
    this.rows.set(id, next);
    return structuredClone(next);
  }
}

const TABLE = "computer_tasks";
interface Row {
  id: string; user_id: string; goal: string; source: ComputerTask["source"]; blip?: boolean; state: ComputerTaskState; run_id: string | null;
  result: string; why: string; created_at: string; started_at: string | null; ended_at: string | null; updated_at: string;
}
const ms = (s: string | null) => (s ? Date.parse(s) : null);
const iso = (n: number | null | undefined) => (n === null || n === undefined ? null : new Date(n).toISOString());
const fromRow = (r: Row): ComputerTask => ({
  id: r.id, userId: r.user_id, goal: r.goal, source: r.source, ...(r.blip ? { blip: true } : {}), state: r.state, runId: r.run_id, result: r.result ?? "", why: r.why ?? "",
  createdAt: Date.parse(r.created_at), startedAt: ms(r.started_at), endedAt: ms(r.ended_at), updatedAt: Date.parse(r.updated_at),
});
function toRow(p: ComputerTaskPatch): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (p.state !== undefined) o.state = p.state;
  if (p.runId !== undefined) o.run_id = p.runId;
  if (p.result !== undefined) o.result = p.result.slice(0, 1000);
  if (p.why !== undefined) o.why = p.why.slice(0, 300);
  if (p.startedAt !== undefined) o.started_at = iso(p.startedAt);
  if (p.endedAt !== undefined) o.ended_at = iso(p.endedAt);
  return o;
}

export class SupabaseComputerTaskStore implements ComputerTaskStore {
  constructor(private readonly sb: SupabaseClient) {}
  async add(t: ComputerTask) {
    const row = { id: t.id, user_id: t.userId, goal: t.goal, source: t.source, ...toRow(t), created_at: iso(t.createdAt), updated_at: iso(t.updatedAt) };
    let { error } = await this.sb.from(TABLE).insert({ ...row, ...(t.blip ? { blip: true } : {}) });
    // 0148 not run yet: the task matters more than Blip coming out for it.
    if (error && t.blip && (error.code === "42703" || error.code === "PGRST204")) ({ error } = await this.sb.from(TABLE).insert(row));
    if (error) throw new Error(`${TABLE}: add failed: ${error.message}`);
  }
  async get(userId: string, id: string) {
    const { data, error } = await this.sb.from(TABLE).select("*").eq("user_id", userId).eq("id", id).maybeSingle<Row>();
    if (error) throw new Error(`${TABLE}: read failed: ${error.message}`);
    return data ? fromRow(data) : null;
  }
  async list(userId: string, states: readonly ComputerTaskState[], limit = 50) {
    const { data, error } = await this.sb.from(TABLE).select("*").eq("user_id", userId).in("state", [...states])
      .order("created_at", { ascending: true }).limit(limit);
    if (error) throw new Error(`${TABLE}: list failed: ${error.message}`);
    return ((data ?? []) as Row[]).map(fromRow);
  }
  async recent(userId: string, limit = 20) {
    const { data, error } = await this.sb.from(TABLE).select("*").eq("user_id", userId)
      .order("created_at", { ascending: false }).limit(limit);
    if (error) throw new Error(`${TABLE}: list failed: ${error.message}`);
    return ((data ?? []) as Row[]).map(fromRow);
  }
  async move(userId: string, id: string, from: readonly ComputerTaskState[], patch: ComputerTaskPatch, now: number) {
    const { data, error } = await this.sb.from(TABLE).update({ ...toRow(patch), updated_at: iso(now) })
      .eq("user_id", userId).eq("id", id).in("state", [...from]).select("*").maybeSingle<Row>();
    if (error) throw new Error(`${TABLE}: update failed: ${error.message}`);
    return data ? fromRow(data) : null;
  }
}

let current: ComputerTaskStore | null = null;
/** Supabase when the server has it, else memory. */
export function computerTaskStore(): ComputerTaskStore {
  if (!current) { const sb = supabase(); current = sb ? new SupabaseComputerTaskStore(sb) : new MemoryComputerTaskStore(); }
  return current;
}
export function resetComputerTaskStoreForTests(store?: ComputerTaskStore): void { current = store ?? null; }
