/**
 * /safety's routes (src/routes/bots/botsCodeSafety.ts) and the doors beside them (botsCode.ts start, replan, change; botsXode.ts say, work):
 * who gets in, a check started once, a yes to the list as it was seen, what is put right when a job died, and that nothing of ours leaves with an answer.
 *
 * GitHub is tests/github-fake.ts. The job routes are a stand-in that makes a job as the real one does (code/safety/seed.ts) and moves it only when told.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.OPENAI_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.STT_PROVIDER = "groq";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, supabase: () => null, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { appKeys, FakeGithub } = await import("./github-fake.js");
const { fakeCall } = await import("./work-fixtures.js");
const { createCode } = await import("../src/code/index.js");
const { MemoryCodeStore } = await import("../src/code/store.js");
const { MemoryThreadStore } = await import("../src/code/chat/threads.js");
const { resetConfigForTests } = await import("../src/config.js");
const { ConnectorError } = await import("../src/connectors/state.js");
const { newFile, close, giveUp, reopen } = await import("../src/code/safety/ledger.js");
const { seedFor, SafetyNotWaiting } = await import("../src/code/safety/seed.js");
const { MemorySafetyStore, setSafetyStoreForTests } = await import("../src/code/safety/store.js");
const { registerBotsCodeRoutes } = await import("../src/routes/bots/botsCode.js");
const { registerXodeFlowRoutes } = await import("../src/routes/bots/botsXode.js");
type SafetyRun = import("../src/code/safety/types.js").SafetyRun;
type NewFinding = import("../src/code/safety/types.js").NewFinding;
type CodeJob = import("../src/code/jobs/types.js").CodeJob;

const KEYS = appKeys();
const RL = { rateLimit: { max: 10_000, timeWindow: 60_000 } };
const NOBODY = "99999999-9999-4999-8999-999999999999";
const MIN = 60_000;
const FILES = { "src/orders/read.ts": Array.from({ length: 60 }, (_, i) => `const line${i + 1} = ${i};`).join("\n"), "src/pay.ts": "export const pay = 1;\n", "README.md": "# shop" };

const finding = (path: string, line: number, o: Partial<NewFinding> = {}): NewFinding => ({
  fp: `f9a4be7f${createHash("sha256").update(`${path}:${line}`).digest("hex").slice(0, 24)}`, cls: "auth.object", severity: "now", confidence: "confirmed", reach: "anyone", gain: "others_data", path, line, lineTo: line, blobSha: "", spanHash: "span-marker",
  title: `Someone else's data can be reached in ${path.split("/").pop()}`, how: "They change the number.", impact: "Every order.", evidence: "Nothing compares the owner.", fix: "Look it up by owner.", must: "Only owners.",
  trail: [], touches: [path], by: "model", finder: "finder-model/one", judge: "judge-model/two", who: "xode", steps: [], ...o,
});

beforeEach(() => {
  process.env.CODE_SAFETY = "true";
  delete process.env.CODE_SAFETY_USERS;
  resetConfigForTests();
});

async function rig(o: { files?: Record<string, string>; private?: boolean; empty?: boolean; org?: boolean } = {}) {
  const fake = new FakeGithub(KEYS);
  const store = new MemoryCodeStore(() => fake.clock.t);
  const code = createCode({
    store, webhookSecret: null, app: { slug: "t", clientId: fake.appClientId, clientSecret: fake.clientSecret, privateKey: KEYS.privateKeyPem }, oauth: null, oauthEnabled: false,
    fetchFn: fake.fetchFn, now: () => fake.clock.t,
  });
  // An organization's repo is theirs only while GitHub says they can write to it; one on their own account always is.
  const owner = o.org ? "acme" : "alice";
  if (o.org) fake.addInstall(101, "acme", { type: "Organization", selection: "all" });
  else fake.addInstall(101, "alice");
  const repo = fake.addRepo(101, `${owner}/shop-api`, { files: o.files ?? FILES, private: o.private ?? true, ...(o.empty ? { empty: true } : {}) });
  await store.upsertInstallation("alice", { installationId: 101, accountLogin: owner, accountType: o.org ? "Organization" : "User", repositorySelection: "all", githubUserId: 77, githubLogin: "alice" });
  if (o.org) fake.setPermission(repo, "alice", "write");
  const project = await store.createProject("alice", { installationId: 101, repoId: repo.id, fullName: repo.fullName, defaultBranch: "main", private: o.private ?? true, linkKind: "app" } as never);

  const safety = new MemorySafetyStore();
  setSafetyStoreForTests(safety);
  const app = Fastify();
  const jobs = new Map<string, CodeJob>();
  const made: Array<Record<string, unknown>> = [];
  const next: { status?: number; body?: unknown; crash?: boolean; unlinked?: boolean } = {};
  const job = (id: string): CodeJob => { const j = jobs.get(id); if (!j) throw new ConnectorError("not_found", "No such job"); return j; };
  const router = {
    job: async (_u: string, id: string) => job(id), listJobs: async () => [...jobs.values()],
    cancelJob: async (id: string, reason = "You stopped this job.") => { Object.assign(job(id), { state: "cancelled", reason }); return job(id); },
  };
  app.post<{ Body: Record<string, any> }>("/v1/code/jobs", async (req, reply) => {
    const b = req.body;
    made.push(b);
    if (next.status) return reply.code(next.status).send(next.body);
    if (!b.safetyRun) return reply.send({ job: { id: "plain" } });
    try {
      const seed = await seedFor({ store: safety, userId: req.headers.authorization!.slice(7), projectId: b.projectId, branch: b.branch, runId: b.safetyRun, v: b.safetyV, now: Date.now() });
      const id = `${String(jobs.size + 1).padStart(8, "0")}-0000-4000-8000-000000000000`;
      jobs.set(id, { id, userId: "alice", projectId: b.projectId, branch: b.branch, task: seed.task, state: "queued", reason: "", agent: true, createdAt: Date.now(), updatedAt: Date.now(), checkpoint: {} } as never);
      if (!next.unlinked) await seed.linked(id);
      if (next.crash) return reply.code(500).send({ message: "boom" });
      return reply.send({ job: { id } });
    } catch (err) {
      if (err instanceof SafetyNotWaiting) return reply.code(409).send({ code: "safety_state", message: err.message });
      throw err;
    }
  });
  app.get<{ Params: { id: string } }>("/v1/code/jobs/:id", async (req) => ({ job: job(req.params.id), steps: [], safety: { run: "r", kind: "audit" } }));
  app.post<{ Params: { id: string } }>("/v1/code/jobs/:id/stop", async (req) => { await router.cancelJob(req.params.id); return { ok: true }; });
  app.get("/v1/you/usage", async () => ({ usage: { plan: { id: "elite", paid: true }, month: { used: 0.2 } } }));
  const threads = new MemoryThreadStore();
  const model = fakeCall();
  const deps = { rateLimit: RL, bots: null, code, jobs: router, connectors: null, media: null, artifacts: null } as never;
  registerBotsCodeRoutes(app, deps);
  registerXodeFlowRoutes(app, deps, { threads, call: model.call, answer: async () => ({ text: "talk", next: [] }) });
  await app.ready();
  const call = async (method: "GET" | "POST", url: string, payload?: unknown, user: string | null = "alice") => {
    const r = await app.inject({ method, url: `/v1/bots/code${url}`, ...(user ? { headers: { authorization: `Bearer ${user}` } } : {}), ...(method === "POST" ? { payload: (payload ?? {}) as object } : {}) });
    return { status: r.statusCode, body: r.json() as any, text: r.body };
  };
  const P = `/projects/${project.id}/safety`;

  /** A check that has ended, with these findings, and its three files: one read, one given up, one for the rules. */
  const ended = async (list: NewFinding[] = [finding("src/orders/read.ts", 41), finding("src/pay.ts", 1, { severity: "soon" }), finding("src/pay.ts", 2, { cls: "secret.code", who: "person", steps: ["Make a new key."] })], patch: Partial<SafetyRun> = {}) => {
    const run = await safety.createRun({ userId: "alice", projectId: project.id, branch: "main", isPublic: false, estimate: { files: 3, chars: 4000, calls: 5, minutes: 6, paise: 4321 } });
    await safety.putFindings(run.id, list);
    const files = ["src/orders/read.ts", "src/pay.ts"].map((path) => ({ ...newFile(run.id, { path, type: "blob", sha: "a".repeat(40), size: 500 }), swept: true, heat: 1 as const }));
    for (const f of files) f.lens = { access: { need: 1, done: [], depth: null, by: [] } } as never;
    close(files[0]!, "access" as never, 0, { model: "reader-model/three", depth: "once", unsure: [] });
    giveUp(files, "not_reached");
    await safety.putFiles(run.id, files);
    return (await safety.patchRun(run.id, { status: "ready", stage: "settle", sha: "c".repeat(40), version: 2, auditJobId: null, ...patch }))!;
  };
  return { fake, repo, code, store, safety, project, jobs, made, next, call, P, ended, threads, model, app };
}
type Rig = Awaited<ReturnType<typeof rig>>;
/** The first step of a fix, as its job takes it: its picks are worked on from here (fix.ts). */
const begins = async (r: Rig, id: string): Promise<void> => {
  const { was: _w, ...cursor } = (await r.safety.run(id))!.cursor;
  await r.safety.patchRun(id, { cursor });
};
const start = async (r: Rig) => (await r.call("POST", r.P)).body as { run: string; jobId: string };

describe("who gets in", () => {
  it("nobody without a sign-in, nobody it is not on for, and nobody else's", async () => {
    const r = await rig();
    const run = await r.ended();
    const S = `/safety/${run.id}`;
    const all: Array<["GET" | "POST", string]> = [
      ["GET", r.P], ["POST", r.P], ["GET", S], ["GET", `${S}/coverage`], ["GET", `${S}/findings/1`], ["POST", `${S}/findings/1`], ["POST", `${S}/fix`], ["POST", `${S}/carry-on`], ["POST", `${S}/stop`],
    ];
    for (const [m, u] of all) {
      expect((await r.call(m, u, {}, null)).status, u).toBe(401);
      expect(await r.call(m, u, {}, "bob"), u).toMatchObject({ status: 404, body: { code: "not_found" } });
    }
    process.env.CODE_SAFETY_USERS = "someone-else"; resetConfigForTests();
    for (const [m, u] of all) expect(await r.call(m, u), u).toMatchObject({ status: 404, body: { code: "safety_off", message: "This isn't switched on yet." } });
    process.env.CODE_SAFETY_USERS = "someone-else, alice"; resetConfigForTests();
    expect((await r.call("GET", S)).status).toBe(200);
    process.env.CODE_SAFETY = "false"; resetConfigForTests();
    for (const [m, u] of all) expect((await r.call(m, u)).body.code, u).toBe("safety_off");
    expect(r.made).toHaveLength(0);
  });

  it("a run of their own in a project that is gone, a made-up run, a made-up number", async () => {
    const r = await rig();
    const run = await r.ended();
    expect((await r.call("GET", `/safety/${NOBODY}`)).status).toBe(404);
    expect((await r.call("GET", "/safety/nonsense")).status).toBe(404);
    expect((await r.call("GET", `/safety/${run.id}/findings/77`)).body.message).toBe("There is no number 77 in this check.");
    const other = await r.safety.createRun({ userId: "alice", projectId: NOBODY, branch: "main", isPublic: false, estimate: run.estimate! });
    expect((await r.call("GET", `/safety/${other.id}`)).status).toBe(404);
  });

  it("access taken away between two reads: refused, and not one word of a finding", async () => {
    const r = await rig({ org: true });
    const run = await r.ended();
    expect((await r.call("GET", `/safety/${run.id}`)).text).toContain("Someone else's data");
    r.fake.setPermission(r.repo, "alice", "read");
    // A write asks GitHub again at once; a read within ten minutes.
    const post = await r.call("POST", `/safety/${run.id}/findings/1`, { act: "dismiss" });
    expect(post).toMatchObject({ status: 403, body: { code: "no_access", message: "You no longer have access to this repo on GitHub." } });
    r.fake.clock.t += 11 * MIN;
    for (const u of [r.P, `/safety/${run.id}`, `/safety/${run.id}/coverage`, `/safety/${run.id}/findings/1`, `/safety/${run.id}/findings/1?as=lines`]) {
      const got = await r.call("GET", u);
      expect(got.status, u).toBe(403);
      expect(got.text).not.toMatch(/orders|data|number/i);
    }
    expect((await r.safety.finding(run.id, 1))!.status).toBe("open");
  });
});

describe("starting a check", () => {
  it("says what it would read, spends nothing, and answers 502 when GitHub cannot be reached", async () => {
    const r = await rig();
    const page = await r.call("GET", r.P);
    expect(page.body).toMatchObject({ state: "new", can: { start: true }, project: { name: "shop-api", branch: "main", isPublic: false }, estimate: { files: 3 } });
    expect(page.body.headline).toMatch(/^I'll read all of shop-api: 3 files, about \d+ minutes?, .* of this month's usage\. I only read the code\. I never touch your live site\.$/);
    const lines = await r.call("GET", `${r.P}?as=lines`);
    expect(lines.body.choices.map((c: any) => c.id)).toEqual(["start", "later"]);
    expect(r.made).toHaveLength(0);
    expect(await r.safety.latest(r.project.id)).toBeNull();

    const down = await rig();
    await down.call("GET", `/safety/${(await down.ended()).id}`);
    const github = (await import("../src/code/github.js")).GithubApp.prototype;
    const spy = vi.spyOn(github, "snapshotTree").mockRejectedValue(new ConnectorError("network", "GitHub can't be reached."));
    expect((await down.call("GET", `${down.P}?again=1`)).status).toBe(502);
    spy.mockRestore();
  });

  it("starts once: the second press gets the run that is going", async () => {
    const r = await rig();
    const got = await r.call("POST", r.P);
    expect(got.status).toBe(200);
    expect(r.made[0]).toMatchObject({ projectId: r.project.id, branch: "main", task: "Check this project for weak spots", safetyRun: got.body.run, safetyV: 1 });
    expect(r.made[0]!.budgetPaise).toBeGreaterThanOrEqual(2500);
    expect(await r.call("POST", r.P)).toMatchObject({ status: 409, body: { code: "safety_running", run: got.body.run } });
    const page = await r.call("GET", r.P);
    expect(page.body).toMatchObject({ state: "auditing", run: { id: got.body.run, jobId: got.body.jobId }, can: { stop: true, start: false } });
    expect(page.body.steps.map((s: any) => s.state)).toEqual(["now", "next", "next", "next", "next"]);
    // "Again" while one is going shows the one that is going.
    expect((await r.call("GET", `${r.P}?again=1`)).body.state).toBe("auditing");
    // Two presses in the same moment.
    const x = await rig();
    expect((await Promise.all([x.call("POST", x.P), x.call("POST", x.P)])).map((y) => y.status).sort()).toEqual([200, 409]);
    expect(x.made).toHaveLength(1);
  });

  it("a start the month refuses passes the refusal on, and leaves the page as it was", async () => {
    const r = await rig();
    r.next.status = 429; r.next.body = { code: "quota_exceeded", message: "You've reached this month's limit." };
    expect(await r.call("POST", r.P)).toMatchObject({ status: 429, body: { code: "quota_exceeded", message: "You've reached this month's limit." } });
    expect((await r.safety.latest(r.project.id))!.status).toBe("stopped");
    expect((await r.call("GET", r.P)).body.state).toBe("new");
    r.next.status = undefined;
    expect((await r.call("POST", r.P)).status).toBe(200);
  });

  it("a start that broke is said; one that broke after it had its job goes on", async () => {
    const r = await rig();
    r.next.status = 500; r.next.body = { message: "boom" };
    expect((await r.call("POST", r.P)).status).toBe(500);
    expect((await r.call("GET", r.P)).body).toMatchObject({ state: "stopped", headline: "I couldn't run the check. Try again later.", can: { carryOn: true } });
    r.next.status = undefined; r.next.crash = true;
    const got = await r.call("POST", r.P);
    expect(got).toMatchObject({ status: 200, body: { jobId: expect.any(String) } });
    expect((await r.safety.run(got.body.run))!.status).toBe("auditing");
  });

  it("a project with no code in it has nothing to start", async () => {
    for (const o of [{ empty: true }, { files: { "logo.png": "x" } }]) {
      const r = await rig(o);
      expect((await r.call("GET", r.P)).body).toMatchObject({ headline: "There is no code to read yet.", can: { start: false } });
      expect(await r.call("POST", r.P)).toMatchObject({ status: 409, body: { code: "no_code" } });
      expect(r.made).toHaveLength(0);
    }
  });

  it("a repo made public since it was connected is public from the start of a check and of a fix", async () => {
    const r = await rig();
    r.repo.private = false;
    const { run } = await start(r);
    expect((await r.safety.run(run))!.isPublic).toBe(true);
    const two = await rig();
    const old = await two.ended();
    two.repo.private = false;
    await two.call("POST", `/safety/${old.id}/fix`, { v: 2, picks: [1] });
    expect((await two.call("GET", `/safety/${old.id}`)).body.project.isPublic).toBe(true);
  });
});

describe("fixing", () => {
  it("takes picks as words, as numbers and as ticks, and makes one job on one branch", async () => {
    for (const picks of ["1 2", "1-2", "all", "now and 2", [1, 2], { "1": true, "2": true, "3": false }]) {
      const r = await rig();
      const run = await r.ended();
      const got = await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks });
      expect(got, JSON.stringify(picks)).toMatchObject({ status: 200, body: { findings: [1, 2] } });
      const now = (await r.safety.run(run.id))!;
      expect(now).toMatchObject({ status: "fixing", version: 3, fixJobId: got.body.jobId });
      expect(now.fixBranch).toMatch(/^tailzu\/project-upkeep/);
      expect(r.made[0]).toMatchObject({ branch: now.fixBranch, task: "Project upkeep", safetyV: 3 });
      expect((await r.safety.findings(run.id)).map((f) => f.status)).toEqual(["fixing", "fixing", "open"]);
    }
  });

  it("a yes to a list that changed since changes nothing", async () => {
    const r = await rig();
    const run = await r.ended();
    const set = await r.call("POST", `/safety/${run.id}/findings/2`, { act: "dismiss", why: "only our app calls it" });
    expect(set.body).toMatchObject({ version: 3, finding: { status: "dismissed", statusWords: "You set this aside: only our app calls it." } });
    expect(await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks: [1] })).toMatchObject({ status: 409, body: { code: "safety_changed", v: 3 } });
    expect(r.made).toHaveLength(0);
    expect((await r.call("POST", `/safety/${run.id}/fix`, { v: 3, picks: [1] })).status).toBe(200);
  });

  it("says no in words: nothing picked, no such number, only the person's, too many", async () => {
    const r = await rig();
    const run = await r.ended([...Array.from({ length: 41 }, (_, i) => finding("src/a.ts", i + 1)), finding("src/pay.ts", 2, { cls: "secret.code", who: "person" })]);
    const fix = async (picks: unknown) => (await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks })).body;
    for (const none of ["", "maybe", [], {}, { "1": false }, null, ["1"]]) expect(await fix(none), JSON.stringify(none)).toMatchObject({ code: "no_picks" });
    expect(await fix("1 99")).toMatchObject({ code: "no_picks", message: "There is no number 99 in this check." });
    expect(await fix([42])).toMatchObject({ code: "nothing_for_xode", message: "These are yours to do. The steps are on each one." });
    expect(await fix("all")).toMatchObject({ code: "too_many" });
    expect((await r.safety.run(run.id))!).toMatchObject({ status: "ready", version: 2 });
  });

  it("puts everything back when the job cannot be made", async () => {
    const r = await rig();
    const run = await r.ended();
    r.next.status = 429; r.next.body = { code: "quota_exceeded", message: "Out." };
    expect((await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks: [1] })).status).toBe(429);
    expect((await r.safety.run(run.id))!).toMatchObject({ status: "ready", version: 2, fixJobId: null });
    expect((await r.safety.finding(run.id, 1))!.status).toBe("open");
    r.next.status = undefined;
    const branch = (await r.safety.run(run.id))!.fixBranch;
    expect((await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks: [1] })).status).toBe(200);
    expect((await r.safety.run(run.id))!.fixBranch).toBe(branch);
  });

  it("goes on with its branch in a second round, and takes a new one once that is merged", async () => {
    const r = await rig();
    const run = await r.ended();
    await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks: [1] });
    const first = (await r.safety.run(run.id))!.fixBranch;
    await r.safety.patchFinding(run.id, 1, { status: "still_open" });
    await r.safety.patchRun(run.id, { status: "checked", version: 4 });
    await r.call("POST", `/safety/${run.id}/fix`, { v: 4, picks: [1] });
    expect((await r.safety.run(run.id))!.fixBranch).toBe(first);
    await r.safety.patchFinding(run.id, 1, { status: "still_open" });
    await r.safety.patchRun(run.id, { status: "checked", version: 6 });
    await r.store.setBranchState(r.project.id, first, "merged");
    await r.call("POST", `/safety/${run.id}/fix`, { v: 6, picks: [1] });
    expect((await r.safety.run(run.id))!.fixBranch).not.toBe(first);
  });

  it("an old check's fix waits for the one that is going", async () => {
    const r = await rig();
    const old = await r.ended();
    const { run } = await start(r);
    expect(await r.call("POST", `/safety/${old.id}/fix`, { v: 2, picks: [1] })).toMatchObject({ status: 409, body: { code: "safety_running", run } });
    expect((await r.safety.finding(old.id, 1))!.status).toBe("open");
    expect((await r.safety.run(old.id))!.version).toBe(2);
  });
});

describe("reading the rest, and stopping", () => {
  it("carries on with what was given up, and has nothing left once it was all read or is no longer kept", async () => {
    const r = await rig();
    const run = await r.ended();
    expect((await r.call("GET", `/safety/${run.id}`)).body.can.carryOn).toBe(true);
    const got = await r.call("POST", `/safety/${run.id}/carry-on`);
    expect(got).toMatchObject({ status: 200, body: { run: run.id } });
    expect((await r.safety.run(run.id))!).toMatchObject({ status: "auditing", auditJobId: got.body.jobId, version: 3, reason: "" });
    expect(r.made[0]).toMatchObject({ branch: "main", safetyV: 3 });

    const read = await rig();
    const all = await read.ended();
    const files = await read.safety.files(all.id);
    reopen(files);
    for (const f of files) for (const [lens, m] of Object.entries(f.lens)) for (let w = 0; w < m!.need; w++) close(f, lens as never, w, { model: "reader-model/three", depth: "once", unsure: [] });
    await read.safety.putFiles(all.id, files);
    expect(await read.call("POST", `/safety/${all.id}/carry-on`)).toMatchObject({ status: 409, body: { code: "nothing_left" } });

    const gone = await rig();
    const bare = await gone.safety.createRun({ userId: "alice", projectId: gone.project.id, branch: "main", isPublic: false, estimate: all.estimate! });
    await gone.safety.patchRun(bare.id, { status: "ready", sha: "c".repeat(40) });
    expect((await gone.call("POST", `/safety/${bare.id}/carry-on`)).body.code).toBe("nothing_left");
  });

  it("stops the check that is going, once", async () => {
    const r = await rig();
    const { run } = await start(r);
    expect(await r.call("POST", `/safety/${run}/stop`)).toMatchObject({ status: 200, body: { run } });
    expect((await r.call("GET", r.P)).body).toMatchObject({ state: "stopped", can: { again: true } });
    expect((await r.call("GET", r.P)).body.headline).toMatch(/^Stopped\./);
    expect(await r.call("POST", `/safety/${run}/stop`)).toMatchObject({ status: 409, body: { code: "safety_state", message: "Nothing is going right now." } });
  });
});

describe("a check whose job died", () => {
  it("ended without a word: the check stopped, and the job's own reason stays with us", async () => {
    const r = await rig();
    const { run, jobId } = await start(r);
    Object.assign(r.jobs.get(jobId)!, { state: "failed", reason: "TypeError: vendor/some-model timed out" });
    const page = await r.call("GET", r.P);
    expect(page.body).toMatchObject({ state: "stopped", headline: "I couldn't run the check. Try again later." });
    expect(page.text).not.toMatch(/TypeError|vendor/);
    expect((await r.safety.run(run))!.status).toBe("stopped");
  });

  it("never linked, and made but not handed over: after ten minutes, and not before", async () => {
    const r = await rig();
    r.next.unlinked = true;
    const { run } = await start(r);
    expect((await r.call("GET", r.P)).body.state).toBe("starting");
    const real = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(real + 11 * MIN);
    try { expect((await r.call("GET", r.P)).body.state).toBe("stopped"); } finally { clock.mockRestore(); }
    expect((await r.safety.run(run))!.status).toBe("stopped");

    const two = await rig();
    const s = await start(two);
    two.jobs.get(s.jobId)!.agent = false as never;
    expect((await two.call("GET", two.P)).body.state).toBe("auditing");
    two.jobs.get(s.jobId)!.createdAt -= 11 * MIN;
    expect((await two.call("GET", two.P)).body.state).toBe("stopped");
    expect(two.jobs.get(s.jobId)!.state).toBe("cancelled");
  });

  it("a fix that ended early: what it did not get to is still open, and says so", async () => {
    const r = await rig();
    const run = await r.ended();
    const { body } = await r.call("POST", `/safety/${run.id}/fix`, { v: 2, picks: [1, 2] });
    await begins(r, run.id);
    await r.safety.patchFinding(run.id, 1, { status: "closed", closure: { state: "closed", how: "model", sha: "d".repeat(40), why: "", at: 1 } });
    Object.assign(r.jobs.get(body.jobId)!, { state: "failed", reason: "out of retries" });
    const page = (await r.call("GET", `/safety/${run.id}`)).body;
    expect(page).toMatchObject({ state: "checked", headline: "1 looks closed and 1 still open." });
    expect(page.groups.flatMap((g: any) => g.rows).map((x: any) => x.statusWords)).toEqual(["Looks closed on the branch: another model tried and couldn't get back in. Read the change, then merge it.", "Still open. The fix ended before this was done."]);
  });

  it("a check that was carried on is not ended by the job it had before", async () => {
    const r = await rig();
    const { run, jobId } = await start(r);
    await r.call("POST", `/safety/${run}/stop`);
    const again = await r.call("POST", `/safety/${run}/carry-on`);
    expect(again.body.jobId).not.toBe(jobId);
    expect(r.jobs.get(jobId)!.state).toBe("cancelled");
    expect((await r.call("GET", r.P)).body).toMatchObject({ state: "auditing", run: { jobId: again.body.jobId } });
  });
});

describe("one finding", () => {
  it("shows its lines from the commit that was read; a file that is gone still has its page", async () => {
    const r = await rig();
    const { repoRef } = await import("../src/code/projects.js");
    const tree = await r.code.github!.snapshotTree(repoRef({ store: r.store, github: r.code.github!, approvals: r.code.approvals, oauth: null } as never, "alice", r.project), "main");
    const blobSha = tree.entries.find((e) => e.path === "src/orders/read.ts")!.sha;
    const run = await r.ended([finding("src/orders/read.ts", 41, { blobSha }), finding("src/gone.ts", 3, { blobSha: "a".repeat(40) }), finding(".env", 1, { blobSha, cls: "secret.file", who: "person" })], { sha: tree.headSha });
    const shown = (await r.call("GET", `/safety/${run.id}/findings/1`)).body;
    expect(shown.lines.map((l: any) => l.n)).toEqual([38, 39, 40, 41, 42, 43, 44]);
    expect(shown.lines.find((l: any) => l.hit)).toEqual({ n: 41, text: "const line41 = 40;", hit: true });
    const gone = await r.call("GET", `/safety/${run.id}/findings/2`);
    expect(gone).toMatchObject({ status: 200, body: { lines: null, linesWhy: "This file is not there any more.", row: { no: 2, at: "src/gone.ts:3" }, how: "They change the number." } });
    expect((await r.call("GET", `/safety/${run.id}/findings/3`)).body).toMatchObject({ lines: null, linesWhy: "I don't show these lines: they hold a key." });
    const lines = await r.call("GET", `/safety/${run.id}/findings/1?as=lines`);
    expect(lines.body.lines.join("\n")).toContain("HOW SOMEONE GETS IN");
  });

  it("is the person's to mark: set aside and back, and done only on what is theirs", async () => {
    const r = await rig();
    const run = await r.ended([finding("src/a.ts", 1), finding("src/pay.ts", 2, { cls: "secret.code", who: "person" }), finding("ci.yml", 3, { cls: "infra.config", who: "person" })]);
    const act = async (no: number, body: unknown) => r.call("POST", `/safety/${run.id}/findings/${no}`, body);
    expect((await act(1, { act: "close" })).status).toBe(400);
    expect((await act(1, { act: "done" })).status).toBe(400);
    expect((await act(1, { act: "undo" })).status).toBe(400);
    expect((await act(1, { act: "dismiss", why: "x".repeat(201) })).status).toBe(400);
    expect((await act(1, { act: "dismiss" })).body.finding.status).toBe("dismissed");
    expect((await act(1, { act: "undo" })).body).toMatchObject({ version: 4, finding: { status: "open", statusWords: "" } });
    expect((await act(2, { act: "done" })).body.finding).toMatchObject({ status: "yours_done", statusWords: "You said this is done. I can't check it from here." });
    expect((await act(3, { act: "done" })).body.finding.statusWords).toBe("You said this is done. The next check looks again.");
    await r.call("POST", `/safety/${run.id}/fix`, { v: 6, picks: [1] });
    expect(await act(3, { act: "undo" })).toMatchObject({ status: 409, body: { code: "safety_state" } });
  });
});

describe("merged", () => {
  it("says merged only when what was merged is what was checked", async () => {
    const r = await rig();
    const run = await r.ended();
    const github = (await import("../src/code/github.js")).GithubApp.prototype;
    const sha = "d".repeat(40);
    await r.store.addBranch({ projectId: r.project.id, branch: "tailzu/project-upkeep-1a2b", task: "Project upkeep", baseSha: "a".repeat(40) });
    await r.store.setBranchPr(r.project.id, "tailzu/project-upkeep-1a2b", 7, "https://github.com/alice/shop-api/pull/7");
    await r.store.setBranchState(r.project.id, "tailzu/project-upkeep-1a2b", "merged");
    await r.safety.patchRun(run.id, { status: "checked", fixBranch: "tailzu/project-upkeep-1a2b", fixJobId: NOBODY });
    await r.safety.patchFinding(run.id, 1, { status: "closed", closure: { state: "closed", how: "model", sha, why: "", at: 1 } });
    await r.safety.patchFinding(run.id, 2, { status: "closed", closure: { state: "closed", how: "rule", sha: "e".repeat(40), why: "", at: 1 } });
    const pull = vi.spyOn(github, "getPull").mockResolvedValue({ state: "merged", headSha: sha } as never);
    try {
      const page = (await r.call("GET", `/safety/${run.id}`)).body;
      expect(page.groups.flatMap((g: any) => g.rows).map((x: any) => [x.status, x.statusWords])).toEqual([["merged", "Merged."], ["merged_changed", "Merged, but it changed after I checked."]]);
      expect(page.can.again).toBe(true);
      expect((await r.safety.finding(run.id, 1))!.status).toBe("closed");
    } finally { pull.mockRestore(); }
  });
});

describe("what was read", () => {
  it("comes a page at a time, all of it or only what was missed", async () => {
    const r = await rig();
    const run = await r.ended();
    const S = `/safety/${run.id}/coverage`;
    const page = (await r.call("GET", S)).body;
    expect(page).toMatchObject({ page: 1, pages: 1 });
    expect(page.files.map((f: any) => f.path)).toEqual(["src/orders/read.ts", "src/pay.ts"]);
    expect(page.classes).toHaveLength(37);
    expect((await r.call("GET", `${S}?only=gaps`)).body.files.map((f: any) => f.path)).toContain("src/pay.ts");
    expect((await r.call("GET", `${S}?page=2&as=lines`)).body.lines[0]).toMatch(/^I read /);
    for (const q of ["page=0", "page=x", "only=all"]) expect((await r.call("GET", `${S}?${q}`)).status, q).toBe(400);
  });
});

describe("nothing of ours leaves", () => {
  it("no amount, no fingerprint, no model's name, in any answer", async () => {
    const r = await rig();
    const preview = await r.call("GET", r.P);
    const run = await r.ended();
    const S = `/safety/${run.id}`;
    const got = [preview, ...(await Promise.all([r.P, `${r.P}?again=1`, `${r.P}?as=lines`, S, `${S}?as=lines`, `${S}/coverage`, `${S}/coverage?as=lines`, `${S}/findings/1`, `${S}/findings/1?as=lines`].map((u) => r.call("GET", u)))),
      await r.call("POST", `${S}/findings/1`, { act: "dismiss" }), await r.call("POST", `${S}/findings/1`, { act: "undo" }), await r.call("POST", `${S}/fix`, { v: 4, picks: [1] }), await r.call("GET", S)];
    const walk = (v: unknown, at: string): void => {
      if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`));
      if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          expect(k, at).not.toMatch(/paise|usd|cost|budget|price|^fp$|spanHash|model|finder|judge|runner|blob|reason|userId/i);
          walk(x, `${at}.${k}`);
        }
      }
    };
    for (const g of got) {
      expect(g.status).toBe(200);
      walk(g.body, "");
      expect(g.text).not.toMatch(/-model\/|f9a4be7f|span-marker|4321|[$₹]/);
    }
  });
});

describe("the other doors", () => {
  it("start with /safety, and a change or a new plan on a check's job, lead to the page", async () => {
    const r = await rig();
    const { jobId } = await start(r);
    const no = { status: 409, body: { code: "open_safety", message: "Open the safety check from the project's page." } };
    expect(await r.call("POST", "/start", { projectId: r.project.id, task: " /safety " })).toMatchObject(no);
    expect(await r.call("POST", `/jobs/${jobId}/replan`, { change: "do it better" })).toMatchObject(no);
    expect(await r.call("POST", `/jobs/${jobId}/change`, { text: "do it better" })).toMatchObject(no);
    expect(r.made).toHaveLength(1);
    expect(r.jobs.get(jobId)!.state).toBe("queued");
  });

  it("/safety in the chat opens the page with no model and no plan; other words are talk", async () => {
    const r = await rig();
    const T = "33333333-3333-4333-8333-333333333333";
    const flow = (what: string, text: string, user = "alice") => r.call("POST", `/flow/${r.project.id}/${what}`, { thread: T, text }, user);
    expect(await flow("say", "/safety")).toMatchObject({ status: 200, body: { answer: "Opening the safety check.", next: [], changed: false, safety: true } });
    expect(await flow("work", "/Safety ")).toMatchObject({ status: 200, body: { kind: "safety", say: "Opening the safety check.", safety: true } });
    expect(await flow("say", "/safety", "bob")).toMatchObject({ status: 404, body: { code: "not_found" } });
    expect(r.model.calls).toHaveLength(0);
    // With words around it, or switched off, it is a message like any other: this chat has no plan yet.
    expect((await flow("say", "what does /safety do?")).body.code).toBe("no_plan");
    process.env.CODE_SAFETY = "false"; resetConfigForTests();
    expect((await flow("say", "/safety")).body.code).toBe("no_plan");
    expect((await flow("work", "/safety")).body.code).toBe("no_work");
  });
});
