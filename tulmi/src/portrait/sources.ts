/**
 * WHERE THE PORTRAIT READS FROM (docs/portrait.md §2): the server's own records, each asked for the least that will do.
 *
 *   work     what Activities already gathers (botsBots/activityRead.ts), handed in by the You routes: only its kind, state and time are counted
 *   said     their own messages to their bots and their last asks of X0, never an answer: an answer may hold what an app of theirs said. A bot that knows their health,
 *            their stars or their mail is not read at all, nor a message written for somebody else
 *   meter    when they used Keylessbord and how many words: from the meter, which has no text. Never the history, never an app's name
 *   outside  their usual food order, their taste in trips and the language they are learning, read live (outside.ts)
 *   people   who they ask X0 to message, read live from where it is kept (context/keep.ts), so one forgotten there is forgotten here
 */
import { table } from "../botsBots/rows.js";
import type { ChatTurnRow } from "../botsBots/chat.js";
import { botStore } from "../bots/store.js";
import { contextStore } from "../context/store.js";
import { discover } from "../discover/server.js";
import { lingoStore } from "../lingo/store.js";
import { MAIL_SLUG } from "../bots/builtin.js";
import { ORACLE_SLUG } from "../oracle/run.js";
import { usageEventsSince } from "../usage/metering.js";
import type { CountedWork } from "./count.js";
import { outsideLines, type FoodSite } from "./outside.js";
import type { PortraitLine } from "./types.js";

export interface Said { bot: string; text: string; at: number }

export interface Sources {
  work(userId: string, at: { now: number; tz: number }): Promise<CountedWork[]>;
  /** Newest first; `cut`: there were more than were read. */
  said(userId: string, since: number): Promise<{ list: Said[]; cut: boolean }>;
  meter(userId: string, since: number): Promise<Array<{ at: number; words: number; voice: boolean }>>;
  people(userId: string): Promise<Array<{ name: string; via?: string; count: number; lastAt: number }>>;
  /** A bot's name by its slug. */
  names(userId: string): Promise<Map<string, string>>;
  /** The sites they order food on, as their history reads them (sites/history); empty where that is not switched on. */
  food(userId: string): Promise<readonly FoodSite[]>;
  /** What other parts of X0 already worked out about them, as lines, read live (outside.ts). */
  outside(userId: string, now: number): Promise<PortraitLine[]>;
}

/** What they asked X0 to do itself, beside the bots. An ask that was for somebody is about them too, so it is left out. */
const X0 = "x0";
/** Their messages read back: about a month of a busy person's. */
const SAID_MAX = 400;
/** Bots whose talk is never read or counted: their stars, their mail, and any bot that counts their steps or sleep. */
const quiet = (slug: string): boolean => slug === ORACLE_SLUG || slug === MAIL_SLUG;

export function serverSources(): Sources {
  const s: Sources = {
    // Handed in once the You routes are made (index.ts usePortraitSources): without it nothing they made is counted.
    work: async () => [],
    said: async (userId, since) => {
      const [rows, made, kept] = await Promise.all([
        table<ChatTurnRow>("bot_chat_turns").select({ user_id: userId, role: "me" }, { order: "at_ms", desc: true, limit: SAID_MAX }),
        botStore().listBots(userId),
        contextStore().get(userId),
      ]);
      const health = new Set(made.filter((b) => b.skills.health || b.skills.healthSleep).flatMap((b) => [b.slug, b.id]));
      return {
        cut: rows.length >= SAID_MAX,
        list: [
          ...rows.filter((r) => r.at_ms > since && !quiet(r.bot) && !health.has(r.bot) && !r.extra?.forName).map((r) => ({ bot: r.bot, text: r.text, at: r.at_ms })),
          ...(kept?.turns ?? []).filter((t) => t.at > since && !t.to).map((t) => ({ bot: X0, text: t.said, at: t.at })),
        ].sort((a, b) => b.at - a.at),
      };
    },
    meter: async (userId, since) => (await usageEventsSince({ id: userId }, new Date(since).toISOString()))
      // Ask's rows are requests, not writing (history/stats.ts).
      .filter((e) => e.source !== "agent").map((e) => ({ at: Date.parse(e.createdAt), words: e.words, voice: e.audioSeconds > 0 })),
    people: async (userId) => (await contextStore().get(userId))?.people ?? [],
    names: async () => new Map(),
    food: async () => [],
    outside: (userId, now) => outsideLines(userId, now, { food: (u) => s.food(u), trips: async (u) => (await discover().taste(u)).likes, courses: (u) => lingoStore().courses(u) }),
  };
  return s;
}
