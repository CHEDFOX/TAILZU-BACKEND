/**
 * WHAT A MADE BOT DOES WITH ITS BLUEPRINT: its rows, changing itself, its jobs, and things to do on a site — for its tools, its screen
 * and its routes alike, so all three hold to the same checks.
 *
 *   rows      list / add / update / remove, each row checked against its table's fields (records.ts), a table capped
 *   change    one change to the bot (a field, a table, a job, a rule, a number on its screen), checked whole before it is
 *             kept, and said back in one line
 *   jobs      every job that runs by itself is a routine (src/routines): made, paused, changed or removed with the job
 *   siteAct   a thing to do on a site it may act on, sealed for the phone, where X0 does it while the person watches
 *             (sites/act); nothing runs until they tap
 */
import { myTz } from "../../clock/clock.js";
import { scheduleWords, type Schedule } from "../../routines/words.js";
import type { Routines } from "../../routines/service.js";
import type { BotStore } from "../store.js";
import type { StoredBot } from "../types.js";
import { checkBlueprint, EMPTY_BLUEPRINT, readBlueprint, type Blueprint, type Field, type Job, type Metric, type Table } from "./types.js";
import { cleanRecord, roomFor, summarise, type BotRecord, type RecordStore } from "./records.js";
import { sealTask } from "../../sites/act/token.js";

export type BlueprintChange =
  | { op: "add_field"; table: string; field: Field }
  | { op: "remove_field"; table: string; key: string }
  | { op: "add_table"; table: Table }
  | { op: "add_job"; job: Job }
  | { op: "set_job"; key: string; on: boolean }
  | { op: "remove_job"; key: string }
  | { op: "add_rule"; rule: string }
  | { op: "add_metric"; metric: Metric };

export type Done<T> = { ok: true; value: T; said: string } | { ok: false; errors: string[] };

export interface MadeDeps {
  store: BotStore;
  records: RecordStore;
  /** Built after the bots: asked each time. Absent: jobs are kept on the blueprint and never run by themselves. */
  routines?: () => Routines | null;
  now?: () => number;
}

const RULES_MAX = 12;

export class MadeBots {
  private readonly now: () => number;
  constructor(private readonly d: MadeDeps) { this.now = d.now ?? Date.now; }

  // ------------------------------------------------------------------ rows

  async rows(userId: string, bot: StoredBot, table?: string, limit = 50): Promise<BotRecord[]> {
    return this.d.records.list(userId, bot.id, table, limit);
  }

  async add(userId: string, bot: StoredBot, table: string, data: unknown): Promise<Done<BotRecord>> {
    const t = this.table(bot, table);
    if (!t) return { ok: false, errors: [this.noTable(bot, table)] };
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
    if (!t) return { ok: false, errors: [this.noTable(bot, cur.table)] };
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
    const rows = await this.d.records.list(userId, bot.id, undefined, 500);
    return b.metrics.map((m) => {
      const t = b.tables.find((x) => x.key === m.table);
      const money = m.op === "sum" && t?.fields.find((f) => f.key === m.field)?.type === "money";
      return { label: m.label, value: summarise(rows, m), money };
    });
  }

  // ------------------------------------------------------------------ changing itself

  async change(userId: string, bot: StoredBot, ch: BlueprintChange, tz = myTz()): Promise<Done<StoredBot>> {
    const b: Blueprint = structuredClone(bot.blueprint ?? EMPTY_BLUEPRINT);
    let principles = bot.principles;
    let said = "";
    switch (ch.op) {
      case "add_field": {
        const t = b.tables.find((x) => x.key === ch.table);
        if (!t) return { ok: false, errors: [this.noTable(bot, ch.table)] };
        t.fields.push(ch.field);
        said = `${t.name} now keeps ${ch.field.label}.`;
        break;
      }
      case "remove_field": {
        const t = b.tables.find((x) => x.key === ch.table);
        if (!t) return { ok: false, errors: [this.noTable(bot, ch.table)] };
        const f = t.fields.find((x) => x.key === ch.key);
        if (!f) return { ok: false, errors: [`${t.name} has no field ${ch.key}.`] };
        if (t.title === ch.key) return { ok: false, errors: [`${f.label} is what each row of ${t.name} is called by; it stays.`] };
        t.fields = t.fields.filter((x) => x.key !== ch.key);
        b.metrics = b.metrics.filter((m) => !(m.table === t.key && (m.field === ch.key || m.where?.field === ch.key)));
        said = `${t.name} no longer keeps ${f.label}. What was written in it stays on the old rows.`;
        break;
      }
      case "add_table":
        b.tables.push(ch.table);
        said = `It now keeps ${ch.table.name}.`;
        break;
      case "add_job":
        b.jobs.push(ch.job);
        said = `New job: ${ch.job.name}, ${triggerWords(ch.job)}.`;
        break;
      case "set_job": {
        const j = b.jobs.find((x) => x.key === ch.key);
        if (!j) return { ok: false, errors: [`There is no job ${ch.key}.`] };
        j.on = ch.on;
        said = ch.on ? `${j.name} is on again: ${triggerWords(j)}.` : `${j.name} is paused. It won't run until you turn it back on.`;
        break;
      }
      case "remove_job": {
        const j = b.jobs.find((x) => x.key === ch.key);
        if (!j) return { ok: false, errors: [`There is no job ${ch.key}.`] };
        b.jobs = b.jobs.filter((x) => x.key !== ch.key);
        said = `${j.name} is gone.`;
        break;
      }
      case "add_rule": {
        const rule = ch.rule.replace(/\s+/g, " ").trim().slice(0, 200);
        if (!rule) return { ok: false, errors: ["The rule is empty."] };
        if (principles.length >= RULES_MAX) return { ok: false, errors: [`It has ${RULES_MAX} rules, the most it can have. Remove one first.`] };
        principles = [...principles, rule];
        said = `New rule: ${rule}`;
        break;
      }
      case "add_metric":
        b.metrics.push(ch.metric);
        said = `Its screen now shows ${ch.metric.label}.`;
        break;
    }
    const shaped = readBlueprint(b);
    if (!shaped) return { ok: false, errors: ["That change doesn't fit what a bot can be made of."] };
    const problems = checkBlueprint(shaped);
    if (problems.length) return { ok: false, errors: problems };
    const synced = await this.syncJobs(userId, bot, shaped, tz);
    const next = await this.d.store.updateBot(userId, bot.id, { blueprint: synced.blueprint, ...(principles !== bot.principles ? { principles } : {}) }, this.now());
    if (!next) return { ok: false, errors: ["The bot is gone."] };
    return { ok: true, value: next, said: [said, ...synced.notes].join(" ") };
  }

  // ------------------------------------------------------------------ jobs

  /**
   * EVERY JOB THAT RUNS BY ITSELF IS A ROUTINE. A new one is made, a paused one paused, a changed one changed, a removed one
   * removed; a job asked for only on demand has none. What the routines refuse (too many, the same one twice) is said, and the
   * job is kept without one, so nothing pretends to run.
   */
  async syncJobs(userId: string, bot: StoredBot, b: Blueprint, tz = myTz()): Promise<{ blueprint: Blueprint; notes: string[] }> {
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
        if (j.routine && old && old.routine === j.routine) {
          await routines.update(userId, j.routine, { status: j.on ? "on" : "paused", task, schedule: sched, tz });
        } else if (j.on) {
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

  /** A task on a site it may act on, sealed for the phone. An error in words when it may not. */
  siteAct(userId: string, bot: StoredBot, site: string, task: string): Done<{ token: string; site: string }> {
    const host = site.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const may = bot.blueprint?.connections.some((c) => c.kind === "site" && c.may === "act" && c.site.replace(/^www\./, "") === host);
    if (!may) return { ok: false, errors: [`It may not act on ${host}. Its owner can allow it in its settings.`] };
    const sealed = sealTask({ userId, site: host, task, bot: { slug: bot.slug, name: bot.name }, now: this.now() });
    if (!sealed.ok) return { ok: false, errors: [sealed.error] };
    return { ok: true, value: { token: sealed.token, site: host }, said: `Ready to do on ${host}: ${sealed.task.task} It starts when your owner taps the button; it has not been done yet.` };
  }

  // ------------------------------------------------------------------

  private table(bot: StoredBot, key: string): Table | undefined {
    return bot.blueprint?.tables.find((t) => t.key === key);
  }
  private noTable(bot: StoredBot, key: string): string {
    const keys = bot.blueprint?.tables.map((t) => t.key) ?? [];
    return keys.length ? `There is no table ${key}. Its tables: ${keys.join(", ")}.` : "This bot keeps no tables.";
  }
}

/** A row in a few words: its title, then the next two filled fields. */
export function rowWords(t: Table, r: BotRecord): string {
  const title = r.data[t.title];
  const rest = t.fields.filter((f) => f.key !== t.title && r.data[f.key] !== undefined && r.data[f.key] !== null).slice(0, 2)
    .map((f) => `${f.label} ${f.type === "money" ? `₹${Number(r.data[f.key]).toLocaleString("en-IN")}` : String(r.data[f.key])}`);
  return [title !== undefined && title !== null ? String(title) : "a row", ...rest].join(", ");
}

/** The schedule a job runs on, or null for one that only runs when asked. */
export function scheduleOf(j: Job): Schedule | null {
  if (j.trigger.kind === "schedule") return j.trigger.schedule;
  if (j.trigger.kind === "watch") return { every: "hours", minute: 0, hours: j.trigger.hours };
  return null;
}

export function triggerWords(j: Job): string {
  if (j.trigger.kind === "schedule") return scheduleWords(j.trigger.schedule).toLowerCase();
  if (j.trigger.kind === "watch") return `checking ${j.trigger.source} ${j.trigger.hours === 1 ? "every hour" : `every ${j.trigger.hours} hours`}`;
  return "when you ask";
}

/**
 * What the routine asks the bot each time: the job by name and key. The job's own words are on the blueprint the run reads
 * (prompt.ts blueprintWords), so they can be as long as they need and change without the routine changing.
 */
export function routineTask(_bot: Pick<StoredBot, "name">, j: Job): string {
  return `Do your job "${j.name.slice(0, 60)}" (${j.key}) now, as your jobs say.`;
}
