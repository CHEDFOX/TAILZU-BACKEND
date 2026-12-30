/**
 * A BOT'S OWN ROWS: one row of one of its tables (an item, an expense), checked against that table's fields before it is kept.
 *
 *   cleanRecord(table, data, { partial })  the row as its fields allow it, or the problems in words
 *   summarise(rows, metric, table)         a metric's number: a count, or a sum of a number or money field
 *   recordStore()                          Supabase when the service client exists (migration 0121), else memory
 *
 * Every read and write names the owner and the bot, and a bot reaches only its own rows. A table is capped
 * (BLUEPRINT_LIMITS.records), so a bot that loops cannot fill the database.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { supabase } from "../../auth/supabase.js";
import { BLUEPRINT_LIMITS, type Field, type Metric, type Table } from "./types.js";

export interface BotRecord { id: string; table: string; data: Record<string, unknown>; createdAt: number; updatedAt: number }

export type Cleaned = { ok: true; data: Record<string, unknown> } | { ok: false; errors: string[] };

const TEXT_MAX = 500;

/** One value as its field allows it: a number for a number, rupees as a number for money, YYYY-MM-DD for a date. */
function valueOf(f: Field, v: unknown): { ok: true; v: unknown } | { ok: false; why: string } {
  if (v === null || v === undefined || v === "") return { ok: true, v: null };
  switch (f.type) {
    case "text": return { ok: true, v: String(v).replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) };
    case "number":
    case "money": {
      const n = typeof v === "number" ? v : Number(String(v).replace(/[₹,\s]|rs\.?/gi, ""));
      return Number.isFinite(n) ? { ok: true, v: Math.round(n * 100) / 100 } : { ok: false, why: `${f.label} is a number` };
    }
    case "date": {
      const s = String(v).slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? { ok: true, v: s } : { ok: false, why: `${f.label} is a date, YYYY-MM-DD` };
    }
    case "choice": {
      const hit = (f.options ?? []).find((o) => o.toLowerCase() === String(v).trim().toLowerCase());
      return hit ? { ok: true, v: hit } : { ok: false, why: `${f.label} is one of: ${(f.options ?? []).join(", ")}` };
    }
    case "yesno": return { ok: true, v: v === true || /^(?:true|yes|y|1|haan)$/i.test(String(v)) };
  }
}

/** The row as the table's fields allow it. Unknown keys are dropped; a required field must be there unless `partial` (an update). */
export function cleanRecord(t: Table, data: unknown, o: { partial?: boolean } = {}): Cleaned {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, errors: ["a row is an object of its fields"] };
  const raw = data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const f of t.fields) {
    if (!(f.key in raw)) {
      if (f.required && !o.partial) errors.push(`${f.label} is needed`);
      continue;
    }
    const r = valueOf(f, raw[f.key]);
    if (!r.ok) errors.push(r.why);
    else if (r.v === null && f.required) errors.push(`${f.label} is needed`);
    else out[f.key] = r.v;
  }
  if (!Object.keys(out).length && !errors.length) errors.push(`none of ${t.name}'s fields were given: ${t.fields.map((f) => f.key).join(", ")}`);
  return errors.length ? { ok: false, errors } : { ok: true, data: out };
}

/** Whether a row is one a metric's `where` keeps. */
const keeps = (m: Metric, r: BotRecord): boolean => !m.where || String(r.data[m.where.field] ?? "").toLowerCase() === String(m.where.is).toLowerCase();

export function summarise(rows: readonly BotRecord[], m: Metric): number {
  const kept = rows.filter((r) => r.table === m.table && keeps(m, r));
  if (m.op === "count") return kept.length;
  return Math.round(kept.reduce((s, r) => s + (Number(r.data[m.field ?? ""]) || 0), 0) * 100) / 100;
}

export interface RecordStore {
  list(userId: string, botId: string, table?: string, limit?: number): Promise<BotRecord[]>;
  /** Every row of one table, newest first: what is counted, added up or gone through (query.ts). */
  all(userId: string, botId: string, table: string): Promise<BotRecord[]>;
  get(userId: string, botId: string, id: string): Promise<BotRecord | null>;
  count(userId: string, botId: string, table: string): Promise<number>;
  add(userId: string, botId: string, table: string, data: Record<string, unknown>, now: number): Promise<BotRecord>;
  update(userId: string, botId: string, id: string, data: Record<string, unknown>, now: number): Promise<BotRecord | null>;
  remove(userId: string, botId: string, id: string): Promise<boolean>;
}

const LIST_MAX = 500;
const PAGE = 500;

export class MemoryRecordStore implements RecordStore {
  private readonly rows = new Map<string, BotRecord & { userId: string; botId: string }>();
  async list(userId: string, botId: string, table?: string, limit = LIST_MAX): Promise<BotRecord[]> {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.botId === botId && (!table || r.table === table))
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, Math.min(limit, LIST_MAX)).map(copyOf);
  }
  async all(userId: string, botId: string, table: string) {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.botId === botId && r.table === table).sort((a, b) => b.createdAt - a.createdAt).map(copyOf);
  }
  async get(userId: string, botId: string, id: string) {
    const r = this.rows.get(id);
    return r && r.userId === userId && r.botId === botId ? copyOf(r) : null;
  }
  async count(userId: string, botId: string, table: string) { return (await this.all(userId, botId, table)).length; }
  async add(userId: string, botId: string, table: string, data: Record<string, unknown>, now: number) {
    const r = { id: randomUUID(), userId, botId, table, data: { ...data }, createdAt: now, updatedAt: now };
    this.rows.set(r.id, r);
    return copyOf(r);
  }
  async update(userId: string, botId: string, id: string, data: Record<string, unknown>, now: number) {
    const r = this.rows.get(id);
    if (!r || r.userId !== userId || r.botId !== botId) return null;
    r.data = { ...r.data, ...data };
    r.updatedAt = now;
    return copyOf(r);
  }
  async remove(userId: string, botId: string, id: string) {
    const r = this.rows.get(id);
    if (!r || r.userId !== userId || r.botId !== botId) return false;
    return this.rows.delete(id);
  }
}

const copyOf = (r: BotRecord): BotRecord => ({ id: r.id, table: r.table, data: { ...r.data }, createdAt: r.createdAt, updatedAt: r.updatedAt });

interface Row { id: string; table_key: string; data: unknown; created_at: string; updated_at: string }
const COLS = "id, table_key, data, created_at, updated_at";
const fromRow = (r: Row): BotRecord => ({
  id: r.id, table: r.table_key, data: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : {},
  createdAt: Date.parse(r.created_at) || 0, updatedAt: Date.parse(r.updated_at) || 0,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SupabaseRecordStore implements RecordStore {
  constructor(private readonly sb: SupabaseClient) {}
  async list(userId: string, botId: string, table?: string, limit = LIST_MAX): Promise<BotRecord[]> {
    if (!UUID.test(botId)) return [];
    let q = this.sb.from("bot_records").select(COLS).eq("user_id", userId).eq("bot_id", botId);
    if (table) q = q.eq("table_key", table);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(Math.min(limit, LIST_MAX)).returns<Row[]>();
    if (error) throw new Error(`bot records: ${error.message}`);
    return (data ?? []).map(fromRow);
  }
  async all(userId: string, botId: string, table: string): Promise<BotRecord[]> {
    const out: BotRecord[] = [];
    if (!UUID.test(botId)) return out;
    // The database hands over so many rows at a time, whatever is asked for.
    for (let at = 0; at < BLUEPRINT_LIMITS.records; at += PAGE) {
      const { data, error } = await this.sb.from("bot_records").select(COLS).eq("user_id", userId).eq("bot_id", botId).eq("table_key", table)
        .order("created_at", { ascending: false }).order("id").range(at, at + PAGE - 1).returns<Row[]>();
      if (error) throw new Error(`bot records: ${error.message}`);
      out.push(...(data ?? []).map(fromRow));
      if ((data?.length ?? 0) < PAGE) break;
    }
    return out;
  }
  async get(userId: string, botId: string, id: string) {
    if (!UUID.test(id) || !UUID.test(botId)) return null;
    const { data, error } = await this.sb.from("bot_records").select(COLS).eq("user_id", userId).eq("bot_id", botId).eq("id", id).maybeSingle<Row>();
    if (error) throw new Error(`bot records: ${error.message}`);
    return data ? fromRow(data) : null;
  }
  async count(userId: string, botId: string, table: string) {
    if (!UUID.test(botId)) return 0;
    const { count, error } = await this.sb.from("bot_records").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("bot_id", botId).eq("table_key", table);
    if (error) throw new Error(`bot records: ${error.message}`);
    return count ?? 0;
  }
  async add(userId: string, botId: string, table: string, data: Record<string, unknown>, now: number) {
    const iso = new Date(now).toISOString();
    const { data: row, error } = await this.sb.from("bot_records").insert({ id: randomUUID(), user_id: userId, bot_id: botId, table_key: table, data, created_at: iso, updated_at: iso }).select(COLS).single<Row>();
    if (error) throw new Error(`bot records: ${error.message}`);
    return fromRow(row as Row);
  }
  async update(userId: string, botId: string, id: string, data: Record<string, unknown>, now: number) {
    const cur = await this.get(userId, botId, id);
    if (!cur) return null;
    const { data: row, error } = await this.sb.from("bot_records").update({ data: { ...cur.data, ...data }, updated_at: new Date(now).toISOString() })
      .eq("user_id", userId).eq("bot_id", botId).eq("id", id).select(COLS).maybeSingle<Row>();
    if (error) throw new Error(`bot records: ${error.message}`);
    return row ? fromRow(row) : null;
  }
  async remove(userId: string, botId: string, id: string) {
    if (!UUID.test(id) || !UUID.test(botId)) return false;
    const { data, error } = await this.sb.from("bot_records").delete().eq("user_id", userId).eq("bot_id", botId).eq("id", id).select("id");
    if (error) throw new Error(`bot records: ${error.message}`);
    return (data ?? []).length > 0;
  }
}

let current: RecordStore | null = null;
export function recordStore(): RecordStore {
  if (!current) { const sb = supabase(); current = sb ? new SupabaseRecordStore(sb) : new MemoryRecordStore(); }
  return current;
}

/** Whether a table may take one more row. */
export async function roomFor(s: RecordStore, userId: string, botId: string, table: string): Promise<boolean> {
  return (await s.count(userId, botId, table)) < BLUEPRINT_LIMITS.records;
}
