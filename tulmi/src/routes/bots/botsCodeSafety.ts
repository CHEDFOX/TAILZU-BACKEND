/**
 * BOTS APP · /safety: the door to a project's safety check (docs/code-safety.md). The app's pages and the terminal both come through here; the
 * check itself is a job (code/safety/audit.ts, fix.ts), made through Xode's own route so that every rule about jobs holds for it too.
 *
 *   GET  /v1/bots/code/projects/:id/safety     -> SafetyPage   what a check would read, or the latest check. Spends nothing. `again=1`: what a new one would read
 *   POST /v1/bots/code/projects/:id/safety     -> { run, jobId }   starts a check
 *   GET  /v1/bots/code/safety/:run             -> SafetyPage   one check
 *   GET  /v1/bots/code/safety/:run/coverage?page=&only=gaps|read -> CoveragePage   what was read and what was not, 100 files a page
 *   GET  /v1/bots/code/safety/:run/findings/:no   -> FindingPage   one finding, with its lines when they can be shown
 *   POST /v1/bots/code/safety/:run/findings/:no { act: dismiss | undo | done, why? } -> { finding, version }
 *   POST /v1/bots/code/safety/:run/fix { v, picks }   -> { jobId, findings }   fixes these, on a work branch. `v`: the list the person was looking at. `picks: "look"`: nothing is
 *                                                         picked, and what the last fix closed is looked at again, so that its pull request can be ready once more
 *   POST /v1/bots/code/safety/:run/carry-on    -> { run, jobId }   reads what was left
 *   POST /v1/bots/code/safety/:run/stop        -> { run }
 *
 * `as=lines` on the first five gives the same as lines for a terminal: { lines, choices? } (view.ts linesOf).
 *
 * WHO MAY READ IT   the signed-in person's own run, in a project of theirs, while GitHub still lets them write to that repo: a finding is a way in,
 *                   so someone who lost the repo gets a refusal and not one word of it
 * WHAT NEVER LEAVES   amounts, fingerprints, models' names, a job's own reason
 * OFF, or not on the list: 404 safety_off. A check or a fix that is going can still be stopped
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { onBranch, take, toLookAgain, untake } from "../../code/safety/branch.js";
import { givenUp, leaveDraft, standsNow, type Stands } from "../../code/safety/hold.js";
import { cachedTexts, publicNow } from "../../code/safety/read.js";
import { shownLines } from "../../code/safety/mask.js";
import { auditBudget, estimateOf, fixBudget, restBudget } from "../../code/safety/estimate.js";
import { safetyOn } from "../../code/safety/on.js";
import { SafetyBusy, safetyStore } from "../../code/safety/store.js";
import type { Estimate, SafetyFinding, SafetyRun } from "../../code/safety/types.js";
import {
  canCarryOn, COVER_PAGE, coverageLines, coverageOf, endRun, estimateWords, findingLines, findingOf, fixable, isLive, linesOf, pageOf, picked, readoutOf, reconcile, REFUSED, rowOf,
  type FindingPage, type Merged, type Readout, type SafetyPage,
} from "../../code/safety/view.js";
import { AUDIT_TASK, BACK_ON, FIX_TASK, LINES_WORDS, noFinding, SAYS } from "../../code/safety/words.js";
import { isSecretPath } from "../../code/project/lang.js";
import { assertAccess, createWorkBranch, repoRef, type ProjectDeps } from "../../code/projects.js";
import type { CodeProject } from "../../code/store.js";
import { getConfig } from "../../config.js";
import { ConnectorError } from "../../connectors/state.js";
import { usdToMeterPaise } from "../../you/usage.js";
import { failCode } from "../code/code.js";
import type { BotsAreaDeps } from "./botsArea.js";
import { Inner, innerCall } from "./inner.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B = "/v1/bots/code";
/** The list of a project's files is asked of GitHub at most once in this long. */
const TREE_MS = 60_000;
/** What the rows of a check that is going say is kept this long, and longer when reading them took long. */
const READOUT_MS = 6_000;
const LINES_MS = 12_000;
const WHY_MAX = 200;
/** Runs looked through for the one to show: refused starts leave a row each. */
const RUNS = 20;

const bodyOf = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {});
const nameOf = (p: CodeProject): string => p.fullName.split("/").pop() || p.fullName;
const say = (reply: FastifyReply, status: number, code: string, message: string, more: Record<string, unknown> = {}) => reply.code(status).send({ code, message, ...more });

/** A few things kept in this process, the oldest out first. */
class Kept<T> {
  private readonly m = new Map<string, { until: number; value: T }>();
  constructor(private readonly max: number) {}
  get(key: string, now: number): T | undefined {
    const had = this.m.get(key);
    return had && had.until > now ? had.value : undefined;
  }
  set(key: string, value: T, until: number): T {
    this.m.delete(key);
    this.m.set(key, { until, value });
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value!);
    return value;
  }
}

interface Usage { plan: { id: string; paid: boolean }; month: { used: number } }

/** What a month of the plan is, in our own count. Null when the settings cannot be read. */
function monthOf(plan: Usage["plan"]): number | null {
  try {
    const c = getConfig();
    const sum = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
    return usdToMeterPaise(!plan.paid ? c.USAGE_FREE_MONTH_USD : sum(plan.id === "elite" ? c.USAGE_ELITE_STRETCHES_USD : c.USAGE_LITE_STRETCHES_USD), c.CODE_USD_INR);
  } catch { return null; }
}

export function registerBotsCodeSafetyRoutes(app: FastifyInstance, deps: BotsAreaDeps): void {
  const RL = { config: deps.rateLimit };
  const inner = innerCall(app);
  const store = () => safetyStore();
  const budgetMax = (): number => getConfig().CODE_SAFETY_BUDGET_MAX_PAISE;
  const trees = new Kept<Estimate>(200);
  const readouts = new Kept<Readout | null>(60);
  const stands = new Kept<Stands>(300);

  interface Who { userId: string; d: ProjectDeps }
  /** Signed in, and the check is on for them; else the answer has been sent. */
  const who = async (req: FastifyRequest, reply: FastifyReply, evenOff = false): Promise<Who | null> => {
    const code = deps.code;
    if (!code?.github) { say(reply, 404, "code_off", "Xode is not switched on."); return null; }
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { say(reply, 401, "unauthorized", "Missing or invalid token"); return null; }
    if (!evenOff && !safetyOn(user.id)) { say(reply, 404, "safety_off", SAYS.safety_off); return null; }
    return { userId: user.id, d: { store: code.store, github: code.github, approvals: code.approvals, oauth: code.oauthWanted ? code.oauth : null } };
  };

  const done = (reply: FastifyReply, err: unknown) => {
    if (err instanceof Inner) return reply.code(err.status).send(err.body ?? {});
    if (err instanceof ConnectorError && err.code === "no_access") return say(reply, 403, "no_access", SAYS.no_access);
    return failCode(reply, err);
  };

  /** Their project, and GitHub still lets them write to it. */
  const projectFor = async (reply: FastifyReply, w: Who, id: string, fresh: boolean): Promise<CodeProject | null> => {
    const p = UUID.test(id) ? await w.d.store.getProject(w.userId, id) : null;
    if (!p) { say(reply, 404, "not_found", "No such project"); return null; }
    await assertAccess(w.d, w.userId, p, fresh);
    return p;
  };

  interface At extends Who { run: SafetyRun; p: CodeProject; at?: Stands | null }
  /** Their run, in a project of theirs, put right when its job is over. */
  const runFor = async (req: FastifyRequest, reply: FastifyReply, id: string, toStop = false): Promise<At | null> => {
    const w = await who(req, reply, toStop);
    if (!w) return null;
    const run = UUID.test(id) ? await store().run(id) : null;
    const p = run && run.userId === w.userId ? await w.d.store.getProject(w.userId, run.projectId) : null;
    if (!run || !p) { say(reply, 404, "not_found", SAYS.no_run); return null; }
    // Switched off, what is going can be stopped, and nothing else is there.
    if (toStop && !isLive(run.status) && !safetyOn(w.userId)) { say(reply, 404, "safety_off", SAYS.safety_off); return null; }
    await assertAccess(w.d, w.userId, p, req.method !== "GET");
    return standing({ ...w, p, run: await settled(w.userId, run) }, req.method !== "GET");
  };

  /** Where the branch of the last fix is by now. One that went away without going in has its findings open again: nothing on a page may say closed with nothing behind it. */
  const standing = async (at: At, fresh: boolean): Promise<At> => {
    const { run, p, d, userId } = at;
    if (!run.fixBranch || isLive(run.status) || run.cursor.fix?.shut) return at;
    const key = `${p.id}:${run.fixBranch}:${run.version}`;
    const had = fresh ? undefined : stands.get(key, Date.now());
    const is = had ?? (await standsNow(d, { userId, project: p, branch: run.fixBranch }));
    if (is && !had) stands.set(key, is, Date.now() + TREE_MS);
    return { ...at, at: is, run: is?.is === "closed" || is?.is === "gone" ? await givenUp(store(), run, is.is) : run };
  };

  const settled = async (userId: string, run: SafetyRun): Promise<SafetyRun> => {
    const jobs = deps.jobs;
    if (!jobs) return run;
    const job = async (id: string) => {
      try { return await jobs.job(userId, id); } catch (err) {
        if (err instanceof ConnectorError && err.code === "not_found") return null;
        throw err;
      }
    };
    return reconcile({ store: store(), job, cancel: (id) => jobs.cancelJob(id, "It never started."), now: Date.now() }, run);
  };

  /** The check of a project to show: the one that is going, else the newest that got off the ground. */
  const shown = async (userId: string, projectId: string): Promise<SafetyRun | null> => {
    const runs = await store().ofProject(projectId, RUNS);
    const live = runs.find((r) => isLive(r.status));
    const now = live && (await settled(userId, live));
    if (now && isLive(now.status)) return now;
    return runs.map((r) => (r.id === now?.id ? now : r)).find((r) => !(r.status === "stopped" && r.reason === REFUSED)) ?? null;
  };

  const readoutFor = async (run: SafetyRun): Promise<Readout | null> => {
    const live = isLive(run.status);
    const key = live && run.status !== "fixing" ? run.id : `${run.id}:${run.version}:${run.updatedAt}`;
    const at = Date.now();
    const had = readouts.get(key, at);
    if (had !== undefined) return had;
    const out = readoutOf(run, await store().files(run.id));
    const took = Date.now() - at;
    return readouts.set(key, out, at + took + (live ? Math.max(READOUT_MS, took * 10) : 10 * 60_000));
  };

  /** How a closed finding stands once its branch is merged: as it was checked, or changed after. Empty while the branch is not merged. */
  const branchOf = async (at: At): Promise<{ merged?: Merged; prUrl?: string; pull?: { draft: boolean; open: boolean }; alone?: string }> => {
    const { run, p, d } = at;
    if (!run.fixBranch || run.cursor.fix?.shut) return {};
    const b = await d.store.getBranch(p.id, run.fixBranch);
    if (!b) return {};
    const pull = at.at?.pull;
    const out = { ...(b.prUrl ? { prUrl: b.prUrl } : {}), ...(at.at ? { pull: { open: at.at.is === "open", draft: !!pull?.draft } } : {}), ...(at.at?.is === "none" ? { alone: run.fixBranch } : {}) };
    // When GitHub did not say what was merged, the page does not either.
    return at.at?.is === "merged" && pull ? { ...out, merged: (f) => (f.closure?.sha === pull.headSha ? "merged" : "merged_changed") } : out;
  };

  const projectOf = (p: CodeProject, branch: string, isPublic: boolean): SafetyPage["project"] => ({ id: p.id, name: nameOf(p), branch, isPublic });

  const pageFor = async (at: At): Promise<SafetyPage> => {
    const { run } = at;
    const reading = run.status === "starting" || run.status === "auditing";
    const [findings, readout] = await Promise.all([reading ? [] : store().findings(run.id), readoutFor(run)]);
    return pageOf({ project: projectOf(at.p, run.branch, run.isPublic), run, findings, readout, ...(await branchOf(at)) });
  };

  /** What the project holds, from its list of files alone. Null: nothing in it yet. */
  const estimateFor = async (w: Who, p: CodeProject): Promise<Estimate | null> => {
    const now = Date.now();
    const had = trees.get(p.id, now);
    if (had) return had.chars ? had : null;
    try {
      const e = trees.set(p.id, estimateOf((await w.d.github.snapshotTree(repoRef(w.d, w.userId, p), p.defaultBranch)).entries), now + TREE_MS);
      return e.chars ? e : null;
    } catch (err) {
      // How GitHub answers a read of a repo with no commits in it.
      if (err instanceof ConnectorError && err.code === "conflict") return null;
      throw err;
    }
  };

  /** The page of a check that has not begun: how long, how much of the month, and whether it will cover it all. */
  const previewFor = async (req: FastifyRequest, w: Who, p: CodeProject, older: SafetyRun | null): Promise<SafetyPage> => {
    const [e, u] = await Promise.all([estimateFor(w, p), inner<{ usage?: Usage }>(req, "GET", "/v1/you/usage").then((x) => x.usage ?? null, () => null)]);
    const month = u ? monthOf(u.plan) : null;
    const left = month === null ? Infinity : month * Math.max(0, 1 - (Number(u!.month?.used) || 0));
    const before = older ? (await store().findings(older.id)).filter((f) => f.status === "open" || f.status === "still_open").length : 0;
    return pageOf({
      project: projectOf(p, p.defaultBranch, !p.private), run: null, findings: [], readout: null, readable: !!e,
      ...(e ? { estimate: estimateWords(e, { plan: u?.plan ?? null, mayPaise: Math.min(budgetMax(), left) }) } : {}),
      ...(older ? { older: { run: older.id, when: older.endedAt ?? older.createdAt, open: before } } : {}),
    });
  };

  const asLines = (req: FastifyRequest): boolean => (req.query as { as?: unknown }).as === "lines";

  /** Another check of the project is at work. */
  const busy = (reply: FastifyReply, runId: string, message: string = SAYS.safety_running) => say(reply, 409, "safety_running", message, runId ? { run: runId } : {});

  /** The job of a run, through Xode's own route. */
  const jobFor = async (req: FastifyRequest, run: SafetyRun, branch: string, task: string, budgetPaise: number): Promise<string> => {
    const made = await inner<{ job: { id: string } }>(req, "POST", "/v1/code/jobs", { projectId: run.projectId, branch, task, budgetPaise, safetyRun: run.id, safetyV: run.version });
    return made.job.id;
  };
  /** The job a run was given although its making did not answer well: the run goes on with it. */
  const linkedTo = async (run: SafetyRun): Promise<string | null> => {
    const now = await store().run(run.id).catch(() => null);
    if (!now || now.version !== run.version || !isLive(now.status)) return null;
    return now.status === "fixing" ? now.fixJobId : now.auditJobId;
  };

  // --- the page, and a check

  app.get<{ Params: { id: string }; Querystring: { again?: string } }>(`${B}/projects/:id/safety`, RL, async (req, reply) => {
    const w = await who(req, reply);
    if (!w) return reply;
    try {
      const p = await projectFor(reply, w, req.params.id, false);
      if (!p) return reply;
      const run = await shown(w.userId, p.id);
      const page = run && (isLive(run.status) || req.query.again !== "1") ? await pageFor(await standing({ ...w, p, run: await settled(w.userId, run) }, false)) : await previewFor(req, w, p, run);
      return reply.send(asLines(req) ? linesOf(page) : page);
    } catch (err) { return done(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: unknown }>(`${B}/projects/:id/safety`, RL, async (req, reply) => {
    const w = await who(req, reply);
    if (!w) return reply;
    try {
      const p = await projectFor(reply, w, req.params.id, true);
      if (!p) return reply;
      const going = await shown(w.userId, p.id);
      if (going && isLive(going.status)) return busy(reply, going.id);
      await store().prune(p.id, Date.now());
      const e = await estimateFor(w, p);
      if (!e) return say(reply, 409, "no_code", SAYS.no_code);
      const isPublic = await publicNow({ github: w.d.github, repo: repoRef(w.d, w.userId, p) });
      const run = await store().createRun({ userId: w.userId, projectId: p.id, branch: p.defaultBranch, isPublic, estimate: e });
      try {
        return reply.send({ run: run.id, jobId: await jobFor(req, run, p.defaultBranch, AUDIT_TASK, auditBudget(e, budgetMax())) });
      } catch (err) {
        const jobId = await linkedTo(run);
        if (jobId) return reply.send({ run: run.id, jobId });
        // Turned away at the door is not a check that went wrong: it leaves the page as it was.
        const turned = err instanceof Inner && err.status < 500;
        await store().patchRun(run.id, { status: "stopped", reason: turned ? REFUSED : "It could not be started.", version: run.version + 1 }, { if: ["starting", "auditing"], version: run.version });
        throw err;
      }
    } catch (err) {
      if (err instanceof SafetyBusy) return busy(reply, err.runId);
      return done(reply, err);
    }
  });

  app.get<{ Params: { run: string } }>(`${B}/safety/:run`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const page = await pageFor(at);
      return reply.send(asLines(req) ? linesOf(page) : page);
    } catch (err) { return done(reply, err); }
  });

  // --- what was read

  app.get<{ Params: { run: string }; Querystring: { page?: string; only?: string } }>(`${B}/safety/:run/coverage`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const { page: asked = "1", only } = req.query;
      if (!/^[1-9]\d{0,4}$/.test(asked) || (only !== undefined && only !== "gaps" && only !== "read")) return say(reply, 400, "bad_request", SAYS.bad_page);
      const page = Number(asked);
      const [readout, got] = await Promise.all([readoutFor(at.run), store().filesPage(at.run.id, { page, size: COVER_PAGE, ...(only ? { only } : {}) })]);
      const out = coverageOf(at.run, readout, { ...got, page });
      return reply.send(asLines(req) ? { lines: coverageLines(out) } : out);
    } catch (err) { return done(reply, err); }
  });

  // --- one finding

  const findingFor = async (reply: FastifyReply, run: SafetyRun, no: string): Promise<SafetyFinding | null> => {
    const f = /^[1-9]\d{0,3}$/.test(no) ? await store().finding(run.id, Number(no)) : null;
    if (!f) say(reply, 404, "not_found", noFinding(no.slice(0, 8)));
    return f;
  };

  /** The lines of a finding from the commit that was checked, with every key in them covered, or why they are not shown. */
  const linesFor = async (at: At, f: SafetyFinding): Promise<{ lines: FindingPage["lines"]; why: string }> => {
    if (!f.path || f.line < 1 || !f.blobSha || !at.run.sha) return { lines: null, why: f.path ? LINES_WORDS.gone : "" };
    if (isSecretPath(f.path)) return { lines: null, why: LINES_WORDS.held };
    try {
      const rd = { github: at.d.github, repo: repoRef(at.d, at.userId, at.p), sha: at.run.sha, signal: AbortSignal.timeout(LINES_MS) };
      const text = (await cachedTexts(rd, [{ path: f.path, blobSha: f.blobSha, size: 0 }])).texts.get(f.path);
      if (text === undefined) return { lines: null, why: LINES_WORDS.gone };
      const lines = shownLines(f.path, text, f.line, f.lineTo);
      return lines ? { lines, why: "" } : { lines: null, why: LINES_WORDS.held };
    } catch { return { lines: null, why: LINES_WORDS.away }; }
  };

  app.get<{ Params: { run: string; no: string } }>(`${B}/safety/:run/findings/:no`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const f = await findingFor(reply, at.run, req.params.no);
      if (!f) return reply;
      const [lines, { merged }] = await Promise.all([linesFor(at, f), branchOf(at)]);
      const out = findingOf(at.run, f, lines, merged);
      return reply.send(asLines(req) ? { lines: findingLines(out) } : out);
    } catch (err) { return done(reply, err); }
  });

  app.post<{ Params: { run: string; no: string }; Body: unknown }>(`${B}/safety/:run/findings/:no`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const { act, why } = bodyOf(req.body);
      if (act !== "dismiss" && act !== "undo" && act !== "done") return say(reply, 400, "bad_request", SAYS.bad_act);
      if (why !== undefined && (typeof why !== "string" || why.length > WHY_MAX)) return say(reply, 400, "bad_request", `Keep the reason under ${WHY_MAX} characters.`);
      const f = await findingFor(reply, at.run, req.params.no);
      if (!f) return reply;
      if (isLive(at.run.status)) return say(reply, 409, "safety_state", SAYS.while_fixing);
      if (act === "done" && f.who !== "person") return say(reply, 400, "bad_request", SAYS.not_yours);
      const from: readonly SafetyFinding["status"][] = act === "undo" ? ["dismissed", "refuted", "yours_done"] : ["open", "still_open"];
      if (!from.includes(f.status)) return say(reply, 400, "bad_request", act === "undo" ? SAYS.not_undoable : SAYS.not_dismissable);
      // The version first: a fix that starts in this moment was for the list as it was.
      const run = await store().patchRun(at.run.id, { version: at.run.version + 1 }, { if: ["ready", "checked", "stopped"], version: at.run.version });
      if (!run) return say(reply, 409, "safety_changed", SAYS.safety_changed, { v: (await store().run(at.run.id))?.version ?? at.run.version });
      const { fix } = run.cursor;
      // Back on the list of a branch that is not merged: something on it is open again, so its pull request is a draft before the list says so.
      const there = act === "undo" && !!fix && at.at?.is !== "merged" && onBranch(run, fix.branch, [{ ...f, status: "open" }]).length > 0;
      if (there) await leaveDraft(at.d, store(), run.id, { userId: at.userId, project: at.p, branch: fix!.branch });
      const status = act === "dismiss" ? "dismissed" : act === "done" ? "yours_done" : there ? "still_open" : "open";
      const kept = await store().patchFinding(run.id, f.no, { status, why: there ? f.closure?.why || BACK_ON : act === "dismiss" && typeof why === "string" ? why.trim() : "" }, { if: from });
      return reply.send({ finding: rowOf(kept ?? f), version: run.version });
    } catch (err) { return done(reply, err); }
  });

  // --- fix these

  app.post<{ Params: { run: string }; Body: unknown }>(`${B}/safety/:run/fix`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const { run, p, d, userId } = at;
      const body = bodyOf(req.body);
      if (isLive(run.status)) return busy(reply, run.id);
      if (body.v !== run.version) return say(reply, 409, "safety_changed", SAYS.safety_changed, { v: run.version });
      const findings = await store().findings(run.id);
      const again = body.picks === "look" ? toLookAgain(run, findings) : null;
      if (again && !again.length) return say(reply, 400, "no_picks", SAYS.nothing_to_look_at);
      const got = again ? { ok: again } : picked(body.picks, findings);
      if ("code" in got) return say(reply, 400, got.code, got.message);
      const rows = findings.filter((f) => got.ok.includes(f.no) && (again || fixable(f)));

      const isPublic = await publicNow({ github: d.github, repo: repoRef(d, userId, p) });
      const v = run.version + 1;
      const now = await take(store(), run, rows, isPublic);
      if (!now) return say(reply, 409, "safety_changed", SAYS.safety_changed, { v: (await store().run(run.id))?.version ?? run.version });
      try {
        const had = run.fixBranch ? await d.store.getBranch(p.id, run.fixBranch) : null;
        let branch = had && !["merged", "closed", "deleted"].includes(had.state) ? had.branch : "";
        if (!branch) {
          branch = (await createWorkBranch(d, userId, p.id, FIX_TASK, { attended: true })).branch;
          await store().patchRun(run.id, { fixBranch: branch }, { if: ["fixing"], version: v });
        }
        const budget = fixBudget({ findings: rows.length, groups: new Set(rows.map((f) => f.path)).size }, budgetMax());
        return reply.send({ jobId: await jobFor(req, now, branch, FIX_TASK, budget), findings: got.ok });
      } catch (err) {
        const jobId = await linkedTo(now);
        if (jobId) return reply.send({ jobId, findings: got.ok });
        await untake(store(), now);
        await store().patchRun(run.id, { status: run.status, cursor: run.cursor, fixJobId: run.fixJobId, version: run.version, reason: run.reason, endedAt: run.endedAt }, { if: ["fixing"], version: v });
        throw err;
      }
    } catch (err) {
      if (err instanceof SafetyBusy) return busy(reply, err.runId, SAYS.fix_running);
      return done(reply, err);
    }
  });

  // --- read the rest, and stop

  app.post<{ Params: { run: string }; Body: unknown }>(`${B}/safety/:run/carry-on`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run);
      if (!at) return reply;
      const { run, p } = at;
      if (isLive(run.status)) return busy(reply, run.id);
      if (!canCarryOn(run, await readoutFor(run))) return say(reply, 409, "nothing_left", SAYS.nothing_left);
      const files = await store().files(run.id);
      const budget = files.length || !run.estimate ? restBudget(files, budgetMax()) : auditBudget(run.estimate, budgetMax());
      const v = run.version + 1;
      // What was given up is opened again by the job itself, before it reads on (code/safety/seed.ts linked, audit.ts).
      const now = await store().patchRun(run.id, { status: "auditing", auditJobId: null, version: v, reason: "" }, { if: ["ready", "checked", "stopped"], version: run.version });
      if (!now) return say(reply, 409, "safety_changed", SAYS.safety_changed, { v: (await store().run(run.id))?.version ?? run.version });
      try {
        return reply.send({ run: run.id, jobId: await jobFor(req, now, run.branch || p.defaultBranch, AUDIT_TASK, budget) });
      } catch (err) {
        const jobId = await linkedTo(now);
        if (jobId) return reply.send({ run: run.id, jobId });
        await store().patchRun(run.id, { status: run.status, auditJobId: run.auditJobId, version: run.version, reason: run.reason, endedAt: run.endedAt }, { if: ["auditing"], version: v });
        throw err;
      }
    } catch (err) {
      if (err instanceof SafetyBusy) return busy(reply, err.runId, SAYS.fix_running);
      return done(reply, err);
    }
  });

  app.post<{ Params: { run: string }; Body: unknown }>(`${B}/safety/:run/stop`, RL, async (req, reply) => {
    try {
      const at = await runFor(req, reply, req.params.run, true);
      if (!at) return reply;
      const { run, userId } = at;
      if (!isLive(run.status)) return say(reply, 409, "safety_state", SAYS.nothing_runs);
      const jobId = run.status === "fixing" ? run.fixJobId : run.auditJobId;
      if (!jobId) return reply.send({ run: (await endRun(store(), run, "You stopped this job.", true)).id });
      await inner(req, "POST", `/v1/code/jobs/${jobId}/stop`);
      return reply.send({ run: (await settled(userId, run)).id });
    } catch (err) { return done(reply, err); }
  });
}
