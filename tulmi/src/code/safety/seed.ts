/**
 * HOW A JOB OF /safety STARTS (docs/code-safety.md): the state a check's job, or a fix's, is made with.
 *
 * The state is written with the job, before anyone can take it up (jobs/router.ts createJob `agentState`), and says "safety" as its phase. A server that does not know
 * that phase fails the job; it can never take a check for ordinary work on the default branch.
 *
 * `seedFor` is the one door from a run to a job. The run must be this person's, of this project, at the version they were looking at, and waiting for a job of
 * the kind it is about to get: live, and with no job yet. `linked` writes the job into the run, and only then is the job handed over.
 */
import { ConnectorError } from "../../connectors/state.js";
import { initialState, type AgentState, type Phase } from "../agent/types.js";
import { noted } from "./hold.js";
import type { RunPatch, SafetyStore } from "./store.js";
import { SAFETY_PHASE, type SafetyRun, type SafetyState } from "./types.js";
import { AUDIT_TASK, FIX_TASK } from "./words.js";

export { AUDIT_TASK, FIX_TASK } from "./words.js";

declare module "./types.js" {
  interface SafetyCursor {
    /** A check that is taken up again by a new job ("Read the rest", "Carry on"): what was given up is opened once more, before anything else. */
    rest?: boolean;
  }
}

/** The run is not waiting for a job, or not for this one: it changed, or it has its job already. */
export class SafetyNotWaiting extends Error {
  constructor(message = "This check has moved on. Open it again to see where it is.") {
    super(message);
    this.name = "SafetyNotWaiting";
  }
}

function seeded(task: string, now: number, safety: SafetyState): AgentState {
  // `enqueue` gives a state that is there no defaults, so what it would have asked the project for is said here.
  return { ...initialState(task, now), phase: SAFETY_PHASE as unknown as Phase, mode: "freeform", safety };
}

/** A check's: it reads, and nothing it could ask for (a pull request marked ready among them) is open to it. */
export function auditState(runId: string, now: number): AgentState {
  return { ...seeded(AUDIT_TASK, now, { v: 1, kind: "audit", runId }), readyDenied: true };
}

/** A fix's. The findings go in as numbers only: a job's state is copied into places their words may not be. */
export function fixState(o: { runId: string; picks: number[]; now: number }): AgentState {
  return seeded(FIX_TASK, o.now, { v: 1, kind: "fix", step: "setup", runId: o.runId, picks: [...o.picks].sort((a, b) => a - b), round: 0 });
}

/** Called by POST /v1/code/jobs when the body has `safetyRun`. */
export async function seedFor(o: { store: SafetyStore; userId: string; projectId: string; branch: string; runId: string; v: number; now: number }):
  Promise<{ readOnly: boolean; state: AgentState; task: string; linked(jobId: string): Promise<void> }> {
  const { store } = o;
  const run = await store.run(o.runId);
  if (!run || run.userId !== o.userId || run.projectId !== o.projectId) throw new ConnectorError("not_found", "I can't find that check.");
  if (run.version !== o.v) throw new SafetyNotWaiting();
  const audit = run.status === "starting" || run.status === "auditing";
  if (!audit && run.status !== "fixing") throw new SafetyNotWaiting();
  if (audit ? run.auditJobId : run.fixJobId) throw new SafetyNotWaiting("This check has its job already.");
  if (o.branch !== (audit ? run.branch : run.fixBranch)) throw new ConnectorError("bad_request", "That isn't the branch this check is for.");

  const all = audit ? [] : await store.findings(run.id);
  const picks = all.filter((f) => f.status === "fixing").map((f) => f.no);
  if (!audit && !picks.length) throw new SafetyNotWaiting("Nothing is picked to be fixed.");

  const linked = async (jobId: string): Promise<void> => {
    // Looked at once more: two starts of the same run, side by side, are both past the check above.
    const now = await store.run(run.id);
    const taken = !now || (audit ? now.auditJobId : now.fixJobId) !== null;
    const patch: RunPatch = audit ? { auditJobId: jobId, status: "auditing", ...restOf(run) } : { fixJobId: jobId, cursor: noted(run, all, picks, o.branch) };
    if (taken || !(await store.patchRun(run.id, patch, { if: audit ? ["starting", "auditing"] : ["fixing"], version: run.version }))) throw new SafetyNotWaiting();
  };
  return audit
    ? { readOnly: true, state: auditState(run.id, o.now), task: AUDIT_TASK, linked }
    : { readOnly: false, state: fixState({ runId: run.id, picks, now: o.now }), task: FIX_TASK, linked };
}

/** A run that has read something is going on, not starting. */
const restOf = (run: SafetyRun): RunPatch => (run.sha ? { cursor: { ...run.cursor, rest: true } } : {});
