/**
 * EVERYTHING THE WORKFLOWS AND THE CRON REACH FOR, IN ONE PLACE THAT A TEST CAN REPLACE.
 *
 * The Workflows (agentJob.ts, buildBrain.ts) and the cron (cron.ts) are thin: what they do for a job is ask a PORT:
 *
 *   AgentPort    advance a job one step (tulmi's AgentOrchestrator.advance), or end it with a report
 *   BrainPort    check whether a brain build is still wanted, and run it
 *   TickPort     the router's ticker (leases, steps out on GitHub, jobs waiting for a place), the agent's hand-back of claims
 *                that ran out, and the jobs nobody is driving
 *
 * `buildWorld` makes the real ones from the shared code in ../tulmi/src, over Supabase, GitHub and the model. The tests
 * `setWorld` fakes of the three, so a Workflow's own logic (its steps, its waits, its retries) runs for real in Miniflare while
 * the loop, the database, GitHub and the model are scripted.
 */
import { createCompareHook } from "../../tulmi/src/artifacts/compare.js";
import { ArtifactService } from "../../tulmi/src/artifacts/service.js";
import { ArtifactDataShotStore, shootDepsFromConfig, shootProblem, shootUrl, signShotPath } from "../../tulmi/src/artifacts/shots.js";
import { BlobJobShots, signJobShotPath } from "../../tulmi/src/code/agent/jobShots.js";
import { artifactStore } from "../../tulmi/src/artifacts/store.js";
import { createAgent } from "../../tulmi/src/code/agent/index.js";
import type { DesignDeps, ScreensDeps, TeamPorts } from "../../tulmi/src/code/agent/deps.js";
import type { Advance } from "../../tulmi/src/code/agent/loop.js";
import { routerRunner } from "../../tulmi/src/code/agent/runner.js";
import { createCode } from "../../tulmi/src/code/index.js";
import { createGithubActions, createJobs, projectDepsOf } from "../../tulmi/src/code/jobs/index.js";
import { sessionOffers } from "../../tulmi/src/code/live/offers.js";
import type { JobRouter } from "../../tulmi/src/code/jobs/router.js";
import { jobStore } from "../../tulmi/src/code/jobs/store.js";
import type { BrainBody } from "../../tulmi/src/code/jobs/handoff/protocol.js";
import type { Notify } from "../../tulmi/src/code/jobs/types.js";
import { getConfig } from "../../tulmi/src/config.js";
import { setGrammarSource } from "../../tulmi/src/code/project/treesitter/index.js";
import { installSafeFetch } from "../../tulmi/src/web/safeFetch.js";
import { workerSafeFetchImpl } from "../../tulmi/src/web/workerSafeFetch.js";
import { cloudflareRendererFromConfig } from "../../tulmi/src/web/browser/cloudflare.js";
import { CloudDesktopProvider, devicesOf } from "./desktops.js";
import { CloudContainerProvider, setRunReporter } from "./containers.js";
import { shotsBlobs, applyEnv, type Env } from "./env.js";
import { workerGrammars } from "./grammars.js";
import { buildLive } from "./live.js";
import { workerNotify } from "./notify.js";
import { bindingBrainRemote, startAgentJob, wakeAgentJob } from "./workflows.js";

/** A claim on a job lasts this long on the Worker: an advance saves and renews all along, but nothing beats it with a heartbeat as a server's does. */
export const WORKER_LEASE_MS = 5 * 60_000;

export interface AgentPort {
  advance(jobId: string, o: { holder: string; turns?: number }): Promise<Advance>;
  /** Ends a job nobody came back to, with a report that says so. */
  abandon(jobId: string, why: string): Promise<void>;
}

export interface BrainPort {
  /** Whether the build is still wanted. */
  check(b: BrainBody): Promise<{ skip: boolean; reason: string }>;
  /** The build, here, to its end. */
  build(b: BrainBody): Promise<{ status: string; headSha: string; spentPaise: number }>;
}

export interface TickSummary { expired: number; moved: number; failed: number; woken: number; handedBack: number }

export interface TickPort {
  tick(): Promise<TickSummary>;
  /** A person's PC came online (the Durable Object that keeps presence says so): their jobs that wait for a place are looked at now, not at the next minute. Absent in a test's scripted world. */
  wake?(userId: string): Promise<number>;
  /** A person's PC said no to the step it was offered (the presence object says so): the lease is released at once and the step placed again. Absent in a test's scripted world. */
  decline?(userId: string, d: { jobId: string; epoch: number; deviceId: string; reason?: string }): Promise<unknown>;
  /** Ids of agent jobs nobody is driving that have not changed for `idleMs`: their Workflow may be gone, or not have been told. */
  idle(idleMs: number, limit: number): Promise<string[]>;
}

export interface World {
  agent: AgentPort;
  brain: BrainPort;
  ticker: TickPort;
}

const log = {
  info: (o: object, m: string) => console.log(m, JSON.stringify(o)),
  warn: (o: object, m: string) => console.warn(m, JSON.stringify(o)),
};

/**
 * The design round's compare step (docs/artifacts.md section 11): shots by Cloudflare's Browser Rendering (WEB_BROWSER=cloudflare; the Worker has no
 * Chrome), kept in the owner's own scope of the artifact's saved data, compared by the vision tier, and 7-day links to them signed for the owner. Only with
 * ARTIFACTS and CODE_DESIGN_CHECK on; without a browser or a viewer for shots the compare says so and the round is skipped.
 */
export function buildDesign(env: Env): DesignDeps | undefined {
  const cfg = getConfig();
  if (!cfg.ARTIFACTS || !cfg.CODE_DESIGN_CHECK) return undefined;
  const store = artifactStore();
  const secret = cfg.ARTIFACT_SHOT_SECRET || cfg.CODE_JOBS_SECRET || "";
  const origin = String(env.PUBLIC_ORIGIN ?? "").replace(/\/+$/, "");
  return {
    compare: createCompareHook({ shoot: shootDepsFromConfig(), shots: new ArtifactDataShotStore(store), artifacts: new ArtifactService({ store }) }),
    ...(secret && /^https?:\/\//.test(origin) ? { link: ({ userId, artifactId, shotId }) => `${origin}${signShotPath({ secret, userId, artifactId, shotId })}` } : {}),
  };
}

/**
 * The screens round (code/agent/screens.ts): shots by Cloudflare's Browser Rendering of the job's preview, the pictures kept in the SHOTS bucket
 * under the owner's key, and 7-day links to them signed for the owner, which this Worker answers (http.ts). Off with CODE_SCREENS=false, or without
 * a browser or the bucket.
 *
 * `read` is the same browser's content endpoint (web/browser/cloudflare.ts), for the floor (code/agent/floor.ts): the page as it was drawn, so the
 * things a page needs whatever its design says can be checked on it. It is the preview's own address, which the shots already open, so it needs
 * nothing new; absent, and the floor is simply not checked.
 */
export function buildScreens(env: Env): ScreensDeps | undefined {
  const cfg = getConfig();
  const blobs = shotsBlobs(env);
  const shoot = shootDepsFromConfig();
  if (!cfg.CODE_SCREENS || !blobs || shootProblem(shoot)) return undefined;
  const secret = cfg.ARTIFACT_SHOT_SECRET || cfg.CODE_JOBS_SECRET || "";
  const origin = String(env.CODE_JOBS_URL ?? "").replace(/\/+$/, "");
  const render = cloudflareRendererFromConfig();
  return {
    shoot: (url, viewport) => shootUrl(url, { viewport }, shoot),
    store: new BlobJobShots(blobs),
    ...(render ? {
      read: async (url: string) => (await render(url)).html,
      inPage: (url: string, o: { viewport: { width: number; height: number; mobile: boolean }; script: string }) => render(url, { ...o, blockResources: false, timeoutMs: 40_000 }),
    } : {}),
    ...(secret && /^https?:\/\//.test(origin) ? { link: ({ userId, jobId, shotId }) => `${origin}${signJobShotPath({ secret, userId, jobId, shotId })}` } : {}),
  };
}

/**
 * How a lead's helpers are started and its Workflow woken, on the Worker (docs/code-team.md "On Cloudflare"). A new helper's job has its state written by the lead; starting it is
 * making its Workflow (the job's id is the instance's id, so a second start finds the first). A helper that ended or needs the person wakes its lead's Workflow, which is
 * waiting for exactly that (`waitingOn: "team"`, agentJob.ts); an event sent before the lead reaches its wait is kept and delivered when it does. More budget for a helper
 * that ran out is the orchestrator's own `addBudget`, and then the helper's Workflow, which is waiting for the person, is woken.
 */
export function teamPorts(env: Env, orchestrator: () => { addBudget(userId: string, jobId: string, addPaise: number): Promise<unknown> } | null): TeamPorts {
  return {
    start: async (jobId) => { await startAgentJob(env, jobId); },
    wake: async (parentId) => { await wakeAgentJob(env, parentId, "team"); },
    addBudget: async (userId, jobId, addPaise) => {
      await orchestrator()?.addBudget(userId, jobId, addPaise);
      await wakeAgentJob(env, jobId, "budget");
    },
  };
}

/** The real thing, from the Worker's settings. Throws (with a plain reason, never a value) if GitHub or Supabase are not set up. */
export async function buildWorld(env: Env, o: { notify?: Notify; /** Tests: stores in memory when Supabase is not set. */ memoryStores?: boolean } = {}): Promise<World> {
  applyEnv(env);
  // The Worker's guard for every page and registry it reads, in place of the VPS's (undici, node:dns): see tulmi/src/web/workerSafeFetch.ts.
  installSafeFetch(workerSafeFetchImpl);
  // The parser's grammars that were bundled with this Worker (grammars.ts); a language without one is read by the brain's regexes.
  setGrammarSource(workerGrammars());
  const cfg = getConfig();
  if (!cfg.supabaseEnabled && !o.memoryStores) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY are not set on the Worker.");
  const notify = o.notify ?? workerNotify(env, { log });
  const code = createCode({ brain: { remote: bindingBrainRemote(env), log } });
  if (!code.github) throw new Error("GitHub is not set up on the Worker (GITHUB_APP_* secrets).");
  if (!code.brain) throw new Error("CODE_PROJECT_BRAIN is not on for the Worker.");
  const settings = { idleSec: cfg.CODE_SESSION_IDLE_SEC, maxMin: cfg.CODE_SESSION_MAX_MIN, previewIdleSec: cfg.CODE_PREVIEW_IDLE_SEC };
  // The live session needs the Worker's own public address (a runner is told to connect to it) and the secret that signs its tickets.
  const liveOn = cfg.CODE_LIVE_SESSION && !!env.CODE_JOBS_URL?.trim() && !!env.CODE_JOBS_SECRET && !!env.ROOMS;
  const offerSession = liveOn ? sessionOffers({ secret: env.CODE_JOBS_SECRET!, jobsUrl: env.CODE_JOBS_URL!, idleSec: settings.idleSec }) : undefined;
  const githubActions = createGithubActions({ code, log, ...(offerSession ? { offerSession } : {}) });
  const store = jobStore();
  // The person's own PCs: the router on the Worker cannot see the VPS's memory, so presence is kept in a Durable Object per person (userDevices.ts)
  // and this is the place that asks it. The order of choice is the router's, unchanged: the PC if it is online, GitHub's computers, paid, wait.
  let routerRef: JobRouter | null = null;
  const desktop = env.USER_DEVICES ? new CloudDesktopProvider({ devices: devicesOf(env), store, router: () => routerRef }) : undefined;
  // X0's cloud runner (containers.ts): the "paid" place, after the PCs and GitHub, for live sessions; free unless CODE_CLOUD_PAISE_PER_MIN says otherwise.
  const paid = liveOn && env.XODE_RUNNER && cfg.CODE_CLOUD_RUNNER ? new CloudContainerProvider({ env, router: () => routerRef, paisePerMin: cfg.CODE_CLOUD_PAISE_PER_MIN }) : undefined;
  const jobs = createJobs({
    code, github: githubActions, notify, log, store, actions: true, ...(desktop ? { desktop } : {}), ...(paid ? { paid } : {}), ...(offerSession ? { offerSession } : {}),
  });
  if (!jobs) throw new Error("The job router could not be made.");
  routerRef = jobs;
  // A cloud runner that stops reports its step here (containers.ts onStop).
  setRunReporter((userId, body) => jobs.submitResult(userId, body, "paid"));
  const render = cloudflareRendererFromConfig();
  const dProjects = projectDepsOf(code)!;
  const classic = routerRunner({ jobs, store, now: Date.now, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)) });
  const built = liveOn ? buildLive(env, { d: dProjects, jobs, store, fallback: classic, settings }) : null;
  const design = buildDesign(env);
  const screens = buildScreens(env);
  // What the project already looks like (artifacts/kit.ts), for a job on files people see: read with no model and cached against the brain's head.
  const kit = artifactStore();
  const orchestrator = createAgent({
    code, jobs, notify, log, passive: true, leaseMs: WORKER_LEASE_MS, ...(render ? { web: { render } } : {}),
    ...(built ? { runner: built.runner, live: built.deps } : {}), ...(design ? { design } : {}), ...(screens ? { screens } : {}), kit,
    // Lead and helpers (code/team): a helper is a job with a Workflow of its own, and a helper that ends or needs the person sends its lead's Workflow a "wake" event.
    team: teamPorts(env, () => orchestrator),
  });
  if (!orchestrator) throw new Error("The agent could not be made.");
  const brain = code.brain;
  const brainStore = brain.runtime.store;

  return {
    agent: {
      advance: (jobId, a) => orchestrator.advance(jobId, a),
      abandon: (jobId, why) => orchestrator.abandon(jobId, why),
    },
    brain: {
      async check(b) {
        const row = await brainStore.getBrain(b.projectId);
        if (b.mode === "incremental" && row?.status === "ready" && row.headSha === b.headSha) return { skip: true, reason: "The brain is already built from this commit." };
        return { skip: false, reason: "" };
      },
      async build(b) {
        const view = await brain.buildHere(b.userId, b.projectId, { mode: b.mode, ...(b.depth ? { depth: b.depth } : {}), ...(b.budgetPaise ? { budgetPaise: b.budgetPaise } : {}) });
        return { status: view.status, headSha: view.headSha, spentPaise: view.spentPaise };
      },
    },
    ticker: {
      wake: (userId) => jobs.wake(userId),
      decline: (userId, d) => jobs.decline(userId, d),
      async tick() {
        const router = await jobs.tick();
        const agent = await orchestrator.tick();
        return { ...router, handedBack: agent.handedBack };
      },
      async idle(idleMs, limit) {
        const now = Date.now();
        const free = await jobStore().listClaimable(now, limit * 4);
        return free.filter((j) => now - j.updatedAt >= idleMs).slice(0, limit).map((j) => j.id);
      },
    },
  };
}

// ----------------------------------------------------------------- the seam

let world: Promise<World> | null = null;
let installed: World | null = null;

/** The world for this isolate: made once from `env`, unless a test put one in place. */
export function getWorld(env: Env): Promise<World> {
  if (installed) return Promise.resolve(installed);
  // A failed start is not kept: the next call tries again (a secret set a moment ago, a deploy that finished).
  return (world ??= buildWorld(env).catch((err) => { world = null; throw err; }));
}

/** For tests: use this world (or the real one again, with null). */
export function setWorldForTests(w: World | null): void {
  installed = w;
  world = null;
}
