/**
 * A QUESTION ABOUT A BOT'S OWN ROWS, ANSWERED EXACTLY BY CODE: which rows match, how many, what they add up to, by what.
 *
 *   ask(table, rows, query, clock)   the rows that match, their count, their sum, and both again for each value of a field
 *   checkQuery(blueprint, query)     what does not hold: a field that is not there, a sum of words, a day compared with a price
 *   queryWords(table, query)         the same query as a person reads it
 *
 * A model is never asked to count, add up or go through a list: over a long one it is wrong and it is dear. A job's way of working names
 * the rows it needs (flow.ts) and they are found before any model is asked; in its chat the bot asks the same way (tools.ts rows_list).
 */
import { z } from "zod";
import type { BotRecord } from "./records.js";
import type { Blueprint, Field, Table } from "./types.js";

export const OPS = ["is", "not", "under", "at_most", "over", "at_least", "has", "empty", "filled", "past", "in_days", "since_days", "this_month"] as const;
export type Op = (typeof OPS)[number];
/** The day a row was written down, asked about like a date field. */
export const ADDED = "added";

const key = z.string().min(1).max(40).regex(/^[a-z][a-z0-9_]*$/);
export const CondSchema = z.object({
  field: key, op: z.enum(OPS),
  value: z.union([z.string().max(80), z.number(), z.boolean()]).nullish().transform((v) => v ?? undefined),
  /** Compared with another field of the same row instead; `else` when that one is empty. */
  than: key.nullish().transform((v) => v ?? undefined), else: z.number().nullish().transform((v) => v ?? undefined),
}).strict();
export type Cond = z.infer<typeof CondSchema>;

export const QuerySchema = z.object({
  table: key,
  where: z.array(CondSchema).max(6).default([]),
  /** Rows that meet any of `where`, not all. */
  any: z.boolean().optional(),
  sum: key.nullish().transform((v) => v ?? undefined), by: key.nullish().transform((v) => v ?? undefined),
  sort: key.nullish().transform((v) => v ?? undefined), down: z.boolean().optional(),
}).strict();
export type Query = z.infer<typeof QuerySchema>;

export interface Clock { now: number; tz: number }
export interface Found { rows: BotRecord[]; count: number; sum?: number; groups?: Array<{ is: string; count: number; sum?: number }> }

const DAY = 86_400_000;
const NUMBERS: ReadonlySet<Op> = new Set(["under", "at_most", "over", "at_least"]);
const DAYS: ReadonlySet<Op> = new Set(["past", "in_days", "since_days", "this_month"]);
const number = (f: Field | undefined): boolean => f?.type === "number" || f?.type === "money";
export const dayOf = (at: number, tz: number): string => new Date(at + tz * 60_000).toISOString().slice(0, 10);
const round = (n: number): number => Math.round(n * 100) / 100;
const plain = (v: unknown): string => String(v ?? "").trim().toLowerCase();
const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === "";

const fieldOf = (t: Table, k: string): Field | undefined => t.fields.find((f) => f.key === k) ?? (k === ADDED ? { key: ADDED, label: "Added", type: "date" } : undefined);
const valueOf = (t: Table, r: BotRecord, k: string, tz: number): unknown => (k === ADDED && !t.fields.some((f) => f.key === ADDED) ? dayOf(r.createdAt, tz) : r.data[k]);

function meets(t: Table, r: BotRecord, c: Cond, clock: Clock): boolean {
  const had = valueOf(t, r, c.field, clock.tz), today = dayOf(clock.now, clock.tz);
  // A box nobody ticked says no.
  const v = isEmpty(had) && fieldOf(t, c.field)?.type === "yesno" ? false : had;
  if (c.op === "empty") return isEmpty(v);
  if (c.op === "filled") return !isEmpty(v);
  if (isEmpty(v)) return c.op === "not";
  if (DAYS.has(c.op)) {
    const d = String(v).slice(0, 10), days = Number(c.value ?? 0);
    if (c.op === "past") return d < today;
    if (c.op === "this_month") return d.slice(0, 7) === today.slice(0, 7);
    return c.op === "in_days" ? d >= today && d <= dayOf(clock.now + days * DAY, clock.tz) : d <= today && d > dayOf(clock.now - Math.max(1, days) * DAY, clock.tz);
  }
  const than = c.than ? valueOf(t, r, c.than, clock.tz) : c.value, want = c.than && isEmpty(than) ? c.else : than;
  if (isEmpty(want)) return false;
  if (NUMBERS.has(c.op)) {
    const a = Number(v), b = Number(want);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return c.op === "under" ? a < b : c.op === "at_most" ? a <= b : c.op === "over" ? a > b : a >= b;
  }
  if (c.op === "has") return plain(v).includes(plain(want));
  const same = typeof v === "number" ? v === Number(want) : plain(v) === plain(want);
  return c.op === "is" ? same : !same;
}

const total = (rows: readonly BotRecord[], k: string): number => round(rows.reduce((s, r) => s + (Number(r.data[k]) || 0), 0));

export function ask(t: Table, all: readonly BotRecord[], q: Query, clock: Clock): Found {
  const hold = (r: BotRecord): boolean => (!q.where.length ? true : q.any ? q.where.some((c) => meets(t, r, c, clock)) : q.where.every((c) => meets(t, r, c, clock)));
  const rows = all.filter((r) => r.table === t.key && hold(r));
  if (q.sort) {
    const k = q.sort, num = number(fieldOf(t, k)), up = q.down ? -1 : 1;
    rows.sort((x, y) => {
      const a = valueOf(t, x, k, clock.tz), b = valueOf(t, y, k, clock.tz);
      // A row with nothing there goes last, whichever way the rest are.
      if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b) ? 0 : isEmpty(a) ? 1 : -1;
      return up * (num ? Number(a) - Number(b) : plain(a) < plain(b) ? -1 : plain(a) > plain(b) ? 1 : 0);
    });
  }
  const groups = new Map<string, BotRecord[]>();
  if (q.by) for (const r of rows) { const v = valueOf(t, r, q.by, clock.tz), is = isEmpty(v) ? "(none)" : String(v); groups.set(is, [...(groups.get(is) ?? []), r]); }
  return {
    rows, count: rows.length, ...(q.sum ? { sum: total(rows, q.sum) } : {}),
    ...(q.by ? { groups: [...groups].map(([is, g]) => ({ is, count: g.length, ...(q.sum ? { sum: total(g, q.sum) } : {}) })).sort((a, b) => (b.sum ?? b.count) - (a.sum ?? a.count)) } : {}),
  };
}

export function checkQuery(b: Pick<Blueprint, "tables">, q: Query): string[] {
  const t = b.tables.find((x) => x.key === q.table);
  if (!t) return [`there is no table ${q.table}`];
  const out: string[] = [];
  const has = (k: string | undefined, what: string): Field | undefined => { const f = k ? fieldOf(t, k) : undefined; if (k && !f) out.push(`${t.key} has no field ${k} to ${what}`); return f; };
  for (const c of q.where) {
    const f = has(c.field, "look at"), other = has(c.than, "compare with");
    if (!f) continue;
    if (NUMBERS.has(c.op) && (!number(f) || (c.than && other && !number(other)))) out.push(`${t.key}.${c.field} ${c.op}: both sides are numbers or money`);
    if (NUMBERS.has(c.op) && !c.than && !Number.isFinite(Number(c.value ?? NaN))) out.push(`${t.key}.${c.field} ${c.op}: it needs a number in value, or a field in than`);
    if (DAYS.has(c.op) && f.type !== "date") out.push(`${t.key}.${c.field} ${c.op}: it is not a date`);
    if ((c.op === "in_days" || c.op === "since_days") && !(Number(c.value) >= 0)) out.push(`${t.key}.${c.field} ${c.op}: it needs a number of days in value`);
    if ((c.op === "is" || c.op === "not" || c.op === "has") && c.value === undefined && !c.than) out.push(`${t.key}.${c.field} ${c.op}: it needs a value`);
    if ((c.op === "is" || c.op === "not") && f.type === "choice" && c.value !== undefined && !f.options?.some((o) => plain(o) === plain(c.value))) out.push(`${t.key}.${c.field}: ${String(c.value)} is not one of its options (${f.options?.join(", ")})`);
  }
  if (q.sum && !number(has(q.sum, "add up"))) out.push(`${t.key}: only a number or money can be added up`);
  has(q.by, "group by");
  has(q.sort, "sort by");
  return [...new Set(out)];
}

const SAYS: Readonly<Record<Op, string>> = {
  is: "is", not: "is not", under: "is under", at_most: "is at most", over: "is over", at_least: "is at least", has: "has", empty: "is empty", filled: "is filled in",
  past: "has passed", in_days: "is within", since_days: "is in the last", this_month: "is this month",
};

export function queryWords(t: Table, q: Query): string {
  const name = (k: string): string => fieldOf(t, k)?.label ?? k;
  const said = q.where.map((c) => {
    const val = c.op === "in_days" ? (Number(c.value) ? `${c.value} days from now` : "today") : c.op === "since_days" ? `${Math.max(1, Number(c.value))} days` : ["empty", "filled", "past", "this_month"].includes(c.op) ? ""
      : c.than ? `${name(c.than)}${c.else !== undefined ? ` (or ${c.else}, where that is empty)` : ""}` : String(c.value);
    return `${name(c.field)} ${c.op === "in_days" && !Number(c.value) ? "is" : SAYS[c.op]}${val ? ` ${val}` : ""}`;
  });
  return `${t.name}${said.length ? ` where ${said.join(q.any ? " or " : " and ")}` : ", every row"}${q.sum ? `, ${name(q.sum)} added up` : ""}${q.by ? `${q.sum ? "" : ", counted"} by ${name(q.by)}` : ""}`;
}

/** What was found, for a model to read: the exact numbers first, then the rows with their ids, as many as fit. */
export function foundText(t: Table, q: Query, f: Found, o: { rows?: number } = {}): string {
  const most = o.rows ?? 40, money = (n: number): string => (t.fields.find((x) => x.key === q.sum)?.type === "money" ? `₹${n.toLocaleString("en-IN")}` : String(n));
  return [
    `${queryWords(t, q)}: ${f.count} row${f.count === 1 ? "" : "s"}${f.sum !== undefined ? `, adding up to ${money(f.sum)}` : ""}.`,
    ...(f.groups ?? []).slice(0, 30).map((g) => `- ${g.is}: ${g.count}${g.sum !== undefined ? `, ${money(g.sum)}` : ""}`),
    ...f.rows.slice(0, most).map((r) => `${r.id}\t${JSON.stringify(r.data)}`),
    ...(f.count > most ? [`(${f.count - most} more rows not shown; the numbers above are of all of them)`] : []),
  ].join("\n");
}
