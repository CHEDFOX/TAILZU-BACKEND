/**
 * WHO THINKS: THE FIRST STEP OF EVERY REQUEST IS READ AND PLANNED BY A MODEL THAT THINKS, AND SMALLER MODELS BUILD FROM ITS PLAN
 * (docs/talk-door.md section 6r).
 *
 * A request used to be understood by the smallest model that could route it (the tiny or the cheap tier), and whatever thinking
 * the work needed was left to whoever did the work. The owner's brief turns that round:
 *
 *   1. UNDERSTAND AND PLAN   a model capable of deep thinking reads the request once and writes a complete plan (PLAN_TIER, strong)
 *   2. BUILD                 smaller models do the work, with the plan in hand: they follow, they do not have to work it out
 *   3. CHECK                 the finished answer is held against what the plan said it must hold, cheaply, so nothing is left loose
 *
 * This file is step 1's own: which tier a first step runs on, how hard it thinks, and what its call may cost at most. A call site
 * names `planTier()` where it used to name "tiny" or "cheap", and takes its cap from `planCapPaise`, because a cap written for a
 * small model refuses a strong one outright (the gateway reckons the worst case before the call) and the rules would answer instead.
 *
 * WHAT IS NOT PLANNED. Small talk: a greeting or a thank-you the free rules are sure of is read on the quick tier, because there
 * is nothing to plan and a person saying hello should not wait for a model to think (`plainTalk`). And when the person's day cannot
 * hold a strong read, the quick tier reads instead of anybody being refused (`affords`): depth is spent where there is room for it.
 *
 * PLAN_TIER names the tier (default strong; "cheap" is the old way). PLAN_EFFORT is how hard it thinks for an ordinary request
 * (default medium); a long or weighty one is thought about as hard as the tier allows. Pure but for the config and the tier table.
 */
import { getConfig } from "../../config.js";
import { DEFAULT_USD_INR, tokensOfChars, usdFor, usdToPaise } from "./money.js";
import { DEFAULT_TIERS, MODEL_TIERS, tierTable, type ModelTier, type Reasoning, type TierSettings } from "./tiers.js";

/** The tier table, or the defaults when it cannot be read: who thinks is never the reason a request goes unread. */
function tiersNow(): Record<ModelTier, TierSettings> {
  try { return tierTable(); } catch { return { ...DEFAULT_TIERS, indic: DEFAULT_TIERS.cheap } as Record<ModelTier, TierSettings>; }
}

/** The quick tier: what reads small talk, and what reads anything when the plan tier cannot be asked. */
export const QUICK_TIER: ModelTier = "cheap";
/** The most a plan's call may write, thinking included: room to think and for a plan of several pieces, never an essay. */
export const PLAN_MAX_TOKENS = 3_000;

const EFFORTS: readonly Reasoning[] = ["none", "low", "medium", "high"];

/** The tier of every first step: PLAN_TIER, or strong when the config cannot be read or names none. */
export function planTier(): ModelTier {
  try {
    const t = getConfig().PLAN_TIER as ModelTier | undefined;
    return t && (MODEL_TIERS as readonly string[]).includes(t) ? t : "strong";
  } catch { return "strong"; }
}

/** Whether a first step thinks on its own tier at all: false when PLAN_TIER is the quick tier (the old way). */
export const plansDeep = (): boolean => planTier() !== QUICK_TIER;

/** Words that say the answer has weight: a why, a choice, a comparison, a plan, a calculation, in the languages people mix. */
const WEIGHTY = /\b(?:why|how\s+(?:should|would|do\s+i|can\s+i)|should\s+i|compare|versus|vs\.?|trade-?offs?|pros\s+and\s+cons|strategy|plan|decide|best\s+way|step[-\s]by[-\s]step|calculate|estimate|budget|prove|explain|analy[sz]e|review|kyun|kaise|behtar|tulna)\b|क्यों|कैसे/i;

/**
 * How hard the first step thinks about this request. An ordinary ask at PLAN_EFFORT (medium); a long one, one with several things
 * in it, or one whose words say it has weight, as hard as the tier's own setting allows. Read off the words for nothing.
 */
export function planEffort(text: string, tiers: Record<ModelTier, TierSettings> = tiersNow()): Reasoning {
  const top = tiers[planTier()]?.reasoning ?? "high";
  let base: Reasoning = "medium";
  try { const e = getConfig().PLAN_EFFORT as Reasoning | undefined; if (e && EFFORTS.includes(e)) base = e; } catch { /* medium */ }
  const t = text.trim();
  const heavy = t.length > 280 || WEIGHTY.test(t) || (t.match(/[.?!।]\s+\S|\band\b.*\band\b|,\s*(?:and|then|also)\b/gi)?.length ?? 0) >= 2;
  const want = heavy ? top : base;
  // Never harder than the tier is set to think, and never "none" on a tier that thinks: a plan is the thinking.
  return EFFORTS.indexOf(want) > EFFORTS.indexOf(top) ? top : want === "none" && top !== "none" ? "low" : want;
}

/**
 * What one first step may cost at most on its tier, as the gateway reckons it before the call (all of the prompt, all of
 * `maxTokens` written, at the tier's price), with a tenth to spare. Never under `floor`, the cap the call had on the quick tier.
 */
export function planCapPaise(o: { chars: number; maxTokens: number; tier?: ModelTier; floor?: number }, tiers: Record<ModelTier, TierSettings> = tiersNow(), fx: number = DEFAULT_USD_INR): number {
  const s = tiers[o.tier ?? planTier()];
  const worst = s ? usdToPaise(usdFor(tokensOfChars(o.chars), o.maxTokens, s), fx) : 0;
  return Math.max(o.floor ?? 0, Math.ceil(worst * 1.1));
}

/** Whether what is left of the person's day holds a call of this cap. With no meter, it does. */
export const affords = (leftPaise: number | undefined, capPaise: number): boolean => leftPaise === undefined || leftPaise >= capPaise;
