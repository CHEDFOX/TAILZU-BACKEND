/**
 * THE RIG FOR A WHOLE SAFETY CHECK (code-safety-*.test.ts, jobs/test/safety.test.ts): tests/agent-rig.ts with a shop in it that has twelve planted flaws and
 * eight look-alikes (tests/safety-shop.ts), a table for the checks, and readers that answer from what they are shown.
 *
 *   const rig = await safetyRig();
 *   const { run, job } = await rig.begin();       // a run and its job, made as POST /v1/code/jobs makes them, handed over
 *   await rig.finish(job.id);                     // a server drives it until it is over; rig.advance(job.id, rig.worker()) is the Worker's way
 *
 * THE READER (`rig.reader`) IS HONEST AND BLIND. It knows the flaws by the words that stand on their lines and says one only when those words are in the very
 * request it was sent; so what a test finds is what the audit really showed to a model. It copies end marks, rules on every class and lead it is asked
 * about, and finds the planted controls the same way. `rig.reader.on(what, answer)` puts another answer in its place: an answer, a function of the call
 * that may return `undefined` for the honest one, or a throw (`down()`, `cutShort()`).
 *
 * Calls cost what `reader.paise` says and are refused, as the gateway refuses them, when the job's budget is used up. Every request is in
 * `reader.calls`, as it left.
 */
import { addJobSpend } from "../src/code/brain/spend.js";
import { BudgetExceeded, ModelUnavailable, type CallInput, type CallResult, type GatewayDeps } from "../src/code/brain/gateway.js";
import { reviewCandidates, tierTable } from "../src/code/brain/tiers.js";
import { CONTROLS } from "../src/code/safety/controls.js";
import { auditBudget, estimateOf } from "../src/code/safety/estimate.js";
import { seedFor } from "../src/code/safety/seed.js";
import { MemorySafetyStore, setSafetyStoreForTests, type SafetyStore } from "../src/code/safety/store.js";
import type { ClassId, SafetyFinding, SafetyRun } from "../src/code/safety/types.js";
import { createAgent } from "../src/code/agent/index.js";
import { routerRunner } from "../src/code/agent/runner.js";
import type { LiveDeps } from "../src/code/live/ports.js";
import { agentRig, type AgentRigOptions } from "./agent-rig.js";
import { FLAWS, lineOf, LOOK_ALIKES, SHOP, STOPPED } from "./safety-shop.js";
import type { FileSpec } from "./work-fixtures.js";

export { FLAWS, lineOf, LOOK_ALIKES, SHOP, SHOP_KEY, STOPPED } from "./safety-shop.js";

export type Asked = "threat" | "hunt" | "chain" | "refute" | "recheck";
export interface SafetyCall { what: Asked; model: string; user: string; sent: string; files: ShownFile[] }
export interface ShownFile { n: number; path: string; mark: string; part: string; lines: Map<number, string> }
type Answer = unknown | ((c: SafetyCall) => unknown);

/** The gateway tried every model and none answered. */
export const down = (): never => { throw new ModelUnavailable([{ model: "x/y", outcome: "failed" }], new Error("503")); };
/** They answered, and what came was cut off. */
export const cutShort = (): never => { throw new ModelUnavailable([{ model: "x/y", outcome: "invalid_json" }], new Error("cut")); };

// ------------------------------------------------------------ what was sent

/** The files of a request, as a model sees them. */
export function filesIn(user: string): ShownFile[] {
  return [...user.matchAll(/<file n="(\d+)" path=("(?:[^"\\]|\\.)*")(?: part="([^"]*)")?>\n([\s\S]*?)\n<\/file>/g)].map((m) => {
    const all = m[4]!.split("\n");
    const mark = all.pop()!;
    const lines = new Map<number, string>();
    for (const l of all) { const at = /^(\d+)\+?\| ?(.*)$/.exec(l); if (at) lines.set(Number(at[1]), (lines.get(Number(at[1])) ?? "") + at[2]!); }
    return { n: Number(m[1]), path: JSON.parse(m[2]!) as string, mark, part: m[3] ?? "", lines };
  });
}
const section = (user: string, what: string): string => new RegExp(`${what}:\\n<data>\\n([\\s\\S]*?)\\n</data>`).exec(user)?.[1] ?? "";
const at = (f: ShownFile, words: string): { line: number; quote: string } | null => { for (const [line, quote] of f.lines) if (quote.includes(words)) return { line, quote }; return null; };

/** Every planted control, by the words of its line. */
const CONTROL_LINES = CONTROLS.map((c) => ({ ...c, words: c.text.split("\n")[c.line - 1]!.trim() }));

const claim = (o: { cls: ClassId; n: number; line: number; quote: string; how: string; reach?: string; gain?: string; trail?: unknown[]; touches?: string[] }) => ({
  impact: "They get what is not theirs.", evidence: "It is read on the lines quoted.", fix: "Check it on the server before it is used.", must: "Nothing from outside decides this.",
  reach: "signed_in", gain: "others_data", trail: [], touches: [], ...o,
});

// --------------------------------------------------------- the honest answers

export function honestThreat(c: Pick<SafetyCall, "user">): unknown {
  const files = section(c.user, "its files");
  const has = (p: string): boolean => files.includes(p);
  return {
    does: "A small web shop.", actors: [{ name: "a stranger", may: "look at the sign-in" }, { name: "a customer", may: "see and pay their own orders" }], assets: ["orders", "payments"],
    journeys: [{ name: "Paying", why: "Money moves here.", paths: ["src/routes/checkout.ts", "src/routes/payments.ts"].filter(has) }],
  };
}

export function honestHunt(c: Pick<SafetyCall, "user" | "files">, o: { alarms?: boolean } = {}): any {
  const classes = section(c.user, "the classes to rule on").split("\n").map((l) => l.split(":")[0]!).filter(Boolean) as ClassId[];
  const found: any[] = [];
  for (const f of c.files) {
    for (const p of CONTROL_LINES) { const on = at(f, p.words); if (on) found.push(claim({ cls: p.cls, n: f.n, ...on, how: "Whoever calls this reaches what belongs to somebody else, since nothing on the way asks." })); }
    for (const p of FLAWS) {
      if (p.rule || p.across || !classes.includes(p.cls)) continue;
      const on = at(f, p.at);
      if (on) found.push(claim({ cls: p.cls, n: f.n, ...on, how: p.how, reach: p.reach, gain: p.gain }));
    }
    if (o.alarms !== false) for (const p of LOOK_ALIKES) {
      const on = p.alarm && classes.includes(p.cls) ? at(f, p.at) : null;
      if (on) found.push(claim({ cls: p.cls, n: f.n, ...on, how: p.alarm!, reach: "anyone", gain: "others_data" }));
    }
  }
  const leads = section(c.user, "the leads to rule on").split("\n").flatMap((l) => {
    const m = /^(L\d+): file (\d+), line (\d+), (\S+)$/.exec(l);
    if (!m) return [];
    const f = c.files.find((x) => x.n === Number(m[2]))!;
    const line = Number(m[3]);
    const flaw = found.find((x) => x.n === f.n && Math.abs(x.line - line) <= 3 && x.cls === m[4]);
    if (flaw) return [{ id: m[1], ruling: "flaw", line, why: "It is used as it came." }];
    const like = [...LOOK_ALIKES, ...STOPPED].find((p) => p.cls === m[4] && (at(f, p.at)?.line ?? -99) === line);
    const g = like?.guard;
    const text = g ? SHOP[g.path] : undefined;
    const guard = g && text ? { path: g.path, line: lineOf(text, g.at), quote: text.split("\n")[lineOf(text, g.at) - 1]!.trim() } : undefined;
    return [{ id: m[1], ruling: "safe", line, why: "It is stopped before.", ...(guard ? { guard } : {}), ...(like?.constant ? { constant: true } : {}) }];
  });
  return {
    files: c.files.map((f) => ({ n: f.n, mark: f.mark })), leads, found,
    classes: classes.map((id) => ({ id, said: found.some((x) => x.cls === id) ? "found" : "none" })),
  };
}

export function honestChain(c: Pick<SafetyCall, "files">): unknown {
  const found = FLAWS.flatMap((p) => {
    if (!p.across) return [];
    const steps = p.across.map((s) => { const f = c.files.find((x) => x.path === s.path); const on = f && at(f, s.at); return f && on ? { n: f.n, path: f.path, line: on.line, note: s.note } : null; });
    const own = c.files.find((f) => f.path === p.path);
    const on = own && at(own, p.at);
    return own && on && steps.every(Boolean) ? [claim({ cls: p.cls, n: own.n, ...on, how: p.how, reach: p.reach, gain: p.gain, trail: steps })] : [];
  });
  return { files: c.files.map((f) => ({ n: f.n, mark: f.mark })), found };
}

/** Right about both: a planted flaw stands, and a look-alike is refuted by the line that stops it. */
export function honestRefute(c: Pick<SafetyCall, "user">): unknown {
  const words = section(c.user, "the finding");
  const cls = /^class: (\S+)/m.exec(words)?.[1];
  const m = /^place: ("(?:[^"\\]|\\.)*"), line (\d+)/m.exec(words)!;
  const path = JSON.parse(m[1]!) as string;
  const like = LOOK_ALIKES.find((p) => p.cls === cls && p.path === path && lineOf(SHOP[p.path]!, p.at) === Number(m[2]));
  if (!like?.guard) return { verdict: "stands", why: "Nothing on the way stops it." };
  const line = lineOf(SHOP[like.guard.path]!, like.guard.at);
  return { verdict: "refuted", guard: { path: like.guard.path, line, quote: SHOP[like.guard.path]!.split("\n")[line - 1]!.trim() }, why: "That line answers before this one is reached." };
}

const HONEST: Record<Asked, (c: SafetyCall) => unknown> = {
  threat: honestThreat, hunt: honestHunt, chain: honestChain, refute: honestRefute,
  recheck: () => ({ verdict: "closed", why: "It is checked now." }),
};

export class Reader {
  calls: SafetyCall[] = [];
  paise = 20;
  /** Called with every request before it is answered: a clock to move, a crash to cause. */
  before: (c: SafetyCall) => void | Promise<void> = () => undefined;
  private readonly other = new Map<Asked, Answer>();

  on(what: Asked, answer: Answer): this { this.other.set(what, answer); return this; }
  honest(): this { this.other.clear(); return this; }
  of(what: Asked): SafetyCall[] { return this.calls.filter((c) => c.what === what); }

  async answer<T>(input: CallInput<T>, gateway?: GatewayDeps): Promise<CallResult<T>> {
    const what = input.purpose.slice("safety.".length) as Asked;
    const user = input.messages.filter((m) => m.role === "user").map((m) => String(m.content)).join("\n");
    const tier = input.tier ?? "code";
    const pool = (gateway?.tiers ?? tierTable())[tier].models;
    const model = input.model ?? (tier === "review" ? reviewCandidates(pool, input.writerModel) : pool)[0]!;
    const c: SafetyCall = { what, model, user, sent: input.messages.map((m) => String(m.content)).join("\n---\n"), files: filesIn(user) };
    this.calls.push(c);
    await this.before(c);
    if (input.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    const other = this.other.get(what);
    const said = (typeof other === "function" ? (other as (c: SafetyCall) => unknown)(c) : other) ?? HONEST[what](c);
    const read = input.json && input.json !== true ? input.json.safeParse(said) : { success: true as const, data: said };
    if (!read.success) return cutShort();
    return {
      text: JSON.stringify(said), json: read.data as T, toolCalls: [], model: c.model, tier, promptTokens: 100, completionTokens: 50,
      costUsd: 0.0001, paise: this.paise, costSource: "reported", truncated: false, ms: 1, calls: 1, trail: [],
    } as CallResult<T>;
  }
}

// ------------------------------------------------------------------- the rig

/** Dearest first look at a call, as the gateway sees it. A test may set it to nothing to spend a budget to the last paisa. */
const NEED = 60;

/** A package with a known hole, for `rig.holes`. */
export interface Hole { id: string; summary: string; severity: "CRITICAL" | "HIGH" | "MODERATE" | "LOW"; fixed: string }

export interface SafetyRigOptions extends AgentRigOptions { store?: (now: () => number) => SafetyStore }

export async function safetyRig(o: SafetyRigOptions = {}) {
  const files = o.files ?? SHOP;
  const rows: FileSpec[] = o.rows ?? Object.keys(files).filter((p) => /\.(?:ts|py|go|php|md)$/.test(p)).map((path) => ({ path }));
  const rig = await agentRig({ readyGrant: true, features: [], ...o, files, rows });
  const store = o.store ? o.store(rig.now) : new MemorySafetyStore(rig.now);
  setSafetyStoreForTests(store);
  const reader = new Reader();
  const other = rig.model.call;
  rig.model.call = (async <T>(input: CallInput<T>, gateway?: GatewayDeps): Promise<CallResult<T>> => {
    if (!input.purpose.startsWith("safety.")) return other(input);
    const job = (await rig.jobStore.getJobById(input.jobId!))!;
    if (job.spentPaise + NEED > job.budgetPaise) throw new BudgetExceeded({ needPaise: NEED, spentPaise: job.spentPaise, budgetPaise: job.budgetPaise, scope: "job", purpose: input.purpose, ...(input.tier ? { tier: input.tier } : {}) });
    const r = await reader.answer(input, gateway);
    await addJobSpend(rig.jobStore, input.jobId!, r.paise);
    return r;
  }) as typeof rig.model.call;

  /** The list of known holes: nothing, until a test puts a package in ("npm:left-pad"). Every address anything asked for, other than GitHub's, is in `asked`. */
  const holes: Record<string, Hole> = {};
  const asked: string[] = [];
  const osv = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const say = (x: unknown): Response => new Response(JSON.stringify(x), { headers: { "content-type": "application/json" } });
    if (url === "https://api.osv.dev/v1/querybatch") {
      const { queries } = JSON.parse(String(init?.body)) as { queries: Array<{ package: { name: string; ecosystem: string } }> };
      return say({ results: queries.map((q) => { const h = holes[`${q.package.ecosystem}:${q.package.name}`]; return h ? { vulns: [{ id: h.id }] } : {}; }) });
    }
    const one = Object.entries(holes).find(([, h]) => url === `https://api.osv.dev/v1/vulns/${h.id}`);
    if (!one) return new Response("not found", { status: 404 });
    const [ecosystem, name] = one[0].split(/:(.*)/) as [string, string];
    return say({ id: one[1].id, summary: one[1].summary, database_specific: { severity: one[1].severity }, affected: [{ package: { name, ecosystem }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: one[1].fixed }] }] }] });
  };

  /** Another server over the same stores. */
  function orchestrator(over: { instanceId?: string; passive?: boolean; concurrency?: number } = {}) {
    return createAgent({
      code: rig.code, jobs: rig.jobs, store: rig.jobStore, brain: rig.brain, call: rig.model.call as never, worklog: rig.worklog, intake: rig.intake, routeStats: rig.routeStats,
      notify: (u, k, d) => { rig.told.push({ userId: u, kind: k, data: d }); }, now: rig.now, sleep: rig.sleep, log: rig.log,
      web: { store: null, cache: null, fetchFn: osv as never }, fetchFn: osv as never,
      runner: routerRunner({ jobs: rig.jobs, store: rig.jobStore, now: rig.now, sleep: rig.sleep, placeWaitMs: 120_000, pollMs: 2000 }),
      instanceId: over.instanceId ?? "one", concurrency: over.concurrency ?? 4, ...(over.passive ? { passive: true } : {}), ...(o.live ? { live: o.live as LiveDeps } : {}),
    })!;
  }
  // One server over these stores, or two of them would share out the jobs: the agent rig's own knows nothing of the readers above.
  rig.orch.crash();
  const orch = orchestrator();

  const tree = Object.entries(files).map(([path, text]) => ({ path, type: "blob", size: Buffer.byteLength(text) }));

  /** A run, as POST /v1/bots/code/projects/:id/safety makes it. */
  const newRun = (): Promise<SafetyRun> => store.createRun({ userId: "alice", projectId: rig.project.id, branch: "main", isPublic: false, estimate: estimateOf(tree) });

  /** The job of a run that waits for one, as POST /v1/code/jobs makes it. */
  async function jobFor(run: SafetyRun, budgetPaise = auditBudget(run.estimate ?? estimateOf(tree), 60_000), over: { enqueue?: boolean; by?: typeof orch } = {}) {
    const branch = run.status === "fixing" ? run.fixBranch : run.branch;
    const seed = await seedFor({ store, userId: "alice", projectId: rig.project.id, branch, runId: run.id, v: run.version, now: rig.now() });
    const job = await rig.jobs.createJob("alice", rig.project.id, branch, seed.task, budgetPaise, { readOnly: seed.readOnly, agentState: seed.state as never });
    await seed.linked(job.id);
    if (over.enqueue !== false) await (over.by ?? orch).enqueue(job.id);
    return job;
  }

  async function begin(over: { budgetPaise?: number; enqueue?: boolean; by?: typeof orch } = {}) {
    const run = await newRun();
    return { run, job: await jobFor(run, over.budgetPaise, over) };
  }

  /** "Read the rest", as its route does it. */
  async function carryOn(id: string, budgetPaise?: number, over: { by?: typeof orch } = {}) {
    const run = (await store.run(id))!;
    const now = (await store.patchRun(id, { status: "auditing", auditJobId: null, version: run.version + 1, reason: "" }, { if: ["ready", "checked", "stopped"], version: run.version }))!;
    return jobFor(now, budgetPaise, over);
  }

  /** Goes on until the job is over or waits for the person. A server lets a long job go for a moment, so it is taken up as often as it takes. */
  async function finish(jobId: string, by: Pick<typeof orch, "tick" | "idle"> = orch, max = 200) {
    for (let i = 0; i < max; i += 1) {
      await by.tick();
      await by.idle();
      const job = await rig.jobNow(jobId);
      if (["done", "failed", "cancelled", "waiting_for_you"].includes(job.state)) return job;
      rig.fake.clock.t += 5_000;
    }
    throw new Error(`the job did not come to an end: ${JSON.stringify({ job: await rig.jobNow(jobId), log: rig.logLines.slice(-3) }).slice(0, 3000)}`);
  }

  /** The Worker's way: a server that drives nothing by itself, and one advance after another. `each` is told how every advance ended. */
  const worker = (): typeof orch => orchestrator({ instanceId: "worker", passive: true });
  async function advance(jobId: string, w: typeof orch, each: (n: number) => void | Promise<void> = () => undefined, max = 200) {
    for (let i = 0; i < max; i += 1) {
      const a = await w.advance(jobId, { holder: `wf-${i}` });
      await each(i);
      if (a.next === "end") return rig.jobNow(jobId);
      if (a.next === "wait") rig.fake.clock.t += a.waitMs ?? 1_000;
    }
    throw new Error("the job did not come to an end");
  }

  const findings = (id: string): Promise<SafetyFinding[]> => store.findings(id);

  return { ...rig, orch, orchestrator, holes, asked, safety: store, reader, newRun, jobFor, begin, carryOn, finish, worker, advance, findings };
}
export type SafetyRig = Awaited<ReturnType<typeof safetyRig>>;

/** The planted flaws as a list of findings should have them: "class path:line". */
export const flawPlaces = (files: Record<string, string> = SHOP): string[] => FLAWS.map((f) => `${f.cls} ${f.path}:${lineOf(files[f.path]!, f.at)}`).sort();
export const placeOfFinding = (f: Pick<SafetyFinding, "cls" | "path" | "line">): string => `${f.cls} ${f.path}:${f.line}`;
