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
/** `edge` in the answer is how far it got; `end`: all of it was read. */
export interface Stretch { after: number; before: number; limit: number; newest?: boolean }

export interface Sources {
  /** What they made, whole: with `whole` since the beginning, else over the days Activities reads back. */
  work(userId: string, at: { now: number; tz: number; whole?: boolean }): Promise<CountedWork[]>;
  /** Which bot they wrote to and when, everything after `since`: no words. */
  turns(userId: string, since: number): Promise<Array<{ bot: string; at: number }>>;
  /** A stretch of what they said, after one moment and before another, `limit` messages at most: from the older end, or with `newest` from the newer. */
  said(userId: string, q: Stretch): Promise<{ list: Said[]; edge: number; end: boolean }>;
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
/** Rows asked for at a time: the database hands back a thousand at the most. */
const PAGE = 1_000;
/** Somebody's whole history, and an end to it: their newest this many messages are counted. */
const TURNS_MAX = 100_000;
/** Bots whose talk is never read or counted: their stars, their mail, and any bot that counts their steps or sleep. */
const quiet = (slug: string): boolean => slug === ORACLE_SLUG || slug === MAIL_SLUG;

/** Rows with their words, a few at a time. */
const PAGE_READ = 200;
const mine = (userId: string, q: Stretch & { cols?: string }): Promise<ChatTurnRow[]> => table<ChatTurnRow>("bot_chat_turns").select({ user_id: userId, role: "me" }, {
  order: "at_ms", desc: q.newest === true, limit: q.limit, over: { at_ms: q.after }, ...(Number.isFinite(q.before) ? { under: { at_ms: q.before } } : {}), ...(q.cols ? { cols: q.cols } : {}),
});
/** The bots of theirs that count steps or sleep, by either name a turn may carry. */
const healthOf = async (userId: string): Promise<ReadonlySet<string>> =>
  new Set((await botStore().listBots(userId)).filter((b) => b.skills.health || b.skills.healthSleep).flatMap((b) => [b.slug, b.id]));
const theirs = (r: ChatTurnRow, health: ReadonlySet<string>): boolean => !quiet(r.bot) && !health.has(r.bot) && !r.extra?.forName && !r.forName;
/** What they asked X0 to do itself, between two moments: the last few are all that is kept (context/store.ts). */
const asksIn = (kept: { turns?: ReadonlyArray<{ at: number; said: string; to?: unknown }> } | null, after: number, before: number): Said[] =>
  (kept?.turns ?? []).filter((t) => t.at > after && t.at < before && !t.to).map((t) => ({ bot: X0, text: t.said, at: t.at }));

export function serverSources(): Sources {
  const s: Sources = {
    // Handed in once the You routes are made (index.ts usePortraitSources): without it nothing they made is counted.
    work: async () => [],
    turns: async (userId, since) => {
      const [skip, kept] = await Promise.all([healthOf(userId), contextStore().get(userId)]);
      const out: Array<{ bot: string; at: number }> = asksIn(kept, since, Infinity).map(({ bot, at }) => ({ bot, at }));
      for (let before = Infinity, read = 0; read < TURNS_MAX; read += PAGE) {
        const rows = await mine(userId, { after: since, before, limit: PAGE, newest: true, cols: "bot, at_ms, forName:extra->>forName" });
        out.push(...rows.filter((r) => theirs(r, skip)).map((r) => ({ bot: r.bot, at: r.at_ms })));
        if (rows.length < PAGE) break;
        before = rows[rows.length - 1]!.at_ms;
      }
      return out;
    },
    said: async (userId, q) => {
      const [skip, kept] = await Promise.all([healthOf(userId), contextStore().get(userId)]);
      const list: Said[] = [];
      let { after, before } = q, end = false;
      while (!end && list.length < q.limit) {
        const rows = await mine(userId, { after, before, limit: PAGE_READ, ...(q.newest ? { newest: true } : {}) });
        for (const r of rows) {
          if (list.length >= q.limit) break;
          if (q.newest) before = r.at_ms; else after = r.at_ms;
          if (theirs(r, skip)) list.push({ bot: r.bot, text: r.text, at: r.at_ms });
        }
        end = rows.length < PAGE_READ && list.length < q.limit;
      }
      const edge = end ? (q.newest ? q.after : q.before) : q.newest ? before : after;
      list.push(...asksIn(kept, q.newest ? edge - 1 : q.after, q.newest ? q.before : edge + 1));
      return { list, edge, end };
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
