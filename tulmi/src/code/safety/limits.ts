/**
 * WHAT THE DATABASE REFUSES (migration 0146), said once more here, in the same units: letters where the column counts letters, bytes where it counts bytes. A write past one of these
 * fails, the check fails with it, and it fails again each time it goes on. So kept.ts cuts to them before a write, and the memory store refuses what the real one
 * would, or no test could ever see it. tests/code-safety-limits.test.ts holds this list to the migration, check by check.
 *
 * One of them the migration does not say: a path is part of a key, and an entry of an index holds no more than 2,704 bytes. A thousand Chinese letters are three thousand.
 *
 * Pure.
 */
import { jsonbBytes, soundAll } from "./text.js";
import { STAGES } from "./types.js";

type Row = Record<string, unknown>;
/** `sql`: the check as the migration writes it, or null for what the database does without being told. */
interface Limit { sql: string | null; ok(r: Row): boolean }
export type SafetyTable = "code_safety_runs" | "code_safety_files" | "code_safety_findings";

export const CURSOR_BYTES = 8_192;
export const THREAT_BYTES = 65_536;
export const PATH_LETTERS = 1_000;
/** With the run's id beside it and room for the head of the entry. */
export const PATH_BYTES = 2_600;
export const ROUNDS_MAX = 20;
/** The largest number an `integer` holds. */
export const INT_MAX = 2_147_483_647;
/** Letters a text column of a finding holds. */
export const WORDS_MAX = { title: 90, how: 700, impact: 400, evidence: 400, fix: 700, must: 200, why: 300 } as const;
export const REASON_MAX = 300;

const letters = (v: unknown): number => [...String(v)].length;
export const bytes = (s: string): number => new TextEncoder().encode(s).length;

const most = (c: string, n: number): Limit => ({ sql: `char_length(${c}) <= ${n}`, ok: (r) => letters(r[c]) <= n });
const oneOf = (c: string, list: readonly string[]): Limit => ({ sql: `${c} in (${list.map((x) => `'${x}'`).join(",")})`, ok: (r) => list.includes(String(r[c])) });
const between = (c: string, a: number, b: number): Limit => ({ sql: `${c} between ${a} and ${b}`, ok: (r) => Number(r[c]) >= a && Number(r[c]) <= b });
const isList = (c: string): Limit => ({ sql: `jsonb_typeof(${c}) = 'array'`, ok: (r) => Array.isArray(r[c]) });
const aPath: Limit[] = [
  { sql: `char_length(path) between 1 and ${PATH_LETTERS}`, ok: (r) => letters(r.path) >= 1 && letters(r.path) <= PATH_LETTERS },
];

export const LIMITS: Readonly<Record<SafetyTable, readonly Limit[]>> = {
  code_safety_runs: [
    oneOf("status", ["starting", "auditing", "ready", "fixing", "checked", "stopped"]), oneOf("stage", STAGES), most("branch", 255),
    { sql: "sha = '' or sha ~ '^[0-9a-f]{40}$'", ok: (r) => /^(?:[0-9a-f]{40})?$/.test(String(r.sha)) },
    { sql: `pg_column_size(cursor) <= ${CURSOR_BYTES}`, ok: (r) => jsonbBytes(r.cursor) <= CURSOR_BYTES },
    { sql: `threat is null or pg_column_size(threat) <= ${THREAT_BYTES}`, ok: (r) => r.threat === null || jsonbBytes(r.threat) <= THREAT_BYTES },
    isList("gaps"), most("fix_branch", 255), between("fix_round", 0, ROUNDS_MAX), most("reason", REASON_MAX),
  ],
  code_safety_files: [...aPath, { sql: null, ok: (r) => bytes(String(r.path)) <= PATH_BYTES }, between("heat", 0, 2)],
  code_safety_findings: [
    between("no", 1, 1000), { sql: "fp ~ '^[0-9a-f]{32}$'", ok: (r) => /^[0-9a-f]{32}$/.test(String(r.fp)) },
    oneOf("severity", ["now", "soon", "worth", "know"]), oneOf("confidence", ["confirmed", "likely"]), oneOf("reach", ["anyone", "signed_in", "insider", "none"]),
    oneOf("gain", ["everything", "others_data", "limited", "hardening"]), ...aPath,
    { sql: "line >= 0", ok: (r) => Number(r.line) >= 0 }, { sql: "line_to >= line", ok: (r) => Number(r.line_to) >= Number(r.line) },
    ...(["title", "how", "impact", "evidence", "fix", "must"] as const).map((k) => most(k, WORDS_MAX[k])),
    oneOf("found_by", ["rule", "model"]), oneOf("who", ["xode", "person"]), isList("also"),
    oneOf("status", ["open", "refuted", "dismissed", "yours_done", "fixing", "closed", "still_open"]), most("why", WORDS_MAX.why),
  ],
};

/** Columns that may be empty. Every other one has to have something in it. */
export const MAY_BE_NULL: Readonly<Record<SafetyTable, readonly string[]>> = {
  code_safety_runs: ["audit_job_id", "fix_job_id", "threat", "counts", "estimate", "ended_at"],
  code_safety_files: ["unread"],
  code_safety_findings: ["rule", "finder", "judge", "part", "closure"],
};

/** Why the database would not take this row, as it stands after the write, or null. Its ids are not looked at. */
export function refusal(table: SafetyTable, row: Row): string | null {
  for (const [c, v] of Object.entries(row)) {
    if ((v === null || v === undefined) && !MAY_BE_NULL[table].includes(c)) return `null value in column "${c}" violates not-null constraint`;
    if (typeof v === "number" && (!Number.isInteger(v) || Math.abs(v) > INT_MAX)) return `value "${v}" is out of range for type integer (${c})`;
    if (soundAll(v) !== v) return `unsupported Unicode escape sequence (${c})`;
  }
  const bad = LIMITS[table].find((l) => !l.ok(row));
  return bad ? `new row for relation "${table}" violates check constraint: ${bad.sql ?? "index row size exceeds btree version 4 maximum 2704"}` : null;
}
