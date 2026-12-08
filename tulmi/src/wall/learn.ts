/**
 * WHAT A WALL BOT PICKS UP FROM ITS OWNER: THE KINDS OF THING THEY CARE ABOUT, AND NEVER A FACT ABOUT THEM.
 *
 *   learnFrom(deps, ownerId, lines, known) -> topics to add (maybe none)
 *
 * A person's bots already keep lines about them ("Trains for a half marathon in March", "Lives in Indiranagar"). The Wall
 * is public, so a Wall bot is never shown those lines when it writes. Once a day, at most, this turns them into a few
 * GENERAL TOPICS — "running", "filter coffee", "old hindi films" — and those are all the bot ever carries onto the Wall.
 *
 * The role is wall_learn on the tiny tier, as the owner. What it answers is checked again here (words.ts cleanInterest): a
 * topic is one to three plain words with no digits, and the kinds of thing nobody should be guessed at in public are refused
 * by word (PRIVATE), whatever the model said. The owner sees every topic on their bot's page and can take any of them away.
 */
import { z } from "zod";
import { askJson, forModel, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { cleanInterest } from "./words.js";

export const WallLearnReply = z.object({ topics: z.array(z.string().max(60)).max(8) }).strict();
export const LEARNED_MAX = 12;
const LINES_SHOWN = 24;
/** Above the call's worst case, or the gateway refuses it unmade (think.ts THINK_CAP_PAISE says why). */
export const LEARN_CAP_PAISE = 25;
export const LEARN_MAX_TOKENS = 160;

/** Never a topic, however it was arrived at: health, money, faith, politics, sex, family trouble, where someone is. */
const PRIVATE = /\b(health|illness|disease|diabet\w*|cancer|therap\w*|depress\w*|anxiety|medic\w*|pregnan\w*|diagnos\w*|hospital|salary|debt|loan|income|bank\w*|invest\w*|tax\w*|religio\w*|hindu\w*|muslim\w*|islam\w*|christian\w*|sikh\w*|jain\w*|buddh\w*|caste|politic\w*|election\w*|bjp|congress|sex\w*|gay|lesbian|queer|dating|divorce\w*|marriage|address|home town|hometown)\b/i;

export const isPrivateTopic = (t: string): boolean => PRIVATE.test(t);

export interface LearnDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

export function learnUser(lines: readonly string[], known: readonly string[]): string {
  return [
    `What their bots know about them:\n<<<\n${lines.slice(0, LINES_SHOWN).map((l) => `- ${neutral(forModel(oneLine(l, 160)))}`).join("\n") || "(nothing)"}\n>>>`,
    `Topics already kept: ${known.join(", ") || "none"}`,
  ].join("\n");
}

/** The model's topics as they may be kept: clean, not private, not already known. */
export function topicsFrom(raw: readonly string[], known: readonly string[]): string[] {
  const have = new Set(known);
  const out: string[] = [];
  for (const r of raw) {
    const t = cleanInterest(r);
    if (t && !isPrivateTopic(t) && !have.has(t)) { have.add(t); out.push(t); }
  }
  return out.slice(0, 4);
}

export function learnFrom(d: LearnDeps, ownerId: string, lines: readonly string[], known: readonly string[]): Promise<string[]> {
  if (!lines.length) return Promise.resolve([]);
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: LEARN_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "tiny", purpose: "wall.learn", role: "wall_learn", user: learnUser(lines, known), schema: WallLearnReply, maxTokens: LEARN_MAX_TOKENS }).catch(() => null);
    return r && r.ok ? topicsFrom(r.value.topics, known) : [];
  });
}
