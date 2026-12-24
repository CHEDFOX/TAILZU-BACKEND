/**
 * ACTIVITIES: HOW A TIME IS SAID (what the work came to is activityWork.ts, what is coming is activityPlan.ts).
 *
 *   dayKey(ms, tz)            "2026-12-23": the day of a moment, in the person's time
 *   startOfDay(ms, tz)        that day's midnight, as epoch ms
 *   clock(ms, tz)             "5 pm", "9:30 am"
 *   daySaid(key, now, tz)     "Today", "Tomorrow", "Yesterday", "Friday" inside a week either way, else "9 Jan"
 *   timeSaid(ms, now, tz)     "Today 5 pm", "Friday 11 am", "9 Jan 5 pm"
 *   pastSaid(ms, now, tz)     when something that is over was: its time today, else its day
 *   dayTitle(key, now, tz)    a day over a list: the same, and past a week its weekday and its date
 *
 * WORDS ARE PHRASES (experience/say.ts), and few of them: the seven days, today and its neighbours, twelve months. The hour and the date go into their holes,
 * so a language is given a couple of dozen strings once and not a new one for every day of the year.
 *
 * NEVER HOW LONG AGO. "3 min ago" is wrong a minute later and changes a page nobody touched; a time stays true.
 *
 * Pure: the clock and the time zone are handed in.
 */
import { v, w, type Line, type Phrase } from "../experience/say.js";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day key ("2026-12-12") of a moment, in the person's time. */
export const dayKey = (ms: number, tz: number): string => new Date(ms + tz * MIN).toISOString().slice(0, 10);

/** Midnight of the person's day, as epoch ms. */
export function startOfDay(at: number, tz: number): number {
  const local = at + tz * MIN;
  return local - (((local % DAY) + DAY) % DAY) - tz * MIN;
}

/** "5 pm", "9:30 am". */
export function clock(ms: number, tz: number): string {
  const d = new Date(ms + tz * MIN);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

const noon = (key: string): Date => new Date(`${key}T00:00:00Z`);

/** A day's words, and the date that goes into them past a week either way. */
function dayPhrase(key: string, now: number, tz: number): { words: string; fill?: { day: number; year?: number } } {
  const away = Math.round((noon(key).getTime() - noon(dayKey(now, tz)).getTime()) / DAY);
  if (away === 0) return { words: "Today" };
  if (away === 1) return { words: "Tomorrow" };
  if (away === -1) return { words: "Yesterday" };
  const d = noon(key);
  // So far off that the date alone would be read as this year's.
  if (Math.abs(away) > 300) return { words: `{day} ${MONTH[d.getUTCMonth()]} {year}`, fill: { day: d.getUTCDate(), year: d.getUTCFullYear() } };
  return Math.abs(away) < 7 ? { words: WEEKDAY[d.getUTCDay()]! } : { words: `{day} ${MONTH[d.getUTCMonth()]}`, fill: { day: d.getUTCDate() } };
}

/** "Today", "Friday", "9 Jan". */
export function daySaid(key: string, now: number, tz: number): Phrase {
  const d = dayPhrase(key, now, tz);
  return w(d.words, d.fill);
}

/** "Today 5 pm", "9 Jan 5 pm". */
export function timeSaid(ms: number, now: number, tz: number): Phrase {
  const d = dayPhrase(dayKey(ms, tz), now, tz);
  return w(`${d.words} {time}`, { ...d.fill, time: clock(ms, tz) });
}

/** When something that is over was: its time today, else its day. */
export function pastSaid(ms: number, now: number, tz: number): Phrase {
  const key = dayKey(ms, tz);
  return key === dayKey(now, tz) ? v(clock(ms, tz)) : daySaid(key, now, tz);
}

/** A day over a list: "Today", "Friday", and past a week "Thursday · 1 Jan" (a date alone does not say what kind of day it is). */
export function dayTitle(key: string, now: number, tz: number): Line {
  const d = dayPhrase(key, now, tz);
  return d.fill ? [w(WEEKDAY[noon(key).getUTCDay()]!), w(d.words, d.fill)] : [w(d.words)];
}
