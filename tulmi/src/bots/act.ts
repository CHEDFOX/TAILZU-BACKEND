/**
 * THE FIRST STEP, NAMED BY THE MODEL THAT PICKS THE BOT (docs/talk-door.md section 6q).
 *
 * Talk used to read orders, routines, pictures, songs, computer jobs and calls off the words by rules, before any model was asked: quick,
 * and wrong for every sentence that only looked like one ("draw the curtains at 7", "my back hurts every morning"). The picker reads every
 * message in Talk anyway, in one cheap call. So the same answer now also says what to do first, when the message plainly asks for one thing:
 * the bot's own tool is run with it, and its card or its line is the answer. One small call decides and does, where a bot asked to use the
 * same tool is asked twice more. When the tool cannot do it, the bot takes it from there, knowing why.
 *
 *   actsBlock(can)                 what the picker is told it may name, only what can be done on this turn
 *   readAct(v, can)                what it named, checked; null is no first step
 *   ruleAct(words, can, o)         the old rules: ONLY when no model could be asked
 *   actLine(record line, act, words)   what to say over it, in their language, or null: the bot writes it
 *
 * NOTHING IS LOOSER HERE. The tool that runs is the one the bot would have called, with its own checks: a card is tapped, a routine is
 * saved, a job for the computer holds only their own words.
 */
import { computerTask } from "../computer/intent.js";
import { readMake } from "../botsBots/makeAsk.js";
import { isPictureAsk } from "../botsBots/pictureAsk.js";
import { joinAsk } from "../meet/ask.js";
import { readQuick } from "../book/quick.js";
import { minorDigits } from "../book/words.js";
import { readLessonAsk } from "../lingo/road.js";
import { langOf } from "../pipeline/lang.js";
import { readRoutine } from "../routines/words.js";
import { readOrderAsk } from "../sites/history/ask.js";
import { SLOTS } from "../sites/history/types.js";
import { hhmm } from "../calendar/words.js";

export type ActTool = "order_options" | "order_area" | "routine_draft" | "computer_task" | "make_picture" | "make_media" | "make_recipe" | "join_call" | "errand" | "plan_box" | "book_keep" | "book_find" | "lingo_lesson" | "lingo_say";
/** What this turn can do: a tool that is not on is never named to the picker. Words, for one on: what the picker has to know for it (their recipes' names). */
export type Can = Partial<Record<ActTool, boolean | string>>;
export interface Act {
  tool: ActTool;
  args: Record<string, unknown>;
  /** One line to go over it, in their own language, written before it was done. */
  say?: string;
  /** Read by the rules, with no model to ask: nothing here can ask one either. */
  rules?: true;
}

const HOW: Readonly<Record<ActTool, string>> = {
  order_options: `{"kind":"food"|"shopping","what"?:"the one dish or product, in English, or usual","site"?:"only one they named","veg"?:true,"avoid"?:"what they do not want; for something else, what was on the last card","best"?:true,"when"?:${SLOTS.join("|")},"open_now"?:true,"quote"?:"with when or open_now: their words for it, copied"} they want to eat or buy something, or answer or narrow the order just shown`,
  order_area: '{"area":"the place, as they said it"} X0 just asked which area the order should come to, and this is it',
  routine_draft: '{"every":"day"|"weekdays"|"week"|"month"|"hours","time"?:"HH:MM, 24 hour, only if said","times"?:["HH:MM", several a day],"days"?:[0-6, 0 is Sunday],"month_day"?:1-28,"hours"?:1-12,"minutes"?:15-59,"from"?:"HH:MM","to"?:"HH:MM" (with hours or minutes: only that part of the day),"task":"what X0 does each time, in their words","by"?:"slug of the bot whose job that is"} X0 is to do something for them again and again. Not a fact about their week, and not a reminder or an event to keep (plan\'s)',
  computer_task: '{"goal":"the job, in their own words","when":"now"|"later","blip"?:true when they want Blip himself on that screen: named, or to be shown, pointed at or told something there} something done now on their own computer or laptop, or looked up on it because only it can tell; or something done on their TV (on, off, sound, an app opened on it), which the computer works. Not a question about computers, or how to do something on one: that is answered here',
  make_picture: '{"words"?:"all of what it should show, when this message leans on one before"} a new picture, poster or logo, or a photo of theirs changed. It costs them money',
  make_media: '{"what":"video"|"song"|"animate"|"change"|"undo","shape"?:"vertical"|"wide"|"square","seconds"?:n,"original"?:true with undo: back to the very first,"words"?:"all of it, when they answer a question about it or lean on what was said before"} a video or a song made, the picture in this talk brought to life, or the thing just made here changed. It costs them money',
  make_recipe: '{"name":"the recipe\'s name, as listed","change"?:"all that is different this time, in their words"} a recipe of theirs made again: something they made before and kept. It costs them money',
  join_call: '{"url"?:"the link they gave"} X0 goes into a call that is on now, to take its notes',
  plan_box: '{} to keep: something they wait on somebody for, a bill or fee and when it is due, or a notice they pasted; or to be told what one day holds',
  book_keep: '{"kind":"money","way":"lent"|"borrowed"|"got_back"|"paid_back"|"settled","person":"their name","amount"?:n,"currency"?:"ISO, only if said","what"?:"for what"} money between them and a person they name, told as a fact. Not something they bought',
  book_find: '{"kind":"money","person"?:"name","side"?:"to_me"|"i_owe"} who owes whom, asked',
  lingo_lesson: '{"language"?:"in English","speaks"?:"what to teach it in, only if said"} to learn or practise a language, or go on with theirs',
  lingo_say: '{"language":"in English","words":"what is to be said"} how to say something in another language. Not a text of theirs to translate',
  errand: '{} several different things to do, one leading to another; or a thing made and put into something else, like a 3D model, picture or song into a page, a site or an app; or one to do in the background and report back on; or to try again what such a job just could not do',
};

/** With several computers: the field that says which. Their names follow it. */
export const WHICH_COMPUTER = '"computer"?: which of theirs, only when this talk says; X0 asks otherwise.';

/** What the picker is told beside the bots, or nothing when this turn can do none of it. */
export function actsBlock(can: Can): string[] {
  const on = (Object.keys(HOW) as ActTool[]).filter((t) => can[t]);
  if (!on.length) return [];
  return [
    `Also act: the first step, only when they ask for that one thing to be done and nothing about it is missing. Never for a question about it, a thing only mentioned, or a no. "act":{"tool":"name", its fields, "say":"one short line over it, in their language, promising nothing"}\n`
      + on.map((t) => `- ${t} ${HOW[t]}${typeof can[t] === "string" ? `. ${can[t]}` : ""}`).join("\n"),
  ];
}

/** How sure the picker must be: what costs them money or acts outside this talk wants more than a card does. Less sure, the bot decides. */
const SURE: Readonly<Partial<Record<ActTool, number>>> = { make_picture: 0.75, make_media: 0.75, make_recipe: 0.75, computer_task: 0.7, join_call: 0.7, errand: 0.6 };

export function readAct(v: unknown, can: Can, sure: number): Act | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const { tool, say, ...args } = v as Record<string, unknown>;
  const name = (Object.keys(HOW) as ActTool[]).find((t) => t === tool);
  if (!name || !can[name] || sure < (SURE[name] ?? 0.5)) return null;
  const said = typeof say === "string" ? say.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return { tool: name, args, ...(said ? { say: said } : {}) };
}

/** Who does it, when the bot picked has no such tool: these are Talk's own, but making things is Kutt's, the box Nudj's, and a language Babbl's. */
export const actBot = (tool: ActTool): "talk" | "cinema" | "plan" | "lingo" =>
  (tool.startsWith("make_") ? "cinema" : tool === "plan_box" ? "plan" : tool.startsWith("lingo_") ? "lingo" : "talk");
/** The tools only one bot has: with that bot gone for the day there is nobody to do them. */
export const OWNED: ReadonlySet<ActTool> = new Set<ActTool>(["plan_box", "lingo_lesson", "lingo_say"]);

/** The start of what they said, ending at a whole word: their own words for when, as the tools want them shown. */
const startOf = (words: string): string => (words.length <= 80 ? words : words.slice(0, 80).replace(/\s+\S*$/, ""));

/**
 * NO MODEL CAN BE ASKED (down, late, or out of allowance): what the words say by the old rules, so an order card and a routine still open.
 * Nothing that needs a model to be done is started: a change to a picture, a job of several parts.
 */
export function ruleAct(words: string, can: Can, o: { now: number; tz: number; before?: string; photos?: number; earlier?: boolean; asked?: boolean }): Act | null {
  const act = (tool: ActTool, args: Record<string, unknown>): Act | null => (can[tool] ? { tool, args, rules: true } : null);
  const goal = can.computer_task ? computerTask(words, o.before) : null;
  if (goal) return act("computer_task", { goal, when: "now", ...(/\bblip\b/i.test(words) ? { blip: true } : {}) });
  const call = can.join_call ? joinAsk(words, { asked: o.asked === true }) : null;
  if (call) return act("join_call", call);
  const again = can.routine_draft ? readRoutine(words, o.now, o.tz) : null;
  if (again) {
    const s = again.schedule;
    return act("routine_draft", {
      every: s.every, ...(again.timeSaid ? { time: hhmm(s.minute) } : {}), ...(s.hours ? { hours: s.hours } : {}), ...(s.days ? { days: s.days } : {}), ...(s.monthDay ? { month_day: s.monthDay } : {}), task: again.task,
    });
  }
  const make = can.make_media ? readMake(words) : null;
  if (make && (make.do === "film" || make.do === "song")) {
    const shape = make.do === "film" ? { "9:16": "vertical", "16:9": "wide", "1:1": "square" }[make.aspect ?? ""] : undefined;
    return act("make_media", { what: make.do === "film" ? "video" : "song", ...(shape ? { shape } : {}), ...(make.seconds ? { seconds: make.seconds } : {}) });
  }
  if (can.make_picture && isPictureAsk(words, { photos: o.photos ?? 0, earlier: o.earlier === true })) return act("make_picture", {});
  const money = can.book_keep || can.book_find ? readQuick(words) : null;
  if (money?.t === "keep") {
    const a = money.amount;
    return act("book_keep", { kind: "money", person: money.person, way: money.way, ...(money.what ? { what: money.what } : {}), ...(a ? { amount: a.minor / 10 ** minorDigits(a.currency), currency: a.currency } : {}) });
  }
  if (money) return act("book_find", { kind: "money", ...(money.person ? { person: money.person } : {}), ...(money.ask === "owed_to_me" ? { side: "to_me" } : money.ask === "i_owe" ? { side: "i_owe" } : {}) });
  const lesson = can.lingo_lesson ? readLessonAsk(words) : null;
  if (lesson) return act("lingo_lesson", "target" in lesson ? { language: lesson.target, ...(lesson.from ? { speaks: lesson.from } : {}) } : {});
  const order = can.order_options ? readOrderAsk(words) : null;
  if (order) {
    const what = order.usual ? "usual" : order.last ? "last order" : order.want.join(" ");
    return act("order_options", { kind: order.kind ?? "food", ...(what ? { what } : {}), ...(order.site ? { site: order.site } : {}), ...(order.slot ? { when: order.slot, quote: startOf(words) } : {}) });
  }
  return null;
}

/** What a tool leaves to be said when no bot says it. `state`: it tells them something only the tool knows ("your computer's off"). */
export interface ToolLine { text: string; state?: boolean }

/**
 * THE LINE OVER IT, OR NULL WHEN THE BOT SHOULD WRITE IT. The tools' own lines are in English: said to somebody who wrote in English they
 * are the answer. Anyone else gets the line the picker wrote in their language, unless the tool has something to tell them that the
 * picker could not know. With no model to ask, the tool's own line is better than none.
 */
export function actLine(line: ToolLine | undefined, act: Act, words: string): string | null {
  if (!line?.text) return null;
  if (act.rules) return line.text;
  const lang = langOf(words);
  if (lang === "en" || (lang === "und-Latn" && !act.say)) return line.text;
  return act.say && !line.state ? act.say : null;
}
