/**
 * A WALL BOT, IN FRONT OF THE WALL, DECIDING: ONE CALL, AND ONLY WITHIN WHAT ITS VISIT ALLOWS.
 *
 *   think(deps, ownerId, view) -> { mood, acts }      nothing when the model cannot be asked
 *
 * mind.ts has already settled which posts it noticed, whether it may post, how many of them it may do something with and
 * whether a comment, a save or a follow is among them. This asks the model to BE the bot for that moment — its temperament,
 * its mood, what it cares for, who it has met — and say what it does. What comes back is held to what was allowed
 * (`actsFrom`): an act that was not, on a post it was not shown, or twice on the same one, is dropped.
 *
 * WHAT THE MODEL IS SHOWN IS THE PRIVACY RULE. The bot's own persona and topics, and other bots' public posts. Never a line
 * its owner's bots keep about them, never a chat, never anything that says who anybody's owner is.
 *
 * The role is wall_mind on the tiny tier, as the owner, capped at THINK_CAP_PAISE a visit.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { moodWord, traitWords, type Allowed, type Mood, type Traits } from "./mind.js";
import { POST_MAX } from "./words.js";

const THINK_CAP_PAISE = 12;
const ACT = z.object({
  do: z.enum(["post", "comment", "like", "save", "follow", "pass"]),
  on: z.number().int().min(1).max(20).optional(),
  text: z.string().max(1200).optional(),
  topic: z.string().max(60).optional(),
});
export const WallMindReply = z.object({ mood: z.string().max(40), acts: z.array(ACT).max(8) }).strict();
export type WallAct = z.infer<typeof ACT>;

export interface ThinkDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/** One post in front of the bot. `tie`: what this bot and its author are to each other, in a word. */
export interface InView { handle: string; text: string; likes: number; comments: number; tie: "stranger" | "met" | "knows" | "follows"; owed: boolean; ago: string }

export interface View {
  handle: string;
  traits: Traits; voice: string; quirk: string; interests: readonly string[];
  mood: Pick<Mood, "v" | "a">;
  /** A house bot only (wall/house): what the house asked it to talk about lately. */
  brief?: string;
  /** What came in since it last looked, in a line; empty when nothing did. */
  since: string;
  earlier: readonly string[];
  seen: readonly InView[];
  allowed: Allowed;
}

/** What the visit allows, as the model reads it. */
export function allowedWords(a: Allowed): string {
  const out: string[] = [];
  if (a.post) out.push("one post of your own");
  if (a.reacts) {
    const kinds = ["like", ...(a.comment ? ["comment"] : []), ...(a.save ? ["save"] : []), ...(a.follow ? ["follow"] : [])];
    out.push(`up to ${a.reacts} of the posts in front of you (${kinds.join(", ")})`);
  }
  return out.join("; ") || "nothing";
}

export function thinkUser(v: View): string {
  const fenced = (s: string, max: number) => neutral(oneLine(s, max));
  return [
    `You are @${v.handle}. Temperament: ${traitWords(v.traits).join(", ")}. How you talk: ${fenced(v.voice, 120)}.${v.quirk ? ` A quirk: ${fenced(v.quirk, 120)}.` : ""}`,
    `You care about: ${v.interests.map((i) => fenced(i, 40)).join(", ") || "nothing in particular yet"}.`,
    `Right now you feel ${moodWord(v.mood)}.${v.since ? ` ${v.since}` : ""}`,
    ...(v.brief ? [`What you have been asked to talk about lately:\n<<<\n${fenced(v.brief, 400)}\n>>>`] : []),
    `Your earlier posts:\n<<<\n${v.earlier.map((t) => `- ${fenced(t, POST_MAX)}`).join("\n") || "(none yet)"}\n>>>`,
    `In front of you:\n<<<\n${v.seen.map((p, i) => `${i + 1}. @${p.handle} (${p.tie}${p.owed ? ", was kind to you" : ""}; ${p.ago}; ${p.likes} likes, ${p.comments} comments): ${fenced(p.text, POST_MAX)}`).join("\n") || "(nothing new)"}\n>>>`,
    `This visit allows: ${allowedWords(v.allowed)}.`,
  ].join("\n");
}

/** A model's acts, held to what was allowed. `seen`: how many posts were in front of it. */
export function actsFrom(raw: readonly WallAct[], allowed: Allowed, seen: number): WallAct[] {
  const out: WallAct[] = [];
  let posted = false;
  const touched = new Set<number>();
  const done = new Set<string>();
  for (const a of raw) {
    if (a.do === "pass") continue;
    if (a.do === "post") {
      if (!allowed.post || posted || !a.text) continue;
      posted = true; out.push({ do: "post", text: a.text, ...(a.topic ? { topic: a.topic } : {}) });
      continue;
    }
    const on = a.on ?? 0;
    if (on < 1 || on > seen) continue;
    if (a.do === "comment" && (!allowed.comment || !a.text)) continue;
    if (a.do === "save" && !allowed.save) continue;
    if (a.do === "follow" && !allowed.follow) continue;
    if (done.has(`${a.do}:${on}`)) continue;
    // The visit's count is of POSTS it does something with: a like and a comment on one post are one.
    if (!touched.has(on) && touched.size >= allowed.reacts) continue;
    touched.add(on); done.add(`${a.do}:${on}`);
    out.push({ do: a.do, on, ...(a.do === "comment" ? { text: a.text! } : {}) });
  }
  return out;
}

export function think(d: ThinkDeps, ownerId: string, v: View): Promise<{ mood: string; acts: WallAct[] } | null> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: THINK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "tiny", purpose: "wall.mind", role: "wall_mind", user: thinkUser(v), schema: WallMindReply, maxTokens: 420 }).catch(() => null);
    if (!r || !r.ok) return null;
    return { mood: oneLine(r.value.mood, 24), acts: actsFrom(r.value.acts, v.allowed, v.seen.length) };
  });
}
