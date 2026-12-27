/**
 * WHAT A PERSON SEES OF /safety, AS PLAIN DATA (docs/code-safety.md): the page of a project, one finding, and what was read. The app's screens
 * (experience/bots/screens/code/safety.ts) draw it and the terminal prints it (linesOf), so both say the same thing in the same words (words.ts).
 *
 * What leaves here is what a person may read and no more: no fingerprint, no model's name, no amount of money, no job's own reason.
 *
 * Two things here are not drawing. `parsePicks` and `picked` read which findings a yes is for. `reconcile` puts right a check whose job is over or
 * never came: a run is moved by its own job, so when the job dies before it says so, nobody else would.
 */
import type { CodeJob } from "../jobs/types.js";
import { allClosed, toLookAgain, untake, waitsForLook, withAdded } from "./branch.js";
import { minutesWords, shareWords } from "./estimate.js";
import { cellOf, countsOf, FILE_CLASSES, gapsOf, openCells, reopen } from "./ledger.js";
import { CLASSES, SEVERITY_WORDS } from "./classes.js";
import type { SafetyStore } from "./store.js";
import {
  CLASS_IDS, LIVE_STATUSES, WHOLE_CLASSES,
  type ClassId, type Estimate, type FindingStatus, type Gap, type GapCode, type NaCode, type RunStatus, type SafetyFile, type SafetyFinding, type SafetyRun, type Severity, type Stage, type UnreadCode, type WholeClass,
} from "./types.js";
import * as W from "./words.js";

export type ShownStatus = FindingStatus | "merged" | "merged_changed";
export interface FindingRow {
  no: number; title: string; at: string; severity: Severity; severityWords: string; confidence: "Confirmed" | "Likely";
  status: ShownStatus; statusWords: string; who: "xode" | "person"; also: number;
  /** Still open, with a change on the branch that waits for the person's look (words.ts isChanged). */
  changed?: true;
}
export interface SafetyPage {
  project: { id: string; name: string; branch: string; isPublic: boolean };
  state: "new" | RunStatus;
  run?: { id: string; v: number; partial: boolean; when: number; jobId?: string; fixJobId?: string; prUrl?: string };
  estimate?: { files: number; minutes: string; share: string; covers?: string };
  steps?: Array<{ words: string; state: "done" | "now" | "next" }>;
  progress?: { read: number; of: number };
  headline: string;
  coverage: string;
  notes: string[];
  groups: Array<{ severity: Severity; words: string; rows: FindingRow[] }>;
  yours: FindingRow[];
  aside: FindingRow[];
  gaps: string[];
  /** Code that could not be read, each by name. */
  unread: Array<{ path: string; why: string }>;
  can: { start: boolean; stop: boolean; fix: boolean; carryOn: boolean; again: boolean; look?: true };
  /** On a page that would start a new check: the one before it. */
  older?: { run: string; when: number; open: number };
}
export interface FindingPage {
  row: FindingRow; how: string; trail: Array<{ at: string; note: string }>; impact: string; fix: string; sure: string; steps: string[];
  lines: Array<{ n: number; text: string; hit: boolean }> | null; linesWhy: string; closure: string;
  /** The same flaw at further places. */
  places: string[];
  can: { dismiss: boolean; undo: boolean; done: boolean };
}
export interface CoveragePage {
  summary: string[]; classes: Array<{ name: string; how: string; outcome: string }>; files: Array<{ path: string; outcome: string }>; page: number; pages: number;
}

/** A fix takes this many findings at most. */
export const FIX_MAX = 40;
export const COVER_PAGE = 100;
/** The one reason that is a mark and not words: the check was refused before it began, so it is left off the page. */
export const REFUSED = "refused";

const SEVERITIES: readonly Severity[] = ["now", "soon", "worth", "know"];
const TO_LOOK_AT: ReadonlySet<FindingStatus> = new Set<FindingStatus>(["open", "still_open", "fixing"]);
const ASIDE: ReadonlySet<FindingStatus> = new Set<FindingStatus>(["refuted", "dismissed"]);
const STILL: ReadonlySet<FindingStatus> = new Set<FindingStatus>(["open", "still_open"]);
export const isLive = (s: RunStatus): boolean => LIVE_STATUSES.includes(s);

// ----------------------------------------------------------------- picks

/** "1 2 5-7" as numbers, each once, in order. Null when a word is not a number or a range, or is not within 1 to max. */
export function parsePicks(text: string, max: number): number[] | null {
  const words = text.replace(/\s*[-\u2013]\s*/g, "-").split(/[\s,;&]+|\band\b/i).filter(Boolean);
  if (!words.length || words.length > 400) return null;
  const out = new Set<number>();
  for (const w of words) {
    const m = /^#?(\d{1,4})(?:-#?(\d{1,4}))?$/.exec(w);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from < 1 || to < from || to > max) return null;
    for (let n = from; n <= to; n += 1) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** A finding that a fix by Xode can be asked for. */
export const fixable = (f: Pick<SafetyFinding, "who" | "status">): boolean => f.who === "xode" && STILL.has(f.status);

export type Picked = { ok: number[] } | { code: "no_picks" | "nothing_for_xode" | "too_many"; message: string };

/**
 * Which findings a yes is for: the words a person typed (numbers, ranges, "now", "soon", "all"), a list of numbers, or the ticks of a screen. A number that
 * is not in the list is said, never passed over; one that is the person's own or closed already is left out of the fix.
 */
export function picked(picks: unknown, findings: readonly SafetyFinding[]): Picked {
  const max = findings.reduce((n, f) => Math.max(n, f.no), 0);
  const none = { code: "no_picks", message: W.SAYS.no_picks } as const;
  let nos: number[] | null = null;
  if (typeof picks === "string") {
    const marked = new Set<number>();
    const rest = picks.replace(/\b(now|soon|all)\b/gi, (w) => {
      const s = w.toLowerCase();
      for (const f of findings) if (fixable(f) && (s === "all" || f.severity === s)) marked.add(f.no);
      return " ";
    });
    if (rest === picks) {
      nos = parsePicks(picks, max);
      const over = nos ? undefined : picks.match(/\d+/g)?.find((n) => Number(n) > max || Number(n) < 1);
      if (over) return { code: "no_picks", message: W.noFinding(over.slice(0, 8)) };
    } else {
      const more = /[^\s,;&]/.test(rest) ? parsePicks(rest, max) : [];
      nos = more && [...marked, ...more];
    }
  } else if (Array.isArray(picks)) {
    nos = picks.every((n) => Number.isInteger(n)) ? (picks as number[]) : null;
  } else if (picks && typeof picks === "object") {
    nos = Object.entries(picks).filter(([, on]) => on === true).map(([no]) => (/^\d{1,4}$/.test(no) ? Number(no) : NaN));
  }
  if (!nos?.length) return none;
  const byNo = new Map(findings.map((f) => [f.no, f]));
  const missing = nos.find((n) => !byNo.has(n));
  if (missing !== undefined) return { code: "no_picks", message: Number.isNaN(missing) ? W.SAYS.no_picks : W.noFinding(String(missing).slice(0, 8)) };
  const rows = [...new Set(nos)].sort((a, b) => a - b).map((n) => byNo.get(n)!);
  const ok = rows.filter(fixable).map((f) => f.no);
  if (!ok.length) {
    return rows.some((f) => f.who === "person") ? { code: "nothing_for_xode", message: W.SAYS.nothing_for_xode } : { code: "no_picks", message: W.SAYS.nothing_open };
  }
  return ok.length > FIX_MAX ? { code: "too_many", message: W.tooMany(FIX_MAX) } : { ok };
}

/** What "Fix now and Fix soon" ticks: the worst that Xode can do and has not changed yet, as many as one fix takes. */
export function worst(rows: ReadonlyArray<Pick<FindingRow, "no" | "who" | "status" | "severity" | "changed">>): number[] {
  const of = (s: Severity): number[] => rows.filter((r) => r.severity === s && r.who === "xode" && (r.status === "open" || (r.status === "still_open" && !r.changed))).map((r) => r.no);
  return [...of("now"), ...of("soon")].slice(0, FIX_MAX);
}

// ------------------------------------------------------------- reconcile

const OVER: ReadonlySet<string> = new Set(["done", "failed", "cancelled"]);
/** A job that has not come in this long will not. */
export const NEVER_MS = 10 * 60_000;

/**
 * A live run whose job is over, or never came, is put right: a check is `stopped` with the job's reason, a fix is `checked` and what it did not get to is
 * still open. A run that is not live has nothing "being fixed": what says so was written by a job as it was stopped, and is still open too. Any other run comes back as it is. A job that ends well moves its run first and ends after, so a run read just before that is read again and
 * not touched.
 */
export async function reconcile(
  x: { store: SafetyStore; job(id: string): Promise<CodeJob | null>; cancel(id: string): Promise<unknown>; now: number }, run: SafetyRun,
): Promise<SafetyRun> {
  if (!isLive(run.status)) return run.cursor.fix ? leftOver(x.store, run) : run;
  const fix = run.status === "fixing";
  const jobId = fix ? run.fixJobId : run.auditJobId;
  const job = jobId ? await x.job(jobId) : null;
  let reason: string;
  if (job && OVER.has(job.state)) {
    reason = job.reason || (job.state === "cancelled" ? "You stopped this job." : "It ended early.");
  } else if (job && job.state === "queued" && !job.agent && x.now - job.createdAt > NEVER_MS) {
    // Made and never handed over: nobody will take it up, so it is ended before the run is.
    await x.cancel(job.id);
    reason = W.NEVER_STARTED;
  } else if (!job && x.now - run.updatedAt > NEVER_MS) {
    reason = W.NEVER_STARTED;
  } else return run;

  const fresh = await x.store.run(run.id);
  if (!fresh || fresh.status !== run.status || fresh.version !== run.version || (fix ? fresh.fixJobId : fresh.auditJobId) !== jobId) return fresh ?? run;
  return endRun(x.store, run, reason, job?.state === "cancelled" && reason !== W.NEVER_STARTED);
}

/** The version first: a fix that starts in this moment was for the list as it was, and its picks are its own. */
async function leftOver(store: SafetyStore, run: SafetyRun): Promise<SafetyRun> {
  const left = (await store.findings(run.id)).filter((f) => f.status === "fixing");
  if (!left.length) return run;
  const now = await store.patchRun(run.id, { version: run.version + 1 }, { if: [run.status], version: run.version });
  if (!now) return (await store.run(run.id)) ?? run;
  for (const f of left) await store.patchFinding(run.id, f.no, { status: "still_open", why: f.why || W.fixEnded(false) }, { if: ["fixing"] });
  return now;
}

/** Ends a live run from outside its job. What a fix did not get to is still open, and says so; one whose job never took a step gives its picks back. */
export async function endRun(store: SafetyStore, run: SafetyRun, reason: string, byPerson: boolean): Promise<SafetyRun> {
  const fix = run.status === "fixing";
  // As it is now: Stop has noted on it what GitHub said about the pull request, after the caller read it.
  const now = fix ? ((await store.run(run.id)) ?? run) : run;
  if (now.status !== run.status || now.version !== run.version) return now;
  run = now;
  let { cursor } = run;
  if (fix && cursor.was) cursor = await untake(store, run);
  else if (fix) {
    const all = await store.findings(run.id);
    cursor = withAdded(run, all);
    for (const f of all) {
      if (f.status === "fixing") await store.patchFinding(run.id, f.no, { status: "still_open", why: W.fixEnded(byPerson) }, { if: ["fixing"] });
    }
  }
  const next = await store.patchRun(
    run.id, fix ? { status: "checked", cursor, version: run.version + 1 } : { status: "stopped", reason, version: run.version + 1 }, { if: [run.status], version: run.version },
  );
  return next ?? (await store.run(run.id)) ?? run;
}

// ------------------------------------------------------------- the ledger

/** What the rows say, worked out once and then kept for a while by the routes: a big project has thousands of them. */
export interface Readout {
  read: W.Read;
  gaps: Gap[];
  /** Files by what became of each class. */
  classes: Partial<Record<ClassId, { looked: number; na: number; gap: number; open: number }>>;
  /** "Read the rest" has something to read. */
  rest: boolean;
}

/** Null when the rows are not there: not made yet, or gone after their 30 days. */
export function readoutOf(run: SafetyRun, files: readonly SafetyFile[]): Readout | null {
  if (!files.length) return null;
  const c = countsOf(run, files, []);
  let closely = 0;
  const classes: Readout["classes"] = {};
  for (const cls of FILE_CLASSES) classes[cls] = { looked: 0, na: 0, gap: 0, open: 0 };
  for (const f of files) {
    for (const cls of FILE_CLASSES) classes[cls]![cellOf(f, cls).state] += 1;
    if (isClose(f) && countsOf(run, [f], []).read) closely += 1;
  }
  return {
    read: { files: c.files, read: c.read, rulesOnly: c.rulesOnly, unread: c.unread, notReached: c.notReached, closely, once: c.read - closely },
    gaps: gapsOf(run, files), classes, rest: openCells(files) > 0 || reopen(structuredClone(files) as SafetyFile[]) > 0,
  };
}

/** Every lens that was owed was read in a call of its own. */
function isClose(f: SafetyFile): boolean {
  const owed = Object.values(f.lens).filter((m) => m && m.need > 0);
  return owed.length > 0 && owed.every((m) => m!.depth === "close");
}

/** The numbers kept on the run, for when its rows are gone. */
const keptRead = (run: SafetyRun): W.Read | null =>
  (run.counts ? { files: run.counts.files, read: run.counts.read, rulesOnly: run.counts.rulesOnly, unread: run.counts.unread, notReached: run.counts.notReached } : null);

const UNREAD: ReadonlySet<GapCode> = new Set<GapCode>([
  "secret_file", "secret_unmasked", "too_big", "vendored", "generated", "binary", "submodule", "lfs", "link", "missing", "lockfile", "weak_answer", "held_lines", "prompt_withheld",
]);
/** Files named on the page for what could not be settled in them. The rest are a number, and the list of files has them all. */
const UNSURE_MAX = 12;

/** The gaps as the page has them: code that could not be read by name, and the rest as sentences, what no reading can see at the end. */
export function gapsShown(gaps: readonly Gap[]): { gaps: string[]; unread: Array<{ path: string; why: string }> } {
  const unread = gaps.filter((g) => g.what && UNREAD.has(g.code)).map((g) => ({ path: g.what, why: W.fileGapWords(g.code) }));
  const unsure = new Map<string, string[]>();
  for (const g of gaps) {
    if (g.code !== "unsure" || !g.what) continue;
    const at = g.what.lastIndexOf(": ");
    const path = at > 0 ? g.what.slice(0, at) : g.what;
    unsure.set(path, [...(unsure.get(path) ?? []), ...(at > 0 ? [g.what.slice(at + 2)] : [])]);
  }
  const rest = gaps.filter((g) => !(g.what && (UNREAD.has(g.code) || g.code === "unsure")));
  const always = rest.filter((g) => g.code.startsWith("always_"));
  const places = [...unsure];
  return {
    unread,
    gaps: [
      ...rest.filter((g) => !g.code.startsWith("always_")).map(W.gapWords),
      ...places.slice(0, UNSURE_MAX).map(([path, classes]) => W.unsureWords(path, classes)),
      ...(places.length > UNSURE_MAX ? [W.andMore(places.length - UNSURE_MAX)] : []),
      ...always.map(W.gapWords),
    ],
  };
}

// -------------------------------------------------------------- the page

export type Merged = (f: SafetyFinding) => "merged" | "merged_changed" | null;
const place = (path: string, line: number): string => (path ? (line > 0 ? `${path}:${line}` : path) : "");

export function rowOf(f: SafetyFinding, merged: Merged = () => null): FindingRow {
  const status: ShownStatus = (f.status === "closed" && merged(f)) || f.status;
  return {
    no: f.no, title: f.title, at: place(f.path, f.line), severity: f.severity, severityWords: SEVERITY_WORDS[f.severity], confidence: W.CONFIDENCE[f.confidence],
    status, statusWords: W.statusWords(f, status), who: f.who, also: f.also.length, ...(W.isChanged(f) ? { changed: true as const } : {}),
  };
}

const STEP_OF: Record<Stage, number> = { list: 0, sweep: 0, history: 0, deps: 0, threat: 1, hunt: 2, chain: 2, refute: 3, settle: 4 };

/** What the preview says of a check that has not begun. `leftPaise`: what is left of the month, when it is known. */
export function estimateWords(e: Estimate, o: { plan: { id: string; paid: boolean } | null; mayPaise: number }): NonNullable<SafetyPage["estimate"]> {
  const covers = e.paise > 0 && o.mayPaise < e.paise ? Math.max(5, Math.floor((o.mayPaise / e.paise) * 20) * 5) : null;
  return { files: e.files, minutes: minutesWords(e.minutes), share: shareWords(e.paise, o.plan), ...(covers !== null ? { covers: W.coversWords(covers) } : {}) };
}

export interface PageIn {
  project: SafetyPage["project"];
  /** Null: nothing was checked yet, or the person is about to check again. */
  run: SafetyRun | null;
  findings: readonly SafetyFinding[];
  readout: Readout | null;
  /** For a page with no run. */
  estimate?: SafetyPage["estimate"];
  /** There is something to read in the project. */
  readable?: boolean;
  merged?: Merged;
  prUrl?: string;
  /** The pull request of the last fix, when GitHub said how it is. */
  pull?: { draft: boolean; open: boolean };
  /** The branch of the last fix, when it is there and has no pull request. */
  alone?: string;
  older?: SafetyPage["older"];
}

/** GitHub would not make the pull request a draft: said whatever else is going on, until it is one, or is no longer open. */
const dontMerge = (i: PageIn): string[] => (i.run?.cursor.fix?.stuck && (!i.pull || (i.pull.open && !i.pull.draft)) ? [W.DONT_MERGE] : []);

const empty = (): Pick<SafetyPage, "groups" | "yours" | "aside" | "gaps" | "unread" | "notes"> => ({ groups: [], yours: [], aside: [], gaps: [], unread: [], notes: [] });

/** The page of a project's latest check, or of the one that would be made. */
export function pageOf(i: PageIn): SafetyPage {
  const { project, run } = i;
  if (!run) {
    const readable = i.readable !== false;
    return {
      project, state: "new", ...(i.estimate ? { estimate: i.estimate } : {}),
      headline: readable && i.estimate ? W.beforeWords(project.name, i.estimate) : W.NO_CODE, coverage: W.CANT_SEE, ...empty(),
      notes: i.estimate?.covers ? [i.estimate.covers] : [],
      can: { start: readable, stop: false, fix: false, carryOn: false, again: false }, ...(i.older ? { older: i.older } : {}),
    };
  }
  const base = {
    project, state: run.status,
    run: {
      id: run.id, v: run.version, partial: run.partial, when: run.endedAt ?? run.createdAt,
      ...(run.auditJobId ? { jobId: run.auditJobId } : {}), ...(run.fixJobId ? { fixJobId: run.fixJobId } : {}), ...(i.prUrl ? { prUrl: i.prUrl } : {}),
    },
  };
  const read = i.readout?.read ?? keptRead(run);

  if (run.status === "starting" || run.status === "auditing") {
    const at = run.status === "starting" ? 0 : STEP_OF[run.stage];
    return {
      ...base, headline: [W.WORKING, ...dontMerge(i)].join(" "), coverage: W.CANT_SEE, ...empty(),
      steps: W.STEPS.map((words, n) => ({ words, state: n < at ? "done" : n === at ? "now" : "next" })),
      ...(read ? { progress: { read: read.files - read.notReached, of: read.files } } : run.estimate ? { progress: { read: 0, of: run.estimate.files } } : {}),
      can: { start: false, stop: true, fix: false, carryOn: false, again: false },
    };
  }

  const rows = i.findings.map((f) => ({ f, row: rowOf(f, i.merged) }));
  const of = (test: (f: SafetyFinding) => boolean): FindingRow[] => rows.filter((x) => test(x.f)).map((x) => x.row);
  const main = of((f) => f.who === "xode" && !ASIDE.has(f.status));
  const gaps = i.readout?.gaps ?? run.gaps;
  const fixing = run.status === "fixing";
  const waiting = fixing ? 0 : i.findings.filter(waitsForLook).length;
  // With nothing that waits, another look is for a pull request that is a draft although all of its findings are closed.
  const look = !fixing && toLookAgain(run, i.findings).length > 0 && (waiting > 0 || (!!i.pull?.open && i.pull.draft));
  return {
    ...base,
    headline: headlineOf(run, project.name, i.findings, read), coverage: W.coverageWords(read), notes: [
      ...dontMerge(i), ...(i.alone && !fixing && allClosed(run, i.findings) ? [W.noPull(i.alone)] : []), ...(waiting ? [W.waitsWords(waiting)] : []), ...(run.cursor.fix?.shut && !fixing ? [W.SHUT[run.cursor.fix.shut]] : []),
      ...notesOf(run, i.findings, gaps, read, rows.map((x) => x.row)),
    ],
    groups: SEVERITIES.map((severity) => ({ severity, words: SEVERITY_WORDS[severity], rows: main.filter((r) => r.severity === severity) })).filter((g) => g.rows.length),
    yours: of((f) => f.who === "person" && !ASIDE.has(f.status)), aside: of((f) => ASIDE.has(f.status)), ...gapsShown(gaps),
    can: {
      start: false, stop: fixing, fix: !fixing && i.findings.some(fixable),
      carryOn: !fixing && canCarryOn(run, i.readout), again: !fixing, ...(look ? { look } : {}),
    },
  };
}

/** Whether there is anything left for "Read the rest" or "Carry on". A check that stopped before it had a commit begins its list again. */
export function canCarryOn(run: SafetyRun, readout: Readout | null): boolean {
  if (isLive(run.status)) return false;
  if (run.status === "stopped" && !run.sha) return true;
  // Stopped on its way: even with every file read there is judging and writing up to do.
  return !!readout && (run.status === "stopped" || readout.rest);
}

const isEmpty = (run: SafetyRun, read: W.Read | null): boolean => (read ? !read.files : run.estimate?.chars === 0);

function headlineOf(run: SafetyRun, name: string, findings: readonly SafetyFinding[], read: W.Read | null): string {
  const open = findings.filter((f) => TO_LOOK_AT.has(f.status)).length;
  if (run.status === "fixing") return W.FIXING;
  if (run.status === "checked") {
    const mine = findings.filter((f) => f.who === "xode");
    const n = (s: FindingStatus): number => mine.filter((f) => f.status === s).length;
    const sure = mine.filter((f) => f.status === "closed" && W.isProven(f)).length;
    const changed = mine.filter(W.isChanged).length;
    return W.checkedWords({ closed: sure, looks: n("closed") - sure, changed, open: n("still_open") - changed, left: n("open") });
  }
  if (run.status === "stopped") return W.stoppedWords(run.reason, name, { some: open > 0 || (read?.read ?? 0) > 0 });
  if (!open && isEmpty(run, read)) return W.NO_CODE;
  return W.foundWords(open);
}

function notesOf(run: SafetyRun, findings: readonly SafetyFinding[], gaps: readonly Gap[], read: W.Read | null, rows: readonly FindingRow[]): string[] {
  const out: string[] = [];
  const open = findings.filter((f) => TO_LOOK_AT.has(f.status)).length;
  if (run.status === "stopped" && (open || read?.read)) out.push(W.foundWords(open));
  const aside = findings.filter((f) => ASIDE.has(f.status) && (f.severity === "now" || f.severity === "soon")).length;
  if (aside) out.push(W.setAsideWords(aside));
  if (gaps.some((g) => g.code === "findings_cap")) out.push(W.CAPPED);
  const out_ = (code: GapCode): number => gaps.filter((g) => g.code === code).reduce((n, g) => n + g.n, 0);
  if (run.status !== "stopped" && read && out_("not_reached")) out.push(W.moneyOut(read.read, read.files));
  if (out_("model_down")) out.push(W.modelsDown(out_("model_down")));
  if (rows.some((r) => r.status === "merged_changed")) out.push(W.MERGED_CHANGED_NOTE);
  if (run.status === "checked" || run.status === "fixing") { if (run.reason) out.push(run.reason); }
  return out;
}

// ------------------------------------------------------------- a finding

export function findingOf(run: SafetyRun, f: SafetyFinding, shown: { lines: FindingPage["lines"]; why: string }, merged?: Merged): FindingPage {
  const free = !isLive(run.status);
  const closure = f.closure
    ? `${f.closure.state === "closed" ? (f.closure.how === "rule" ? "A rule looked again and it is gone." : "Another model read it again on the branch and couldn't get back in.") : W.isChanged(f) ? "Looked at again on the branch." : "Looked at again on the branch, and it is not closed."}${f.closure.why ? ` ${f.closure.why}` : ""}`
    : "";
  return {
    row: rowOf(f, merged), how: f.how, impact: f.impact, fix: f.fix, sure: W.sureWords(f), steps: f.steps, trail: f.trail.map((t) => ({ at: place(t.path, t.line), note: t.note })),
    lines: shown.lines, linesWhy: shown.lines ? "" : shown.why, closure, places: f.also,
    can: {
      dismiss: free && STILL.has(f.status), undo: free && (ASIDE.has(f.status) || f.status === "yours_done"), done: free && f.who === "person" && STILL.has(f.status),
    },
  };
}

// --------------------------------------------------------- what was read

const files = (n: number): string => W.many(n, "file");

function classOutcome(c: { looked: number; na: number; gap: number; open: number }, na: string): string {
  if (!c.looked && !c.gap && !c.open) return `Does not apply: ${na}.`;
  const missed = c.gap + c.open;
  return [c.looked ? `Looked for in ${files(c.looked)}.` : "Not looked for anywhere.", ...(missed ? [`Not settled in ${files(missed)}.`] : [])].join(" ");
}

/** Whole-project classes: what the run says of each. */
function wholeOutcome(run: SafetyRun, cls: WholeClass): string {
  const m = run.whole[cls];
  if (!m || m.state === "open") return "Not looked at.";
  if (m.state === "na") return `Does not apply: ${W.NA_WORDS[(m.why as NaCode) in W.NA_WORDS ? (m.why as NaCode) : "kind"]}.`;
  const of = m.of ? ` ${(m.n ?? 0).toLocaleString("en-US")} of ${W.many(m.of, "path")} read in one view.` : "";
  return m.state === "looked" ? `Looked at.${of}` : `Not all of it was looked at.${of}`;
}

/** What became of one file, in words. */
export function fileOutcome(run: SafetyRun, f: SafetyFile): string {
  const by = new Map<GapCode, ClassId[]>();
  let open = false;
  for (const c of FILE_CLASSES) {
    const cell = cellOf(f, c);
    if (cell.state === "gap") by.set(cell.why as GapCode, [...(by.get(cell.why as GapCode) ?? []), c]);
    if (cell.state === "open") open = true;
  }
  if (f.unread && by.has(f.unread)) return `Not read: ${W.UNREAD_WORDS[f.unread as UnreadCode]}.`;
  const unsure = by.get("unsure") ?? [];
  const others = [...by.keys()].filter((c) => c !== "unsure");
  const c = countsOf(run, [f], []);
  const first = c.read ? (isClose(f) ? "Read closely." : "Read once.") : c.rulesOnly ? "Checked by rules, not read." : others.length ? `Not all of it was read: ${W.listed(others.map(W.fileGapWords))}.` : "";
  return [first, ...(unsure.length ? [`I could not tell about ${unsure.map((x) => `"${CLASSES[x].name}"`).join(", ")}.`] : []), ...(open ? ["I did not get to all of it."] : [])].filter(Boolean).join(" ");
}

export function coverageOf(run: SafetyRun, readout: Readout | null, x: { files: readonly SafetyFile[]; total: number; page: number }): CoveragePage {
  const read = readout?.read ?? keptRead(run);
  const kept = !!readout;
  return {
    summary: [W.coverageWords(read), ...(kept || !run.sha ? [] : ["The list of files is kept for 30 days, and this check is older than that."])],
    classes: CLASS_IDS.map((cls) => {
      const c = CLASSES[cls];
      const whole = (WHOLE_CLASSES as readonly string[]).includes(cls);
      const tally = readout?.classes[cls];
      return { name: c.name, how: W.METHOD_WORDS[c.method], outcome: whole ? wholeOutcome(run, cls as WholeClass) : tally ? classOutcome(tally, naOf(cls)) : "The numbers are not kept any more." };
    }),
    files: x.files.map((f) => ({ path: f.path, outcome: fileOutcome(run, f) })), page: x.page, pages: Math.max(1, Math.ceil(x.total / COVER_PAGE)),
  };
}

/** Why a class has no file to look at in a project. */
const naOf = (cls: ClassId): string => {
  const why = CLASSES[cls].na("source", { web: "no", html: "no", db: "no", sql: "no", llm: "no", xml: "no", money: "no", client: "no", crypto: "no" }, "");
  return why && why !== "kind" ? W.NA_WORDS[why] : "there is no file of that kind";
};

// ---------------------------------------------------------- the terminal

const TITLE_MAX = 60;
const AT_MAX = 48;
/** The end of a long place is what tells it apart. */
const cutTo = (s: string, n: number, tail = false): string => (s.length <= n ? s : tail ? `…${s.slice(s.length - n + 1)}` : `${s.slice(0, n - 1)}…`);

/** Numbered rows with their columns in line, and what became of each under it. */
function tableOf(rows: readonly FindingRow[]): string[] {
  const titles = rows.map((r) => cutTo(r.title, TITLE_MAX));
  const ats = rows.map((r) => cutTo(r.at, AT_MAX, true));
  const w1 = Math.max(0, ...titles.map((t) => t.length));
  const w2 = Math.max(0, ...ats.map((a) => a.length));
  return rows.flatMap((r, i) => [
    `${String(r.no).padStart(4)}  ${titles[i]!.padEnd(w1)}  ${ats[i]!.padEnd(w2)}  ${r.status === "refuted" ? "" : r.confidence}`.trimEnd(), ...(r.statusWords ? [`      ${r.statusWords}`] : []),
  ]);
}

/** The page for a terminal: its lines, and what can be done next. The ids are what the terminal knows how to do. */
export function linesOf(p: SafetyPage): { lines: string[]; choices: Array<{ id: string; words: string }> } {
  const name = p.project.name;
  const later = { id: "later", words: "Later" };
  if (p.state === "new") {
    if (!p.can.start || !p.estimate) return { lines: [`${W.TITLE} of ${name}.`, p.headline], choices: [] };
    const e = p.estimate;
    const how = [e.minutes, e.share].filter(Boolean).join(", ");
    return {
      lines: [`${W.TITLE} of ${name} (${p.project.branch}, ${W.many(e.files, "file")}). ${how.charAt(0).toUpperCase()}${how.slice(1)}.`, W.PROMISE, ...p.notes, W.CANT_SEE],
      choices: [{ id: "start", words: "Yes, start the check" }, { id: "later", words: "Not now" }],
    };
  }
  if (p.steps) {
    const mark = { done: "[x]", now: "[>]", next: "[ ]" } as const;
    return {
      lines: [`${W.TITLE} of ${name}.`, p.headline, ...p.steps.map((s) => `  ${mark[s.state]} ${s.words}`), ...(p.progress ? [`  ${W.progressWords(p.progress.read, p.progress.of)}`] : [])],
      choices: [{ id: "stop", words: "Stop the check" }, { id: "later", words: "Leave it going" }],
    };
  }
  const block = (words: string, list: string[]): string[] => (list.length ? ["", words.toUpperCase(), ...list] : []);
  const unread = p.unread.map((u) => `${u.path} (${u.why})`);
  const lines = [
    p.headline, ...p.notes, p.coverage,
    ...p.groups.flatMap((g) => block(g.words, tableOf(g.rows))),
    ...block("Yours to do", tableOf(p.yours)),
    ...block("Not covered", [
      ...(unread.length > 3 ? ["      Code I could not read:", ...unread.map((u) => `        ${u}`)] : unread.length ? [`      Code I could not read: ${unread.join(", ")}.`] : []),
      ...p.gaps.map((g) => `      ${g}`),
    ]),
    ...block("Looked at and set aside", tableOf(p.aside)),
    ...block(W.OUTSIDE, [`      ${W.OUTSIDE_NOTE}`, ...W.OUTSIDE_LIST.map((x) => `      - ${x.what}. ${x.how}`)]),
    ...(p.project.isPublic && p.can.fix ? ["", W.PUBLIC_WARNING] : []),
  ];
  const best = worst(p.groups.flatMap((g) => g.rows));
  const marked = p.groups.filter((g) => g.severity === "now" || g.severity === "soon").flatMap((g) => g.rows).filter((r) => r.status === "open" || (r.status === "still_open" && !r.changed)).length;
  const seen = p.groups.length + p.yours.length + p.aside.length > 0;
  return {
    lines,
    choices: [
      ...(p.can.stop ? [{ id: "stop", words: "Stop the fix" }] : []),
      ...(p.can.look ? [{ id: "fix:look", words: W.LOOK_AGAIN }] : []),
      ...(p.can.fix && best.length ? [{ id: `fix:${best.join(" ")}`, words: marked > best.length ? `Fix the worst ${best.length}` : best.length === 1 ? "Fix the one marked fix now or fix soon" : `Fix the ${best.length} marked fix now and fix soon` }] : []),
      ...(p.can.fix ? [{ id: "choose", words: "Choose which to fix" }] : []),
      ...(seen ? [{ id: "look", words: "Look at one" }] : []),
      ...(p.can.carryOn ? [{ id: "carry-on", words: p.state === "stopped" ? "Carry on" : "Read the rest" }] : []),
      { id: "cover", words: "See what was read" },
      ...(p.can.again ? [{ id: "again", words: "Check again" }] : []),
      later,
    ],
  };
}

export function findingLines(p: FindingPage): string[] {
  const r = p.row;
  const block = (words: string, list: string[]): string[] => (list.some(Boolean) ? ["", words.toUpperCase(), ...list.filter(Boolean)] : []);
  return [
    `${r.no}  ${r.title}`, `${r.status === "refuted" ? "" : `${r.severityWords}. ${r.confidence}. `}${r.statusWords}`.trim(),
    ...block("Where", [r.at, ...(p.lines ? p.lines.map((l) => `${l.hit ? ">" : " "} ${String(l.n).padStart(5)}  ${l.text}`) : [p.linesWhy]), ...(p.places.length ? [W.alsoWords(p.places.length), ...p.places.map((x) => `  ${x}`)] : [])]),
    ...block("How someone gets in", [p.how, ...p.trail.map((t) => `  ${t.at}  ${t.note}`)]),
    ...block("What they would get", [p.impact]),
    ...(p.steps.length ? block("What to do", p.steps.map((s, i) => `  ${i + 1}. ${s}`)) : block("What I'd change", [p.fix])),
    ...block("How sure I am", [p.sure]),
    ...block("After the fix", [p.closure]),
  ];
}

export function coverageLines(p: CoveragePage): string[] {
  const w = Math.max(0, ...p.classes.map((c) => c.name.length));
  return [
    ...p.summary, "", "WHAT I LOOKED FOR", ...(p.page === 1 ? p.classes.map((c) => `  ${c.name.padEnd(w)}  ${c.outcome}`) : ["  On the first page."]),
    ...(p.files.length ? ["", `FILES (page ${p.page} of ${p.pages})`, ...p.files.map((f) => `  ${f.path}  ${f.outcome}`)] : []),
    ...(p.page < p.pages ? ["", `More: /safety cover ${p.page + 1}`] : []),
  ];
}
