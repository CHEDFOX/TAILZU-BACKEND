/**
 * THE PROJECT BRAIN, LAYER 4: WHAT THE CODE BOT KNOWS ABOUT A PROJECT, BUILT WHEN IT IS ADDED AND KEPT FRESH.
 * The story is in docs/code-project-brain.md. (`code/brain/` is the MODEL layer;
 * this is what the bot knows about one repo.)
 *
 *   snapshot.ts    the tree, then the code in one tarball (tar.ts), or blob by blob
 *   merkle.ts      what changed since last time, from git's own shas
 *   scan.ts symbols.ts graph.ts texts.ts tests.ts conventions.ts hotspots.ts
 *                  everything that is learned without a model
 *   summarize.ts   a cheap model, on a budget: lines for files, folders, the repo,
 *                  the features, a welcome
 *   memory.ts      the TAILZU.md text (kept in the database, not committed)
 *   baseline.ts    the plan of checks, and recordBaseline
 *   build.ts       one build, start to end
 *   store.ts       code_brain, code_brain_files, code_brain_dirs, code_brain_texts
 *
 * HERE: the door.
 *
 *   startProjectBrain   begins a build in the background (one per project at a
 *                       time) and answers with the status; `done` is the build
 *   buildProjectBrain   the same, waited for
 *   getProjectBrain     the status, progress, welcome, structure and features
 *   openProjectBrain    a handle over one project's brain with the questions
 *                       layer 5 asks: findSymbols, findTexts, findFiles,
 *                       neighbors, testsFor, feature, hotspots, file, paths
 *   ensureFresh         before a job starts: is the default branch where the
 *                       brain was built? if not, update it first
 *   BrainSync           GitHub's push webhook: mark the brain stale at once and
 *                       build it again after a minute of quiet, never inline
 *
 * Every function takes the person's id and looks the project up BY it, so a
 * project that is someone else's is not found (404), as in projects.ts.
 */
import { getConfig } from "../../config.js";
import type { ConnectorError } from "../../connectors/state.js";
import { coalescer } from "../../guard/coalesce.js";
import { withFallback } from "../../guard/timing.js";
import { assertAccess, ownProject, repoRef, type ProjectDeps } from "../projects.js";
import type { CodeProject } from "../store.js";
import { baselinePlan } from "./baseline.js";
import { classOf, isTestPath } from "./lang.js";
import { Meter, readEstimate, type CallFn, type ReadEstimate } from "./summarize.js";
import { basisOf, commitsSince, OVERVIEW_PAISE, OVERVIEW_TEXTS, overviewDue, tuneOverview, type OverviewInput } from "./overview.js";
import { callModel } from "../brain/gateway.js";
import { fillCopy, runBuild, type BuildMode, type ProjectBrainDeps, type ReadDepth } from "./build.js";
import type { CodeCopies } from "./copies.js";
import { aggregateHistory, coChanged, rankHotspots } from "./hotspots.js";
import { RepoGraph, mapFiles, type MapHit, type MapOptions, type MapSeeds } from "./repomap.js";
import { declaredDeps, type DeclaredDep } from "./registry.js";
import { queryWords, scoreFile, symbolScore } from "./search.js";
import { translationsOf } from "./texts.js";
import { projectBrainStore, type ProjectBrainStore } from "./store.js";
import {
  BUILD_DEAD_MS, IMPORT_BUDGET_DEFAULT, PUSH_DEBOUNCE_MS, publicStructure,
  type BaselineStep, type BrainRow, type BrainView, type Feature, type Hotspot, type StoredFile, type StoredText, type SymbolInfo,
} from "./types.js";

import { buildMap, type ProjectMap } from "./map.js";
import { buildBook, cleanAnswers, RUN_FILE, type ProjectBook } from "./book.js";
import { learn, ownerSays, prune, type Candidate, type LearnedFact } from "./learned.js";
import { mapAfterChanges, type MapChange } from "./mapupdate.js";
export { memoryMarkdown, withBaseline } from "./memory.js";
export { buildMap, checkSymbol, checkSymbols, componentCard, findInMap, keepMeanings, mapMarkdown, spanHash, MAP_VERSION, type MapComponent, type MapSymbol, type Placement, type ProjectMap, type SymbolCheck } from "./map.js";
export { bookBrief, bookForJobs, bookMarkdown, buildBook, cleanAnswers, CHAPTERS, CHAPTER_TITLES, OWNER_QUESTIONS, type BookFact, type Chapter, type OwnerAnswers, type ProjectBook } from "./book.js";
export { cleanCandidate, factsOf, learn, ownerSays, prune, sameFact, GUESS_LIFE_MS, LEARNED_MAX, type Candidate, type LearnedFact } from "./learned.js";
export { gitBlobSha, mapAfterChanges, MAP_DIR, type MapChange } from "./mapupdate.js";
export { baselinePlan, recordBaseline } from "./baseline.js";
export { diffSnapshots } from "./merkle.js";
export type { BuildMode, ProjectBrainDeps, ReadDepth } from "./build.js";
export type { DeclaredDep } from "./registry.js";
export type { BaselineResult, BrainView, Feature, Hotspot, StoredFile, StoredText, SymbolInfo } from "./types.js";
export { MemoryProjectBrainStore, SupabaseProjectBrainStore, projectBrainStore, resetProjectBrainStoreForTests } from "./store.js";
export type { ProjectBrainStore } from "./store.js";

// --------------------------------------------------------------------- views

/** The row as a person or a client sees it. A build that says it is running but has stopped moving is reported as failed. */
export function viewOf(row: BrainRow | null, o: { running?: boolean; now?: number } = {}): BrainView {
  if (!row) {
    return { status: "none", progress: { pct: 0, phase: "" }, headSha: "", builtAt: null, summaries: "none", welcome: "", structure: null, features: [], conventions: null, baseline: null, spentPaise: 0, error: "" };
  }
  const dead = row.status === "building" && !o.running && (o.now ?? Date.now()) - row.updatedAt > BUILD_DEAD_MS;
  return {
    status: dead ? "failed" : row.status, progress: row.progress, headSha: row.headSha, builtAt: row.builtAt, summaries: row.summariesState, welcome: row.welcome,
    structure: publicStructure(row.structure), features: row.features, conventions: row.conventions, baseline: row.baseline, spentPaise: row.spentPaise,
    error: dead ? "The build stopped before it finished. Start it again." : row.error,
    ...(row.book?.owner ? { owner: row.book.owner } : {}),
  };
}

// ----------------------------------------------------------- the build book

/** The builds running in this process, one per project, and the ones asked for while one ran. */
export class BuildBook {
  private running = new Map<string, { promise: Promise<BrainRow>; again: BuildMode | null }>();
  isRunning(projectId: string): boolean { return this.running.has(projectId); }
  /** Waits for the build that is running, if any. */
  waitFor(projectId: string): Promise<BrainRow> | null { return this.running.get(projectId)?.promise ?? null; }
  /** Asks for another build to follow the one that is running (a push that came during it). */
  later(projectId: string, mode: BuildMode): void { const r = this.running.get(projectId); if (r) r.again = r.again === "full" ? "full" : mode; }
  /** Starts `fn` unless one is running; returns the running one's promise either way, and whether this call started it. */
  start(projectId: string, fn: () => Promise<BrainRow>, next: () => Promise<BrainRow>): { promise: Promise<BrainRow>; started: boolean } {
    const cur = this.running.get(projectId);
    if (cur) return { promise: cur.promise, started: false };
    const entry: { promise: Promise<BrainRow>; again: BuildMode | null } = { promise: undefined as unknown as Promise<BrainRow>, again: null };
    entry.promise = fn().then(async (row) => {
      // A build asked for while this one ran follows it, once.
      const again = entry.again;
      this.running.delete(projectId);
      if (again) return next().catch(() => row);
      return row;
    }, (err) => { this.running.delete(projectId); throw err; });
    this.running.set(projectId, entry);
    return { promise: entry.promise, started: true };
  }
  /** Projects with a build running now (for tests). */
  get size(): number { return this.running.size; }
}

export interface CreateProjectBrainOptions {
  projects: ProjectDeps;
  store?: ProjectBrainStore;
  call?: ProjectBrainDeps["call"];
  gateway?: ProjectBrainDeps["gateway"];
  fetchFn?: ProjectBrainDeps["fetchFn"];
  sources?: ProjectBrainDeps["sources"];
  now?: () => number;
  /** Instead of CODE_IMPORT_BUDGET_PAISE. */
  budgetPaise?: number;
  log?: ProjectBrainDeps["log"];
  /** Where each project's code is kept for the chat (copies.ts). */
  copies?: CodeCopies;
  /** Instead of 60 seconds. */
  debounceMs?: number;
  /** Timers, for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /**
   * Builds run somewhere else (the Cloudflare jobs Worker, CODE_JOBS_MODE=cloudflare): this process only marks the brain "building"
   * and hands the build over. Everything that READS the brain is unchanged.
   */
  remote?: BrainRemote;
}

/** Where a build is handed: the Worker's BuildBrain Workflow, by HTTP from the VPS (code/jobs/handoff/client.ts) or by binding on the Worker. Asking twice for one head is one build. */
export interface BrainRemote {
  build(b: { userId: string; projectId: string; mode: BuildMode; headSha: string; depth?: ReadDepth; budgetPaise?: number }): Promise<void>;
}

/**
 * `startProjectBrain` where the build is run elsewhere: the same checks, the same answer, but the build itself is handed over. The
 * row is marked "building" first so that GET .../brain shows it at once; if the hand-over fails the row says so, in plain words.
 * `done` settles at once with the building status: nothing here can wait for a build in another process.
 */
export async function startRemote(d: BrainRuntime, remote: BrainRemote, userId: string, projectId: string, o: StartOptions = {}): Promise<{ status: BrainView; done: Promise<BrainView>; started: boolean }> {
  const project = await ownProject(d.projects, userId, projectId);
  await assertAccess(d.projects, userId, project);
  return handOverBuild(d, remote, userId, project, o);
}

async function handOverBuild(d: BrainRuntime, remote: BrainRemote, userId: string, project: CodeProject, o: StartOptions): Promise<{ status: BrainView; done: Promise<BrainView>; started: boolean }> {
  const now = d.now ?? Date.now;
  const row = await d.store.getBrain(project.id);
  if (row?.status === "building" && now() - row.updatedAt <= BUILD_DEAD_MS) {
    const v = viewOf(row, { running: true, now: now() });
    return { status: v, done: Promise.resolve(v), started: false };
  }
  const mode: BuildMode = (o.mode ?? "incremental") === "incremental" && row && row.headSha ? "incremental" : "full";
  const headSha = await d.projects.github.branchHead(repoRef(d.projects, userId, project), project.defaultBranch);
  await d.store.saveBrain(project.id, { status: "building", progress: { pct: 0, phase: "starting" }, error: "" });
  try {
    await remote.build({ userId, projectId: project.id, mode, headSha, ...(o.depth ? { depth: o.depth } : {}), ...(o.budgetPaise ? { budgetPaise: o.budgetPaise } : {}) });
  } catch {
    await d.store.saveBrain(project.id, { status: "failed", progress: { pct: 0, phase: "" }, error: "The build could not be started. Start it again in a little while." });
  }
  const v = viewOf(await d.store.getBrain(project.id), { running: true, now: now() });
  return { status: v, done: Promise.resolve(v), started: true };
}

/** `ensureStarted` where builds are handed over. */
export async function ensureStartedRemote(d: BrainRuntime, remote: BrainRemote, userId: string, project: CodeProject): Promise<boolean> {
  if (await d.store.getBrain(project.id)) return false;
  try {
    await assertAccess(d.projects, userId, project);
    return (await handOverBuild(d, remote, userId, project, { mode: "full" })).started;
  } catch {
    return false;
  }
}

/**
 * `ensureFresh` where builds are handed over: is the brain built from the default branch's head? If not, the build is handed over
 * (one per head, however often it is asked) and NOT waited for: the answer says it is not fresh yet, and the caller (the agent's
 * first phase) goes on with the brain as it is, as it does when an update times out.
 */
export async function ensureFreshRemote(d: BrainRuntime, remote: BrainRemote, userId: string, projectId: string): Promise<Fresh> {
  const project = await ownProject(d.projects, userId, projectId);
  await assertAccess(d.projects, userId, project);
  const now = d.now ?? Date.now;
  const row = await d.store.getBrain(project.id);
  const head = await d.projects.github.branchHead(repoRef(d.projects, userId, project), project.defaultBranch);
  if (row?.status === "ready" && row.headSha === head) return { fresh: true, updated: false, status: "ready", headSha: head };
  if (row?.status === "building" && now() - row.updatedAt <= BUILD_DEAD_MS) return { fresh: false, updated: false, status: "building", headSha: row.headSha };
  const started = await handOverBuild(d, remote, userId, project, { mode: "incremental" });
  return { fresh: false, updated: started.started, status: started.status.status, headSha: row?.headSha ?? "" };
}

/** The import budget: CODE_IMPORT_BUDGET_PAISE, 1,000 paise unless set. */
export function importBudgetFromEnv(): number {
  const n = getConfig().CODE_IMPORT_BUDGET_PAISE;
  return Number.isFinite(n) && n >= 0 ? n : IMPORT_BUDGET_DEFAULT;
}

export interface BrainRuntime extends ProjectBrainDeps {
  builds: BuildBook;
}

// -------------------------------------------------------------------- start

export interface StartOptions {
  mode?: BuildMode;
  /** If a build is running, run another when it ends (a push that came during it). */
  queue?: boolean;
  /**
   * Whoever asked for this build has already marked the brain "building" and handed it to THIS process (the VPS did, and the jobs Worker
   * runs it): so a "building" row that moved recently is not another server's work to be left alone, it is this one's to do.
   */
  handedOver?: boolean;
  /**
   * How much of the project's code the index's model reads: "quick" (the default) the most central files, each up to QUICK_FILE_CHARS; "full"
   * every source file whole, every part described. A project read in full stays full: its later builds describe whatever changed.
   */
  depth?: ReadDepth;
  /** What this build may spend, instead of CODE_IMPORT_BUDGET_PAISE (a full read the person agreed to, at its estimate). */
  budgetPaise?: number;
}

/**
 * Begins a build in the background and answers with where it is. One build per
 * project at a time: asking while one runs returns that one. `incremental` with
 * nothing built yet is a full build. The project must be the person's and still
 * reachable (404 not_found, 403 no_access). `done` settles when the build has.
 */
export async function startProjectBrain(d: BrainRuntime, userId: string, projectId: string, o: StartOptions = {}): Promise<{ status: BrainView; done: Promise<BrainView>; started: boolean }> {
  const project = await ownProject(d.projects, userId, projectId);
  await assertAccess(d.projects, userId, project);
  return startFor(d, userId, project, o);
}

async function startFor(d: BrainRuntime, userId: string, project: CodeProject, o: StartOptions): Promise<{ status: BrainView; done: Promise<BrainView>; started: boolean }> {
  const now = d.now ?? Date.now;
  const book = d.builds;
  const view = async (running: boolean) => viewOf(await d.store.getBrain(project.id), { running, now: now() });
  if (book.isRunning(project.id)) {
    if (o.queue) book.later(project.id, o.mode ?? "incremental");
    const waiting = book.waitFor(project.id)!;
    return { status: await view(true), done: waiting.then((r) => viewOf(r, { now: now() })), started: false };
  }
  const row = await d.store.getBrain(project.id);
  // A build on the books that nobody is running and that stopped moving long ago is dead: start over. A recent one may be another server's.
  if (row?.status === "building" && !o.handedOver && now() - row.updatedAt <= BUILD_DEAD_MS) {
    return { status: viewOf(row, { running: true, now: now() }), done: Promise.resolve(viewOf(row, { now: now() })), started: false };
  }
  const mode: BuildMode = (o.mode ?? "incremental") === "incremental" && row && row.headSha ? "incremental" : "full";
  await d.store.saveBrain(project.id, { status: "building", progress: { pct: 0, phase: "starting" }, error: "" });
  const begun = book.start(
    project.id,
    async () => (await runBuild(d, userId, project, mode, row, { ...(o.depth ? { depth: o.depth } : {}), ...(o.budgetPaise ? { budgetPaise: o.budgetPaise } : {}) })).row,
    // The build that follows one that ran while a push came: the row it left is the base.
    async () => {
      const base = await d.store.getBrain(project.id);
      await d.store.saveBrain(project.id, { status: "building", progress: { pct: 0, phase: "starting" }, error: "" });
      return (await runBuild(d, userId, project, "incremental", base)).row;
    },
  );
  const done = begun.promise.then((r) => viewOf(r, { now: now() }), async (err) => {
    // Only what the person should hear about is thrown out of a build; the row already says so.
    void (err as ConnectorError);
    return viewOf(await d.store.getBrain(project.id), { now: now() });
  });
  return { status: await view(true), done, started: begun.started };
}

/** A build, waited for. */
export async function buildProjectBrain(d: BrainRuntime, userId: string, projectId: string, o: StartOptions = {}): Promise<BrainView> {
  return (await startProjectBrain(d, userId, projectId, o)).done;
}

/** The brain's status, progress, welcome, structure and features. "none" when it has never been built. */
export async function getProjectBrain(d: BrainRuntime, userId: string, projectId: string): Promise<BrainView> {
  const project = await ownProject(d.projects, userId, projectId);
  return viewOf(await d.store.getBrain(project.id), { running: d.builds.isRunning(project.id), now: (d.now ?? Date.now)() });
}

/** Starts a full build for a project that has no brain yet. Used when a project is added. */
export async function ensureStarted(d: BrainRuntime, userId: string, project: CodeProject): Promise<boolean> {
  if (d.builds.isRunning(project.id) || (await d.store.getBrain(project.id))) return false;
  try {
    await assertAccess(d.projects, userId, project);
    return (await startFor(d, userId, project, { mode: "full" })).started;
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------- freshness

export interface Fresh {
  /** The brain is built from the default branch's head now. */
  fresh: boolean;
  /** An update ran for this call. */
  updated: boolean;
  status: BrainView["status"];
  headSha: string;
}

/**
 * Called before a job starts: is the brain built from where the default branch
 * is now? If it was built from an older commit (or a push marked it stale), it
 * is brought up to date, incrementally, and waited for (up to `waitMs`, 30 s
 * unless told otherwise). A project with no brain starts a full build and
 * answers at once, not fresh.
 */
export async function ensureFresh(d: BrainRuntime, userId: string, projectId: string, o: { waitMs?: number } = {}): Promise<Fresh> {
  const project = await ownProject(d.projects, userId, projectId);
  await assertAccess(d.projects, userId, project);
  const row = await d.store.getBrain(project.id);
  if (!row) {
    const s = await startFor(d, userId, project, { mode: "full" });
    return { fresh: false, updated: false, status: s.status.status, headSha: "" };
  }
  const waitMs = o.waitMs ?? 30_000;
  const within = <T>(p: Promise<T>): Promise<T | "timeout"> => withFallback<T | "timeout">(p, waitMs, "timeout");
  if (d.builds.isRunning(project.id)) {
    const r = await within(d.builds.waitFor(project.id)!);
    if (r === "timeout") return { fresh: false, updated: false, status: "building", headSha: row.headSha };
  }
  const head = await d.projects.github.branchHead(repoRef(d.projects, userId, project), project.defaultBranch);
  const cur = (await d.store.getBrain(project.id))!;
  if (cur.status === "ready" && cur.headSha === head) return { fresh: true, updated: false, status: "ready", headSha: head };
  const s = await startFor(d, userId, project, { mode: "incremental" });
  const view = await within(s.done);
  if (view === "timeout") return { fresh: false, updated: true, status: "building", headSha: cur.headSha };
  return { fresh: view.status === "ready" && view.headSha === head, updated: true, status: view.status, headSha: view.headSha };
}

// ------------------------------------------------------------- the questions

export interface FileHit { path: string; lang: string; summary: string; rank: number; score: number; symbols: SymbolInfo[] }
export interface SymbolHit extends SymbolInfo { path: string; score: number }
export interface TextHit { path: string; line: number; text: string; kind: StoredText["kind"] }

/**
 * The questions layer 5 asks of a project's brain, scoped to one project the
 * person owns. Each is a read, cheap, and answers from the kept rows: no GitHub
 * call, no model.
 */
export interface BrainHandle {
  readonly projectId: string;
  status(): Promise<BrainView>;
  /** Files by path, symbol or summary words ("login form", "stripe webhook"). */
  findFiles(q: string, limit?: number): Promise<FileHit[]>;
  /** Symbols and routes by name or path ("handleLogin", "/api/users"). */
  findSymbols(q: string, limit?: number): Promise<SymbolHit[]>;
  /** The visible strings, with file:line ("Sign up"). */
  findTexts(q: string, limit?: number): Promise<TextHit[]>;
  /** The visible strings themselves, file by file, at most `limit` (5,000 unless told otherwise). */
  texts(limit?: number): Promise<StoredText[]>;
  /** One hop in the import graph. */
  neighbors(path: string): Promise<{ imports: string[]; importedBy: string[] }>;
  /** The test files that cover a file. */
  testsFor(path: string): Promise<string[]>;
  /** One analysed file's row (symbols, imports, rank, hotness, tests, summary), or null when the brain holds no such file. */
  file(path: string): Promise<StoredFile | null>;
  /** The paths of the analysed files, in order, at most `limit` (5,000 unless told otherwise). */
  paths(limit?: number): Promise<string[]>;
  /** What reading the whole project would cost and take (summarize.ts readEstimate), and whether it was read whole. */
  readEstimate(): Promise<ReadEstimate>;
  feature(name: string): Promise<Feature | null>;
  features(): Promise<Feature[]>;
  /** The files changed most, carrying TODOs, central and untested: where to be careful. */
  hotspots(limit?: number): Promise<Hotspot[]>;
  /** Files that change together with this one. */
  coChanged(path: string): Promise<Array<{ path: string; count: number }>>;
  /** The TAILZU.md text. */
  memory(): Promise<string>;
  /** What the manifests declare (name, ecosystem and the version range as written): runtime dependencies first, then the dev ones. No workspace-internal names, no @types. */
  deps(): Promise<DeclaredDep[]>;
  /** The checks to run before the first edit. */
  baselinePlan(): Promise<BaselineStep[]>;
  /**
   * The repo map (repomap.ts): the files nearest to what a request names, by PageRank over the definition/reference graph restarted at the files and
   * identifiers it mentions. Empty when it names nothing the repo has. The graph is made from every file's row once and kept while the brain does not change.
   */
  repoMap(seeds: MapSeeds, opts?: MapOptions): Promise<MapHit[]>;
  /** The project map (map.ts): every component with its exact lines, connections, whether anything leads to it, and where new things go. */
  projectMap(): Promise<ProjectMap | null>;
  /** The project book (book.ts): what the project is, how it stands, what changed, why, where it is heading; null before the brain is built. */
  book(): Promise<ProjectBook | null>;
  /** Keeps what a job learned about this project for the next one (learned.ts). */
  learn(candidates: readonly Candidate[], o: { jobId: string }): Promise<void>;
  /** What earlier work learned here, as it is kept. */
  learned(): Promise<LearnedFact[]>;
  /** The owner's word on one of them: confirmed, or forgotten. Answers with what is left. */
  sayOnLearned(text: string, verdict: "confirm" | "forget"): Promise<LearnedFact[]>;
  /** The owner's answers to the book's questions (who it is for, what comes next, what must not change), kept, and the book made again. */
  answerBook(answers: unknown): Promise<ProjectBook | null>;
  /** The project map as the code will be after these changes (mapupdate.ts): only the changed files are read again. */
  mapAfter(changes: readonly MapChange[]): Promise<ProjectMap | null>;
}

/** The graphs made lately, by project and the state of its row: making one reads every file of the project. */
const graphs = new Map<string, { graph: RepoGraph; at: number }>();
const GRAPHS_KEPT = 6;

/** The project maps made lately, by project, with the state of the row they were made from. */
const maps = new Map<string, { key: string; map: ProjectMap }>();
/** Books made, by project: made again when the branch moves, the owner answers, or after BOOK_FRESH_MS (issues and pull requests move on their own). */
const books = new Map<string, { key: string; at: number; book: ProjectBook }>();
const BOOK_FRESH_MS = 30 * 60_000;
/** The most run files the book reads (book.ts RUN_FILE). */
const OPS_FILES_MAX = 16;
const BOOK_DOC = /(^|\/)(?:roadmap|plans?|todo|backlog|[\w-]*gaps|architecture|overview|design)\.(?:md|txt)$|^readme\.md$/i;

export async function openProjectBrain(d: BrainRuntime, userId: string, projectId: string): Promise<BrainHandle> {
  const project = await ownProject(d.projects, userId, projectId);
  const id = project.id;
  const store = d.store;
  const row = () => store.getBrain(id);
  const words = (q: string) => queryWords(q);
  /** A search while the same search is out is answered by it; each caller gets a list of its own to sort. */
  const shared = <T>(key: string, fn: () => Promise<T[]>): Promise<T[]> => coalescer().run(key, fn).then((r) => [...r]);

  const fileHit = (f: StoredFile, score: number, q: string): FileHit => {
    const lq = q.trim().toLowerCase();
    const w = words(q);
    const symbols = f.symbols.filter((s) => symbolScore(s, lq, w) > 0).slice(0, 5);
    return { path: f.path, lang: f.lang, summary: f.summary, rank: f.rank, score, symbols };
  };

  /** The map, made once per state of the brain (map.ts). */
  const mapOf = async (): Promise<ProjectMap | null> => {
    const b = await row();
    if (!b || !b.headSha) return null;
    const key = `${id}|${b.headSha}|${b.status}|${b.updatedAt}|${b.builtAt ?? 0}`;
    const kept = maps.get(id);
    if (kept?.key === key) return kept.map;
    const map = buildMap({ commit: b.headSha, files: await store.listFiles(id), features: b.features, entries: (b.structure?.entryPoints ?? []).map((e) => e.path) });
    maps.set(id, { key, map });
    while (maps.size > GRAPHS_KEPT) maps.delete(maps.keys().next().value as string);
    return map;
  };

  const handle: BrainHandle = {
    projectId: id,
    status: async () => viewOf(await row(), { running: d.builds.isRunning(id), now: (d.now ?? Date.now)() }),
    // The three searches are reads of the kept rows: the same question asked while it is out is answered once (guard/coalesce.ts).
    findFiles: (q, limit = 10) => shared(`brain:${id}:files:${limit}:${q}`, async () => {
      const w = words(q);
      if (!w.length) return [];
      const found = await store.searchFiles(id, q, Math.max(limit * 5, 50));
      return found.map((f) => fileHit(f, scoreFile(f, q, w), q)).sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1)).slice(0, limit);
    }),
    findSymbols: (q, limit = 20) => shared(`brain:${id}:symbols:${limit}:${q}`, async () => {
      const w = words(q);
      const lq = q.trim().toLowerCase();
      if (!w.length) return [];
      const found = await store.searchFiles(id, q, Math.max(limit * 5, 60));
      const out: SymbolHit[] = [];
      for (const f of found) for (const s of f.symbols) { const score = symbolScore(s, lq, w); if (score > 0) out.push({ ...s, path: f.path, score: score + f.rank * 4 }); }
      return out.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1) || a.line - b.line).slice(0, limit);
    }),
    findTexts: (q, limit = 20) => shared(`brain:${id}:texts:${limit}:${q}`, async () => {
      const w = words(q);
      if (!w.length) return [];
      const lq = q.trim().toLowerCase();
      const found = await store.searchTexts(id, q, Math.max(limit * 4, 40));
      const score = (t: StoredText) => {
        const x = t.text.toLowerCase();
        const value = x.includes(": ") && t.kind !== "string" && t.kind !== "flutter" ? x.slice(x.indexOf(": ") + 2) : x;
        return value === lq ? 100 : value.startsWith(lq) ? 80 : value.includes(lq) ? 60 : 20 - Math.min(19, Math.floor(value.length / 20));
      };
      // A key found in many languages' catalogs (a brain built before they were indexed once): its base language's, once.
      const translated = translationsOf(found.filter((t) => t.kind === "i18n").map((t) => t.path));
      return found.filter((t) => !translated.has(t.path)).map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s || (a.t.path < b.t.path ? -1 : 1) || a.t.line - b.t.line)
        .slice(0, limit).map(({ t }) => ({ path: t.path, line: t.line, text: t.text, kind: t.kind }));
    }),
    async texts(limit = 5000) { return store.sampleTexts(id, Math.max(0, limit)); },
    async neighbors(path) {
      const f = await store.getFile(id, path);
      return { imports: f?.imports ?? [], importedBy: f ? await store.importersOf(id, path, 100) : [] };
    },
    async testsFor(path) { return (await store.getFile(id, path))?.tests ?? []; },
    async file(path) { return typeof path === "string" && path ? store.getFile(id, path) : null; },
    async paths(limit = 5000) { return (await store.listFiles(id)).slice(0, Math.max(0, limit)).map((f) => f.path); },
    async readEstimate() {
      const [b, files] = await Promise.all([row(), store.listFiles(id)]);
      return readEstimate(files, b?.structure?.read ?? "quick", (p) => classOf(p) === "source" && !isTestPath(p));
    },
    async features() { return (await row())?.features ?? []; },
    async feature(name) {
      const all = (await row())?.features ?? [];
      const n = name.trim().toLowerCase();
      if (!n) return null;
      const exact = all.find((f) => f.name.toLowerCase() === n || f.key?.toLowerCase() === n);
      if (exact) return exact;
      const w = words(name);
      return all.find((f) => f.name.toLowerCase().includes(n))
        ?? all.find((f) => w.length > 0 && w.every((x) => f.name.toLowerCase().includes(x) || f.summary.toLowerCase().includes(x))) ?? null;
    },
    async hotspots(limit = 20) {
      const b = await row();
      const [hot, todo, central] = await Promise.all([store.topFiles(id, "hot", 60), store.topFiles(id, "todo", 30), store.topFiles(id, "rank", 30)]);
      const seen = new Map<string, StoredFile>();
      for (const f of [...hot, ...todo, ...central]) seen.set(f.path, f);
      const last = b ? aggregateHistory(b.history).last : new Map<string, number>();
      return rankHotspots([...seen.values()], last, limit);
    },
    async coChanged(path) {
      const b = await row();
      return b ? coChanged(aggregateHistory(b.history).pairs, path) : [];
    },
    async memory() { return (await row())?.memory ?? ""; },
    async deps() { const b = await row(); return b ? declaredDeps(b.structure.core) : []; },
    async baselinePlan() { const b = await row(); return b?.baseline?.plan ?? (b ? baselinePlan(b.structure.commands) : []); },
    async repoMap(seeds, opts) {
      const b = await row();
      if (!b) return [];
      const key = `${id}|${b.headSha}|${b.status}|${b.updatedAt}|${b.builtAt ?? 0}`;
      let hit = graphs.get(key);
      if (!hit) {
        hit = { graph: new RepoGraph(mapFiles(await store.listFiles(id))), at: Date.now() };
        for (const k of graphs.keys()) if (k.startsWith(`${id}|`)) graphs.delete(k);
        graphs.set(key, hit);
        while (graphs.size > GRAPHS_KEPT) graphs.delete(graphs.keys().next().value as string);
      }
      return hit.graph.rank(seeds, opts);
    },
    projectMap: () => mapOf(),
    async book() {
      const b = await row();
      if (!b || !b.headSha) return null;
      const now = (d.now ?? Date.now)();
      const key = `${b.headSha}|${b.builtAt ?? 0}|${b.book?.owner?.at ?? 0}|${b.book?.overview?.at ?? 0}`;
      const kept = books.get(id);
      if (kept?.key === key && now - kept.at < BOOK_FRESH_MS) return kept.book;
      // Free sources only, in parallel; one that cannot be read is a gap the book says, never a failure.
      const gh = d.projects.github;
      const safe = <T>(f: (repo: ReturnType<typeof repoRef>) => Promise<T>): Promise<T | null> =>
        Promise.resolve().then(() => f(repoRef(d.projects, userId, project))).catch(() => null);
      const files = await store.listFiles(id);
      const docPaths = files.map((f) => f.path).filter((p) => BOOK_DOC.test(p)).slice(0, 6);
      // How it runs and is set up: the deploy scripts, Dockerfiles, a Worker's or a host's config, the example env file, a setup guide.
      const opsPaths = [...new Set([...files.map((f) => f.path).filter((p) => RUN_FILE.test(p)), ...(b.structure?.docker.files ?? [])])].slice(0, OPS_FILES_MAX);
      if (!opsPaths.some((p) => /\.env\.(?:example|sample|template)$/i.test(p))) opsPaths.push(".env.example");
      const [commits, merged, open, issues, milestones, docs, map, ops] = await Promise.all([
        safe((r) => gh.recentCommits(r, project.defaultBranch, 100)), safe((r) => gh.pullsOf(r, "merged", 30)), safe((r) => gh.pullsOf(r, "open", 20)),
        safe((r) => gh.openIssues(r, 50)), safe((r) => gh.milestonesOf(r)),
        Promise.all(docPaths.map(async (p) => [p, (await safe((r) => gh.readFile(r, project.defaultBranch, p)))?.text.slice(0, 40_000) ?? ""] as const)),
        mapOf(),
        Promise.all(opsPaths.map(async (p) => [p, (await safe((r) => gh.readFile(r, project.defaultBranch, p)))?.text.slice(0, 40_000) ?? ""] as const)),
      ]);
      const made = buildBook({
        project: project.fullName, commit: b.headSha, now, files, map, commits, history: b.history.commits, merged, open, issues, milestones,
        view: { welcome: b.welcome, structure: b.structure, features: b.features, conventions: b.conventions, baseline: b.baseline },
        docs: Object.fromEntries(docs.filter(([, t]) => t)), ops: Object.fromEntries(ops.filter(([, t]) => t)), owner: b.book?.owner ?? null,
        overview: b.book?.overview ?? null,
        // What earlier work learned (learned.ts), pruned against the files the project has now: a fact about files that have all gone goes.
        learned: prune(b.book?.learned ?? [], { now, paths: new Set(files.map((f) => f.path)) }),
      });
      books.set(id, { key, at: now, book: made });
      while (books.size > GRAPHS_KEPT) books.delete(books.keys().next().value as string);
      return made;
    },
    /**
     * What this job learned about the project, kept for the next one (learned.ts). A candidate nobody has seen before is a guess; one
     * another job already found is seen again. Never throws into a job: a project that cannot keep them loses the lesson, not the work.
     */
    async learn(candidates, o) {
      if (!candidates.length) return;
      const b = await row();
      if (!b) return;
      const now = (d.now ?? Date.now)();
      const next = learn(b.book?.learned ?? [], candidates, { job: o.jobId, now });
      await store.saveBrain(id, { book: { ...(b.book ?? {}), learned: next } });
      books.delete(id);
    },
    async learned() {
      const b = await row();
      return b?.book?.learned ?? [];
    },
    async sayOnLearned(text, verdict) {
      const b = await row();
      if (!b) return [];
      const next = ownerSays(b.book?.learned ?? [], text, verdict, (d.now ?? Date.now)());
      await store.saveBrain(id, { book: { ...(b.book ?? {}), learned: next } });
      books.delete(id);
      return next;
    },
    async answerBook(answers) {
      const b = await row();
      if (!b) return null;
      const owner = cleanAnswers(answers, (d.now ?? Date.now)(), b.book?.owner ?? null);
      if (owner) await store.saveBrain(id, { book: { ...(b.book ?? {}), owner } });
      books.delete(id);
      // What it is or where it goes, in the owner's new words: the overview is tuned now, not at the next push (in the background; the book
      // they see at once leads with their words either way).
      const said = (o: typeof owner) => `${o?.for ?? ""}|${o?.next ?? ""}|${o?.vision ?? ""}`;
      if (owner && said(owner) !== said(b.book?.owner ?? null)) void refreshOverview(d, userId, project).then(() => books.delete(id), () => undefined);
      return handle.book();
    },
    async mapAfter(changes) {
      const b = await row();
      if (!b || !b.headSha) return null;
      return mapAfterChanges({
        commit: b.headSha, files: await store.listFiles(id), features: b.features, entries: (b.structure?.entryPoints ?? []).map((e) => e.path),
        core: b.structure?.core ?? {}, changes,
      });
    },
  };
  return handle;
}

// ---------------------------------------------------------------------- sync

/**
 * KEEPING THE BRAIN FRESH WHEN SOMEONE PUSHES.
 *
 * GitHub's `push` webhook (webhook.ts) calls `pushed(project)` for every
 * project on the repo whose default branch it was. This only touches Tailzu's
 * own store and a timer, so the webhook still answers at once and never calls
 * GitHub: the brain is marked STALE now, and an incremental build is scheduled
 * for after a minute with no further push (each push moves the timer). A build
 * already running when the timer fires is followed by one more. A project with
 * no brain yet is left alone: its first build is the full one.
 */
export class BrainSync {
  private timers = new Map<string, unknown>();
  private readonly debounce: number;
  private readonly set: (fn: () => void, ms: number) => unknown;
  private readonly clear: (h: unknown) => void;

  private readonly launch: (project: CodeProject) => Promise<unknown>;

  /** `launch` starts the build when the quiet minute is up: in this process by default, or wherever the builds are handed (a Worker). */
  constructor(private readonly d: BrainRuntime, o: { debounceMs?: number; setTimer?: CreateProjectBrainOptions["setTimer"]; clearTimer?: CreateProjectBrainOptions["clearTimer"]; launch?: (project: CodeProject) => Promise<unknown> } = {}) {
    this.launch = o.launch ?? ((project) => startFor(this.d, project.userId, project, { mode: "incremental", queue: true }));
    this.debounce = o.debounceMs ?? PUSH_DEBOUNCE_MS;
    this.set = o.setTimer ?? ((fn, ms) => { const h = setTimeout(fn, ms); (h as { unref?: () => void }).unref?.(); return h; });
    this.clear = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** Builds scheduled and not yet started. */
  get pending(): number { return this.timers.size; }

  async pushed(project: CodeProject): Promise<void> {
    const had = await this.d.store.markStale(project.id);
    if (!had) return;
    const old = this.timers.get(project.id);
    if (old !== undefined) this.clear(old);
    this.timers.set(project.id, this.set(() => {
      this.timers.delete(project.id);
      void this.launch(project).catch((err: unknown) => {
        this.d.log?.warn({ project: project.id, code: (err as { code?: string })?.code }, "code project brain: the build after a push did not start");
      });
    }, this.debounce));
  }

  /** Forgets every timer: the server is closing. */
  dispose(): void {
    for (const h of this.timers.values()) this.clear(h);
    this.timers.clear();
  }
}

// -------------------------------------------------------------------- facade

/**
 * Everything above bound to one set of dependencies: what the Code object
 * (code/index.ts) carries and the routes use.
 */
export class ProjectBrain {
  readonly runtime: BrainRuntime;
  readonly sync: BrainSync;
  private readonly remote: BrainRemote | undefined;

  constructor(o: CreateProjectBrainOptions) {
    this.runtime = {
      projects: o.projects, store: o.store ?? projectBrainStore(), call: o.call, gateway: o.gateway, fetchFn: o.fetchFn, sources: o.sources, now: o.now,
      budgetPaise: o.budgetPaise ?? importBudgetFromEnv(), log: o.log, builds: new BuildBook(), ...(o.copies ? { copies: o.copies } : {}),
    };
    this.remote = o.remote;
    const remote = o.remote;
    this.sync = new BrainSync(this.runtime, {
      debounceMs: o.debounceMs, setTimer: o.setTimer, clearTimer: o.clearTimer,
      ...(remote ? { launch: (project: CodeProject) => handOverBuild(this.runtime, remote, project.userId, project, { mode: "incremental" }) } : {}),
    });
  }

  get store(): ProjectBrainStore { return this.runtime.store; }
  start(userId: string, projectId: string, o?: StartOptions) { return this.remote ? startRemote(this.runtime, this.remote, userId, projectId, o) : startProjectBrain(this.runtime, userId, projectId, o); }
  /** Waited for, where builds run in this process; where they are handed over, the answer is the status at the hand-over. */
  build(userId: string, projectId: string, o?: StartOptions) { return this.remote ? this.start(userId, projectId, o).then((s) => s.done) : buildProjectBrain(this.runtime, userId, projectId, o); }
  /** The build itself, in THIS process, for the one that was handed the work (the Worker's BuildBrain Workflow): the row was marked "building" by whoever asked. */
  buildHere(userId: string, projectId: string, o: Omit<StartOptions, "handedOver"> = {}) { return buildProjectBrain(this.runtime, userId, projectId, { ...o, handedOver: true }); }
  get(userId: string, projectId: string) { return getProjectBrain(this.runtime, userId, projectId); }
  open(userId: string, projectId: string) { return openProjectBrain(this.runtime, userId, projectId); }
  ensureFresh(userId: string, projectId: string, o?: { waitMs?: number }) { return this.remote ? ensureFreshRemote(this.runtime, this.remote, userId, projectId) : ensureFresh(this.runtime, userId, projectId, o); }
  /** A project was just added: build it, unless it has been built. */
  added(userId: string, project: CodeProject) { return this.remote ? ensureStartedRemote(this.runtime, this.remote, userId, project) : ensureStarted(this.runtime, userId, project); }
  /** GitHub's push webhook (see BrainSync). */
  pushed(project: CodeProject) { return this.sync.pushed(project); }
  /** The project is gone: forget what was learned, and its code copy. (The database cascades too.) */
  async forget(projectId: string): Promise<void> {
    await this.runtime.copies?.drop(projectId).catch(() => undefined);
    await this.runtime.store.deleteBrain(projectId);
  }
  /**
   * A chat found no copy of the project's code (a brain built before copies were kept, one swept after a month unused, or built elsewhere):
   * one is made in the background, from one download. One at a time a project; never throws.
   */
  keepCopy(userId: string, project: CodeProject): void {
    if (!this.runtime.copies || this.filling.has(project.id)) return;
    this.filling.add(project.id);
    void fillCopy(this.runtime, userId, project).catch(() => false).finally(() => this.filling.delete(project.id));
  }
  private readonly filling = new Set<string>();
  /** Where the brain's lines go (counts and timings: never a path or a line of code). */
  useLog(log: ProjectBrainDeps["log"]): void { this.runtime.log = log; }
  /** The server is closing. */
  dispose(): void { this.sync.dispose(); }
}

/**
 * The overview tuned outside a build: when the owner says something new about what the project is or where it goes, and nothing was pushed
 * (a build with no new commit stops at once). One call at most, at OVERVIEW_PAISE; nothing when no model may be used.
 */
export async function refreshOverview(d: ProjectBrainDeps, userId: string, project: CodeProject): Promise<void> {
  const b = await d.store.getBrain(project.id);
  if (!b?.headSha || !b.structure || d.budgetPaise <= 0) return;
  const at = (d.now ?? Date.now)();
  const files = await d.store.listFiles(project.id);
  let messages: string[] = [];
  try { messages = (await d.projects.github.recentCommits(repoRef(d.projects, userId, project), project.defaultBranch, 15)).map((c) => c.message); } catch { /* the code says enough */ }
  const input: OverviewInput = {
    name: project.fullName, structure: b.structure, features: b.features, paths: files.map((f) => f.path), rank: new Map(files.map((f) => [f.path, f.rank])),
    history: b.history.commits, messages, owner: b.book?.owner ?? null, texts: await d.store.sampleTexts(project.id, OVERVIEW_TEXTS).catch(() => []),
  };
  const prior = b.book?.overview ?? null;
  const due = overviewDue(prior, basisOf(input), prior ? commitsSince(prior, b.history.commits) : 0, at, true);
  if (!due) return;
  const meter = new Meter(OVERVIEW_PAISE);
  // The model door the builds use: the one given, else the gateway's own.
  const overview = await tuneOverview({ call: d.call ?? (callModel as CallFn), ...(d.gateway ? { gateway: d.gateway } : {}), userId, meter }, input, prior, due, b.headSha, at, OVERVIEW_PAISE);
  const latest = (await d.store.getBrain(project.id))?.book ?? b.book ?? {};
  await d.store.saveBrain(project.id, { book: { ...latest, overview }, spentPaise: b.spentPaise + meter.spent });
}
