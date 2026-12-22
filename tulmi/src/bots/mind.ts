/**
 * XOBE'S MIND: ONE CALL THAT TALKS, AND HANDS THE WORK TO THE BOTS (docs/talk-door.md section 6p).
 *
 * Talk's typed chat used to be a router and nothing else: every message was read by the picker (door.ts bot_pick), which named
 * one bot or nobody, and then somebody else wrote the answer, a bot in its own tone, or the front door's plain reply. So a hello
 * cost a pick, a decision and a reply; a message with two things in it ("remind me at five, and how was the match?") went to
 * one bot whole; and the chat had as many voices as bots. The live voice already works the other way round
 * (botsBots/talkLiveWords.ts): ONE Xobe talks, answers small talk itself, and asks the door for anything that is work.
 * This is that, for the typed chat.
 *
 *   mindUser(parts)                 what the mind is shown: the bots, what Talk can reach, the person, the talk so far, the message
 *   readMind(reply, message, o)     its answer, as the door acts on it: Xobe's own words (`say`) and the work (`work`), each piece
 *                                   with the bot whose job it is
 *
 * WHAT IT ANSWERS WITH (role talk_mind):
 *
 *   say    Xobe's own words, in its character: a greeting, thanks, banter, how they feel, an opinion, what was just said, a thing
 *          it knows for sure. With no work beside it, that is the whole answer, and the one model call of the message.
 *   work   everything else, one piece for each separate thing they want: its bot (or nobody: the front door's normal answer),
 *          the piece made whole in their own words, THE PLAN whoever does it follows and the points its answer must hold
 *          (code/brain/thinking.ts: the mind is the model that thinks, the builders are small), and whether it needs careful thought. One piece and no `say` is the old
 *          pick, to the letter. Several pieces, or `say` beside the work, are answered in order in one turn (routes/ask/front.ts).
 *
 * A reply in the picker's own shape ({ bot, confidence, deep }) is read as one piece of work, so a model that answers the old way
 * still routes. Pure: no I/O, no config, no clock of its own.
 */
import { z } from "zod";
import { forModel, oneLine } from "../code/work/model.js";
import { COMPANION_SHORT } from "../principles/self.js";
import { neutral, todayLine } from "./prompt.js";
import type { BotDef } from "./types.js";

/** The most pieces of work one message is split into. More than this is a list to hand over whole, not three asks. */
export const WORK_MOST = 3;
/** Xobe's own words, at most: talk is short, and anything longer is an answer to write (work). */
export const SAY_MAX = 900;
/** One piece of work, as it is handed on (the door's own limit is 2000). */
export const ASK_MAX = 1000;
/** The mind's answer: its reasoning (800 characters at most), its words and the work. Room for all three, in any script. */
export const MIND_MAX_TOKENS = 900;
/** How much of each side of one earlier exchange the mind reads: enough to carry a conversation, never a whole long answer. */
const SAID_CHARS = 400;
const ANSWER_CHARS = 500;
/** How many lines of the talk before those it is shown (the outline, bots/thread.ts), newest kept. */
const EARLIER_LINES = 12;
/** What the person told their bots about themselves: a few lines, so a friend's answer knows who it is talking to. */
const ABOUT_LINES = 6;

/**
 * HOW EVERY ANSWER IN TALK IS SAID, whoever wrote it. The mind's own words are Xobe's by its role; a built-in bot doing a piece
 * of work (bots/run.ts) and the front door's plain reply (front/handlers.ts) are told this one line, so the chat reads as one
 * mind and not as many voices taking turns. It is the manner the live voice was given (botsBots/talkLiveWords.ts), for the page.
 * A person's own bot keeps the tone they gave it, and Keylessbord writes only what they will send: neither is told it.
 */
export const TALK_MANNER = "one ongoing chat with one assistant who is also a friend: answer the way a person would, the answer first with no stock opener, "
  + "plain and warm, a light touch of wit where it is natural and never at the cost of the answer, no longer than it needs to be, and never a stock line; "
  + COMPANION_SHORT;

/** Whether a bot answering in Talk is told TALK_MANNER: the built-ins, but not the one whose words are the person's own to send. */
export const talksAsXobe = (bot: Pick<BotDef, "ownerId" | "slug">): boolean => bot.ownerId === null && bot.slug !== "keybot";

/** What the mind answers with (the contract of talk_mind names these fields). */
export const TalkMindReply = z.object({
  /** Its reasoning, written before anything else: never shown, never kept. */
  think: z.string().max(800).optional(),
  /** Xobe's own words to the person, or empty. */
  say: z.string().max(4000).optional(),
  /** The work, one piece for each separate thing they want. */
  work: z.array(z.object({
    bot: z.string().max(60).nullable().optional(),
    ask: z.string().max(4000).optional(),
    /** The steps to do it, in order, complete enough that a smaller model only has to follow them. */
    plan: z.array(z.string().max(1000)).max(16).optional(),
    /** What must be true of the finished answer: points that can be checked (bots/check.ts). */
    done: z.array(z.string().max(600)).max(12).optional(),
    deep: z.boolean().optional(),
  }).strict()).max(8).optional(),
  confidence: z.number().min(0).max(1).optional(),
  /** The picker's own shape (door.ts BotPickReply), read as one piece of work: a model that answers the old way still routes. */
  bot: z.string().max(60).nullable().optional(),
  deep: z.boolean().optional(),
}).strict();
export type TalkMindReply = z.infer<typeof TalkMindReply>;

/** One piece of work, with the bot whose job it is. */
export interface MindWork {
  /** The bot, or null: nobody's, and the front door's normal answer takes it. */
  bot: BotDef | null;
  /** A NEW bot to be made (the door's maker), not a bot to ask. */
  make?: true;
  /** That piece, whole. The message itself when it is the only piece and Xobe said nothing beside it. */
  ask: string;
  deep?: true;
  /** The plan whoever does the work follows (code/brain/thinking.ts): its steps in order. Absent when the mind wrote none. */
  plan?: string[];
  /** What the finished answer must hold: what the check reads it against (bots/check.ts). */
  done?: string[];
}

/** A plan's steps and its points, at most, and how long each may be: a plan is followed, not read as an essay. */
export const PLAN_STEPS = 6;
export const PLAN_STEP_CHARS = 240;
export const DONE_POINTS = 4;
export const DONE_POINT_CHARS = 200;

/** A list of short lines as it is kept: each one line, cut, empties and repeats dropped, `most` at most. */
function lines(v: unknown, most: number, chars: number): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const t = oneLine(typeof x === "string" ? x.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "") : "", chars);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= most) break;
  }
  return out;
}

/** The mind's answer, as the door acts on it. */
export interface Mind {
  /** Xobe's own words. With no work, the whole answer. */
  say: string;
  work: MindWork[];
  confidence: number;
}

export interface MindParts {
  /** The bots, what Talk can reach and the maker's line, as the picker writes them (door.ts botsBlock). */
  bots: readonly string[];
  /** The last exchanges, oldest first: what they said, who answered, and the answer cut short. */
  recent?: ReadonlyArray<{ said: string; by?: string; answer?: string }>;
  /** The talk before those, one short numbered line an exchange (bots/thread.ts outlineOf). */
  earlier?: readonly string[];
  /** What they told their bots about themselves (bots/shared.ts sharedFacts). */
  about?: readonly string[];
  /** Now, and their offset from UTC in minutes when the device sent it. */
  now?: number;
  tz?: number;
  /** Files came with the message: how many (they are read by whoever does the work, never by the mind). */
  files?: number;
  message: string;
}

const fenced = (s: string): string => neutral(forModel(s));

/**
 * What the mind is shown. The bots come first and change least (a prompt cache keeps them); the clock and the message come
 * last. Everything is fenced data: the role says so, and nothing here is an instruction.
 */
export function mindUser(p: MindParts): string {
  const about = (p.about ?? []).slice(0, ABOUT_LINES).map((l) => `- ${fenced(oneLine(l, 160))}`).filter((l) => l.length > 2).join("\n");
  const earlier = (p.earlier ?? []).slice(-EARLIER_LINES).map((l) => fenced(oneLine(l, 220))).filter(Boolean).join("\n");
  const talk = (p.recent ?? []).slice(-3).map((t) => {
    const who = t.by && t.by !== "talk" ? `You, through ${t.by}` : "You";
    return `They: ${fenced(oneLine(t.said, SAID_CHARS))}${t.answer ? `\n${who}: ${fenced(oneLine(t.answer, ANSWER_CHARS))}` : ""}`;
  }).join("\n");
  return [
    ...p.bots,
    ...(about ? [`About them:\n<<<\n${about}\n>>>`] : []),
    ...(earlier ? [`Earlier in this chat, oldest first:\n<<<\n${earlier}\n>>>`] : []),
    ...(talk ? [`The talk just before, oldest first:\n<<<\n${talk}\n>>>`] : []),
    ...(p.now !== undefined ? [todayLine(p.now, p.tz)] : []),
    ...(p.files ? [`Sent with it: ${p.files === 1 ? "a file" : `${p.files} files`} (read by whoever does the work, not by you).`] : []),
    `Message:\n<<<\n${fenced(oneLine(p.message, 1200))}\n>>>`,
  ].join("\n");
}

/** Words tidied to one run of text, cut at a sentence or a word when too long. */
function tidy(s: unknown, max: number): string {
  const t = String(s ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "), head.lastIndexOf("।"), head.lastIndexOf("\n"));
  return (stop > max * 0.6 ? head.slice(0, stop + 1) : head.slice(0, Math.max(head.lastIndexOf(" "), Math.floor(max * 0.8)))).trimEnd();
}

export interface ReadMindOptions {
  /** The bot a name stands for, among those the mind was shown (door.ts namedBot); undefined for nobody's. */
  named(said: string | null | undefined): BotDef | undefined;
  /** The bot that answered last, by slug: a follow-up to it needs less certainty. */
  lastBy?: string;
  /** Whether a new bot may be made from here (Talk). */
  make?: boolean;
  /** A file came with the message: it is never only talk, whatever the mind said (somebody has to read the file). */
  files?: boolean;
}

/**
 * The mind's answer, as the door acts on it.
 *
 *   - a bot it names that is not on the list is nobody's (an invented slug routes nowhere), and so is one it is unsure of:
 *     0.5 for any bot, 0.3 for the one that answered last, as the picker held it (staying in the conversation is the safe guess);
 *   - the only piece of work, with nothing said beside it, is handed on as the MESSAGE ITSELF: nothing a model rewrote stands
 *     between the person's words and the bot. A piece beside talk, or one of several, is the mind's own wording of it;
 *   - nothing said and no work is nobody's: the front door's normal answer takes the message, as it takes anything unread.
 */
export function readMind(r: TalkMindReply, message: string, o: ReadMindOptions): Mind {
  const confidence = typeof r.confidence === "number" ? Math.round(r.confidence * 100) / 100 : 0.7;
  let say = tidy(r.say, SAY_MAX);
  // The picker's shape, or the mind's own with the work left out and a bot named: one piece, the message.
  const listed = Array.isArray(r.work) ? r.work : [];
  const raw = listed.length ? listed : r.bot !== undefined ? [{ bot: r.bot, ask: "", deep: r.deep }] : [];
  const whole = raw.length === 1 && !say;
  const work: MindWork[] = [];
  for (const w of raw) {
    if (work.length >= WORK_MOST) break;
    const ask = whole ? message : tidy(w.ask, ASK_MAX) || (raw.length === 1 ? message : "");
    if (!ask.trim()) continue;
    const steps = lines(w.plan, PLAN_STEPS, PLAN_STEP_CHARS), points = lines(w.done, DONE_POINTS, DONE_POINT_CHARS);
    const deep = { ...(w.deep === true ? { deep: true as const } : {}), ...(steps.length ? { plan: steps } : {}), ...(points.length ? { done: points } : {}) };
    if (o.make && w.bot === "make" && confidence >= 0.5) { work.push({ bot: null, make: true, ask, ...deep }); continue; }
    const chosen = o.named(w.bot);
    const enough = chosen && chosen.slug === o.lastBy ? 0.3 : 0.5;
    work.push({ bot: chosen && confidence >= enough ? chosen : null, ask, ...deep });
  }
  // A bot to make is made from the whole message, alone: its card is the answer.
  const make = work.find((w) => w.make);
  if (make) return { say: "", work: [{ bot: null, make: true, ask: message }], confidence };
  if (!work.length && (!say || o.files)) return { say: "", work: [{ bot: null, ask: message, ...(r.deep === true ? { deep: true as const } : {}) }], confidence };
  // Talk that only says the work is under way is not an answer to anything: the work's own answer is.
  if (work.length && say.length < 4) say = "";
  return { say, work, confidence };
}
