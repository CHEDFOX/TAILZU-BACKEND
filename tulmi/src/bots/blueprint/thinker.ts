/**
 * WHEN A MADE BOT IS THOUGHT THROUGH (think.ts), AND NOBODY WAITS FOR IT.
 *
 *   made            right after "Make it": the bot is there and works at once, and a minute or two later it works by a plan
 *   changed         a job, a rule, a place: what no longer holds is worked out again, whoever changed it and from where
 *   run without one a bot made before this, or a server that restarted in the middle of thinking: worked out at the job's next run
 *
 * One at a time for a bot and a few at a time for the server. A bot is thought about so many times a day and no more; past that, and
 * whenever thinking fails, its jobs run from their owner's words as they are.
 */
import { AsyncResource } from "node:async_hooks";
import { Limiter } from "../../artifacts/limits.js";
import { onClockOf } from "../../clock/clock.js";
import type { BotStore } from "../store.js";
import type { StoredBot } from "../types.js";
import { flowOf } from "./flow.js";
import { think, withThought, type ThinkDeps, type ThinkTier } from "./think.js";
import { checkBlueprint, readBlueprint } from "./types.js";

export interface ThinkerDeps {
  store: BotStore;
  /** What thinking reads with, put together when a bot's turn comes. */
  deps: (userId: string) => Promise<ThinkDeps>;
  now?: () => number;
  /** Its page is drawn again: how each job is done is on it now. */
  changed?: (userId: string) => void;
}

const DAY = 86_400_000;
const AT_ONCE = 2;
/** Times one bot is thought about in a day, and the times one person's bots get the strongest thinker for it. */
export const THOUGHTS_PER_DAY = 8;
export const STRONG_PER_DAY = 5;
/** Times in a day a run without a plan asks for one: a bot that can't be planned costs next to nothing for being tried. */
const RUN_ASKS = 1;
/** Changed while it was being thought about: thought about again, this many times at most. */
const ROUNDS = 3;

/** What a plan was made from besides the job itself: when it moved, the plan is about another bot. */
const ground = (b: StoredBot): string => JSON.stringify([b.purpose, b.principles, b.blueprint?.connections]);

export class Thinker {
  private readonly at = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();
  private readonly daily: Limiter;
  private readonly strong: Limiter;
  private readonly runs: Limiter;
  /** Outside whatever asked for it: its cost is its own, never part of an answer that is long given (usage/cost.ts), and so is the clock it goes by. */
  private readonly own = new AsyncResource("made-bot-thinker");
  private running = 0;
  private readonly line: Array<() => void> = [];

  constructor(private readonly d: ThinkerDeps) {
    const clock = { ...(d.now ? { now: d.now } : {}) };
    this.daily = new Limiter(THOUGHTS_PER_DAY, DAY, clock);
    this.strong = new Limiter(STRONG_PER_DAY, DAY, clock);
    this.runs = new Limiter(RUN_ASKS, DAY, clock);
  }

  /** Thought through soon, if any of its jobs needs it. Never throws, and never waited for. */
  soon(userId: string, botId: string, o: { tier?: ThinkTier; faults?: readonly string[] } = {}): void {
    if (this.at.has(botId)) { this.again.add(botId); return; }
    const work = this.own.runInAsyncScope(() => this.turn().then(() => onClockOf(userId, () => this.rounds(userId, botId, o)))).catch(() => undefined).finally(() => { this.at.delete(botId); this.again.delete(botId); this.next(); });
    this.at.set(botId, work);
  }

  /** One of its jobs just ran with no plan to go by: made before X0 made them, or cut short. */
  ranWithout(userId: string, botId: string): void { if (!this.at.has(botId) && this.runs.allow(botId)) this.soon(userId, botId); }

  busy(botId: string): boolean { return this.at.has(botId); }

  /** Until nothing is being thought about. */
  async settled(): Promise<void> { while (this.at.size) await Promise.all(this.at.values()); }

  private async turn(): Promise<void> {
    if (this.running >= AT_ONCE) await new Promise<void>((go) => { this.line.push(go); });
    this.running += 1;
  }
  private next(): void { this.running -= 1; this.line.shift()?.(); }

  private async rounds(userId: string, botId: string, o: { tier?: ThinkTier; faults?: readonly string[] }): Promise<void> {
    for (let i = 0; i < ROUNDS; i += 1) {
      this.again.delete(botId);
      const moved = await this.once(userId, botId, i ? {} : o);
      if (!moved && !this.again.has(botId)) return;
    }
  }

  /** True when the bot was changed meanwhile, so what was thought is about another one. */
  private async once(userId: string, botId: string, o: { tier?: ThinkTier; faults?: readonly string[] }): Promise<boolean> {
    const bot = await this.d.store.getBot(userId, botId), b = bot?.blueprint;
    const jobs = b ? b.jobs.filter((j) => !flowOf(b, j)).map((j) => j.key) : [];
    if (!bot || !b || !jobs.length || !this.daily.allow(botId)) return false;
    const tier: ThinkTier = o.tier === "strong" && this.strong.allow(userId) ? "strong" : "code";
    const t = await think(await this.d.deps(userId), { userId, bot, jobs, tier, ...(o.faults?.length ? { faults: o.faults } : {}) });
    if (!t) return false;
    const now = await this.d.store.getBot(userId, botId);
    if (!now?.blueprint) return false;
    if (ground(now) !== ground(bot)) return true;
    const next = readBlueprint(withThought(now.blueprint, t));
    if (!next || checkBlueprint(next).length) return false;
    await this.d.store.updateBot(userId, botId, { blueprint: next }, (this.d.now ?? Date.now)());
    this.d.changed?.(userId);
    return false;
  }
}
