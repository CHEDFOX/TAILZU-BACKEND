/**
 * A BOT TRIED WHERE NOTHING IT DOES IS REAL: its rows are in memory, no routine is made, no app is reached, nobody is told. What it only
 * reads (a site, the web) it really reads, so what comes out is what its owner would have got.
 *
 *   sandbox(o)     the place: the bot's own road (run.ts) with everything it writes to swapped, and what its tools refused written down
 *   rehearse(o)    one job done there once, along the road it runs on by itself (jobRun.ts), for the judge (think.ts)
 */
import { randomUUID } from "node:crypto";
import type { BotPorts } from "../ports.js";
import { runBot, type RunDeps } from "../run.js";
import { MemoryBotStore } from "../store.js";
import type { BotAnswer, StoredBot } from "../types.js";
import { rowsOf } from "./flow.js";
import { runJob } from "./jobRun.js";
import type { LookDeps } from "./look.js";
import { MemoryLookStore } from "./looks.js";
import type { Reach } from "./maker.js";
import { MemoryRecordStore, type BotRecord } from "./records.js";
import { MadeBots } from "./service.js";
import type { Rehearse } from "./think.js";

/** The most one job may spend when it is tried, in paise. */
const REHEARSE_PAISE = 100;
const REFUSED = 6;

export interface SandboxOptions { run: RunDeps; reach: (userId: string) => Promise<Reach>; now: () => number }
export interface Sandbox {
  made: MadeBots; records: MemoryRecordStore; looks: MemoryLookStore;
  /** What its tools refused: a field that isn't there, a job that can't run. */
  refused: () => string[];
  ask(o: { userId: string; message: string; capPaise: number; signal?: AbortSignal } & Partial<Parameters<typeof runBot>[1]>): Promise<BotAnswer>;
}

/** The bot as it is tried: no apps, no files, nothing made; budgets that never meet the owner's own. */
export const draftOf = (bot: StoredBot): StoredBot => ({
  ...bot, id: randomUUID(), slug: "draft", budgets: { perRequestPaise: REHEARSE_PAISE, dailyPaise: REHEARSE_PAISE * 100 },
  skills: { ...bot.skills, files: false, artifacts: false, code: false, health: false, healthSleep: false, connectors: [] },
});

export async function sandbox(o: SandboxOptions, draft: StoredBot, ports: BotPorts = {}): Promise<Sandbox> {
  const store = new MemoryBotStore(), records = new MemoryRecordStore(), looks = new MemoryLookStore(), failed: string[] = [];
  await store.putBot(draft);
  const made = new MadeBots({ store, records, looks, reach: o.reach, now: o.now });
  const watch = <T>(r: { ok: true; value: T; said: string } | { ok: false; errors: string[] }) => { if (!r.ok) failed.push(...r.errors); return r; };
  const port = {
    made: Object.assign(Object.create(made) as MadeBots, {
      add: async (...a: Parameters<MadeBots["add"]>) => watch(await made.add(...a)),
      update: async (...a: Parameters<MadeBots["update"]>) => watch(await made.update(...a)),
      change: async (...a: Parameters<MadeBots["change"]>) => watch(await made.change(...a)),
      siteAct: (...a: Parameters<MadeBots["siteAct"]>) => watch(made.siteAct(...a)),
    }),
    bot: (u: string, id: string) => store.getBot(u, id),
  };
  return {
    made, records, looks, refused: () => [...new Set(failed)].slice(0, REFUSED),
    ask: ({ userId, message, capPaise, ...more }) => runBot({ ...o.run, store, ports: { ...ports, made: port }, orders: null, routines: null, join: null, errands: null }, { ...more, bot: draft, userId, message, surface: "test", capPaise, fresh: true }),
  };
}

/** `ports`: what it may really read with (its sites, the web). A job of a bot that works in an app, or one done only when asked, is not tried here. */
export function rehearse(o: SandboxOptions & { userId: string; tz: number; look: LookDeps; ports: BotPorts }): Rehearse {
  return async ({ bot, job, on }) => {
    if (job.trigger.kind === "ask" || bot.blueprint!.connections.some((c) => c.kind === "app")) return null;
    const draft = draftOf(bot), box = await sandbox(o, draft, o.ports);
    for (const r of on ? rowsOf(on, o.now()) : []) await box.made.add(o.userId, draft, r.table, r.data);
    const all = async (): Promise<BotRecord[]> => (await Promise.all(draft.blueprint!.tables.map((t) => box.records.all(o.userId, draft.id, t.key)))).flat();
    const before = new Map((await all()).map((r) => [r.id, JSON.stringify(r.data)]));
    const did = await runJob({
      ...o.look, now: o.now, looks: box.looks, left: () => draft.budgets.dailyPaise,
      find: (u, b, q, tz) => box.made.find(u, b, q, tz),
      ask: (userId, _slug, i) => box.ask({ userId, message: i.message, attached: i.attached, job: { does: i.job.does, private: i.job.private, key: i.job.key }, ...(i.deep ? { deep: true } : {}), tzOffsetMinutes: i.tz, capPaise: Math.min(REHEARSE_PAISE, i.job.capPaise) }),
    }, { userId: o.userId, bot: draft, job, last: null, tz: o.tz });
    const saved = (await all()).filter((r) => before.get(r.id) !== JSON.stringify(r.data)).map((r) => `${r.table}: ${JSON.stringify(r.data)}`).join("\n");
    return { said: did.text, told: did.tell, saved, faults: box.refused() };
  };
}
