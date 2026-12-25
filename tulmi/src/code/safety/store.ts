/**
 * WHERE SAFETY CHECKS ARE KEPT (migration 0146: code_safety_runs, code_safety_files, code_safety_findings), Supabase with a memory twin, as every
 * other store here has it.
 *
 * ONE CHECK AT WORK PER PROJECT is the database's word (a partial unique index), for a new run and for an old one that starts again: both throw
 * SafetyBusy with the run that is in the way. A patch can say which states it may be made from, and at which version, so a yes to a list the person
 * no longer sees changes nothing.
 *
 * NO CODE IS KEPT HERE. A file's row is names, places and marks; a finding is a place and our own words, and every one of those words goes through the
 * secret scan and its length before it is written, by either store (cleanFinding). The tables have no policy: only the server reads them.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import { redactText } from "../work/worklog.js";
import { hasGap } from "./ledger.js";
import { maskText } from "./mask.js";
import {
  ALSO_MAX, LIVE_STATUSES, RULES_V,
  type Closure, type Estimate, type FindingStatus, type NewFinding, type RunStatus, type SafetyFile, type SafetyFinding, type SafetyRun, type ThreatModel,
} from "./types.js";

export interface NewRun { userId: string; projectId: string; branch: string; isPublic: boolean; estimate: Estimate }
export type RunPatch = Partial<Omit<SafetyRun, "id" | "userId" | "projectId" | "createdAt" | "updatedAt">>;

/** The project has a check at work already: this one. "" when it ended in the same moment. */
export class SafetyBusy extends Error {
  constructor(readonly runId: string) {
    super("A safety check of this project is already going.");
    this.name = "SafetyBusy";
  }
}

export interface SafetyStore {
  /** Throws SafetyBusy when the project has a live run (the partial unique index, code 23505). */
  createRun(n: NewRun): Promise<SafetyRun>;
  run(id: string): Promise<SafetyRun | null>;
  latest(projectId: string): Promise<SafetyRun | null>;
  /** Newest first. */
  ofProject(projectId: string, limit: number): Promise<SafetyRun[]>;
  /**
   * `if`: only while the run is in one of these states (and, when given, at this version). Null: it was not. Throws SafetyBusy when the patch would make a second
   * live run, as createRun does. `endedAt` follows the status when the patch does not say it: a run that ends gets the time, one that is live again loses it.
   */
  patchRun(id: string, patch: RunPatch, o?: { if?: readonly RunStatus[]; version?: number }): Promise<SafetyRun | null>;
  /** Upsert by (run, path), 500 a request. */
  putFiles(runId: string, files: readonly SafetyFile[]): Promise<void>;
  /** All of them, 1,000 a request, by path. */
  files(runId: string): Promise<SafetyFile[]>;
  /** By path, the first page is 1. `gaps`: something in reach was not looked at. `read`: everything that applies was. */
  filesPage(runId: string, o: { page: number; size: number; only?: "gaps" | "read" }): Promise<{ files: SafetyFile[]; total: number }>;
  /**
   * Upsert by (run, fp). A known fp keeps its no, status, why and closure. New ones get the next numbers, in the order given: the caller gives them worst first and within
   * the caps (gates.ts merge). Answers the rows as they are kept, in the order given.
   */
  putFindings(runId: string, list: readonly NewFinding[]): Promise<SafetyFinding[]>;
  /** By no. */
  findings(runId: string): Promise<SafetyFinding[]>;
  finding(runId: string, no: number): Promise<SafetyFinding | null>;
  patchFinding(runId: string, no: number, patch: Partial<SafetyFinding>, o?: { if?: readonly FindingStatus[] }): Promise<SafetyFinding | null>;
  /** The findings the person dismissed in the project's kept runs, newest first: the end of a check compares what they rested on. */
  dismissed(projectId: string): Promise<SafetyFinding[]>;
  /** Ledger rows of runs ended over 30 days ago; runs over 180 days old that are not among the newest 3. Never the live one. */
  prune(projectId: string, now: number): Promise<void>;
}

const DAY = 86_400_000;
const FILES_KEPT = 30 * DAY;
const RUNS_KEPT = 180 * DAY;
const RUNS_ALWAYS = 3;
const live = (s: RunStatus): boolean => LIVE_STATUSES.includes(s);

// --------------------------------------------------------- what may be kept

const CAPS = { title: 90, how: 700, impact: 400, evidence: 400, fix: 700, must: 200, why: 300 } as const;
type Worded = keyof typeof CAPS;
/** Masked as a text for a model is, and whole: what is cut first may not look like a secret any more. Then through the scan of every row, and only then cut. */
const words = (s: string, max: number): string => redactText(maskText(s), max).trim();
const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** The parts of a finding that a patch or a new row brings, each through the scan and its cap. Keys that are not there stay away. */
function cleanParts<T extends Partial<SafetyFinding>>(f: T): T {
  const o: Partial<SafetyFinding> = { ...f };
  for (const k of Object.keys(CAPS) as Worded[]) if (o[k] !== undefined) o[k] = words(o[k], CAPS[k]);
  if (o.steps) o.steps = o.steps.slice(0, 6).map((s) => words(s, 300));
  if (o.trail) o.trail = o.trail.slice(0, 6).map((t) => ({ path: t.path, line: whole(t.line), note: words(t.note, 160), ...(t.blob ? { blob: t.blob } : {}) }));
  if (o.touches) o.touches = o.touches.slice(0, 6);
  if (o.also) o.also = o.also.slice(0, ALSO_MAX);
  if (o.closure) o.closure = { ...o.closure, why: words(o.closure.why, 300) };
  if (o.line !== undefined) o.line = whole(o.line);
  if (o.lineTo !== undefined) o.lineTo = Math.max(whole(o.lineTo), o.line ?? 0);
  // A secret's line is never hashed, whoever made the finding: a weak password can be guessed from its hash.
  if (o.cls?.startsWith("secret.")) o.spanHash = "";
  return o as T;
}

/** Every text of a finding through redactText and the length caps of types.ts. Used by both stores before a write. */
export function cleanFinding(f: NewFinding): NewFinding {
  return cleanParts(f);
}

const THREAT_CHARS_MAX = 60_000;

/** The threat model's words are a model's, made from the repo's: scanned and cut like a finding's. The doors furthest down the list go first when it is too long for its column. */
function cleanThreat(t: ThreatModel): ThreatModel {
  const out: ThreatModel = {
    does: words(t.does, 600),
    actors: t.actors.slice(0, 8).map((a) => ({ name: words(a.name, 60), may: words(a.may, 200) })),
    assets: t.assets.slice(0, 10).map((a) => words(a, 160)),
    entries: t.entries.slice(0, 200).map((e) => ({ ...e, name: words(e.name, 200) })),
    journeys: t.journeys.slice(0, 12).map((j) => ({ name: words(j.name, 160), why: words(j.why, 300), paths: j.paths.slice(0, 12) })),
  };
  while (out.entries.length && JSON.stringify(out).length > THREAT_CHARS_MAX) out.entries.pop();
  return out;
}

function cleanRunPatch(p: RunPatch, at: number): RunPatch {
  const o: RunPatch = { ...p };
  if (o.reason !== undefined) o.reason = words(o.reason, 300);
  if (o.threat) o.threat = cleanThreat(o.threat);
  if (o.status !== undefined && o.endedAt === undefined) o.endedAt = live(o.status) ? null : at;
  for (const k of Object.keys(o) as Array<keyof RunPatch>) if (o[k] === undefined) delete o[k];
  return o;
}

/** A lead's `why` is a model's sentence, and a door's name is the repo's own text. */
const cleanFile = (runId: string, f: SafetyFile): SafetyFile => ({
  ...f, runId,
  leads: f.leads.map((l) => (l.why === undefined ? l : { ...l, why: words(l.why, 200) })),
  entries: f.entries.map((e) => ({ ...e, name: words(e.name, 200) })),
});

/** The last row for each key: one statement may not write a row twice. */
const lastOf = <T>(list: readonly T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()];
/** The first of each fingerprint: the list is worst first. */
const firstOf = (list: readonly NewFinding[]): NewFinding[] => {
  const seen = new Set<string>();
  return list.filter((f) => !seen.has(f.fp) && !!seen.add(f.fp));
};
const byPath = (a: SafetyFile, b: SafetyFile): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const newest = (a: SafetyRun, b: SafetyRun): number => b.createdAt - a.createdAt;

/** What a prune takes, from the project's runs newest first. */
function pruned(runs: readonly SafetyRun[], now: number): { files: string[]; runs: string[] } {
  const old = runs.filter((r, i) => !live(r.status) && i >= RUNS_ALWAYS && now - r.createdAt > RUNS_KEPT).map((r) => r.id);
  const files = runs.filter((r) => !live(r.status) && now - (r.endedAt ?? r.updatedAt) > FILES_KEPT && !old.includes(r.id)).map((r) => r.id);
  return { files, runs: old };
}

// ------------------------------------------------------------------ memory

/** Enough for a server with no database, and for every test. */
export class MemorySafetyStore implements SafetyStore {
  private readonly runs = new Map<string, SafetyRun & { seq: number }>();
  private readonly ledger = new Map<string, Map<string, SafetyFile>>();
  private readonly found = new Map<string, SafetyFinding[]>();
  private seq = 0;

  constructor(private readonly now: () => number = Date.now) {}

  private out(r: SafetyRun & { seq: number }): SafetyRun {
    const { seq: _s, ...run } = r;
    return structuredClone(run);
  }

  private busy(projectId: string, but?: string): void {
    for (const r of this.runs.values()) if (r.projectId === projectId && r.id !== but && live(r.status)) throw new SafetyBusy(r.id);
  }

  /** Newest first; two made in the same millisecond, the later one first. */
  private of(projectId: string): Array<SafetyRun & { seq: number }> {
    return [...this.runs.values()].filter((r) => r.projectId === projectId).sort((a, b) => newest(a, b) || b.seq - a.seq);
  }

  async createRun(n: NewRun): Promise<SafetyRun> {
    this.busy(n.projectId);
    const at = this.now();
    const run = {
      id: randomUUID(), userId: n.userId, projectId: n.projectId, auditJobId: null, fixJobId: null, status: "starting" as const, stage: "list" as const, partial: false, version: 1,
      branch: n.branch, sha: "", isPublic: n.isPublic, rulesV: RULES_V, cursor: {}, threat: null, whole: {}, counts: null, gaps: [], estimate: structuredClone(n.estimate),
      fixBranch: "", fixRound: 0, reason: "", createdAt: at, updatedAt: at, endedAt: null, seq: (this.seq += 1),
    };
    this.runs.set(run.id, run);
    return this.out(run);
  }

  async run(id: string): Promise<SafetyRun | null> {
    const r = this.runs.get(id);
    return r ? this.out(r) : null;
  }

  async latest(projectId: string): Promise<SafetyRun | null> {
    return (await this.ofProject(projectId, 1))[0] ?? null;
  }

  async ofProject(projectId: string, limit: number): Promise<SafetyRun[]> {
    return this.of(projectId).slice(0, limit).map((r) => this.out(r));
  }

  async patchRun(id: string, patch: RunPatch, o: { if?: readonly RunStatus[]; version?: number } = {}): Promise<SafetyRun | null> {
    const r = this.runs.get(id);
    if (!r || (o.if && !o.if.includes(r.status)) || (o.version !== undefined && r.version !== o.version)) return null;
    const at = this.now();
    const next = { ...r, ...structuredClone(cleanRunPatch(patch, at)), updatedAt: at };
    if (live(next.status)) this.busy(r.projectId, id);
    this.runs.set(id, next);
    return this.out(next);
  }

  async putFiles(runId: string, files: readonly SafetyFile[]): Promise<void> {
    const rows = this.ledger.get(runId) ?? new Map<string, SafetyFile>();
    for (const f of files) rows.set(f.path, structuredClone(cleanFile(runId, f)));
    this.ledger.set(runId, rows);
  }

  async files(runId: string): Promise<SafetyFile[]> {
    return [...(this.ledger.get(runId)?.values() ?? [])].sort(byPath).map((f) => structuredClone(f));
  }

  async filesPage(runId: string, o: { page: number; size: number; only?: "gaps" | "read" }): Promise<{ files: SafetyFile[]; total: number }> {
    const all = (await this.files(runId)).filter((f) => !o.only || (o.only === "gaps" ? hasGap(f) : f.swept && !hasGap(f)));
    const from = (Math.max(1, o.page) - 1) * o.size;
    return { files: all.slice(from, from + o.size), total: all.length };
  }

  async putFindings(runId: string, list: readonly NewFinding[]): Promise<SafetyFinding[]> {
    const rows = this.found.get(runId) ?? [];
    let no = rows.reduce((n, r) => Math.max(n, r.no), 0);
    const out: SafetyFinding[] = [];
    for (const raw of firstOf(list)) {
      const f = structuredClone(cleanFinding(raw));
      const at = rows.findIndex((r) => r.fp === f.fp);
      const had = rows[at];
      const row: SafetyFinding = had
        ? { ...f, runId, no: had.no, status: had.status, why: had.why, closure: had.closure, also: f.also ?? had.also, ...(f.part ?? had.part ? { part: f.part ?? had.part } : {}) }
        : { ...f, runId, no: (no += 1), status: "open", why: "", closure: null, also: f.also ?? [] };
      if (had) rows[at] = row; else rows.push(row);
      out.push(structuredClone(row));
    }
    this.found.set(runId, rows);
    return out;
  }

  async findings(runId: string): Promise<SafetyFinding[]> {
    return [...(this.found.get(runId) ?? [])].sort((a, b) => a.no - b.no).map((f) => structuredClone(f));
  }

  async finding(runId: string, no: number): Promise<SafetyFinding | null> {
    const f = this.found.get(runId)?.find((x) => x.no === no);
    return f ? structuredClone(f) : null;
  }

  async patchFinding(runId: string, no: number, patch: Partial<SafetyFinding>, o: { if?: readonly FindingStatus[] } = {}): Promise<SafetyFinding | null> {
    const rows = this.found.get(runId) ?? [];
    const at = rows.findIndex((x) => x.no === no);
    const had = rows[at];
    if (!had || (o.if && !o.if.includes(had.status))) return null;
    const { runId: _r, no: _n, fp: _f, ...rest } = cleanParts(patch);
    const next = { ...had, ...structuredClone(rest) };
    rows[at] = next;
    return structuredClone(next);
  }

  async dismissed(projectId: string): Promise<SafetyFinding[]> {
    const lists = await Promise.all(this.of(projectId).map((r) => this.findings(r.id)));
    return lists.flat().filter((f) => f.status === "dismissed");
  }

  async prune(projectId: string, now: number): Promise<void> {
    const gone = pruned(this.of(projectId), now);
    for (const id of [...gone.files, ...gone.runs]) this.ledger.delete(id);
    for (const id of gone.runs) { this.runs.delete(id); this.found.delete(id); }
  }
}

// ---------------------------------------------------------------- Supabase

const RUNS = "code_safety_runs";
const FILES = "code_safety_files";
const FINDINGS = "code_safety_findings";
const UNIQUE = "23505";
const WRITE = 500;
/** PostgREST gives no more than this many rows an answer. */
const PAGE = 1_000;

type Row = Record<string, unknown>;
const iso = (n: number | null): string | null => (n === null ? null : new Date(n).toISOString());
const ms = (s: unknown): number => Date.parse(String(s));

/** Each field of a run and its column. The three times are written by hand. */
const RUN_COLUMNS: ReadonlyArray<[keyof RunPatch, string]> = [
  ["auditJobId", "audit_job_id"], ["fixJobId", "fix_job_id"], ["status", "status"], ["stage", "stage"], ["partial", "partial"], ["version", "version"], ["branch", "branch"], ["sha", "sha"],
  ["isPublic", "is_public"], ["rulesV", "rules_v"], ["cursor", "cursor"], ["threat", "threat"], ["whole", "whole"], ["counts", "counts"], ["gaps", "gaps"], ["estimate", "estimate"],
  ["fixBranch", "fix_branch"], ["fixRound", "fix_round"], ["reason", "reason"],
];

function runRow(p: RunPatch): Row {
  const o: Row = {};
  for (const [key, column] of RUN_COLUMNS) if (p[key] !== undefined) o[column] = p[key];
  if (p.endedAt !== undefined) o.ended_at = iso(p.endedAt);
  return o;
}

function toRun(r: Row): SafetyRun {
  const o: Row = {
    id: r.id, userId: r.user_id, projectId: r.project_id, createdAt: ms(r.created_at), updatedAt: ms(r.updated_at), endedAt: r.ended_at ? ms(r.ended_at) : null,
  };
  for (const [key, column] of RUN_COLUMNS) o[key] = r[column] ?? null;
  return o as unknown as SafetyRun;
}

const fileRow = (f: SafetyFile): Row => ({
  run_id: f.runId, path: f.path, blob_sha: f.blobSha, size: f.size, kind: f.kind, heat: f.heat, unread: f.unread, swept: f.swept,
  leads: f.leads, entries: f.entries, imports: f.imports, na: f.na, lens: f.lens, has_gap: hasGap(f),
});
const toFile = (r: Row): SafetyFile => ({
  runId: r.run_id, path: r.path, blobSha: r.blob_sha, size: r.size, kind: r.kind, heat: r.heat, unread: r.unread ?? null, swept: r.swept,
  leads: r.leads, entries: r.entries, imports: r.imports, na: r.na, lens: r.lens,
} as SafetyFile);

/** Each field of a finding and its column. `run_id` and `no` name the row. */
const FINDING_COLUMNS: ReadonlyArray<[keyof SafetyFinding, string]> = [
  ["cls", "class"], ["severity", "severity"], ["confidence", "confidence"], ["reach", "reach"], ["gain", "gain"], ["path", "path"], ["line", "line"], ["lineTo", "line_to"],
  ["blobSha", "blob_sha"], ["spanHash", "span_hash"], ["title", "title"], ["how", "how"], ["impact", "impact"], ["evidence", "evidence"], ["fix", "fix"], ["must", "must"],
  ["trail", "trail"], ["touches", "touches"], ["by", "found_by"], ["rule", "rule"], ["finder", "finder"], ["judge", "judge"], ["who", "who"], ["steps", "steps"], ["also", "also"],
  ["status", "status"], ["why", "why"], ["part", "part"], ["closure", "closure"],
];
/** Columns that may be empty, and are left out of a finding when they are. */
const OPTIONAL: ReadonlySet<string> = new Set(["rule", "finder", "judge", "part"]);

function findingRow(f: Partial<SafetyFinding>): Row {
  const o: Row = {};
  for (const [key, column] of FINDING_COLUMNS) if (f[key] !== undefined) o[column] = f[key];
  return o;
}

function toFinding(r: Row): SafetyFinding {
  const o: Row = { runId: r.run_id, no: r.no, fp: r.fp };
  for (const [key, column] of FINDING_COLUMNS) {
    const v = r[column] ?? null;
    if (v === null && OPTIONAL.has(key)) continue;
    o[key] = v;
  }
  return { ...o, closure: (o.closure as Closure | null) ?? null } as unknown as SafetyFinding;
}

type Answer = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

export class SupabaseSafetyStore implements SafetyStore {
  constructor(private readonly sb: SupabaseClient) {}

  private ok(a: Answer, what: string): Row[] {
    if (a.error) throw new Error(`${what} failed: ${a.error.message}`);
    return (a.data as Row[] | null) ?? [];
  }

  /** One row or none, and SafetyBusy for the index that allows one live run a project. */
  private async one(a: Answer, what: string, projectId: () => Promise<string>): Promise<Row | null> {
    if (a.error?.code === UNIQUE) {
      const { data } = await this.sb.from(RUNS).select("id").eq("project_id", await projectId()).in("status", [...LIVE_STATUSES]).limit(1);
      throw new SafetyBusy(String((data as Row[] | null)?.[0]?.id ?? ""));
    }
    return this.ok(a, what)[0] ?? null;
  }

  /** Every row of a query, a page at a time. `page` gives the query fresh each time, in a fixed order. */
  private async all(what: string, page: (from: number, to: number) => PromiseLike<Answer>): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const rows = this.ok(await page(from, from + PAGE - 1), what);
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  async createRun(n: NewRun): Promise<SafetyRun> {
    const a = await this.sb.from(RUNS).insert({
      user_id: n.userId, project_id: n.projectId, branch: n.branch, is_public: n.isPublic, estimate: n.estimate, rules_v: RULES_V,
    }).select("*");
    const row = await this.one(a, `${RUNS}: create`, async () => n.projectId);
    if (!row) throw new Error(`${RUNS}: create gave no row back`);
    return toRun(row);
  }

  async run(id: string): Promise<SafetyRun | null> {
    const row = this.ok(await this.sb.from(RUNS).select("*").eq("id", id).limit(1), `${RUNS}: read`)[0];
    return row ? toRun(row) : null;
  }

  async latest(projectId: string): Promise<SafetyRun | null> {
    return (await this.ofProject(projectId, 1))[0] ?? null;
  }

  async ofProject(projectId: string, limit: number): Promise<SafetyRun[]> {
    return this.ok(await this.sb.from(RUNS).select("*").eq("project_id", projectId).order("created_at", { ascending: false }).limit(limit), `${RUNS}: list`).map(toRun);
  }

  async patchRun(id: string, patch: RunPatch, o: { if?: readonly RunStatus[]; version?: number } = {}): Promise<SafetyRun | null> {
    const at = Date.now();
    // One write that holds only while the row is still in the state it was read in: the row's own compare-and-set.
    let q = this.sb.from(RUNS).update({ ...runRow(cleanRunPatch(patch, at)), updated_at: iso(at) }).eq("id", id);
    if (o.if) q = q.in("status", [...o.if]);
    if (o.version !== undefined) q = q.eq("version", o.version);
    const row = await this.one(await q.select("*"), `${RUNS}: update`, async () => (await this.run(id))?.projectId ?? "");
    return row ? toRun(row) : null;
  }

  async putFiles(runId: string, files: readonly SafetyFile[]): Promise<void> {
    const rows = lastOf(files, (f) => f.path).map((f) => fileRow(cleanFile(runId, f)));
    for (let i = 0; i < rows.length; i += WRITE) {
      this.ok(await this.sb.from(FILES).upsert(rows.slice(i, i + WRITE), { onConflict: "run_id,path" }), `${FILES}: write`);
    }
  }

  async files(runId: string): Promise<SafetyFile[]> {
    const rows = await this.all(`${FILES}: read`, (from, to) => this.sb.from(FILES).select("*").eq("run_id", runId).order("path").range(from, to));
    // The database's order is its language's; ours is the same everywhere.
    return rows.map(toFile).sort(byPath);
  }

  async filesPage(runId: string, o: { page: number; size: number; only?: "gaps" | "read" }): Promise<{ files: SafetyFile[]; total: number }> {
    const from = (Math.max(1, o.page) - 1) * o.size;
    const pick = (cols: string, head: boolean) => {
      let q = this.sb.from(FILES).select(cols, { count: "exact", head }).eq("run_id", runId);
      if (o.only === "gaps") q = q.eq("has_gap", true);
      if (o.only === "read") q = q.eq("has_gap", false).eq("swept", true);
      return q;
    };
    // Counted first: a page past the end is an empty page, and asking for its rows would be refused.
    const counted: Answer = await pick("path", true);
    this.ok(counted, `${FILES}: count`);
    const total = counted.count ?? 0;
    if (from >= total) return { files: [], total };
    const rows = this.ok(await pick("*", false).order("path").range(from, from + o.size - 1), `${FILES}: page`);
    return { files: rows.map(toFile), total };
  }

  async putFindings(runId: string, list: readonly NewFinding[]): Promise<SafetyFinding[]> {
    if (!list.length) return [];
    const had = new Map((await this.findings(runId)).map((f) => [f.fp, f]));
    let no = [...had.values()].reduce((n, f) => Math.max(n, f.no), 0);
    const clean = firstOf(list).map(cleanFinding);
    const rows = clean.map((f) => {
      const old = had.get(f.fp);
      // Every row names the same columns, and status, why and closure are never among them: a known row keeps its own, whatever the person did to it meanwhile.
      const { status: _s, why: _w, closure: _c, ...row } = findingRow(f);
      return {
        rule: null, finder: null, judge: null, ...row, run_id: runId, fp: f.fp, no: old?.no ?? (no += 1),
        also: f.also ?? old?.also ?? [], part: f.part ?? old?.part ?? null,
      };
    });
    for (let i = 0; i < rows.length; i += WRITE) {
      this.ok(await this.sb.from(FINDINGS).upsert(rows.slice(i, i + WRITE), { onConflict: "run_id,fp" }), `${FINDINGS}: write`);
    }
    const kept = new Map((await this.findings(runId)).map((f) => [f.fp, f]));
    return clean.flatMap((f) => kept.get(f.fp) ?? []);
  }

  async findings(runId: string): Promise<SafetyFinding[]> {
    return (await this.all(`${FINDINGS}: read`, (from, to) => this.sb.from(FINDINGS).select("*").eq("run_id", runId).order("no").range(from, to))).map(toFinding);
  }

  async finding(runId: string, no: number): Promise<SafetyFinding | null> {
    const row = this.ok(await this.sb.from(FINDINGS).select("*").eq("run_id", runId).eq("no", no).limit(1), `${FINDINGS}: read`)[0];
    return row ? toFinding(row) : null;
  }

  async patchFinding(runId: string, no: number, patch: Partial<SafetyFinding>, o: { if?: readonly FindingStatus[] } = {}): Promise<SafetyFinding | null> {
    const row = findingRow(cleanParts(patch));
    // Nothing to write is still a question of whether the row is in that state.
    if (!Object.keys(row).length) {
      const now = await this.finding(runId, no);
      return now && (!o.if || o.if.includes(now.status)) ? now : null;
    }
    let q = this.sb.from(FINDINGS).update(row).eq("run_id", runId).eq("no", no);
    if (o.if) q = q.in("status", [...o.if]);
    const got = this.ok(await q.select("*"), `${FINDINGS}: update`)[0];
    return got ? toFinding(got) : null;
  }

  async dismissed(projectId: string): Promise<SafetyFinding[]> {
    const runs = await this.ofProject(projectId, 200);
    if (!runs.length) return [];
    const order = new Map(runs.map((r, i) => [r.id, i]));
    const rows = await this.all(`${FINDINGS}: dismissed`, (from, to) =>
      this.sb.from(FINDINGS).select("*").in("run_id", [...order.keys()]).eq("status", "dismissed").order("run_id").order("no").range(from, to));
    return rows.map(toFinding).sort((a, b) => order.get(a.runId)! - order.get(b.runId)! || a.no - b.no);
  }

  async prune(projectId: string, now: number): Promise<void> {
    const gone = pruned(await this.ofProject(projectId, 200), now);
    if (gone.files.length) this.ok(await this.sb.from(FILES).delete().in("run_id", gone.files), `${FILES}: prune`);
    // Files and findings go with their run (on delete cascade). Not one that came alive since the list was read.
    if (gone.runs.length) this.ok(await this.sb.from(RUNS).delete().in("id", gone.runs).not("status", "in", `(${LIVE_STATUSES.join(",")})`), `${RUNS}: prune`);
  }
}

// ------------------------------------------------------------- the one store

let current: SafetyStore | null = null;

/** The store this server uses: Supabase when it has one, memory otherwise (where a restart forgets, and the routes still work). */
export function safetyStore(): SafetyStore {
  if (!current) {
    const sb = supabase();
    current = sb ? new SupabaseSafetyStore(sb) : new MemorySafetyStore();
  }
  return current;
}

export function setSafetyStoreForTests(s: SafetyStore | null): void { current = s; }
