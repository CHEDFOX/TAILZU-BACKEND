/**
 * THE DAILY UPDATE: ONE NOTE A DAY, AT MIDNIGHT, TO EVERY PERSON (docs/routines.md section 7).
 *
 * > "there will be daily update on all the things - like a midnight message to all the user - about where they stand and whats
 * > on the way or to start something"
 *
 * A person who makes bots and gives them jobs should not have to open each one to learn how it went. Once a day Xobe tells them,
 * in one short note, across everything of theirs:
 *
 *   where they stand   what ran since yesterday and how it went, the numbers their bots keep, what failed or waits for their yes
 *   what is on the way what is due in the next day
 *   what to start      one thing worth starting, when one is plain from the above; and when nothing at all is going on, that is
 *                      the whole note
 *
 * IT IS A ROUTINE, Xobe's own (bot "talk", task DAILY_TASK), so everything a routine already does holds: it runs at the person's
 * own midnight, as them, through the bot's own road and budget; its answer is kept, written down for Activity and pushed; three
 * failed runs pause it; and the person turns it off or moves its time where their other routines are. Everyone has one: it is
 * made the first time they are seen (`Routines.ensureDaily`), does not count towards their routines, and "delete" turns it off
 * rather than removing it, so it is not made again behind their back.
 *
 * WHAT IS SAID COMES FROM WHAT IS TRUE. The facts are gathered here, in code (their routines' last and next runs, their own
 * bots' numbers), and handed to Xobe fenced as data with the one instruction; Xobe writes the note and adds nothing it was not
 * given. Text that came out of a run (which may have come out of somebody's mail) is cut short and neutralised.
 *
 * A QUIET DAY IS NOT A NOTE. With nothing run, nothing waiting and nothing due, nobody is written to at midnight to be told so:
 * once a week (their Monday) the note is the one about starting something, and the other six days nothing is sent and no model
 * is asked.
 */
import { neutral } from "../bots/prompt.js";
import type { Routine } from "./store.js";
import { nextWords, scheduleWords, type Schedule } from "./words.js";

/** The routine that is the daily update: Xobe's, with these words for its task. */
export const DAILY_BOT = "talk";
export const DAILY_TASK = "Daily update";
export const isDaily = (r: Pick<Routine, "bot" | "task">): boolean => r.bot === DAILY_BOT && r.task === DAILY_TASK;
/** Every day at `minute` past their own midnight (0: midnight itself). */
export const dailySchedule = (minute = 0): Schedule => ({ every: "day", minute: Math.max(0, Math.min(1439, Math.round(minute))) });

const DAY = 24 * 60 * 60_000;
/** The most of each that is told: a note, not a report. */
export const DAILY_LIMITS = { bots: 8, numbers: 3, ran: 10, waiting: 6, coming: 10, text: 160 } as const;

export interface BotStanding { name: string; numbers: Array<{ label: string; value: number; money: boolean }> }

export interface Standing {
  /** What ran since yesterday, how it went and what it said. */
  ran: string[];
  /** What failed, was paused by itself, or waits for their yes. */
  waiting: string[];
  /** What is due in the next day. */
  coming: string[];
  /** Their own bots and the numbers each keeps. */
  bots: string[];
}

const one = (s: string, max: number): string => {
  const t = neutral(s).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const money = (n: number): string => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** What a routine is called in the note: a made bot's job by its name (blueprint/service.ts writes the task), else its task. */
export function jobName(task: string): string {
  const m = /^Do your job "(.*)" \([a-z][a-z0-9_]*\) now\b/.exec(task.trim());
  return one(m ? m[1]! : task, 80);
}

/** The facts of one person's day, from their routines and their bots. Pure: the clock and the offset are given. */
export function standingOf(routines: readonly Routine[], bots: readonly BotStanding[], tz: number, now: number): Standing {
  const L = DAILY_LIMITS;
  const others = routines.filter((r) => !isDaily(r));
  const who = (r: Routine): string => `${one(r.botName || r.bot, 40)}, ${jobName(r.task)}`;
  const ran: string[] = [], waiting: string[] = [], coming: string[] = [];
  for (const r of [...others].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))) {
    const recent = r.lastAt !== null && now - r.lastAt <= DAY;
    if (r.status === "paused" && r.pausedWhy) waiting.push(`${who(r)}: stopped. ${one(r.pausedWhy, L.text)}`);
    else if (recent && r.lastStatus === "needs") waiting.push(`${who(r)}: needs my OK. ${one(r.lastText, L.text)}`);
    else if (recent && r.lastStatus === "failed") waiting.push(`${who(r)}: did not work. ${one(r.lastText, L.text)}`);
    else if (recent && r.lastStatus === "done") ran.push(`${who(r)} (${scheduleWords(r.schedule).toLowerCase()}): ${one(r.lastText, L.text) || "done"}`);
  }
  for (const r of [...others].sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))) {
    if (r.status === "on" && r.nextAt !== null && r.nextAt > now && r.nextAt - now <= DAY) coming.push(`${who(r)}: ${nextWords(r.nextAt, tz, now)}`);
  }
  return {
    ran: ran.slice(0, L.ran), waiting: waiting.slice(0, L.waiting), coming: coming.slice(0, L.coming),
    bots: bots.slice(0, L.bots).map((b) => {
      const nums = b.numbers.slice(0, L.numbers).map((n) => `${one(n.label, 30)} ${n.money ? money(n.value) : n.value.toLocaleString("en-IN")}`);
      return nums.length ? `${one(b.name, 40)}: ${nums.join("; ")}` : one(b.name, 40);
    }),
  };
}

/** Nothing ran, nothing waits and nothing is due: a day with nothing to tell. */
export const quietDay = (s: Standing): boolean => !s.ran.length && !s.waiting.length && !s.coming.length;

/** Their weekday now, 0 (Sunday) to 6. */
export const weekdayOf = (now: number, tz: number): number => new Date(now + tz * 60_000).getUTCDay();
/** The day a quiet week's one note goes out: Monday, as their week starts. */
export const QUIET_NOTE_DAY = 1;

const part = (title: string, lines: string[]): string[] => (lines.length ? [`${title}:`, ...lines.map((l) => `- ${l}`)] : []);

/**
 * WHAT XOBE IS ASKED: the instruction, then the facts fenced. Null when there is nothing to send today (a quiet day that is not
 * the week's one): the routine then does nothing and no model is asked.
 */
export function dailyMessage(s: Standing, tz: number, now: number): string | null {
  const quiet = quietDay(s);
  if (quiet && weekdayOf(now, tz) !== QUIET_NOTE_DAY) return null;
  const date = new Date(now + tz * 60_000).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const ask = quiet
    ? "Write my update for the week: nothing of mine ran and nothing is scheduled. Say so in one line, then suggest one thing I could start, "
      + "with you or with a bot of my own, that fits what you know of me. Two or three short lines, plain words, no headings."
    : "Write my daily update: a short note from you to me, a few plain lines, no headings and no list of everything. Use only what is fenced below. "
      + "Say where things stand (what was done since yesterday, a number that matters, anything that did not work or waits for me, first), "
      + "what is on the way in the next day, and one thing worth starting if one is plain from this. Leave out a part that has nothing in it.";
  return [
    ask,
    "<<<",
    `Now: ${date}`,
    ...part("My bots", s.bots),
    ...part("Waiting for me", s.waiting),
    ...part("Since yesterday", s.ran),
    ...part("On the way", s.coming),
    ">>>",
  ].join("\n");
}
