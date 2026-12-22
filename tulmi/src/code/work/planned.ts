/**
 * A FIRST STEP, ASKED OF THE TIER THAT THINKS (code/brain/thinking.ts; docs/talk-door.md section 6r).
 *
 *   askPlanned(ctx, ask, { words, leftPaise? })   the same JSON question askJson asks, on PLAN_TIER with its own cap, effort and
 *                                                 wait; and on the tier the call names when that cannot be asked
 *
 * A call site that understands a request or plans work (the front door's reading of a message, the plan a person and Xode agree
 * on, what to do with a message that arrives mid-work) used to name the tiny or the cheap tier. It still names it: that is the
 * tier it falls back to. Asked through here, it is tried first on the tier that thinks:
 *
 *   - when PLAN_TIER ranks above the tier the call names (never down: a call already on a stronger tier is left alone);
 *   - under a cap worked out for that tier (the call's own cap was written for a small model, and would refuse a strong one);
 *   - with room on top of what it writes for its thinking, how hard it thinks read off the request's own words;
 *   - and only when what is left of the person's day holds it (`leftPaise`).
 *
 * Down, over budget, or too slow there: the call is made as it always was. A first step is never lost to the tier it runs on.
 */
import { charsOf } from "../brain/money.js";
import { affords, planCapPaise, planEffort, plansDeep, planTier } from "../brain/thinking.js";
import type { ModelTier } from "../brain/tiers.js";
import { compose } from "../../principles/index.js";
import { askJson, type AskJson, type Asked, type ModelCtx } from "./model.js";

/** Room for the thinking, on top of what the answer itself may write. */
export const THINK_ROOM = 1_800;
/** How long a read that thinks is waited on before the call is made the old way. */
export const PLANNED_MS = 45_000;
const RANK: readonly ModelTier[] = ["tiny", "cheap", "code", "strong"];

export interface PlannedOptions {
  /** The request's own words: how hard it is thought about is read off them. */
  words: string;
  /** What is left of the person's day, in paise, when the call is metered by one: the deep read is asked only when it fits. */
  leftPaise?: number;
}

/** Which tier answered, beside the answer: "deep" (PLAN_TIER) or "quick" (the tier the call names). */
export type Planned<T> = Asked<T> & { read?: "deep" | "quick" };

export async function askPlanned<T>(ctx: ModelCtx, o: AskJson<T>, p: PlannedOptions): Promise<Planned<T>> {
  const deepTier = planTier();
  const quick = async (): Promise<Planned<T>> => ({ ...(await askJson(ctx, o)), read: "quick" });
  // Only a call with a cap of its own is raised: a job's budget, or none, is the caller's to hold.
  if (!plansDeep() || RANK.indexOf(deepTier) <= RANK.indexOf(o.tier) || o.model || typeof ctx.budget !== "object" || !("maxPaise" in ctx.budget)) return quick();
  const maxTokens = o.maxTokens + THINK_ROOM;
  try {
    const cap = planCapPaise({ chars: charsOf(compose(o.role, [{ role: "user" as const, content: o.user }])), maxTokens, tier: deepTier, floor: ctx.budget.maxPaise });
    if (!affords(p.leftPaise, cap)) return await quick();
    const r = await askJson({ ...ctx, budget: { maxPaise: cap } }, { ...o, tier: deepTier, maxTokens, reasoning: planEffort(p.words), timeoutMs: Math.min(o.timeoutMs ?? PLANNED_MS, PLANNED_MS) });
    if (r.ok || r.reason === "aborted") return { ...r, read: "deep" };
  } catch { /* whatever went wrong on the way to the tier that thinks, the call is still made */ }
  return quick();
}
