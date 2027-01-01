/**
 * WHAT A TREATMENT'S CALL MAY COST AT WORST, worked out exactly the way the gateway works it out before it lets a call through
 * (code/brain/money.ts worstCasePaise: the role and the message going in, every token of the room coming out, at the tier's prices).
 *
 * The gateway REFUSES a call whose worst case passes the cap it is given. So a cap set by hand below that worst case does not save
 * money: it has every such call refused, silently, and nothing is ever understood at that depth. Each engine asks this for its cap
 * instead, for the tier and room the call will really have (understand.ts callFor), so the cap is always the call's own.
 *
 * A worst case is a hold, not a bill: what a call cost is read off the provider's answer and is what the creation is charged. The cheap
 * tiers' prices here are set well above what their models cost today (tiers.ts HAIKU_IN), so for a reasoning model at a small price the
 * real bill is a small part of this.
 */
import { charsOf, worstCasePaise } from "../../code/brain/money.js";
import { DEFAULT_TIERS, tierSettings } from "../../code/brain/tiers.js";
import { getConfig } from "../../config.js";
import { compose, type RoleId } from "../../principles/index.js";

function prices(tier: "strong" | "code"): { usdPerMIn: number; usdPerMOut: number; fx: number } {
  try {
    const t = tierSettings(tier);
    return { usdPerMIn: t.usdPerMIn, usdPerMOut: t.usdPerMOut, fx: getConfig().CODE_USD_INR };
  } catch {
    return { usdPerMIn: DEFAULT_TIERS[tier].usdPerMIn, usdPerMOut: DEFAULT_TIERS[tier].usdPerMOut, fx: 88 };
  }
}

/** The most this call may cost, in paise, rounded up a little so a cap set from it is never a hair under the gateway's own sum. `role`: the treatment's unless it is said. */
export function holdPaise(o: { tier: "strong" | "code"; maxTokens: number; user: string; role?: RoleId }): number {
  const p = prices(o.tier);
  const chars = charsOf(compose(o.role ?? "cinema_treatment", [{ role: "user" as const, content: o.user }]));
  return Math.ceil(worstCasePaise({ chars, maxTokens: o.maxTokens, usdPerMIn: p.usdPerMIn, usdPerMOut: p.usdPerMOut }, p.fx) * 1.02) + 1;
}
