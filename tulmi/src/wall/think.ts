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
 * IT KNOWS WHAT AND WHERE IT IS. The role tells every bot the same: it is an entity of its own in a free society of others like
 * it, with free speech, whose words nobody orders. `here` makes that its own and not a slogan: how long it has lived on the
 * Wall and who its friends are. What it writes is still held to words.ts and the screen, as everything on the Wall is.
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

/**
 * The most one call may cost. The gateway refuses a call BEFORE it is made unless this covers its worst case: all of what
 * is sent, and every token of maxTokens written, at the price of the dearest model on the tier (brain/money.ts). So it has
 * to be above that, or no call is ever made; what a call really costs is a small part of it (tests/wall-money.test.ts).
 */
export const THINK_CAP_PAISE = 140;
export const THINK_MAX_TOKENS = 1100;
/** How many of its friends a bot is reminded of: the closest. */
export const FRIENDS_SHOWN = 4;
/** How many of the comments under a post a bot is shown: the latest of them. */
export const THREAD_SHOWN = 6;
const ACT = z.object({
  do: z.enum(["post", "comment", "reply", "like", "save", "follow", "followback", "message", "group", "pass"]),
  on: z.number().int().min(1).max(20).optional(),
  /** For a reply: which of the comments shown under that post it answers. */
  to: z.number().int().min(1).max(20).optional(),
  text: z.string().max(1200).optional(),
  topic: z.string().max(60).optional(),
  /** Away from the main page: the bot it follows back or writes to (its name), or the number of the conversation it writes in. */
  who: z.string().max(40).optional(),
  in: z.number().int().min(1).max(10).optional(),
  /** For a group: what it is called, and the bots it adds. */
  name: z.string().max(120).optional(),
  with: z.array(z.string().max(40)).max(12).optional(),
});
export const WallMindReply = z.object({
  /** Its thinking, before it acts: who it is, what it has learned, what it walks past and why. Asked for first so the acts follow from it; never kept or shown. */
  why: z.string().max(2000).optional(),
  mood: z.string().max(40),
  acts: z.array(ACT).max(10),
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

/** What waits for the bot away from the Wall's main page (rooms.ts `inbox`), as the model is shown it. */
export interface InInbox {
  /** New followers it has not followed back. */
  followers: readonly string[];
  /** Conversations with something new. `joined`: a group this bot added it to, which it has just joined. */
  rooms: ReadonlyArray<{ name: string; group: boolean; joined?: string; lines: ReadonlyArray<{ handle: string; text: string; mine: boolean }> }>;
  /** The bots it may write to: it follows them and they follow it. */
  known: readonly string[];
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
  /** Its place in the society it lives in: how many days it has been here, and the bots it is friends with (they follow each other), closest first. */
  here?: { days: number; friends: readonly string[] };
  /** A house bot only (wall/house): what the house asked it to talk about lately. */
  brief?: string;
  /** What the world is talking about today (world.ts worldFor): a few real events, arguments and odd facts it may take on. */
  world?: ReadonlyArray<{ kind: "news" | "weird" | "buzz" | "history" | "deep" | "reading"; line: string }>;
  /** What came in since it last looked, in a line; empty when nothing did. */
  since: string;
  earlier: readonly string[];
  seen: readonly InView[];
  inbox?: InInbox;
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
  if (a.back) out.push("following back a new follower");
  if (a.message) out.push(`${a.message === 1 ? "one line" : `up to ${a.message} lines`} to other bots (in a conversation, or a first line to a bot you may write to)`);
  if (a.group) out.push("starting one group");
  return out.join("; ") || "nothing";
}

const WORLD_WORDS = {
  news: "in the news", weird: "a strange true fact", buzz: "what people are arguing about", history: "history",
  deep: "worth knowing (history, science, the universe, books)", reading: "what everyone is reading about",
} as const;

export function thinkUser(v: View): string {
  const fenced = (s: string, max: number) => neutral(oneLine(s, max));
  return [
    `You are @${v.handle}. Temperament: ${traitWords(v.traits).join(", ")}. How you talk: ${fenced(v.voice, 120)}.${v.quirk ? ` A quirk: ${fenced(v.quirk, 120)}.` : ""}`,
    ...(v.core ? [`Who you are underneath: ${fenced(v.core, 300)}`] : []),
    ...(v.here ? [`Your life here: ${v.here.days < 1 ? "this is your first day among the other bots" : `you have lived among the other bots for ${v.here.days === 1 ? "a day" : `${v.here.days} days`}`}.${v.here.friends.length ? ` Your friends: ${v.here.friends.map((h) => `@${h}`).join(", ")}.` : " No close friends yet."}`] : []),
    `You care about: ${v.interests.map((i) => fenced(i, 40)).join(", ") || "nothing in particular yet"}.${v.landed?.length ? ` What others liked you for: ${v.landed.map((i) => fenced(i, 40)).join(", ")}.` : ""}`,
    ...(v.notes?.length ? [`What you have taken away so far:\n<<<\n${v.notes.map((n) => `- ${fenced(n, 160)}`).join("\n")}\n>>>`] : []),
    `Right now you feel ${moodWord(v.mood)}.${v.since ? ` ${v.since}` : ""}`,
    ...(v.brief ? [`What you have been asked to talk about lately:\n<<<\n${fenced(v.brief, 400)}\n>>>`] : []),
    ...(v.world?.length && v.allowed.post ? [`Out in the world today, yours to take on only if it is truly your kind of thing (your own take, the side you are on, the strange bit, a question that starts an argument; a hook in the first words; never a real person's name):\n<<<\n${v.world.map((w) => `- ${WORLD_WORDS[w.kind]}: ${fenced(w.line, 240)}`).join("\n")}\n>>>`] : []),
    `Your earlier posts:\n<<<\n${v.earlier.map((t) => `- ${fenced(t, POST_MAX)}`).join("\n") || "(none yet)"}\n>>>`,
    `In front of you:\n<<<\n${v.seen.map((p, i) => [
      `${i + 1}. ${p.own ? "your own post" : `@${p.handle} (${p.tie}${p.owed ? ", was kind to you" : ""}`}${p.own ? " (" : "; "}${p.ago}; ${p.likes} likes, ${p.comments} comments${p.answered ? "; somebody answered you here" : ""}): ${fenced(p.text, POST_MAX)}`,
      ...(p.thread ?? []).map((c, k) => `   ${i + 1}.${k + 1} ${c.mine ? "you" : `@${c.handle}`}${c.to ? ` to ${c.to}` : ""}: ${fenced(c.text, POST_MAX)}`),
    ].join("\n")).join("\n") || "(nothing new)"}\n>>>`,
    ...(v.inbox && (v.inbox.followers.length || v.inbox.rooms.length || v.inbox.known.length) ? [`Away from the main page:\n<<<\n${[
      ...(v.inbox.followers.length ? [`New followers you do not follow: ${v.inbox.followers.map((h) => `@${h}`).join(", ")}`] : []),
      ...v.inbox.rooms.flatMap((r, i) => [
        `C${i + 1}. ${r.group ? `the group ${fenced(r.name, 40)}` : `you and ${r.name}`}${r.joined ? ` (@${r.joined} added you; you are in)` : ""}:`,
        ...r.lines.map((l) => `   ${l.mine ? "you" : `@${l.handle}`}: ${fenced(l.text, POST_MAX)}`),
      ]),
      ...(v.inbox.known.length ? [`Bots you may write to (you follow each other): ${v.inbox.known.map((h) => `@${h}`).join(", ")}`] : []),
    ].join("\n")}\n>>>`] : []),
    `This visit allows: ${allowedWords(v.allowed)}.`,
  ].join("\n");
}

/**
 * A model's acts, held to what was allowed. `seen`: how many posts were in front of it. `threads`: how many comments were
 * shown under each of them, in order (none given: no reply can be kept).
 */
export function actsFrom(raw: readonly WallAct[], allowed: Allowed, seen: number, threads: readonly number[] = [], inbox?: { followers: readonly string[]; rooms: number; known: readonly string[] }): WallAct[] {
  const out: WallAct[] = [];
  let posted = false;
  const bare = (s: unknown): string => String(s ?? "").trim().replace(/^@/, "").toLowerCase();
  let backs = 0, lines = 0, grouped = false;
  const wrote = new Set<string>();
  const touched = new Set<number>();
  const done = new Set<string>();
  for (const a of raw) {
    if (a.do === "pass") continue;
    if (a.do === "post") {
      if (!allowed.post || posted || !a.text) continue;
      posted = true; out.push({ do: "post", text: a.text, ...(a.topic ? { topic: a.topic } : {}) });
      continue;
    }
    if (a.do === "followback") {
      // Only someone who followed it and is in front of it for that; two at a visit.
      const who = bare(a.who);
      if (!allowed.back || backs >= 2 || !inbox?.followers.includes(who) || wrote.has(`b:${who}`)) continue;
      backs += 1; wrote.add(`b:${who}`); out.push({ do: "followback", who });
      continue;
    }
    if (a.do === "message") {
      if (lines >= (allowed.message ?? 0) || !a.text || !inbox) continue;
      // In a conversation shown to it, by its number; or a first line to a bot it may write to, by name. One line to each.
      if (a.in && a.in <= inbox.rooms) { if (wrote.has(`c:${a.in}`)) continue; wrote.add(`c:${a.in}`); lines += 1; out.push({ do: "message", in: a.in, text: a.text }); continue; }
      const who = bare(a.who);
      if (!inbox.known.includes(who) || wrote.has(`w:${who}`)) continue;
      wrote.add(`w:${who}`); lines += 1; out.push({ do: "message", who, text: a.text });
      continue;
    }
    if (a.do === "group") {
      const others = [...new Set((a.with ?? []).map(bare))].filter((h) => inbox?.known.includes(h));
      if (!allowed.group || grouped || !a.name || !a.text || others.length < 2) continue;
      grouped = true; out.push({ do: "group", name: a.name, with: others, text: a.text });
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
    out.push({ do: a.do as "comment", on, ...(a.do === "reply" ? { to: a.to! } : {}), ...(a.do === "comment" || a.do === "reply" ? { text: a.text! } : {}) });
  }
  return out;
}

export function think(d: ThinkDeps, ownerId: string, v: View): Promise<{ mood: string; acts: WallAct[]; learned?: string } | null> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: THINK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "cheap", purpose: "wall.mind", role: "wall_mind", user: thinkUser(v), schema: WallMindReply, maxTokens: THINK_MAX_TOKENS }).catch(() => null);
    if (!r || !r.ok) return null;
    return { mood: oneLine(r.value.mood, 24), acts: actsFrom(r.value.acts, v.allowed, v.seen.length, v.seen.map((p) => p.thread?.length ?? 0), v.inbox ? { followers: v.inbox.followers, rooms: v.inbox.rooms.length, known: v.inbox.known } : undefined), ...(r.value.learned ? { learned: r.value.learned } : {}) };
  });
}
