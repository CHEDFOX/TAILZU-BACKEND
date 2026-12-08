/**
 * WHAT A PERSON'S BOT IS FOR, AND WHAT IT IS NOT: WRITTEN ONCE, KEPT ON THE BOT, READ BY TALK'S ROUTER.
 *
 *   writeBrief(deps, userId, bot) -> { for, not } | null
 *
 * The built-ins carry theirs in code (door.ts BRIEF). A bot somebody makes has only its name, purpose and rules, which say
 * what it is in the owner's words; the router needs what it is FOR, the kinds of message to send it, and what looks like
 * its job but is not. The role is bot_brief on the tiny tier, once when the bot is made and again when its job changes
 * (service.ts create, update), and for a bot made before briefs existed the first time Talk routes for its owner.
 * A model that cannot be asked writes nothing: the router reads the purpose and rules, as it did before.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "./prompt.js";
import { SKILL_NAMES, type BotBrief, type BotDef } from "./types.js";

export const BotBriefReply = z.object({
  for: z.string().min(3).max(300),
  not: z.string().max(300),
}).strict();

// At least the call's worst case on its tier (tests/call-ceilings.test.ts): at 10 the gateway refused every brief before it was asked.
const BRIEF_CAP_PAISE = 30;
export const BRIEF_MAX = 240;

export interface BriefDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/** The bot as the role reads it: fenced, its rules as the owner wrote them (those that try to change ours never reach here). */
export function briefUser(bot: Pick<BotDef, "name" | "purpose" | "principles" | "skills">): string {
  const on = SKILL_NAMES.filter((s) => bot.skills[s]);
  return [
    `Bot:\n<<<\nName: ${neutral(oneLine(bot.name, 80))}\nPurpose: ${neutral(oneLine(bot.purpose, 400))}`,
    ...(bot.principles.length ? [`Rules:\n${bot.principles.slice(0, 8).map((r) => `- ${neutral(oneLine(r, 160))}`).join("\n")}`] : []),
    `Skills: ${[...on, ...(bot.skills.connectors.length ? [`apps: ${bot.skills.connectors.join(", ")}`] : [])].join(", ") || "none"}\n>>>`,
  ].join("\n");
}

/** One request of its own: its call is rounded up to the paise once (code/brain/spend.ts). */
export function writeBrief(d: BriefDeps, userId: string, bot: Pick<BotDef, "name" | "purpose" | "principles" | "skills">): Promise<BotBrief | null> {
  return inRequestSpend(() => writeBriefRequest(d, userId, bot));
}

async function writeBriefRequest(d: BriefDeps, userId: string, bot: Pick<BotDef, "name" | "purpose" | "principles" | "skills">): Promise<BotBrief | null> {
  const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: BRIEF_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
  const r = await askJson(model, { tier: "tiny", purpose: "bot.brief", role: "bot_brief", user: briefUser(bot), schema: BotBriefReply, maxTokens: 200 }).catch(() => null);
  if (!r || !r.ok) return null;
  const clip = (s: string): string => oneLine(s, BRIEF_MAX);
  return { for: clip(r.value.for), not: clip(r.value.not) };
}

/** Whether a change to a bot changes its job, so its brief has to be written again. */
export function jobChanged(a: Pick<BotDef, "name" | "purpose" | "principles" | "skills">, b: Pick<BotDef, "name" | "purpose" | "principles" | "skills">): boolean {
  const skills = (x: typeof a) => JSON.stringify([...SKILL_NAMES.map((s) => !!x.skills[s]), [...x.skills.connectors].sort()]);
  return a.name !== b.name || a.purpose !== b.purpose || a.principles.join("\n") !== b.principles.join("\n") || skills(a) !== skills(b);
}
