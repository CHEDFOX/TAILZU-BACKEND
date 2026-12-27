/**
 * THE AGENT'S TOOLS: WHAT THE MODEL CAN DO, AND WHAT EACH ONE REALLY DOES.
 *
 *   read_file {path, from?, to?}       the work branch overlaid with the staged edits, 12,000 characters at most
 *   list_dir {path}                    the same overlay, one level
 *   grep {pattern, path?, glob?, ...}  exact text in the files, ripgrep-like, with the staged edits
 *   glob {pattern}                     files by name, newest change first, with the staged edits
 *   search_code {query}                the project brain: files, symbols, the text people see ("where is the feature")
 *   suggest_files {query?}             the locate funnel's free half (work/locate.ts fusedFor): the files the request (or the query) is most likely about, ranked,
 *                                      each with why, and the tests near the first ones. No model. A free-form job's map of where to look, never a gate
 *   project_map {action, query?, path?} the project map (project/map.ts): find the components a request means, open one's card with each function's
 *                                      lines as they are NOW (checked against the file with the staged edits), or where a new thing of a kind goes
 *   edit_file {path, old, new, replace_all?}  an exact replace of text that occurs once (replace_all: every copy of it); STAGES it
 *   write_file {path, content}         stages a whole file
 *   delete_file {path}                 stages a deletion
 *   run {cmd, why, timeoutSec?}        on a runner, with the staged edits laid over the checkout; 3 minutes unless it asks for more (10 at most)
 *   web_search, read_page, research    layer 3 (code/webTools.ts)
 *   find_resources {need}              layer 6: the library shortlist
 *   localize {action, ...}             the software into other languages; only in a job that asks for it (code/localize)
 *   flag_finding {severity, path, line?, text}   something noticed in code it was not asked about
 *   note {text}                        a line for the work log
 *   ask_user {question, options?, short?, short_options?}   the job waits for the person (short*: its words on their phone, widgets/botWords.ts)
 *   done {summary, short?}             the work is finished (short: what it finished, on their phone)
 *
 * read_file, list_dir, grep and glob are answered from the job's COPY OF THE CODE when it has one (code/live: the room, a Durable Object, filled
 * from one tarball) and instantly; without one, or when the copy says it cannot (a repo too big for a copy, a file it does not hold), read_file
 * and list_dir use GitHub's API as they always did, glob reads GitHub's tree, and grep reads a bounded number of files from GitHub.
 *
 * A tool never throws at the model. A refusal comes back as a result that says what to do
 * instead (changeset.ts Refused), and a failure of ours as one plain sentence; the loop
 * counts a turn whose every call failed as a bad one (loop.ts), which is what makes the
 * router climb a tier.
 *
 * WHAT COMES BACK IS DATA. A file, a command's output, a search hit and a page are returned
 * in `data` (never in `content`), and context.ts shows them to the model only inside a fence
 * (a web page inside the web code's own). `content` is Tailzu's own words.
 *
 * Every call is written to the work log with its result in a few words (the WorkLog redacts
 * a secret before it is kept); the call's id goes in the entry, so a server that picks the
 * job up after a crash does not log a call twice.
 */
import { ConnectorError } from "../../connectors/state.js";
import type { FetchLike } from "../../connectors/egressTypes.js";
import { asUntrusted } from "../../web/reader.js";
import type { ToolCall, ToolDef } from "../brain/types.js";
import { assertRepoPath } from "../github.js";
import { briefCall } from "./context.js";
import type { LiveFiles, LiveStatus } from "../live/ports.js";
import type { ViewerEvent } from "../live/protocol.js";
import { skipReason } from "../live/rules.js";
import { byPath, globPaths, grepFiles, type GrepFile, type GrepOk, type GrepOptions } from "../live/search.js";
import { scanForSecrets } from "../policy.js";
import { checkSymbols, componentCard, findInMap, type BrainHandle, type MapComponent } from "../project/index.js";
import { isSecretPath, isTestPath } from "../project/lang.js";
import type { Workspace } from "../projects.js";
import { findResources } from "../resources/finder.js";
import { WEB_TOOLS, type WebTools } from "../webTools.js";
import { cleanFinding, redactText, type WorkLog } from "../work/index.js";
import { fusedFor } from "../work/locate.js";
import { needsWords, widgetWords, type NeedsWords } from "../../widgets/botWords.js";
import { Changeset, Refused, checkedText, editablePath, replaceEvery, replaceOnce, secretKinds } from "./changeset.js";
import { lockedWords, TESTS_ASKED, weakenedTests } from "./testlock.js";
import type { PathGuard } from "../team/guard.js";
import type { RunOutcome, RunSpec } from "./runner.js";
import { LOCALIZE_TOOL, isLocalizing } from "../localize/brief.js";
import { layered } from "./layers.js";
import type { Pair } from "../localize/fit.js";
import { localize, newProgress, pairsOf, type NewText } from "../localize/tool.js";
import { isSource } from "../localize/usage.js";
import type { ModelCtx } from "../work/model.js";
import { FINDINGS_MAX, FREEFORM_RUNS_MAX, LIST_MAX, READ_MAX_CHARS, RESULT_MAX_CHARS, RUNS_MAX, RUN_DEFAULT_SEC, RUN_MIN_SEC, RUN_TIMEOUT_SEC, WEB_CALLS_MAX, type AgentState, type ResultRecord } from "./types.js";

export type ToolControl = { type: "done"; summary: string; result?: string } | { type: "ask"; question: string; options?: string[]; widget?: NeedsWords };
export interface ToolOutcome extends ResultRecord { control?: ToolControl }

export const AGENT_TOOL_NAMES = [
  "read_file", "list_dir", "grep", "glob", "search_code", "suggest_files", "project_map", "edit_file", "write_file", "delete_file", "run",
  "web_search", "read_page", "research", "find_resources", "flag_finding", "note", "ask_user", "done",
] as const;
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", additionalProperties: false, required, properties });

/** The definitions the model is given, in the brain's ToolDef shape. */
export const AGENT_TOOLS: readonly ToolDef[] = [
  {
    name: "read_file",
    description: "Read a file with your staged edits applied; lines are numbered. A long file is cut: pass from and to (1-based, inclusive).",
    parameters: obj({
      path: { type: "string", maxLength: 500 }, from: { type: "integer", minimum: 1 }, to: { type: "integer", minimum: 1 },
    }, ["path"]),
  },
  {
    name: "list_dir",
    description: "List what is directly inside a folder (\"\" or \".\" is the root), with your staged edits applied.",
    parameters: obj({ path: { type: "string", maxLength: 500 } }, ["path"]),
  },
  {
    name: "grep",
    description: "Regular-expression search of file text (JavaScript syntax), like ripgrep: `path:line:text` per match. "
      + "Use it for anything EXACT: a name, a string, an import, every call site. It sees your staged edits. If the answer says partial, narrow it with path and glob. "
      + "Very long patterns and nested repeats are refused.",
    parameters: obj({
      pattern: { type: "string", minLength: 1, maxLength: 300 }, path: { type: "string", maxLength: 500 }, glob: { type: "string", maxLength: 200 },
      ignoreCase: { type: "boolean" }, context: { type: "integer", minimum: 0, maximum: 5 }, filesOnly: { type: "boolean" }, maxResults: { type: "integer", minimum: 1, maximum: 500 },
    }, ["pattern"]),
  },
  {
    name: "glob",
    description: "Find files by name with a glob; a pattern with no / matches the name at any depth. Newest changes first; it sees your staged edits. "
      + "Use it to find files by name; use grep for what is inside them.",
    parameters: obj({ pattern: { type: "string", minLength: 1, maxLength: 200 } }, ["pattern"]),
  },
  {
    name: "search_code",
    description: "Ask the project's index WHERE a feature lives: a file, function, class, route, or text shown on screen. Returns paths with a line each; "
      + "for an exact name or string, use grep. It does not see your staged edits.",
    parameters: obj({ query: { type: "string", minLength: 2, maxLength: 200 } }, ["query"]),
  },
  {
    name: "suggest_files",
    description: "The files this request is most likely about, ranked by the project's index (names, text, symbols, imports), each with why, and tests near the first ones. "
      + "A guess to read from. Give query to ask with other words.",
    parameters: obj({ query: { type: "string", maxLength: 500 } }, []),
  },
  {
    name: "project_map",
    description: "The project map: every component (a source file) with its exact lines, links and tests. find {query}: the components a name, route or words mean. "
      + "open {path}: its card, each function's lines as they are now (your edits included). place {query}: where a new route, component or model goes and what registers it. "
      + "Start here, then read_file those lines.",
    parameters: obj({
      action: { type: "string", enum: ["find", "open", "place"] }, query: { type: "string", maxLength: 200 }, path: { type: "string", maxLength: 500 },
    }, ["action"]),
  },
  {
    name: "edit_file",
    description: "Replace text in a file: `old`, copied exactly, occurs ONCE (add lines around it to make it so); `new` replaces it; replace_all: every copy. Staged, not committed.",
    parameters: obj({ path: { type: "string", maxLength: 500 }, old: { type: "string" }, new: { type: "string" }, replace_all: { type: "boolean" } }, ["path", "old", "new"]),
  },
  {
    name: "write_file",
    description: "Create a file, or replace a whole one, with `content`. Staged, not committed. Prefer edit_file for an existing file.",
    parameters: obj({ path: { type: "string", maxLength: 500 }, content: { type: "string" } }, ["path", "content"]),
  },
  {
    name: "delete_file",
    description: "Delete a file. Staged, not committed.",
    parameters: obj({ path: { type: "string", maxLength: 500 } }, ["path"]),
  },
  {
    name: "run",
    description: "Run shell commands over your staged edits, one per line, stopping at the first failure. It runs on a copy: what a command writes is not kept; "
      + "edit with edit_file or write_file. Nothing is assumed installed: install what a run needs in that run. It is stopped after 3 minutes unless timeoutSec says more. "
      + "Returns the exit code and the output's end. A live session opens on the first run and closes after two idle minutes. Batch commands.",
    parameters: obj({
      cmd: { type: "string", minLength: 1, maxLength: 6000 }, why: { type: "string", maxLength: 300 }, timeoutSec: { type: "integer", minimum: RUN_MIN_SEC, maximum: RUN_TIMEOUT_SEC },
    }, ["cmd", "why"]),
  },
  ...WEB_TOOLS,
  {
    name: "find_resources",
    description: "Find the best library or package for a need: a ranked shortlist with licence, maintenance, known vulnerabilities, size and fit, and a pick.",
    parameters: obj({ need: { type: "string", minLength: 3, maxLength: 300 } }, ["need"]),
  },
  {
    name: "flag_finding",
    description: "Record something you noticed outside your task (a bug, a security problem, dead code) for the pull request. Do not fix it unless the task includes it. "
      + "A risk needs how it happens, from what someone controls to what comes of it; without that it is kept as worth checking.",
    parameters: obj({
      severity: { type: "string", enum: ["info", "warn", "risk"] }, path: { type: "string", maxLength: 500 }, line: { type: "integer", minimum: 1 }, text: { type: "string", maxLength: 400 },
      how: { type: "string", maxLength: 400 },
    }, ["severity", "path", "text"]),
  },
  {
    name: "note",
    description: "Write a line in the work log for the reviewer: a decision and why.",
    parameters: obj({ text: { type: "string", minLength: 3, maxLength: 600 } }, ["text"]),
  },
  {
    name: "ask_user",
    description: "Ask the person a question, only when you cannot go on without the answer; the job waits. Give `options` (up to 4 short choices) when you can. "
      + "For their phone: short (≤80 characters) and short_options (≤14 each, same order).",
    parameters: obj({
      question: { type: "string", minLength: 3, maxLength: 600 }, options: { type: "array", maxItems: 4, items: { type: "string", maxLength: 120 } },
      short: { type: "string" }, short_options: { type: "array", maxItems: 3, items: { type: "string" } },
    }, ["question"]),
  },
  {
    name: "done",
    description: "The work is finished, or nothing needed changing (then `summary` is your whole answer). The server then runs the checks on your staged edits and commits them. `summary` is what the person reads first: what you did and why. "
      + "short: it in ≤40 characters.",
    parameters: obj({ summary: { type: "string", minLength: 3, maxLength: 8000 }, short: { type: "string" } }, ["summary"]),
  },
];

export interface ToolEnv {
  userId: string;
  projectId: string;
  /** The job's state, whose staged edits and counters the tools change. */
  state: AgentState;
  ws: Pick<Workspace, "read" | "tree"> & { own?: boolean };
  brain: BrainHandle;
  log: WorkLog;
  /** Runs commands on a computer (loop's Run.runStep: the runner, with the claim kept alive and the step remembered for a restart). `tag` is the call's id. */
  runStep: (tag: string, spec: RunSpec) => Promise<RunOutcome>;
  web: WebTools;
  fetchFn?: FetchLike;
  /** The repo is private, so a GPL library is a bigger warning (resources/finder.ts). */
  closedSource: boolean;
  now: () => number;
  signal?: AbortSignal;
  findResources?: typeof findResources;
  /** The job's copy of the code (code/live), when there is one. */
  files?: LiveFiles | null;
  /** Compact events for the app's live view. Never throws into the tool. */
  progress?: (ev: ViewerEvent) => void;
  /** Which files this job may change, when it is a part of a team's (team/guard.ts): a helper its own, the lead doing the contracts those. Absent: all of them. */
  owns?: () => PathGuard | undefined;
  /** Whose money a tool that asks a model spends (`localize`), and what keeps the job's claim while it does. Absent, as in a chat: there is no such tool. */
  model?: () => ModelCtx;
  renew?: () => Promise<void>;
  /** For a localize call that is a long one (agent/layers.ts): commits translated files as a layer, saves how far it has got (and gives way, where work is done in short advances), and waits for money. */
  layer?: (files: readonly NewText[], say: string) => Promise<void>;
  pause?: (startedAt: number) => Promise<void>;
  broke?: () => never;
  /** The project's code that shows words, all of it, as it is on the job's branch (run.ts); what is staged is laid over it here. */
  sources?: () => Promise<ReadonlyMap<string, string>>;
  /** "owner/name", which no web search is told. */
  name?: string;
}

/**
 * What a call's arguments are kept as when they held something that looks like a secret (phases.ts modelTurn): the checkpoint, the
 * work log and the context never hold it. The call itself is run, in memory, with what the model sent; it is refused for the secret
 * (changeset.ts checkedText), so nothing is lost by not keeping it.
 */
export const WITHHELD_ARGS = JSON.stringify({ __withheld: true });

/** Whether a call's arguments hold something that looks like a secret, in the JSON as sent or in any text inside it. */
export function argsHoldSecret(raw: string): boolean {
  const texts: string[] = [raw];
  const walk = (v: unknown, depth: number): void => {
    if (typeof v === "string") texts.push(v);
    else if (depth < 4 && Array.isArray(v)) for (const x of v.slice(0, 50)) walk(x, depth + 1);
    else if (depth < 4 && v && typeof v === "object") for (const x of Object.values(v).slice(0, 50)) walk(x, depth + 1);
  };
  try { walk(JSON.parse(raw), 0); } catch { /* not JSON: the text as it is */ }
  return scanForSecrets(texts.map((content, i) => ({ path: `call-${i}.txt`, content }))).length > 0;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined);
const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** All the index and its owner say of the product, for the study before it is worded in other languages (localize/guide.ts). */
async function productOf(brain: BrainHandle): Promise<string> {
  const [book, features] = await Promise.all([brain.book(), brain.features().catch(() => [])]);
  const o = book?.overview;
  const own = book?.owner;
  return [
    ...(o ? [o.essence, `Kind: ${o.kind}`, o.what, ...o.parts.map((p) => `Part: ${p.name}: ${p.does}`)] : []),
    ...(own ? [own.for && `Its owner says it is for: ${own.for}`, own.vision && `Where its owner takes it: ${own.vision}`, own.keep && `What its owner will not have changed: ${own.keep}`] : []),
    ...features.slice(0, 30).map((f) => `Screen or feature: ${f.name}: ${f.summary}${f.texts.length ? ` It says: ${f.texts.slice(0, 5).join(" | ")}` : ""}`),
  ].filter(Boolean).join("\n");
}

/** Translations are staged like any edit up to here, which leaves room beside them for the code; past it they are committed as layers. */
const STAGE_FILES = 40;
const STAGE_BYTES = 150_000;

type Tree = { files: Set<string>; sizes: Map<string, number>; dirs: Map<string, Set<string>>; truncated: boolean };

/**
 * A turn's looks are answered side by side (phases.ts executeCalls), so what several of them may ask for at once (the branch's tree, a file of it, the
 * job's copy of the code) is asked for once, and the others wait for that answer.
 */
export class Tools {
  readonly changes: Changeset;
  private tree: Tree | null = null;
  private treeLoading: Promise<Tree> | null = null;
  /** What the job's copy of the code said about itself, once asked (undefined: not asked yet). */
  private liveStatus: LiveStatus | null | undefined;
  private liveAsking: Promise<void> | null = null;
  /** The staged edits the copy was last given, and the giving under way. */
  private overlayRev = -1;
  private overlaySending: Promise<void> | null = null;
  /** Bumped when the branch moves: an answer asked for before that is not kept. */
  private generation = 0;
  private branchTexts = new Map<string, string | null>();
  private branchReading = new Map<string, Promise<string | null>>();
  /** `callId:kind` of the entries already in the work log: a call picked up again after a crash is not logged twice. */
  private logged = new Set<string>();

  constructor(private readonly env: ToolEnv) {
    this.changes = new Changeset(env.state.work.staged, env.owns);
  }

  /** The branch moved (a commit): what was read of it is stale. */
  invalidate(): void {
    this.generation += 1;
    this.tree = null;
    this.treeLoading = null;
    this.branchTexts.clear();
    this.branchReading.clear();
    // The job's copy of the code is of the commit before this one: thrown away, and made again at the next need.
    if (this.env.files?.reset) {
      this.liveStatus = undefined;
      this.liveAsking = null;
      this.overlayRev = -1;
      this.overlaySending = null;
      void this.env.files.reset().catch(() => undefined);
    }
  }

  /** The same for every job, so a provider's cache holds them; a job that translates the software has one more (localize/brief.ts). */
  defs(): readonly ToolDef[] { return this.localizing() ? [...AGENT_TOOLS, LOCALIZE_TOOL] : AGENT_TOOLS; }

  private localizing(): boolean {
    const s = this.env.state;
    return !!this.env.model && [s.task, ...(s.work.said ?? []).map((m) => m.text)].some(isLocalizing);
  }

  /** The ids of calls the work log already has (from its entries), so they are not logged again. */
  seedLogged(keys: Iterable<string>): void {
    for (const k of keys) this.logged.add(k);
  }

  /** A staged file's text as the work branch has it, or null when the branch has no such file. For the surface check (surface.ts) in verify. */
  async onBranch(path: string): Promise<string | null> {
    return this.branchText(path);
  }

  /** Whether a path is a file on the work branch now (the tree), or, for a huge repo the tree is cut short of, readable. */
  async exists(path: string): Promise<boolean> {
    const staged = this.changes.get(path);
    if (staged) return staged.content !== null;
    const t = await this.loadTree();
    if (t.files.has(path)) return true;
    if (!t.truncated) return false;
    return (await this.branchText(path).catch(() => null)) !== null;
  }

  // ------------------------------------------------------------- the branch

  private async loadTree(): Promise<Tree> {
    if (this.tree) return this.tree;
    if (!this.treeLoading) {
      const gen = this.generation;
      const loading = this.fetchTree().then((t) => { if (gen === this.generation) this.tree = t; return t; });
      this.treeLoading = loading;
      loading.then(() => { if (this.treeLoading === loading) this.treeLoading = null; }, () => { if (this.treeLoading === loading) this.treeLoading = null; });
    }
    return this.treeLoading;
  }

  private async fetchTree(): Promise<Tree> {
    const t = await this.env.ws.tree();
    const files = new Set<string>();
    const sizes = new Map<string, number>();
    const dirs = new Map<string, Set<string>>();
    const add = (dir: string, name: string) => { (dirs.get(dir) ?? dirs.set(dir, new Set()).get(dir)!).add(name); };
    for (const e of t.entries) {
      if (e.type === "tree") continue;
      files.add(e.path);
      if (typeof e.size === "number") sizes.set(e.path, e.size);
      const parts = e.path.split("/");
      for (let i = 0; i < parts.length; i += 1) add(parts.slice(0, i).join("/"), i === parts.length - 1 ? parts[i]! : `${parts[i]!}/`);
    }
    return { files, sizes, dirs, truncated: t.truncated };
  }

  /** A file's text on the work branch, or null when it is not there. A file we cannot read (binary, too big) is a Refused. */
  private async branchText(path: string, large = false): Promise<string | null> {
    if (this.branchTexts.has(path)) return this.branchTexts.get(path)!;
    const pending = this.branchReading.get(path);
    if (pending) return pending;
    const gen = this.generation;
    const reading = this.readBranch(path, gen, large);
    this.branchReading.set(path, reading);
    const clear = () => { if (this.branchReading.get(path) === reading) this.branchReading.delete(path); };
    reading.then(clear, clear);
    return reading;
  }

  private async readBranch(path: string, gen: number, large: boolean): Promise<string | null> {
    const text = await this.readAt(path, large ? { large } : undefined);
    if (gen !== this.generation) return text;
    if (this.branchTexts.size > 200) this.branchTexts.clear();
    this.branchTexts.set(path, text);
    return text;
  }

  private async readAt(path: string, o?: { large?: boolean; ref?: string }): Promise<string | null> {
    try {
      return (await (o ? this.env.ws.read(path, o) : this.env.ws.read(path))).text;
    } catch (err) {
      if (err instanceof ConnectorError && err.code === "not_found") return null;
      if (err instanceof ConnectorError && (err.code === "too_large" || err.code === "binary_file" || err.code === "not_a_file")) throw new Refused(err.message);
      throw err;
    }
  }

  /** A file as the work would see it: staged, or on the branch. Null when it is not there (or was deleted). */
  private async current(path: string): Promise<string | null> {
    const staged = this.changes.get(path);
    if (staged) return staged.content;
    return this.branchText(path);
  }

  // ------------------------------------------------------------------ calls

  async exec(call: ToolCall): Promise<ToolOutcome> {
    const name = call.name;
    const names = this.defs().map((d) => d.name);
    if (!names.includes(name)) return { ok: false, content: `There is no tool called ${short(name, 40)}. The tools are ${names.join(", ")}.` };
    let args: Record<string, unknown>;
    try {
      const v = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
      args = v as Record<string, unknown>;
      // A call picked up again after a restart, whose arguments were not kept because they held a secret.
      if (args.__withheld === true) {
        return { ok: false, content: "That call had something in it that looks like a secret, so it was not kept and was not run. Secrets never go in git or in a command: read the value from an environment variable, and name the setting in .env.example." };
      }
    } catch {
      return { ok: false, content: `${name} was called with arguments that are not a JSON object. Call it again with its arguments as JSON.` };
    }
    this.emit({ t: "tool", id: call.id, name, brief: redactText(briefCall({ id: call.id, name, arguments: call.arguments }), 120), at: this.env.now() });
    let out: ToolOutcome;
    try {
      out = name === LOCALIZE_TOOL.name ? await this.localize(call, args) : await this.dispatch(call, name as AgentToolName, args);
    } catch (err) {
      if (err instanceof Refused) {
        await this.log(call, "note", `${name} refused: ${short(err.message, 200)}`);
        out = { ok: false, content: err.message };
      } else if (err instanceof ConnectorError) out = { ok: false, content: err.message };
      else if ((err as { name?: string })?.name === "AbortError") out = { ok: false, content: "That was stopped." };
      else throw err;
    }
    this.emit({ t: "result", id: call.id, ok: out.ok, brief: short(redactText((out.content || out.data || "").split("\n")[0] ?? "", 200), 120), at: this.env.now() });
    return out;
  }

  private emit(ev: ViewerEvent): void {
    try { this.env.progress?.(ev); } catch { /* a live view is never worth a failed tool */ }
  }

  // ------------------------------------------------------- the job's copy

  /**
   * The job's copy of the code, if there is one that can answer. `forSearch` also takes a repo too big for a copy ("remote"): its grep and
   * glob go to a runner, which the copy's owner arranges. The staged edits are given to the copy whenever they have changed.
   */
  private async live(forSearch: boolean): Promise<LiveFiles | null> {
    const f = this.env.files;
    if (!f) return null;
    if (this.liveStatus === undefined) {
      if (!this.liveAsking) {
        const gen = this.generation;
        // Started inside a promise, so a copy that throws at once is a copy that is down, as one that rejects is.
        const asking = Promise.resolve().then(() => f.status()).then((st) => st, () => null).then((st) => { if (gen === this.generation) this.liveStatus = st; });
        this.liveAsking = asking;
        void asking.then(() => { if (this.liveAsking === asking) this.liveAsking = null; });
      }
      await this.liveAsking;
    }
    const st = this.liveStatus;
    if (!st || !(forSearch ? st.ready || st.remote : st.ready && !st.remote)) return null;
    if (this.overlayRev !== this.changes.rev) {
      if (!this.overlaySending) {
        const rev = this.changes.rev;
        const gen = this.generation;
        const sending = Promise.resolve().then(() => f.setOverlay(this.changes.toOverlayUnchecked()))
          .then(() => { if (gen === this.generation) this.overlayRev = rev; }, () => undefined);
        this.overlaySending = sending;
        void sending.then(() => { if (this.overlaySending === sending) this.overlaySending = null; });
      }
      await this.overlaySending;
      // Not given (the copy refused it), or given an older set than what is staged now: GitHub answers this one.
      if (this.overlayRev !== this.changes.rev) return null;
    }
    return f;
  }

  private async dispatch(call: ToolCall, name: AgentToolName, a: Record<string, unknown>): Promise<ToolOutcome> {
    switch (name) {
      case "read_file": return this.readFile(call, a);
      case "list_dir": return this.listDir(call, a);
      case "grep": return this.grep(call, a);
      case "glob": return this.glob(call, a);
      case "search_code": return this.searchCode(call, a);
      case "suggest_files": return this.suggestFiles(call, a);
      case "project_map": return this.projectMap(call, a);
      case "edit_file": return this.editFile(call, a);
      case "write_file": return this.writeFile(call, a);
      case "delete_file": return this.deleteFile(call, a);
      case "run": return this.run(call, a);
      case "web_search": case "read_page": case "research": return this.web(call, name);
      case "find_resources": return this.resources(call, a);
      case "flag_finding": return this.flag(call, a);
      case "note": {
        const text = str(a.text)?.trim();
        if (!text) throw new Refused("text is needed.");
        await this.log(call, "note", text);
        return { ok: true, content: "Noted." };
      }
      case "ask_user": {
        const question = str(a.question)?.trim();
        if (!question) throw new Refused("question is needed.");
        const options = Array.isArray(a.options) ? a.options.filter((o): o is string => typeof o === "string" && !!o.trim()).slice(0, 4).map((o) => short(o.trim(), 120)) : undefined;
        // Its words for the person's phone (the X0 widget): checked, cut at a word, never a reason to refuse the question.
        const widget = needsWords({ question: a.short, choices: Array.isArray(a.short_options) && options?.length ? a.short_options.slice(0, options.length) : undefined });
        await this.log(call, "question", question);
        return { ok: true, content: "Asked the person.", control: { type: "ask", question: short(question, 600), ...(options?.length ? { options } : {}), ...(widget ? { widget } : {}) } };
      }
      case "done": {
        const summary = str(a.summary)?.trim();
        if (!summary) throw new Refused("summary is needed: what you did, in a few sentences.");
        await this.log(call, "decision", `Finished: ${short(summary, 300)}`);
        const result = widgetWords({ result: a.short }).result;
        return { ok: true, content: "Done.", control: { type: "done", summary: short(summary, 8000), ...(result ? { result } : {}) } };
      }
    }
  }

  /** The work log: the call and what came of it, with the call's id so a call picked up again is not logged twice. */
  private async log(call: ToolCall, kind: "read" | "edit" | "command" | "finding" | "decision" | "question" | "note", text: string, files?: string[], data?: Record<string, unknown>): Promise<void> {
    const key = `${call.id}:${kind}`;
    if (this.logged.has(key)) return;
    this.logged.add(key);
    await this.env.log.add(kind, { text, ...(files ? { files } : {}), data: { ...(data ?? {}), callId: call.id, tool: call.name } });
  }

  // ------------------------------------------------------------------ reading

  private async readFile(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const raw = str(a.path)?.trim();
    if (!raw) throw new Refused("path is needed.");
    const path = readablePath(raw);
    const live = await this.live(false);
    if (live) {
      const from = int(a.from) ?? 1;
      const to = int(a.to);
      const r = await live.read(path, { offset: from, ...(to !== undefined ? { limit: Math.max(1, to - from + 1) } : {}) }).catch(() => ({ kind: "unavailable" as const }));
      if (r.kind === "missing") throw new Refused(r.deleted ? `${path} is deleted in your staged edits.` : `There is no file ${path} on the branch. Use list_dir, glob or search_code to find it.`);
      if (r.kind === "ok") return this.readOut(call, path, from, r.out.total, r.out.from === 0 ? [] : r.out.text.split("\n"), r.staged);
      // Not held by the copy (vendored, a lockfile, generated, too big) or the copy would not answer: GitHub still can.
    }
    const text = await this.current(path);
    if (text === null) throw new Refused(this.changes.get(path) ? `${path} is deleted in your staged edits.` : `There is no file ${path} on the branch. Use list_dir, glob or search_code to find it.`);
    const lines = text.split("\n");
    const from = Math.min(int(a.from) ?? 1, lines.length);
    const want = Math.min(int(a.to) ?? lines.length, lines.length);
    const out: string[] = [];
    for (let n = from; n <= want; n += 1) out.push(`${n}: ${lines[n - 1]!.slice(0, 400)}`);
    return this.readOut(call, path, from, lines.length, out, !!this.changes.get(path));
  }

  /** What a read answers with, from numbered lines (`12: text`): cut to what the model is shown, and withheld if it looks like a secret. */
  private async readOut(call: ToolCall, path: string, from: number, total: number, numbered: string[], staged: boolean): Promise<ToolOutcome> {
    if (!numbered.length) {
      await this.log(call, "read", `Read ${path} (nothing from line ${from}; ${total} lines).`, [path]);
      return { ok: true, content: `${path} has ${total} line${total === 1 ? "" : "s"}; there is nothing from line ${from}.`, label: path };
    }
    const first = Number.parseInt(numbered[0]!, 10) || from;
    const out: string[] = [];
    let size = 0;
    let last = first - 1;
    for (const line of numbered) {
      const cutLine = line.length > 412 ? `${line.slice(0, 411)}…` : line;
      if (size + cutLine.length > READ_MAX_CHARS) break;
      out.push(cutLine);
      size += cutLine.length + 1;
      last = Number.parseInt(line, 10) || last + 1;
    }
    const withheld = scanForSecrets([{ path, content: out.join("\n") }]).length > 0;
    const note = last < total ? ` Cut at line ${last} of ${total}; ask for the rest with from=${last + 1}.` : "";
    await this.log(call, "read", `Read ${path} (lines ${first}-${last} of ${total}).`, [path]);
    if (withheld) {
      // The lines that hold the secret are kept back, not the file: a settings file with one key in it still says which settings there are
      // (a job that documents them, or adds one, needs their names), and the value is never shown. A secret that is not on a line of its
      // own (a key block, an .env file) keeps the whole text back, as before.
      const masked = maskSecretLines(path, out);
      if (!masked) return { ok: true, content: `${path} looks like it holds a secret, so its text is not shown to you. You can still edit around it if you know the text.`, label: path };
      return {
        ok: true, label: path, data: masked.lines.join("\n"),
        content: `${path}, lines ${first}-${last} of ${total}.${note}${staged ? " (with your staged edits)" : ""} ${masked.held} line${masked.held === 1 ? " looks" : "s look"} like ${masked.held === 1 ? "it holds" : "they hold"} a secret: the value is not shown to you, and is never written anywhere.`,
      };
    }
    return { ok: true, content: `${path}, lines ${first}-${last} of ${total}.${note}${staged ? " (with your staged edits)" : ""}`, data: out.join("\n"), label: path };
  }

  private async listDir(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const raw = (str(a.path) ?? "").trim().replace(/^\.\/?$/, "").replace(/^\.\//, "").replace(/\/+$/, "");
    if (raw) readablePath(raw);
    const live = await this.live(false);
    if (live) {
      const r = await live.list(raw).catch(() => ({ kind: "unavailable" as const }));
      if (r.kind === "empty") throw new Refused(`There is nothing in ${raw || "the root"}: no such folder, or it is empty.`);
      if (r.kind === "ok") {
        await this.log(call, "read", `Listed ${raw || "the root"} (${r.out.total} entries).`, raw ? [raw] : undefined);
        return {
          ok: true, content: `${raw || "The root"}: ${r.out.total} entries${r.out.partial ? `, the first ${r.out.entries.length} shown` : ""}.`,
          data: r.out.entries.slice(0, LIST_MAX).join("\n"), label: raw || "/",
        };
      }
    }
    const t = await this.loadTree();
    const names = new Set(t.dirs.get(raw) ?? []);
    const prefix = raw ? `${raw}/` : "";
    for (const f of this.changes.files) {
      if (!f.path.startsWith(prefix)) continue;
      const rest = f.path.slice(prefix.length);
      const slash = rest.indexOf("/");
      const entry = slash < 0 ? rest : `${rest.slice(0, slash)}/`;
      if (f.content === null && slash < 0) names.delete(entry);
      else if (f.content !== null) names.add(entry);
    }
    if (!names.size) throw new Refused(`There is nothing in ${raw || "the root"}: no such folder, or it is empty.`);
    const sorted = [...names].sort((x, y) => (x.endsWith("/") === y.endsWith("/") ? (x < y ? -1 : 1) : x.endsWith("/") ? -1 : 1));
    const shown = sorted.slice(0, LIST_MAX);
    await this.log(call, "read", `Listed ${raw || "the root"} (${sorted.length} entries).`, raw ? [raw] : undefined);
    return {
      ok: true, content: `${raw || "The root"}: ${sorted.length} entries${sorted.length > shown.length ? `, the first ${shown.length} shown` : ""}${t.truncated ? " (GitHub cut the listing of this big repo short)" : ""}.`,
      data: shown.join("\n"), label: raw || "/",
    };
  }

  // ------------------------------------------------------------ grep, glob

  private async grep(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const pattern = str(a.pattern);
    if (!pattern?.length) throw new Refused("pattern is needed: a regular expression to look for, like \"parseConfig\" or \"TODO\\(\".");
    const opts: GrepOptions = {
      ...(str(a.path)?.trim() ? { path: str(a.path)!.trim().replace(/^\.\//, "") } : {}), ...(str(a.glob)?.trim() ? { glob: str(a.glob)!.trim() } : {}),
      ...(a.ignoreCase === true ? { ignoreCase: true } : {}), ...(int(a.context) !== undefined ? { context: Math.min(5, int(a.context)!) } : {}),
      ...(a.filesOnly === true ? { filesOnly: true } : {}), ...(int(a.maxResults) !== undefined ? { maxResults: int(a.maxResults)! } : {}),
    };
    const search = async (re: string, o: GrepOptions): Promise<(GrepOk & { searched?: number; candidates?: number }) | { error: string }> => {
      let why = "";
      const live = await this.live(true);
      if (live) {
        const r = await live.grep(re, o).catch(() => ({ kind: "unavailable" as const, why: "" }));
        if (r.kind === "error") return { error: r.error };
        if (r.kind === "ok") return r.out;
        why = r.why ?? "";
      }
      if (this.liveStatus?.remote) {
        throw new Refused(`This repo is too big to search from here${why ? ` (${why})` : ""}. Use search_code to find where something lives, then read_file; or run \`rg\` or \`grep -rn\` with run, which searches the whole checkout.`);
      }
      return this.grepViaGithub(re, o);
    };
    let out = await search(pattern, opts);
    if ("error" in out) return { ok: false, content: out.error };
    // A name written one way in the code and another where it is kept (actionConfirmation in the code, "action-confirmation" in the catalog,
    // SALT_ROTATION and saltRotation): found nowhere as written, it is looked for in any of its forms, and the words say so.
    let other = "";
    const forms = out.matches === 0 ? nameForms(pattern) : null;
    if (forms) {
      const again = await search(forms, { ...opts, ignoreCase: true });
      if (!("error" in again) && again.matches > 0) { out = again; other = forms; }
    }
    const text = withholdSecrets(out.text);
    const words = out.matches === 0
      ? `No match for ${JSON.stringify(short(pattern, 60))}${forms ? " in any of its forms" : ""}${out.partial ? ` (the search was cut short: ${partialWhy(out)})` : ""}.`
      : `${other ? `No match for ${JSON.stringify(short(pattern, 60))} as written; written another way (${JSON.stringify(other)}, any case): ` : ""}${out.matches} ${a.filesOnly === true ? "file" : "line"}${out.matches === 1 ? "" : "s"} match${out.matches === 1 ? "es" : ""} ${JSON.stringify(short(other || pattern, 60))} in ${out.files} file${out.files === 1 ? "" : "s"}${out.partial ? `. PARTIAL: ${partialWhy(out)}` : ""}.`;
    await this.log(call, "read", `Searched the files for ${JSON.stringify(short(pattern, 60))}: ${out.matches} match${out.matches === 1 ? "" : "es"}.`);
    return text ? { ok: true, content: words, data: text, label: pattern } : { ok: true, content: words };
  }

  /** Without a copy of the code: a bounded look through the files GitHub can give, one by one. Says plainly that it is bounded. */
  private async grepViaGithub(pattern: string, o: GrepOptions): Promise<(GrepOk & { searched?: number; candidates?: number }) | { error: string }> {
    const t = await this.loadTree();
    const staged = new Map(this.changes.files.map((f) => [f.path, f.content]));
    const paths = new Set<string>();
    for (const p of t.files) if (skipReason(p, t.sizes.get(p) ?? 1) === null && staged.get(p) !== null) paths.add(p);
    for (const [p, c] of staged) if (c !== null && skipReason(p, c.length || 1) === null) paths.add(p);
    const scoped = [...paths].filter((p) => (!o.path || p === o.path || p.startsWith(`${o.path.replace(/\/+$/, "")}/`))).sort();
    let globbed = scoped;
    if (o.glob) {
      const g = globPaths(scoped, o.glob, undefined, scoped.length || 1);
      if (!g.ok) return { error: g.error };
      globbed = g.paths.sort();
    }
    const take = globbed.slice(0, GITHUB_GREP_FILES_MAX);
    const files: GrepFile[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, take.length) }, async () => {
      while (next < take.length) {
        const p = take[next++]!;
        try {
          const c = await this.current(p);
          if (c !== null) files.push({ path: p, content: c });
        } catch { /* a file that cannot be read is a file not searched */ }
      }
    }));
    files.sort(byPath);
    const r = grepFiles(files, pattern, o);
    if (!r.ok) return { error: r.error };
    if (globbed.length > take.length) {
      return { ...r, partial: true, why: r.why ?? "files", searched: take.length, candidates: globbed.length };
    }
    return r;
  }

  private async glob(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const pattern = str(a.pattern)?.trim();
    if (!pattern) throw new Refused("pattern is needed: a glob like src/**/*.ts or *.md.");
    const live = await this.live(true);
    if (live) {
      const r = await live.glob(pattern).catch(() => ({ kind: "unavailable" as const }));
      if (r.kind === "error") return { ok: false, content: r.error };
      if (r.kind === "ok") return this.globOut(call, pattern, r.out.paths, r.out.total);
    }
    const t = await this.loadTree();
    const paths = new Set(t.files);
    const recent = new Map<string, number>();
    // Staged edits are the most recent change there is, the last staged first.
    this.changes.files.forEach((f, i) => {
      recent.set(f.path, 1e15 + i);
      if (f.content === null) paths.delete(f.path); else paths.add(f.path);
    });
    const r = globPaths(paths, pattern, recent);
    if (!r.ok) return { ok: false, content: r.error };
    return this.globOut(call, pattern, r.paths, r.total, t.truncated);
  }

  private async globOut(call: ToolCall, pattern: string, paths: string[], total: number, truncated = false): Promise<ToolOutcome> {
    await this.log(call, "read", `Found files matching ${JSON.stringify(short(pattern, 60))}: ${total}.`);
    if (!paths.length) return { ok: true, content: `No file matches ${JSON.stringify(short(pattern, 60))}.${truncated ? " (GitHub cut the listing of this big repo short.)" : ""}` };
    return {
      ok: true, content: `${total} file${total === 1 ? "" : "s"} match${total === 1 ? "es" : ""} ${JSON.stringify(short(pattern, 60))}${total > paths.length ? `, the first ${paths.length} shown` : ""}, most recently changed first.`,
      data: paths.join("\n"), label: pattern,
    };
  }

  private async searchCode(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const q = str(a.query)?.trim();
    if (!q || q.length < 2) throw new Refused("query is needed: a name, a word or a phrase to look for.");
    const [files, symbols, texts] = await Promise.all([
      this.env.brain.findFiles(q, 8).catch(() => []), this.env.brain.findSymbols(q, 10).catch(() => []), this.env.brain.findTexts(q, 8).catch(() => []),
    ]);
    const lines: string[] = [];
    if (files.length) lines.push("Files:", ...files.map((f) => `${f.path}${f.summary ? ` - ${short(f.summary, 100)}` : ""}${f.symbols.length ? ` [${f.symbols.slice(0, 3).map((s) => s.name).join(", ")}]` : ""}`));
    if (symbols.length) lines.push("Symbols:", ...symbols.map((s) => `${s.path}:${s.line} ${s.kind} ${s.method ? `${s.method} ` : ""}${s.name}`));
    if (texts.length) lines.push("Text people see:", ...texts.map((t) => `${t.path}:${t.line} ${JSON.stringify(short(t.text, 90))}`));
    await this.log(call, "read", `Searched the code for ${JSON.stringify(short(q, 60))}: ${files.length} files, ${symbols.length} symbols, ${texts.length} texts.`);
    if (!lines.length) return { ok: true, content: `Nothing in the project's index matches ${JSON.stringify(short(q, 60))}. Try another word, or list_dir.` };
    return { ok: true, content: `Search for ${JSON.stringify(short(q, 60))} (the index does not see your staged edits):`, data: lines.join("\n"), label: q };
  }

  /**
   * The project map: find, open or place. A card's lines are checked against the file as it is now, the staged edits included, so the model is
   * given where each function IS, and told when one moved, changed or is gone since the map was made.
   */
  private async projectMap(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const action = str(a.action);
    const map = await this.env.brain.projectMap().catch(() => null);
    if (!map) return { ok: true, content: "The project has no map yet (it is made when the project is read). Use search_code or suggest_files." };
    const status = (c: MapComponent) => (c.live === false ? " [unused: nothing leads here]" : "");
    if (action === "find") {
      const q = str(a.query)?.trim();
      if (!q || q.length < 2) throw new Refused("query is needed for find: a name, a route or a few words.");
      const hits = findInMap(map, q, 8);
      await this.log(call, "read", `Looked in the project map for ${JSON.stringify(short(q, 60))}: ${hits.length} component${hits.length === 1 ? "" : "s"}.`);
      if (!hits.length) return { ok: true, content: `Nothing in the map matches ${JSON.stringify(short(q, 60))}. Try other words, or grep for a name.` };
      const lines = hits.map((p) => {
        const c = map.components[p]!;
        const names = c.symbols.filter((s) => s.kind !== "entry").slice(0, 5).map((s) => (s.route ? `${s.route.method} ${s.route.path}` : `${s.name}:${s.start}${s.end ? `-${s.end}` : ""}`));
        return `${p}${c.summary ? ` - ${short(c.summary, 100)}` : ""}${names.length ? ` [${names.join(", ")}]` : ""}${status(c)}`;
      });
      return { ok: true, content: `Components for ${JSON.stringify(short(q, 60))} (open one for its exact lines):`, data: lines.join("\n"), label: q };
    }
    if (action === "open") {
      const raw = str(a.path)?.trim();
      if (!raw) throw new Refused("path is needed for open: a component's path from find.");
      const path = readablePath(raw);
      const c = map.components[path];
      if (!c) throw new Refused(`${path} is not a component in the map. Use find to get one, or read_file for any other file.`);
      const text = await this.current(path);
      if (text === null) return { ok: true, content: `${path} is in the map but not on the branch any more${this.changes.get(path) ? " (deleted in your staged edits)" : ""}.` };
      const checks = await checkSymbols(path, text, c.symbols.slice(0, 40));
      const card = componentCard(map, path, { checks, max: 40 })!;
      await this.log(call, "read", `Opened the map card of ${path}.`, [path]);
      return { ok: true, content: `The map card of ${path} (lines checked against the file now):`, data: card, label: path };
    }
    if (action === "place") {
      const q = (str(a.query) ?? "").trim().toLowerCase();
      const fits = map.placements.filter((p) => !q || p.kind.toLowerCase().includes(q) || p.folder.toLowerCase().includes(q) || q.includes(p.kind.toLowerCase()));
      await this.log(call, "read", `Asked the project map where ${q ? JSON.stringify(short(q, 40)) : "new things"} go: ${fits.length} place${fits.length === 1 ? "" : "s"}.`);
      if (!fits.length) return { ok: true, content: `The map has no folder of ${JSON.stringify(short(q, 40))}. Find a similar component and put the new one beside it.` };
      const lines = fits.slice(0, 8).map((p) => `${p.kind} in ${p.folder}/ (like ${p.examples.join(", ")})${p.registeredIn.length ? `; registered in ${p.registeredIn.join(", ")}` : ""}${p.testsIn ? `; tests in ${p.testsIn}/` : ""}`);
      return { ok: true, content: "Where new things go, by what already lives there:", data: lines.join("\n"), label: q || "places" };
    }
    throw new Refused('action is find, open or place.');
  }

  /** The locate funnel's free half for the task (or a query of the model's own): ranked files with why, and the tests near the first three. No model. */
  private async suggestFiles(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const own = str(a.query)?.trim();
    const q = own && own.length >= 2 ? own : this.env.state.task;
    const fused = (await fusedFor(q, this.env.brain).catch(() => [])).filter((f) => !isSecretPath(f.path));
    const top = fused[0]?.score ?? 0;
    const shown = fused.filter((f, i) => i < 8 && f.score >= 0.2 * top);
    const label = own ? short(own, 60) : "the task";
    await this.log(call, "read", `Asked the index where ${own ? JSON.stringify(short(own, 60)) : "the task"} belongs: ${shown.length} file${shown.length === 1 ? "" : "s"}.`);
    if (!shown.length) return { ok: true, content: `The index has no file for ${own ? JSON.stringify(short(own, 60)) : "the task"}. Try other words, grep for a name, or list_dir.` };
    const tests = new Set<string>();
    for (const f of shown.slice(0, 3)) for (const t of (await this.env.brain.testsFor(f.path).catch(() => [])).slice(0, 3)) tests.add(t);
    const lines = shown.map((f, i) => `${i + 1}. ${f.path} (${f.score.toFixed(2)}): ${short((f.whys.length ? f.whys.slice(0, 3).join("; ") : f.signals.join(", ")).replace(/\s+/g, " "), 200)}`);
    if (tests.size) lines.push(`Tests near the first ones: ${[...tests].slice(0, 6).join(", ")}`);
    return { ok: true, content: `Where the index points for ${label} (a guess; read before you trust it; it does not see your staged edits):`, data: lines.join("\n"), label };
  }

  // ------------------------------------------------------------------ editing

  /** The project's tests decide, so an existing one is not weakened unless the person asked (testlock.ts). */
  private keepTests(path: string, original: string | null, next: string | null): void {
    if (original === null || !isTestPath(path) || TESTS_ASKED.test(this.env.state.task)) return;
    const why = weakenedTests(original, next);
    if (why) throw new Refused(lockedWords(path, why));
  }

  private async editFile(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const path = editablePath(a.path);
    this.changes.assertOwned(path);
    const before = await this.current(path);
    if (before === null) throw new Refused(`There is no file ${path} to edit. Use write_file to create it.`);
    // Told "Edited" for a change of nothing, the model goes on to test a fix it never made.
    if (a.old === a.new) throw new Refused(`old and new are the same text, so ${path} would not change. Send the new text you mean.`);
    // replace_all: every copy (a name used all through the file), in one call instead of one call a copy, each with lines around it to make it the only one.
    const done = a.replace_all === true ? replaceEvery(path, before, a.old, a.new) : { text: replaceOnce(path, before, a.old, a.new), count: 1 };
    const next = checkedText(path, done.text, before);
    const original = await this.branchText(path);
    this.keepTests(path, original, next);
    this.changes.stage(path, next, { existed: original !== null, original });
    const places = done.count > 1 ? ` (${done.count} places)` : "";
    await this.log(call, "edit", `Edited ${path}${places}.`, [path], { action: original === null ? "create" : "edit" });
    return { ok: true, content: `Edited ${path}${places}. It is staged, not committed.` };
  }

  private async writeFile(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const path = editablePath(a.path);
    this.changes.assertOwned(path);
    if (typeof a.content !== "string") throw new Refused("content is needed: the file's whole text.");
    const original = await this.branchText(path);
    const before = await this.current(path);
    const text = checkedText(path, a.content, before);
    this.keepTests(path, original, text);
    this.changes.stage(path, text, { existed: original !== null, original });
    const action = original === null ? "create" : "edit";
    await this.log(call, "edit", `${action === "create" ? "Wrote" : "Rewrote"} ${path}.`, [path], { action });
    return { ok: true, content: `${action === "create" ? "Created" : "Rewrote"} ${path}. It is staged, not committed.` };
  }

  private async deleteFile(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const path = editablePath(a.path);
    this.changes.assertOwned(path);
    const before = await this.current(path);
    if (before === null) throw new Refused(`There is no file ${path} to delete.`);
    const original = await this.branchText(path);
    this.keepTests(path, original, null);
    this.changes.stage(path, null, { existed: original !== null, original });
    await this.log(call, "edit", `Deleted ${path}.`, [path], { action: "delete" });
    return { ok: true, content: `Deleted ${path}. It is staged, not committed.` };
  }

  private async pathsNow(): Promise<string[]> {
    const all = new Set((await this.loadTree()).files);
    for (const f of this.changes.files) if (f.content === null) all.delete(f.path); else all.add(f.path);
    return [...all];
  }
  /** A file as the work stands. A catalog is one file for every language on Apple: it may be bigger than a file the model edits. */
  private async readNow(raw: string): Promise<string | null> {
    const path = readablePath(raw);
    const staged = this.changes.get(path);
    if (staged) return staged.content;
    const t = await this.loadTree();
    return t.truncated || t.files.has(path) ? this.branchText(path, true) : null;
  }
  /** What the catalogs say in these languages, for looking at the running app with (agent/fit.ts). */
  words(tags: readonly string[]): Promise<Pair[]> {
    return pairsOf({ paths: () => this.pathsNow(), read: (path) => this.readNow(path) }, tags);
  }

  /**
   * The catalogs, translated (code/localize). Each file goes through the same gates as an edit; what is written is checked against its branch copy and the
   * source. A little is staged like any edit; more than that goes to the job's branch as layers (layers.ts), so a call ends when nothing is missing.
   */
  private async localize(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const { brain, state } = this.env;
    const w = state.work;
    if (w.localize?.call !== call.id) w.localize = { call: call.id, progress: newProgress() };
    const { progress } = w.localize;
    const startedAt = this.env.now();
    const committed = () => new Set(state.committedPaths ?? []);
    const layer = this.env.layer && layered(state, this.env.ws.own === true) ? this.env.layer : undefined;
    const firsts = new Map<string, Promise<string | null>>();
    const first = (path: string): Promise<string | null> => {
      if (!state.baseSha || !committed().has(path)) return this.branchText(path, true);
      const had = firsts.get(path) ?? this.readAt(path, { large: true, ref: state.baseSha });
      firsts.set(path, had);
      return had;
    };
    const out = await localize({
      paths: () => this.pathsNow(), read: (path) => this.readNow(path),
      before: first,
      put: async (files, say) => {
        const refused: Array<{ path: string; why: string }> = [];
        const good: NewText[] = [];
        let onBranch = false;
        for (const f of files) {
          try {
            const path = editablePath(f.path);
            this.changes.assertOwned(path);
            good.push({ path, text: checkedText(path, f.text, await this.readNow(path), { large: !!layer }) });
          } catch (err) { if (!(err instanceof Refused)) throw err; refused.push({ path: f.path, why: err.message }); }
        }
        const fresh = good.filter((f) => !this.changes.get(f.path));
        const size = (t: string | null | undefined): number => Buffer.byteLength(t ?? "", "utf8");
        const bytes = good.reduce((n, f) => n + size(f.text) - size(this.changes.get(f.path)?.content), this.changes.bytes());
        if (layer && good.length && (this.changes.size + fresh.length > STAGE_FILES || bytes > STAGE_BYTES)) {
          // A catalog that had something like a secret in it before this job is the person's to say yes to: it is staged, and asked about with the rest.
          const ask = good.filter((f) => secretKinds(f.path, f.text, { large: true }).length);
          const list = good.filter((f) => !ask.includes(f));
          try { if (list.length) { await layer(list, say); onBranch = true; } } catch (err) {
            if (!(err instanceof Refused)) throw err;
            refused.push(...list.map((f) => ({ path: f.path, why: err.message })));
          }
          good.splice(0, good.length, ...ask);
        }
        for (const f of good) {
          try {
            const original = await this.branchText(f.path, true);
            this.changes.stage(f.path, f.text, { existed: original !== null, original });
          } catch (err) { if (!(err instanceof Refused)) throw err; refused.push({ path: f.path, why: err.message }); }
        }
        return { refused, committed: onBranch };
      },
      changed: () => new Set([...this.changes.paths(), ...committed()]),
      progress, pause: async () => { await this.env.pause?.(startedAt); }, ...(this.env.broke ? { broke: this.env.broke } : {}),
      texts: () => brain.texts(),
      deps: async () => (await brain.deps()).map((d) => d.name),
      name: this.env.name ?? "", about: async () => (await brain.book())?.overview?.essence, product: () => productOf(brain),
      sources: async () => {
        const all = new Map(await this.env.sources?.() ?? []);
        for (const f of this.changes.files) if (f.content === null) all.delete(f.path); else if (isSource(f.path)) all.set(f.path, f.content);
        return all;
      },
      lookUp: async (question) => {
        const r = await this.env.web.research(question, "quick");
        return { answer: r.answer, pages: r.sources.map((x) => ({ n: x.n, title: x.title, url: x.url })) };
      },
      did: ({ tags, pages }) => { state.localized = { tags: [...new Set([...(state.localized?.tags ?? []), ...tags])], pages: pages.length ? [...pages] : state.localized?.pages ?? [] }; },
      model: this.env.model!(), ...(this.env.renew ? { beat: this.env.renew } : {}), now: this.env.now,
    }, a);
    if (progress.files.length) await this.log(call, "edit", short(out.content, 300), progress.files.slice(0, 200), { action: "edit" });
    else await this.log(call, "read", `Localize ${short(briefCall({ id: call.id, name: call.name, arguments: call.arguments }), 80)}: ${short(out.content, 200)}`);
    w.localize = undefined;
    return { ok: out.ok, content: out.content, ...(out.data ? { data: out.data, label: "localize" } : {}) };
  }

  // ------------------------------------------------------------------ running

  private async run(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const cmd = str(a.cmd);
    if (!cmd?.trim()) throw new Refused("cmd is needed: the command to run, one per line.");
    const lines = splitCommands(cmd);
    if (lines.length > 20) throw new Refused("At most 20 commands in one run. Put them in a script, or split the run.");
    if (lines.some((c) => c.length > 1800)) throw new Refused("A command is over 1,800 characters. Put it in a script file and run that.");
    // ONE SHELL FOR THE RUN, when it fits in one command. A runner starts a new shell for each command, at the checkout's root, so the second
    // line of `cd /tmp` / `node repro.js` ran somewhere else than the model had just gone, and a `cd "$OLDPWD"` to get back went wherever the
    // runner's own environment had last been. Run as one script the lines keep their folder and their variables, as anyone writing them
    // expects, and `set -e` keeps "stopping at the first failure". A run too long for one command is sent a line at a time, as before.
    const whole = `set -e\n${lines.join("\n")}`;
    const commands = lines.length > 1 && whole.length <= 1800 ? [whole] : lines;
    if (scanForSecrets([{ path: "command.sh", content: cmd }]).length) throw new Refused("That command has something in it that looks like a secret. Never put a secret in a command: read it from the environment.");
    // A run picked up again after the advance that started it (a step still out, a session waited for) is the same run, not another.
    const resumed = this.env.state.run?.tag === call.id;
    // A free-form job investigates by running things, so its runs are allowed more of them (and it has fewer steps: types.ts FREEFORM_RUNS_MAX).
    const runsMax = this.env.state.mode === "freeform" ? FREEFORM_RUNS_MAX : RUNS_MAX;
    if (!resumed && this.env.state.work.runs >= runsMax) throw new Refused(`${runsMax} runs are used already in this round of work. Finish with what you have learned, or call done.`);
    const overlay = this.changes.toOverlay();
    if (!resumed) this.env.state.work.runs += 1;
    const why = short(str(a.why)?.trim() || lines[0]!, 200);
    const timeoutSec = Math.min(RUN_TIMEOUT_SEC, Math.max(RUN_MIN_SEC, int(a.timeoutSec) ?? RUN_DEFAULT_SEC));
    const out = await this.env.runStep(call.id, { commands, timeoutSec, estimateMinutes: Math.max(1, Math.ceil(timeoutSec / 120)), overlay, why });
    if (out.status !== "done") {
      await this.log(call, "command", short(cmd, 200), undefined, { exitCode: -1, summary: out.status });
      const words = out.status === "no_runner"
        ? out.refused ? out.reason : "No computer was free to run that (none of the person's computers is online and GitHub's free computers are not available), so it was not run. Carry on without running it, and say in your answer what could not be checked."
        : out.status === "timeout" ? `That did not finish in ${timeoutSec} seconds, so it was stopped: a test that never ends, a server left running, or a big install? Try something smaller, or give timeoutSec more.` : "The run was stopped.";
      return { ok: false, content: words };
    }
    const tail = out.outputTail.length > RESULT_MAX_CHARS - 400 ? out.outputTail.slice(-(RESULT_MAX_CHARS - 400)) : out.outputTail;
    await this.log(call, "command", short(cmd, 200), undefined, { exitCode: out.exitCode, durationMs: out.ms ?? out.minutes * 60_000, summary: short(out.outputTail.trim().split("\n").at(-1) ?? "", 140) });
    const took = out.ms !== undefined && out.ms < 60_000 ? `${(out.ms / 1000).toFixed(1)} seconds` : `${out.minutes} minute${out.minutes === 1 ? "" : "s"}`;
    // A formatter or a fixer told to write (prettier --write, eslint --fix, black, gofmt -w): it wrote on the copy, and the copy is not the change.
    // Said here, at the moment it matters: a job otherwise "fixes" the style check this way, sees it pass in the run, and fails it at the commit.
    const wrote = writesInPlace(cmd) ? " That command rewrote files on the copy only, and what a command writes is not kept: see what it changed with `git diff` in a run, and make those changes with edit_file or write_file." : "";
    return { ok: true, content: `Exit code ${out.exitCode}${out.exitCode === 0 ? " (it passed)" : " (it failed)"}, ${took}.${wrote} The end of what it printed:`, data: tail, label: short(commands[0]!, 80) };
  }

  // ---------------------------------------------------------------- the web

  private async web(call: ToolCall, name: AgentToolName): Promise<ToolOutcome> {
    const w = this.env.state.work;
    if ((w.web ?? 0) >= WEB_CALLS_MAX) {
      throw new Refused(`This job has used the web ${WEB_CALLS_MAX} times, which is all one job gets. Work from the project's own code now: read it, change it, run its tests.`);
    }
    w.web = (w.web ?? 0) + 1;
    const r = await this.env.web.run({ id: call.id, name, arguments: call.arguments });
    const content = String(r.message.content);
    await this.log(call, "read", `${name}: ${r.ok ? "answered" : short(content, 100)}`);
    // What the web code returns has our own lines around the page, which it has already wrapped: it is passed on as it is, as the wrapper's own.
    return r.ok ? { ok: true, content: "", data: content, wrapped: true } : { ok: false, content };
  }

  private async resources(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const need = str(a.need)?.trim();
    if (!need || need.length < 3) throw new Refused("need is needed: what you are looking for, like \"a date picker for React\".");
    const find = this.env.findResources ?? findResources;
    const found = await find(need, this.env.brain, { ...(this.env.fetchFn ? { fetchFn: this.env.fetchFn } : {}), closedSource: this.env.closedSource, now: this.env.now, ...(this.env.signal ? { signal: this.env.signal } : {}) });
    const lines = [
      `Looking for: ${found.need} (${found.ecosystem})`,
      ...found.candidates.map((c, i) => `${i + 1}. ${c.name}@${c.version} score ${c.score}/100${c.avoid.length ? ` (be careful: ${c.avoid.join("; ")})` : ""} - ${c.line}`),
      `Pick: ${found.pick ?? "none"}. ${found.pickReason}`,
      ...(found.notes.length ? [`Notes: ${found.notes.join(", ")}`] : []),
    ];
    await this.log(call, "decision", `Looked for a library for ${short(found.need, 80)}: ${found.pick ? `picked ${found.pick}` : "no clear pick"}.`);
    // Registry and repository text: from outside, so it goes in as the web's own wrapper does.
    return { ok: true, content: "", data: asUntrusted({ url: "resources://find", finalUrl: "resources://find", text: lines.join("\n"), fetchedAt: this.env.now() }), wrapped: true };
  }

  // -------------------------------------------------------------- findings

  private async flag(call: ToolCall, a: Record<string, unknown>): Promise<ToolOutcome> {
    const f = cleanFinding({ severity: a.severity, path: a.path, line: a.line, text: a.text, how: a.how });
    if (!f) throw new Refused("A finding needs a path and a sentence about what you noticed.");
    if (this.env.state.findings.length >= FINDINGS_MAX) throw new Refused(`${FINDINGS_MAX} findings are recorded already; that is enough for one change.`);
    this.env.state.findings.push(f);
    await this.log(call, "finding", f.text, [f.path], {
      severity: f.severity, path: f.path, ...(f.line !== undefined ? { line: f.line } : {}), ...(f.how ? { how: f.how } : {}), ...(f.verdict ? { verdict: f.verdict } : {}),
    });
    // A risk claimed without an account of how it happens is kept, and said plainly to be the lesser thing it is.
    return {
      ok: true,
      content: f.verdict === "needs_checking"
        ? "Recorded as worth checking, not as a risk: a risk needs how it happens, from what someone controls to what comes of it. Call it again with how if you can show that."
        : "Recorded. It will be in the pull request.",
    };
  }
}

/** Files a grep without a copy of the code reads from GitHub, one request each. */
export const GITHUB_GREP_FILES_MAX = 60;

function partialWhy(o: GrepOk & { searched?: number; candidates?: number }): string {
  switch (o.why) {
    case "results": return "there are more matches than are shown. Narrow it with path or glob.";
    case "time": return "it ran out of time. Narrow it with path or glob.";
    case "work": return "it was too much text to search in one go. Narrow it with path or glob.";
    case "files": return `only ${o.searched ?? "some"} of ${o.candidates ?? "many"} files were searched, because the code is being read from GitHub one file at a time. Narrow it with path or glob, or use search_code.`;
    default: return "not everything was searched.";
  }
}

/**
 * A file's numbered lines (`12: text`) with each line that looks like it holds a secret replaced by its setting's name and a note. Null when
 * no single line is the secret, when a line that is one is not a named setting's value, or when what is left still looks like one: then
 * nothing of the file can be shown.
 */
export function maskSecretLines(path: string, numbered: readonly string[]): { lines: string[]; held: number } | null {
  let held = 0;
  let unnamed = false;
  const lines = numbered.map((row) => {
    const m = /^(\d+: )([\s\S]*)$/.exec(row);
    const body = m ? m[2]! : row;
    if (scanForSecrets([{ path: "line.txt", content: body }]).length === 0) return row;
    held += 1;
    const head = /^(\s*(?:export\s+)?(?:(?:const|let|var)\s+)?["']?[A-Za-z_][\w.$-]{0,59}["']?\s*[:=]\s*)(["'`]?)/.exec(body);
    // Not the value of a named setting (the first line of a key block, a bare token): the lines around it may be the rest of it.
    if (!head) { unnamed = true; return `${m ? m[1] : ""}[withheld]`; }
    // The line keeps its own shape (its quotes, its comma), so the file still reads as what it is: a JSON line shown as `name: [note]` was
    // reported by the model as a syntax error in the person's file.
    return `${m ? m[1] : ""}${head[1]}${head[2]}[value withheld: it looks like a secret]${head[2]}${/[,;]\s*$/.exec(body)?.[0] ?? ""}`;
  });
  if (!held || unnamed || scanForSecrets([{ path, content: lines.join("\n") }]).length > 0) return null;
  return { lines, held };
}


/**
 * A run's commands, one per line, EXCEPT where a line is not a whole command: a here-document (`cat > f.py <<'EOF'` … `EOF`), a quote left open
 * (`python -c "` over several lines) or a line ending in a backslash stays one command with its lines. Split at every newline, a script written
 * the way everyone writes one reached the shell as a dozen broken commands, and the model was told its repro had failed when it had never run.
 * A quote that never closes is not ours to fix: then it is one per line, as before, and the shell says what is wrong.
 */
export function splitCommands(cmd: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let quote: "'" | '"' | null = null;
  let here: string | null = null;
  let hereStrip = false;
  const flush = () => { const c = cur.join("\n").trim(); if (c) out.push(c); cur = []; };
  for (const raw of cmd.split("\n")) {
    cur.push(raw.replace(/\r$/, ""));
    if (here !== null) {
      if ((hereStrip ? raw.replace(/^\t+/, "") : raw).replace(/\r$/, "") === here) { here = null; flush(); }
      continue;
    }
    let escaped = false;
    let opens: string | null = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!;
      if (escaped) { escaped = false; continue; }
      if (quote === "'") { if (ch === "'") quote = null; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (quote === '"') { if (ch === '"') quote = null; continue; }
      if (ch === "'" || ch === '"') { quote = ch; continue; }
      if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1]!))) break;
      if (ch === "<" && raw[i + 1] === "<" && raw[i + 2] !== "<" && opens === null) {
        const m = /^<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z_][\w.-]*))/.exec(raw.slice(i));
        if (m) { opens = m[2] ?? m[3] ?? m[4]!; hereStrip = m[1] === "-"; i += m[0].length - 1; }
      }
    }
    if (quote !== null) continue;
    if (opens !== null) { here = opens; continue; }
    if (escaped) { continue; }
    flush();
  }
  if (quote !== null || here !== null) return cmd.split("\n").map((c) => c.trim()).filter(Boolean);
  flush();
  return out;
}

/** Whether a command runs a formatter or a fixer that rewrites files where they are. */
export function writesInPlace(cmd: string): boolean {
  // One command at a time: a "--check" belongs to the command it is on.
  return cmd.split(/\n|;|&&|\|\|?/).some((c) => {
    if (/--check\b|--diff\b|--list-different\b|\s-l\b/.test(c)) return false;
    return /\bprettier\b.*\s(?:--write|-w)\b|\beslint\b.*\s--fix\b|\bbiome\b.*\s(?:--write|--fix)\b|\bruff\b.*\s(?:--fix|format)\b|\bgofmt\b.*\s-w\b|\bcargo\s+fmt\b|\b(?:black|isort)\s|\bnpm\s+run\s+(?:format|lint:fix|fix)\b/.test(c);
  });
}

/** A line of grep output that looks like it holds a secret is replaced by a note, as read_file withholds a file's text. */
function withholdSecrets(text: string): string {
  if (!text) return text;
  let held = 0;
  const lines = text.split("\n").map((row) => {
    if (row === "--") return row;
    if (scanForSecrets([{ path: "grep.txt", content: row }]).length === 0) return row;
    held += 1;
    const head = /^(.*?[:-]\d+[:-])/.exec(row)?.[1] ?? "";
    return `${head}[line withheld: it looks like it holds a secret]`;
  });
  return held ? `${lines.join("\n")}\n[${held} line${held === 1 ? "" : "s"} withheld: they look like they hold a secret]` : lines.join("\n");
}

/** A path to READ: inside the repo (workflows are the project's and readable), and not a file that holds secrets, which are never shown to a model. */
function readablePath(raw: string): string {
  const path = raw.trim().replace(/^\.\//, "");
  try {
    assertRepoPath(path);
  } catch {
    throw new Refused(`${JSON.stringify(short(path, 80))} is not a path inside the repo. Use a path relative to the repo's root, with no .. and nothing in .git.`);
  }
  if (isSecretPath(path)) throw new Refused(`${path} is the kind of file that holds secrets, so X0 Bot does not read it. If you need to know a setting's name, look at .env.example.`);
  return path;
}

/**
 * A plain name in any of its written forms: "actionConfirmation", "action_confirmation", "action-confirmation", "ACTION_CONFIRMATION" all as
 * `action[-_. ]?confirmation` (to search with any case). Null for a pattern that is not one plain name of two parts or more.
 */
export function nameForms(pattern: string): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_.-]{3,60}$/.test(pattern)) return null;
  const parts = pattern.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[\s_.-]+/).filter(Boolean).map((w) => w.toLowerCase());
  return parts.length >= 2 ? parts.join("[-_. ]?") : null;
}
