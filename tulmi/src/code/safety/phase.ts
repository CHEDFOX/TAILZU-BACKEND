/**
 * THE PHASE "safety" OF THE AGENT LOOP (code/agent/loop.ts, docs/code-safety.md): which of the two jobs of /safety this is.
 *
 *   audit   reads the project and keeps what it finds (audit.ts). It has no other phase: it goes from here to done
 *   fix     fixes what the person picked (fix.ts): here for its first two steps, and then through the loop's own phases
 *   part    a helper's share of a fix is ordinary work from its first phase, and never comes here
 *
 * A CHECK CANNOT CHANGE ANYTHING. Before it does its first step, what an ordinary job edits, commits, asks a yes and runs commands with is taken away from
 * this run, so that no mistake further in, and no words in a repo, could use it. Each of the two is loaded only when a job needs it.
 */
import { EndJob, type Run } from "../agent/run.js";

export async function safetyPhase(r: Run): Promise<void> {
  const kind = r.state.safety?.kind;
  if (kind === "audit") {
    readOnly(r);
    return (await import("./audit.js")).safetyAudit(r);
  }
  if (kind === "fix") return (await import("./fix.js")).safetyFix(r);
  throw new EndJob("failed", "This job lost what it was for, so I stopped it. Nothing was changed.");
}

/** Whatever is asked of it is refused; what a promise is asked for when it is awaited is not there. */
const refusing = (what: string): never => new Proxy({}, {
  get: (_t, key) => {
    if (key === "then" || typeof key === "symbol") return undefined;
    throw new Error(`a safety check only reads: ${what}.${key}`);
  },
}) as never;

/** What a check may ask GitHub: all of it reads. A name that is not here does not exist for it, a new one that writes included. */
const READS: ReadonlySet<string> = new Set([
  "branchHead", "resolveRef", "tree", "snapshotTree", "readFile", "repoIsEmpty", "compare", "listDir", "tarballUrl", "blobBytes", "blobRead", "privateNow", "downloadTarball",
  "recentCommits", "commitFiles", "commitPatches",
]);
const reading = <T extends object>(github: T): T => new Proxy(github, {
  get: (t, key) => {
    if (typeof key === "symbol" || key === "then") return undefined;
    if (!READS.has(key)) throw new Error(`a safety check only reads: github.${key}`);
    const f = (t as Record<string, unknown>)[key];
    return typeof f === "function" ? f.bind(t) : f;
  },
});

export function readOnly(r: Run): void {
  const no = async (): Promise<never> => { throw new Error("a safety check only reads"); };
  r.runStep = no;
  r.gated = no;
  r.ws = refusing("ws");
  r.web = refusing("web");
  // The loop asks whether anything is staged when a job stops for money. Nothing ever is.
  r.tools = { changes: { empty: true } } as unknown as Run["tools"];
  const { projects, jobs } = r.deps;
  const deps = { ...r.deps, projects: { ...projects, github: reading(projects.github) }, runner: refusing("runner"), jobs: { finishJob: jobs.finishJob.bind(jobs), cancelJob: jobs.cancelJob.bind(jobs) } };
  (r as { env: Run["env"] }).env = { ...r.env, deps };
}
