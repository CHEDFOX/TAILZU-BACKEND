/**
 * ONE MESSAGE INTO STEPS (role errand_plan, the cheap tier, once).
 *
 *   planErrand(deps, { userId, said, before, now, tz, bots, apps })   the title and the steps, or null: not a job, or no plan worth trusting
 *
 * The planner reads the person's own words, the list of their bots and the apps they connected, and nothing else, so nothing somebody else
 * wrote can choose what a step may do (`does`). What it answers is checked: bots that exist, needs that come before, a time that is real.
 * A plan that fails is no plan: the message is then answered the way every other is.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { DAY, MIN, dayOf, dayWords, hhmm, minuteOf } from "../calendar/words.js";
import { STEPS_MAX, type Step } from "./types.js";

export const ErrandPlanReply = z.object({
  job: z.boolean(),
  title: z.string().max(200).default(""),
  steps: z.array(z.object({
    id: z.string().min(1).max(20),
    title: z.string().min(1).max(200),
    bot: z.string().max(60).default("talk"),
    ask: z.string().min(1).max(3000),
    after: z.array(z.string().max(20)).max(STEPS_MAX).default([]),
    does: z.enum(["look", "change", "remove"]),
    at: z.string().max(40).nullish(),
    buys: z.object({ kind: z.enum(["food", "shopping"]), what: z.string().max(80).nullish() }).nullish(),
  })).max(12).default([]),
});
export type ErrandPlanReply = z.output<typeof ErrandPlanReply>;

/** At least the call's worst case on its tier. */
export const PLAN_CAP_PAISE = 120;
export const PLAN_MAX_TOKENS = 1200;
/** Bots a step is never given to: Xode has its own jobs, and a reading is not work. */
export const NOT_THESE = new Set(["code", "oracle"]);
/** A time further off than this is a reminder or a routine, not a step of a job. */
const FAR = 14 * DAY;

export interface PlanBot { slug: string; name: string; for: string }
export interface PlanInput { userId: string; said: string; now: number; tz: number; bots: readonly PlanBot[]; apps: readonly string[]; /** What they said just before, their own words, newest last. */ before: readonly string[] }
export interface PlanDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }
export interface Plan { title: string; steps: Step[] }

export function planUser(i: PlanInput): string {
  const day = dayOf(i.now, i.tz);
  return [
    `Now: ${dayWords(day)}, ${day}T${hhmm(minuteOf(i.now, i.tz))}`,
    `Bots:\n<<<\ntalk: anything, with every app they connected\n${i.bots.filter((b) => b.slug !== "talk" && !NOT_THESE.has(b.slug)).slice(0, 20)
      .map((b) => `${b.slug}: ${neutral(oneLine(b.for, 160))}`).join("\n")}\n>>>`,
    `Apps they connected: ${i.apps.slice(0, 20).map((a) => neutral(oneLine(a, 40))).join(", ") || "none"}`,
    ...(i.before.length ? [`They said before:\n<<<\n${i.before.slice(-3).map((b) => `- ${neutral(oneLine(b, 300))}`).join("\n")}\n>>>`] : []),
    `They said:\n<<<\n${neutral(i.said.slice(0, 4000))}\n>>>`,
  ].join("\n\n");
}

/** Steps in an order where each comes after what it needs, or null when they go in a circle. */
export function inOrder<T extends { id: string; after: readonly string[] }>(steps: readonly T[]): T[] | null {
  const out: T[] = [];
  const left = [...steps];
  while (left.length) {
    const i = left.findIndex((s) => s.after.every((id) => out.some((o) => o.id === id)));
    if (i < 0) return null;
    out.push(...left.splice(i, 1));
  }
  return out;
}

/** "2026-12-24T09:00", their own clock, as a time. Null when it is not one. */
function timeOf(at: string, tz: number): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(at.trim());
  const t = m ? Date.parse(`${m[1]}T${m[2]}:00Z`) : NaN;
  return Number.isFinite(t) ? t - tz * MIN : null;
}

export function checkPlan(r: ErrandPlanReply, i: Pick<PlanInput, "bots" | "now" | "tz" | "said">): Plan | null {
  if (!r.job || !r.steps.length || r.steps.length > STEPS_MAX) return null;
  if (new Set(r.steps.map((s) => s.id)).size !== r.steps.length) return null;
  const known = new Set(i.bots.map((b) => b.slug).filter((s) => !NOT_THESE.has(s)));
  const steps: Step[] = [];
  for (const s of r.steps) {
    if (s.after.some((id) => id === s.id || !r.steps.some((x) => x.id === id))) return null;
    const at = s.at ? timeOf(s.at, i.tz) : undefined;
    if (at === null || (at !== undefined && at - i.now > FAR)) return null;
    // A message that begins with "/" would run one of the bot's saved commands.
    const ask = s.ask.trim().replace(/^[/@]+\s*/, "");
    if (!ask) return null;
    steps.push({
      id: s.id, title: oneLine(s.title, 80), bot: known.has(s.bot) ? s.bot : "talk", ask, after: [...new Set(s.after)], does: s.does,
      ...(at !== undefined && at > i.now ? { at } : {}), ...(s.buys && s.does === "change" ? { buys: { kind: s.buys.kind, ...(s.buys.what?.trim() ? { what: oneLine(s.buys.what, 80) } : {}) } } : {}), state: "todo", tries: 0,
    });
  }
  const sorted = inOrder(steps);
  return sorted ? { title: oneLine(r.title || i.said, 80), steps: sorted } : null;
}

export function planErrand(d: PlanDeps, i: PlanInput): Promise<{ plan: Plan | null; paise: number }> {
  return inRequestSpend(async () => {
    const model: ModelCtx = {
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: i.userId, budget: { maxPaise: PLAN_CAP_PAISE },
      ...(d.signal ? { signal: d.signal } : {}),
    };
    const r = await askJson(model, { tier: "cheap", purpose: "errand.plan", role: "errand_plan", user: planUser(i), schema: ErrandPlanReply, maxTokens: PLAN_MAX_TOKENS, timeoutMs: 12_000 }).catch(() => null);
    return r?.ok ? { plan: checkPlan(ErrandPlanReply.parse(r.value), i), paise: r.paise } : { plan: null, paise: 0 };
  });
}
