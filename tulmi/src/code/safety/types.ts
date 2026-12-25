/**
 * /safety, THE WORDS EVERY PART OF IT SHARES (docs/code-safety.md): the classes of weakness, the ledger of what was read, a check (a run),
 * a finding, and what one of its jobs carries in its own state. Numbers here are caps, and each is said to the person when it is hit.
 */
import type { Audit } from "../resources/audit.js";

export const RULES_V = 1;
export const FILES_MAX = 20_000;
export const FINDINGS_MAX = 300;
/** The rules may fill at most this many of them, and one class at most CLASS_ROWS_MAX rows: the rest of its places are folded into its last row. */
export const RULE_FINDINGS_MAX = 200;
export const CLASS_ROWS_MAX = 40;
export const ALSO_MAX = 100;
export const GAPS_MAX = 200;
/** Kept by risk (sure, then a sink a door reaches, then the rest), never by line. */
export const LEADS_PER_FILE = 60;
export const LEADS_PER_PACK = 25;
export const HISTORY_COMMITS = 300;
export const RECHECK_ROUNDS = 2;

export const LENSES = ["access", "input", "data", "logic", "setup"] as const;
export type LensId = (typeof LENSES)[number];

export const CLASS_IDS = [
  "secret.code", "secret.history", "secret.file", "dep.known", "dep.loose", "ci.workflow", "infra.config", "web.headers", "ai.planted",
  "auth.missing", "auth.object", "auth.role", "auth.session", "auth.csrf", "auth.token", "auth.webhook", "db.rules",
  "in.sql", "in.command", "in.code", "in.path", "in.ssrf", "in.xss", "in.redirect", "in.proto", "in.upload", "in.xml",
  "data.exposed", "data.crypto", "data.transport", "data.client",
  "logic.race", "logic.trust", "limit.abuse", "logic.open", "ai.tools",
  "chain.cross",
] as const;
export type ClassId = (typeof CLASS_IDS)[number];
/** Classes that belong to the whole project, not to a file. */
export const WHOLE_CLASSES = ["secret.history", "dep.known", "chain.cross"] as const;
export type WholeClass = (typeof WHOLE_CLASSES)[number];

export type FileKind =
  | "source" | "markup" | "config" | "sql" | "ci" | "infra" | "manifest" | "lock" | "test" | "doc" | "style" | "data"
  | "env_example" | "secret" | "vendored" | "generated" | "binary" | "submodule";

/** Why a file could not be read (by a model, and by the rules too where `rules` is false in GAP_WORDS). */
export type UnreadCode =
  | "secret_file" | "secret_unmasked" | "too_big" | "vendored" | "generated" | "binary" | "submodule" | "lfs" | "link" | "missing" | "lockfile";
export type GapCode = UnreadCode
  | "not_reached" | "model_down" | "weak_answer" | "tree_cut" | "files_cap" | "findings_cap" | "leads_cap" | "history_old" | "history_cut" | "history_rate"
  | "held_lines" | "prompt_withheld" | "unsure"
  | "lock_unsupported" | "lock_unread" | "deps_unreachable" | "deps_cap" | "chain_skipped" | "chain_cap" | "no_threat_model" | "always_live" | "always_settings" | "always_branches";
/** Why a class does not apply to a file. Decided by code only. "rules_only" (tests, docs, styles, data) is shown in its own words, "checked by rules, not read by a model", never as "does not apply". */
export type NaCode = "kind" | "rules_only" | "no_web" | "no_html" | "no_db" | "no_sql" | "no_llm" | "no_xml" | "no_money" | "no_crypto" | "not_client" | "whole_project";

export interface Lead { id: string; rule: string; cls: ClassId; line: number; sure: boolean; ruling?: "flaw" | "safe" | "unruled"; why?: string }

/** One lens on one file. `need` windows owed, `done` the ones closed on evidence. `unsure`: classes the reader could not settle: "again" is owed a second look (open), "gap" had it. */
export interface LensMark { need: number; done: number[]; depth: "close" | "once"; model?: string; tries: number; gap?: GapCode; unsure?: Partial<Record<ClassId, "again" | "gap">> }

export interface SafetyFile {
  runId: string; path: string; blobSha: string; size: number; kind: FileKind;
  heat: 0 | 1 | 2;
  /** Set: no model reads it. */
  unread: UnreadCode | null;
  /** The rules have run over it. */
  swept: boolean;
  leads: Lead[];
  /** The doors in this file, 20 at most, and the project's files it imports, 60 at most: what heat, the neighbour card and the cross-file paths are made from. */
  entries: Array<Omit<EntryPoint, "path">>;
  imports: string[];
  na: Partial<Record<ClassId, NaCode>>;
  lens: Partial<Record<LensId, LensMark>>;
}

export type CellState = "looked" | "na" | "gap" | "open";
export interface Cell { state: CellState; by?: "rule" | "model" | "both"; depth?: "close" | "once"; why?: NaCode | GapCode }

export interface Gap { code: GapCode; what: string; n: number }
/** `chain.cross`: `of` the paths from a door to a risky line that cross files, as code found them; `n` those read in one view. */
export interface WholeMark { state: CellState; why?: GapCode; n?: number; of?: number }

export type RunStatus = "starting" | "auditing" | "ready" | "fixing" | "checked" | "stopped";
export const LIVE_STATUSES: readonly RunStatus[] = ["starting", "auditing", "fixing"];
export const STAGES = ["list", "sweep", "history", "deps", "threat", "hunt", "chain", "refute", "settle"] as const;
export type Stage = (typeof STAGES)[number];

export interface EntryPoint {
  path: string; line: number; kind: "http" | "webhook" | "ipc" | "queue" | "cron" | "cli" | "action" | "rpc" | "page";
  name: string; guarded: "yes" | "no" | "unknown";
}
export interface ThreatModel {
  does: string;                                                              // 600
  actors: Array<{ name: string; may: string }>;                              // 8 x (60, 200)
  assets: string[];                                                          // 10 x 160
  entries: EntryPoint[];                                                     // 200, from code
  journeys: Array<{ name: string; why: string; paths: string[] }>;           // 12, paths checked by code
}
/** What the sweep learnt about the project, used for "applies" and for heat. "no" only when it was proven (ledger.ts settleFacts). */
export type Known = "yes" | "no" | "unknown";
export const FACTS = ["web", "html", "db", "sql", "llm", "xml", "money", "client", "crypto"] as const;
export type Fact = (typeof FACTS)[number];
export type ProjectFacts = Record<Fact, Known>;
export interface SafetyCursor {
  historyPage?: number; depsAt?: number; downWaves?: number; facts?: ProjectFacts; dropped?: number;
  /** Planted controls by model: [asked, missed]. Over 1 in 5 missed after 10: that model's windows are open again and it is not asked. */
  controls?: Record<string, [number, number]>;
}

export interface Estimate { files: number; chars: number; calls: number; minutes: number; paise: number }
export interface Counts {
  files: number; read: number; rulesOnly: number; unread: number; notReached: number;
  cells: { looked: number; na: number; gap: number; open: number };
  findings: Record<Severity, number>;
}

export interface SafetyRun {
  id: string; userId: string; projectId: string;
  auditJobId: string | null; fixJobId: string | null;
  status: RunStatus; stage: Stage; partial: boolean; version: number;
  branch: string; sha: string; isPublic: boolean; rulesV: number;
  cursor: SafetyCursor; threat: ThreatModel | null;
  whole: Partial<Record<WholeClass, WholeMark>>;
  counts: Counts | null; gaps: Gap[]; estimate: Estimate | null;
  fixBranch: string; fixRound: number; reason: string;
  createdAt: number; updatedAt: number; endedAt: number | null;
}

export type Severity = "now" | "soon" | "worth" | "know";
export type Reach = "anyone" | "signed_in" | "insider" | "none";
export type Gain = "everything" | "others_data" | "limited" | "hardening";
export type Confidence = "confirmed" | "likely";
export type FindingStatus =
  | "open" | "refuted" | "dismissed" | "yours_done" | "fixing" | "closed" | "still_open";

export interface TrailStep { path: string; line: number; note: string; blob?: string }         // note 160; blob: the file's blob sha when it was read
export interface Closure { state: "closed" | "open" | "unsure"; how: "rule" | "model"; sha: string; path?: string; line?: number; why: string; at: number }

export interface SafetyFinding {
  runId: string; no: number;                 // what people see and type
  fp: string;                                // fingerprint, ledger.ts fpOf
  cls: ClassId; severity: Severity; confidence: Confidence; reach: Reach; gain: Gain;
  path: string; line: number; lineTo: number; blobSha: string;
  /** spanHash of the lines. "" for secrets: a line with a weak password can be guessed from its hash. */
  spanHash: string;
  title: string;                             // 90, made by code: "<class words> in <file name>"
  how: string;                               // 700: how someone gets in
  impact: string;                            // 400
  evidence: string;                          // 400: why we say so, never the code
  fix: string;                               // 700: what to change
  must: string;                              // 200: what has to be true afterwards
  trail: TrailStep[];                        // at most 6
  touches: string[];                         // files a fix likely changes, at most 6, checked against the tree
  by: "rule" | "model"; rule?: string;
  finder?: string; judge?: string;           // model ids
  who: "xode" | "person"; steps: string[];   // for the person, 6 x 300
  also: string[];                            // same flaw at further places, "path:line", at most ALSO_MAX; every one has to close
  status: FindingStatus; why: string;        // 300
  part?: number; closure: Closure | null;
}
export type NewFinding = Omit<SafetyFinding, "runId" | "no" | "status" | "why" | "closure" | "also"> & { also?: string[] };

/** What a job of ours carries in its own state. */
export interface SafetyState {
  v: 1; kind: "audit" | "fix" | "part"; runId: string;
  step?: "setup" | "prep";
  /** The findings this job answers for (a part: its own). Numbers only: the words are read from the table when a prompt is built (fix.ts briefFor). */
  picks?: number[];
  prepped?: boolean;
  round?: number;
  /** Quiet-words fix rounds used. */
  hush?: number;
  /** A private repo, and the rewording rounds are used up: this exact staged set (stagedFingerprint) may go as it is. */
  loudOk?: string;
  /** The head the last re-check read, and what it left open: written on every pass, before the job goes anywhere. */
  recheckedSha?: string;
  open?: number[];
  /** A lead: each part's own findings, by part number. */
  parts?: Record<number, number[]>;
  /** Models that wrote parts, so the reader is of another family. */
  writers?: string[];
}
declare module "../agent/types.js" { interface AgentState { safety?: SafetyState } }

/** The one place that says "safety" is a phase (agent/types.ts is held). */
export const SAFETY_PHASE = "safety" as const;
export const isSafetyPhase = (p: string): boolean => p === SAFETY_PHASE;

export type DepsAudit = Audit;
