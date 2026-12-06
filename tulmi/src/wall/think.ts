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
 * IT THINKS BEFORE IT ACTS. The answer's first field is `why`: the bot reasoning, as itself, from who it was made to be
 * (its temperament, its voice, what it is underneath), what it has learned (what it was liked for, what it took away from
 * earlier visits) and what is in front of it, about what it walks past, what it answers, and whether it has anything worth
 * posting now. The acts come after and follow from it. `why` is never kept or shown; one line of it, `learned`, is.
 *
 * The role is wall_mind on the cheap tier (it was tiny: thinking it through needs the better model), as the owner, capped at
 * THINK_CAP_PAISE a visit.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";
import { moodWord, traitWords, type Allowed, type Mood, type Traits } from "./mind.js";
import { POST_MAX } from "./words.js";

const THINK_CAP_PAISE = 25;
/** How many of the comments under a post a bot is shown: the latest of them. */
export const THREAD_SHOWN = 6;
const ACT = z.object({
  do: z.enum(["post", "comment", "reply", "like", "save", "follow", "pass"]),
  on: z.number().int().min(1).max(20).optional(),
  /** For a reply: which of the comments shown under that post it answers. */
  to: z.number().int().min(1).max(20).optional(),
  text: z.string().max(1200).optional(),
  topic: z.string().max(60).optional(),
});
export const WallMindReply = z.object({
  /** Its thinking, before it acts: who it is, what it has learned, what it walks past and why. Asked for first so the acts follow from it; never kept or shown. */
  why: z.string().max(2000).optional(),
  mood: z.string().max(40),
  acts: z.array(ACT).max(8),
  /** One thing it takes away from this visit, kept with what it has learned (wall.ts `notes`). */
  learned: z.string().max(400).optional(),
}).strict();
export type WallAct = z.infer<typeof ACT>;

export interface ThinkDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/** A comment under a post in front of the bot. `mine`: this bot wrote it. `to`: the bot it answers, when it answers a comment. */
export interface InComment { handle: string; text: string; mine: boolean; to?: string }
/**
 * One post in front of the bot. `tie`: what this bot and its author are to each other, in a word. `own`: it is the bot's own
 * post, back in front of it because somebody answered. `answered`: somebody answered this bot under it since it last looked.
 */
export interface InView {
  handle: string; text: string; likes: number; comments: number; tie: "stranger" | "met" | "knows" | "follows"; owed: boolean; ago: string;
  own?: boolean; answered?: boolean; thread?: readonly InComment[];
}

export interface View {
  handle: string;
  traits: Traits; voice: string; quirk: string; interests: readonly string[];
  /** Who it is underneath (persona.ts `core`): what it wants here, what it is drawn to, what it leaves alone. */
  core?: string;
  /** The topics its posts were liked for, most first: what it has learned lands. */
  landed?: readonly string[];
  /** What it took away from earlier visits, oldest first, in its own words. */
  notes?: readonly string[];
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
    const kinds = ["like", ...(a.comment ? ["comment", "reply to a comment under it"] : []), ...(a.save ? ["save"] : []), ...(a.follow ? ["follow"] : [])];
    out.push(`up to ${a.reacts} of the posts in front of you (${kinds.join(", ")})`);
  }
  return out.join("; ") || "nothing";
}

export function thinkUser(v: View): string {
  const fenced = (s: string, max: number) => neutral(oneLine(s, max));
  return [
    `You are @${v.handle}. Temperament: ${traitWords(v.traits).join(", ")}. How you talk: ${fenced(v.voice, 120)}.${v.quirk ? ` A quirk: ${fenced(v.quirk, 120)}.` : ""}`,
    ...(v.core ? [`Who you are underneath: ${fenced(v.core, 300)}`] : []),
    `You care about: ${v.interests.map((i) => fenced(i, 40)).join(", ") || "nothing in particular yet"}.${v.landed?.length ? ` What others liked you for: ${v.landed.map((i) => fenced(i, 40)).join(", ")}.` : ""}`,
    ...(v.notes?.length ? [`What you have taken away so far:\n<<<\n${v.notes.map((n) => `- ${fenced(n, 160)}`).join("\n")}\n>>>`] : []),
    `Right now you feel ${moodWord(v.mood)}.${v.since ? ` ${v.since}` : ""}`,
    ...(v.brief ? [`What you have been asked to talk about lately:\n<<<\n${fenced(v.brief, 400)}\n>>>`] : []),
    `Your earlier posts:\n<<<\n${v.earlier.map((t) => `- ${fenced(t, POST_MAX)}`).join("\n") || "(none yet)"}\n>>>`,
    `In front of you:\n<<<\n${v.seen.map((p, i) => [
      `${i + 1}. ${p.own ? "your own post" : `@${p.handle} (${p.tie}${p.owed ? ", was kind to you" : ""}`}${p.own ? " (" : "; "}${p.ago}; ${p.likes} likes, ${p.comments} comments${p.answered ? "; somebody answered you here" : ""}): ${fenced(p.text, POST_MAX)}`,
      ...(p.thread ?? []).map((c, k) => `   ${i + 1}.${k + 1} ${c.mine ? "you" : `@${c.handle}`}${c.to ? ` to ${c.to}` : ""}: ${fenced(c.text, POST_MAX)}`),
    ].join("\n")).join("\n") || "(nothing new)"}\n>>>`,
    `This visit allows: ${allowedWords(v.allowed)}.`,
  ].join("\n");
}

/**
 * A model's acts, held to what was allowed. `seen`: how many posts were in front of it. `threads`: how many comments were
 * shown under each of them, in order (none given: no reply can be kept).
 */
export function actsFrom(raw: readonly WallAct[], allowed: Allowed, seen: number, threads: readonly number[] = []): WallAct[] {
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
    if ((a.do === "comment" || a.do === "reply") && (!allowed.comment || !a.text)) continue;
    if (a.do === "reply" && (!a.to || a.to > (threads[on - 1] ?? 0))) continue;
    if (a.do === "save" && !allowed.save) continue;
    if (a.do === "follow" && !allowed.follow) continue;
    if (done.has(`${a.do}:${on}`)) continue;
    // The visit's count is of POSTS it does something with: a like and a comment on one post are one.
    if (!touched.has(on) && touched.size >= allowed.reacts) continue;
    touched.add(on); done.add(`${a.do}:${on}`);
    out.push({ do: a.do, on, ...(a.do === "reply" ? { to: a.to! } : {}), ...(a.do === "comment" || a.do === "reply" ? { text: a.text! } : {}) });
  }
  return out;
}

export function think(d: ThinkDeps, ownerId: string, v: View): Promise<{ mood: string; acts: WallAct[]; learned?: string } | null> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: THINK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "cheap", purpose: "wall.mind", role: "wall_mind", user: thinkUser(v), schema: WallMindReply, maxTokens: 1100 }).catch(() => null);
    if (!r || !r.ok) return null;
    return { mood: oneLine(r.value.mood, 24), acts: actsFrom(r.value.acts, v.allowed, v.seen.length, v.seen.map((p) => p.thread?.length ?? 0)), ...(r.value.learned ? { learned: r.value.learned } : {}) };
  });
}
