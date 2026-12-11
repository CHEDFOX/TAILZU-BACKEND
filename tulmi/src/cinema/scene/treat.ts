/**
 * UNDERSTANDING A 3D REQUEST BEFORE IT IS PLANNED (docs/cinema-3d.md §2b; the treatment itself is src/cinema/treatment).
 *
 *   treatIt(ctx, o)     decide how much thinking the ask gets, ask for it once through the loop's own way of calling a model, and
 *                       count its paise where every other call's are counted; null whenever there is nothing to add
 *   depthWithin(...)    the money rule: deep only when the room left holds the call and leaves the build at least half the cap,
 *                       else light on the same terms, else none
 *   costOf(depth, text) what the call may cost at worst, in paise, worked out the way the gateway works it out before a call
 *   propNote(t)         what ONE prop is told of it: what it is for, what is fixed, the approach; a prop needs no craft page
 *
 * IT CAN ONLY IMPROVE A SCENE. Setting off, a depth of none, a budget that will not hold it, a refused call or an answer nothing
 * could be read from: null, and the loop prompts and spends exactly as it did before treatments existed.
 *
 * WHO THINKS, AND WHY THE MONEY RULE IS THE ONE IT IS. A scene's whole cap is CINEMA_CAP_PAISE (400 by default), raised for a complex job
 * only after the plan. A 3D scene is thought through by the `code` tier's reasoning models (treatment/understand.ts thinkerFor), with
 * every craft page for a deep read, so a scene gets deep thinking at a small model's price.
 * The gateway still holds each call to its worst case at the tier's LISTED price (treatment/hold.ts), and the cheap tiers' listed price
 * is set about ten times above what their models cost (code/brain/tiers.ts HAIKU_IN): a deep read lists at about 300 paise and bills a
 * few. So the build's half of the cap (BUILD_SHARE) is kept only against the strong tier, whose listed price is its real one; a call on
 * the code tier is made when its worst case fits in what is left. What it really cost is what is added to the spend, as for every call.
 */
import { z } from "zod";
import { askJson, cut, type ModelCtx } from "../../code/work/model.js";
import { askText, callFor, depthFor, tellPerson, thinkerFor, treatmentFrom, understand, type AskFn, type Depth, type Thinker, type Treatment } from "../treatment/index.js";
import { holdPaise } from "../treatment/hold.js";
import type { Spend } from "./props.js";

/** What the build keeps, as a share of the cap, after the treatment's worst case is taken out of what is left. */
export const BUILD_SHARE = 0.5;

/** The answer is read by `normalize`, not by zod: any object will do here. */
const Anything = z.object({}).passthrough();

/** The most one understanding call may cost, in paise, at the tier's listed price: the gateway's own sum (treatment/hold.ts). */
export function costOf(depth: Exclude<Depth, "none">, user: string, thinker: Thinker = "flash"): number {
  const c = callFor(depth, thinker);
  return holdPaise({ tier: c.tier, maxTokens: c.maxTokens, user });
}

/**
 * The depth the money allows. `room` is what is left of the cap (none: no cap, so the wish stands). A call is afforded when its worst
 * case fits in the room and leaves the build at least BUILD_SHARE of the cap; the next step down is tried when it does not.
 */
export function depthWithin(want: Depth, o: { room?: number; cap?: number; deep: number; light: number; thinker?: Thinker }): Depth {
  if (want === "none" || o.room === undefined || o.cap === undefined) return want;
  const keep = o.thinker === "strong" ? o.cap * BUILD_SHARE : 0;
  const holds = (cost: number): boolean => o.room! - cost >= keep;
  if (want === "deep" && holds(o.deep)) return "deep";
  return holds(o.light) ? "light" : "none";
}

export interface TreatIt {
  ask: string;
  /** The picture of the idea, read already (brief.ts), when there was one. */
  brief?: string | null;
  /** The names of the person's own library things. */
  library?: string[];
  given?: string[];
  mode: "off" | "auto" | "deep";
  spend: Spend;
  /** Told just before the call is made, so the page can say what is happening. */
  onAsk?: () => void;
}

/** Their own things named in the ask: a person who names their own models knows what they want. */
export function namedIn(ask: string, library: readonly string[]): string[] {
  const low = ask.toLowerCase();
  return library.filter((n) => n.trim().length > 1 && low.includes(n.trim().toLowerCase()));
}

export async function treatIt(ctx: ModelCtx, o: TreatIt): Promise<Treatment | null> {
  if (o.mode === "off") return null;
  const thinker = thinkerFor({ kind: "scene" });   // a scene has no quality tier: a reasoning model at a small price, with every craft page
  const library = o.library ?? [];
  const refs = (o.brief ? 1 : 0) + namedIn(o.ask, library).length;
  const want = depthFor({ kind: "scene", chars: o.ask.length, refs, mode: o.mode });
  if (want === "none") return null;
  const body = {
    kind: "scene" as const,
    request: o.ask,
    ...(o.given?.length ? { given: o.given } : {}),
    ...(o.brief ? { refs: [`a picture of the idea, read as: ${cut(o.brief.replace(/\s+/g, " "), 300)}`] } : {}),
    ...(library.length ? { own: library } : {}),
  };
  const cost = { deep: costOf("deep", askText({ ...body, depth: "deep" }), thinker), light: costOf("light", askText({ ...body, depth: "light" }), thinker) };
  const cap = o.spend.cap;
  const depth = depthWithin(want, { ...(cap !== undefined ? { room: cap - o.spend.paise, cap } : {}), ...cost, thinker });
  if (depth === "none") return null;

  // One call, counted like every other: its paise go on the creation's spend. A deep one may be dearer than the gateway's per-call
  // hold (the base cap) allows, so its own hold is its worst case, which the room has already been shown to cover.
  const own: ModelCtx = typeof ctx.budget === "object" && typeof ctx.budget.maxPaise === "number" ? { ...ctx, budget: { maxPaise: Math.max(ctx.budget.maxPaise, cost[depth]) } } : ctx;
  const ask: AskFn = async (a) => {
    const got = await askJson(own, { tier: a.tier, reasoning: a.reasoning, role: "cinema_treatment", purpose: a.purpose, user: a.user, schema: Anything, maxTokens: a.maxTokens });
    if (!got.ok) return null;
    o.spend.paise += got.paise;
    return got.value;
  };
  o.onAsk?.();
  return understand(ask, { ...body, depth, thinker });
}

/** What one prop is told: what the piece is for, what their words fix, the approach. Not the craft's page, hazards or checks. */
export function propNote(t: Treatment | null | undefined): string {
  if (!t) return "";
  return [
    `What the whole piece is for: ${t.purpose}`,
    t.must.length ? `Fixed by their words: ${t.must.join("; ")}.` : "",
    `The approach: ${t.idea}`,
  ].filter(Boolean).join("\n");
}

/** How it was read, for the page: from what the row kept, in words (treatment/tell.ts). Null when nothing usable was kept. */
export const readOf = (stored: unknown): ReturnType<typeof tellPerson> => tellPerson(treatmentFrom(stored));
