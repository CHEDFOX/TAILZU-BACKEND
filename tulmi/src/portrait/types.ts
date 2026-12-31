/**
 * THE PERSON'S PORTRAIT: ITS SHAPE (docs/portrait.md).
 *
 * Six parts, each a few short lines. A line says one thing, how it is known (its mark) and what it rests on (when each piece of evidence was
 * said or done, never the words themselves). What is counted by code is worked out again each time from the days kept, so it is not stored
 * as a line; what the reading found, and what the person wrote, is.
 */

export const PARTS = ["doing", "energy", "interacting", "saying", "thinking", "drivers"] as const;
export type Part = (typeof PARTS)[number];

/** said: they said so themselves. seen: counted from what they did. guess: read from what they said, and told as a guess everywhere. */
export type Mark = "said" | "seen" | "guess";
export type From = "counts" | "chats" | "people" | "sites" | "travel" | "lingo" | "you";

export interface PortraitLine {
  /** A counted line's is its rule's name ("energy.peak"), so one the person took out stays out; a read or written one's is made once. */
  id: string;
  part: Part;
  /** With no subject, so it reads the same on their page and in a prompt: "Most active from 9 pm to 12 am". */
  text: string;
  mark: Mark;
  from: From;
  /** When the evidence was said or done, newest last, at most EVIDENCE_KEPT. */
  at: number[];
  /** How many pieces of evidence there have been in all. */
  n: number;
  first: number;
  last: number;
  /** Worked out when it is shown, never stored: nothing has shown it for a long while (fold.ts isPast). True of them once, and told as that. */
  past?: true;
}

/** One day of what they did, in numbers: no word they said, no name of an app they dictated into. */
export interface DayCount {
  /** Their day, "YYYY-MM-DD". */
  d: string;
  /** Things done or made, by group (count.ts WORK). */
  k: Record<string, number>;
  /** Messages to each bot. */
  b: Record<string, number>;
  /** How much was going on in each hour of the day. */
  h: number[];
  /** Words written with Keylessbord, and how many of them were spoken. From the meter: numbers only. */
  w: number;
  v: number;
}

/** The days of a month that are too old to be kept one by one, added up. Its `d` is "YYYY-MM". */
export interface MonthCount extends DayCount {
  /** Its first and last day with something in it. */
  f: string;
  t: string;
  /** Days with something in them, and how much of all that went on was at a weekend. */
  n: number;
  e: number;
}

/** Everything counted, since they joined: the last days one by one, and the months before them. No day is in both. */
export interface Counted { days: DayCount[]; months: MonthCount[] }

/** How they like to be written for, from a closed list: it can carry no fact about them into a message. */
export interface Tone { length?: "short" | "long"; manner?: "direct" | "gentle"; register?: "casual" | "formal" }

/**
 * Something taken out: which part, when its evidence was, and its words as short codes that mean nothing without the server's key (fold.ts
 * codes). So neither the same evidence nor older evidence of the same thing makes it again.
 */
export interface Gone { part: Part; at: number[]; w?: string[] }

export interface PortraitRow {
  [k: string]: unknown;
  user_id: string;
  /** Changes with every write: a write on an older one is tried again on the newer (store.ts change). */
  rev: number;
  /** Nothing from before this is read: when they cleared it, or turned it on again. */
  since: number;
  days: DayCount[];
  months: MonthCount[];
  lines: PortraitLine[];
  gone: Gone[];
  /** The rules' names of counted lines they took out. */
  hidden: string[];
  tone: Tone | null;
  /** Their day it was last counted on, and last read on; "" for never. */
  counted_day: string;
  read_day: string;
  /** What they said between these two has been read. It starts with the newest and goes back a stretch at a time until read_from is `since`. */
  read_at: number;
  read_from: number;
  updated_at: number;
}

export const EVIDENCE_KEPT = 6;
export const LINE_MAX = 120;
/** Read lines kept in one part, and as many again of what was true before. */
export const PART_MAX = 8;
/** Days kept one by one; older ones are added to their month. */
export const DAYS_KEPT = 90;
/** Counted again each day, so what was deleted or came late is right: what Activities reads back (botsBots/activityBoard.ts EARLIER_DAYS). */
export const DAYS_AGAIN = 30;
export const DAY_MS = 86_400_000;
