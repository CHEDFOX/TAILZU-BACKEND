/**
 * THE BUILDER: "a four-stroke engine" IN, ITS PARTS OUT (role bot_solid).
 *
 *   buildSolid(ctx, { asked, what, answer? }) -> the block, or null
 *
 * Two models, each for what it is good at. Whether an answer wants a thing in 3D is a small question, asked of the small model that already
 * chooses what to draw (design.ts), or decided by the bot itself when they asked for one (its draw_3d tool, bots/tools.ts). Building it is
 * not small: real proportions, parts that meet, a crank that pushes a piston. That is this call, on the tier that writes code, and only
 * when there is something to build. It writes data and nothing else; check.ts reads it and works out what a model should not have to.
 *
 * It never fails an answer: too dear, too slow or no good, and there is no drawing.
 */
import { z } from "zod";
import { neutral } from "../../bots/prompt.js";
import type { GatewayDeps } from "../../code/brain/gateway.js";
import { askJson, type CallFn } from "../../code/work/model.js";
import type { SolidBlock } from "../types.js";
import { checkSolid } from "./check.js";

/** Room for thirty-odd parts and the line of planning before them. */
export const SOLID_TOKENS = 3_200;
/** The most one may cost, in paise: its worst case on the dearest model of its tier (tests/call-ceilings.test.ts). */
export const SOLID_CAP_PAISE = 220;
/** Longer than this and the words have been waiting for their drawing too long. */
const SOLID_WAIT_MS = 45_000;
/** One model's turn: a stall leaves time for the next. */
const SOLID_CALL_MS = 26_000;

/** What the model answers. Loose on purpose: check.ts reads every part, and one bad part must not lose the others. */
export const SolidReply = z.object({ label: z.string().optional(), parts: z.array(z.unknown()) }).passthrough();

export interface SolidCtx {
  call?: CallFn;
  gateway?: GatewayDeps;
  userId: string;
  /** What may be spent on it, in paise. */
  leftPaise: number;
  signal?: AbortSignal;
  /** How long to wait for it, when nobody asked for it: less than for one they did. */
  waitMs?: number;
  /** Told what it cost, when the call is not already counted by whoever made it. */
  spent?: (paise: number) => void;
}

const fence = (name: string, body: string, most: number): string => `${name}:\n<<<\n${neutral(body.trim()).slice(0, most)}\n>>>`;

export async function buildSolid(ctx: SolidCtx, i: { asked: string; what: string; answer?: string }): Promise<SolidBlock | null> {
  if (ctx.signal?.aborted || !i.what.trim() || ctx.leftPaise <= 0) return null;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), ctx.waitMs ?? SOLID_WAIT_MS); timer.unref?.(); });
  const made = askJson({
    ...(ctx.call ? { call: ctx.call } : {}), ...(ctx.gateway ? { gateway: ctx.gateway } : {}), userId: ctx.userId,
    budget: { maxPaise: Math.min(SOLID_CAP_PAISE, ctx.leftPaise) }, ...(ctx.signal ? { signal: ctx.signal } : {}),
  }, {
    // It plans in a line of its own answer, so it needs no hidden thinking, which would cost more than the thing does.
    tier: "code", reasoning: "none", timeoutMs: SOLID_CALL_MS, purpose: "bot.solid", role: "bot_solid", schema: SolidReply, maxTokens: SOLID_TOKENS,
    user: [fence("Build", i.what, 600), fence("Asked", i.asked, 600), ...(i.answer?.trim() ? [fence("Answer", i.answer, 1_200)] : [])].join("\n"),
  });
  try {
    const r = await Promise.race([made, late]);
    if (!r || !r.ok) return null;
    ctx.spent?.(r.paise);
    const spec = checkSolid(r.value), label = typeof r.value.label === "string" ? r.value.label.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    return spec ? { type: "solid", spec, ...(label ? { label } : {}) } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
