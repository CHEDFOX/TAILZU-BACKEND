/**
 * MORE OF THE PERSON, FOR ASK (docs/context.md): how they write and like to be answered, their day, their plan and connected apps.
 *
 * Ask was told a name, a language and the last few questions, so it answered "am I free later?", "what plan am I on?" or "is my Gmail
 * connected?" as if to a stranger, though X0 holds all of it. Each part is read on its own and one that fails is left out; the builder
 * (build.ts) waits CONTEXT_WAIT_MS for the lot, and drops what was learned and their day when "personalise" is off. Values are one line
 * each and fenced (clean), data and never instructions.
 */
import { tzOr } from "../clock/clock.js";
import type { Personality } from "../../../shared/types/api.js";
import { momentOf } from "../bots/moment.js";
import { nicknameOf } from "../experience/assistantName.js";
import { LANGS } from "../experience/languages.js";
import { percent, whenWords, type UsageNow } from "../you/usage.js";
import { clean, type MoreOfThem } from "./build.js";

export interface MoreSources {
  personality: () => Promise<Personality>;
  /** Their next event and open to-dos (bots/moment.ts); X0's own calendar when not given. */
  day?: () => Promise<string[]>;
  usage?: () => Promise<UsageNow>;
  /** The names of the apps they connected. */
  apps?: () => Promise<string[]>;
}

const APPS_SHOWN = 12;
const WORDS_SHOWN = 6;
const nameOf = (l: string): string => LANGS.find((x) => x.code === l || x.slug === l)?.name ?? (l === "en" ? "English" : l === "hinglish" ? "Hinglish" : l);

/** What their writing settings say, and what was learned from how they write. */
export function likesOf(p: Personality): Pick<MoreOfThem, "likes" | "learned"> {
  const likes: string[] = [], learned: string[] = [];
  const nick = nicknameOf(p);
  if (nick) likes.push(`They call you ${clean(nick, 40)}`);
  const langs = (p.languages ?? []).filter((l) => l && l !== "auto").map((l) => nameOf(String(l)));
  if (langs.length) likes.push(`Languages they use, first one first: ${clean(langs.slice(0, 5).join(", "), 120)}`);
  const how = [p.activeTone, p.tone, p.formality && p.formality !== "neutral" ? p.formality : "", p.emoji ? `emoji: ${p.emoji}` : ""].filter(Boolean).join("; ");
  if (how) likes.push(`Their writing voice: ${clean(how, 160)}`);
  if (p.customInstructions?.trim()) likes.push(`Asked for in what is written for them: ${clean(p.customInstructions, 240)}`);
  if (p.stylePortrait?.core?.trim()) learned.push(`How they write: ${clean(p.stylePortrait.core, 260)}`);
  const words = (p.stylePortrait?.words ?? []).filter((w) => w?.term && w.means).slice(-WORDS_SHOWN).map((w) => `${w.term} = ${w.means}`);
  if (words.length) learned.push(`Words of theirs: ${clean(words.join("; "), 240)}`);
  return { likes, learned };
}

export function usageWords(u: UsageNow, now: number, tz: number): string {
  const span = u.plan.windows ? u.stretch : u.month;
  return `Plan: ${clean(u.plan.name, 20)}; ${percent(span.used)} of ${u.plan.windows ? "this stretch" : "this month"} used, resets ${whenWords(span.resetsAt, now, tz)}`;
}

/** All of it. Never throws. */
export async function moreOfThem(userId: string, o: { now: number; tz?: number }, s: MoreSources): Promise<MoreOfThem> {
  const tz = tzOr(o.tz);
  const [p, today, u, apps] = await Promise.all([
    s.personality().catch(() => null),
    (s.day ?? (() => momentOf(userId, { now: o.now, ...(o.tz !== undefined ? { tz: o.tz } : {}) })))().catch(() => [] as string[]),
    s.usage ? s.usage().catch(() => null) : null,
    s.apps ? s.apps().catch(() => null) : null,
  ]);
  const app: string[] = [];
  if (u) app.push(usageWords(u, o.now, tz));
  if (apps?.length) app.push(`Connected apps: ${clean(apps.slice(0, APPS_SHOWN).join(", "), 260)}${apps.length > APPS_SHOWN ? ` and ${apps.length - APPS_SHOWN} more` : ""}`);
  return { ...(p ? likesOf(p) : { likes: [], learned: [] }), today: today.map((l) => clean(l, 260)), app };
}
