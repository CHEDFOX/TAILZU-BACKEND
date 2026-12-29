/**
 * A SUPABASE CLIENT FOR /safety's THREE TABLES, IN MEMORY (src/code/safety/store.ts, migration 0146). It reads the migration itself for the columns, so a column the
 * store names and the table does not have fails here, and it holds what the store leans on: the primary keys, unique (run_id, fp), the one live run a
 * project, the rows that go with their run, that no answer is longer than 1,000 rows, and what the columns refuse (limits.ts, held to the migration by its own test).
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { refusal, type SafetyTable } from "../src/code/safety/limits.js";

type Row = Record<string, any>;
type Answer = { data: any; error: { message: string; code?: string } | null; count?: number | null };

const SQL = fs.readFileSync(path.join(import.meta.dirname, "../supabase/migrations/0146_code_safety.sql"), "utf8");

/** Column names of each table, and what a row has when nothing was said. */
function columnsOf(table: string): Map<string, unknown> {
  const body = new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(SQL)![1]!;
  const out = new Map<string, unknown>();
  for (const line of body.split("\n")) {
    const m = /^\s{2}([a-z_]+)\s+(uuid|text|jsonb|boolean|integer|smallint|timestamptz)\b(.*)$/.exec(line);
    if (!m) continue;
    const d = /default\s+('(?:[^']*)'(?:::jsonb)?|true|false|\d+)/.exec(m[3]!)?.[1];
    out.set(m[1]!, d === undefined ? null : d.endsWith("::jsonb") ? JSON.parse(d.slice(1, -8)) : d.startsWith("'") ? d.slice(1, -1) : JSON.parse(d));
  }
  return out;
}

const TABLES = ["code_safety_runs", "code_safety_files", "code_safety_findings"] as const;
const LIVE = ["starting", "auditing", "fixing"];
const MAX_ROWS = 1_000;

export function safetySupabase() {
  const columns = new Map<string, Map<string, unknown>>(TABLES.map((t) => [t, columnsOf(t)]));
  const tables: Record<string, Row[]> = Object.fromEntries(TABLES.map((t) => [t, []]));
  const calls: Array<{ table: string; op: string; rows: number }> = [];
  // The store writes the end of a run by the real clock, so its start is by the real one too.
  let clock = Date.now();
  /** The table's own unique rules, for a row about to stand among the others. */
  const clash = (table: string, row: Row, others: Row[]): string | null => {
    if (table === "code_safety_runs") return LIVE.includes(row.status) && others.some((o) => o.project_id === row.project_id && LIVE.includes(o.status)) ? "code_safety_runs_live_idx" : null;
    if (table === "code_safety_files") return others.some((o) => o.run_id === row.run_id && o.path === row.path) ? "code_safety_files_pkey" : null;
    return others.some((o) => o.run_id === row.run_id && (o.no === row.no || o.fp === row.fp)) ? "code_safety_findings_key" : null;
  };
  const from = (table: string) => {
    const known = columns.get(table);
    const filters: Array<(r: Row) => boolean> = [];
    const order: Array<{ c: string; up: boolean }> = [];
    let op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    let payload: Row[] = [];
    let conflict: string[] = [];
    let range: [number, number] | null = null;
    let limit = MAX_ROWS;
    let head = false;
    let counted = false;
    const fail = (message: string, code?: string): Answer => ({ data: null, error: { message, ...(code ? { code } : {}) } });
    const exec = (): Answer => {
      if (!known) return fail(`no table ${table}`);
      for (const r of payload) for (const k of Object.keys(r)) if (!known.has(k)) return fail(`column ${k} of ${table} does not exist`, "42703");
      calls.push({ table, op, rows: payload.length });
      const list = tables[table]!;
      const hit = list.filter((r) => filters.every((f) => f(r)));
      if (op === "insert" || op === "upsert") {
        const out: Row[] = [];
        const touched = new Set<Row>();
        for (const raw of structuredClone(payload)) {
          const old = op === "upsert" ? list.find((x) => conflict.every((k) => x[k] === raw[k])) : undefined;
          if (old) {
            const bad = refusal(table as SafetyTable, { ...old, ...raw });
            if (bad) return fail(bad, "23514");
            if (touched.has(old)) return fail("ON CONFLICT DO UPDATE command cannot affect row a second time", "21000");
            Object.assign(old, raw);
            touched.add(old);
            out.push(old);
            continue;
          }
          clock += 1;
          const at = new Date(clock).toISOString();
          const row: Row = { ...structuredClone(Object.fromEntries(known)), ...(table === "code_safety_runs" ? { id: randomUUID(), created_at: at, updated_at: at } : {}), ...raw };
          const why = clash(table, row, list);
          if (why) return fail(`duplicate key value violates unique constraint "${why}"`, "23505");
          const bad = refusal(table as SafetyTable, row);
          if (bad) return fail(bad, "23514");
          list.push(row);
          touched.add(row);
          out.push(row);
        }
        return { data: structuredClone(out), error: null };
      }
      if (op === "update") {
        for (const r of hit) {
          const why = clash(table, { ...r, ...payload[0] }, list.filter((x) => x !== r));
          if (why) return fail(`duplicate key value violates unique constraint "${why}"`, "23505");
          const bad = refusal(table as SafetyTable, { ...r, ...payload[0] });
          if (bad) return fail(bad, "23514");
          Object.assign(r, structuredClone(payload[0]));
        }
        return { data: structuredClone(hit), error: null };
      }
      if (op === "delete") {
        tables[table] = list.filter((r) => !hit.includes(r));
        if (table === "code_safety_runs") {
          const ids = new Set(hit.map((r) => r.id));
          for (const t of TABLES.slice(1)) tables[t] = tables[t]!.filter((r) => !ids.has(r.run_id));
        }
        return { data: null, error: null };
      }
      const sorted = [...hit].sort((a, b) => {
        for (const { c, up } of order) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (up ? 1 : -1);
        return 0;
      });
      const [a, z] = range ?? [0, limit - 1];
      if (counted && a > 0 && a >= hit.length) return fail("Requested range not satisfiable", "PGRST103");
      return { data: head ? null : structuredClone(sorted.slice(a, Math.min(z + 1, a + MAX_ROWS))), error: null, ...(counted ? { count: hit.length } : {}) };
    };
    const b: any = {
      select: (_c?: string, o?: { count?: string; head?: boolean }) => { counted = !!o?.count; head = !!o?.head; return b; },
      insert: (r: Row | Row[]) => { op = "insert"; payload = [r].flat(); return b; },
      upsert: (r: Row | Row[], o: { onConflict: string }) => { op = "upsert"; payload = [r].flat(); conflict = o.onConflict.split(","); return b; },
      update: (r: Row) => { op = "update"; payload = [r]; return b; },
      delete: () => { op = "delete"; return b; },
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return b; },
      in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return b; },
      not: (c: string, _op: "in", vs: string) => { filters.push((r) => !vs.slice(1, -1).split(",").includes(r[c])); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { order.push({ c, up: o?.ascending !== false }); return b; },
      range: (x: number, z: number) => { range = [x, z]; return b; },
      limit: (n: number) => { limit = n; return b; },
      then: (yes: (v: Answer) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(exec).then(yes, no),
    };
    return b;
  };
  return { from, tables, calls };
}
