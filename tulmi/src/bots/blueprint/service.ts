/**
 * WHAT A MADE BOT DOES WITH ITS BLUEPRINT: its rows, changing itself, its jobs, and things to do on a site — for its tools, its screen
 * and its routes alike, so all three hold to the same checks.
 *
 *   rows      list / add / update / remove, each row checked against its table's fields (records.ts), a table capped
 *   change    one change to any part of the bot (change.ts), checked whole before it is kept, and said back in one line
 *   jobs      every job that runs by itself is a routine (src/routines): made, paused, changed or removed with the job
 *   siteAct   a thing to do on a site it may act on, sealed for the phone, where X0 does it while the person watches
 *             (sites/act); nothing runs until they tap
 */
import { myTz } from "../../clock/clock.js";
import type { Routines } from "../../routines/service.js";
import type { BotStore } from "../store.js";
import type { StoredBot } from "../types.js";
import { changed, noTable, type BlueprintChange } from "./change.js";
import { foundWords } from "./jobRun.js";
import type { LookStore } from "./looks.js";
import type { Reach } from "./maker.js";
import { BLUEPRINT_LIMITS, checkBlueprint, EMPTY_BLUEPRINT, readBlueprint, type Blueprint, type Job, type Table } from "./types.js";
import { ask, checkQuery, foundText, type Found, type Query } from "./query.js";
import { unplanned } from "./flow.js";
import { scheduleOf } from "./words.js";
import { cleanRecord, roomFor, summarise, type BotRecord, type RecordStore } from "./records.js";
import { sealTask } from "../../sites/act/token.js";

export type Done<T> = { ok: true; value: T; said: string } | { ok: false; errors: string[] };

export interface MadeDeps {
  store: BotStore;
  records: RecordStore;
  /** Built after the bots: asked each time. Absent: jobs are kept on the blueprint and never run by themselves. */
  routines?: () => Routines | null;
  /** What its checks saw and found (looks.ts). */
  looks?: LookStore;
  /** The apps there are and the sites they are signed in to: what a change may give it to work with. */
  reach?: (userId: string) => Promise<Reach>;
  now?: () => number;
  /** It was changed: what no longer holds of its ways of working is worked out again (thinker.ts). */
  onChange?: (userId: string, bot: StoredBot) => void;
}

/** The changes every job's way of working rests on (flow.ts), whichever job they were said about. */
const MOVES_ALL: ReadonlySet<string> = new Set(["add_rule", "remove_rule", "connect", "disconnect"]);
/** The changes that may name an app, a site or a page. */
const NAMES_THINGS: ReadonlySet<string> = new Set(["add_job", "change_job", "connect", "disconnect"]);
const NO_REACH: Reach = { apps: [], sites: [] };

/** Which part of it is full, in words. */
function tooMany(b: Blueprint): string | null {
  const over = (["tables", "jobs", "metrics", "connections"] as const).find((k) => b[k].length > BLUEPRINT_LIMITS[k]);
  if (over) return `A bot can have ${BLUEPRINT_LIMITS[over]} ${over === "connections" ? "things it works with" : over === "metrics" ? "numbers on its screen" : over}, the most there can be. Remove one first.`;
  const t = b.tables.find((x) => x.fields.length > BLUEPRINT_LIMITS.fields);
  return t ? `${t.name} can keep ${BLUEPRINT_LIMITS.fields} things about each row, the most there can be.` : null;
}

export class MadeBots {
  private readonly now: () => number;
  constructor(private readonly d: MadeDeps) { this.now = d.now ?? Date.now; }

  // ------------------------------------------------------------------ rows

  async rows(userId: string, bot: StoredBot, table?: string, limit = 50): Promise<BotRecord[]> {
    return this.d.records.list(userId, bot.id, table, limit);
  }

  /** Every row of one table, newest first. */
  every(userId: string, bot: Pick<StoredBot, "id">, table: string): Promise<BotRecord[]> { return this.d.records.all(userId, bot.id, table); }

  /** A question about its rows, answered by code over every one of them (query.ts). */
  async find(userId: string, bot: Pick<StoredBot, "id" | "blueprint">, q: Query, tz = myTz()): Promise<Done<Found>> {
    const t = bot.blueprint?.tables.find((x) => x.key === q.table);
    const errors = checkQuery(bot.blueprint ?? EMPTY_BLUEPRINT, q);
    if (!t || errors.length) return { ok: false, errors: t ? errors : [noTable(bot.blueprint, q.table)] };
    const f = ask(t, await this.d.records.all(userId, bot.id, t.key), q, { now: this.now(), tz });
    return { ok: true, value: f, said: foundText(t, q, f) };
  }

  /** The row that is the same thing as this one already (types.ts Table.same), or null. */
  async twin(userId: string, bot: Pick<StoredBot, "id" | "blueprint">, table: string, data: unknown): Promise<BotRecord | null> {
    const t = bot.blueprint?.tables.find((x) => x.key === table), c = t?.same ? cleanRecord(t, data, { partial: true }) : null;
    if (!t?.same || !c?.ok || t.same.some((k) => c.data[k] === undefined || c.data[k] === null)) return null;
    const as = (v: unknown): string => String(v ?? "").trim().toLowerCase();
    return (await this.d.records.all(userId, bot.id, table)).find((r) => t.same!.every((k) => as(r.data[k]) === as(c.data[k]))) ?? null;
  }

  async add(userId: string, bot: StoredBot, table: string, data: unknown): Promise<Done<BotRecord>> {
    const t = this.table(bot, table);
    if (!t) return { ok: false, errors: [noTable(bot.blueprint, table)] };
    const c = cleanRecord(t, data);
    if (!c.ok) return c;
    if (!(await roomFor(this.d.records, userId, bot.id, t.key))) return { ok: false, errors: [`${t.name} is full. Remove some rows first.`] };
    const r = await this.d.records.add(userId, bot.id, t.key, c.data, this.now());
    return { ok: true, value: r, said: `Added to ${t.name}: ${rowWords(t, r)}.` };
  }

  async update(userId: string, bot: StoredBot, id: string, data: unknown): Promise<Done<BotRecord>> {
    const cur = await this.d.records.get(userId, bot.id, id);
    if (!cur) return { ok: false, errors: ["There is no such row."] };
    const t = this.table(bot, cur.table);
    if (!t) return { ok: false, errors: [noTable(bot.blueprint, cur.table)] };
    const c = cleanRecord(t, data, { partial: true });
    if (!c.ok) return c;
    const r = await this.d.records.update(userId, bot.id, id, c.data, this.now());
    return r ? { ok: true, value: r, said: `Changed in ${t.name}: ${rowWords(t, r)}.` } : { ok: false, errors: ["There is no such row."] };
  }

  async remove(userId: string, bot: StoredBot, id: string): Promise<Done<true>> {
    const cur = await this.d.records.get(userId, bot.id, id);
    if (!cur) return { ok: false, errors: ["There is no such row."] };
    const t = this.table(bot, cur.table);
    await this.d.records.remove(userId, bot.id, id);
    return { ok: true, value: true, said: `Removed from ${t?.name ?? cur.table}: ${t ? rowWords(t, cur) : cur.id}.` };
  }

  /** Each of its numbers, worked out from its rows now. */
  async numbers(userId: string, bot: StoredBot): Promise<Array<{ label: string; value: number; money: boolean }>> {
    const b = bot.blueprint;
    if (!b?.metrics.length) return [];
    const rows = (await Promise.all([...new Set(b.metrics.map((m) => m.table))].map((t) => this.d.records.all(userId, bot.id, t)))).flat();
    return b.metrics.map((m) => {
      const t = b.tables.find((x) => x.key === m.table);
      const money = m.op === "sum" && t?.fields.find((f) => f.key === m.field)?.type === "money";
      return { label: m.label, value: summarise(rows, m), money };
    });
  }

  // ------------------------------------------------------------------ changing itself

  async change(userId: string, bot: StoredBot, ch: BlueprintChange, tz = myTz()): Promise<Done<StoredBot>> {
    const c = changed(bot, ch, NAMES_THINGS.has(ch.op) ? await this.reach(userId) : NO_REACH);
    if (!c.ok) return c;
    const shaped = readBlueprint(c.blueprint);
    if (!shaped) return { ok: false, errors: [tooMany(c.blueprint) ?? "That change doesn't fit what a bot can be made of."] };
    const problems = checkBlueprint(shaped);
    if (problems.length) return { ok: false, errors: problems };
    if (MOVES_ALL.has(ch.op) || c.about.purpose) unplanned(shaped);
    const synced = await this.syncJobs(userId, bot, shaped, tz, ch.op === "set_job" || ch.op === "change_job" ? ch.key : "");
    const next = await this.d.store.updateBot(userId, bot.id, {
      blueprint: synced.blueprint,
      ...(ch.op === "add_rule" || ch.op === "remove_rule" ? { principles: c.principles } : {}),
      // What it is for changed: the brief a router picks it by (bots/brief.ts) was about the old one.
      ...c.about, ...(c.about.purpose ? { brief: null } : {}),
      ...(c.connectors.join() !== bot.skills.connectors.join() ? { skills: { ...bot.skills, connectors: c.connectors } } : {}),
    }, this.now());
    if (!next) return { ok: false, errors: ["The bot is gone."] };
    // What a job that is gone saw, and what was seen of a thing nothing looks at any more.
    for (const old of bot.blueprint?.jobs ?? []) {
      const j = synced.blueprint.jobs.find((x) => x.key === old.key), was = old.trigger.kind === "watch" ? old.trigger.sources : [];
      if (!j) await this.d.looks?.forget(userId, bot.id, old.key).catch(() => undefined);
      else for (const src of was) if (j.trigger.kind !== "watch" || !j.trigger.sources.includes(src)) await this.d.looks?.forget(userId, bot.id, old.key, src).catch(() => undefined);
    }
    this.d.onChange?.(userId, next);
    return { ok: true, value: next, said: [c.said, ...synced.notes].join(" ") };
  }

  private async reach(userId: string): Promise<Reach> {
    return (await this.d.reach?.(userId).catch(() => null)) ?? NO_REACH;
  }

  /** A page behind a sign-in its checks are to look at from now on, found by the bot itself (tools.ts site_open). */
  async keepPage(userId: string, bot: StoredBot, site: string, url: string): Promise<boolean> {
    const b = structuredClone(bot.blueprint ?? EMPTY_BLUEPRINT);
    const c = b.connections.find((x) => x.kind === "site" && x.site === site);
    if (!c || c.kind !== "site" || c.pages?.includes(url)) return !!c;
    if ((c.pages?.length ?? 0) >= BLUEPRINT_LIMITS.pages) return false;
    c.pages = [...(c.pages ?? []), url];
    return !!(await this.d.store.updateBot(userId, bot.id, { blueprint: b }, this.now()));
  }

  /** What its jobs found lately, as it is told in its chat (jobRun.ts). */
  async found(userId: string, bot: Pick<StoredBot, "id" | "blueprint">, tz = myTz()): Promise<string> {
    return bot.blueprint && this.d.looks ? foundWords(this.d.looks, userId, bot.id, bot.blueprint, tz, this.now()) : "";
  }

  // ------------------------------------------------------------------ jobs

  /**
   * EVERY JOB THAT RUNS BY ITSELF IS A ROUTINE. A new one is made, a paused one paused, a changed one changed, a removed one
   * removed; a job asked for only on demand has none. What the routines refuse (too many, the same one twice) is said, and the
   * job is kept without one, so nothing pretends to run. `about`: the job the change is about. Only that one is turned on by it: another
   * that stopped itself after failing stays stopped when a rule is added.
   */
  async syncJobs(userId: string, bot: StoredBot, b: Blueprint, tz = myTz(), about?: string): Promise<{ blueprint: Blueprint; notes: string[] }> {
    const routines = this.d.routines?.() ?? null;
    const out = structuredClone(b);
    const notes: string[] = [];
    if (!routines) return { blueprint: out, notes };
    const before = bot.blueprint?.jobs ?? [];
    // Jobs that are gone, or no longer run by themselves: their routines go.
    for (const old of before) {
      const now = out.jobs.find((j) => j.key === old.key);
      if (old.routine && (!now || now.trigger.kind === "ask")) await routines.remove(userId, old.routine).catch(() => undefined);
    }
    for (const j of out.jobs) {
      const sched = scheduleOf(j);
      if (!sched) { delete j.routine; continue; }
      const old = before.find((x) => x.key === j.key);
      const task = routineTask(bot, j);
      try {
        // A routine deleted on its own leaves its job without one: it is made again, not lost.
        const kept = j.routine && old && old.routine === j.routine
          ? await routines.update(userId, j.routine, { ...(about === undefined || j.key === about || j.name.toLowerCase() === about.toLowerCase() || old.on !== j.on ? { status: j.on ? "on" : "paused" } : {}), task, schedule: sched, tz }).then(() => true, (err: unknown) => { if ((err as { status?: unknown } | null)?.status === 404) return false; throw err; })
          : false;
        if (!kept) delete j.routine;
        if (!kept && j.on) {
          const r = await routines.create(userId, { task, schedule: sched, tz, bot: bot.slug });
          j.routine = r.id;
        }
      } catch (err) {
        const m = (err as { message?: unknown } | null)?.message;
        notes.push(`${j.name} couldn't be set to run by itself: ${typeof m === "string" ? m : "try again later"}`);
        delete j.routine;
      }
    }
    return { blueprint: out, notes };
  }

  // ------------------------------------------------------------------ steps on a site

  /** A task on a site it may act on, sealed for the phone, and what comes after it on others it may act on. An error in words when it may not. */
  siteAct(userId: string, bot: StoredBot, site: string, task: string, then: ReadonlyArray<{ site: string; task: string }> = []): Done<{ token: string; site: string }> {
    const hostOf = (s: string): string => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const host = hostOf(site), next = then.map((n) => ({ site: hostOf(n.site), task: n.task }));
    const no = [host, ...next.map((n) => n.site)].find((h) => !bot.blueprint?.connections.some((c) => c.kind === "site" && c.may === "act" && c.site.replace(/^www\./, "") === h));
    if (no !== undefined) return { ok: false, errors: [`It may not act on ${no}. Its owner can allow it in its settings.`] };
    const sealed = sealTask({ userId, site: host, task, ...(next.length ? { next } : {}), bot: { slug: bot.slug, name: bot.name }, now: this.now() });
    if (!sealed.ok) return { ok: false, errors: [sealed.error] };
    return { ok: true, value: { token: sealed.token, site: host }, said: `Ready to do on ${host}: ${sealed.task.task} ${next.length ? `Then, by itself, on ${next.map((n) => n.site).join(", then ")}. ` : ""}It starts when your owner taps the button; it has not been done yet.` };
  }

  // ------------------------------------------------------------------

  private table(bot: StoredBot, key: string): Table | undefined {
    return bot.blueprint?.tables.find((t) => t.key === key);
  }
}

/** A row in a few words: its title, then the next two filled fields. */
export function rowWords(t: Table, r: BotRecord): string {
  const title = r.data[t.title];
  const rest = t.fields.filter((f) => f.key !== t.title && r.data[f.key] !== undefined && r.data[f.key] !== null).slice(0, 2)
    .map((f) => `${f.label} ${f.type === "money" ? `₹${Number(r.data[f.key]).toLocaleString("en-IN")}` : String(r.data[f.key])}`);
  return [title !== undefined && title !== null ? String(title) : "a row", ...rest].join(", ");
}

/**
 * What the routine asks the bot each time: the job by name and key. The job's own words are on the blueprint the run reads
 * (words.ts blueprintWords), so they can be as long as they need and change without the routine changing.
 */
export function routineTask(_bot: Pick<StoredBot, "name">, j: Job): string {
  return `Do your job "${j.name.slice(0, 60)}" (${j.key}) now, as your jobs say.`;
}
