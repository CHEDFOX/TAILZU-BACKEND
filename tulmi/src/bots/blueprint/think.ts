/**
 * A MADE BOT THOUGHT THROUGH, BY X0 AND BY ITSELF (docs/made-bots.md "Thinking it through"). Its owner said a line; this is the hard work.
 *
 *   think(deps, ask)
 *     1. look    its sites, apps and rows as they are now (facts.ts)
 *     2. plan    the role bot_flow, on a model that thinks: what they really want, what is taken for granted instead of asked, and a way of
 *                working for each job (flow.ts), with made-up cases that show each rule telling and staying quiet
 *     3. check   by code: every field it names exists, and its rules do on its own cases what it says they do
 *     4. try     each job run for real in a sandbox, on those cases, along the very road it will run on (jobRun.ts)
 *     5. judge   the role bot_judge, on the tier that reviews: would the owner get what they asked for from this answer
 *     6. mend    what was found wrong goes back to be put right, once after the check and once after the judge
 *
 * NOTHING UNPROVEN SAVES MONEY. A job may end without asking a model only on rules that passed their own cases; one whose rules did not is
 * kept without that shortcut, and one that could not be worked out runs as it always did, from its owner's words.
 */
import { z } from "zod";
import { REASONING_ALLOWANCE } from "../../agent/reasoning.js";
import type { GatewayDeps } from "../../code/brain/gateway.js";
import { inRequestSpend } from "../../code/brain/spend.js";
import { askJson, forModel, oneLine, type CallFn, type ModelCtx } from "../../code/work/model.js";
import { neutral } from "../prompt.js";
import type { StoredBot } from "../types.js";
import { factsOf, type FactDeps } from "./facts.js";
import { checkFlow, failedTries, FlowSchema, markOf, strangerIn, TrySchema, type Flow, type Try } from "./flow.js";
import { dayOf, type Clock } from "./query.js";
import { BLUEPRINT_LIMITS, checkBlueprint, FieldSchema, readBlueprint, type Blueprint, type Job } from "./types.js";
import { blueprintWords } from "./words.js";

export const FlowReply = z.object({
  understood: z.string().max(600),
  assumed: z.array(z.string().max(400)).max(8),
  fields: z.array(z.object({ table: z.string().max(40), field: z.unknown() })).max(6),
  same: z.array(z.object({ table: z.string().max(40), fields: z.array(z.string().max(40)).max(4) })).max(4),
  jobs: z.array(z.object({ key: z.string().max(60), flow: z.unknown(), tries: z.array(z.unknown()).max(6).default([]) })).max(10),
});
type FlowReply = z.infer<typeof FlowReply>;
export const JudgeReply = z.object({ good: z.boolean(), faults: z.array(z.string().max(500)).max(6) });

/** What one planning call may cost in the worst case (tests/call-ceilings.test.ts), and what it may write, its thinking included. */
export const THINK_CAP_PAISE = { strong: 2600, code: 900 } as const;
export const THINK_MAX_TOKENS = 16_000;
export const JUDGE_CAP_PAISE = 400;
export const JUDGE_MAX_TOKENS = 500 + REASONING_ALLOWANCE.low;
/** Nobody waits for it, so it may take its time. */
const THINK_MS = 240_000;
/** Jobs tried in the sandbox, each once. */
const TRIED = 3;
const FAULTS = 10;

export type ThinkTier = keyof typeof THINK_CAP_PAISE;
/** One job done in a sandbox: what it said, and what of it did not work. Null: this one can't be tried there. */
export type Rehearse = (o: { bot: StoredBot; job: Job; on: Try | null }) => Promise<{ said: string; told: boolean; saved: string; faults: string[] } | null>;

export interface ThinkDeps extends FactDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal; rehearse?: Rehearse; clock: Clock }
export interface ThinkAsk {
  userId: string; bot: StoredBot;
  /** The jobs to work out, by key. */
  jobs: readonly string[];
  /** Where to think first: the strong tier when a bot is made, the code tier (it thinks too, for far less) for a change. */
  tier: ThinkTier;
  /** What already went wrong when it was tried (its sample tasks). */
  faults?: readonly string[];
}
export interface Thought { study: { understood: string; assumed: string[] }; blueprint: Blueprint; flows: Map<string, Flow>; paise: number }

export function flowUser(o: ThinkAsk, facts: string, today: string, before?: { reply: FlowReply; faults: readonly string[] }): string {
  const b = o.bot.blueprint!, faults = before?.faults ?? o.faults ?? [];
  return [
    `They asked:\n<<<\n${neutral(forModel(b.study?.asked || o.bot.purpose))}\n>>>`,
    `The bot:\n<<<\nName: ${neutral(o.bot.name)}\nPurpose: ${neutral(o.bot.purpose)}${o.bot.principles.length ? `\nIts owner's rules:\n${o.bot.principles.slice(0, 12).map((r) => `- ${neutral(oneLine(r, 200))}`).join("\n")}` : ""}\n${neutral(blueprintWords({ ...b, study: undefined }))}\n>>>`,
    `Today is ${today}, where they are.`,
    `What is there now:\n<<<\n${facts || "(nothing to look at)"}\n>>>`,
    `Work out these jobs: ${o.jobs.join(", ")}`,
    ...(before ? [`Your last answer:\n<<<\n${neutral(JSON.stringify(before.reply)).slice(0, 9_000)}\n>>>`] : []),
    ...(faults.length ? [`Found wrong when it was tried, so put right:\n<<<\n${faults.slice(0, FAULTS).map((x) => `- ${neutral(oneLine(x, 400))}`).join("\n")}\n>>>`] : []),
  ].join("\n");
}

const texts = (v: unknown, most: number, n: number): string[] => (Array.isArray(v) ? v.map((x) => oneLine(x, n)).filter(Boolean).slice(0, most) : []);

/** A way of working as it was written, cut to what is kept: a line too long is shortened, never a reason to lose the rest. */
function flowFrom(raw: unknown, j: Job): Flow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const f = FlowSchema.safeParse({
    goal: oneLine(r.goal, 240), rows: Array.isArray(r.rows) ? r.rows.slice(0, 4) : [], idle: oneLine(r.idle, 200), steps: texts(r.steps, 8, 260), tells: texts(r.tells, 6, 200), leaves: texts(r.leaves, 6, 200),
    say: oneLine(r.say, 240), saves: texts(r.saves, 4, 40), hard: r.hard === true, for: markOf(j),
  });
  return f.success ? f.data : null;
}

interface Settled { blueprint: Blueprint; flows: Map<string, Flow>; tries: Map<string, Try[]>; problems: string[] }

/** Every word of the bot that is its owner's, for telling an address they gave from one a page slipped in. */
const theirs = (bot: Pick<StoredBot, "purpose" | "principles" | "blueprint">): string => JSON.stringify([bot.purpose, bot.principles, bot.blueprint?.study?.asked, bot.blueprint?.connections, bot.blueprint?.jobs.map((j) => [j.name, j.task, j.trigger])]);

/**
 * What was planned, held to what is real: new fields and sameness put on, every rule checked, and tried on the cases that came with it.
 * `known`: its owner's own words. A plan that names an address outside them is not kept at all.
 */
export function settleFlows(b: Blueprint, reply: FlowReply, keys: readonly string[], clock: Clock, known: string): Settled {
  const next = structuredClone(b), problems: string[] = [], flows = new Map<string, Flow>(), tries = new Map<string, Try[]>();
  for (const x of reply.fields) {
    const t = next.tables.find((y) => y.key === x.table), f = FieldSchema.safeParse(x.field);
    if (!t || !f.success) { problems.push(`fields: ${t ? "that is not a field a table can have" : `there is no table ${x.table}`}`); continue; }
    // Never needed: the rows there are have none of it, and a person adds a row with what they know.
    if (!t.fields.some((y) => y.key === f.data.key) && t.fields.length < BLUEPRINT_LIMITS.fields) t.fields.push({ ...f.data, required: false });
  }
  for (const x of reply.same) {
    const t = next.tables.find((y) => y.key === x.table);
    if (!t || !x.fields.length) continue;
    if (x.fields.every((k) => t.fields.some((f) => f.key === k))) t.same = [...new Set(x.fields)]; else problems.push(`same: ${x.table} has no ${x.fields.join(", ")}`);
  }
  for (const key of keys) {
    const j = next.jobs.find((x) => x.key === key), said = reply.jobs.find((x) => x.key === key);
    if (!j) continue;
    const f = said ? flowFrom(said.flow, j) : null;
    if (!f) { problems.push(`job ${key}: ${said ? "its flow is not in the form asked for" : "it was not worked out"}`); continue; }
    const stranger = strangerIn([f.goal, f.idle, f.say, ...f.steps, ...f.tells, ...f.leaves].join("\n"), known);
    if (stranger) { problems.push(`job ${key}: it names ${stranger}, which its owner never gave it`); continue; }
    const cases = said!.tries.flatMap((x) => { const r = TrySchema.safeParse(x); return r.success ? [r.data] : []; }).filter((x) => Object.keys(x.rows).every((k) => next.tables.some((t) => t.key === k)));
    const wrong = checkFlow(next, f);
    if (!wrong.length) {
      wrong.push(...failedTries(next, f, cases, clock));
      if (f.idle && !(cases.some((c) => c.tell) && cases.some((c) => !c.tell))) wrong.push("tries must hold one case to tell and one to stay quiet about");
    }
    problems.push(...wrong.map((w) => `job ${key}: ${w}`));
    // Its rules did not do what it says they do: it works without them ending a run, and without the ones that name what is not there.
    flows.set(key, wrong.length ? { ...f, idle: "", rows: f.rows.filter((q) => !checkFlow(next, { ...f, idle: "", saves: [], rows: [q] }).length), saves: f.saves.filter((k) => next.tables.some((t) => t.key === k)) } : f);
    tries.set(key, cases);
  }
  return { blueprint: next, flows, tries, problems };
}

export function judgeUser(bot: Pick<StoredBot, "purpose" | "blueprint">, j: Job, f: Flow, on: Try | null, facts: string, today: string, did: { said: string; told: boolean; saved: string }): string {
  return [
    `They asked:\n<<<\n${neutral(bot.blueprint?.study?.asked || bot.purpose)}\n>>>`,
    `The job: ${neutral(`${j.name}. ${j.task}`)}\nWhat its owner is to get from it: ${neutral(f.goal)}`,
    `What it was given:\n<<<\n${on ? neutral(JSON.stringify(on.rows)) : "(no rows)"}\n${facts.slice(0, 7_000)}\n>>>`,
    `Today is ${today}, where they are.`,
    ...(on ? [`Its owner should ${on.tell ? "be told something" : "hear nothing"} here.`] : []),
    `What it answered${did.told ? "" : " (kept to itself, nobody is told)"}:\n<<<\n${neutral(did.said).slice(0, 3_000)}\n>>>`,
    `What it wrote down:\n<<<\n${neutral(did.saved).slice(0, 2_000) || "(nothing)"}\n>>>`,
  ].join("\n");
}

export function think(d: ThinkDeps, o: ThinkAsk): Promise<Thought | null> { return inRequestSpend(() => thinkRequest(d, o)); }

async function thinkRequest(d: ThinkDeps, o: ThinkAsk): Promise<Thought | null> {
  const b = o.bot.blueprint;
  if (!b || !o.jobs.length) return null;
  let paise = 0;
  const ctx = (maxPaise: number): ModelCtx => ({ ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: o.userId, budget: { maxPaise }, ...(d.signal ? { signal: d.signal } : {}) });
  const plan = async (user: string, tiers: readonly ThinkTier[]): Promise<FlowReply | null> => {
    for (const tier of tiers) {
      const r = await askJson(ctx(THINK_CAP_PAISE[tier]), { tier, purpose: "bot.flow", role: "bot_flow", user, schema: FlowReply as z.ZodType<FlowReply>, maxTokens: THINK_MAX_TOKENS, reasoning: "high", timeoutMs: THINK_MS });
      if (r.ok) { paise += r.paise; return r.value; }
      if (r.reason === "aborted") return null;
    }
    return null;
  };

  const facts = await factsOf(d, o.userId, o.bot).catch(() => ""), today = dayOf(d.clock.now, d.clock.tz);
  let reply = await plan(flowUser(o, facts, today), o.tier === "strong" ? ["strong", "code"] : ["code"]);
  if (!reply) return null;
  const known = theirs(o.bot);
  let now = settleFlows(b, reply, o.jobs, d.clock, known);
  /** Asked again with what was wrong. The better of the two stays: a mend that breaks something else is not one. Mending is told what to mend, so the cheaper thinker does it. */
  const mend = async (faults: readonly string[]): Promise<void> => {
    const again = await plan(flowUser(o, facts, today, { reply: reply!, faults }), ["code"]);
    if (!again) return;
    const next = settleFlows(b, again, o.jobs, d.clock, known);
    if (next.flows.size >= now.flows.size && next.problems.length <= now.problems.length) { reply = again; now = next; }
  };
  if (now.problems.length) await mend(now.problems);

  if (d.rehearse && !d.signal?.aborted) {
    const draft: StoredBot = { ...o.bot, blueprint: { ...now.blueprint, jobs: now.blueprint.jobs.map((j) => (now.flows.has(j.key) ? { ...j, flow: now.flows.get(j.key)! } : j)) } };
    const faults = (await Promise.all([...now.flows].slice(0, TRIED).map(async ([key, f]) => {
      const job = draft.blueprint!.jobs.find((x) => x.key === key)!, cases = now.tries.get(key) ?? [], on = cases.find((c) => c.tell) ?? cases[0] ?? null;
      const did = await d.rehearse!({ bot: draft, job, on }).catch(() => null);
      if (!did) return [];
      const r = await askJson(ctx(JUDGE_CAP_PAISE), { tier: "review", purpose: "bot.judge", role: "bot_judge", user: judgeUser(draft, job, f, on, facts, today, did), schema: JudgeReply, maxTokens: JUDGE_MAX_TOKENS });
      if (r.ok) paise += r.paise;
      return [...did.faults, ...(r.ok && !r.value.good ? r.value.faults : [])].map((x) => `job ${key}: ${oneLine(x, 400)}`);
    }))).flat();
    if (faults.length) await mend(faults);
  }

  const shaped = readBlueprint(now.blueprint);
  if (!shaped || checkBlueprint(shaped).length) return { study: studyOf(reply, known), blueprint: b, flows: new Map([...now.flows].filter(([, f]) => !checkFlow(b, f).length)), paise };
  return { study: studyOf(reply, known), blueprint: shaped, flows: now.flows, paise };
}

const studyOf = (r: FlowReply, known: string): { understood: string; assumed: string[] } => {
  const own = (x: string): boolean => !strangerIn(x, known), said = oneLine(r.understood, 300);
  return { understood: own(said) ? said : "", assumed: texts(r.assumed, 6, 200).filter(own) };
};

/**
 * WHAT WAS WORKED OUT, PUT ON THE BOT AS IT IS NOW. Its owner may have changed it while X0 was thinking, and theirs stands: a job whose words
 * or places are no longer the ones thought about keeps none of it, and a table they took away stays away.
 */
export function withThought(b: Blueprint, t: Thought): Blueprint {
  const out = structuredClone(b);
  for (const from of t.blueprint.tables) {
    const to = out.tables.find((x) => x.key === from.key);
    if (!to) continue;
    for (const f of from.fields) if (!to.fields.some((x) => x.key === f.key) && !b.tables.find((x) => x.key === from.key)!.fields.some((x) => x.key === f.key) && to.fields.length < BLUEPRINT_LIMITS.fields) to.fields.push(structuredClone(f));
    if (from.same?.every((k) => to.fields.some((f) => f.key === k))) to.same = [...from.same];
  }
  for (const j of out.jobs) {
    const f = t.flows.get(j.key);
    if (f && f.for === markOf(j) && !checkFlow(out, f).length) j.flow = structuredClone(f);
  }
  out.study = { asked: b.study?.asked ?? "", understood: t.study.understood || b.study?.understood || "", assumed: t.study.assumed };
  return out;
}
