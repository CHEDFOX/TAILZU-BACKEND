/**
 * THE PHASES OF THE AGENT LOOP, EACH ONE A FUNCTION OVER A Run THAT CAN BE ENTERED AGAIN.
 *
 *   prepare   new_project   baseline   locate   plan   work   verify   commit   pr   report
 *
 * A phase reads the state, does its part, writes down what it decided, sets the next phase, and
 * saves. It is entered again after a restart or a wait, so it must find in the state what it had
 * already done and not do it twice: an edit is in the staged changeset, a plan is in `state.plan`, a
 * commit has its message and the commit it was made on (and is looked for on the branch before it is
 * made again), a run has its step (runner.ts adopts it). When a phase needs the person it sets
 * `state.waiting` and throws Park; their answer is written into `waiting` and the same phase runs
 * again and finds it. The driver (loop.ts) calls them in turn; docs/code-agent.md has the picture.
 *
 * WHAT NEVER HAPPENS HERE: a write to the repo other than through the workspace's commit (so the policy,
 * the secret scan, the Blip author and the co-author trailer always apply), a token that can write on a
 * runner, text from a file or the web taken as an instruction (context.ts fences it), and a model call
 * that is not charged to the job (every call carries the job and "job" as its budget).
 */
import { screensDue, screensLines } from "./screens.js";
import { seenByPeople } from "./floor.js";
import { referentBrief, referentFor } from "./referent.js";
import { designKit, workspaceFiles } from "../../artifacts/kit.js";
import { ConnectorError } from "../../connectors/state.js";
import { classifyRequest } from "../brain/classify.js";
import { callModel } from "../brain/gateway.js";
import { planRoute } from "../brain/route.js";
import { recordOutcome } from "../brain/stats.js";
import { reasoningParam, tierTable, type Reasoning, type TierSettings } from "../brain/tiers.js";
import { REASONING_ALLOWANCE, reasoningAllowance } from "../../agent/reasoning.js";
import { effortLevel, feedbackMark, turnEffort } from "./effort.js";
import type { ToolCall } from "../brain/types.js";
import { advanceIntake, checksFor, isEmptyRepo, planMilestones, scaffoldStep, type IntakeInput, type StackKind } from "../newproject/index.js";
import {
  ACTIONS, PolicyError, decide, fingerprintOf, gateFree, isWorkflowPath, type ActionId, type Decision, type PolicyCtx,
} from "../policy.js";
import { gatherFacts, isConfigPath, missingFacts, sourcesFor, withMissing, withSources } from "../chat/facts.js";
import { classOf, isSecretPath, isTestPath } from "../project/lang.js";
import { bookForJobs } from "../project/book.js";
import type { BaselineKind, BaselineStep } from "../project/types.js";
import { gateBase, repoRef } from "../projects.js";
import { markReady } from "../pulls.js";
import {
  PlanError, compareToBaseline, locate, logComparison, planChange, redactText, worklogMarkdown, type Located,
} from "../work/index.js";
import { fusedFor, type Fused } from "../work/locate.js";
import { verifyCommands } from "../work/plan.js";
import { hintedPaths, outsideScope, scopeNote } from "./scope.js";
import { fromApprovedPlan } from "../flow/plan.js";
import { cut } from "../work/model.js";
import { checkCommands, parseMarkers, resultsOf, describeCheck, type CheckSpec } from "./checks.js";
import { Refused } from "./changeset.js";
import { getConfig } from "../../config.js";
import { buildContext, digestOf, fold, projectContext, uiPaths } from "./context.js";
import { isStrategy, type ContextStrategy } from "./mask.js";
import { designDue, designLines } from "./design.js";
import { WITHHELD_ARGS, argsHoldSecret, type ToolOutcome } from "./tools.js";
import { REMOVAL_ASKED, lostFeedback, lostSurface, surfaceInput, type Lost } from "./surface.js";
import { askAgain, readReply } from "./reply.js";
import { reviewJob } from "./review.js";
import { SAID_KEEP } from "../live/limits.js";
import { commitMessage, prBody, prTitle, reportText } from "./report.js";
import { layerDue, layered, nextLayer, settleLayer } from "./layers.js";
import { BudgetStop, EndJob, LostClaim, Park, Yield, type Run } from "./run.js";
import { hasConflictMarkers } from "./merge.js";
import {
  ANSWER_MAX_CHARS, BASELINE_MAX_AGE_MS, CALLS_PER_TURN, CONTEXT_STRATEGY_DEFAULT, FIX_ROUNDS_MAX, SPOT_CHECKS_MAX, SPOT_TIMEOUT_SEC, TURNS_MAX, freeformStepCap,
  type AgentState, type Exchange, type Phase, type ResultRecord, type VerifyState,
} from "./types.js";
import { GithubRefusal, type CommitFile } from "../github.js";
import { mapMarkdown, MAP_DIR, type Candidate } from "../project/index.js";
import { briefFor } from "../safety/fix.js";
import { allHolds, draftAgain, fixUnder, holds, mayBeReady, MOVES_MAX, stopping } from "../safety/hold.js";
import { hush, quietBody, quietCommit, quietTitle, stagedLoud } from "../safety/quiet.js";
import { noDrafts } from "../safety/words.js";
import { fixLine, recheck, settleFix } from "../safety/recheck.js";
import { SAFETY_PHASE } from "../safety/types.js";
import { afterConflict, afterContracts, mergedClean, teamClean } from "../team/lead.js";
import { afterPlan } from "../team/when.js";
import { isHelperState } from "../team/types.js";
import { linkPulls, teamLines, teamPrSections } from "../team/report.js";

/** Characters a model turn may write. Small, so the budget check's worst case is small too. */
export const WORK_TOKENS = 4096;
/** The room of a turn run on the last of a job's money: enough for `done` with its summary, or one small edit. */
export const TIGHT_TOKENS = 2048;
/** Turns in a row that came to nothing before the job gives up. */
const BAD_TURNS_MAX = 6;

export const emptyLocated = (): Located => ({ targets: [], related: [], tests: [], confidence: 0, used: { expanded: false, picked: false, paise: 0 } });

const readOrNull = (r: Run) => async (path: string): Promise<string | null> => {
  try { return (await r.ws.read(path)).text; } catch { return null; }
};

// ---------------------------------------------------------------- prepare

export async function prepare(r: Run): Promise<void> {
  const s = r.state;
  await r.log.note("Reading the project and the request.");
  // The brain is brought up to the default branch; if that cannot be done, what there is will do.
  await r.deps.brain.ensureFresh(r.userId, r.projectId).catch(() => undefined);
  r.brain = await r.deps.brain.open(r.userId, r.projectId);
  const empty = await isEmptyRepo(r.brain).catch(() => false);
  const view = await r.brain.status().catch(() => null);
  s.repoEmpty = empty;
  s.classification = await classifyRequest(s.task, { repoEmpty: empty, ...(view?.welcome ? { projectSummary: view.welcome } : {}) }, {
    ...(r.deps.call ? { call: r.deps.call } : {}), ...(r.deps.gateway ? { deps: r.deps.gateway } : {}), jobId: r.jobId, userId: r.userId,
  });
  const type = s.classification.type;
  // A question, a piece of research or a library to find changes nothing: no checks to run first, no plan, just the work of finding out.
  if (type === "question" || type === "research" || type === "find_resource") {
    s.planOk = true;
    s.phase = "work";
  } else s.phase = empty ? "new_project" : "baseline";
  await r.log.decision(`This looks like ${type.replace("_", " ")} (${s.classification.difficulty} difficulty, ${s.classification.risk} risk)${empty ? "; the repo is empty" : ""}.`);
  await r.save();
}

// ---------------------------------------------------------------- baseline

function checkOf(s: BaselineStep): CheckSpec { return { kind: s.kind, cmd: s.cmd, cwd: s.cwd }; }

/** The commit the branch is at, while it is still as it was cut: the default branch's head, or, from the person's folder, the copy it was made from. Else null. */
async function untouchedAt(r: Run, repo: ReturnType<typeof repoRef>, defaultHead: string): Promise<string | null> {
  const head = await r.deps.projects.github.branchHead(repo, r.branch);
  if (head === defaultHead) return head;
  return r.state.folder && head === (await r.deps.projects.store.getBranch(r.projectId, r.branch))?.baseSha ? head : null;
}

export async function baseline(r: Run): Promise<void> {
  const s = r.state;
  const d = r.deps.projects;
  const repo = repoRef(d, r.userId, r.project);
  const view = await r.brain.status();
  const rec = view.baseline?.recorded ?? null;
  const defaultHead = await d.github.branchHead(repo, r.project.defaultBranch);
  if (rec && !s.folder && rec.headSha === defaultHead && r.now() - rec.at < BASELINE_MAX_AGE_MS) {
    s.baseline = { status: "recorded", headSha: rec.headSha, results: rec.results.map((x) => ({ ...x })) };
    await r.log.decision(`The project's checks were recorded at ${rec.headSha.slice(0, 7)}: ${rec.healthy ? "everything passed" : "not everything passed"}.`);
  } else {
    const plan = await r.brain.baselinePlan();
    const at = plan.length ? await untouchedAt(r, repo, defaultHead) : null;
    const unknown = (note: string) => {
      s.baseline = { status: "unknown", note };
      r.note(note);
    };
    if (!plan.length) unknown("I found no checks (tests, lint, typecheck, build) to run in this project, so there was nothing to compare against.");
    else if (!at) {
      unknown("This branch already has commits, so the project's checks could not be measured on the code as it was. I cannot tell what was already broken from what my change breaks.");
    } else {
      await r.log.note("Running the project's own checks before touching anything.");
      const out = await r.runStep("baseline", {
        commands: checkCommands(plan.map(checkOf)), timeoutSec: 900, estimateMinutes: 5, why: "Run the project's checks on the untouched branch",
      });
      if (out.status === "cancelled") throw new LostClaim();
      if (out.status !== "done") {
        unknown(`No computer was free to run the project's checks before I started (${cut(out.reason, 120)}), so I cannot tell what was already broken from what my change breaks.`);
      } else {
        const results = resultsOf(parseMarkers(out.outputTail));
        if (!results.length) unknown("The project's checks ran, but their output could not be read, so I cannot tell what was already broken from what my change breaks.");
        else {
          const clean = results.map(({ output: _output, ...x }) => x);
          // The project's own is what its default branch says; a folder's is this job's alone.
          if (at === defaultHead) await r.deps.brain.recordBaseline(r.projectId, defaultHead, clean).catch(() => undefined);
          s.baseline = { status: "recorded", headSha: at, results: clean };
          const said = clean.filter((x) => x.kind !== "install").map((x) => `${x.kind} ${x.exitCode === 0 ? "passed" : `failed (${x.failing?.length ? `${x.failing.length} failing` : `exit ${x.exitCode}`})`}`);
          await r.log.decision(`Before any change, the project's checks said: ${said.join(", ") || "nothing to report"}.`);
        }
      }
    }
  }
  s.phase = afterBaseline(s);
  await r.save();
}

/**
 * The phase after the baseline. A guided job locates and plans; a free-form job goes straight to work, because where an open-ended task belongs is what its
 * exploring finds out (it plans only when the person asked to see the plan first); a PR-care job for a conflict merges the default branch in.
 */
export function afterBaseline(s: AgentState): Phase {
  if (s.safety?.kind === "fix") return SAFETY_PHASE as unknown as Phase;
  if (s.care?.kind === "conflict") return "merge";
  // A goal over several projects is split by project before anything is located or planned: there is no one place to locate it in.
  if (s.teamRepos?.length && s.teamMode !== "off" && !s.part) return "split";
  // A free-form job goes to work. One whose person asked for a team ("on") needs a plan to split, so it is located and planned as a guided job is.
  if (s.mode === "freeform" && s.teamMode !== "on") return s.planFirst ? "plan" : "work";
  return "locate";
}

// ------------------------------------------------------------------ locate

/** The option an answer chose, by its letter, its title or its path in the words: for when no model could read them (reply.ts). */
export function pickOption(located: Located | undefined, answer: string): { path?: string; title: string } | null {
  const opts = located?.question?.options ?? [];
  const a = answer.trim();
  const letter = /^\(?([ABC])\)?[\s.:)-]*$/i.exec(a) ?? /^\(?([ABC])\)?[\s.:)-]+\S/i.exec(a);
  if (letter) return opts.find((o) => o.label === letter[1]!.toUpperCase()) ?? null;
  const low = a.toLowerCase();
  return opts.find((o) => (o.path && low.includes(o.path.toLowerCase())) || (o.title && low.includes(o.title.toLowerCase()))) ?? null;
}

export async function locatePhase(r: Run): Promise<void> {
  const s = r.state;
  let task = s.task;
  const w = s.waiting;
  // A job made from an approved design was located when the design was approved (artifacts/build.ts): a sure answer stands, and costs nothing
  // again. One that came with a question (the search was unsure) is looked at the usual way, and the person is asked.
  if ((s.spec || s.handoff) && s.located?.targets.length && !s.located.question && !w) {
    await r.log.read(s.located.targets.slice(0, 3).map((t) => t.path), s.spec ? "Using the place found when the design was approved." : "Using the place found while talking about the code.");
    s.phase = "plan";
    await r.save();
    return;
  }
  if (w?.kind === "question" && w.from === "locate" && w.answer !== undefined) {
    await r.log.question(w.question, w.answer);
    const said = await readReply(r.model(), { question: w.question, options: w.options ?? [] }, w.answer);
    s.waiting = undefined;
    s.locateAsked = true;
    const picked = said === "unread" ? pickOption(s.located, w.answer) : said === "unclear" ? null : s.located?.question?.options[said] ?? null;
    if (picked?.path) {
      s.located = { targets: [{ path: picked.path, why: "you pointed at it", signals: [], score: 1 }], related: [], tests: [], confidence: 1, used: { expanded: false, picked: false, paise: 0 } };
      await r.log.decision(`You pointed at ${picked.path}.`);
      s.phase = "plan";
      await r.save();
      return;
    }
    // Words of their own: they go to the search with the request.
    task = `${s.task}\n\nThe person clarified: ${w.answer}`;
  }
  const located = await locate(task, r.brain, { model: r.model(), read: readOrNull(r) });
  // A plan the owner approved settles what to build: where it goes is decided here, never asked.
  if (located.question && !s.locateAsked && !fromApprovedPlan(s.task)) {
    s.located = located;
    s.waiting = { kind: "question", from: "locate", question: located.question.text, options: located.question.options.map((o) => `${o.label}: ${o.title}`), at: r.now() };
    throw new Park("answer", cut(located.question.text.split("\n")[0] ?? "Where does this belong?", 160));
  }
  // Asked once is enough: after an answer the best the search found stands.
  s.located = { ...located, question: undefined };
  if (located.targets[0]) await r.log.read(located.targets.slice(0, 3).map((t) => t.path), `Found where it belongs (confidence ${located.confidence.toFixed(2)}).`);
  s.phase = "plan";
  await r.save();
}

// -------------------------------------------------------------------- plan

interface PlanAsk { asking: Decision[]; denied?: string }

/** What the policy would do with the commit this plan leads to: free, a question, or a refusal. Reads the project's standing permissions. */
async function planAsks(r: Run, paths: readonly string[]): Promise<PlanAsk> {
  const grants = await r.deps.projects.store.listGrants(r.project.id);
  const ctx: PolicyCtx = {
    project: r.project, branch: r.branch, defaultBranch: r.project.defaultBranch, attended: true, connection: r.project.linkKind, scopes: [], grants, ownBranch: r.ws.own,
    now: r.now(),
  };
  const actions: ActionId[] = [r.ws.own ? "commit.own_branch" : "commit.other_branch"];
  if (paths.some(isWorkflowPath)) actions.push("workflow.write");
  if (paths.some(isSecretPath)) actions.push("commit.secret");
  const decisions = actions.map((a) => decide(a, ctx));
  const denied = decisions.find((x) => x.effect === "deny");
  if (denied) {
    const full = ACTIONS[denied.action].label;
    const label = full.charAt(0).toLowerCase() + full.slice(1);
    return { asking: [], denied: denied.reason === "denied_by_grant" ? `You told X0 Bot not to ${label} in this project, so it won't.` : `X0 Bot may not ${label} here (${denied.reason.replace(/_/g, " ")}).` };
  }
  return { asking: decisions.filter((x) => x.effect === "ask") };
}

export async function planPhase(r: Run): Promise<void> {
  const s = r.state;
  const w = s.waiting;
  if (s.plan && w?.kind === "approval" && w.for === "plan") {
    if (w.approved) {
      s.waiting = undefined;
      s.planOk = true;
      await r.log.decision("You approved the plan.");
      s.phase = afterPlan(s);
      await r.save();
      return;
    }
    throw new LostClaim();
  }
  if (s.plan) {
    s.planOk = true;
    s.phase = afterPlan(s);
    await r.save();
    return;
  }
  const money = await r.money();
  // A free-form job that is to show its plan first has not located yet: a search, once, that never stops to ask (the plan is what the person is asked about).
  if (s.mode === "freeform" && !s.located) {
    const l = await locate(s.task, r.brain, { model: r.model(), read: readOrNull(r) });
    s.located = { ...l, question: undefined };
  }
  let plan;
  try {
    plan = await planChange(s.task, s.located ?? emptyLocated(), r.brain, {
      model: r.model(), ...(s.classification ? { classification: s.classification } : {}), read: readOrNull(r), exists: (p) => r.tools.exists(p), remainingPaise: money.remaining,
    });
  } catch (err) {
    if (err instanceof PlanError) {
      if (err.code === "budget") throw new BudgetStop(err.needPaise);
      if (err.code === "aborted") throw new LostClaim();
      throw new EndJob("failed", err.code === "empty" ? `I could not make a plan out of that: ${err.message}` : err.message);
    }
    throw err;
  }
  s.plan = plan;
  for (const st of plan.steps) await r.log.step(st.do, st.files.map((f) => f.path));
  if (plan.notes.length) await r.log.decision(`About the plan: ${plan.notes.slice(0, 3).join(" ")}`);

  const paths = plan.steps.flatMap((st) => st.files.map((f) => f.path));
  const asks = await planAsks(r, paths);
  if (asks.denied) throw new EndJob("failed", asks.denied);
  // THE TASK IS THE PERMISSION. A plan no longer waits merely for being risky: the person asked for the work, and everything the job
  // then does on its own branch is free (policy.ts). It still waits when the POLICY asks about part of it (a file outside the branch,
  // a workflow, something that looks like a secret) and when the person has asked to see every plan first (planFirst).
  if (asks.asking.length || s.planFirst) {
    const top = asks.asking.find((x) => x.faceId) ?? asks.asking[0];
    const action = top?.action ?? "job.plan";
    const approval = r.deps.projects.approvals.issue({
      userId: r.userId, projectId: r.projectId, action, branch: r.branch, fingerprint: fingerprintOf("plan", plan.steps.map((st) => [st.do, st.files])),
    });
    s.waiting = {
      kind: "approval", for: "plan", action, faceId: top?.faceId ?? false, approvalId: approval.id, expiresAt: approval.expiresAt, at: r.now(), bound: approval,
      summary: {
        project: r.project.fullName, branch: r.branch, risk: plan.risk, why: plan.riskReasons.slice(0, 4),
        steps: plan.steps.slice(0, 12).map((st) => ({ n: st.n, do: cut(st.do, 200), files: st.files.map((f) => `${f.action} ${f.path}`) })),
        files: plan.impact.files.slice(0, 30), tests: plan.impact.tests.slice(0, 10),
        needs: asks.asking.map((x) => ({ action: x.action, label: ACTIONS[x.action].label, faceId: x.faceId })),
      },
    };
    const must = asks.asking.length > 0;
    await r.log.decision(must ? "The policy asks about part of this plan, so it waits for your OK." : "You asked to see the plan first, so it waits for your OK.");
    throw new Park("approval", must
      ? `Part of this plan needs your OK before I change anything: ${asks.asking.map((x) => ACTIONS[x.action].label.toLowerCase()).slice(0, 3).join(", ")}.`
      : `Here is the plan (${plan.steps.length} step${plan.steps.length === 1 ? "" : "s"}, ${plan.risk} risk). You asked to see it first: it needs your OK before I change anything.`);
  }
  s.planOk = true;
  await r.log.decision(`Plan: ${plan.steps.length} step${plan.steps.length === 1 ? "" : "s"} touching ${plan.impact.files.length} file${plan.impact.files.length === 1 ? "" : "s"}; risk ${plan.risk}. No OK needed.`);
  s.phase = afterPlan(s);
  await r.save();
}

// -------------------------------------------------------------------- work

/**
 * What a work turn may write on a tier: WORK_TOKENS of answer, and its own room for thinking when the tier thinks (agent/reasoning.ts REASONING_ALLOWANCE), within
 * the tier's limit. A thinking model given WORK_TOKENS in all spent them all thinking and wrote nothing (the free-form debug run: 4,096 tokens of reasoning, an
 * empty answer, and the job failed when the retry was not made).
 */
export function workTokens(tier: Pick<TierSettings, "maxTokens" | "reasoning">): number {
  return Math.min(tier.maxTokens, WORK_TOKENS + (tier.reasoning === "none" ? 0 : REASONING_ALLOWANCE[tier.reasoning]));
}

/**
 * The tiers a work turn is routed on: the gateway's own table when it was given one (a harness pinning one model), else the server's. The router must price a
 * step as the gateway will ("the router never refuses what the gateway would take", route.ts reservationPaise): routed on the server's default table while the
 * gateway called a model seven times cheaper, a free-form job stopped for money with three quarters of its budget left.
 */
const tiersForTurn = (r: Run) => {
  const t = r.deps.gateway?.tiers ?? tierTable();
  return { ...t, ...Object.fromEntries((["tiny", "cheap", "code", "strong"] as const).map((k) => [k, { ...t[k], maxTokens: workTokens(t[k]) }])) } as typeof t;
};

/**
 * A FREE-FORM JOB'S HINTS: where the project's index points for the request, from the locate funnel's free half (fusedFor: the request's names, the text people see,
 * symbols, paths, features and the repo map; no model, no threshold, no question), as a line per file with the reason. Shown once, as a guess to check, and the
 * model can ask again with other words (suggest_files). A job that was already placed (a design's target, a conversation's handoff) is shown that place instead.
 */
export const HINTS_MAX = 6;
export async function hintsOf(r: Run): Promise<string> {
  const s = r.state;
  if (s.located?.targets.length) return "";
  let fused: Fused[];
  try { fused = await fusedFor(s.task, r.brain); } catch { return ""; }
  const top = fused[0]?.score ?? 0;
  return fused.filter((f, i) => i < HINTS_MAX && f.score >= 0.3 * top && !isSecretPath(f.path))
    .map((f) => `${f.path}: ${cut((f.whys.length ? f.whys.slice(0, 2).join("; ") : f.signals.join(", ")).replace(/\s+/g, " "), 160)}`).join("\n");
}

/**
 * WHAT THE PROJECT ALREADY LOOKS LIKE, for a job on files people see: its own tokens, fonts, icon library and components, read by the kit with no
 * model (artifacts/kit.ts) and cached against the brain's head, so it costs a few file reads once per commit and nothing after.
 *
 * Only for work people see: on anything else the kit is not read at all, and the context carries not a word of it. Empty on any trouble — no store
 * to read it with, a read that fails, a project with nothing to read — because a job that cannot see the look must still do the work.
 */
export async function lookOf(r: Run): Promise<string> {
  if (!r.deps.kit || !uiPaths(r.state).some(seenByPeople)) return "";
  try {
    const { kit, cached } = await designKit(
      { store: r.deps.kit, files: workspaceFiles(r.ws), brain: r.brain },
      { id: r.projectId, userId: r.userId },
    );
    const prompt = typeof kit.prompt === "string" ? kit.prompt : "";
    if (prompt) await r.log.note(`The project's own look: ${kit.systems?.length ? kit.systems.join(", ") : "its tokens"}${cached ? " (already read for this commit)" : ""}.`);
    return prompt;
  } catch (err) {
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: the project's look could not be read");
    return "";
  }
}

/**
 * A DESIGN DIRECTION FOR A PROJECT THAT HAS NO LOOK TO READ (agent/referent.ts).
 *
 * Only when there is nothing: a project whose kit came back empty, on work people will see. A project that already looks like something is not
 * given a direction — it has one, and the kit is it.
 *
 * It derives rather than asks, because a person with no design idea cannot answer a question about design, and it is cheap: one call on the small
 * tier, once in a project's life, recorded afterwards so no later job spends it again. Nothing could be derived, or no model to derive with, and
 * the work goes on with no direction at all, which is where it was anyway.
 */
export async function directionOf(r: Run): Promise<string> {
  const s = r.state;
  if (s.work.look || !uiPaths(s).some(seenByPeople)) return "";
  // What this is, in the words there are: the person's own task, and whatever the book knows about the project.
  const book = await r.brain.status().catch(() => null);
  const what = [s.task, book?.welcome ?? ""].filter(Boolean).join(" ");
  const got = await referentFor({ what, seed: r.jobId }, r.model()).catch(() => null);
  if (!got || got.kind !== "one") return "";
  await r.log.note(`This project has no look of its own yet, so the design is built to one thing: ${got.chosen.thing}.`);
  return referentBrief(got.chosen, got.rut);
}

/** The first lines of the files the search points at, as they are now, for the model's first message. */
async function excerptsOf(r: Run): Promise<string> {
  const out: string[] = [];
  for (const t of (r.state.located?.targets ?? []).slice(0, 3)) {
    const text = await readOrNull(r)(t.path);
    if (text === null) continue;
    const lines = text.split("\n");
    const at = t.lines ? Math.max(1, t.lines[0] - 12) : 1;
    const body = lines.slice(at - 1, at + 39).map((l, i) => `${at + i}: ${l.slice(0, 200)}`).join("\n");
    out.push(`${t.path} (lines ${at}-${Math.min(lines.length, at + 39)} of ${lines.length}):\n${cut(body, 1800)}`);
  }
  return out.join("\n\n");
}

const callOf = (c: Exchange["calls"][number], held?: ReadonlyMap<string, string>): ToolCall => ({ id: c.id, name: c.name, arguments: held?.get(c.id) ?? c.arguments });

/**
 * ASK AS LITTLE AS POSSIBLE ONCE THE WORK HAS STARTED. The person handed the work over and expects it done; a question stops the job and
 * calls them back. A job made from a plan they approved asks nothing about what to build; a job from a plain request may ask once, about
 * what to build, and nothing after. A question past that is held back, once: the model is told to decide, say what it chose with note, and
 * go on. Asked again straight after (within two steps), it goes through: what only the person can give (a key, an account, a file), or
 * what would delete their data or spend their money.
 */
export function holdQuestion(r: Pick<Run, "state">): string | null {
  const w = r.state.work;
  if (w.askHeldAt !== undefined && w.turns - w.askHeldAt <= 2) return null;
  const planned = fromApprovedPlan(r.state.task);
  if (!planned && !(w.asked ?? 0)) return null;
  return `Not asked. ${planned ? "The person approved the plan and handed the work over" : "You have asked the person once already, and they expect the rest done without them"}: `
    + "decide this yourself. Take the choice that fits the plan, the request and how this project already does things; say what you chose and why with note; carry on. "
    + "Ask only if going on would delete their data or spend their money, or needs something only they have: then call ask_user again now.";
}

/**
 * THE TOOLS THAT ONLY LOOK. A turn's run of two or more of them is answered side by side, LOOKS_AT_ONCE at a time, their results kept in the order the model
 * asked, and the state saved once for the run instead of once a call. A server that dies in the middle of a run asks them all again, which changes nothing:
 * they stage nothing, run nothing and ask no one. Every other call is carried out alone, in order, and saved as soon as it is done, so an edit is never made twice.
 */
const LOOKS: ReadonlySet<string> = new Set(["read_file", "list_dir", "grep", "glob", "search_code", "suggest_files", "project_map"]);
export const LOOKS_AT_ONCE = 4;

/** How many calls from i on are looks, within the turn's allowance. */
function looksFrom(calls: Exchange["calls"], i: number): number {
  let j = i;
  while (j < Math.min(calls.length, CALLS_PER_TURN) && LOOKS.has(calls[j]!.name)) j += 1;
  return j - i;
}

/** f over the items, at most `width` at a time, the answers in the items' order. */
async function sideBySide<T, U>(items: readonly T[], width: number, f: (x: T) => Promise<U>): Promise<U[]> {
  const out = new Array<U>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const k = next++;
      out[k] = await f(items[k]!);
    }
  }));
  return out;
}

const recordOf = (out: ToolOutcome): ResultRecord => ({
  ok: out.ok, content: out.content, ...(out.data !== undefined ? { data: out.data } : {}), ...(out.label ? { label: out.label } : {}), ...(out.wrapped ? { wrapped: true } : {}),
});

/** Carries out the calls of a turn that have no result yet, writing each result into the state as it comes (a run of looks: when the run is done). */
async function executeCalls(r: Run, ex: Exchange): Promise<void> {
  const w = r.state.work;
  const startOk = ex.results.filter((x) => x.ok).length;
  for (let i = ex.results.length; i < ex.calls.length; i += 1) {
    const looks = w.finished ? 0 : looksFrom(ex.calls, i);
    if (looks > 1) {
      const run = ex.calls.slice(i, i + looks);
      const outs = await sideBySide(run, LOOKS_AT_ONCE, (c) => r.tools.exec(callOf(c, r.held)));
      run.forEach((c, k) => { ex.results.push(recordOf(outs[k]!)); r.held.delete(c.id); });
      await r.save();
      i += looks - 1;
      continue;
    }
    const c = ex.calls[i]!;
    let result: ResultRecord;
    if (w.finished) {
      result = { ok: false, content: "Not run: the work was already finished." };
    } else if (i >= CALLS_PER_TURN) {
      result = { ok: false, content: `Not run: at most ${CALLS_PER_TURN} calls in one turn. Call it again.` };
    } else if (c.name === "ask_user" && !(r.state.waiting?.kind === "question" && r.state.waiting.callId === c.id) && holdQuestion(r)) {
      // Once the work has started the person is asked as little as possible: decided here, and said with note.
      result = { ok: false, content: holdQuestion(r)! };
      w.askHeldAt = w.turns;
    } else if (c.name === "ask_user" && r.state.waiting?.kind === "question" && r.state.waiting.from === "model" && r.state.waiting.callId === c.id) {
      // The person has answered what this call asked.
      const q = r.state.waiting;
      if (q.answer === undefined) throw new LostClaim();
      await r.log.question(q.question, q.answer);
      r.state.waiting = undefined;
      w.answeredAt = w.turns;
      result = { ok: true, content: `The person answered: ${q.answer}` };
    } else {
      const out = await r.tools.exec(callOf(c, r.held));
      result = recordOf(out);
      if (out.control?.type === "ask") {
        // The call is answered when the person answers: the turn stays half done, and the job waits.
        w.asked = (w.asked ?? 0) + 1;
        w.askHeldAt = undefined;
        r.state.waiting = {
          kind: "question", from: "model", question: out.control.question, ...(out.control.options ? { options: out.control.options } : {}),
          ...(out.control.widget ? { widget: out.control.widget } : {}), callId: c.id, at: r.now(),
        };
        throw new Park("answer", cut(out.control.question, 200));
      }
      if (out.control?.type === "done") {
        w.finished = true;
        // A job that changed nothing answers with its words AND its summary (answerOf): the summary alone shortened the answer.
        w.doneSummary = r.tools.changes.empty && !r.state.merge && !r.state.commits.length ? answerOf(out.control.summary, [ex.text, w.draft]) : out.control.summary;
        if (out.control.result) w.doneResult = out.control.result;
      }
    }
    ex.results.push(result);
    r.held.delete(c.id);
    await r.save();
  }
  const ok = ex.results.filter((x) => x.ok).length - startOk;
  w.badTurns = ok > 0 || w.finished ? 0 : w.badTurns + 1;
  await checkpointStep(r, ex);
}

/**
 * A round of the model's work is done: the staged edits as they stand are kept as a REWIND POINT for this step (agent/rewind.ts), with a line on what the step did and the
 * notes the model is given back if the person goes to it. A point that cannot be kept costs the person that one rewind, never the job.
 */
async function checkpointStep(r: Run, ex: Exchange): Promise<void> {
  const store = r.deps.rewind;
  if (!store) return;
  const w = r.state.work;
  try {
    await store.put(r.jobId, {
      step: w.turns, at: r.now(), note: cut(digestOf(ex).replace(/\s+/g, " "), 280), staged: structuredClone(w.staged), summary: w.summary, digests: [...w.digests, ...w.exchanges.map(digestOf)].slice(-12),
    });
  } catch (err) {
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: a rewind point was not kept");
  }
}

/**
 * THE TESTS COVERING WHAT WAS JUST EDITED, RUN MID-WORK.
 *
 * The project's checks run once, after `done` (verify). A break found there is a fix round: the model comes back to it several steps later,
 * with the edit that caused it folded into a summary, and works out again what it did. Found at the end of the round that caused it, the
 * edit is still the model's last thought and the fix is usually one turn.
 *
 * So after a round that changed code, the tests that cover the changed files (`work/plan.ts affectedTestCommand`, from the project brain's
 * `testsFor`: the same narrowed command verify runs first) are run on the staged edits, and a failure goes into the next turn's prompt.
 *
 * ONLY WHEN IT IS NEARLY FREE, because a runner step is the expensive thing in a job:
 *   - the job has a LIVE SESSION (`deps.live`) and the model has already run a command in this round, so a runner is open and warm and one
 *     more command is about a second; without that, a check is a step of its own and verify can do it at the end as it always has;
 *   - the command can be NARROWED to the tests that cover the changed files (`scope: "affected"`); running a whole suite mid-work is not a
 *     spot check, and the project's own test step may be minutes long;
 *   - at most `SPOT_CHECKS_MAX` in a job, and never twice on the same staged edits;
 *   - mid-work only (the model has not finished): once `done` is called, verify is the next thing anyway.
 *
 * It never fails a job and never blocks anything: a runner that does not come, output that cannot be read, a check that was already failing
 * on the branch (compared against the baseline, as verify does) all leave the job exactly as it was.
 */
async function spotCheck(r: Run): Promise<void> {
  const s = r.state;
  const w = s.work;
  if (w.finished || s.merge || s.newProject || r.tools.changes.empty) return;
  if (!r.deps.live || !w.runs) return;
  if ((w.spotChecks ?? 0) >= SPOT_CHECKS_MAX) return;
  const touched = r.tools.changes.paths();
  if (!touched.some((p) => ["source", "markup"].includes(classOf(p)))) return;
  const fingerprint = stagedFingerprint(r);
  if (w.spotAt === fingerprint) return;
  let overlay;
  try { overlay = r.tools.changes.toOverlay(); } catch { return; }
  try {
    const plan = await r.brain.baselinePlan().catch(() => []);
    if (!plan.some((x) => x.kind === "test")) return;
    const view = await r.brain.status().catch(() => null);
    const tests = [...new Set((await Promise.all(touched.map((p) => r.brain.testsFor(p).catch(() => [])))).flat())];
    if (!tests.length) return;
    const commands = verifyCommands(plan, { files: touched, tests }, view?.structure?.testing.frameworks ?? [])
      .filter((c) => c.kind === "test" && c.scope === "affected");
    if (!commands.length) return;
    w.spotChecks = (w.spotChecks ?? 0) + 1;
    w.spotAt = fingerprint;
    await r.save();
    const out = await r.runStep(`spot:${w.spotChecks}`, {
      commands: checkCommands(commands.slice(0, 1).map((c) => ({ kind: c.kind, cmd: c.cmd, cwd: c.cwd }))),
      timeoutSec: SPOT_TIMEOUT_SEC, estimateMinutes: 2, overlay, why: "Run the tests covering the files just edited",
    });
    if (out.status === "cancelled") throw new LostClaim();
    if (out.status !== "done") return;
    const results = resultsOf(parseMarkers(out.outputTail));
    if (!results.length) return;
    // A test that was already failing before this job is not this change's doing: the baseline says which, exactly as verify does.
    const base = s.baseline?.status === "recorded" ? s.baseline.results ?? [] : null;
    const cmp = compareToBaseline(base, results, { touched });
    if (cmp.ok) {
      w.spotFeedback = undefined;
      await r.log.note(`The tests covering what I just changed pass (${results.map((x) => x.kind).join(", ")}).`);
      return;
    }
    w.spotFeedback = [cmp.summary, ...results.filter((x) => x.exitCode !== 0).map((x) => `--- ${x.kind} (exit ${x.exitCode}) ---\n${x.output.slice(-1200)}`)].join("\n");
    await r.log.decision(`The tests covering what I just changed fail: ${cut(cmp.summary, 160)}. Fixing it now, before going on.`);
  } catch (err) {
    if (err instanceof LostClaim || err instanceof Park || err instanceof Yield || err instanceof BudgetStop || err instanceof EndJob) throw err;
    // The check is a courtesy, never the job.
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: the mid-work test run could not be made");
  }
}

/**
 * THE FILES THIS CHANGE TOUCHED THAT THE TASK NEVER POINTED AT (scope.ts). Worked out after EVERY round that has something staged, because the
 * drive-by edit comes later than the first one, and SAID to the model ONCE: a guess about a guess, so it is a note and never a refusal. The
 * paths are kept up to date for the report and the pull request, whether or not the note has been said.
 *
 * The funnel behind it (`hintedPaths`) is run once a job and kept, since it only reads the task.
 */
async function scopeCheck(r: Run): Promise<void> {
  const s = r.state;
  const w = s.work;
  if (s.merge || s.newProject || s.part || r.tools.changes.empty) return;
  try {
    if (w.scopeHints === undefined) {
      w.scopeHints = s.located?.targets.length || s.plan ? [] : await hintedPaths(s.task, r.brain);
    }
    const outside = await outsideScope(s, r.tools.changes.files.map((f) => ({ path: f.path, action: f.action })), r.brain, w.scopeHints);
    const fresh = outside.filter((p) => !(w.outside ?? []).includes(p));
    if (!outside.length) {
      w.outside = undefined;
      return;
    }
    w.outside = outside;
    if (fresh.length) await r.log.note(`Staged beyond what the task pointed at: ${outside.slice(0, 6).join(", ")}.`);
    // Said while the model can still act on it, and only once a job: after that the report is where it belongs.
    if (!w.scopeSaid && !w.finished) {
      w.scopeSaid = true;
      w.scopeNote = scopeNote(outside) ?? undefined;
    }
    await r.save();
  } catch (err) {
    if (err instanceof LostClaim || err instanceof Park || err instanceof Yield || err instanceof BudgetStop || err instanceof EndJob) throw err;
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: the scope note could not be worked out");
  }
}

/** With nothing staged there can still be a branch to check: a lead's merged parts, or a localize job's translations. */
const wholeBranch = (s: AgentState): boolean => ((s.team?.stage === "final" || s.safety?.kind === "fix") && s.commits.length > 0) || s.unchecked === true;

export async function workPhase(r: Run): Promise<void> {
  const s = r.state;
  const w = s.work;
  await settleLayer(r);
  if (w.roundStartPaise === undefined) {
    w.roundStartPaise = (await r.money()).spent;
    w.roundStartedAt = r.now();
  }
  if (w.excerpts === undefined) {
    // A free-form job is not shown slivers of files it may not need (the guided flow's excerpts led the work to them); it is shown where the index points, once.
    w.excerpts = s.mode === "freeform" && !s.located?.targets.length ? "" : await excerptsOf(r);
    if (s.mode === "freeform" && w.hints === undefined) w.hints = await hintsOf(r);
    if (w.look === undefined) w.look = await lookOf(r);
    if (w.direction === undefined) w.direction = await directionOf(r);
    await r.log.note("Starting the work.");
  }
  let rounds = 0;
  for (;;) {
    if (r.signal.aborted) throw new LostClaim();
    // One advance of a Workflow does a few rounds and gives way (every round is saved, so the next picks up exactly here).
    if (r.env.turnsPerAdvance !== undefined && rounds >= r.env.turnsPerAdvance && !w.finished) {
      await r.save();
      throw new Yield();
    }
    rounds += 1;
    // A turn that was half done (a restart, or the person answering a question) is finished first.
    const open = w.exchanges.at(-1);
    if (open && open.results.length < open.calls.length) {
      await executeCalls(r, open);
    } else if (layerDue(r)) {
      // A localize job goes on after what is staged is checked and committed (layers.ts).
      w.layering = true;
      await r.log.decision(`${r.tools.changes.size} files are ready: checking and committing them before going on with the rest.`);
      break;
    } else if (!w.finished) {
      if (w.turns >= (s.mode === "freeform" ? freeformStepCap(w) : TURNS_MAX)) {
        w.finished = true;
        w.doneSummary ??= "I reached the most steps one job takes, so I stopped there with what is staged.";
        r.note("I stopped at the most steps one job takes, so the work may be unfinished.");
      } else if (w.badTurns >= BAD_TURNS_MAX) {
        throw new EndJob("failed", "I kept getting nowhere: my last several steps all failed, so I stopped instead of spending your money on more.");
      } else {
        await modelTurn(r);
      }
    }
    if (w.finished) break;
    // The tests covering what this round changed, while the edit is still the model's last thought (spotCheck), and once, what it
    // touched that the task never pointed at (scopeCheck).
    await spotCheck(r);
    await scopeCheck(r);
  }
  // A question is answered from the values the code holds: what it asks about is in the answer, by name and by value.
  if (s.classification?.type === "question" && r.tools.changes.empty && w.doneSummary) await addMissingValues(r);
  // A merge is a change even when its resolution leaves the files as the branch has them (keeping this branch's side): the commit has two parents.
  // A lead (code/team) has things to do after its own work: the contracts that needed no change hand over to the helpers, and the full check goes on after a fix that changed nothing.
  if (s.team?.stage === "contracts" && r.tools.changes.empty) { await afterContracts(r, { none: true }); return; }
  // A localize job whose work is all committed already (in layers, or when its budget ran out) is still looked at in the running app, and opens its pull request.
  s.phase = !r.tools.changes.empty || s.merge || wholeBranch(s) ? "verify" : s.commits.length && layered(s, r.ws.own) ? (screensDue(r) ? "screens" : "commit") : "report";
  await r.save();
}

const plain = (t: string): string => t.toLowerCase().replace(/[`*_#>|~-]+/g, " ").replace(/\s+/g, " ").trim();
/** Words shorter than this are not an answer of their own ("Now I will call done."). */
export const ANSWER_WORDS_MIN = 80;

/**
 * THE ANSWER OF A JOB THAT CHANGES NOTHING (a question, a refusal). The model often writes the answer as its words (beside done, or in the turn before, when it
 * was nudged) and then calls done with a SHORTER summary, which was all the report kept: the first reality run lost "getCharset" and "utf-" from a charset answer
 * that had them, and "I can't" from a refusal that said it ("I could not" was left). So the words and the summary are both kept, the words first, unless one
 * already holds the other.
 */
export function answerOf(summary: string, said: ReadonlyArray<string | undefined>): string {
  const sum = summary.trim();
  const words = said.map((x) => (x ?? "").trim()).filter((x) => x.length >= ANSWER_WORDS_MIN).sort((a, b) => b.length - a.length)[0];
  if (!words) return sum;
  const ps = plain(sum);
  const pw = plain(words);
  if (!ps || pw.includes(ps)) return cut(words, ANSWER_MAX_CHARS);
  if (ps.includes(pw)) return sum;
  return cut(`${words}\n\n${sum}`, ANSWER_MAX_CHARS);
}

/** The files the model read, in the order it read them (a read_file call's path; a grep of one file). */
export function pathsRead(exchanges: ReadonlyArray<Pick<Exchange, "calls">>): string[] {
  const out: string[] = [];
  for (const ex of exchanges) {
    for (const c of ex.calls) {
      if (c.name !== "read_file" && c.name !== "grep") continue;
      let path: unknown;
      try { path = (JSON.parse(c.arguments || "{}") as { path?: unknown }).path; } catch { continue; }
      if (typeof path === "string" && /\.[A-Za-z0-9]{1,8}$/.test(path) && !isSecretPath(path) && !out.includes(path)) out.push(path);
    }
  }
  return out;
}

/**
 * A question's answer is the model's own words, and a model paraphrases: "a 60-second window" for `windowMs: 60000`, the one value the question asked for left
 * unnamed (the smoke run, twice). The configuration and constants of the files it read, and of the config files those import, are taken (chat/facts.ts); the
 * ones the question asks about (a name that shares a word with it) and the ones on lines the answer cites must be in the answer, by name and by value. A fact
 * that is not is added to the answer in a line of its own with its file and line. Nothing is asked of a model.
 */
async function addMissingValues(r: Run): Promise<void> {
  const w = r.state.work;
  const answer = w.doneSummary ?? "";
  const read = readOrNull(r);
  const seen = pathsRead(w.exchanges).slice(0, 6);
  const imported: string[] = [];
  for (const p of seen.slice(0, 4)) {
    const n = await r.brain.neighbors(p).catch(() => null);
    for (const q of n?.imports ?? []) if (isConfigPath(q)) imported.push(q);
  }
  const { facts, texts } = await gatherFacts([...seen.filter(isConfigPath), ...imported, ...seen], read, { files: 6 });
  const missing = missingFacts(facts, r.state.task, answer);
  // An answer that names no file it was read from is given the places it comes from (the files read that hold the names it uses).
  const sources = sourcesFor(answer, new Map([...texts].filter(([p]) => seen.includes(p))));
  if (!missing.length && !sources.length) return;
  w.doneSummary = withSources(withMissing(answer, missing), sources);
  if (missing.length) await r.log.note(`The answer left out ${missing.map((f) => f.name).join(", ")} from the code, so ${missing.length === 1 ? "it was" : "they were"} added.`);
  if (sources.length) await r.log.note(`The answer named no file, so the files it comes from were added: ${sources.join(", ")}.`);
  await r.save();
}

/**
 * What the person said while the job worked (POST /v1/code/jobs/:id/message) goes into the state, where the next model turn shows it as
 * their words. It is acknowledged only once it is saved, so a restart between the two shows it again rather than never; the ids keep it
 * from being shown twice.
 */
export async function takeSaid(r: Run): Promise<void> {
  const inbox = r.deps.live?.inbox;
  if (!inbox) return;
  let pending: Awaited<ReturnType<typeof inbox.pending>>;
  try { pending = await inbox.pending(r.jobId); } catch { return; }
  if (!pending.length) return;
  const w = r.state.work;
  const have = new Set((w.said ?? []).map((m) => m.id));
  const fresh = pending.filter((m) => !have.has(m.id));
  if (fresh.length) {
    w.said = [...(w.said ?? []), ...fresh.map((m) => ({ id: m.id, text: m.text, at: m.at }))].slice(-SAID_KEEP);
    for (const m of fresh) await r.log.note(`The person added: ${cut(m.text, 200)}`);
    await r.save();
  }
  await inbox.ack(r.jobId, pending.map((m) => m.id)).catch(() => undefined);
}

/**
 * How this job treats its old tool results, decided once and kept: the agent's `contextStrategy`, else CODE_CONTEXT_STRATEGY, else the default. A job that
 * had already worked under the old way (it has folded notes, or turns behind it, and no strategy written down) goes on as it was: summary.
 */
function strategyOf(r: Run): ContextStrategy {
  const w = r.state.work;
  if (isStrategy(w.strategy)) return w.strategy;
  // A free-form job keeps its transcript (context.ts) unless the agent or CODE_CONTEXT_STRATEGY names another.
  const configured = r.deps.contextStrategy ?? getConfig().CODE_CONTEXT_STRATEGY ?? (r.state.mode === "freeform" ? "transcript" : CONTEXT_STRATEGY_DEFAULT);
  w.strategy = w.turns > 0 || w.digests.length > 0 || w.summary ? "summary" : configured;
  return w.strategy;
}

async function modelTurn(r: Run): Promise<void> {
  const s = r.state;
  const w = s.work;
  const d = r.deps;
  await r.renew();
  const saidBefore = w.said?.length ?? 0;
  await takeSaid(r);
  const strategy = strategyOf(r);
  await fold(s, r.model(), strategy);
  const install = (await r.brain.baselinePlan().catch(() => [])).find((x) => x.kind === "install")?.cmd;
  const view = await r.brain.status().catch(() => null);
  const rules = (view?.conventions?.rules ?? []).map((x) => `${x.path}:\n${x.text}`).join("\n\n");
  // The project book's part a job needs (who it is for, where it is heading, recent work), after the brain's memory (project/book.ts).
  const book = typeof r.brain.book === "function" ? await r.brain.book().catch(() => null) : null;
  const memory = [(await r.brain.memory().catch(() => "")).replace(/\n## Project rules[\s\S]*?(?=\n## |$)/, ""), book ? bookForJobs(book) : ""].filter(Boolean).join("\n");
  const checks = (s.plan?.verify ?? []).map((v) => `${v.kind}: ${v.cmd}`).slice(0, 6);
  const brief = s.safety ? await briefFor(r) : "";
  const build = () => buildContext({
    strategy, state: s, ...(brief ? { brief } : {}), project: projectContext({ rules, memory, ...(install ? { install } : {}), kind: s.classification ? s.classification.type.replace("_", " ") : "" }),
    tools: r.tools.defs(), stagedLines: r.tools.changes.lines(), checks,
  });
  w.moneyNote = undefined;
  let ctx = build();
  const money = await r.money();
  const plan = (maxTokens?: number) => planRoute("write_code", s.classification!, {
    failures: w.badTurns + w.fixRounds, ...(w.lastTier ? { lastTier: w.lastTier as never } : {}), filesTouched: r.tools.changes.size,
  }, { ...(d.routeStats ? { store: d.routeStats } : {}), budget: { remainingPaise: money.remaining, inputChars: ctx.chars, ...(maxTokens ? { maxTokens } : {}) }, tiers: tiersForTurn(r) });
  let route = await plan();
  // THE LAST OF THE MONEY IS STILL MONEY. A turn is reserved at its worst case: the whole room a tier may write, thinking included, which on the code tier is
  // several times what a turn really costs. So a job stopped "for money" with a fifth of its budget unspent, often one turn before the `done` that would have
  // opened its pull request (a rename across 17 files: checks green, 594 of 3,000 paise left, cancelled). When the full room cannot be paid for but a short
  // answer can, the turn is run with that short room and little thinking, and the model is told to finish: a `done`, or one last small edit, fits in it.
  let tight = false;
  if (route.stop === "budget" && r.tools.changes.size > 0) {
    w.moneyNote = "The job's money is nearly spent: this turn can only be a short one, and there may not be another. Call done now with what is staged if it does the task; if one small edit is still owed, make it and call done.";
    ctx = build();
    const short = await plan(TIGHT_TOKENS);
    if (!short.stop) { route = short; tight = true; } else { w.moneyNote = undefined; }
  }
  // No `maxTokens` in that budget: tiersForTurn already holds each tier to what a work turn asks of it (workTokens: the answer AND the room a thinking
  // tier is given). Capped at the answer alone, the router found the strong tier affordable, the gateway then counted the thinking too and refused the
  // very call the router had chosen, and the job stopped for money with a third of its budget unspent instead of going on on a tier it could pay for.
  if (route.stop) throw new BudgetStop(route.needPaise ?? 0);

  const call = d.call ?? callModel;
  // The room this turn may write: the tier's, and at least the answer's plus what the model will really think at the tier's level (a model that has no "medium"
  // thinks "high": DeepSeek V4.1 Flash thought 6,144 tokens and was cut off with nothing written, four times in one job).
  const tierSet = tiersForTurn(r)[route.tier];
  const thinker = route.model ?? tierSet?.models[0];
  const room = tight ? TIGHT_TOKENS : Math.max(tierSet?.maxTokens ?? WORK_TOKENS, thinker && tierSet ? WORK_TOKENS + reasoningAllowance(reasoningParam(thinker, tierSet.reasoning)) : WORK_TOKENS);
  // Adaptive effort (agent/effort.ts): a free-form turn that carries out a decision thinks at "low"; one that decides keeps the tier's level.
  const feedback = feedbackMark(w.feedback ?? w.spotFeedback ?? w.testFeedback ?? w.designFeedback ?? w.pageFeedback ?? w.reviewFeedback ?? "");
  let reasoning: Reasoning | undefined;
  if (s.mode === "freeform" && (d.effort ?? getConfig().CODE_EFFORT) === "adaptive" && tierSet) {
    const e = turnEffort({ exchanges: w.exchanges, freshFeedback: !!feedback && feedback !== w.feedbackSeen, answered: w.answeredAt === w.turns, said: (w.said?.length ?? 0) > saidBefore });
    const level = effortLevel(tierSet.reasoning, e.effort);
    if (level !== tierSet.reasoning) { reasoning = level; w.lowTurns = (w.lowTurns ?? 0) + 1; }
  }
  if (tight && tierSet) reasoning = effortLevel(tierSet.reasoning, "low");
  w.feedbackSeen = feedback || undefined;
  // The scope note is said once and is spent: the turn it was shown to has had it.
  w.scopeNote = undefined;
  let res;
  try {
    res = await call({
      tier: route.tier, ...(route.model ? { model: route.model } : {}), ...(reasoning ? { reasoning } : {}), messages: ctx.messages, tools: [...r.tools.defs()], toolChoice: "auto",
      purpose: "agent.work", budget: "job", jobId: r.jobId, userId: r.userId, step: w.turns, maxTokens: room, signal: r.signal,
      // A kept transcript only grows at its end, so Claude reads the turns before from its prompt cache (gateway.ts PROMPT CACHING); the other strategies
      // rewrite the task block every turn, which a mark after it would only pay to write again.
      growing: strategy === "transcript",
    }, d.gateway);
  } catch (err) {
    if ((err as { name?: string })?.name === "ModelUnavailable") {
      w.badTurns += 1;
      r.note("A model could not be reached for one step, so it was tried again.");
      await r.save();
      if (w.badTurns >= 3) throw new EndJob("failed", "No model could be reached just now. Nothing was committed; try again in a little while.");
      await d.sleep(1500);
      return;
    }
    if ((err as { name?: string })?.name === "AbortError") throw new LostClaim();
    throw err;
  }
  w.turns += 1;
  w.lastTier = route.tier;
  w.lastModel = res.model;
  if (d.live?.progress) {
    const spent = await r.money().catch(() => null);
    if (spent) r.progress({ t: "cost", spentPaise: spent.spent, budgetPaise: spent.budget, at: r.now() });
  }
  // What goes into the checkpoint holds no secret: a call whose arguments look like one is kept without them (and refused when it runs).
  const calls = res.toolCalls.map((t, i) => {
    const id = t.id || `call_${w.turns}_${i}`;
    if (!argsHoldSecret(t.arguments)) return { id, name: t.name, arguments: t.arguments };
    r.held.set(id, t.arguments);
    return { id, name: t.name, arguments: WITHHELD_ARGS };
  });
  const ex: Exchange = { text: redactText(res.text.trim(), 4000), calls, results: [], model: res.model };
  w.exchanges.push(ex);
  if (!calls.length) {
    // Words and no tool: once it is nudged (the words are kept: often they are the answer); twice and the words are taken as the answer.
    if (w.nudged || !ex.text) {
      w.finished = true;
      w.doneSummary = ex.text ? (r.tools.changes.empty ? answerOf(ex.text, [w.draft]) : ex.text) : "I had nothing to add.";
    } else {
      w.nudged = true;
      w.badTurns += 1;
      if (ex.text.length >= ANSWER_WORDS_MIN) w.draft = ex.text;
    }
    await r.save();
    return;
  }
  w.nudged = false;
  await r.save();
  await executeCalls(r, ex);
}

// ------------------------------------------------------------------ verify

const INSTALL: Partial<Record<StackKind, string>> = {
  next: "npm install", "vite-react": "npm install", "vite-vue": "npm install", "vite-svelte": "npm install", expo: "npm install", fastify: "npm install", express: "npm install",
  flutter: "flutter pub get", fastapi: "python -m venv .venv && .venv/bin/python -m pip install -r requirements.txt", django: "python -m venv .venv && .venv/bin/python -m pip install django",
};

const kindOfCheck = (cmd: string): BaselineKind =>
  /\b(?:tsc|typecheck|analyze|check)\b/.test(cmd) ? "typecheck" : /\blint\b/.test(cmd) ? "lint" : /\bbuild\b/.test(cmd) ? "build" : "test";

/** The checks to run on the staged edits: the plan's, after the project's install; a new project's are its stack's. */
async function verifyChecks(r: Run): Promise<CheckSpec[]> {
  const s = r.state;
  const out: CheckSpec[] = [];
  if (s.newProject?.stackKind) {
    const kind = s.newProject.stackKind as StackKind;
    const install = INSTALL[kind];
    if (install) out.push({ kind: "install", cmd: install, cwd: "" });
    for (const cmd of checksFor(kind)) out.push({ kind: kindOfCheck(cmd), cmd, cwd: "" });
    return out;
  }
  const installs = (await r.brain.baselinePlan().catch(() => [])).filter((x) => x.kind === "install").slice(0, 2).map(checkOf);
  const verify = (s.plan?.verify ?? []).slice(0, 6).map((v) => ({ kind: v.kind, cmd: v.cmd, cwd: v.cwd }));
  if (verify.length) return [...installs, ...verify];
  // A job with no plan to name its checks (free-form, or a merge) is checked by everything the project has: its typecheck, lint, tests and build.
  if (s.mode === "freeform" || s.merge || s.team) {
    const all = (await r.brain.baselinePlan().catch(() => [])).filter((x) => x.kind !== "install").slice(0, 6).map(checkOf);
    return all.length ? [...installs, ...all] : [];
  }
  return [];
}

/** A digest of the staged edits: what verify passed, and what the commit checks it is committing. */
export function stagedFingerprint(r: Run): string {
  return fingerprintOf(r.tools.changes.files.map((f) => [f.path, f.content]));
}

/** Runs the checks on the staged edits and compares them to the baseline. Does not change the phase. */
export async function runVerify(r: Run, round: number): Promise<{ v: VerifyState; feedback?: string }> {
  const s = r.state;
  const none = (note: string, ran = false): { v: VerifyState } => ({
    v: { ran, ok: true, summary: note, checks: [], broke: [], alreadyBroken: [], fixed: [], note, round },
  });
  // A merge with a marker still in a file is not a merge: nothing runs on it, and the model is told which file.
  if (s.merge) {
    const left = r.tools.changes.files.filter((f) => f.content !== null && hasConflictMarkers(f.content)).map((f) => f.path);
    if (left.length) {
      const why = `Conflict markers (<<<<<<<, =======, >>>>>>>) are still in ${left.slice(0, 5).join(", ")}. Resolve them before anything is checked.`;
      return { v: { ran: false, ok: false, summary: why, checks: [], broke: left.map((p) => `conflict: ${p}`), alreadyBroken: [], fixed: [], note: why, round }, feedback: why };
    }
  }
  const checks = await verifyChecks(r);
  if (!checks.length) return none("The project has no checks X0 Bot could find.");
  let overlay;
  try { overlay = r.tools.changes.toOverlay(); } catch (err) {
    if (err instanceof Refused) return none(err.message);
    throw err;
  }
  await r.log.note(`Running the project's checks on the staged edits (${checks.filter((c) => c.kind !== "install").map((c) => c.kind).join(", ") || "install"}).`);
  const out = await r.runStep(`verify:${s.layers?.length ? `${s.layers.length}.` : ""}${round}`, {
    commands: checkCommands(checks), timeoutSec: 900, estimateMinutes: 5, overlay, why: "Run the project's checks on the staged edits",
  });
  if (out.status === "cancelled") throw new LostClaim();
  if (out.status !== "done") return none(`No computer was free to run the checks (${cut(out.reason, 120)}), so this change has not been checked.`);
  const results = resultsOf(parseMarkers(out.outputTail));
  if (!results.length) return none("The checks ran, but their output could not be read, so this change has not been checked.");

  const base = s.baseline?.status === "recorded" ? s.baseline.results ?? [] : null;
  const touched = [...new Set([...r.tools.changes.paths(), ...(s.unchecked ? s.committedPaths ?? [] : [])])];
  const cmdOf = (kind: string) => describeCheck(checks.find((c) => c.kind === kind) ?? { kind: kind as BaselineKind, cmd: kind, cwd: "" });
  const cmp = compareToBaseline(base, results, { touched });
  await logComparison(r.log, cmp, results.map((x) => ({ ...x, cmd: cmdOf(x.kind) })));
  const verdict = new Map(cmp.checks.map((c) => [c.kind, c.status]));
  const v: VerifyState = {
    ran: true, ok: cmp.ok, summary: cmp.summary, round,
    checks: results.filter((x) => x.kind !== "install").map((x) => ({ kind: x.kind, exitCode: x.exitCode, summary: x.summary, failing: x.failing ?? [], status: verdict.get(x.kind) ?? (x.exitCode === 0 ? "passed" : "broke") })),
    broke: cmp.broke.map((f) => (f.name === f.kind ? f.kind : `${f.kind}: ${f.name}`)), alreadyBroken: cmp.alreadyBroken.map((f) => (f.name === f.kind ? f.kind : `${f.kind}: ${f.name}`)),
    fixed: cmp.fixed.map((f) => (f.name === f.kind ? f.kind : `${f.kind}: ${f.name}`)),
  };
  const bad = new Set(cmp.broke.map((f) => f.kind));
  const feedback = cmp.ok ? undefined : [cmp.summary, ...results.filter((x) => bad.has(x.kind)).map((x) => `--- ${x.kind} (exit ${x.exitCode}) ---\n${x.output.slice(-1500)}`)].join("\n");
  return { v, ...(feedback ? { feedback } : {}) };
}

/**
 * THE FIX IS PROVED BY A TEST OF ITS OWN. A fix that passes the project's checks has only been shown not to break what was already tested; the edge case the task names
 * (a missing id, an empty list, a boundary) is usually in no test, and it is the case a hidden test asks about (the smoke run: the checks passed, one of four hidden tests
 * did not). So, once, before the checks run on a change to source with no test staged, the model is asked for one small focused test of the changed behaviour in the
 * project's own style, and the checks then run with it in. Only where there is a test command to run it with, only for a change that is code, only for a plain job
 * (not a merge, a PR-care job, a team's part or a new project), and only while the budget has the room for another round; otherwise the checks go ahead as they were.
 */
export const TEST_ROUND_MIN_PAISE = 20;
export const TEST_ROUND_MIN_SHARE = 0.3;
const TEST_ASK = "Your change is staged and no test covers it. Before the checks run, add or extend ONE focused test for the behaviour you changed, at the edge the task names, "
  + "in the project's own test files and style. Keep it small, change no other test, then call done again.";

export async function testWanted(r: Run): Promise<boolean> {
  const s = r.state;
  const w = s.work;
  if (w.testAsked || w.layering || s.merge || s.care || s.team || s.part || s.newProject) return false;
  if (!(r.deps.proveFix ?? getConfig().CODE_PROVE_FIX)) return false;
  const type = s.classification?.type;
  if (type !== "bug_fix" && type !== "feature" && type !== "small_edit") return false;
  const staged = r.tools.changes.paths();
  if (staged.some((p) => isTestPath(p))) return false;
  if (!staged.some((p) => ["source", "markup"].includes(classOf(p)))) return false;
  if (!(await r.brain.baselinePlan().catch(() => [])).some((x) => x.kind === "test")) return false;
  const money = await r.money();
  if (money.remaining < Math.max(TEST_ROUND_MIN_PAISE, TEST_ROUND_MIN_SHARE * money.budget)) return false;
  return s.mode === "freeform" || w.turns + 3 <= TURNS_MAX;
}

/**
 * WHAT THE CHANGE TOOK AWAY (surface.ts), once the checks have passed: an exported name or a route the branch had and the
 * staged edits do not, that no test missed and the task did not ask to remove. Nothing for a merge (the removals in a
 * merged-in branch are other people's commits) and nothing when the task asked for something to go.
 */
async function lostOnBranch(r: Run): Promise<Lost[]> {
  const s = r.state;
  if (s.merge || s.newProject) return [];
  // Whether the task asked for that is the classifier's to read ("add a drop-down" removes nothing); the words are for when no model did.
  if (s.classification?.removes ?? REMOVAL_ASKED.test(s.task)) return [];
  try {
    const files = await surfaceInput(r.tools.changes.files, (path) => r.tools.onBranch(path));
    return lostSurface(files);
  } catch (err) {
    // The check is a courtesy, never the job: what it cannot read it says nothing about.
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: the surface check could not be made");
    return [];
  }
}

export async function verifyPhase(r: Run): Promise<void> {
  const s = r.state;
  const w = s.work;
  // A fix of /safety: words that say what was wrong go before the checks, so that what is committed is what they saw.
  if (s.safety && (await hush(r))) return;
  // Asked for a test, and the model has answered: the checks run with it in.
  w.testFeedback = undefined;
  // A lead whose helpers' parts are all merged has nothing staged and everything to check: the branch is what is verified. With nothing merged into this project there is nothing to check.
  if (r.tools.changes.empty && !s.merge && !wholeBranch(s) && !s.safety?.whole) {
    s.phase = "report";
    await r.save();
    return;
  }
  // The fix is proved by a test of its own (testWanted): asked for once, then the checks run with it in.
  if (await testWanted(r)) {
    const money = await r.money();
    w.testAsked = true;
    w.testFeedback = TEST_ASK;
    w.finished = false;
    w.runs = 0;
    w.nudged = false;
    w.badTurns = 0;
    w.roundStartPaise = money.spent;
    w.roundStartedAt = r.now();
    await r.log.decision("Before the checks, I asked for one focused test of the behaviour this change touches.");
    s.phase = "work";
    await r.save();
    return;
  }
  // Whatever was verified before is not what is staged now until the checks say so again, and the mid-work run's word is spent: verify's is the verdict.
  s.verified = undefined;
  w.spotFeedback = undefined;
  // A fix of /safety: which commit the checks start on is kept with the step, for a server that takes the step up later never saw it.
  const headNow = () => r.deps.projects.github.branchHead(repoRef(r.deps.projects, r.userId, r.project), r.branch);
  if (holds(s) && !(s.run?.tag === `verify:${w.fixRounds}` && s.safety!.green)) s.safety!.green = { on: await headNow() };
  const { v, feedback } = await runVerify(r, w.fixRounds);
  s.verify = v;
  if (holds(s)) {
    const { on } = s.safety!.green!;
    s.safety!.green = v.ran && v.ok && (await headNow()) === on ? { on, ...(r.tools.changes.empty ? { sha: on } : {}) } : undefined;
  }
  // The router learns how this round of writing went.
  const money = await r.money();
  await recordOutcome({
    taskType: s.classification?.type ?? "other", step: "write_code", model: w.lastModel ?? "unknown", success: v.ok && v.ran,
    paise: Math.max(0, money.spent - (w.roundStartPaise ?? money.spent)), ms: Math.max(0, r.now() - (w.roundStartedAt ?? r.now())),
  }, { ...(r.deps.routeStats ? { store: r.deps.routeStats } : {}), ...(r.deps.log ? { log: r.deps.log } : {}) });
  if (v.ok) {
    w.feedback = undefined;
    // The checks pass on what they cover. One round, once, for what they do not: something the project showed the rest of
    // itself and this change quietly dropped (surface.ts). It never blocks the commit; after its round it is reported.
    const lost = await lostOnBranch(r);
    // For a fix of /safety taking something away is often the fix: it is said, and not asked back.
    if (lost.length && !w.surfaceAsked && !s.safety) {
      w.surfaceAsked = true;
      w.feedback = lostFeedback(lost) ?? undefined;
      w.finished = false;
      w.runs = 0;
      w.nudged = false;
      w.badTurns = 0;
      w.roundStartPaise = money.spent;
      w.roundStartedAt = r.now();
      await r.log.decision(`The checks passed, but the change takes away ${lost.length === 1 ? "one thing" : `${lost.length} things`} no test covers: ${lost.slice(0, 4).map((l) => l.label).join(", ")}. Asked for ${lost.length === 1 ? "it" : "them"} back.`);
      s.phase = "work";
      await r.save();
      return;
    }
    if (lost.length) {
      v.lost = lost.map((l) => `${l.label} (${l.path})`);
      await r.log.note(`Still missing after the round, so it is in the report: ${v.lost.slice(0, 4).join("; ")}.`);
    }
    // Read by another model while the change is still staged: the commit clears the changeset, so this is the last place the
    // diff exists. It cannot stop the commit; what it finds keeps the PULL REQUEST a draft (prPhase).
    await readTheChange(r);
    // What the checks passed on is written down: the commit is made of exactly this, and of nothing the checks did not see.
    s.verified = stagedFingerprint(r);
    // A job built from an approved design runs the app and looks at it before it is committed (design.ts); every other job commits.
    // A job that changed what people see runs the app and keeps real screenshots of it for the report (screens.ts).
    s.unchecked = undefined;
    s.phase = w.layering || s.safety ? "commit" : designDue(r) ? "design" : screensDue(r) ? "screens" : "commit";
    await r.save();
    return;
  }
  // What a fix of /safety has committed already goes to its pull request, a draft; what the checks refuse stays out, and its findings stay open.
  // A branch that is only looked at again is not worked on for what its checks say: its pull request stays a draft.
  if (s.safety?.whole && r.tools.changes.empty) {
    s.phase = "pr";
    await r.save();
    return;
  }
  if (w.fixRounds >= FIX_ROUNDS_MAX && s.safety?.kind === "fix" && s.commits.length) {
    r.tools.changes.clear();
    r.note(`The checks still failed after ${FIX_ROUNDS_MAX} rounds of fixes, so I left the last changes out.`);
    s.phase = "pr";
    await r.save();
    return;
  }
  if (w.fixRounds >= FIX_ROUNDS_MAX) {
    await r.save();
    throw new EndJob("failed", `The checks still fail after ${FIX_ROUNDS_MAX} rounds of fixes, so I stopped. ${s.team ? "What the helpers built is merged on the branch, and no pull request was opened." : s.layers?.length ? "The parts committed before this are on the branch, and no pull request was opened." : "Nothing was committed."} ${v.summary}`);
  }
  w.fixRounds += 1;
  w.feedback = feedback;
  w.finished = false;
  w.runs = 0;
  w.nudged = false;
  w.badTurns = 0;
  w.roundStartPaise = money.spent;
  w.roundStartedAt = r.now();
  await r.log.decision(`The checks found something this change broke. Fix round ${w.fixRounds} of ${FIX_ROUNDS_MAX}.`);
  s.phase = "work";
  await r.save();
}

// ------------------------------------------------------------------ commit

/** Whether every staged file is already on the branch as staged: a commit that was made and not written down. */
async function alreadyOnBranch(r: Run): Promise<boolean> {
  for (const f of r.tools.changes.files) {
    const there = await readOrNull(r)(f.path);
    if (f.content === null ? there !== null : there !== f.content) return false;
  }
  return r.tools.changes.size > 0;
}

/** The commit was asked for edits the checks have not passed: never made. A bug in whoever asked, not a thing a job can do. */
export class Unverified extends Error {
  constructor() {
    super("the staged edits were not verified: no commit is made of edits the checks have not passed");
    this.name = "Unverified";
  }
}

/** GitHub's refusal of a push, in its own words and with its link, and what happens now: Tailzu does not go round it, and waits for the person. */
function refusalWords(branch: string, err: GithubRefusal): string {
  const said = redactText(err.said || "GitHub gave no reason.", 600);
  return `GitHub refused the push to ${branch}. Exactly what GitHub said: "${said}"${err.links.length ? ` Its link: ${err.links.join(" ")}` : ""} `
    + "X0 Bot does not try to get round a rule like this, and pushed nothing else. Change the rule on GitHub, or take the change through a pull request, then tell me to try again; or stop.";
}

/**
 * Commits the staged edits (no-op when nothing is staged). Parks when the policy asks. Throws EndJob when it refuses.
 *
 *   VERIFY COMES FIRST, AND THE COMMIT CHECKS IT. What is committed must be exactly what the checks passed (`state.verified`, set by verify): a commit of
 *   anything else is refused with Unverified before GitHub is asked for anything, so no order of phases, no model turn and no restart can commit edits unchecked.
 *   A MERGE (a PR-care job for a conflict) is committed as a merge commit with two parents, through the policy: never a rebase, never a force.
 *   A PUSH GITHUB REFUSES (a protection rule) is not worked round: the job stops, tells the person exactly what GitHub said with the link it gave, and waits.
 */
/** The most of the map's JSON a commit carries: a map bigger than this stays in the brain only. */
const MAP_JSON_MAX = 900_000;

/**
 * A change's files and the project map of the code as they leave it (.xode/map.json, .xode/MAP.md), made from the brain with only the changed
 * files read again and no model, so the next request lands on the exact lines. Not for a merge or a team's part (several branches would each
 * write the same two files), never what stops a commit, and the map is Xode's alone: a change the model made to it is not committed. What else is in .xode/ (the words
 * chosen for each language, localize/guide.ts) goes with the rest.
 */
const MAP_FILES: readonly string[] = [`${MAP_DIR}/map.json`, `${MAP_DIR}/MAP.md`];
async function withMap(r: Run, files: CommitFile[], skip: boolean): Promise<CommitFile[]> {
  const own = files.filter((f) => !MAP_FILES.includes(f.path));
  if (skip || !own.length || !getConfig().CODE_PROJECT_MAP_FILES) return files;
  try {
    const map = await r.brain.mapAfter(own);
    if (!map) return files;
    const json = JSON.stringify(map);
    if (json.length > MAP_JSON_MAX) return files;
    return [...own, { path: MAP_FILES[0]!, content: json }, { path: MAP_FILES[1]!, content: mapMarkdown(map) }];
  } catch {
    return files;
  }
}

export async function commitStaged(r: Run, o: { partial?: boolean } = {}): Promise<string | null> {
  const s = r.state;
  if (r.tools.changes.empty && !s.merge) return null;
  if (s.verified !== stagedFingerprint(r)) throw new Unverified();
  const files = await withMap(r, r.tools.changes.toCommitFiles(), !!s.merge || !!s.team || !!s.safety);
  const repo = repoRef(r.deps.projects, r.userId, r.project);
  const head = await r.deps.projects.github.branchHead(repo, r.branch);
  const view = await r.brain.status().catch(() => null);
  const merge = s.merge;
  const nothing = s.commits.length ? "This last part was not committed; what came before it is on the branch." : "Nothing was committed.";
  if (merge && merge.stage !== "uptodate" && head !== merge.headSha && !(s.commit && !s.commit.sha)) {
    throw new EndJob("failed", `The branch changed while ${merge.base} was being merged into it, so I did not commit over the new work. Nothing was committed; the next check will merge again.`);
  }
  const message = s.commit?.message && !s.commit.sha ? s.commit.message
    : (merge ? `Merge ${merge.base} into ${r.branch}\n\nThe conflicts were resolved by X0 Bot (job ${r.jobId.slice(0, 8)}). ${merge.conflicted.length ? `They were in ${merge.conflicted.slice(0, 6).join(", ")}.` : "There were none."}`
      : (await fixUnder(r)) ? quietCommit(s, r.jobId) : commitMessage(s, { conventional: view?.conventions?.commits.style === "conventional", jobId: r.jobId })) + (o.partial ? "\n\nThis is part of the work: the budget ran out before the rest." : s.work.layering ? "\n\nThis is part of the work: the rest follows on this branch." : "");
  // A commit made just before a crash, and not written down: found on the branch, not made again.
  let parent: string | undefined;
  if (s.commit && !s.commit.sha && s.commit.base !== head && (await alreadyOnBranch(r))) {
    s.commit.sha = head;
  } else {
    s.commit = { base: head, message, files: r.tools.changes.lines() };
    await r.save();
    try {
      const made = merge
        ? await r.gated("commit", "commit the merge", (id) => r.ws.mergeCommit(files, message, merge.baseSha, id ? { approvalId: id } : {}))
        : await r.gated("commit", "commit the changes", (id) => r.ws.commit(files, message, id ? { approvalId: id } : {}));
      s.commit.sha = made.sha;
      parent = made.parentSha;
    } catch (err) {
      if (err instanceof PolicyError) throw new EndJob("failed", `${err.message} ${nothing}`);
      if (err instanceof ConnectorError && err.code === "branch_moved") throw new EndJob("failed", `Someone else changed this branch while I was working, so I did not commit over their work. ${nothing} Start again from the branch as it is.`);
      if (err instanceof GithubRefusal) {
        s.commit = undefined;
        const question = refusalWords(r.branch, err);
        s.waiting = { kind: "question", from: "push", question, options: ["Try again", "Stop"], at: r.now() };
        await r.log.question(question);
        throw new Park("answer", `GitHub refused the push: ${redactText(err.said || "no reason given", 140)}${err.links[0] ? ` ${err.links[0]}` : ""}`);
      }
      throw err;
    }
  }
  const sha = s.commit.sha!;
  s.commits.push(sha);
  // The checks saw exactly this, on the commit it now stands on; anything else is a commit they have not seen.
  if (holds(s)) s.safety!.green = s.safety!.green && parent === s.safety!.green.on ? { on: parent, sha } : undefined;
  s.baseSha ??= s.commit.base;
  s.committedPaths = [...new Set([...(s.committedPaths ?? []), ...r.tools.changes.paths()])];
  await r.log.step(`${merge ? "Merged" : "Committed"} ${sha.slice(0, 7)} to ${r.branch} (${r.tools.changes.size} file${r.tools.changes.size === 1 ? "" : "s"})`, r.tools.changes.paths());
  r.tools.changes.clear();
  r.tools.invalidate();
  await r.save({ headSha: sha, notes: `${merge ? "Merged" : "Committed"} ${sha.slice(0, 7)}.` });
  return sha;
}

export async function commitPhase(r: Run): Promise<void> {
  const s = r.state;
  const w = s.waiting;
  // GitHub refused the push and the person has answered: stop, or try again.
  if (w?.kind === "question" && w.from === "push") {
    if (w.answer === undefined) throw new LostClaim();
    await r.log.question(w.question, w.answer);
    // Which of the two is the model's to read ("no problem, go ahead" is not a no). A reply that is neither pushes nothing and ends nothing: it is asked again.
    const said = await readReply(r.model(), { question: w.question, options: ["Try again", "Stop"] }, w.answer);
    const again = said === 0 || (said === "unread" && /try\s+again/i.test(w.answer));
    const stop = said === 1 || (said === "unread" && !again && /\b(?:stop|no|cancel|abandon)\b/i.test(w.answer));
    if (!again && !stop) {
      const asked = askAgain(w, r.now());
      s.waiting = asked.waiting;
      await r.save();
      throw asked.park;
    }
    s.waiting = undefined;
    if (stop) {
      throw new EndJob("failed", "You chose to stop after GitHub refused the push. The edits were not pushed, and nothing on the branch changed.");
    }
  }
  // The last look before a commit of a fix of /safety: what is staged is what the checks saw, and says nothing.
  if (s.safety && (await stagedLoud(r))) {
    s.phase = "verify";
    await r.save();
    return;
  }
  if (!r.tools.changes.empty || s.merge || (s.commit && !s.commit.sha)) {
    const sha = await commitStaged(r);
    // A lead's own commits are steps of the team (code/team): the contracts hand over to the helpers, and a part merged by the runner merge flow goes back to the team.
    if (s.team?.merging !== undefined) { await afterConflict(r, sha ? { sha } : {}); return; }
    if (s.team?.stage === "contracts") { await afterContracts(r, sha ? { sha } : { none: true }); return; }
  }
  if (s.work.layering) { await nextLayer(r, s.commits.at(-1) ?? null); return; }
  s.phase = s.commits.length || s.safety?.whole ? "pr" : "report";
  await r.save();
}

// ---------------------------------------------------------------------- pr

/**
 * ONE JOB'S CHANGE, READ BY ANOTHER MODEL (review.ts), once the checks have passed and while the edits are still STAGED: the commit
 * clears the changeset, so this is the last moment the diff exists. It cannot stop the commit; a blocker keeps the PULL REQUEST a draft. A team's part and a chat's answer have
 * long been read by a second model; a plain job's diff was the one thing nothing looked at. It is one call, it can only report, and a
 * blocker or a major leaves the pull request a draft with the reason. Skipped for a team or a merge (they have their own review), for a
 * job that changed nothing, and when `CODE_JOB_REVIEW` is off. A review nobody could make is said to be skipped, never recorded as a pass.
 */
async function readTheChange(r: Run): Promise<void> {
  const s = r.state;
  if ((s.review && !s.layers?.length) || s.team || s.part || s.merge || s.care) return;
  if (!(r.deps.jobReview ?? getConfig().CODE_JOB_REVIEW)) return;
  if (r.tools.changes.empty) return;
  try {
    const money = await r.money();
    const changes = await Promise.all(r.tools.changes.files.map(async (f) => ({
      path: f.path, before: await r.tools.onBranch(f.path).catch(() => null), after: f.content,
    })));
    const before = s.review;
    const brief = s.safety ? await briefFor(r) : "";
    s.review = await reviewJob({
      task: s.task, ...(brief ? { brief } : {}), summary: s.work.doneSummary ?? "", changes, checks: s.verify?.summary ?? "",
      ...(s.plan?.steps.length ? { plan: s.plan.steps.map((x) => x.do) } : {}),
      ...(s.classification ? { classification: s.classification } : {}),
      ...(s.work.lastModel ? { writerModel: s.work.lastModel } : {}),
      remainingPaise: money.remaining,
    }, r.model(), r.now());
    // Layers are each read as they are committed: what was found bad in one is not forgotten because the next is good.
    if (before && (before.blocking || s.review.status !== "read")) s.review = before;
    if (s.review.status === "read") {
      await r.log.decision(`Read by ${s.review.model}, which did not write it: ${cut(s.review.summary, 200)}${s.review.blocking ? " The pull request stays a draft." : ""}`);
    } else {
      await r.log.note(`Nobody read this change: ${cut(s.review.note ?? "", 160)}.`);
    }
    await r.save();
  } catch (err) {
    if (err instanceof LostClaim || err instanceof Park || err instanceof Yield || err instanceof BudgetStop || err instanceof EndJob) throw err;
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: the change could not be read by another model");
  }
}

export async function prPhase(r: Run): Promise<void> {
  const s = r.state;
  const d = r.deps.projects;
  // A helper's work is merged into the lead's branch by the lead, and the lead opens the one pull request (code/team): a helper opens none.
  if (isHelperState(s)) {
    await r.log.step("Finished on its own branch; the lead merges it");
    s.phase = "report";
    await r.save();
    return;
  }
  // The branch holds work from the person's own folder that they have not shown anyone: xode brings the changes back there, and the pull request is theirs to open.
  if (s.folder) {
    await r.log.step("Left on its branch: it starts from your own folder");
    s.phase = "report";
    await r.save();
    return;
  }
  // A PR-care job pushes to a pull request that exists, and is not its description's to rewrite: the pull request is the person's (or Tailzu's earlier) and says what it is.
  if (s.care) {
    s.pr = { number: s.care.prNumber, url: s.care.prUrl, ready: true, existing: true };
    await stopping(r);
    await r.log.step(`Pushed to pull request #${s.care.prNumber}`);
    s.phase = "report";
    await r.save();
    return;
  }
  // What the fixes closed is looked at before anyone is told: what is still open goes back to work, or keeps the pull request a draft (code/safety/recheck.ts).
  if (s.safety?.kind === "fix" && !(await recheck(r))) return;
  // Everything holds, and the checks were green for another commit than the one that was looked at: they run once more, on this one.
  if (holds(s) && !s.safety!.open?.length && !s.safety!.unseen && s.verify?.ran && s.verify.ok && !mayBeReady(s.safety!) && movedAgain(s)) {
    s.phase = "verify";
    await r.save();
    return;
  }
  const money = await r.money();
  const worklog = await worklogMarkdown(r.jobId, { ...(r.deps.worklog ? { store: r.deps.worklog } : {}) });
  const team = s.team ? await teamPrSections(r) : undefined;
  // The branch of a fix of /safety is that check's, whoever works on it: what others can read of it says nothing, and only a fix that saw all of it hold marks it ready.
  const onFix = !!(await fixUnder(r));
  const body = onFix ? quietBody(s, r.jobId) : prBody(s, { worklog: team?.worklog ?? worklog, jobId: r.jobId, spentPaise: money.spent, design: designTextOf(r), ...(team ? { team: team.sections } : {}) });
  let pr: Awaited<ReturnType<typeof r.ws.openDraftPr>>;
  try {
    pr = await r.ws.openDraftPr(onFix ? quietTitle : prTitle(s), body);
  } catch (err) {
    // Looked at again on a branch that has nothing of its own (what it had is merged): there is no pull request to make ready.
    if (s.safety?.whole && err instanceof ConnectorError && err.code === "nothing_to_review") {
      s.phase = "report";
      await r.save();
      return;
    }
    if (!(err instanceof ConnectorError) || err.code !== "no_drafts") throw err;
    // A plan with no drafts. One that a person opened by hand is gone on with; else the work is on its branch, and that is where the job ends: nothing it made is lost.
    const open = await d.github.findOpenPull(repoRef(d, r.userId, r.project), r.branch);
    if (!open) {
      s.notes.unshift(noDrafts(r.branch));
      s.phase = "report";
      await r.save();
      return;
    }
    pr = { prNumber: open.number, prUrl: open.url, existing: true };
  }
  if (pr.existing && !s.safety?.whole && !onFix) {
    // The pull request is open already (an earlier round of this job, or the person's): its description is brought up to date.
    await gateFree({
      ...gateBase(d, r.userId, r.project), attended: true, action: "pr.comment", branch: r.branch, ownBranch: true,
      summary: () => ({ pullRequest: pr.prNumber, updates: "the description" }),
      run: () => d.github.updatePull(repoRef(d, r.userId, r.project), pr.prNumber, { body }),
    });
  }
  s.pr = { number: pr.prNumber, url: pr.prUrl, ready: s.pr?.ready ?? false, ...(pr.existing ? { existing: true } : {}) };
  // What stands on GitHub, and not what this job last wrote down: a person may have marked it ready by now, or a server died right after it did.
  if (holds(s)) s.pr.ready = !(await d.github.getPull(repoRef(d, r.userId, r.project), pr.prNumber)).draft;
  await r.log.step(`${pr.existing ? "Updated" : "Opened"} the draft pull request #${pr.prNumber}`);
  await r.save();
  // Ready for review only when the checks ran and found nothing this change broke.
  // Ready needs green checks AND a reader who found nothing bad enough to stop it.
  const green = s.verify?.ran === true && s.verify.ok && (!s.team || (s.safety ? mergedClean(s.team) : teamClean(s.team))) && !s.review?.blocking && (!holds(s) || mayBeReady(s.safety!));
  if (holds(s) && !green) await heldBack(r);
  if (onFix) {
    await stopping(r);
    await r.log.decision("This branch holds a fix that has to be looked at again, so the pull request stays a draft.");
  } else if (green && !s.pr.ready && !s.readyDenied) {
    try {
      await r.gated("ready", "mark the pull request ready for review", (id) => markReady(d, r.userId, r.projectId, r.branch, { attended: true, ...(id ? { approvalId: id } : {}) }));
      s.pr.ready = true;
      await r.log.decision("The checks are green, so the pull request is marked ready for review.");
    } catch (err) {
      if (err instanceof ConnectorError && !(err instanceof PolicyError) && ["pr_not_open", "pr_merged", "not_found"].includes(err.code)) {
        r.note(`The pull request could not be marked ready (${err.code.replace(/_/g, " ")}).`);
      } else if (err instanceof PolicyError) {
        r.note(`The pull request was left as a draft: ${err.message}`);
      } else throw err;
    }
  } else if (!green) {
    await r.log.decision(s.verify?.ran && s.verify.ok && s.safety?.open?.length ? "Not everything on the list is closed, so the pull request stays a draft." : s.verify?.ran && s.verify.ok && s.safety?.unseen ? "Not all of the change could be read again, so the pull request stays a draft." : s.verify?.ran && s.verify.ok && s.team ? "Not every part of the team's work is in, or a review left a problem open, so the pull request stays a draft." : s.verify?.ran ? s.verify.ok ? "The branch changed after the checks, so the pull request stays a draft." : "The checks found something this change broke, so the pull request stays a draft." : "The checks did not run, so the pull request stays a draft.");
  }
  if (holds(s) && green) {
    // The last look: what was found to hold is what is there. A push that came in between is looked at like any other.
    if ((await d.github.branchHead(repoRef(d, r.userId, r.project), r.branch)) !== s.safety!.recheckedSha) {
      await draftAgain(r);
      if (movedAgain(s)) { await r.save(); return; }
      await heldBack(r);
    } else await allHolds(r);
  }
  s.phase = "report";
  await r.save();
}

/** Whether the branch may be gone over once more because it moved. Each time is counted, so that someone who pushes all the while does not keep a job going for ever. */
function movedAgain(s: AgentState): boolean {
  const n = s.safety!.moved ?? 0;
  if (n >= MOVES_MAX) return false;
  s.safety!.moved = n + 1;
  return true;
}

/** The pull request of a fix that does not hold as it is: a draft, or the person is told not to merge it. */
async function heldBack(r: Run): Promise<void> {
  const { safety } = r.state;
  await draftAgain(r);
  const why = safety!.open?.length ? "Something in this fix is still open" : safety!.unseen ? "Not everything this changed could be read again"
    : !r.state.verify?.ran ? "The project's checks did not run on it" : r.state.verify.ok ? "Not all of it was found good" : "The project's checks are not green on it";
  if (safety!.stuck) r.note(`${why}, and GitHub wouldn't make the pull request a draft again. Don't merge it yet.`);
  else if (safety!.back) r.note(`${why}, so the pull request is a draft again.`);
}

// ---------------------------------------------------------------- new project

/** A bare "just start" is a tap. One with more behind it ("go ahead and use React Native") is read with the rest of what they said (newproject/intake.ts). */
const SKIP = /^\s*(?:skip|you decide|just start|go ahead|no preference|up to you)\b/i;
const BARE_SKIP = new RegExp(`${SKIP.source}[\\s.!]*$`, "i");

export async function newProjectPhase(r: Run): Promise<void> {
  const s = r.state;
  const np = (s.newProject ??= { stage: "intake" });

  if (np.stage === "intake") {
    let input: IntakeInput = { request: s.task };
    const w = s.waiting;
    if (w?.kind === "question" && w.from === "intake" && w.answer !== undefined) {
      input = BARE_SKIP.test(w.answer) ? { proceed: true } : { reply: w.answer, soundsLikeProceed: SKIP.test(w.answer) };
      await r.log.question(w.question, w.answer);
      s.waiting = undefined;
    }
    const adv = await advanceIntake(r.userId, r.projectId, input, { model: r.model(), ...(r.deps.intake ? { store: r.deps.intake } : {}) });
    if (adv.state === "asking") {
      const q = adv.questions[0]!;
      s.waiting = { kind: "question", from: "intake", question: `${q.ask} (${q.why})`, at: r.now() };
      throw new Park("answer", q.ask);
    }
    const ms = planMilestones(adv.spec, adv.stack);
    const first = ms[1] ?? ms[0]!;
    np.planMd = adv.plan;
    np.stackKind = adv.stack.kind;
    np.specName = adv.spec.name;
    np.milestoneTask = [
      `Milestone ${first.k}: ${first.title}`, "", "Scope:", ...first.scope.map((x) => `- ${x}`), "", "Acceptance criteria:", ...first.acceptance.map((x) => `- ${x}`),
      "", "The whole plan is in PLAN.md; do this milestone only.",
    ].join("\n");
    np.nextMilestones = ms.slice(ms.indexOf(first) + 1).map((m) => `M${m.k}: ${m.title}`);
    np.stage = "plan_commit";
    await r.log.decision(`Planned ${adv.spec.name} as ${adv.stack.label}: ${adv.stack.reasons[0] ?? "chosen by rules"}${adv.degraded ? " (written without a model: read it carefully)" : ""}.`);
    await r.save();
  }

  const kind = np.stackKind as StackKind;
  if (np.stage === "plan_commit") {
    const sc = scaffoldStep({ kind }, { name: np.specName ?? "app" });
    const files: Array<{ path: string; content: string }> = [{ path: "PLAN.md", content: np.planMd ?? "" }, ...sc.files.map((f) => ({ path: f.path, content: f.content }))];
    if (sc.gitignore.length) {
      const cur = await readOrNull(r)(".gitignore");
      const have = new Set((cur ?? "").split("\n").map((l) => l.trim()));
      const add = sc.gitignore.filter((l) => !have.has(l));
      if (add.length) files.push({ path: ".gitignore", content: `${cur ? cur.replace(/\n*$/, "\n") : ""}${add.join("\n")}\n` });
    }
    const message = `Add PLAN.md for ${np.specName ?? "the project"}\n\nThe plan for the first version: what it is, the stack and why, and the milestones.${sc.files.length ? "\nAlso the template files the starter does not write itself." : ""}\n\nDone by X0 Bot (job ${r.jobId.slice(0, 8)}).`;
    const made = await r.gated("commit", "commit PLAN.md", (id) => r.ws.commit(files, message, id ? { approvalId: id } : {}));
    np.planSha = made.sha;
    s.commits.push(made.sha);
    r.tools.invalidate();
    await r.log.edit("create", files.map((f) => f.path), "Committed the plan (PLAN.md) and the template files the starter does not write.");
    np.stage = "scaffold";
    np.scaffold = { status: "pending", commands: sc.commands };
    await r.save({ headSha: made.sha, notes: "Committed PLAN.md." });
  }

  if (np.stage === "scaffold") {
    const sc = scaffoldStep({ kind }, { name: np.specName ?? "app" });
    const w = s.waiting;
    let skip = false;
    if (w?.kind === "question" && w.from === "scaffold" && w.answer !== undefined) {
      const said = await readReply(r.model(), { question: w.question, options: ["Try again", "Skip the setup"] }, w.answer);
      if (said === "unclear") {
        const asked = askAgain(w, r.now());
        s.waiting = asked.waiting;
        await r.save();
        throw asked.park;
      }
      skip = said === "unread" ? /skip/i.test(w.answer) : said === 1;
      s.waiting = undefined;
    }
    if (skip) {
      np.scaffold = { status: "skipped", commands: sc.commands };
      r.note(`The project's starter (${sc.starter ?? "a template"}) was skipped at your request, so the milestone that follows starts from the plan alone.`);
    } else {
      await r.log.note(`Setting up the project with its official starter${sc.starter ? ` (${sc.starter})` : ""}.`);
      // The step's changes are kept: the server commits them through the policy, as it does for any runner (a runner never holds a token that can write).
      const out = await r.runStep("scaffold", {
        commands: sc.commands, timeoutSec: sc.timeoutSec, estimateMinutes: sc.estimateMinutes, keepChanges: true, why: "Set up the project with its official starter",
      });
      if (out.status === "cancelled") throw new LostClaim();
      if (out.status !== "done") {
        s.waiting = {
          kind: "question", from: "scaffold", at: r.now(), options: ["Try again", "Skip the setup"],
          question: `I could not find a computer to run the project's setup on (${cut(out.reason, 120)}). Turn on running commands in your X0 Bot desktop app, or allow GitHub's free computers, and tell me to try again, or skip the setup.`,
        };
        throw new Park("answer", "The project's setup could not be run: no computer was free.");
      }
      if (out.exitCode !== 0) throw new EndJob("failed", `The project's official starter failed (exit ${out.exitCode}). The end of what it printed: ${cut(out.outputTail.trim().split("\n").slice(-6).join(" | "), 400)}`);
      np.scaffold = { status: "done", commands: sc.commands };
      const head = (await r.job()).checkpoint.headSha;
      if (head && !s.commits.includes(head)) s.commits.push(head);
      r.tools.invalidate();
      await r.log.edit("create", ["(the starter's files)"], `Ran ${sc.starter ?? "the template"}; its files were committed.`);
    }
    np.stage = "ready";
    await r.save();
  }

  // From here the first milestone is an ordinary task on a project that now has files.
  s.task = np.milestoneTask ?? s.task;
  if (s.classification) s.classification = { ...s.classification, type: "feature" };
  s.located = emptyLocated();
  s.baseline = { status: "unknown", note: "This is a brand-new project, so nothing was checked before the first milestone: every check has to pass." };
  s.repoEmpty = false;
  s.phase = "plan";
  await r.save();
}

// ------------------------------------------------------------------ report

/**
 * WHAT THIS JOB LEARNED ABOUT THE PROJECT, KEPT FOR THE NEXT ONE (project/learned.ts). Read from what the job already has, with
 * NO MODEL and no extra call:
 *
 *   the person's own answers   a question the model had to ask, and what they said: the one thing that is a fact from the start,
 *                              because they said it (status "confirmed"). The question is what makes the answer mean anything, so
 *                              both are kept in the one line
 *   a check already broken     the project's own check that failed on the default branch too, so the next job does not spend a fix
 *                              round on something this change never broke
 *
 * It never fails a job: a project that cannot keep the lesson loses the lesson, not the work.
 */
async function keepLearned(r: Run): Promise<void> {
  const s = r.state;
  if (typeof r.brain.learn !== "function") return;
  const candidates: Candidate[] = [];
  // What the person answered, in their words, with the question that gives it its meaning.
  for (const e of (await r.log.entries({ kinds: ["question"] }).catch(() => []))) {
    const said = typeof e.data?.answer === "string" ? e.data.answer.trim() : "";
    if (!said) continue;
    candidates.push({ chapter: "rules", text: `Asked "${cut(e.text, 120)}", the owner said: ${cut(said, 140)}`, owner: true });
  }
  // A check that was failing before this job touched anything: worth knowing before the next one reads a red suite as its own doing.
  for (const name of (s.verify?.alreadyBroken ?? []).slice(0, 3)) {
    candidates.push({ chapter: "state", text: `The project's own check ${cut(name, 120)} was already failing on the default branch when a job last ran it.` });
  }
  if (!candidates.length) return;
  try {
    await r.brain.learn(candidates, { jobId: r.jobId });
    await r.log.note(`Kept ${candidates.length === 1 ? "one thing" : `${candidates.length} things`} learned about this project for the next job.`);
  } catch (err) {
    r.deps.log?.warn({ jobId: r.jobId, error: (err as Error)?.name }, "code agent: what this job learned was not kept");
  }
}

export async function reportPhase(r: Run): Promise<void> {
  const s = r.state;
  const money = await r.money();
  const outcome = s.commits.length === 0 && r.tools.changes.empty ? "answer" : "done";
  if (s.team) await linkPulls(r);
  const screens = screensLines(s.screens, r.deps.screens?.link ? (shotId) => r.deps.screens!.link!({ userId: r.userId, jobId: r.jobId, shotId }) : undefined);
  if (!s.safety) await keepLearned(r);
  // A fix that comes here with nothing to put on its pull request, or that did not hold, leaves it a draft; and so does any other job that changed its branch.
  const onFix = await stopping(r);
  if (s.safety?.kind === "fix") await settleFix(r);
  const fixed = s.safety?.kind === "fix" ? await fixLine(r) : "";
  const text = reportText({ state: s, ...(fixed ? { fixed } : {}), ...(onFix ? { onFix } : {}), spentPaise: money.spent, budgetPaise: money.budget, outcome, prReady: s.pr?.ready, design: designTextOf(r), screens, ...(s.team && !s.safety ? { team: teamLines(s.team) } : {}) });
  s.report = { at: r.now(), outcome, text, ...(s.pr ? { prUrl: s.pr.url } : {}), costPaise: money.spent, ...(s.screens?.shots.length ? { shots: s.screens.shots } : {}) };
  s.phase = "done";
  await r.save({ notes: cut(text.split("\n")[0] ?? "Done.", 200) });
}

/** The design check in words, with the links to its shots (signed, 7 days, the owner's only): for the report and the pull request. */
export function designTextOf(r: Run): string[] {
  const s = r.state;
  const link = r.deps.design?.link;
  return designLines(s.design, link && s.spec ? (shotId) => link({ userId: r.userId, artifactId: s.spec!.artifactId, shotId }) : undefined);
}

/** The words a finished job's summary has for the job list and the push. */
export const headlineOf = (text: string): string => cut((text.split("\n")[0] ?? "Done").replace(/^Done: /, ""), 200);
