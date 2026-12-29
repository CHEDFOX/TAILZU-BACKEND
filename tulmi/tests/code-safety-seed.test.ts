/**
 * HOW A JOB OF /safety STARTS (src/code/safety/seed.ts, jobs/router.ts createJob, POST /v1/code/jobs with `safetyRun`): through the real route, over the real router.
 *
 * Who may start one and when, that two starts are one job and a start at a new version is a new one, that only a job that reads may be on the default
 * branch, and that a server which does not know the phase fails the job and touches nothing.
 */
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.CODE_SAFETY = "true";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
});
// Whoever the test says is calling: the token is the user id; none is nobody.
vi.mock("../src/auth/supabase.js", async (orig) => ({
  ...await orig<typeof import("../src/auth/supabase.js")>(),
  resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; },
}));

import { stateOf, type Phase } from "../src/code/agent/types.js";
import { createWorkBranch } from "../src/code/projects.js";
import { auditState, AUDIT_TASK, FIX_TASK, fixState } from "../src/code/safety/seed.js";
import { isSafetyPhase } from "../src/code/safety/types.js";
import { resetConfigForTests } from "../src/config.js";
import { Guard } from "../src/guard/index.js";
import { registerCodeJobRoutes } from "../src/routes/code/codeJobs.js";
import { noNetwork } from "./no-network.js";
import { flawPlaces, placeOfFinding, safetyRig, type SafetyRig } from "./safety-rig.js";

noNetwork();
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const NOBODY = "00000000-0000-4000-8000-000000000000";
const apps: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => { process.env.CODE_SAFETY = "true"; delete process.env.CODE_SAFETY_USERS; resetConfigForTests(); await Promise.all(apps.splice(0).map((a) => a.close())); });

async function door(rig: SafetyRig) {
  const app = Fastify();
  registerCodeJobRoutes(app, { rateLimit: RL, code: rig.code, jobs: rig.jobs, tickEveryMs: null, pollMs: 0, agent: rig.orch, guard: new Guard() });
  await app.ready();
  // A job that was handed over is taken up at once: the server is stopped with the test.
  apps.push(app, { close: () => rig.orch.stop() });
  const post = async (body: Record<string, unknown>, user: string | null = "alice") => {
    const res = await app.inject({ method: "POST", url: "/v1/code/jobs", ...(user ? { headers: { authorization: `Bearer ${user}` } } : {}), payload: { projectId: rig.project.id, branch: "main", task: "whatever the caller says", ...body } });
    return { status: res.statusCode, body: res.json() as any };
  };
  const get = async (id: string) => (await app.inject({ method: "GET", url: `/v1/code/jobs/${id}`, headers: { authorization: "Bearer alice" } })).json() as any;
  const rewind = async (id: string, user = "alice") => {
    const res = await app.inject({ method: "POST", url: `/v1/code/jobs/${id}/rewind`, headers: { authorization: `Bearer ${user}` }, payload: { toStep: 0 } });
    return { status: res.statusCode, body: res.json() as any };
  };
  return { post, get, rewind };
}
const jobsOf = async (rig: SafetyRig): Promise<number> => (await rig.jobs.listJobs("alice")).length;

describe("POST /v1/code/jobs with safetyRun", () => {
  it("makes the job of a check, on the default branch, and the job does the whole check", async () => {
    const rig = await safetyRig();
    const { post, get } = await door(rig);
    const run = await rig.newRun();
    const res = await post({ safetyRun: run.id, safetyV: run.version, budgetPaise: 20_000 });
    expect(res.status).toBe(200);
    expect(res.body.job).toMatchObject({ branch: "main", task: AUDIT_TASK });
    const id = res.body.job.id as string;
    expect(await rig.safety.run(run.id)).toMatchObject({ status: "auditing", auditJobId: id });
    expect((await rig.jobNow(id)).budgetPaise).toBe(20_000);
    expect(await get(id)).toMatchObject({ safety: { run: run.id, kind: "audit" } });
    expect((await rig.finish(id)).state).toBe("done");
    expect(await rig.safety.run(run.id)).toMatchObject({ status: "ready", partial: false });
    expect((await rig.findings(run.id)).filter((f) => f.status === "open" && f.who === "xode").map(placeOfFinding).sort()).toEqual(flawPlaces());
    expect(rig.fake.branches(rig.repo)).toEqual(["main"]);
  });

  it("refuses a run of someone else, of another project, one nobody has, and one in the wrong state, and makes no job for it", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const mine = await rig.newRun();
    const estimate = mine.estimate!;
    const theirs = await rig.safety.createRun({ userId: "mallory", projectId: "00000000-0000-4000-8000-0000000000b1", branch: "main", isPublic: false, estimate });
    const other = await rig.safety.createRun({ userId: "alice", projectId: "00000000-0000-4000-8000-0000000000b2", branch: "main", isPublic: false, estimate });
    for (const id of [theirs.id, other.id, NOBODY]) expect(await post({ safetyRun: id, safetyV: 0 }), id).toMatchObject({ status: 404 });
    // Mallory cannot have Alice's either, not even by naming her project.
    expect((await post({ safetyRun: mine.id, safetyV: mine.version }, "mallory")).status).toBe(404);
    expect((await post({ safetyRun: mine.id, safetyV: mine.version }, null)).status).toBe(401);
    // Not at the version it is at, and not on another branch.
    expect(await post({ safetyRun: mine.id, safetyV: mine.version + 3 })).toMatchObject({ status: 409, body: { code: "safety_state" } });
    expect((await post({ safetyRun: mine.id, safetyV: mine.version, branch: "dev" })).status).toBe(400);
    for (const status of ["ready", "checked", "stopped"] as const) {
      const now = (await rig.safety.run(mine.id))!;
      const set = (await rig.safety.patchRun(mine.id, { status }, { if: [now.status], version: now.version }))!;
      expect(await post({ safetyRun: mine.id, safetyV: set.version }), status).toMatchObject({ status: 409, body: { code: "safety_state" } });
    }
    for (const body of [{ safetyRun: "x" }, { safetyRun: 4 }, { safetyRun: mine.id, safetyV: "1" }, { safetyRun: mine.id, safetyV: -1 }]) expect((await post(body)).status).toBe(400);
    expect(await jobsOf(rig)).toBe(0);
  });

  it("two starts at once are one job", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const run = await rig.newRun();
    const body = { safetyRun: run.id, safetyV: run.version };
    const [a, b] = await Promise.all([post(body), post(body)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.job.id).toBe(b.body.job.id);
    expect(await jobsOf(rig)).toBe(1);
  });

  it("and past the door, side by side with different words, one is the job and the other is called off", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const run = await rig.newRun();
    const got = await Promise.all([post({ safetyRun: run.id, safetyV: run.version, budgetPaise: 9_000 }), post({ safetyRun: run.id, safetyV: run.version, budgetPaise: 9_001 })]);
    const won = got.filter((x) => x.status === 200);
    expect(won).toHaveLength(1);
    const live = (await rig.jobs.listJobs("alice")).filter((j) => j.state !== "cancelled");
    expect(live.map((j) => j.id)).toEqual([won[0]!.body.job.id]);
    expect((await rig.safety.run(run.id))!.auditJobId).toBe(live[0]!.id);
  });

  it("starts nothing while the switch is off, or on for others only, though the run is there", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const run = await rig.newRun();
    const start = () => post({ safetyRun: run.id, safetyV: run.version });
    process.env.CODE_SAFETY = "false";
    resetConfigForTests();
    expect(await start()).toMatchObject({ status: 404, body: { code: "safety_off" } });
    Object.assign(process.env, { CODE_SAFETY: "true", CODE_SAFETY_USERS: "bob" });
    resetConfigForTests();
    expect(await start()).toMatchObject({ status: 404, body: { code: "safety_off" } });
    expect(await jobsOf(rig)).toBe(0);
    expect(await rig.safety.run(run.id)).toMatchObject({ status: "starting", auditJobId: null });
    process.env.CODE_SAFETY_USERS = "bob, alice";
    resetConfigForTests();
    expect((await start()).status).toBe(200);
  });

  it("a check's job cannot be rewound: it would go on as ordinary work, on the default branch", async () => {
    const rig = await safetyRig({ jobMode: "freeform" });
    const { rewind } = await door(rig);
    const { job } = await rig.begin({ by: rig.worker() });
    const was = await rig.jobNow(job.id);
    expect(await rewind(job.id)).toMatchObject({ status: 409, body: { code: "cannot_rewind" } });
    expect(await rig.jobNow(job.id)).toEqual(was);
    // Somebody else's is not there at all.
    expect((await rewind(job.id, "bob")).status).toBe(404);
    // And over, it still cannot.
    await rig.finish(job.id);
    expect((await rewind(job.id)).body.code).toBe("cannot_rewind");
  });

  it("the fixing of what a check found cannot be rewound either: half of it back would leave a list that calls closed what is open again", async () => {
    const rig = await safetyRig();
    const { rewind } = await door(rig);
    const state = fixState({ runId: (await rig.newRun()).id, picks: [1], now: Date.now() });
    const { branch } = await createWorkBranch(rig.d, "alice", rig.project.id, FIX_TASK);
    const fix = await rig.jobs.createJob("alice", rig.project.id, branch, FIX_TASK, undefined, { agentState: state as unknown as Record<string, unknown> });
    const was = await rig.jobNow(fix.id);
    const got = await rewind(fix.id);
    expect(got).toMatchObject({ status: 409, body: { code: "cannot_rewind" } });
    expect(got.body.message).toContain("Close its pull request");
    expect(await rig.jobNow(fix.id)).toEqual(was);
  });

  it("the same start again within 30 seconds, at a new version, is a new job", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const run = await rig.newRun();
    const first = await post({ safetyRun: run.id, safetyV: run.version });
    await rig.jobs.cancelJob(first.body.job.id);
    const was = (await rig.safety.run(run.id))!;
    const now = (await rig.safety.patchRun(run.id, { status: "auditing", auditJobId: null, version: was.version + 1 }, { if: ["auditing"], version: was.version }))!;
    const second = await post({ safetyRun: run.id, safetyV: now.version });
    expect(second.status).toBe(200);
    expect(second.body.job.id).not.toBe(first.body.job.id);
    expect((await rig.safety.run(run.id))!.auditJobId).toBe(second.body.job.id);
  });

  it("a check taken up again goes through the same door, and the job itself opens what was given up", async () => {
    const rig = await safetyRig();
    const { post } = await door(rig);
    const { run, job } = await rig.begin({ budgetPaise: 900 });
    await rig.finish(job.id);
    const half = (await rig.safety.run(run.id))!;
    expect(half).toMatchObject({ status: "ready", partial: true });
    const live = (await rig.safety.patchRun(run.id, { status: "auditing", auditJobId: null, version: half.version + 1 }, { if: ["ready"], version: half.version }))!;
    const res = await post({ safetyRun: run.id, safetyV: live.version, budgetPaise: 20_000 });
    expect(res.status).toBe(200);
    expect((await rig.finish(res.body.job.id)).state).toBe("done");
    expect(await rig.safety.run(run.id)).toMatchObject({ status: "ready", partial: false, sha: half.sha });
  });

  it("a fix starts on its own branch, with what was picked, and not without a pick", async () => {
    const rig = await safetyRig();
    const { post, get } = await door(rig);
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    const { branch } = await createWorkBranch(rig.d, "alice", rig.project.id, FIX_TASK);
    const was = (await rig.safety.run(run.id))!;
    const now = (await rig.safety.patchRun(run.id, { status: "fixing", fixJobId: null, fixBranch: branch, version: was.version + 1 }, { if: ["ready"], version: was.version }))!;
    expect(await post({ safetyRun: run.id, safetyV: now.version, branch })).toMatchObject({ status: 409, body: { code: "safety_state" } });
    const picks = (await rig.findings(run.id)).filter((f) => f.status === "open" && f.who === "xode").slice(0, 2).map((f) => f.no);
    for (const no of picks) await rig.safety.patchFinding(run.id, no, { status: "fixing" }, { if: ["open"] });
    // The default branch is not where anything is fixed.
    expect((await post({ safetyRun: run.id, safetyV: now.version, branch: "main" })).status).toBe(400);
    const res = await post({ safetyRun: run.id, safetyV: now.version, branch, budgetPaise: 5_000 });
    expect(res.status).toBe(200);
    expect(res.body.job).toMatchObject({ branch, task: FIX_TASK });
    expect((await rig.safety.run(run.id))!.fixJobId).toBe(res.body.job.id);
    expect(await get(res.body.job.id)).toMatchObject({ safety: { run: run.id, kind: "fix" } });
    expect(stateOf((await rig.jobNow(res.body.job.id)).checkpoint)!.safety).toMatchObject({ kind: "fix", runId: run.id, picks: [...picks].sort((a, b) => a - b) });
  });
});

describe("the state a job starts with", () => {
  it("is of the phase safety, holds numbers and no words of a finding, and an audit can never mark a pull request ready", () => {
    const a = auditState("r", 5);
    expect(isSafetyPhase(a.phase)).toBe(true);
    expect(a).toMatchObject({ task: AUDIT_TASK, mode: "freeform", readyDenied: true, startedAt: 5, safety: { v: 1, kind: "audit", runId: "r" } });
    const f = fixState({ runId: "r", picks: [9, 2, 4], now: 5 });
    expect(f).toMatchObject({ task: FIX_TASK, safety: { kind: "fix", step: "setup", picks: [2, 4, 9], round: 0 } });
    expect(f.readyDenied).toBeUndefined();
  });
});

describe("a job that only reads", () => {
  it("is made on the default branch and on no other, and any other job still needs a branch of ours", async () => {
    const rig = await safetyRig();
    const make = (branch: string, o: { readOnly?: boolean }) => rig.jobs.createJob("alice", rig.project.id, branch, "x", undefined, o);
    expect((await make("main", { readOnly: true })).branch).toBe("main");
    const { branch } = await createWorkBranch(rig.d, "alice", rig.project.id, "a piece of work");
    for (const other of [branch, "dev"]) await expect(make(other, { readOnly: true }), other).rejects.toMatchObject({ code: "bad_request" });
    for (const other of ["main", "dev"]) await expect(make(other, {}), other).rejects.toBeInstanceOf(Error);
    expect((await make(branch, {})).branch).toBe(branch);
  });

  it("a phase this server does not know fails the job and changes no file", async () => {
    const rig = await safetyRig();
    const state = { ...auditState("r", rig.now()), phase: "safety2" as unknown as Phase };
    const job = await rig.jobs.createJob("alice", rig.project.id, "main", AUDIT_TASK, 5_000, { readOnly: true, agentState: state as never });
    await rig.orch.enqueue(job.id);
    expect((await rig.finish(job.id)).state).toBe("failed");
    expect(rig.fake.branches(rig.repo)).toEqual(["main"]);
    expect(rig.fake.commitCount(rig.repo)).toBe(1);
    expect(rig.reader.calls).toHaveLength(0);
    expect(rig.runner.runs).toEqual([]);
  });

  it("a job of the phase that lost what it was for ends, and is not taken for ordinary work", async () => {
    const rig = await safetyRig();
    const { safety: _s, ...state } = auditState("r", rig.now());
    const job = await rig.jobs.createJob("alice", rig.project.id, "main", AUDIT_TASK, 5_000, { readOnly: true, agentState: state as never });
    await rig.orch.enqueue(job.id);
    const over = await rig.finish(job.id);
    expect(over.state).toBe("failed");
    expect(rig.fake.commitCount(rig.repo)).toBe(1);
  });
});
