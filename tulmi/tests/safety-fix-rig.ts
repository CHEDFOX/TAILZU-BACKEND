/**
 * THE RIG FOR THE FIX OF WHAT A SAFETY CHECK FOUND (code-safety-{prep,fix,recheck,quiet}.test.ts): tests/safety-rig.ts with a project of small handlers that all have the
 * same flaw, a finished check with a finding for each, and a model that takes every job's turns from that job's own script (as tests/team-rig.ts does).
 *
 *   const rig = await fixRig({ findings: [1, 2] });      the handlers with a finding; `more` adds findings a test makes itself (`flaw`)
 *   rig.scripts.set("lead", [guard(1), guard(2), done()]);
 *   const { job, run } = await rig.fix();                the fix as its route starts it, driven to its end
 *
 * THE READER (`rig.reader`) reads the code it is sent: it says "closed" and points at the line that asks whose thing it is when that line is there, and "open" when it is not.
 * What it is worth is for code to say. `sent(rig)` is every word that went to GitHub, for the tests that look for what may not be in it.
 */
import type { CallInput, CallResult } from "../src/code/brain/gateway.js";
import { stateOf } from "../src/code/agent/types.js";
import { baseName } from "../src/code/project/lang.js";
import { buildResolver } from "../src/code/project/graph.js";
import { createWorkBranch, repoRef } from "../src/code/projects.js";
import { take } from "../src/code/safety/branch.js";
import { CLASSES } from "../src/code/safety/classes.js";
import { FIX_TASK } from "../src/code/safety/words.js";
import { spanHashOf } from "../src/code/safety/mask.js";
import { fpOf, newFile } from "../src/code/safety/ledger.js";
import { sweepFile } from "../src/code/safety/sweep/index.js";
import type { NewFinding, SafetyFinding } from "../src/code/safety/types.js";
import { call, done, type Turn } from "./agent-rig.js";
import { SIGN_IN } from "./safety-judge.js";
import { safetyRig, type SafetyCall, type SafetyRigOptions } from "./safety-rig.js";

export { call, done } from "./agent-rig.js";

// -------------------------------------------------------------- the project

export const handler = (n: number): string => `src/m${n}/read.ts`;
export const HANDLER = (n: number): string => `import { db } from "../db";

export async function read${n}(req: any, res: any) {
  const item = await db.item${n}.find(req.params.id);
  res.json(item);
}
`;
export const ASKS = "  if (item.userId !== req.user.id) return res.status(403).end();";
export const project = (n: number): Record<string, string> => ({
  "README.md": "# Desk\n\nA small desk.\n",
  "package.json": JSON.stringify({ name: "desk", scripts: { test: "vitest run", typecheck: "tsc --noEmit" }, dependencies: { "left-pad": "1.0.0" } }, null, 2) + "\n",
  "src/db.ts": "export const db: any = {};\n",
  // Who asks is said by the project's own sign-in, from before any fix.
  "src/middleware.ts": SIGN_IN,
  ...Object.fromEntries(Array.from({ length: n }, (_, i) => [handler(i + 1), HANDLER(i + 1)])),
});

/** Words of a finding that are nowhere else in these tests: none of them may leave. */
export const TELLS = ["zebra", "auth.object", "in.command", "someone else's", "Fix now", "Fix soon", '"now"', '"soon"', "Finding ", "finding 1", "severity"];

export function flaw(files: Record<string, string>, path: string, words: string, over: Partial<NewFinding> = {}): NewFinding {
  const text = files[path] ?? "";
  const line = text.split("\n").findIndex((l) => l.includes(words)) + 1;
  const lineTo = over.lineTo ?? line;
  const cls = over.cls ?? "auth.object";
  const hash = spanHashOf(path, text, line, lineTo);
  return {
    fp: fpOf({ cls, path, hash: `${hash}:${line}` }), cls, severity: "soon", confidence: "confirmed", reach: "signed_in", gain: "others_data", path, line, lineTo, blobSha: "", spanHash: hash,
    title: `${CLASSES[cls].words} in ${baseName(path)}`, how: "A zebra signs in and asks for the number of a thing that is not its own.", impact: "It reads what is not its own.", evidence: "Nothing compares the two.",
    fix: "Compare the owner with who is asking.", must: "Only the owner of a thing is given it.", trail: [], touches: [], by: "model", finder: "z-ai/glm", who: "xode", steps: [], ...over,
  };
}
export const unowned = (files: Record<string, string>, n: number, over: Partial<NewFinding> = {}): NewFinding => flaw(files, handler(n), "res.json(item)", over);

// -------------------------------------------------------------- the scripts

type Script = Array<Turn | ((input: CallInput<unknown>) => Turn)>;
export const edit = (path: string, old: string, to: string): Turn => call("edit_file", { path, old, new: to });
/** The right fix of one handler. */
export const guard = (n: number): Turn => edit(handler(n), "  res.json(item);", `${ASKS}\n  res.json(item);`);

/** Reads what it was sent: closed when the line that asks stands in the file as it is now, in the finding's own file. */
export function readerOf(ask = "status(403)"): (c: SafetyCall) => unknown {
  return (c) => {
    const place = JSON.parse(/^place: ("(?:[^"\\]|\\.)*")/m.exec(c.user)![1]!) as string;
    const f = c.files.find((x) => x.path === place);
    const on = f && [...f.lines].find(([, l]) => l.includes(ask));
    return on ? { verdict: "closed", guard: { path: place, line: on[0], quote: on[1].trim() }, why: "It asks whose it is." } : { verdict: "open", why: "Nothing asks whose it is, says the zebra." };
  };
}

// ------------------------------------------------------------------- the rig

export interface FixRigOptions extends SafetyRigOptions {
  /** Handlers with a finding each. */
  findings?: readonly number[];
  more?: readonly NewFinding[];
  /** Files that change on the default branch after the check and before the fix. */
  since?: Record<string, string | null>;
  handlers?: number;
  isPublic?: boolean;
}

export async function fixRig(o: FixRigOptions = {}) {
  const files = o.files ?? project(o.handlers ?? Math.max(2, ...(o.findings ?? [])));
  const rig = await safetyRig({ jobMode: null, ...o, files, rows: o.rows ?? Object.keys(files).filter((p) => /\.(?:tsx?|py|md)$/.test(p)).map((path) => ({ path })) });
  if (o.isPublic) rig.repo.private = false;
  rig.reader.on("recheck", readerOf());

  const scripts = new Map<string, Script>();
  const seen: Array<{ who: string; messages: string }> = [];
  const models: Record<string, string> = { lead: "z-ai/glm-5.3" };
  const base = rig.model.call;
  const whose = async (id: string | undefined): Promise<string> => { const s = stateOf((id ? await rig.jobStore.getJobById(id) : null)?.checkpoint); return s?.part ? `p${s.part.id}${s.part.round ? `.fix${s.part.round}` : ""}` : "lead"; };
  rig.model.call = (async <T>(input: CallInput<T>, gateway?: never): Promise<CallResult<T>> => {
    if (input.purpose !== "agent.work") return (base as (i: CallInput<T>, g?: never) => Promise<CallResult<T>>)(input, gateway);
    const who = await whose(input.jobId);
    const next = scripts.get(who)?.shift();
    if (!next) throw new Error(`the script of ${who} ran out`);
    rig.model.slug = models[who] ?? models[who.split(".")[0]!] ?? "z-ai/glm-5.3-flash";
    rig.model.queue.unshift(next);
    const at = rig.model.seen.length;
    const res = await base<T>(input);
    seen.push({ who, messages: rig.model.seen[at]!.messages });
    return res;
  }) as typeof rig.model.call;
  rig.json.on("team.review", { verdict: "pass", summary: "It holds.", findings: [] });
  // The one server over these stores (safety-rig.ts): the check's rig made one that does not know the scripts above.
  rig.orch.crash();
  const orch = rig.orchestrator();
  const finish: typeof rig.finish = (jobId, by = orch, max) => rig.finish(jobId, by, max);
  const jobFor: typeof rig.jobFor = (run, budgetPaise, over = {}) => rig.jobFor(run, budgetPaise, { by: orch, ...over });
  const begin: typeof rig.begin = (over = {}) => rig.begin({ by: orch, ...over });
  const carryOn: typeof rig.carryOn = (id, budgetPaise, over = {}) => rig.carryOn(id, budgetPaise, { by: orch, ...over });

  // ---------------------------------------------------- the check that was made
  const sha = rig.fake.head(rig.repo, "main")!;
  const tree = await rig.d.github.snapshotTree(repoRef(rig.d, "alice", rig.project), "main");
  const blob = new Map(tree.entries.map((e) => [e.path, e.sha]));
  const made = await rig.newRun();
  const resolver = buildResolver(Object.keys(files), {});
  await rig.safety.putFiles(made.id, tree.entries.filter((e) => e.type === "blob").map((e) => {
    const f = newFile(made.id, e);
    const got = sweepFile(f, files[e.path]!, { resolver });
    return { ...f, imports: got.imports, entries: got.entries, swept: true };
  }));
  const list = [...(o.findings ?? []).map((n) => unowned(files, n)), ...(o.more ?? [])].map((f) => ({ ...f, blobSha: f.blobSha || blob.get(f.path) || "" }));
  const rows = await rig.safety.putFindings(made.id, list);
  await rig.safety.patchRun(made.id, { status: "ready", sha, version: 2, ...(o.isPublic ? { isPublic: true } : {}) });
  if (o.since) rig.fake.push(rig.repo, "main", o.since as Record<string, string>);

  /** "Fix these", as its route does it, up to a job that waits to be driven. */
  async function start(picks: readonly number[] = rows.map((f) => f.no), over: { budgetPaise?: number; enqueue?: boolean; by?: typeof orch } = {}) {
    const was = (await rig.safety.run(made.id))!;
    const branch = was.fixBranch || (await createWorkBranch(rig.d, "alice", rig.project.id, FIX_TASK)).branch;
    await take(rig.safety, was, (await rig.findings(made.id)).filter((f) => picks.includes(f.no)));
    const run = (await rig.safety.patchRun(made.id, { fixBranch: branch }))!;
    const job = await rig.jobFor(run, over.budgetPaise ?? 40_000, { by: orch, ...over });
    return { job, branch };
  }
  /** The fix, driven until it is over. */
  async function fix(picks?: readonly number[], over: { budgetPaise?: number } = {}) {
    const { job, branch } = await start(picks, over);
    const ended = await rig.finish(job.id, orch, 600);
    return { job: ended, branch, s: await rig.stateNow(job.id), run: (await rig.safety.run(made.id))!, findings: await rig.findings(made.id), pull: rig.fake.pulls(rig.repo)[0] };
  }

  return { ...rig, orch, finish, jobFor, begin, carryOn, scripts, seen, models, files, runId: made.id, start, fix };
}
export type FixRig = Awaited<ReturnType<typeof fixRig>>;

/** Everything that was sent to GitHub to be kept there: refs, commits, step files and commands, pull requests, comments. */
export const sent = (rig: Pick<FixRig, "fake" | "runner">): string => [
  ...rig.fake.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.url.pathname} ${JSON.stringify(c.body ?? "")}`),
  ...rig.runner.runs.map((x) => JSON.stringify([x.commands, x.overlay])),
].join("\n");
export const tells = (words: string): string[] => TELLS.filter((t) => words.toLowerCase().includes(t.toLowerCase()));
export const statusOf = (list: readonly SafetyFinding[]): string => list.map((f) => `${f.no}:${f.status}`).join(" ");
