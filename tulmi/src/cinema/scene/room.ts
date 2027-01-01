/**
 * WHAT ONE OF THE BUILD'S CALLS MAY WRITE, HOW LONG IT MAY TAKE, AND WHAT IT IS HELD TO (docs/cinema-3d.md §5).
 *
 *   ROOM           each kind of answer: a whole scene, a layout of props, one prop, a fix
 *   roomy(ctx, o)  the same call, held to what it could cost and not to the creation's whole cap
 *
 * The models that build (the code tier) think before they answer, and the thinking comes out of the same limit. Sized for the answer
 * alone, a scene was cut off in the middle of its JSON; asked again it was cut off again, at the same limit; and a third try was refused,
 * because its worst case at the tier's listed price no longer fitted the creation's cap, though almost nothing had been spent. So no
 * other model was asked and nothing was ever built. The same was found and put right in the film's director (cinema/plan.ts REVISE_TOKENS).
 *
 * The limit is room, not a bill: a model stops when it has answered, and what it really cost is what the creation is charged.
 */
import type { ModelCtx } from "../../code/work/model.js";
import type { RoleId } from "../../principles/index.js";
import { holdPaise } from "../treatment/hold.js";

/** What thinking may take before a word of the answer. The film's director was measured at over 4,000 tokens of it for one note. */
export const THINKING = 8_000;

export interface Room { maxTokens: number; timeoutMs: number }

export const ROOM = {
  /** Eighty objects, with their materials and lights. */
  scene: { maxTokens: 8_000 + THINKING, timeoutMs: 240_000 },
  /** Placements, not shapes. */
  layout: { maxTokens: 5_000 + THINKING, timeoutMs: 240_000 },
  /** One object with its parts and its materials. */
  prop: { maxTokens: 4_000 + THINKING, timeoutMs: 180_000 },
  /** A few lines: what changes, by id. */
  fix: { maxTokens: 2_000 + THINKING, timeoutMs: 180_000 },
} as const satisfies Record<string, Room>;

/** One call may ask a model twice and then climb to the next, and the gateway adds up what the earlier tries really cost. */
const TRIES = 2;

/**
 * The call's own hold. The gateway refuses a call whose worst case passes the cap it is given, so a cap that is the creation's (400
 * paise) refused the very calls that build it. The creation's money is still counted before every call (props.ts moneyOut).
 */
export function roomy(ctx: ModelCtx, o: { role: RoleId; user: string; maxTokens: number }): ModelCtx {
  const b = ctx.budget;
  if (typeof b !== "object" || typeof b.maxPaise !== "number") return ctx;
  return { ...ctx, budget: { maxPaise: Math.max(b.maxPaise, TRIES * holdPaise({ tier: "code", role: o.role, maxTokens: o.maxTokens, user: o.user })) } };
}
