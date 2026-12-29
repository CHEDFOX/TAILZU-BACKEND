/**
 * TAILZU'S OWN CALENDAR: ITS TWO TABLES (migration 0054_own_calendar.sql), in memory or in Supabase.
 *
 *   calendarRows()   -> { events, tasks }: select / insert / update / remove / upsert (rows.ts's shape) plus the reads a calendar needs:
 *     events.overlapping(user, fromMs, toMs)   single events that overlap the range, and every series that started before its end
 *     tasks.between(user, fromKey, toKey)      to-dos due on those days (done or not)
 *     tasks.open(user)                         to-dos not done yet, with a day or without
 *     tasks.doneSince(user, sinceMs)           to-dos ticked since then, the latest first (Activities)
 *     *.due(nowMs, limit)                      rows whose next reminder is due, across everyone (the reminder sweep)
 *
 * A row's fields are its column names; times are epoch milliseconds (bigint), lists and the source are jsonb. Written by the server
 * with the service key; every read and write here is already narrowed to the signed-in person by the caller (user_id in the match).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { MemoryTable, SupabaseTable, type Table } from "../botsBots/rows.js";
import type { Repeat } from "./words.js";
import { cleanPeople, type PersonRef } from "../botsBots/planFollowWords.js";

/** Where a thing came from: the person, a bot, someone in a space, or a meeting's to-do. */
export type Source =
  | { kind: "me" }
  | { kind: "bot"; name: string }
  | { kind: "space"; spaceId: string; taskId: string; by: string; name: string; space: string }
  | { kind: "note"; noteId: string; todoId: string; title: string }
  | { kind: "capture"; captureId: string; label: string };

export interface EventRow {
  [k: string]: unknown;
  id: string; user_id: string; title: string; notes: string; place: string;
  start_ms: number; end_ms: number; all_day: boolean; tz_min: number;
  repeat: Repeat; repeat_until: number | null; skips: string[];
  remind_min: number | null; next_remind_ms: number | null;
  source: Source; source_key: string | null;
  created_ms: number; updated_ms: number;
  /** 0072: the capture that added it (botsBots/planCapture.ts). Written only on a capture's event. */
  capture_id?: string | null;
  /**
   * 0081 (follow-through, botsBots/planFollow.ts): how important it is (null: the rules decide) and who does it, in order. Written only when
   * given and read only when the row has them, so a server ahead of its migration still writes rows (a change writes the row back whole).
   */
  importance?: "normal" | "must" | null;
  people?: PersonRef[];
  /**
   * 0094 (build 8.9.1, docs: perms2 §7): "Remind me when I get there" is on for this event. The phone's own system watches the
   * place; nothing about an arrival is ever kept, here or anywhere. Written only when given, read only when the row has it.
   */
  arrive?: boolean;
}

/** What a to-do is (migration 0070): a to-do, a bill to pay (step 3), or waiting on someone (step 4). planRows.ts draws each. */
export type TaskKind = "todo" | "due" | "wait";
export const TASK_KINDS: readonly TaskKind[] = ["todo", "due", "wait"];

export interface TaskRow {
  [k: string]: unknown;
  id: string; user_id: string; title: string; notes: string; list: string;
  due_day: string | null; due_ms: number | null; tz_min: number;
  done: boolean; done_ms: number | null;
  remind_min: number | null; next_remind_ms: number | null;
  source: Source; source_key: string | null;
  created_ms: number; updated_ms: number;
  /**
   * 0070's two columns. Never written on an insert (the database's defaults, "todo" and 0), so a server ahead of its migration still
   * adds to-dos; read as those defaults when a row has none.
   */
  kind?: TaskKind;
  snoozes?: number;
  /**
   * 0072's columns, written only on a bill or a capture's to-do (botsBots/planDue.ts, planCapture.ts): a due's amount, payee and safe pay
   * link, whether it comes each month, the event or to-do a "before" step gets ready for, the capture that added it.
   */
  amount_paise?: number | null;
  payee?: string | null;
  pay_link?: string | null;
  repeat?: "" | "monthly";
  prep_for?: string | null;
  capture_id?: string | null;
  /** 0081 (follow-through): as on EventRow, written only when given, read only when there. */
  importance?: "normal" | "must" | null;
  people?: PersonRef[];
  /**
   * 0094 (build 8.9.1, docs: perms2 §3): the one Reminders list this to-do is linked to an item in. `ext_src` is the only source
   * there is, 'apple_reminders'; `ext_ref` is that item's own opaque identifier. Written only by the Reminders sync and read
   * only there, and only when the row has the columns (a server ahead of its migration never writes one that isn't there).
   */
  ext_src?: "apple_reminders" | null;
  ext_ref?: string | null;
}

export interface EventTable extends Table<EventRow> {
  overlapping(userId: string, fromMs: number, toMs: number, limit: number): Promise<EventRow[]>;
  due(nowMs: number, limit: number): Promise<EventRow[]>;
}
export interface TaskTable extends Table<TaskRow> {
  between(userId: string, fromKey: string, toKey: string, limit: number): Promise<TaskRow[]>;
  open(userId: string, limit: number): Promise<TaskRow[]>;
  /** Ticked since `sinceMs`, the latest first. */
  doneSince(userId: string, sinceMs: number, limit: number): Promise<TaskRow[]>;
  due(nowMs: number, limit: number): Promise<TaskRow[]>;
  /** 0094: the person's to-dos linked to an item in the X0 Bot Reminders list, done or not (calendar/remindersSync.ts). */
  linked(userId: string, limit: number): Promise<TaskRow[]>;
}
export interface CalendarRows { events: EventTable; tasks: TaskTable }

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** 0081's two columns, only when the raw row has them (never a default key: a whole-row write would hit a missing column). */
function followBits(r: { importance?: unknown; people?: unknown }): { importance?: "normal" | "must" | null; people?: PersonRef[] } {
  return {
    ...(r.importance !== undefined ? { importance: r.importance === "normal" || r.importance === "must" ? r.importance : null } : {}),
    ...(r.people !== undefined ? { people: cleanPeople(r.people) } : {}),
  };
}

/** Supabase hands bigints back as numbers or strings: one shape either way. */
export function eventRow(r: EventRow): EventRow {
  return {
    ...r, start_ms: num(r.start_ms), end_ms: num(r.end_ms), tz_min: num(r.tz_min), repeat_until: numOrNull(r.repeat_until),
    remind_min: numOrNull(r.remind_min), next_remind_ms: numOrNull(r.next_remind_ms), created_ms: num(r.created_ms), updated_ms: num(r.updated_ms),
    skips: Array.isArray(r.skips) ? r.skips : [], repeat: (r.repeat ?? "") as Repeat, all_day: r.all_day === true,
    source: r.source && typeof r.source === "object" ? r.source : { kind: "me" },
    ...followBits(r),
    ...(r.arrive !== undefined ? { arrive: r.arrive === true } : {}),
  };
}
export function taskRow(r: TaskRow): TaskRow {
  return {
    ...r, due_ms: numOrNull(r.due_ms), tz_min: num(r.tz_min), done: r.done === true, done_ms: numOrNull(r.done_ms), remind_min: numOrNull(r.remind_min),
    next_remind_ms: numOrNull(r.next_remind_ms), created_ms: num(r.created_ms), updated_ms: num(r.updated_ms), list: r.list ?? "",
    source: r.source && typeof r.source === "object" ? r.source : { kind: "me" },
    kind: TASK_KINDS.includes(r.kind as TaskKind) ? (r.kind as TaskKind) : "todo", snoozes: Number.isFinite(Number(r.snoozes)) ? Number(r.snoozes) : 0,
    // Only when the row has them (a server ahead of 0072 never writes a column that isn't there).
    ...(r.amount_paise !== undefined ? { amount_paise: numOrNull(r.amount_paise) } : {}),
    ...followBits(r),
    // 0094's two, the same way: a row from before the migration has neither, and reads as linked to nothing.
    ...(r.ext_src !== undefined ? { ext_src: r.ext_src === "apple_reminders" ? "apple_reminders" as const : null } : {}),
    ...(r.ext_ref !== undefined ? { ext_ref: typeof r.ext_ref === "string" && r.ext_ref ? r.ext_ref : null } : {}),
  };
}

// ------------------------------------------------------------------ memory

class MemoryEvents extends MemoryTable<EventRow> implements EventTable {
  async overlapping(userId: string, fromMs: number, toMs: number, limit: number): Promise<EventRow[]> {
    return (await this.select({ user_id: userId }, { order: "start_ms" }))
      .filter((r) => r.start_ms < toMs && (r.repeat ? true : r.end_ms > fromMs)).slice(0, limit);
  }
  async due(nowMs: number, limit: number): Promise<EventRow[]> {
    return this.rows.filter((r) => r.next_remind_ms !== null && r.next_remind_ms !== undefined && r.next_remind_ms <= nowMs)
      .sort((a, b) => Number(a.next_remind_ms) - Number(b.next_remind_ms)).slice(0, limit).map((r) => JSON.parse(JSON.stringify(r)) as EventRow);
  }
}

class MemoryTasks extends MemoryTable<TaskRow> implements TaskTable {
  async between(userId: string, fromKey: string, toKey: string, limit: number): Promise<TaskRow[]> {
    return (await this.select({ user_id: userId })).filter((r) => r.due_day !== null && r.due_day >= fromKey && r.due_day <= toKey)
      .sort((a, b) => String(a.due_day).localeCompare(String(b.due_day)) || Number(a.due_ms ?? 0) - Number(b.due_ms ?? 0)).slice(0, limit);
  }
  async open(userId: string, limit: number): Promise<TaskRow[]> {
    return (await this.select({ user_id: userId, done: false }, { order: "created_ms" })).slice(0, limit);
  }
  async doneSince(userId: string, sinceMs: number, limit: number): Promise<TaskRow[]> {
    return (await this.select({ user_id: userId, done: true }, { order: "done_ms", desc: true }))
      .filter((r) => typeof r.done_ms === "number" && r.done_ms >= sinceMs).slice(0, limit);
  }
  async due(nowMs: number, limit: number): Promise<TaskRow[]> {
    return this.rows.filter((r) => r.next_remind_ms !== null && r.next_remind_ms !== undefined && r.next_remind_ms <= nowMs)
      .sort((a, b) => Number(a.next_remind_ms) - Number(b.next_remind_ms)).slice(0, limit).map((r) => JSON.parse(JSON.stringify(r)) as TaskRow);
  }
  async linked(userId: string, limit: number): Promise<TaskRow[]> {
    return (await this.select({ user_id: userId })).filter((r) => typeof r.ext_ref === "string" && !!r.ext_ref).slice(0, limit);
  }
}

// ------------------------------------------------------------------ Supabase

const fail = (table: string, error: { message: string }): never => { throw new Error(`calendar: ${table} read: ${error.message}`); };

class SupabaseEvents extends SupabaseTable<EventRow> implements EventTable {
  constructor(private readonly client: SupabaseClient) { super(client, "calendar_events"); }
  async overlapping(userId: string, fromMs: number, toMs: number, limit: number): Promise<EventRow[]> {
    const one = this.client.from("calendar_events").select("*").eq("user_id", userId).eq("repeat", "").lt("start_ms", toMs).gt("end_ms", fromMs).order("start_ms").limit(limit);
    const series = this.client.from("calendar_events").select("*").eq("user_id", userId).neq("repeat", "").lt("start_ms", toMs).order("start_ms").limit(limit);
    const [a, b] = await Promise.all([one, series]);
    if (a.error) fail("calendar_events", a.error);
    if (b.error) fail("calendar_events", b.error);
    return [...(a.data ?? []), ...(b.data ?? [])] as EventRow[];
  }
  async due(nowMs: number, limit: number): Promise<EventRow[]> {
    const { data, error } = await this.client.from("calendar_events").select("*").not("next_remind_ms", "is", null).lte("next_remind_ms", nowMs).order("next_remind_ms").limit(limit);
    if (error) fail("calendar_events", error);
    return (data ?? []) as EventRow[];
  }
}

class SupabaseTasks extends SupabaseTable<TaskRow> implements TaskTable {
  constructor(private readonly client: SupabaseClient) { super(client, "calendar_tasks"); }
  async between(userId: string, fromKey: string, toKey: string, limit: number): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("calendar_tasks").select("*").eq("user_id", userId).gte("due_day", fromKey).lte("due_day", toKey).order("due_day").limit(limit);
    if (error) fail("calendar_tasks", error);
    return (data ?? []) as TaskRow[];
  }
  async open(userId: string, limit: number): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("calendar_tasks").select("*").eq("user_id", userId).eq("done", false).order("created_ms").limit(limit);
    if (error) fail("calendar_tasks", error);
    return (data ?? []) as TaskRow[];
  }
  async doneSince(userId: string, sinceMs: number, limit: number): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("calendar_tasks").select("*").eq("user_id", userId).eq("done", true).gte("done_ms", sinceMs)
      .order("done_ms", { ascending: false }).limit(limit);
    if (error) fail("calendar_tasks", error);
    return (data ?? []) as TaskRow[];
  }
  async due(nowMs: number, limit: number): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("calendar_tasks").select("*").not("next_remind_ms", "is", null).lte("next_remind_ms", nowMs).order("next_remind_ms").limit(limit);
    if (error) fail("calendar_tasks", error);
    return (data ?? []) as TaskRow[];
  }
  async linked(userId: string, limit: number): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("calendar_tasks").select("*").eq("user_id", userId).not("ext_ref", "is", null).limit(limit);
    if (error) fail("calendar_tasks", error);
    return (data ?? []) as TaskRow[];
  }
}

// ------------------------------------------------------------------ the tables

let made: CalendarRows | null = null;

/** The two tables: Supabase when the service client exists, else memory (tests, a server with none). */
export function calendarRows(): CalendarRows {
  if (!made) {
    const sb = supabase();
    made = sb ? { events: new SupabaseEvents(sb), tasks: new SupabaseTasks(sb) } : { events: new MemoryEvents(), tasks: new MemoryTasks() };
  }
  return made;
}

/** Two fresh memory tables (tests). */
export function memoryCalendarRows(): CalendarRows { return { events: new MemoryEvents(), tasks: new MemoryTasks() }; }

/** Tests: forget the tables. */
export function resetCalendarRowsForTests(): void { made = null; }
