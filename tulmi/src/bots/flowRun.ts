/**
 * A MADE BOT'S WORKFLOW, RUN: ONE ENGINE FOR ANY BOT'S WAY OF DOING ITS REAL WORK (docs/bots.md section 12).
 *
 * The bots X0 ships work deeply because each has a workflow written for its job by hand: Xode plans, works and is reviewed by
 * another model; Kutt's films go through a crew. A bot somebody made had one pass: its whole job, every time, in a single run of
 * a small model. This gives a made bot the same thing the built-ins have, without anybody writing code for it:
 *
 *   THE WORKFLOW IS DESIGNED ONCE, WHEN THE BOT IS MADE (blueprint/maker.ts, on the tier that thinks): for each kind of real work
 *   it does, a few stages in order, one specialist's part each, with what each hands on and the points the work must meet
 *   (blueprint/types.ts Flow). AND IT IS RUN HERE, the same way for every bot:
 *
 *     1. WHICH WORKFLOW, AND ITS PLAN FOR THIS ASK   planFlow: one read (role flow_plan, the tier that thinks when the bot's
 *        day holds it) says whether the ask is work the bot has a workflow for, and writes each stage's steps for THIS ask.
 *        Talk and quick questions have none, and are answered in one run as before. A job the bot does by itself names its
 *        workflow, and runs from the design as it stands: it was thought through when the bot was made, and is not thought
 *        through again every evening.
 *     2. STAGE BY STAGE                              runFlow: each stage is its own focused run of the bot (a small model, its
 *        tools, its memory), told this stage's steps, what the stages before handed on (the ledger) and what to hand on. Only
 *        the last stage answers the person; the others say in a line what they are doing.
 *     3. CHECKED                                     the finished work against the workflow's points (bots/check.ts): short of
 *        them the last stage answers again once when that is safe, and what is still open is said.
 *
 * MONEY. A staged run may spend what a few single runs may (FLOW_BUDGET_RUNS of the bot's own per-request budget, and never past
 * what is left of its day), shared between the stages still to run; the stage that cannot be afforded is not started, and the
 * answer says where it stopped. EVERYTHING DONE STAYS DONE: a stage that used a tool is never run twice.
 *
 * Pure but for the calls it is handed: `run` (one stage, as bots/run.ts runs a bot), `check`, and the plan's model call.
 */
import { z } from "zod";
import { askJson, forModel, oneLine, type CallFn } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { askPlanned } from "../code/work/planned.js";
import type { Blueprint, Flow, Stage } from "./blueprint/types.js";
import { mayRedo, needsCheck, openLine, type Checked, type WorkDid, type WorkToCheck } from "./check.js";
import { neutral } from "./prompt.js";
import type { BotAnswer } from "./types.js";

/** How many single runs' worth of the bot's per-request budget one staged run may spend. */
export const FLOW_BUDGET_RUNS = 3;
/** What the read that picks and plans may cost on the quick tier; the tier that thinks works its own cap out (planned.ts). */
export const FLOW_PLAN_CAP_PAISE = 60;
export const FLOW_PLAN_TOKENS = 900;
/** A stage's steps and points for one ask, at most, and how much of what a stage handed on the next is shown. */
export const STAGE_STEPS = 4;
export const STAGE_DONE = 2;
export const HANDED_CHARS = 1_400;
/** The least a stage is started with, in paise: under it the run stops and says where. */
const STAGE_MIN_PAISE = 2;

/** What the plan's read answers with (the contract of flow_plan names these fields). */
export const FlowPlanReply = z.object({
  /** The workflow whose kind of work this ask is, by key; null when it is none of them. */
  flow: z.string().max(40).nullable(),
  stages: z.array(z.object({
    key: z.string().max(40),
    steps: z.array(z.string().max(1000)).max(12).optional(),
    done: z.array(z.string().max(600)).max(8).optional(),
  }).strict()).max(8).optional(),
}).strict();
export type FlowPlanReply = z.infer<typeof FlowPlanReply>;

/** One stage as it is run for this ask: the design's, with the steps and points written for the ask when there are any. */
export interface StagePlan { stage: Stage; steps: string[]; done: string[] }
export interface PlannedFlow { flow: Flow; stages: StagePlan[]; paise: number; /** How it was arrived at: for the log, never any words. */ by: "job" | "deep" | "quick" | "design" }

const lines = (v: unknown, most: number, chars: number): string[] => {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const t = oneLine(typeof x === "string" ? x.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "") : "", chars);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= most) break;
  }
  return out;
};

/** The design as it stands, for a workflow nobody planned for this ask: each stage does what it was made to do. */
export const asDesigned = (flow: Flow): StagePlan[] => flow.stages.map((stage) => ({ stage, steps: [stage.does], done: [] }));

/**
 * THE WORKFLOW A JOB RUNS BY, when the message is one of the bot's own jobs starting (blueprint/service.ts routineTask writes
 * `Do your job "<name>" (<key>) now, as your jobs say.`) and that job names a workflow. Read off the words for nothing.
 */
export function flowOfJob(b: Blueprint | undefined, message: string): Flow | null {
  const m = /^Do your job ".*" \(([a-z][a-z0-9_]*)\) now\b/.exec(message.trim());
  if (!m || !b) return null;
  const job = b.jobs.find((j) => j.key === m[1]);
  return (job?.flow && (b.flows ?? []).find((f) => f.key === job.flow)) || null;
}

/** What the plan's read is shown: the bot's workflows with their stages, the plan Xobe's mind already wrote (if any), the ask. */
export function flowPlanUser(o: { bot: { name: string; purpose: string }; flows: readonly Flow[]; message: string; mind?: { steps: readonly string[]; done: readonly string[] } }): string {
  const flows = o.flows.map((f) => [
    `- ${f.key} ("${neutral(oneLine(f.name, 60))}"), for: ${neutral(oneLine(f.for, 200))}`,
    ...f.stages.map((s, i) => `    ${i + 1}. ${s.key} (${neutral(oneLine(s.name, 60))}): ${neutral(oneLine(s.does, 300))}${s.hands ? ` Hands on: ${neutral(oneLine(s.hands, 160))}.` : ""}`),
    ...(f.done.length ? [`    Done when: ${f.done.map((d) => neutral(oneLine(d, 200))).join("; ")}`] : []),
  ].join("\n")).join("\n");
  return [
    `Bot: ${neutral(oneLine(o.bot.name, 60))}. ${neutral(oneLine(o.bot.purpose, 240))}`,
    `Its workflows:\n<<<\n${flows}\n>>>`,
    ...(o.mind && (o.mind.steps.length || o.mind.done.length) ? [`Already planned for this ask:\n<<<\n${[...o.mind.steps.map((s, i) => `${i + 1}. ${neutral(oneLine(s, 240))}`), ...o.mind.done.map((d) => `- must: ${neutral(oneLine(d, 200))}`)].join("\n")}\n>>>`] : []),
    `Ask:\n<<<\n${neutral(forModel(oneLine(o.message, 1200)))}\n>>>`,
  ].join("\n");
}

export interface PlanFlowDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/**
 * Which of the bot's workflows this ask is work for, if any, and each stage's steps for it. One read: on the tier that thinks
 * when what is left of the bot's day holds it, on the quick tier otherwise, and on the quick tier when Xobe's mind already
 * planned the ask (the thinking is done: this only lays it over the stages). Null: no workflow, or the read could not be made;
 * the ask is then answered in one run, as it always was. A stage the read left out runs as designed.
 */
export async function planFlow(d: PlanFlowDeps, o: { userId: string; bot: { name: string; purpose: string }; flows: readonly Flow[]; message: string; mind?: { steps: readonly string[]; done: readonly string[] }; leftPaise?: number }): Promise<PlannedFlow | null> {
  if (!o.flows.length) return null;
  const ctx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: o.userId, budget: { maxPaise: FLOW_PLAN_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
  const ask = { tier: "cheap" as const, purpose: "bot.flow.plan", role: "flow_plan" as const, user: flowPlanUser(o), schema: FlowPlanReply, maxTokens: FLOW_PLAN_TOKENS };
  const planned = !!o.mind && (o.mind.steps.length > 0 || o.mind.done.length > 0);
  const r = planned ? { ...(await askJson(ctx, ask)), read: "quick" as const } : await askPlanned(ctx, ask, { words: o.message, ...(o.leftPaise !== undefined ? { leftPaise: o.leftPaise } : {}) });
  if (!r.ok) return null;
  const flow = r.value.flow ? o.flows.find((f) => f.key === r.value.flow) ?? o.flows.find((f) => f.name.trim().toLowerCase() === String(r.value.flow).trim().toLowerCase()) : undefined;
  if (!flow) return null;
  const written = new Map((r.value.stages ?? []).map((s) => [s.key, s]));
  const stages = flow.stages.map((stage): StagePlan => {
    const w = written.get(stage.key);
    const steps = lines(w?.steps, STAGE_STEPS, 240);
    return { stage, steps: steps.length ? steps : [stage.does], done: lines(w?.done, STAGE_DONE, 200) };
  });
  return { flow, stages, paise: r.paise, by: r.read === "deep" ? "deep" : "quick" };
}

/** What a stage is told of where it stands: which stage of how many, what the earlier ones handed on, and what to leave. */
export interface StageBrief {
  flow: string; n: number; of: number; name: string; hands: string; last: boolean;
  ledger: Array<{ name: string; handed: string }>;
}

export interface StageRun {
  brief: StageBrief;
  plan: { steps: string[]; done: string[] };
  capPaise: number;
  /** Answering again what the check found short (the last stage only). */
  fix?: { answer: string; missing: readonly string[] };
}

export interface RunFlowInput {
  userId: string;
  message: string;
  planned: PlannedFlow;
  /** What the whole staged run may spend, in paise. */
  budgetPaise: number;
  /** The most one stage may spend (the bot's own per-request budget). */
  stagePaise: number;
  /** One stage, run as the bot (bots/run.ts). */
  run(stage: StageRun): Promise<BotAnswer>;
  /** The finished work against its points (bots/check.ts); absent: nothing is checked. */
  check?(work: WorkToCheck): Promise<Checked>;
  /** What it is doing, in a stage's own name: said under the bot while it works. */
  onStage?(name: string, n: number, of: number): void;
  /** Points the ask's own plan said the answer must meet (Xobe's mind), held beside the workflow's. */
  alsoDone?: readonly string[];
}

const didOf = (a: BotAnswer): WorkDid => ({ tools: a.tools, approvals: a.approvals.length, opens: a.opens.length, images: a.images?.length ?? 0 });
const isAbort = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === "AbortError";

/**
 * The workflow, stage by stage, as one answer in the shape every caller reads: the last stage's words, with everything any
 * stage did (the tools, the changes waiting for a yes, the links, the pictures, the notes) and all of it paid for once.
 */
export async function runFlow(i: RunFlowInput): Promise<BotAnswer> {
  const { flow, stages } = i.planned;
  const done: BotAnswer[] = [];
  const ledger: StageBrief["ledger"] = [];
  let left = Math.max(0, i.budgetPaise - i.planned.paise);
  let stopped = "";
  let last: BotAnswer | null = null;

  for (let k = 0; k < stages.length; k += 1) {
    const sp = stages[k]!;
    const isLast = k === stages.length - 1;
    const cap = Math.min(i.stagePaise, Math.floor(left / (stages.length - k)));
    if (cap < STAGE_MIN_PAISE) { stopped = `I got as far as "${sp.stage.name}" and stopped there: this bot's budget for one ask is spent.`; break; }
    i.onStage?.(sp.stage.name, k + 1, stages.length);
    const brief: StageBrief = { flow: flow.name, n: k + 1, of: stages.length, name: sp.stage.name, hands: sp.stage.hands, last: isLast, ledger: [...ledger] };
    let a: BotAnswer;
    try {
      a = await i.run({ brief, plan: { steps: sp.steps, done: sp.done }, capPaise: cap });
    } catch (err) {
      // The first stage failing is the ask failing, as a single run's would. After it, what was done stands and is said.
      if (isAbort(err) || !done.length) throw err;
      stopped = `I got as far as "${sp.stage.name}" and couldn't finish it just now.`;
      break;
    }
    done.push(a);
    left = Math.max(0, left - a.paise);
    ledger.push({ name: sp.stage.name, handed: a.text.trim().slice(0, HANDED_CHARS) });
    if (isLast) last = a;
  }

  let answer = last ?? done[done.length - 1]!;
  let checkPaise = 0;
  let checked = false;
  // THE CHECK: the finished work against the workflow's points, the last stage's own, and the ask's. Only when it finished.
  const points = [...new Set([...flow.done, ...(stages[stages.length - 1]?.done ?? []), ...(i.alsoDone ?? [])])].slice(0, 4);
  if (last && i.check && points.length && needsCheck({ done: points, answer: last.text, did: didOf(last) })) {
    i.onStage?.("Checking it", stages.length, stages.length);
    let c = await i.check({ userId: i.userId, ask: i.message, done: points, answer: last.text, did: didOf(last) });
    checkPaise += c.paise;
    checked = true;
    const cap = Math.min(i.stagePaise, left);
    if (!c.ok && mayRedo(didOf(last)) && cap >= STAGE_MIN_PAISE) {
      const sp = stages[stages.length - 1]!;
      const brief: StageBrief = { flow: flow.name, n: stages.length, of: stages.length, name: sp.stage.name, hands: sp.stage.hands, last: true, ledger: ledger.slice(0, -1) };
      const again = await i.run({ brief, plan: { steps: sp.steps, done: sp.done }, capPaise: cap, fix: { answer: last.text, missing: c.missing } }).catch((err) => { if (isAbort(err)) throw err; return null; });
      if (again?.text.trim()) {
        done.push(again);
        answer = again;
        c = await i.check({ userId: i.userId, ask: i.message, done: points, answer: again.text, did: didOf(again) });
        checkPaise += c.paise;
      }
    }
    if (!c.ok) {
      const line = openLine(c.missing);
      if (line) answer = { ...answer, text: `${answer.text.trimEnd()}\n\n${line}` };
    }
  }
  if (stopped) answer = { ...answer, text: `${answer.text.trimEnd()}\n\n${stopped}` };

  return {
    ...answer,
    paise: done.reduce((n, a) => n + a.paise, 0) + i.planned.paise + checkPaise,
    ms: done.reduce((n, a) => n + a.ms, 0),
    tools: done.flatMap((a) => a.tools),
    approvals: done.flatMap((a) => a.approvals),
    artifacts: done.flatMap((a) => a.artifacts),
    opens: done.flatMap((a) => a.opens),
    notes: [...new Set(done.flatMap((a) => a.notes))],
    ...(done.some((a) => a.images?.length) ? { images: done.flatMap((a) => a.images ?? []).slice(0, 4) } : {}),
    // Held against its points here, the ask's own among them: a caller with the same points (Talk's door) does not check again.
    ...(checked || stopped ? { checked: true } : {}),
  };
}
