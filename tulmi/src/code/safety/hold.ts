/**
 * WHEN THE PULL REQUEST OF A FIX MAY SAY "READY" (docs/code-safety.md): only while every finding that was ever picked on its branch is closed at the very commit that is
 * its head, and the project's checks ran green on that commit. In every other moment it is a draft, or GitHub refused to make it one and the person is told not to merge it.
 * Which branch is one of those, and what it answers for, is in branch.ts.
 *
 *   draftAgain(r)              for the fix itself: the pull request is a draft from here on. Asked when a fix starts, before each push, and whenever something turns out not to hold
 *   beforePush(r)              called by agent/run.ts before every commit of every job. On the branch of a fix, the draft comes first, then what was closed waits for a new look, for the
 *                              code under it is about to change. Whatever ends the job after this (Stop, the money, a crash) leaves a draft, and nothing closed that nobody looked at again
 *   stopping(r)                before any job stops, for the person or for good: a draft, unless this very job saw everything hold. None but a fix marks it ready
 *   leaveDraft, givenUp        the same from outside a job: Stop and an undo; a pull request that was closed, or a branch that is gone
 *
 * THE ORDER IS THE POINT: the draft, then the list, then the push. A server that dies between any two of them has said too little and never too much.
 *
 * A branch that holds no fix costs one read of the list of checks, once in a run. Nothing here needs code/agent when it is loaded: agent/run.ts imports it.
 */
import { ConnectorError } from "../../connectors/state.js";
import type { AgentDeps } from "../agent/deps.js";
import type { Run } from "../agent/run.js";
import { stateOf, type AgentState } from "../agent/types.js";
import type { PullInfo } from "../github.js";
import type { CodeJob } from "../jobs/types.js";
import { gateFree } from "../policy.js";
import { gateBase, repoRef, type ProjectDeps } from "../projects.js";
import type { CodeProject } from "../store.js";
import { cameThere, onBranch, runOn } from "./branch.js";
import { safetyStore, type SafetyStore } from "./store.js";
import { LIVE_STATUSES, type SafetyFinding, type SafetyRun, type SafetyState } from "./types.js";
import { MOVED_ON, ONLY_THERE } from "./words.js";

declare module "./types.js" {
  interface SafetyState {
    /** Closed before this job wrote to the branch, and waiting for the re-check: nobody is sent to work on them. */
    again?: number[];
    /** GitHub would not make the pull request a draft again: it stands there as ready while it is not. */
    stuck?: boolean;
    /** It was ready before this job, and this job made it a draft. */
    back?: boolean;
    /** The commit the checks started on, and the one they were green for: that one, or the commit of exactly what was staged on top of it. */
    green?: { on: string; sha?: string };
    /** How often the branch moved between the looks and the end, and all of it was done again. */
    moved?: number;
    /** The head at which everything held. Only with it does the pull request stay ready. */
    clean?: string;
    /** Nothing was left to fix, and there is something on the branch to look at: it is checked as it is, so that its pull request can be ready again. */
    whole?: boolean;
  }
}

/** Before the numbers of those that code could not prove closed, in the job's report. They wait for the person, and so does the pull request. */
export const LOOK_AT = "Changed, for you to look at";
/** So often may the branch move under a job before it leaves the pull request a draft. */
export const MOVES_MAX = 2;

export { noted } from "./branch.js";

const storeAt = (d: Pick<AgentDeps, "safety">): SafetyStore => d.safety ?? safetyStore();
const sorted = (list: Iterable<number>): number[] => [...new Set(list)].sort((a, b) => a - b);

/** Whether a job is the fixing of a check: the one that looks at what it closed, and may mark its pull request ready. */
export const holds = (s: Pick<AgentState, "safety"> | null | undefined): boolean => s?.safety?.kind === "fix";

const found = new WeakMap<Run, Promise<string | null>>();
/** For a job that is no fix: the check whose fix its branch holds, if it holds one. */
export async function fixUnder(r: Run): Promise<string | null> {
  if (r.state.safety || r.state.part) return null;
  let p = found.get(r);
  if (!p) {
    p = runOn(storeAt(r.deps), r.projectId, r.branch).then((x) => x?.id ?? null);
    found.set(r, p);
    p.catch(() => found.delete(r));
  }
  return p;
}

// ----------------------------------------------------------- the pull request

/** GitHub had no time, or could not be reached: asked again later, and nothing goes on until it answered. Everything else it says is a no. */
const LATER = new Set(["busy", "failed", "github_auth"]);

export interface Where { userId: string; project: CodeProject; branch: string }
interface Pulled { number: number; url: string; was: "draft" | "made" | "refused" }

/** Makes the open pull request of a branch a draft. null: there is none. */
async function draftNow(d: ProjectDeps, at: Where): Promise<Pulled | null> {
  const repo = repoRef(d, at.userId, at.project);
  const open = await d.github.findOpenPull(repo, at.branch);
  if (!open) return null;
  const pull = await d.github.getPull(repo, open.number);
  if (pull.state !== "open") return null;
  const made = (was: Pulled["was"]): Pulled => ({ number: open.number, url: open.url, was });
  if (pull.draft) return made("draft");
  try {
    await gateFree({
      ...gateBase(d, at.userId, at.project), attended: true, action: "pr.comment", branch: at.branch, ownBranch: true,
      summary: () => ({ pullRequest: open.number, updates: "back to draft" }), run: () => d.github.backToDraft(repo, pull),
    });
    return made("made");
  } catch (err) {
    if (!(err instanceof ConnectorError) || LATER.has(err.code)) throw err;
    return made("refused");
  }
}

/** Whether GitHub refused, on the run: the page says so in every state. A check that is reading writes its own cursor all the time, so it is left alone then. */
async function noteStuck(store: SafetyStore, runId: string, stuck: boolean): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    const run = await store.run(runId);
    const fix = run?.cursor.fix;
    if (!run || !fix || !!fix.stuck === stuck || run.status === "starting" || run.status === "auditing") return;
    const { stuck: _s, ...rest } = fix;
    if (await store.patchRun(run.id, { cursor: { ...run.cursor, fix: { ...rest, ...(stuck ? { stuck: true as const } : {}) } } }, { if: [run.status], version: run.version })) return;
  }
}

/** The pull request of a fix's branch is a draft from here on, or the page says not to merge it. */
export async function leaveDraft(d: ProjectDeps, store: SafetyStore, runId: string, at: Where): Promise<Pulled | null> {
  const got = await draftNow(d, at);
  await noteStuck(store, runId, got?.was === "refused");
  return got;
}

const whereOf = (r: Run): Where => ({ userId: r.userId, project: r.project, branch: r.branch });

export async function draftAgain(r: Run): Promise<void> {
  const s = r.state;
  const safety = s.safety!;
  safety.clean = undefined;
  const got = await leaveDraft(r.deps.projects, storeAt(r.deps), safety.runId, whereOf(r));
  safety.stuck = got?.was === "refused" ? true : undefined;
  if (!got) return;
  if (got.was === "made") safety.back = true;
  s.pr = { number: got.number, url: got.url, ready: got.was === "refused", existing: true };
}

/** Everything holds at the head, and the checks were green for it: the one moment the pull request may be ready. */
export async function allHolds(r: Run): Promise<void> {
  const safety = r.state.safety!;
  safety.clean = safety.recheckedSha;
  safety.stuck = undefined;
  await noteStuck(storeAt(r.deps), safety.runId, false);
}

/**
 * Before a job stops. True: this is an ordinary job that changed the branch of a fix, and what that fix closed waits for a new look (report.ts says so).
 * Nothing is asked of GitHub for a job on any other branch.
 */
export async function stopping(r: Run): Promise<boolean> {
  const s = r.state;
  if (holds(s)) {
    if (!s.safety!.clean) await draftAgain(r);
    return false;
  }
  const runId = s.commits.length ? await fixUnder(r) : null;
  if (!runId) return false;
  const got = await leaveDraft(r.deps.projects, storeAt(r.deps), runId, whereOf(r));
  if (got && s.pr) s.pr.ready = got.was === "refused";
  return true;
}

// ------------------------------------------------------------- before a push

/** Everyone who wrote anything on this branch in this job. */
export const allWriters = (s: AgentState): string[] => [...new Set([...(s.team?.parts ?? []).map((p) => p.helperModel), ...(s.safety?.writers ?? []), s.work.lastModel].filter((m): m is string => !!m))];

export async function beforePush(r: Run): Promise<void> {
  const { safety } = r.state;
  const mine = holds(r.state);
  const runId = mine ? safety!.runId : await fixUnder(r);
  if (!runId) return;
  const store = storeAt(r.deps);
  const draft = async (): Promise<void> => { if (mine) await draftAgain(r); else await leaveDraft(r.deps.projects, store, runId, whereOf(r)); };
  await draft();
  const run = await store.run(runId);
  if (!run) { await r.save(); return; }
  const fix = run.cursor.fix;
  const news = allWriters(r.state).filter((m) => !fix?.wrote?.includes(m));
  // A job at work on this run has the cursor for itself.
  const free = mine ? run.status === "fixing" : !LIVE_STATUSES.includes(run.status);
  if (free && fix?.branch === r.branch && news.length) await store.patchRun(run.id, { cursor: { ...run.cursor, fix: { ...fix, wrote: [...(fix.wrote ?? []), ...news] } } }, { if: [run.status], version: run.version });
  const closed = onBranch(run, r.branch, await store.findings(run.id)).filter((f) => f.status === "closed");
  if (mine) safety!.again = closed.length || safety!.again ? sorted([...(safety!.again ?? []), ...closed.map((f) => f.no)]) : undefined;
  await r.save();
  // In a fix, to findings that are still to be looked at: a job that ends turns each of those into one that is still open (view.ts). An ordinary job looks at none of them.
  await movedOn(store, closed, mine ? "fixing" : "still_open", r.now());
  // Somebody may have marked it ready while this was written down.
  await draft();
}

async function movedOn(store: SafetyStore, closed: readonly SafetyFinding[], status: "fixing" | "still_open", now: number): Promise<void> {
  for (const f of closed) {
    await store.patchFinding(f.runId, f.no, {
      status, why: MOVED_ON,
      closure: { state: "unsure", how: "rule", sha: f.closure?.sha ?? "", ...(f.closure?.path ? { path: f.closure.path } : {}), ...(f.closure?.line ? { line: f.closure.line } : {}), why: MOVED_ON, at: now },
    }, { if: ["closed"] });
  }
}

/** Whether the pull request may be ready as this job sees it: nothing open, all of it looked at, and green for the very commit that was looked at. */
export const mayBeReady = (safety: SafetyState): boolean => !!safety.recheckedSha && !safety.open?.length && !safety.unseen && safety.green?.sha === safety.recheckedSha;

// ------------------------------------------------------------- from outside

/** The same as beforePush, for a commit that no job's loop makes: an ordinary job that is taken back a few steps. */
export async function beforeCommit(d: ProjectDeps, store: SafetyStore, o: { userId: string; projectId: string; branch: string; now: number }): Promise<void> {
  const run = await runOn(store, o.projectId, o.branch);
  const project = run && (await d.store.getProject(o.userId, o.projectId));
  if (!run || !project) return;
  await leaveDraft(d, store, run.id, { userId: o.userId, project, branch: o.branch });
  await movedOn(store, onBranch(run, o.branch, await store.findings(run.id)).filter((f) => f.status === "closed"), "still_open", o.now);
}

/**
 * Stop, from the route that was asked for it, once the job is over: whoever marked the pull request ready while it worked, it is a draft. Not for a fix that had seen everything hold,
 * nor for one that never took a step. When GitHub can't be asked, the page says not to merge it.
 */
export async function leftByStop(d: ProjectDeps, store: SafetyStore, job: CodeJob): Promise<void> {
  const s = stateOf(job.checkpoint);
  if (!s || s.part || s.safety?.kind === "audit" || s.safety?.clean || (!s.safety && !s.commits.length && !s.commit)) return;
  const run = s.safety ? await store.run(s.safety.runId) : await runOn(store, job.projectId, job.branch);
  const project = run && !run.cursor.was ? await d.store.getProject(job.userId, job.projectId) : null;
  if (!run || !project) return;
  try { await leaveDraft(d, store, run.id, { userId: job.userId, project, branch: job.branch }); } catch (err) {
    if (!(err instanceof ConnectorError)) throw err;
    await noteStuck(store, run.id, true);
  }
}

/** Where the branch of a fix stands on GitHub. `none`: it is there, with no pull request. */
export interface Stands { is: "open" | "merged" | "closed" | "gone" | "none"; pull?: PullInfo }

/** Asked of GitHub, for a webhook can be lost. null: it did not say. */
export async function standsNow(d: ProjectDeps, at: Where): Promise<Stands | null> {
  const rec = await d.store.getBranch(at.project.id, at.branch);
  if (!rec) return null;
  const repo = repoRef(d, at.userId, at.project);
  const saw = async (is: "merged" | "closed" | "deleted"): Promise<void> => { if (rec.state !== is) await d.store.setBranchState(at.project.id, at.branch, is); };
  try {
    const last = rec.prNumber ? await d.github.getPull(repo, rec.prNumber) : null;
    if (last?.state === "open") return { is: "open", pull: last };
    if (last?.state === "merged" || (!last && rec.state === "merged")) { await saw("merged"); return { is: "merged", ...(last ? { pull: last } : {}) }; }
    // One that a person opened by hand, or after the first was closed.
    const other = await d.github.findOpenPull(repo, at.branch);
    if (other) {
      await d.store.setBranchPr(at.project.id, at.branch, other.number, other.url);
      return { is: "open", pull: await d.github.getPull(repo, other.number) };
    }
    if (last || rec.state === "closed") { await saw("closed"); return { is: "closed" }; }
    try { await d.github.branchHead(repo, at.branch); } catch (err) {
      if (!(err instanceof ConnectorError) || err.code !== "not_found") throw err;
      await saw("deleted");
      return { is: "gone" };
    }
    return { is: "none" };
  } catch (err) {
    if (err instanceof ConnectorError) return null;
    throw err;
  }
}

/**
 * The fix went away without going in: what it closed is open again, and what came with it is nowhere. The version first, so that a yes to the old list starts nothing;
 * the mark on the run last, so that a server that dies in the middle does the rest the next time.
 */
export async function givenUp(store: SafetyStore, run: SafetyRun, how: "closed" | "gone"): Promise<SafetyRun> {
  const { fix } = run.cursor;
  if (!fix || fix.shut || LIVE_STATUSES.includes(run.status)) return run;
  const now = await store.patchRun(run.id, { version: run.version + 1 }, { if: [run.status], version: run.version });
  if (!now) return (await store.run(run.id)) ?? run;
  const all = await store.findings(run.id);
  const came = cameThere(run, all);
  const done: ReadonlySet<SafetyFinding["status"]> = new Set(["closed", "still_open", "fixing", ...(came.size ? ["open" as const] : [])]);
  for (const f of onBranch(run, fix.branch, all).filter((x) => done.has(x.status))) {
    if (came.has(f.no)) await store.patchFinding(run.id, f.no, { status: "refuted", why: ONLY_THERE, closure: null }, { if: [f.status] });
    else if (f.status !== "open") await store.patchFinding(run.id, f.no, { status: "open", why: "", closure: null }, { if: [f.status] });
  }
  return (await store.patchRun(run.id, { cursor: { ...now.cursor, fix: { branch: fix.branch, picks: "", shut: how } } }, { if: [run.status], version: now.version })) ?? (await store.run(run.id)) ?? now;
}
