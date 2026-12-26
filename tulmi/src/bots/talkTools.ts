/**
 * WHAT TALK CAN OPEN, IN THE HANDS OF THE BOT THAT IS ANSWERING (docs/talk-door.md section 6p).
 *
 *   order_options    the order card: their usual, a dish, a product, the best of something, what is open now (sites/history/orderTool.ts)
 *   computer_task    a job handed to their own computer (src/computer), as "open Spotify on my laptop" is
 *   routine_draft    a card to save something done again on a schedule (src/routines), as "every Friday at 5, sum up my week" is
 *
 * Talk opens each of these from the person's own words, by rules, before any model is asked: quick and free, and blind to every other
 * way of saying it. The bot that then answered knew the feature was there and could only describe it, down to the words to type. So
 * whatever Talk can open, the answering bot can open too: the same service, the same card, the same limits. Pictures and the book were
 * already tools (tools.ts), and a new bot is the picker's to start (door.ts).
 *
 * ONLY WHERE IT CAN BE DRAWN. Offered on a turn of Talk's own thread, and nowhere else: never through a key, never in a job working by
 * itself. The order card goes to whichever bot answers there; the computer and the schedule are Talk's own bot's.
 *
 * NOTHING HERE IS A YES. An order card is tapped, a routine is saved, a job is stopped on the computer's own card or asked about there.
 * And a job for the computer may hold only words the person was shown or said (theirWords), and an address or a number only if they
 * said it: what a page or a mail wrote is never sent.
 */
import type { ToolDef } from "../code/brain/types.js";
import { ORDER_OPTIONS_TOOL, runOrderOptions, type OrderPlanner } from "../sites/history/orderTool.js";
import type { BotSites } from "./ports.js";
import type { BotAnswer } from "./types.js";

export interface TalkCards {
  /** The planner behind the order card, while sites are on. */
  orders?: OrderPlanner | null;
  /** Routines, for Talk's own bot. */
  routines?: { draft(userId: string, message: string, tz: number): Promise<{ task: string; when: string; token: string } | null> } | null;
  /** Their computer, for Talk's own bot, when one is linked and the message was not sent from it. */
  computer?: { create(userId: string, goal: string, source: "phone"): Promise<{ online: boolean } | { full: true }> } | null;
  /** The message came from a phone. */
  phone: boolean;
  tz: number;
  now: number;
  /** What was said to and by them just before, and now: the only words a job for their computer may be made of. */
  words: readonly string[];
  /** Of those, the person's own. */
  own: readonly string[];
}

/** What was put under the answer, and the line said over it when the bot says none. */
export interface TalkRecord {
  order?: { did: NonNullable<BotAnswer["order"]>; line: string };
  routine?: { token: string; line: string };
}

interface Tool { def: ToolDef; run(a: Record<string, unknown>): Promise<{ content: string; ok: boolean }> }

/** How many times one answer may look for a card. */
const LOOKS_MOST = 3;

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const COMPUTER_TASK_TOOL: ToolDef = {
  name: "computer_task",
  description:
    "Hand a job to their own computer, when they want something done there now (open, play, find, send, close, shut down). It is shown "
    + "on the computer first, where they can stop it. Not for something to do here or on their phone, and never for a later time. "
    + "goal: the whole job in one line, in their own words and language.",
  parameters: {
    type: "object", additionalProperties: false, required: ["goal"],
    properties: { goal: { type: "string", minLength: 3, maxLength: 300, description: "What to do there, in their own words." } },
  },
};

export const ROUTINE_DRAFT_TOOL: ToolDef = {
  name: "routine_draft",
  description:
    "Get a card ready to save something X0 does for them again and again on a schedule, under your answer. Only when they want it done "
    + "regularly and it is known how often and what. Nothing runs until they save the card. "
    + "say: one line with how often, the time, and then what to do (\"every weekday at 8 am, tell me the weather\").",
  parameters: {
    type: "object", additionalProperties: false, required: ["say"],
    properties: { say: { type: "string", minLength: 6, maxLength: 400 } },
  },
};

/** For later, or again and again: the computer's jobs start now, or when it is next on, and the wrong hour is worse than not at all. */
const FOR_LATER = /\b(?:tonight|tomorrow|later|every|daily|nightly|weekly|hourly|when|once|after|until|till|baje|roz|rozana)\b|\b(?:at|by|around|before)\s+(?:\d|noon|midnight|night)|\bkal\b(?!\s+(?:ki|ka|ke))|रोज़|रोज|बजे|हर\s/iu;
/**
 * What a job is told in, whoever words it: these say nothing about WHAT is opened or found. A word that shuts, sends, deletes or changes
 * something is not one of them: with it here, "shut down the computer" held no word that had to be theirs, and a page could ask for it.
 */
const JOB_WORDS = new Set(("open launch start play find search look show get take turn switch set put volume brightness "
  + "down computer laptop desktop mac macbook windows machine system their them they this that these those with from into onto over then and the for its it on in to of my me").split(" "));

/** A web address, a mail address, a path or a long number: where something would go. An answer that quoted a mail may hold somebody else's. */
const WHERE = /\S+@\S+|[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+\S*|\S*\/\S+|\d[\d\s-]{2,}\d/gu;

/**
 * Whether every word that matters in `goal` was said by the person or shown to them (`said`), and every address and number in it was
 * said by them (`own`). A word matches however it ends ("reports", "report"). A goal with no such word names nothing to do.
 */
export function theirWords(goal: string, said: readonly string[], own: readonly string[] = said): boolean {
  const theirs = own.join(" ").toLowerCase();
  if ((goal.toLowerCase().match(WHERE) ?? []).some((w) => !theirs.includes(w.replace(/[.,;:!?)]+$/, "")))) return false;
  const split = (s: string): string[] => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const known = said.flatMap(split);
  const same = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
  const matters = split(goal).filter((w) => w.length >= 3 && !JOB_WORDS.has(w));
  return matters.length > 0 && matters.every((w) => known.some((k) => same(w, k)));
}

export function talkTools(userId: string, c: TalkCards, record: TalkRecord, sites: BotSites | null): Tool[] {
  const out: Tool[] = [];
  const { orders, routines, computer } = c;

  let looks = 0;
  if (orders) out.push({
    def: ORDER_OPTIONS_TOOL,
    async run(a) {
      // Each look may read the web for something new to them, so an answer gets a few and not one for every dish it can think of.
      if ((looks += 1) > LOOKS_MOST) return { content: `${LOOKS_MOST} looks an answer. ${record.order ? "The last card you opened is under your answer: go with that." : "There is no card: help another way."}`, ok: false };
      const had = !!record.order;
      const r = await runOrderOptions(orders, userId, a, { tz: c.tz, now: c.now, phone: c.phone, sites, own: c.own });
      // The last one asked for is the one shown: a second look with "veg" is a better answer, not a second card. The bot is told so, or it
      // speaks of two over one.
      if (r.ok && r.did) record.order = { did: r.did, line: r.line ?? "Here's what I'd pick." };
      const note = !had ? "" : r.ok ? "This card takes the place of the one before it: only this one is shown. " : "The card before this one is still under your answer. Nothing came of this look: ";
      return { content: `${note}${r.content}`, ok: r.ok };
    },
  });

  if (computer) {
    let handed = false;
    out.push({
      def: COMPUTER_TASK_TOOL,
      async run(a) {
        const goal = line(a.goal, 300);
        if (goal.length < 3) return { content: "computer_task needs the job in one line.", ok: false };
        if (handed) return { content: "One job an answer: the first was handed over.", ok: false };
        if (FOR_LATER.test(goal) || FOR_LATER.test(c.words[0] ?? "")) return { content: "Their computer does a job now, or as soon as it is on, never at a set time. Nothing was sent. Say that in a line.", ok: false };
        if (!theirWords(goal, c.words, c.own)) return { content: "Nothing was sent: a job may hold only what they said themselves. Say it in their words, or ask them for what is missing.", ok: false };
        const made = await computer.create(userId, goal, "phone");
        if ("full" in made) return { content: "Nothing was sent: their computer already has twenty jobs waiting from them. Tell them it has to catch up first.", ok: false };
        handed = true;
        return {
          ok: true,
          content: made.online
            ? `Handed over: their computer is on, and "${goal}" starts there in a few seconds unless they stop it on its screen. It is NOT done yet: say it is starting, and that they will be told here how it went.`
            : `Kept for their computer, which is off: it asks them there about "${goal}" the next time it is on. It is NOT done: say so.`,
        };
      },
    });
  }

  if (routines) out.push({
    def: ROUTINE_DRAFT_TOOL,
    async run(a) {
      const say = line(a.say, 400);
      const d = say ? await routines.draft(userId, say, c.tz) : null;
      if (!d) return { content: "No card yet: `say` has to start with how often and at what time (\"every weekday at 8 am\") and then what to do. Fix it and call again, or ask them for the one that is missing.", ok: false };
      record.routine = { token: d.token, line: `${d.when}: ${d.task}. Save it as a routine?` };
      return { content: `A card to save it is under your answer: ${d.when}: ${d.task}. NOTHING is set up until they save it. Say what it will do and when, in one line, and that saving the card starts it.`, ok: true };
    },
  });
  return out;
}
