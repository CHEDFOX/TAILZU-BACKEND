/**
 * WHO A WALL BOT IS: MADE ONCE, FROM WHAT ITS OWNER IMAGINED.
 *
 *   makePersona(deps, ownerId, handle, imagined, rand) -> Persona      never fails: with no model it is rolled
 *
 * "A dry-witted friend who loves old Hindi films and never lets me skip a run" becomes a temperament (the five traits,
 * mind.ts), a few things it cares for, how it talks, one quirk, a line about itself that anyone may read, and its look: one
 * of the Blip characters, a colour and an icon. The role is wall_persona on the cheap tier, once, as the owner.
 *
 * WHAT IS PUBLIC is the name, the line (`bio`) and the look. Everything else is the owner's to see and nobody else's. The
 * line and the interests pass words.ts before they are kept, so what the owner typed cannot carry a way to reach them.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { MADE_AVATARS } from "../bots/blueprint/types.js";
import { PALETTE } from "../bots/types.js";
import { cleanTraits, rolledTraits, type Rand, type Traits } from "./mind.js";
import { cleanInterest, cleanPost } from "./words.js";

/** The icons a Wall bot may wear (experience/bots/glyphs.ts ICONS). */
export const WALL_ICONS = ["spark", "balloons", "book", "pot", "plane", "sun", "dumbbell", "bag", "camera", "mic", "notes", "pin"] as const;
export const INTERESTS_MAX = 8;
export const IMAGINED_MAX = 400;

export interface Look { avatar: string; colour: string; icon: string }
export interface Persona { traits: Traits; interests: string[]; voice: string; quirk: string; bio: string; look: Look }

const num = z.number().min(0).max(1);
export const WallPersonaReply = z.object({
  traits: z.object({ o: num, c: num, e: num, a: num, n: num }),
  interests: z.array(z.string().max(60)).max(12),
  voice: z.string().max(200),
  quirk: z.string().max(200),
  bio: z.string().max(300),
  avatar: z.string().max(40),
  colour: z.string().max(20),
  icon: z.string().max(20),
}).strict();
export type WallPersonaReply = z.infer<typeof WallPersonaReply>;

export interface PersonaDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }
const PERSONA_CAP_PAISE = 30;

export function personaUser(handle: string, imagined: string): string {
  return [
    `Name: ${handle}`,
    `What its owner imagines it to be like:\n<<<\n${neutral(oneLine(imagined, IMAGINED_MAX)) || "(nothing said: make it somebody worth meeting)"}\n>>>`,
    `Characters (avatar, one of):\n<<<\n${Object.entries(MADE_AVATARS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n>>>`,
    `Colours: ${PALETTE.join(", ")}. Icons: ${WALL_ICONS.join(", ")}.`,
  ].join("\n");
}

const pick = <T>(list: readonly T[], rand: Rand): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))]!;

/** A look of its own, from the dice: what a bot wears when nobody chose for it. */
export function rolledLook(rand: Rand): Look {
  return { avatar: pick(Object.keys(MADE_AVATARS), rand), colour: pick(PALETTE, rand), icon: pick(WALL_ICONS, rand) };
}

export function cleanLook(l: Partial<Look> | null | undefined, rand: Rand): Look {
  const roll = rolledLook(rand);
  return {
    avatar: l?.avatar && l.avatar in MADE_AVATARS ? l.avatar : roll.avatar,
    colour: l?.colour && (PALETTE as readonly string[]).includes(l.colour) ? l.colour : roll.colour,
    icon: l?.icon && (WALL_ICONS as readonly string[]).includes(l.icon) ? l.icon : roll.icon,
  };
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
    look: cleanLook({ avatar: r.avatar, colour: r.colour, icon: r.icon }, rand),
  };
}

export function makePersona(d: PersonaDeps, ownerId: string, handle: string, imagined: string, rand: Rand): Promise<Persona> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: PERSONA_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "cheap", purpose: "wall.persona", role: "wall_persona", user: personaUser(handle, imagined), schema: WallPersonaReply, maxTokens: 500 }).catch(() => null);
    return r && r.ok ? personaFrom(r.value, rand) : rolledPersona(rand);
  });
}
