/**
 * WHAT TALK CAN OPEN, IN THE HANDS OF THE BOT THAT IS ANSWERING (docs/talk-door.md section 6p).
 *
 *   order_options    the order card: their usual, a dish, a product, the best of something, what is open now (sites/history/orderTool.ts)
 *   order_area       the area X0 asked for, kept, and the look at the site carried on
 *   computer_task    a job handed to their own computer (src/computer), as "open Spotify on my laptop" is; with several, the one it is for
 *   routine_draft    a card to save something done again on a schedule (src/routines), as "every Friday at 5, sum up my week" is
 *   join_call        X0 goes into a call that is on now, to take its notes (src/meet)
 *   plan_box         Nudj's one box: something waited for, a bill, a pasted notice, a day (botsBots/planTalk.ts)
 *   errand           a job of several parts, done in the background and told about once (src/errands)
 *
 * WHAT WAS MEANT IS THE MODEL'S TO SAY. Talk read these off the words by rules once, before any model was asked: quick, and wrong for
 * every sentence that only looked like one. Now the model that picks the bot names the first of them with its fields (act.ts), or the bot
 * calls it itself: the same service, the same card, the same limits. Pictures, videos and the book are tools too (tools.ts), and a new
 * bot is the picker's to start (door.ts).
 *
 * ONLY WHERE IT CAN BE DRAWN. Offered on a turn of Talk's own thread, and nowhere else: never through a key, never in a job working by
 * itself (the schedule's card is also drawn by Ask). The order card goes to whichever bot answers there; the rest are Talk's own bot's.
 *
 * NOTHING HERE IS A YES. An order card is tapped, a routine is saved. A job starts on the computer at once, since they asked for it; what
 * it would pay, send or delete beyond their own words is still asked about on that screen (agent/risk.ts).
 * And a job for the computer may hold only words the person was shown or said (theirWords), and an address or a number only if they
 * said it: what a page or a mail wrote is never sent.
 */
import type { ToolDef } from "../code/brain/types.js";
import type { ComputersAbout } from "../computer/index.js";
import { ORDER_OPTIONS_TOOL, runOrderOptions, turnedDownIn, type OrderPlanner } from "../sites/history/orderTool.js";
import { meetingOf } from "../meet/words.js";
import { orderDid } from "../sites/history/token.js";
import { routineOf, type ReadRoutine } from "../routines/words.js";
import type { ToolLine } from "./act.js";
import { goLink } from "./cards.js";
import type { BotSites } from "./ports.js";
import type { BotAnswer } from "./types.js";

export interface TalkCards {
  /** The planner behind the order card, while sites are on. */
  orders?: OrderPlanner | null;
  /** Routines, for Talk's own bot. */
  routines?: { draftOf(userId: string, read: ReadRoutine, tz: number, bot?: string): Promise<{ task: string; when: string; token: string }> } | null;
  /** Their computer, for Talk's own bot, when one is linked and the message was not sent from it. */
  computer?: {
    /** `on`: which of theirs, by a name in `about`. `which`: several could be meant, and it waits until they pick one of these. */
    create(userId: string, goal: string, source: "phone", blip?: boolean, on?: string): Promise<{ online: boolean; where?: string } | { task: { id: string }; which: ReadonlyArray<{ name: string }> } | { full: true }>;
    /** Their computers, when there are several to tell apart. */
    about?: ComputersAbout | null;
  } | null;
  /** Going into a call that is on now, for Talk's own bot: by its link, else the one on their calendar. `which`: neither could say. */
  join?: ((userId: string, url?: string) => Promise<{ id: string } | { which: true } | { refused: string }>) | null;
  /** Taking on a job of several parts, for Talk's own bot: its id, or null when it is not one. */
  errand?: ((userId: string) => Promise<{ id: string; line: string } | null>) | null;
  /** Nudj's one box (botsBots/planTalk.ts), for Nudj. */
  plan?: { answer(userId: string, words: string, tz: number): Promise<{ text: string; opens: Array<{ label: string; url: string }> } | null> } | null;
  /** A look at a site that waits for their area (sites/research), when that is what X0 asked last. */
  area?: string;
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
  /** A job taken on (src/errands): begun once the turn that says so is kept. */
  errand?: string;
  /** A job for their computer that waits to hear which one: its id. */
  computer?: string;
  /** What stands over the last thing opened when no bot says anything (act.ts actLine). */
  line?: ToolLine;
}
/** The record these write on: Talk's own, and the buttons every answer has. */
type TurnRecord = TalkRecord & { opens: Array<{ label: string; url: string }> };

interface Tool { def: ToolDef; run(a: Record<string, unknown>): Promise<{ content: string; ok: boolean }> }

/** How many times one answer may look for a card. */
const LOOKS_MOST = 3;

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const COMPUTER_TASK_TOOL: ToolDef = {
  name: "computer_task",
  description:
    "Hand a job to their own computer, when they want something done there now (open, play, find, send, close, shut down), or want to know "
    + "what only that computer can tell (is a file on it, what is open). Their TV is worked from it too (on, off, sound, open an app on it). It starts there at once and its answer is written here. A question about "
    + "computers, or how to do something on one, is answered here and never handed over. Not for something to do here or on their phone. "
    + "goal: the whole job in one line, in their own words and language.",
  parameters: {
    type: "object", additionalProperties: false, required: ["goal", "when"],
    properties: {
      goal: { type: "string", minLength: 3, maxLength: 300, description: "What to do there, in their own words." },
      when: { type: "string", enum: ["now", "later"], description: "now, or when the computer is next on: now. At a set time, after something, or again and again: later." },
      blip: { type: "boolean", description: "true when they want Blip himself on that screen: they ask for him by name, or to be shown, pointed at or told something there. Otherwise leave it out: it is done quietly and the answer comes here." },
    },
  },
};

/** With several computers, which one is a field of its own, and its values are their names. */
function computerTool(about: ComputersAbout | null | undefined): ToolDef {
  if (!about) return COMPUTER_TASK_TOOL;
  const p = COMPUTER_TASK_TOOL.parameters as { properties: Record<string, unknown> };
  return {
    ...COMPUTER_TASK_TOOL,
    parameters: { ...p, properties: { ...p.properties, computer: { type: "string", enum: about.names, description: `Which of theirs, only when this talk says; X0 asks otherwise. ${about.note}` } } },
  };
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** "Home PC, Office PC or Mac". */
const anyOf = (names: readonly string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names.join(""));

export const ROUTINE_DRAFT_TOOL: ToolDef = {
  name: "routine_draft",
  description:
    "Get a card ready, under your answer, to save something X0 does for them on a schedule. Only when it is known how often and what. "
    + "Nothing runs until they save it.",
  parameters: {
    type: "object", additionalProperties: false, required: ["every", "task"],
    properties: {
      every: { type: "string", enum: ["day", "weekdays", "week", "month", "hours"] },
      time: { type: "string", description: "HH:MM, 24 hour, on their clock. Leave out when they said none." },
      days: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "For week, or for hours on some days only: 0 is Sunday. A weekend is [0,6]." },
      month_day: { type: "integer", minimum: 1, maximum: 28, description: "For month." },
      times: { type: "array", items: { type: "string" }, maxItems: 8, description: "HH:MM each, instead of time, when it is several times a day." },
      hours: { type: "integer", minimum: 1, maximum: 12, description: "For hours: how many hours apart." },
      minutes: { type: "integer", minimum: 15, maximum: 59, description: "For hours, instead of hours: how many minutes apart." },
      from: { type: "string", description: "For hours: HH:MM it starts each day, when they said a part of the day." },
      to: { type: "string", description: "For hours: HH:MM it stops each day." },
      task: { type: "string", minLength: 3, maxLength: 300, description: "What to do each time, in their own words, without the schedule." },
      by: { type: "string", maxLength: 60, description: "The slug of the bot whose job it is, when you know it." },
    },
  },
};

export const ORDER_AREA_TOOL: ToolDef = {
  name: "order_area",
  description: "X0 asked which area an order should come to. When they have said it, give it here: it is kept for their later orders too, and the look at the site goes on. Never for anything that is not a place.",
  parameters: {
    type: "object", additionalProperties: false, required: ["area"],
    properties: { area: { type: "string", minLength: 3, maxLength: 80, description: "The area and city as they said it." } },
  },
};

export const JOIN_CALL_TOOL: ToolDef = {
  name: "join_call",
  description: "Go into a video call that is on NOW, to take its notes. Only when they ask you to; never for one later, one they only mention, or one they ask whether to join.",
  parameters: {
    type: "object", additionalProperties: false,
    properties: { url: { type: "string", maxLength: 600, description: "The call's link, exactly as they gave it. Leave out when they gave none: the call on their calendar now is meant." } },
  },
};

export const PLAN_BOX_TOOL: ToolDef = {
  name: "plan_box",
  description: "Keep what they just said on their plan, as its own box does: something they wait on somebody for, a bill or a fee and when it is due, or a notice they pasted with dates in it. Also what one day holds, when that is the whole question. It reads their own message. Not for an ordinary event or to-do.",
  parameters: { type: "object", additionalProperties: false, properties: {} },
};

export const ERRAND_TOOL: ToolDef = {
  name: "errand",
  description: "Take on what they asked as a job done in the background, and tell them once when it is done. For several different things to do, one leading to another, for a thing to be made and put into something else (a 3D model or a picture into a page, a site or an app), or when they ask to be told once it is done. Not for a question or one thing you can do now.",
  parameters: { type: "object", additionalProperties: false, properties: {} },
};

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

export function talkTools(userId: string, c: TalkCards, record: TurnRecord, sites: BotSites | null): Tool[] {
  const out: Tool[] = [];
  const { orders, routines, computer, join, errand } = c;

  let looks = 0;
  if (orders) out.push({
    def: ORDER_OPTIONS_TOOL,
    async run(a) {
      // Each look may read the web for something new to them, so an answer gets a few and not one for every dish it can think of.
      if ((looks += 1) > LOOKS_MOST) return { content: `${LOOKS_MOST} looks an answer. ${record.order ? "The last card you opened is under your answer: go with that." : "There is no card: help another way."}`, ok: false };
      const had = !!record.order;
      const r = await runOrderOptions(orders, userId, a, { tz: c.tz, now: c.now, phone: c.phone, sites, own: c.own, before: turnedDownIn(c.words) });
      // The last one asked for is the one shown: a second look with "veg" is a better answer, not a second card. The bot is told so, or it
      // speaks of two over one.
      if (r.ok && r.did) { record.order = { did: r.did, line: r.line ?? "Here's what I'd pick." }; record.line = { text: record.order.line }; }
      const note = !had ? "" : r.ok ? "This card takes the place of the one before it: only this one is shown. " : "The card before this one is still under your answer. Nothing came of this look: ";
      return { content: `${note}${r.content}`, ok: r.ok };
    },
  });

  const area = c.area;
  if (orders?.answer && area) out.push({
    def: ORDER_AREA_TOOL,
    async run(a) {
      const said = line(a.area, 80);
      const got = said ? await orders.answer!(userId, area, said).catch(() => null) : null;
      if (!got) return { content: "That could not be kept as an area. Ask them for the area and the city, in one line.", ok: false };
      record.order = { did: orderDid({ options: [], research: got.research }), line: got.line };
      record.line = { text: got.line };
      return { content: `Kept. The look at the site goes on, and its card fills in under your answer. Say only this, in their language: "${got.line}"`, ok: true };
    },
  });

  if (computer) {
    let handed = false;
    out.push({
      def: computerTool(computer.about),
      async run(a) {
        const goal = line(a.goal, 300);
        if (goal.length < 3) return { content: "computer_task needs the job in one line.", ok: false };
        if (handed) return { content: "One job an answer: the first was handed over.", ok: false };
        // The computer's jobs start now, or when it is next on, and the wrong hour is worse than not at all.
        if (a.when !== "now") return { content: "Their computer does a job now, or as soon as it is on, never at a set time. Nothing was sent. Say that in a line.", ok: false };
        if (!theirWords(goal, c.words, c.own)) return { content: "Nothing was sent: a job may hold only what they said themselves. Say it in their words, or ask them for what is missing.", ok: false };
        const blip = a.blip === true;
        const made = await computer.create(userId, goal, "phone", blip, line(a.computer, 80));
        if ("full" in made) return { content: "Nothing was sent: their computer already has twenty jobs waiting from them. Tell them it has to catch up first.", ok: false };
        handed = true;
        if ("which" in made) {
          const names = anyOf(made.which.map((x) => x.name));
          record.computer = made.task.id;
          record.line = { state: true, text: `Which computer should do it: ${names}?` };
          return { ok: true, content: `Nothing has started: X0 has to know which computer. Ask only that, in one short line: ${names}. A button for each is under your answer.` };
        }
        const there = made.where ?? "your computer";
        record.line = {
          state: true,
          text: made.online ? (blip ? `On it. Blip's on ${there} for “${goal}” now.` : `On it. Starting “${goal}” on ${there} now.`)
            : `${sentence(there)}'s off. The moment it's on I'll ask you there, then I'll do “${goal}”. I'll tell you here when it's done.`,
        };
        return {
          ok: true,
          content: made.online
            ? `Handed over: ${made.where ?? "their computer"} is on, and "${goal}" starts there now${blip ? ", with Blip out on that screen for it" : ""}. It is NOT done yet: say it is starting, in one short line. What comes of it is written here by itself.`
            : `Kept for ${made.where ?? "their computer"}, which is off: it asks them there about "${goal}" the next time it is on. It is NOT done: say so.`,
        };
      },
    });
  }

  if (routines) out.push({
    def: ROUTINE_DRAFT_TOOL,
    async run(a) {
      const read = routineOf(a, c.now, c.tz);
      if (!read) return { content: "No card yet: it needs `every` (with `days` for week, `month_day` for month, `hours` or `minutes` for hours) and `task`. Fix it and call again, or ask them for the one that is missing.", ok: false };
      const d = await routines.draftOf(userId, read, c.tz, line(a.by, 60) || undefined);
      record.routine = { token: d.token, line: `${d.when}: ${d.task}. Save it as a routine?` };
      record.line = { text: record.routine.line };
      return { content: `A card to save it is under your answer: ${d.when}: ${d.task}. NOTHING is set up until they save it. Say what it will do and when, in one line, and that saving the card starts it.`, ok: true };
    },
  });

  const plan = c.plan;
  if (plan) out.push({
    def: PLAN_BOX_TOOL,
    async run() {
      const r = await plan.answer(userId, c.own[0] ?? "", c.tz).catch(() => null);
      if (!r) return { content: "The box could not make that out and nothing was kept. Do it with your other tools, or ask them what is missing.", ok: false };
      record.opens.push(...r.opens);
      record.line = { text: r.text, state: true };
      return { content: `Done, and its buttons are under your answer. Say this, in their language: ${r.text}`, ok: true };
    },
  });

  if (join) out.push({
    def: JOIN_CALL_TOOL,
    async run(a) {
      // A link only they gave: one a page or a mail wrote is never gone into. The one in what they just said is the one they mean.
      const asked = meetingOf(line(a.url, 600))?.url, mine = c.own.map((w) => meetingOf(w)?.url), url = mine[0] ?? asked;
      if ((line(a.url, 600) && !asked && !mine[0]) || (url && !mine.includes(url))) return { content: "Nothing was joined: use only a link they gave themselves, exactly as they wrote it, or leave it out.", ok: false };
      const r = await join(userId, url);
      if ("which" in r) { record.line = { text: "Which meeting? Send me its link and I'll go in.", state: true }; return { content: "Nothing was joined: no call is on their calendar now. Ask them for its link, in one line.", ok: true }; }
      if ("refused" in r) { record.line = { text: r.refused, state: true }; return { content: `Nothing was joined. Tell them this, in their language: "${r.refused}"`, ok: true }; }
      record.opens.push(goLink("meeting", "Open this meeting", { ref: r.id, line: "Leave it, or read the notes so far" }));
      record.line = { text: "I'm going in now. If the call has a waiting room, let me in. The notes are written up when it ends.", state: true };
      return { content: "X0 is going into the call now. Say so, that a waiting room has to let it in, and that the notes are written up when it ends.", ok: true };
    },
  });

  if (errand) out.push({
    def: ERRAND_TOOL,
    async run() {
      if (record.errand) return { content: "It is taken on already.", ok: false };
      const job = await errand(userId);
      if (!job) return { content: "This is not a job for the background: do what you can of it here.", ok: false };
      record.errand = job.id;
      record.line = { text: job.line };
      return { content: `Taken on: it is done in the background and they are told once, here. NOTHING of it is done yet. Say only this, in their language: "${job.line}"`, ok: true };
    },
  });
  return out;
}
