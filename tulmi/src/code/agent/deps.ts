/**
 * EVERYTHING THE AGENT LOOP IS GIVEN, SO THAT IT RUNS OFFLINE IN A TEST.
 *
 * The loop reaches four kinds of thing, and each is a seam:
 *
 *   the clock and the sleep   `now`, `sleep`: a test moves time by moving `now`
 *   the model                 `call` (callModel, or a script that answers with tool calls) and
 *                             `gateway` (callModel's own deps: its client, the job store)
 *   the network               `fetchFn` (the registries, OSV, GitHub for the library finder) and
 *                             `web` (the web tools' deps: their fetch, search sources, cache)
 *   the runner                `runner`: an AgentRunner (runner.ts), the environment router in
 *                             production and a script in a test
 *
 * and the stores it writes to (the jobs', the work log's, the intake's, the route statistics'), each
 * defaulting to the shared one. `brain` is the project brain (layer 4) behind the three things the
 * loop asks of it; the real one is `brainOf(code.brain)`.
 */
import type { JobShotStore } from "./jobShots.js";
import type { ProbeRender } from "./probe.js";
import type { EffortMode } from "./effort.js";
import type { FetchLike } from "../../connectors/egressTypes.js";
import type { GatewayDeps } from "../brain/gateway.js";
import type { RouteStatsStore } from "../brain/stats.js";
import type { JobRouter } from "../jobs/router.js";
import type { JobStore } from "../jobs/store.js";
import type { Notify } from "../jobs/types.js";
import type { ProjectBrain, BrainHandle } from "../project/index.js";
import { recordBaseline } from "../project/index.js";
import type { BaselineResult } from "../project/types.js";
import type { ProjectDeps } from "../projects.js";
import type { IntakeStore } from "../newproject/index.js";
import type { WebToolDeps } from "../webTools.js";
import type { CallFn } from "../work/model.js";
import type { WorklogStore } from "../work/index.js";
import type { findResources } from "../resources/finder.js";
import type { CompareHook } from "../../artifacts/build.js";
import type { ArtifactStore } from "../../artifacts/store.js";
import type { LiveDeps } from "../live/ports.js";
import type { ContextStrategy } from "./mask.js";
import type { AgentRunner } from "./runner.js";
import type { RewindStore } from "./rewind.js";
import type { SettingsStore } from "./settings.js";
import type { SafetyStore } from "../safety/store.js";
import type { DesignViewport, JobMode } from "./types.js";

/** What the loop asks of the project brain. */
export interface AgentBrain {
  /** Brings the brain up to the default branch's head, waiting a little. Never needs to succeed. */
  ensureFresh(userId: string, projectId: string): Promise<unknown>;
  open(userId: string, projectId: string): Promise<BrainHandle>;
  /** Keeps what the checks said before the first edit, with the commit they were run at. */
  recordBaseline(projectId: string, headSha: string, results: readonly BaselineResult[]): Promise<unknown>;
}

/** The real brain, as the loop wants it. */
export function brainOf(brain: ProjectBrain): AgentBrain {
  return {
    ensureFresh: (userId, projectId) => brain.ensureFresh(userId, projectId),
    open: (userId, projectId) => brain.open(userId, projectId),
    recordBaseline: (projectId, headSha, results) => recordBaseline(projectId, headSha, results, { store: brain.store }),
  };
}

export interface AgentLog {
  info(o: object, m: string): void;
  warn(o: object, m: string): void;
}

/**
 * What the design round needs besides a preview (live.preview): the compare step that shoots the built page and the design and compares them
 * (artifacts/compare.ts), and a way to make the link to a kept shot for the report (a signed, 7-day link served to the owner only).
 */
export interface DesignDeps {
  compare: CompareHook;
  link?: (o: { userId: string; artifactId: string; shotId: string }) => string | null;
}

/** The screens round's tools (screens.ts): a browser that shoots an address, where the pictures are kept, and a signed link to one. */
export interface ScreensDeps {
  shoot: (url: string, viewport: DesignViewport) => Promise<Uint8Array>;
  store: JobShotStore;
  link?: (o: { userId: string; jobId: string; shotId: string }) => string | null;
  /**
   * The page's HTML once its scripts have run, for the floor (agent/floor.ts): the things a page needs whatever its design says, which nobody asks
   * for and everybody wants. `web/browser` getRenderer() is this on a server, and Cloudflare's rendering on the Worker. Absent, or a page it cannot
   * read, and the floor is simply not checked: the pictures are what the round is for, and the floor must never cost a job anything.
   */
  read?: (url: string) => Promise<string>;
  /**
   * Measures the page as the browser DREW it (agent/probe.ts): the computed styles, the boxes, the contrast of the text that came out, whether
   * anything shows on focus, whether the motion stops when asked. None of it exists in the HTML, so this needs a browser that will run one
   * expression in the page — a real Chrome (web/browser/engine.ts). Absent, or a page it cannot measure, and the round keeps its pictures and
   * the free floor and says once that the deeper look was not taken.
   */
  measure?: ProbeRender;
  /**
   * Runs one of our own scripts in the page and hands back what it said and the page as it left it (localize/fit.ts, for a job that puts the app into
   * other languages): Cloudflare's /snapshot on the Worker. Absent: how the components take each language is not looked at, and the report says so.
   */
  inPage?: (url: string, o: { viewport: { width: number; height: number; mobile: boolean }; script: string }) => Promise<{ html?: string; value?: unknown; png?: Uint8Array }>;
}

/**
 * HOW A LEAD AND ITS HELPERS REACH EACH OTHER (code/team, docs/code-team.md). A helper is a job like any other; these are the two things a lead needs of whoever
 * drives jobs. On a server they are the orchestrator itself (`createAgent` makes them); on Cloudflare they start a Workflow and send one an event.
 */
export interface TeamPorts {
  /** A new helper's job has its state: get it going (a server looks for work now; on Cloudflare its Workflow is started). */
  start(jobId: string): Promise<void>;
  /** A helper ended or parked: the lead looks again now (on Cloudflare, the lead's Workflow gets a "wake" event). */
  wake(parentId: string): Promise<void>;
  /** More budget for a helper that ran out, and it goes on (the person's `budget`, for a job of the lead's). */
  addBudget?(userId: string, jobId: string, addPaise: number): Promise<void>;
}

export interface AgentDeps {
  /** Xode's own pieces: projects, GitHub, the approvals. */
  projects: ProjectDeps;
  jobs: Pick<JobRouter, "finishJob" | "cancelJob"> & Partial<Pick<JobRouter, "clearCaptured" | "createJob" | "capacity">>;
  store: JobStore;
  brain: AgentBrain;
  runner: AgentRunner;
  /** The model door: callModel when absent. */
  call?: CallFn;
  gateway?: GatewayDeps;
  /** Instead of the web tools' own defaults: their fetch, search sources, cache, daily caps. */
  web?: Partial<WebToolDeps>;
  fetchFn?: FetchLike;
  findResources?: typeof findResources;
  worklog?: WorklogStore;
  /** The staged edits after each step, for the person to rewind to (rewind.ts). Absent: none are kept, and a rewind says so. */
  rewind?: RewindStore;
  /** Where a safety check keeps its run, its ledger and what it found (code/safety/store.ts). Absent: the process's own. */
  safety?: SafetyStore;
  /** How the project's jobs are worked, as the person set it (settings.ts). Absent: every job is worked in the server's default mode (free-form), with no plan-first. */
  settings?: SettingsStore;
  intake?: IntakeStore;
  routeStats?: RouteStatsStore;
  /** How the person is told (the push engine in the server). */
  notify?: Notify;
  /** The live session (code/live): the job's copy of the code, the person's words mid-task, progress for the app. Absent: none of it. */
  live?: LiveDeps;
  /** The design round (agent/design.ts) for a job built from an approved design. Absent: the round is skipped, and the report says so. */
  design?: DesignDeps;
  screens?: ScreensDeps;
  /**
   * Where the project's kit is kept (artifacts/kit.ts designKit): what the project already LOOKS like — its tokens, fonts, icon library and its own
   * components — read with no model from at most a dozen files and cached against the brain's head, so it is free after the first read of a commit.
   * A job on files people see is shown it (context.ts), so it builds to the project's look instead of discovering it or inventing one.
   * Absent: the look is simply not shown, and nothing else changes.
   */
  kit?: Pick<ArtifactStore, "getKit" | "putKit">;
  /** Lead and helpers (code/team): how a lead starts a helper's job and a helper wakes its lead. Absent: a lead cannot start helpers (it does the work itself). */
  team?: TeamPorts;
  /** What becomes of a tool result once it is older than the last six (agent/mask.ts): instead of CODE_CONTEXT_STRATEGY, for a harness that compares them. */
  contextStrategy?: ContextStrategy;
  /** Ask once for a focused test of the change before the checks run (phases.ts testWanted): instead of CODE_PROVE_FIX, for a harness that compares them. */
  proveFix?: boolean;
  /** Have another model read a plain job's diff before the pull request is ready (review.ts). Absent: CODE_JOB_REVIEW. */
  jobReview?: boolean;
  /** How a new job is worked when neither the job nor its project says: instead of CODE_JOB_MODE (default free-form), for a harness that compares the two. */
  jobMode?: JobMode;
  /** How hard a free-form turn thinks (agent/effort.ts): instead of CODE_EFFORT, for a harness that compares the two. */
  effort?: EffortMode;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log?: AgentLog;
}
