/**
 * NOW, AS A MODEL IS TOLD IT: the person's day, date and hour, so "tomorrow", "tonight" and "next Friday" mean theirs.
 *
 *   whenWords()     "Monday 2 November 2026, 14:05 (UTC+05:30)"
 *   nowLine()       "Now: …." and todayLine() "Today: …": the same, as a prompt's line
 *   withNow(text)   a message to a model, with the time at its end: for a prompt that is no role
 *   hasNow(text)    whether a prompt already says it (principles/roles.ts compose adds it to every role that speaks to a person)
 *
 * On the clock of whoever the work is for (clock.ts), or on the one given. A clock nobody has said yet is said to be assumed, so a model
 * never states a time as theirs when it may not be.
 */
import { clockSure, offsetOf, myTz } from "./clock.js";

const pad = (n: number): string => String(n).padStart(2, "0");

/** "UTC+05:30". */
export const offsetWords = (tz: number): string => `UTC${tz < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(tz) / 60))}:${pad(Math.abs(tz) % 60)}`;

export function whenWords(tz?: number, now = Date.now()): string {
  const given = offsetOf(tz);
  const off = given ?? myTz();
  const d = new Date(now + off * 60_000);
  const day = d.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", "");
  return `${day}, ${d.toISOString().slice(11, 16)} (${offsetWords(off)}${given !== undefined || clockSure() ? "" : ", assumed: their time zone was not sent"})`;
}

export const nowLine = (tz?: number, now = Date.now()): string => `Now: ${whenWords(tz, now)}.`;
export const todayLine = (tz?: number, now = Date.now()): string => `Today: ${whenWords(tz, now)}`;

const SAID = /^(?:Now|Today): [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d \(UTC/m;
export const hasNow = (text: string): boolean => SAID.test(text);
/** A message to a model with the person's time at its end, unless it says it already. */
export const withNow = (text: string): string => (hasNow(text) ? text : `${text}\n\n${nowLine()}`);
