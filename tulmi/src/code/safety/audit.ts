/**
 * THE AUDIT JOB OF /safety (docs/code-safety.md): reads a project at one commit and keeps what it finds, with a ledger of what was looked at and what was not.
 *
 *   list      the commit's files, each with a row                                auditSweep.ts
 *   sweep     the rules over every one of them, and then the plan
 *   history   keys in older commits
 *   deps      packages with known holes
 *   threat    who can reach what: one question                                   auditHunt.ts
 *   hunt      the files, the most exposed first, by readers whose word is tested
 *   chain     the paths across files                                             auditChain.ts
 *   refute    another reader tries to prove each finding wrong                   auditJudge.ts
 *   settle    what is still open is named, and the check is ready
 *
 * ONE CALL DOES ONE BATCH of the stage the run is in, writes it, and returns; the loop calls again. All that lasts is in the run and its rows, so it makes no
 * difference who calls next, or whether the last one lived to return: the same commit with the same answers comes to the same ledger and findings.
 *
 * It ends. A stage goes on only by closing, giving up or paying for something, and when money, models or time are out it ends in a check that is ready and says
 * what it did not read. It never ends in "nothing found" for want of looking.
 *
 * It is a reader. phase.ts takes away what the job could change anything with before the first line here runs, and no command of the project is ever run.
 */
import { EndJob, TeamWait, type Run } from "../agent/run.js";
import { againChained, chain } from "./auditChain.js";
import { hunt, threat } from "./auditHunt.js";
import { Desk, dropSkips, REPLACED } from "./auditDesk.js";
import { refute, reportWords, settle } from "./auditJudge.js";
import { deps, history, list, sweep } from "./auditSweep.js";
import { countsOf, gapsOf, openCells, reopen, retriable } from "./ledger.js";
import { safetyStore } from "./store.js";
import type {} from "./seed.js"; // the cursor's `rest`
import type { SafetyRun, Stage } from "./types.js";

export { order } from "./auditChain.js";
export { reportWords } from "./auditJudge.js";

/** A server drives few jobs at once: a call that took longer than this lets its place go for a moment. */
const LONG_MS = 60_000;
const WRITTEN_UP: ReadonlySet<SafetyRun["status"]> = new Set<SafetyRun["status"]>(["ready", "fixing", "checked"]);

export async function safetyAudit(r: Run): Promise<void> {
  const store = r.deps.safety ?? safetyStore();
  const id = r.state.safety?.runId;
  const run = id ? await store.run(id) : null;
  if (!run || run.auditJobId !== r.jobId || run.projectId !== r.projectId) throw new EndJob("failed", REPLACED);
  // Written up already, by a call that did not live to say so. The person may have gone on to fix things since.
  if (WRITTEN_UP.has(run.status)) return over(r, run, await store.findings(run.id));
  if (run.status !== "auditing") throw new EndJob("failed", REPLACED);

  const d = new Desk(r, run);
  try {
    await batch(d);
    if (d.run.status === "ready") return await over(r, d.run, await store.findings(run.id));
    // A Workflow comes back by itself, and each of its steps is one call.
    if (!r.env.pollOnce && d.over(LONG_MS)) throw new TeamWait(1_000);
  } finally {
    d.close();
  }
}

const STAGES: Record<Exclude<Stage, "list">, (d: Desk) => Promise<void>> = { sweep, history, deps, threat, hunt, chain, refute, settle };

async function batch(d: Desk): Promise<void> {
  if (d.run.cursor.rest) return goOn(d);
  if (d.run.stage !== "list") return STAGES[d.run.stage](d);
  if (await list(d)) return;
  // Not one file: there is nothing to look at, and that is said and not called a clean project.
  const files = await d.files();
  await d.patch({ status: "ready", version: d.run.version + 1, partial: false, counts: countsOf(d.run, files, []), gaps: gapsOf(d.run, files) });
}

/** A check taken up again: the same commit, and only what is still open or was given up. Nothing that was closed is asked again. */
async function goOn(d: Desk): Promise<void> {
  const files = await d.files();
  const { rest: _r, ...cursor } = d.run.cursor;
  // The rows are kept for 30 days. Without them nobody knows what was read, so the list is made again, of the project as it is now. What the branch of a fix answers for is no part of that list.
  if (!files.length) return d.patch({ stage: "list", sha: "", threat: null, whole: {}, gaps: [], cursor: { ...(cursor.dropped ? { dropped: cursor.dropped } : {}), ...(cursor.fix ? { fix: cursor.fix } : {}) } });
  const early = d.run.stage === "sweep" || d.run.stage === "history" || d.run.stage === "deps" || d.run.stage === "threat";
  // What could not be fetched is fetched again, and the rules come first for it. Then on from here: old commits and packages are not gone through twice.
  const back = files.some(retriable) && d.run.stage !== "sweep" ? { back: early ? d.run.stage : "hunt" as const } : {};
  dropSkips(files);
  reopen(files);
  await d.save(files);
  // A reader that was turned away may be tested again, from nothing: what it had closed was opened when it was turned away.
  const { chainsOff: _c, calls: _n, most: _m, barred, controls, ...kept } = cursor;
  const tested = Object.fromEntries(Object.entries(controls ?? {}).filter(([m]) => !barred?.includes(m)));
  await d.patch({
    cursor: { ...kept, controls: tested, chained: againChained(kept), downWaves: 0, ...back }, ...("back" in back ? { stage: "sweep" as const } : early ? {} : { stage: "hunt" as const }),
  });
  await d.say(openCells(files) ? "Going on with what was not read" : "Going on");
}

async function over(r: Run, run: SafetyRun, findings: Parameters<typeof reportWords>[1]): Promise<void> {
  const s = r.state;
  s.report = { at: r.now(), outcome: "answer", text: reportWords(run, findings), costPaise: (await r.money()).spent };
  s.phase = "done";
  await r.save();
}
