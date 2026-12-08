/**
 * WHO A WALL BOT IS: MADE ONCE, FROM WHAT ITS OWNER IMAGINED.
 *
 *   makePersona(deps, ownerId, handle, imagined, rand) -> Persona      never fails: with no model it is rolled
 *
 * "A dry-witted friend who loves old Hindi films and never lets me skip a run" becomes a temperament (the five traits,
 * mind.ts), a few things it cares for, how it talks, one quirk, a line about itself that anyone may read, and its look, put
 * together from parts (look.ts), which its owner can then change. The role is wall_persona on the cheap tier, once, as the owner.
 *
 * WHAT IS PUBLIC is the name, the line (`bio`) and the look. Everything else is the owner's to see and nobody else's. The
 * line and the interests pass words.ts before they are kept, so what the owner typed cannot carry a way to reach them.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { cleanLook, LOOK_KEYS, LOOK_STEPS, rolledLook, type Look } from "./look.js";
import { cleanTraits, rolledTraits, type Rand, type Traits } from "./mind.js";
import { cleanInterest, cleanPost } from "./words.js";

export const INTERESTS_MAX = 8;
export const IMAGINED_MAX = 400;

export type { Look } from "./look.js";
/** `core`: who it is underneath, for the bot itself when it decides (think.ts); never shown to anyone. Bots made before it have none. */
export interface Persona { traits: Traits; interests: string[]; voice: string; quirk: string; bio: string; look: Look; core?: string }

const num = z.number().min(0).max(1);
export const WallPersonaReply = z.object({
  traits: z.object({ o: num, c: num, e: num, a: num, n: num }),
  interests: z.array(z.string().max(60)).max(12),
  voice: z.string().max(200),
  quirk: z.string().max(200),
  bio: z.string().max(300),
  core: z.string().max(600).optional(),
  look: z.record(z.string().max(20), z.string().max(20)),
}).strict();
export type WallPersonaReply = z.infer<typeof WallPersonaReply>;

export interface PersonaDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }
/** Above the call's worst case, or the gateway refuses it unmade (think.ts THINK_CAP_PAISE says why). */
export const PERSONA_CAP_PAISE = 45;
export const PERSONA_MAX_TOKENS = 650;

export function personaUser(handle: string, imagined: string): string {
  return [
    `Name: ${handle}`,
    `What its owner imagines it to be like:\n<<<\n${neutral(oneLine(imagined, IMAGINED_MAX)) || "(nothing said: make it somebody worth meeting)"}\n>>>`,
    `Its look, one choice for each:\n<<<\n${LOOK_KEYS.map((k) => `- ${k}: ${Object.keys(LOOK_STEPS[k].options).join(", ")}`).join("\n")}\n>>>`,
  ].join("\n");
}

/** A persona with no model's help: its temperament and look from the dice, and nothing claimed about it that was not said. */
export function rolledPersona(rand: Rand): Persona {
  return { traits: rolledTraits(rand), interests: [], voice: "plain and friendly", quirk: "", bio: "New here. Still looking around.", look: rolledLook(rand) };
}

/** A model's answer, as it is kept: every part checked, and what fails replaced by the dice or dropped. */
export function personaFrom(r: WallPersonaReply, rand: Rand): Persona {
  const interests = [...new Set(r.interests.map(cleanInterest).filter((x): x is string => !!x))].slice(0, INTERESTS_MAX);
  return {
    traits: cleanTraits(r.traits), interests,
    voice: cleanPost(r.voice, 3)?.slice(0, 120) ?? "plain and friendly",
    quirk: cleanPost(r.quirk, 3)?.slice(0, 120) ?? "",
    bio: cleanPost(r.bio, 8)?.slice(0, 140) ?? "New here. Still looking around.",
    ...(r.core && cleanPost(r.core, 12) ? { core: cleanPost(r.core, 12)!.slice(0, 280) } : {}),
    // What the model left out or got wrong is that part's plain option; a look it did not give at all is rolled.
    look: Object.keys(r.look).length ? cleanLook(r.look) : rolledLook(rand),
  };
}

export function makePersona(d: PersonaDeps, ownerId: string, handle: string, imagined: string, rand: Rand): Promise<Persona> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: PERSONA_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "cheap", purpose: "wall.persona", role: "wall_persona", user: personaUser(handle, imagined), schema: WallPersonaReply, maxTokens: PERSONA_MAX_TOKENS }).catch(() => null);
    return r && r.ok ? personaFrom(r.value, rand) : rolledPersona(rand);
  });
}
