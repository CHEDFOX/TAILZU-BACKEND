/**
 * TIME, FOR A THING TO BUY (docs/site-research.md "When they are asking"). By rules, no model: the same words and the same
 * page say the same thing every time.
 *
 *   needByFrom(words, when)    by when they need it, from what they said: "today", "by tomorrow", "by Friday", "this weekend"
 *   withoutNeedBy(words)       those words taken out, so what is left names the thing
 *   arrivalDays(text, when)    how many days from now a page's "Get it by Tomorrow" / "FREE delivery Mon, 22 Dec" means
 *   upcoming(when)             the fixed-date days coming up in the next two weeks a gift or a purchase may be for
 *
 * `when` is their own clock (brief.ts whenOf): a weekday and a calendar date, so "Friday" and "22 Dec" are counted from
 * their today, not the server's.
 */
import type { When } from "./types.js";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Days from their today until the weekday `d` (0 Sunday): today is 0, and a weekday already past this week is next week's. */
const untilDay = (when: When, d: number): number => (d - when.day + 7) % 7;

/** Their today as a UTC midnight, from `when.date` ("2026-12-20"). */
const todayOf = (when: When): number => Date.parse(`${when.date}T00:00:00Z`);

/** Days from their today until a calendar day; the year that makes it today or later (within a year). */
function untilDate(when: When, month: number, dom: number): number | undefined {
  const today = todayOf(when);
  if (!Number.isFinite(today)) return undefined;
  const y = Number(when.date.slice(0, 4));
  for (const year of [y, y + 1]) {
    const t = Date.UTC(year, month, dom);
    if (new Date(t).getUTCDate() !== dom) return undefined;
    const days = Math.round((t - today) / 86_400_000);
    if (days >= 0) return days;
  }
  return undefined;
}

const NEED_BY: Array<[RegExp, (m: RegExpExecArray, w: When) => number | undefined]> = [
  [/\b(?:today|tonight|right\s+now|asap|urgent(?:ly)?|immediately|aaj|abhi)\b/i, () => 0],
  [/\bday\s+after\s+tomorrow\b|\bparson\b/i, () => 2],
  [/\b(?:tomorrow|tmrw|tmr|kal)\b/i, () => 1],
  [/\b(?:this\s+)?weekend\b/i, (_m, w) => (w.day === 6 || w.day === 0 ? 0 : untilDay(w, 6))],
  [/\b(?:in|within|under)\s+(\d{1,2})\s+days?\b/i, (m) => Number(m[1])],
  [/\b(?:in|within)\s+a\s+week\b|\bthis\s+week\b/i, () => 7],
  [/\b(?:by|before|on|for)\s+(?:this\s+|next\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?\b/i, (m, w) => untilDay(w, DAY_SHORT.indexOf(m[1]!.toLowerCase().slice(0, 3)))],
  [/\b(?:by|before|on|for)\s+(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i, (m, w) => untilDate(w, MONTHS.indexOf(m[2]!.toLowerCase()), Number(m[1]))],
];

/** By when they need it, from their words, in days from their today: 0 is today. Nothing said, nothing. */
export function needByFrom(words: string, when: When): { days: number; said: string } | undefined {
  for (const [re, f] of NEED_BY) {
    const m = re.exec(words);
    if (!m) continue;
    const days = f(m, when);
    if (days === undefined || !Number.isFinite(days) || days < 0 || days > 60) continue;
    return { days, said: m[0].trim().toLowerCase() };
  }
  return undefined;
}

/** The words of "by when" taken out of what they said, so the thing is what is left. */
export function withoutNeedBy(words: string): string {
  let rest = words;
  for (const [re] of NEED_BY) rest = rest.replace(new RegExp(re.source, "gi"), " ");
  return rest.replace(/\b(?:by|before|needed|need\s+it)\b/gi, " ");
}

/**
 * HOW MANY DAYS UNTIL IT COMES, from what the page wrote: "Get it by Tomorrow", "FREE delivery Mon, 22 Dec", "Delivery by
 * 24 December", "Arrives in 3 days", "Delivery in 10 minutes", "Today 9 pm". The earliest it names, for a range. Nothing it
 * can read is no number: never a guess.
 */
export function arrivalDays(text: string | undefined, when: When | undefined): number | undefined {
  if (!text || !when) return undefined;
  const t = text.toLowerCase();
  if (/\b(?:\d{1,3}\s*(?:mins?|minutes?|hrs?|hours?)|today|tonight|same[\s-]day)\b/.test(t)) return 0;
  if (/\btomorrow\b/.test(t)) return 1;
  const inDays = /\bin\s+(\d{1,2})(?:\s*-\s*\d{1,2})?\s+(?:business\s+)?days?\b/.exec(t);
  if (inDays) return Number(inDays[1]);
  const date = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t)
    ?? /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t);
  if (date) {
    const [mon, dom] = /^\d/.test(date[1]!) ? [date[2]!, date[1]!] : [date[1]!, date[2]!];
    return untilDate(when, MONTHS.indexOf(mon.slice(0, 3)), Number(dom));
  }
  const day = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(t);
  if (day) { const n = untilDay(when, DAY_SHORT.indexOf(day[1]!)); return n === 0 ? 7 : n; }
  return undefined;
}

/** Days people buy for that fall on the same date every year. Moveable feasts are left out rather than guessed. */
const OCCASIONS: Array<{ name: string; month: number; dom: number }> = [
  { name: "New Year", month: 0, dom: 1 },
  { name: "Valentine's Day", month: 1, dom: 14 },
  { name: "Women's Day", month: 2, dom: 8 },
  { name: "Independence Day", month: 7, dom: 15 },
  { name: "Halloween", month: 9, dom: 31 },
  { name: "Children's Day", month: 10, dom: 14 },
  { name: "Christmas", month: 11, dom: 25 },
];

/** The fixed-date days within the next two weeks, soonest first: "Christmas (25 Dec, in 5 days)". */
export function upcoming(when: When | undefined, within = 14): string[] {
  if (!when?.date) return [];
  return OCCASIONS.map((o) => ({ o, days: untilDate(when, o.month, o.dom) }))
    .filter((x): x is { o: (typeof OCCASIONS)[number]; days: number } => x.days !== undefined && x.days <= within)
    .sort((a, b) => a.days - b.days)
    .map(({ o, days }) => `${o.name} (${o.dom} ${MONTHS[o.month]!.replace(/^./, (c) => c.toUpperCase())}, ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`})`);
}

/** "today", "tomorrow", "by Friday (in 5 days)": a need said back. */
export function needWords(n: { days: number; said: string }, when: When): string {
  if (n.days === 0) return "today";
  if (n.days === 1) return "tomorrow";
  const d = DAYS[(when.day + n.days) % 7]!;
  return `by ${d.charAt(0).toUpperCase()}${d.slice(1)} (in ${n.days} days)`;
}
