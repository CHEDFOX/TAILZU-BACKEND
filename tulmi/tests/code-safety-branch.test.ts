/**
 * THE BRANCH OF A FIX, AND EVERYBODY ELSE WHO WORKS ON IT (src/code/safety/branch.ts, hold.ts): another job, PR care, Stop, the money, an undo, "Read the rest", and a pull
 * request that is closed or a branch that is deleted while nobody looks. Its pull request is ready only while a fix saw all of it hold.
 *
 * The routes are the real ones, over the rig of the fix (tests/safety-fix-rig.ts): a tap goes the whole way, and what is asked at the end is what GitHub has.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, supabase: () => null, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});
import { resetConfigForTests } from "../src/config.js";
import { addJobSpend } from "../src/code/brain/spend.js";
import { createWorkBranch } from "../src/code/projects.js";
import { ConnectorError } from "../src/connectors/state.js";
import { linesOf, pageOf } from "../src/code/safety/view.js";
import { registerCodeJobRoutes } from "../src/routes/code/codeJobs.js";
import { registerBotsCodeRoutes } from "../src/routes/bots/botsCode.js";
import { createPrCare, MemoryCareStore } from "../src/code/prcare/index.js";
import { runOn } from "../src/code/safety/branch.js";
import { BACK_ON, DONT_MERGE, MOVED_ON, noDrafts, noPull, ON_A_FIX, ONLY_THERE, SHUT, waitsWords } from "../src/code/safety/words.js";
import { ASKS, call, done, edit, fixRig, guard, handler, sent, statusOf, type FixRig, type FixRigOptions } from "./safety-fix-rig.js";
import { down } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();
const apps: FastifyInstance[] = [];
beforeEach(() => { process.env.CODE_TEAM = "false"; process.env.CODE_SAFETY = "true"; resetConfigForTests(); });
afterEach(async () => { vi.useRealTimers(); delete process.env.CODE_TEAM; delete process.env.CODE_SAFETY; resetConfigForTests(); await Promise.all(apps.splice(0).map((a) => a.close())); });

const spare = (n = 12) => Array.from({ length: n }, () => done("Did it."));
const undo = (n = 1) => edit(handler(n), `${ASKS}\n`, "");
const pullOf = (rig: FixRig, i = 0) => rig.fake.pulls(rig.repo)[i];
/** A minute and more goes by: what the server kept of GitHub is asked again. */
const later = (): void => { vi.setSystemTime(Date.now() + 2 * 60_000); };

/** The rig with the server's own routes in front of it. `held.on`: a job that is made waits. */
async function served(o: FixRigOptions = {}) {
  const rig = await fixRig(o);
  const held = { on: false };
  // A server that drives nothing by itself takes them then.
  const idle = rig.worker();
  const agent = new Proxy(rig.orch, { get: (t, k) => { const by = (k === "enqueue" && held.on ? idle : t) as any; return typeof by[k] === "function" ? by[k].bind(by) : by[k]; } });
  const app = Fastify();
  apps.push(app);
  const rateLimit = { rateLimit: { max: 10_000, timeWindow: 60_000 } };
  registerCodeJobRoutes(app, { rateLimit, code: rig.code, jobs: rig.jobs, tickEveryMs: null, pollMs: 0, agent });
  registerBotsCodeRoutes(app, { rateLimit, bots: null, code: rig.code, jobs: rig.jobs, connectors: null, media: null, artifacts: null } as never);
  await app.ready();
  const call = async (method: "GET" | "POST", url: string, payload: unknown = {}) => {
    const r = await app.inject({ method, url, headers: { authorization: "Bearer alice" }, ...(method === "POST" ? { payload: payload as object } : {}) });
    return { status: r.statusCode, body: r.json() as any };
  };
  const S = `/v1/bots/code/safety/${rig.runId}`;
  const page = async () => (await call("GET", S)).body;
  const rows = async (): Promise<string> => statusOf(await rig.findings(rig.runId));
  const tap = async (picks: unknown) => call("POST", `${S}/fix`, { v: (await rig.safety.run(rig.runId))!.version, picks });
  /** "Fix these", the whole way. */
  const fix = async (picks: unknown, turns: Parameters<typeof rig.scripts.set>[1] = []) => {
    rig.scripts.set("lead", [...turns, ...spare()]);
    const { status, body } = await tap(picks);
    if (status !== 200) throw new Error(JSON.stringify(body));
    const job = await rig.finish(body.jobId, undefined, 600);
    return { job, s: await rig.stateNow(body.jobId) };
  };
  /** An ordinary job on a branch, driven to its end. */
  const ordinary = async (branch: string, turns: Parameters<typeof rig.scripts.set>[1], budgetPaise = 40_000) => {
    const job = await rig.jobs.createJob("alice", rig.project.id, branch, "Tidy the handler", budgetPaise, { agent: true });
    rig.scripts.set("lead", [...turns, ...spare()]);
    await rig.orch.enqueue(job.id);
    return { job: await rig.finish(job.id, undefined, 600), s: await rig.stateNow(job.id) };
  };
  /** From here a job that is made waits, and the server's clock is the rig's: ten minutes on, one that nobody took is taken for lost. */
  const hold = async (): Promise<void> => { held.on = true; vi.useFakeTimers({ toFake: ["Date"], now: rig.now() }); };
  const branch = async (): Promise<string> => (await rig.safety.run(rig.runId))!.fixBranch!;
  return { rig, hold, call, S, page, rows, tap, fix, ordinary, branch };
}

// ------------------------------------------------------------- another job

describe("an ordinary job on the branch of a fix", () => {
  it("makes it a draft before it pushes, leaves it one, and what was closed waits for a new look", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:open"]);
    const body = pullOf(x.rig)!.body;
    const ready = () => x.rig.fake.calls.filter((c) => JSON.stringify(c.body ?? "").includes("markPullRequestReadyForReview")).length;
    const marked = ready();
    let atPush: boolean | undefined;
    x.rig.fake.beforeRefUpdate = () => { atPush = pullOf(x.rig)!.draft; };
    const { s } = await x.ordinary(await x.branch(), [undo()]);
    x.rig.fake.beforeRefUpdate = null;
    expect([atPush, pullOf(x.rig)!.draft, await x.rows()]).toEqual([true, true, "1:still_open 2:open"]);
    // Not for a moment either.
    expect(ready()).toBe(marked);
    expect((await x.rig.findings(x.rig.runId))[0]).toMatchObject({ why: MOVED_ON, closure: { state: "unsure", why: MOVED_ON } });
    expect(s.report!.text).toContain(ON_A_FIX);
    expect(s.report!.text).not.toContain("when you are happy");
    // What the fix says of itself is not written over with what this job says of it.
    expect(pullOf(x.rig)!.body).toBe(body);
    const page = await x.page();
    expect(page.notes).toContain(waitsWords(1));
    expect(page.can.look).toBe(true);
  });

  it("\"Look at it again\" makes it ready when it holds, with nobody sent to work", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    await x.ordinary(await x.branch(), [edit("README.md", "A small desk.", "A small, tidy desk.")]);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([true, "1:still_open 2:open"]);
    const lines = (await x.call("GET", `${x.S}?as=lines`)).body;
    expect(JSON.stringify(lines)).toContain("fix:look");
    const turns = x.rig.seen.length;
    const { s } = await x.fix("look");
    expect(x.rig.seen.length).toBe(turns);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:open"]);
    expect((await x.rig.findings(x.rig.runId))[0]!.closure!.sha).toBe(x.rig.fake.head(x.rig.repo, await x.branch()));
    expect(s.safety!.clean).toBeTruthy();
    expect((await x.page()).can.look).toBeUndefined();
    expect((await x.tap("look")).status).toBe(200);
  });

  it("and goes to work on it when it does not hold any more", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    await x.ordinary(await x.branch(), [undo()]);
    const { s } = await x.fix("look", [guard(1)]);
    // Looked at first: the work was the round after a look, and not the job's own.
    expect(s.safety!.round).toBe(1);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:open"]);
    expect(x.rig.fake.files(x.rig.repo, await x.branch())[handler(1)]).toContain(ASKS);
  });

  it("there is nothing to look at again while something on it is open", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1, 2], [guard(1)]);
    expect([await x.rows(), (await x.page()).can.look]).toEqual(["1:closed 2:still_open", undefined]);
    expect(await x.tap("look")).toMatchObject({ status: 400, body: { code: "no_picks" } });
  });

  it("is a draft when that job runs out of money, fails, or is taken back", async () => {
    const x = await served({ findings: [1] });
    await x.fix([1], [guard(1)]);
    const { job } = await x.ordinary(await x.branch(), [edit("README.md", "A small desk.", "A tidy desk.")]);
    // The person marks it ready by hand, and takes the job back.
    pullOf(x.rig)!.draft = false;
    await x.rig.safety.patchFinding(x.rig.runId, 1, { status: "closed", why: "" });
    const steps = (await x.call("GET", `/v1/code/jobs/${job.id}/checkpoints`)).body.checkpoints;
    await x.call("POST", `/v1/code/jobs/${job.id}/rewind`, { toStep: steps?.[0]?.step ?? 0 });
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([true, "1:still_open"]);
  });

  it("asks nothing and changes nothing on a branch that holds no fix", async () => {
    const x = await served({ findings: [1] });
    const { branch } = await createWorkBranch(x.rig.d, "alice", x.rig.project.id, "Tidy the handler");
    const reads = vi.spyOn(x.rig.safety, "ofProject");
    const { s } = await x.ordinary(branch, [edit("README.md", "A small desk.", "A tidy desk.")]);
    expect(pullOf(x.rig)).toMatchObject({ head: branch, draft: false });
    expect(s.report!.text).toContain("when you are happy");
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it("goes on when the list of checks can't be read, and not on a branch with a name of ours", async () => {
    const broken = { ofProject: async () => { throw new Error("no table"); } } as never;
    expect(await runOn(broken, "p", "tailzu/tidy-the-handler-1a2b")).toBeNull();
    await expect(runOn(broken, "p", "tailzu/project-upkeep-1a2b")).rejects.toThrow("no table");
  });
});

// ----------------------------------------------------------------- PR care

const PERMS = { contents: "write", pull_requests: "write", metadata: "read", checks: "read", statuses: "read", actions: "read" };
const HOLE = "Any signed-in user could read other people's items by id; now only the owner can.";
function careOf(rig: FixRig) {
  const care = createPrCare({
    code: rig.code, jobs: rig.jobs, agent: rig.orch, store: new MemoryCareStore(), call: rig.model.call as never, jobStore: rig.jobStore, worklog: rig.worklog, now: rig.now, log: rig.log as never, notify: () => {},
  } as never)!;
  const on = (branch: string) => ({ number: 1, head: { ref: branch, repo: { id: rig.repo.id } }, base: { ref: "main", repo: { id: rig.repo.id } } });
  const repository = { id: rig.repo.id, full_name: rig.repo.fullName };
  const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) { await care.idle(); await rig.orch.tick(); await rig.orch.idle(); await care.sweep(); } await care.idle(); };
  return {
    opened: async (branch: string) => { care.onEvent("pull_request", { action: "opened", number: 1, pull_request: on(branch), repository, sender: { login: "alice", type: "User" } }); await settle(); },
    asked: async (branch: string) => { care.onEvent("pull_request_review_comment", { action: "created", pull_request: on(branch), comment: { user: { login: "sam", type: "User" } }, repository, sender: { login: "sam", type: "User" } }); await settle(); },
    red: async (branch: string) => { care.onEvent("check_run", { action: "completed", check_run: { check_suite: { head_branch: branch }, pull_requests: [on(branch)] }, repository, sender: { login: "github-actions[bot]", type: "Bot" } }); await settle(); },
  };
}

describe("PR care on the branch of a fix", () => {
  for (const isPublic of [true, false]) it(`answers a question with nothing of what was wrong (${isPublic ? "public" : "private"})`, async () => {
    const x = await served({ findings: [1, 2], isPublic, installPermissions: PERMS });
    await x.fix([1], [guard(1), done(HOLE)]);
    // And an ordinary job on it wrote down what it saw there.
    await x.ordinary(await x.branch(), [edit("README.md", "A small desk.", "A tidy desk."), done(HOLE)]);
    const care = careOf(x.rig);
    const logs: string[] = [];
    // The model says what it was given; and once what it thinks up for itself.
    x.rig.model.json.on("care.review", (i: unknown) => { const t = JSON.stringify(i); logs.push(t); return { kind: "question", summary: "Why", reply: logs.length === 1 ? HOLE : "It keeps the list in order." }; });
    await care.opened(await x.branch());
    x.rig.fake.setPermission(x.rig.repo, "sam", "write");
    const one = x.rig.fake.addThread(x.rig.repo, 1, { user: "sam", body: "Why is this line needed?", path: handler(1), line: 5 });
    await care.asked(await x.branch());
    const said = () => x.rig.fake.threadsOf(x.rig.repo, 1).find((t) => t.id === one.id)!.comments.map((c) => c.body);
    expect(logs[0]).not.toMatch(/could read|other people/);
    expect(said()[1]).toBe("The details of this change are in X0 Bot.");
    const words = [...said(), ...x.rig.fake.conversationOf(x.rig.repo, 1).map((c) => c.body)].join("\n");
    expect(words).not.toMatch(/could read|other people/);
  });

  it("does not make it ready with a fix of the checks that takes the guard out", async () => {
    const x = await served({ findings: [1, 2], installPermissions: PERMS });
    await x.fix([1], [guard(1)]);
    const branch = await x.branch();
    const care = careOf(x.rig);
    await care.opened(branch);
    const run = x.rig.fake.addCheckRun(x.rig.repo, x.rig.fake.head(x.rig.repo, branch)!, { name: "test", conclusion: "failure", title: "1 test failed", summary: "read1 answers 403" });
    x.rig.fake.setJobLog(run.id, "FAIL src/m1/read.test.ts > read1 gives the item\nAssertionError: expected 403 to be 200\n ❯ src/m1/read.ts:5:3\nTests  1 failed (1)\n##[error]Process completed with exit code 1.");
    x.rig.scripts.set("lead", [undo(), ...spare(6)]);
    await care.red(branch);
    expect(x.rig.fake.files(x.rig.repo, branch)[handler(1)]).not.toContain(ASKS);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([true, "1:still_open 2:open"]);
  });
});

// ----------------------------------------------------------- it went away

describe("a fix that went away without going in", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("a pull request closed by the person: the page has it open again, and it can be picked", async () => {
    const x = await served({ findings: [1, 2, 3] });
    await x.fix([1, 2], [guard(1), guard(2)]);
    expect((await x.page()).headline).toBe("2 look closed and 1 not picked yet.");
    const v = (await x.rig.safety.run(x.rig.runId))!.version;
    pullOf(x.rig)!.state = "closed";
    later();
    const page = await x.page();
    expect([await x.rows(), page.headline.includes("closed"), page.prUrl]).toEqual(["1:open 2:open 3:open", false, undefined]);
    expect(page.notes).toContain(SHUT.closed);
    expect((await x.rig.findings(x.rig.runId)).every((f) => f.closure === null || f.closure === undefined)).toBe(true);
    // A yes to the list as it was starts nothing.
    expect(await x.call("POST", `${x.S}/fix`, { v, picks: [3] })).toMatchObject({ status: 409, body: { code: "safety_changed" } });
    const old = await x.branch();
    await x.fix([1], [guard(1)]);
    expect([await x.rows(), await x.branch() === old, pullOf(x.rig, 1)!.draft]).toEqual(["1:closed 2:open 3:open", false, false]);
    expect((await x.page()).notes).not.toContain(SHUT.closed);
  });

  it("a branch that was deleted, asked before the next fix and not after a minute", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    await x.page();
    const old = await x.branch();
    pullOf(x.rig)!.state = "closed";
    x.rig.fake.git.get(x.rig.repo.id)!.refs.delete(`heads/${old}`);
    // The page was read a moment ago. The tap asks anew.
    expect((await x.tap([2])).status).toBe(409);
    expect(await x.rows()).toBe("1:open 2:open");
    await x.fix([1, 2], [guard(1), guard(2)]);
    expect([await x.rows(), await x.branch() === old]).toEqual(["1:closed 2:closed", false]);
  });

  it("a branch with no pull request that is gone", async () => {
    const x = await served({ findings: [1, 2] });
    x.rig.fake.noDrafts = true;
    await x.fix([1], [guard(1)]);
    x.rig.fake.git.get(x.rig.repo.id)!.refs.delete(`heads/${await x.branch()}`);
    later();
    expect([(await x.page()).notes.includes(SHUT.gone), await x.rows()]).toEqual([true, "1:open 2:open"]);
  });

  it("one that was merged keeps what it closed, and the next fix has a branch of its own", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    Object.assign(pullOf(x.rig)!, { state: "closed", merged: true });
    later();
    expect((await x.page()).groups.flatMap((g: any) => g.rows).map((r: any) => r.status)).toEqual(["merged", "open"]);
    expect(await x.rows()).toBe("1:closed 2:open");
    const old = await x.branch();
    x.rig.scripts.set("lead", [guard(2), ...spare()]);
    expect((await x.tap([2])).status).toBe(200);
    expect(await x.branch()).not.toBe(old);
  });

  it("GitHub not saying is not a branch that is gone", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    later();
    x.rig.d.github.getPull = async () => { throw new ConnectorError("failed", "GitHub is down."); };
    await x.page();
    expect(await x.rows()).toBe("1:closed 2:open");
  });

  it("what came with it is nowhere, and a server that dies in the middle does the rest the next time", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    const run = (await x.rig.safety.run(x.rig.runId))!;
    await x.rig.safety.patchRun(run.id, { cursor: { ...run.cursor, fix: { ...run.cursor.fix!, picks: "1", added: "2" } } });
    await x.rig.safety.patchFinding(run.id, 2, { status: "still_open", why: "It came with the fix." });
    pullOf(x.rig)!.state = "closed";
    later();
    const patch = x.rig.safety.patchFinding.bind(x.rig.safety);
    let n = 0;
    x.rig.safety.patchFinding = async (...a) => { if (++n === 2) throw new Error("the power went"); return patch(...a); };
    expect((await x.call("GET", x.S)).status).toBeGreaterThanOrEqual(500);
    x.rig.safety.patchFinding = patch;
    later();
    await x.page();
    const list = await x.rig.findings(run.id);
    expect(list.map((f) => [f.status, f.why])).toEqual([["open", ""], ["refuted", ONLY_THERE]]);
  });
});

// --------------------------------------------------------------- no drafts

describe("a repo that has no draft pull requests", () => {
  it("a fix ends with its work on the branch, and says what to do", async () => {
    const x = await served({ findings: [1, 2, 3] });
    x.rig.fake.noDrafts = true;
    const { job, s } = await x.fix([1, 2], [guard(1), guard(2)]);
    expect([job.state, x.rig.fake.pulls(x.rig.repo).length, await x.rows()]).toEqual(["done", 0, "1:closed 2:closed 3:open"]);
    const branch = await x.branch();
    expect(s.report!.text).toContain(noDrafts(branch));
    expect(s.report!.text).not.toMatch(/ready for review|Something went wrong/);
    expect((await x.page()).notes).toContain(noPull(branch));
  });

  it("an ordinary job does too, and goes on with one that a person opened by hand", async () => {
    const x = await served({ findings: [1] });
    x.rig.fake.noDrafts = true;
    const { branch } = await createWorkBranch(x.rig.d, "alice", x.rig.project.id, "Tidy the handler");
    const one = await x.ordinary(branch, [edit("README.md", "A small desk.", "A tidy desk.")]);
    expect([one.job.state, one.s.report!.text.includes(noDrafts(branch)), one.s.report!.text.includes("Something went wrong")]).toEqual(["done", true, false]);
  });
});

// ---------------------------------------------------------- Stop and money

describe("somebody marks it ready while a job is at work", () => {
  /** A fix that left one open: its pull request is a draft. */
  const halfDone = async () => { const x = await served({ findings: [1, 2, 3] }); await x.fix([1, 2], [guard(1)]); expect(pullOf(x.rig)!.draft).toBe(true); return x; };

  /** The next fix has begun, somebody marks the pull request ready, and then what is given happens. */
  const working = async (x: Awaited<ReturnType<typeof served>>, then: (id: string) => Promise<unknown>) => {
    await x.hold();
    x.rig.scripts.set("lead", [guard(2), ...spare()]);
    const id = (await x.tap([2])).body.jobId as string;
    let on = false;
    await x.rig.advance(id, x.rig.worker(), async () => {
      if (on || (await x.rig.safety.run(x.rig.runId))!.cursor.was) return;
      on = true;
      expect(pullOf(x.rig)!.draft).toBe(true);
      pullOf(x.rig)!.draft = false;
      await then(id);
    });
    expect(on).toBe(true);
    return id;
  };

  for (const [how, stop] of [["the page", ""], ["the job", "stop"], ["the list of jobs", "cancel"]] as const) it(`then Stop from ${how}: a draft again`, async () => {
    const x = await halfDone();
    const id = await working(x, async (job) => expect((await x.call("POST", stop ? `/v1/code/jobs/${job}/${stop}` : `${x.S}/stop`)).status).toBe(200));
    expect([(await x.rig.jobNow(id)).state, pullOf(x.rig)!.draft]).toEqual(["cancelled", true]);
  });

  it("then Stop, and GitHub will not make it a draft, or can't be asked: the page says not to merge it", async () => {
    const x = await halfDone();
    await working(x, async () => { x.rig.fake.refuseDraft = true; await x.call("POST", `${x.S}/stop`); });
    expect((await x.page()).notes).toContain(DONT_MERGE);
    const y = await halfDone();
    await working(y, async () => { y.rig.d.github.findOpenPull = async () => { throw new ConnectorError("failed", "GitHub is down."); }; await y.call("POST", `${y.S}/stop`); });
    expect((await y.rig.safety.run(y.rig.runId))!.cursor.fix!.stuck).toBe(true);
  });

  it("then the money is out: a draft again", async () => {
    const x = await halfDone();
    await x.hold();
    const id = (await x.tap([2])).body.jobId as string;
    x.rig.scripts.set("lead", [() => { pullOf(x.rig)!.draft = false; void addJobSpend(x.rig.jobStore as never, id, 100_000); return call("read_file", { path: "README.md" }); }, ...spare()]);
    await x.rig.orch.enqueue(id);
    await x.rig.finish(id);
    expect([(await x.rig.jobNow(id)).state, pullOf(x.rig)!.draft]).toEqual(["waiting_for_you", true]);
  });

  for (const [what, turn] of [["no model answers", () => down()], ["it breaks three times", () => { throw new Error("nobody planned for this"); }]] as const) it(`then ${what} and it fails: a draft again`, async () => {
    const x = await halfDone();
    await x.hold();
    x.rig.scripts.set("lead", Array.from({ length: 12 }, (_, i) => () => { if (!i) pullOf(x.rig)!.draft = false; return turn() as never; }));
    const id = (await x.tap([2])).body.jobId as string;
    await x.rig.orch.enqueue(id);
    await x.rig.finish(id);
    expect([(await x.rig.jobNow(id)).state, pullOf(x.rig)!.draft]).toEqual(["failed", true]);
  });

  it("then the job has a question: a draft again while it waits", async () => {
    const x = await halfDone();
    await x.hold();
    x.rig.scripts.set("lead", [() => { pullOf(x.rig)!.draft = false; return call("ask_user", { question: "Which of the two?", options: ["One", "Two"] }); }, ...spare()]);
    const id = (await x.tap([2])).body.jobId as string;
    await x.rig.orch.enqueue(id);
    await x.rig.finish(id);
    expect([(await x.rig.jobNow(id)).state, pullOf(x.rig)!.draft]).toEqual(["waiting_for_you", true]);
  });

  it("Stop works with the switch off, for what is going and nothing else", async () => {
    const x = await served({ findings: [1] });
    await x.hold();
    x.rig.scripts.set("lead", spare());
    const { body } = await x.tap([1]);
    process.env.CODE_SAFETY = "false";
    resetConfigForTests();
    expect((await x.call("GET", x.S)).status).toBe(404);
    expect((await x.call("POST", `${x.S}/stop`)).status).toBe(200);
    expect([(await x.rig.jobNow(body.jobId)).state, (await x.rig.safety.run(x.rig.runId))!.status]).toEqual(["cancelled", "checked"]);
    expect(await x.call("POST", `${x.S}/stop`)).toMatchObject({ status: 404, body: { code: "safety_off" } });
  });
});

describe("a fix that is stopped before its first step", () => {
  it("gives its picks back as they were, and the branch does not answer for them", async () => {
    const x = await served({ findings: [1, 2, 3] });
    await x.fix([1, 2], [guard(1)]);
    const was = (await x.rig.findings(x.rig.runId)).map((f) => [f.no, f.status, f.why]);
    const picks = (await x.rig.safety.run(x.rig.runId))!.cursor.fix!.picks;
    await x.hold();
    await x.tap([2, 3]);
    expect(await x.rows()).toBe("1:closed 2:fixing 3:fixing");
    await x.call("POST", `${x.S}/stop`);
    await x.page();
    expect((await x.rig.findings(x.rig.runId)).map((f) => [f.no, f.status, f.why])).toEqual(was);
    expect((await x.rig.safety.run(x.rig.runId))!.cursor).toMatchObject({ fix: { picks } });
    expect((await x.rig.safety.run(x.rig.runId))!.cursor.was).toBeUndefined();
  });

  it("and a pull request that was ready is as ready as it was", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    await x.hold();
    await x.tap([2]);
    await x.call("POST", `${x.S}/stop`);
    await x.page();
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:open"]);
  });

  it("a job that goes on writing after its findings were put right does not take them back", async () => {
    const x = await served({ findings: [1] });
    await x.hold();
    x.rig.scripts.set("lead", [guard(1), ...spare()]);
    const id = (await x.tap([1])).body.jobId;
    const read = x.rig.safety.findings.bind(x.rig.safety);
    let n = 0;
    x.rig.safety.findings = async (run) => { const list = await read(run); if (!n++) await x.rig.safety.patchFinding(run, 1, { status: "still_open", why: "You stopped the fix." }); return list; };
    await x.rig.orch.enqueue(id);
    await x.rig.finish(id);
    expect([await x.rows(), (await x.rig.findings(x.rig.runId))[0]!.why]).toEqual(["1:still_open", "You stopped the fix."]);
  });

  it("what a stopped job wrote after it was put right does not stay", async () => {
    const x = await served({ findings: [1, 2] });
    await x.rig.safety.patchRun(x.rig.runId, { status: "checked", cursor: { fix: { branch: "tailzu/project-upkeep-1a2b", picks: "1" } } });
    await x.rig.safety.patchFinding(x.rig.runId, 1, { status: "fixing" });
    await x.page();
    expect(await x.rows()).toBe("1:still_open 2:open");
  });
});

// ------------------------------------------------- the list, and what is on it

describe("what the branch answers for", () => {
  it("one put back on the list: a draft again before the list says so, and it is still open", async () => {
    const x = await served({ findings: [1, 2, 3] });
    await x.fix([1, 2], [guard(1)]);
    await x.call("POST", `${x.S}/findings/2`, { act: "dismiss" });
    await x.fix([3], [guard(3)]);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:dismissed 3:closed"]);
    // GitHub can't be asked: the list stays as it is.
    const find = x.rig.d.github.findOpenPull.bind(x.rig.d.github);
    x.rig.d.github.findOpenPull = async () => { throw new ConnectorError("failed", "GitHub is down."); };
    expect((await x.call("POST", `${x.S}/findings/2`, { act: "undo" })).status).toBeGreaterThanOrEqual(400);
    expect(await x.rows()).toBe("1:closed 2:dismissed 3:closed");
    x.rig.d.github.findOpenPull = find;
    const { finding } = (await x.call("POST", `${x.S}/findings/2`, { act: "undo" })).body;
    expect([pullOf(x.rig)!.draft, await x.rows(), finding.status]).toEqual([true, "1:closed 2:still_open 3:closed", "still_open"]);
  });

  it("one that was never picked there goes back to where it was", async () => {
    const x = await served({ findings: [1, 2, 3] });
    await x.fix([1], [guard(1)]);
    await x.call("POST", `${x.S}/findings/3`, { act: "dismiss" });
    await x.call("POST", `${x.S}/findings/3`, { act: "undo" });
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:open 3:open"]);
    expect(BACK_ON).not.toBe("");
  });

  it("not what \"Read the rest\" found later: nobody said it came with the fix, and it holds nothing up", async () => {
    const x = await served({ findings: [1, 2] });
    await x.fix([1], [guard(1)]);
    const [one] = await x.rig.findings(x.rig.runId);
    await x.rig.safety.putFindings(x.rig.runId, [{ ...one!, fp: `${one!.fp.slice(0, -4)}beef`, path: "src/db.ts", line: 1, lineTo: 1 }]);
    expect(await x.rows()).toBe("1:closed 2:open 3:open");
    await x.fix([2], [guard(2)]);
    expect([pullOf(x.rig)!.draft, await x.rows()]).toEqual([false, "1:closed 2:closed 3:open"]);
    expect((await x.rig.findings(x.rig.runId))[2]!.why).toBe("");
  });

  it("\"Don't merge\" stays through whatever the page shows, until GitHub has a draft", async () => {
    const x = await served({ findings: [1, 2, 3] });
    await x.fix([1], [guard(1)]);
    x.rig.fake.refuseDraft = true;
    await x.fix([2]);
    expect((await x.page()).notes).toContain(DONT_MERGE);
    for (const status of ["starting", "auditing"] as const) {
      await x.rig.safety.patchRun(x.rig.runId, { status, reason: "" });
      const page = pageOf({ project: { id: "p", name: "app", branch: "main", isPublic: false }, run: (await x.rig.safety.run(x.rig.runId))!, findings: [], readout: null });
      expect([page.headline, JSON.stringify(linesOf(page))].every((t) => t.includes(DONT_MERGE))).toBe(true);
    }
    await x.rig.safety.patchRun(x.rig.runId, { status: "checked" });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      later();
      pullOf(x.rig)!.draft = true;
      expect((await x.page()).notes).not.toContain(DONT_MERGE);
    } finally { vi.useRealTimers(); }
  });
});

it("nothing of what was wrong goes to GitHub from an ordinary job there", async () => {
  const x = await served({ findings: [1, 2] });
  await x.fix([1], [guard(1)]);
  await x.ordinary(await x.branch(), [edit("README.md", "A small desk.", "A tidy desk."), done(HOLE)]);
  expect(sent(x.rig)).not.toMatch(/could read|other people/);
});
