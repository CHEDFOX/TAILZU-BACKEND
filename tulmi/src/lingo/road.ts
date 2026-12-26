/**
 * BABBL IN XOBE: ITS OWN FLOW, REACHED FROM THE ONE CHAT (docs/lingo.md section 8c).
 *
 *   lessonFor(store, userId, o) -> { card, line }     the way into a lesson: the course they are on, a new one, or the picker
 *   lingoRoad(d).answer(userId, words)                "teach me Spanish", "my next lesson", "how do you say thank you in Tamil"
 *
 * Babbl teaches on its own screens: what a language is for, the first unit, a set at a time, marked on the server. In Xobe it could
 * only talk, so "teach me Spanish" got a paragraph about Spanish and no lesson. Now the answer holds the way in, as a card
 * (bots/cards.ts), and the card opens the very screen the flow begins on: a language not started goes through its one question and
 * its first unit exactly as it does from the picker, so nothing of the flow is written twice.
 *
 * TWO ASKS ARE ANSWERED WITHOUT CHOOSING A BOT, because the whole of the message is one of them: a lesson (no model at all) and "how
 * do you say X in Y" (Babbl's own one small call, the card, and the word into their course). Anything else goes to Xobe, which picks
 * Babbl for it as ever, and Babbl's chat has the same card as a tool (tool.ts).
 */
import { cardLink, type LearnCard, type LessonCard, type PickCard, type SaidCard } from "../bots/cards.js";
import type { ModelCtx } from "../code/work/model.js";
import { askLingo, ASK_MAX, type Said } from "./ask.js";
import { FIRST_UNIT, placeOf, unitOf } from "./course.js";
import { languageNamed, languageOf, taughtIn } from "./languages.js";
import { progress } from "./session.js";
import { keyOf, type LingoStore } from "./store.js";
import type { Learner } from "./types.js";
import { whereOf } from "../sites/whereabouts.js";

export interface LessonAsk {
  /** The language they named, when they named one. */
  target?: string;
  /** The language they said to teach it in. */
  from?: string;
  /** What it might be taught in, going by how they wrote: offered first, never decided. */
  likely?: string;
}

export interface Lesson { card: LessonCard | LearnCard | PickCard; line: string; link: { label: string; url: string } }

const enOf = (tag: string): string => (languageOf(tag)?.en ?? tag).replace(/\s*\(.*\)$/, "");

/** The way into a lesson, for what they asked and what they have. Reads only: a course begins on its own screen, by their own tap. */
export async function lessonFor(store: LingoStore, userId: string, ask: LessonAsk, now: number): Promise<Lesson> {
  const courses = await store.courses(userId).catch(() => [] as Learner[]);
  const course = ask.target ? courses.find((c) => c.target === ask.target) : courses[0];
  if (course) {
    const name = languageOf(course.target)?.name ?? course.target;
    const p = progress(await store.items(userId, course.target).catch(() => []), now);
    const unit = unitOf(course.unit || FIRST_UNIT);
    const from = languageOf(course.from)?.name ?? course.from;
    const to = ask.from && ask.from !== course.from && ask.from !== course.target ? languageOf(ask.from) : null;
    const card: LessonCard = {
      k: "lesson", target: course.target, name, due: p.due, words: p.items, from: course.from, fromName: from,
      ...(to ? { to: { tag: to.tag, name: to.name } } : {}), ...(unit ? { ...placeOf(unit.key), goal: unit.goal } : {}),
    };
    const ready = p.due
      ? `Your ${enOf(course.target)} is ready: ${p.due} word${p.due === 1 ? " is" : "s are"} due.`
      : `Your next ${enOf(course.target)} lesson is ready.`;
    const line = to ? `${ready} It's taught in ${enOf(course.from)}: change it to ${enOf(to.tag)}?` : `${ready} Continue in ${enOf(course.from)}, or change it?`;
    return { card, line, link: cardLink(card, `${name} lesson`) };
  }
  const target = ask.target ? languageOf(ask.target) : null;
  if (!target) {
    const card: PickCard = { k: "pick" };
    return { card, line: "Which language? Pick one and your first lesson opens.", link: cardLink(card, "Pick a language") };
  }
  // WHAT IT IS TAUGHT IN IS ASKED EVERY TIME: every meaning is written in it, so it is never decided for them. What they said is taken as
  // the answer; the rest only orders what is offered.
  const from = ask.from && ask.from !== target.tag ? languageOf(ask.from) : null;
  const card: LearnCard = {
    k: "learn", target: target.tag, name: target.name,
    ...(from ? { from: from.tag, fromName: from.name }
      : { in: taughtIn([ask.likely, ...courses.map((c) => c.from), whereOf(userId).locale], [target.tag], 3).map((l) => ({ tag: l.tag, name: l.name })) }),
  };
  const line = from ? `Let's start ${enOf(target.tag)}, taught in ${enOf(from.tag)}.` : `Let's start ${enOf(target.tag)}. What should I teach you in?`;
  return { card, line, link: cardLink(card, `Start ${target.name}`) };
}

// ------------------------------------------------------------------ read off the words alone

/** One or two words that may name a language ("spanish", "brazilian portuguese"): looked up, never guessed. */
const NAMES = String.raw`[\p{L}\p{M}]+(?:\s[\p{L}\p{M}]+)??`;
const L = `(${NAMES})`;
/** The language to learn, and "in Hindi" after it: the one to teach it in. */
const WHAT = `(?<what>${NAMES})`;
const IN = String.raw`(?:\s+(?:in|through|via|using)\s+(?<in>${NAMES}))?`;
const PLEASE = String.raw`(?:(?:hey|hi|ok|okay|xobe|please|pls|can you|could you|will you)[\s,]+)*`;
const END = String.raw`(?:\s+(?:please|pls|now|with me|from scratch|from zero))*[\s.!?]*$`;
const LESSON = String.raw`(?:lessons?|practi[cs]e)`;

/** A lesson in a language named. */
const TEACH: readonly RegExp[] = [
  String.raw`^${PLEASE}(?:teach me|help me learn|i(?:'d like| would like| want| wanna| need)(?: to)? learn|let'?s learn|start (?:learning|teaching me)|learn)\s+(?:(?:some|basic|a bit of|a little|to speak|how to speak|speaking)\s+)?${WHAT}${IN}${END}`,
  String.raw`^${PLEASE}(?:(?:start|open|begin|continue|resume|do|give me|take|i want|let'?s (?:do|start|continue))\s+)?(?:(?:my|a|an|the|today'?s|next|another|some)\s+)*${WHAT}\s+${LESSON}${IN}${END}`,
  String.raw`^${PLEASE}(?:practi[cs]e|continue|resume|revise|quiz me (?:on|in)|test me (?:on|in))\s+(?:my\s+|some\s+)?${WHAT}(?:\s+(?:words|vocab(?:ulary)?))?${IN}${END}`,
  String.raw`^(?:(?:mujhe|muje|hume|please|plz|bhai)\s+)*(?:(?<in>${NAMES})\s+(?:me|mein|mai|main)\s+)?${WHAT}\s+(?:(?:sikha|seekha)(?:o|do|\s+do|iye)|(?:seekh|sikh)n[aiei]+(?:\s+(?:hai|h|chahta hu|chahti hu|hain))?|ka\s+lesson(?:\s+(?:do|chalu karo|shuru karo))?)${END}`,
].map((s) => new RegExp(s, "iu"));
/** A lesson with no language named: only for somebody who is on a course, since a lesson could be of anything. */
const NEXT = new RegExp(String.raw`^${PLEASE}(?:(?:start|open|begin|continue|resume|do|give me|take|let'?s (?:do|start|continue))\s+)?(?:(?:my|a|the|today'?s|next|another|language)\s+)*(?:lesson|language\s+${LESSON})${END}`, "iu");
/** "How do you say thank you in Spanish", whole, and the same in Hinglish. */
const SAY: readonly RegExp[] = [
  new RegExp(String.raw`^${PLEASE}how\s+(?:do|would|can|should|to)\s*(?:you|i|we|they|one)?\s+say\s+(.{1,160}?)\s+in\s+${L}[\s.!?]*$`, "iu"),
  new RegExp(String.raw`^(.{1,160}?)\s+ko\s+${L}\s+(?:me|mein|mai)\s+(?:kya|kaise)\s+(?:bol|keh|kah)te(?:\s+(?:hai|hain|h))?[\s.!?]*$`, "iu"),
];

export function readLessonAsk(words: string): (LessonAsk & { target: string }) | { next: true } | null {
  const w = words.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!w || w.length > 120) return null;
  for (const [i, re] of TEACH.entries()) {
    const g = re.exec(w)?.groups;
    const l = languageNamed(g?.["what"] ?? "");
    if (!l) continue;
    // "learn Spanish in Spain" is not a lesson's language: the whole of it goes to Babbl.
    const from = g?.["in"] ? languageNamed(g["in"]) : undefined;
    if (from === null) return null;
    return { target: l.tag, ...(from && from.tag !== l.tag ? { from: from.tag } : {}), ...(i === TEACH.length - 1 ? { likely: "hi" } : {}) };
  }
  return NEXT.test(w) ? { next: true } : null;
}

export function readSayAsk(words: string): { target: string; said: string; hindi: boolean } | null {
  const w = words.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  for (const [i, re] of SAY.entries()) {
    const m = re.exec(w);
    const l = languageNamed(m?.[2] ?? "");
    if (m && l) return { target: l.tag, said: m[1]!.replace(/^["“]|["”]$/g, "").trim(), hindi: i === 1 };
  }
  return null;
}

// ------------------------------------------------------------------ the road

/** What one "how do you say" may cost: one small call on the cheap tier (ask.ts). */
export const SAY_PAISE = 60;

export interface LingoRoadDeps {
  store: () => LingoStore;
  /** The model door `askLingo` goes through, held to a small budget (ask.ts). Null: "how do you say" goes to Xobe like anything else. */
  ctx: ((userId: string) => ModelCtx) | null;
  now?: () => number;
}

export interface LingoAnswer { text: string; opens: Array<{ label: string; url: string }> }

/** The card for a word just answered, and the word in their course when they are on one: what they went looking for is asked first. */
export async function saidCard(store: LingoStore, userId: string, target: string, said: Said, now: number): Promise<SaidCard> {
  const on = await store.course(userId, target).catch(() => null);
  const kept = on
    ? await store.add(userId, target, [{ item: keyOf(said.say), gloss: said.means, kind: said.kind, source: "asked" }], now).then(() => true).catch(() => false)
    : false;
  return { k: "said", target, name: languageOf(target)?.name ?? target, say: said.say, means: said.means, ...(said.note ? { note: said.note } : {}), kept };
}

export function lingoRoad(d: LingoRoadDeps): { answer(userId: string, words: string): Promise<LingoAnswer | null> } {
  const now = d.now ?? Date.now;
  return {
    async answer(userId, words) {
      const lesson = readLessonAsk(words);
      if (lesson) {
        const store = d.store();
        if ("next" in lesson && !(await store.courses(userId).catch(() => [])).length) return null;
        const r = await lessonFor(store, userId, "target" in lesson ? lesson : {}, now());
        return { text: r.line, opens: [r.link] };
      }
      const say = d.ctx ? readSayAsk(words) : null;
      if (!say || !d.ctx || words.length > ASK_MAX) return null;
      const store = d.store();
      const courses = await store.courses(userId).catch(() => [] as Learner[]);
      const course = courses.find((c) => c.target === say.target);
      const from = course?.from ?? courses[0]?.from ?? (say.hindi ? "hi" : "en");
      if (from === say.target) return null;
      const said = await askLingo(d.ctx(userId), {
        target: say.target, from, question: words, level: course?.level ?? "a1", ...(course?.whyNote ? { why: course.whyNote } : {}),
      }).catch(() => null);
      if (!said) return null;
      const card = await saidCard(store, userId, say.target, said, now());
      return { text: `${enOf(say.target)}: “${said.say}”`, opens: [cardLink(card, said.say)] };
    },
  };
}
