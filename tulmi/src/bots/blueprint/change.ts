/**
 * ONE CHANGE TO A MADE BOT, WORKED OUT BEFORE ANYTHING IS KEPT (service.ts change keeps it).
 *
 *   changed(bot, change, reach)   the blueprint, the rules and the apps as they would be, and the change said in one line; or why not
 *
 * Its owner can change any part of it, in its chat or on its screens: its name, purpose and tone, what it keeps, what it watches and when, whom it tells, its rules,
 * where it works. A thing to look at is named the way people name it ("mysite.com/prices", "gmail"): one it does not work with yet is
 * given to it here (`placed`), so "also watch my other site" is one change and not two. A site is enough: which of its pages matter is found
 * for the job (pages.ts), never asked.
 */
import { LIMITS, type StoredBot } from "../types.js";
import type { Reach } from "./maker.js";
import {
  EMPTY_BLUEPRINT, ConnectionSchema, FieldSchema, JobSchema, MetricSchema, pageUrl, sourceOf, sourceWords, TableSchema, tellOf, TELLS, TriggerSchema,
  type Blueprint, type Connection, type Field, type Job, type Metric, type Table, type Tell, type Trigger,
} from "./types.js";
import { searchSites } from "../../sites/catalog.js";
import { wholeSite } from "./pages.js";
import { tellWords, triggerWords } from "./words.js";

export type BlueprintChange =
  /** What it is called, what it is for, how it talks. */
  | { op: "set_about"; name?: string; purpose?: string; tone?: string }
  | { op: "add_field"; table: string; field: Field }
  | { op: "remove_field"; table: string; key: string }
  | { op: "add_table"; table: Table }
  | { op: "remove_table"; key: string }
  | { op: "add_job"; job: Job }
  /** Any part of a job: what it is called and does, when, what it looks at (none: it looks at nothing any more), whom it tells. */
  | { op: "change_job"; key: string; name?: string; task?: string; schedule?: unknown; sources?: string[]; tell?: string; trigger?: unknown }
  | { op: "set_job"; key: string; on: boolean }
  | { op: "remove_job"; key: string }
  | { op: "add_rule"; rule: string }
  | { op: "remove_rule"; rule: string }
  | { op: "add_metric"; metric: Metric }
  | { op: "remove_metric"; label: string }
  /** An app, a signed-in site or a public page to work with, and what it may do there; and one to leave alone from now on. */
  | { op: "connect"; to: string; may?: "read" | "change" }
  | { op: "disconnect"; from: string };

export interface About { name?: string; purpose?: string; tone?: string }
export type Changed = { ok: true; blueprint: Blueprint; principles: string[]; connectors: string[]; about: About; said: string } | { ok: false; errors: string[] };

const no = (...errors: string[]): { ok: false; errors: string[] } => ({ ok: false, errors });
const oneLine = (s: unknown, n: number): string => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const isAre = (names: readonly string[]): string => (names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export const noTable = (b: Blueprint | undefined, key: string): string => {
  const keys = b?.tables.map((t) => t.key) ?? [];
  return keys.length ? `There is no table ${key}. Its tables: ${keys.join(", ")}.` : "This bot keeps no tables.";
};

export function changed(bot: Pick<StoredBot, "blueprint" | "principles" | "skills">, ch: BlueprintChange, reach: Reach): Changed {
  const b: Blueprint = structuredClone(bot.blueprint ?? EMPTY_BLUEPRINT);
  let principles = [...bot.principles];
  const about: About = {};
  const had = appsOf(b);
  const done = (said: string): Changed => {
    const has = appsOf(b);
    return { ok: true, blueprint: b, principles, connectors: [...new Set([...bot.skills.connectors.filter((id) => !had.includes(id) || has.includes(id)), ...has])], about, said };
  };
  const jobOf = (key: string): Job | undefined => b.jobs.find((x) => x.key === key) ?? b.jobs.find((x) => x.name.toLowerCase() === key.toLowerCase());
  const noJob = (key: string) => no(b.jobs.length ? `There is no job ${key}. Its jobs: ${b.jobs.map((j) => j.key).join(", ")}.` : "This bot has no jobs.");

  switch (ch.op) {
    case "set_about": {
      for (const k of ["name", "purpose", "tone"] as const) {
        const v = oneLine(ch[k], 400);
        if (!v) continue;
        if (v.length > LIMITS[k]) return no(`Its ${k} can be ${LIMITS[k]} characters at most. Say it shorter.`);
        about[k] = v;
      }
      const set = [...(about.name ? [`It is called ${about.name} now.`] : []), ...(about.purpose ? [`What it is for now: ${about.purpose}`] : []), ...(about.tone ? [`It talks like this now: ${about.tone}.`] : [])];
      return set.length ? done(set.join(" ")) : no("Say the new name, purpose or tone.");
    }
    case "add_field": {
      const t = b.tables.find((x) => x.key === ch.table);
      if (!t) return no(noTable(bot.blueprint, ch.table));
      const f = FieldSchema.safeParse(ch.field);
      if (!f.success) return no("That is not a field a table can have.");
      t.fields.push(f.data);
      return done(`${t.name} now keeps ${f.data.label}.`);
    }
    case "remove_field": {
      const t = b.tables.find((x) => x.key === ch.table);
      if (!t) return no(noTable(bot.blueprint, ch.table));
      const f = t.fields.find((x) => x.key === ch.key);
      if (!f) return no(`${t.name} has no field ${ch.key}.`);
      if (t.title === ch.key) return no(`${f.label} is what each row of ${t.name} is called by; it stays.`);
      t.fields = t.fields.filter((x) => x.key !== ch.key);
      // Without one of them, two rows are no longer known to be the same thing.
      if (t.same?.includes(ch.key)) delete t.same;
      b.metrics = b.metrics.filter((m) => !(m.table === t.key && (m.field === ch.key || m.where?.field === ch.key)));
      return done(`${t.name} no longer keeps ${f.label}. What was written in it stays on the old rows.`);
    }
    case "add_table": {
      const t = TableSchema.safeParse(ch.table);
      if (!t.success) return no("That is not a table it can keep.");
      b.tables.push(t.data);
      return done(`It now keeps ${t.data.name}.`);
    }
    case "remove_table": {
      const t = b.tables.find((x) => x.key === ch.key);
      if (!t) return no(noTable(bot.blueprint, ch.key));
      b.tables = b.tables.filter((x) => x !== t);
      b.metrics = b.metrics.filter((m) => m.table !== t.key);
      return done(`It no longer keeps ${t.name}. The rows are not deleted: a table with the same key has them again.`);
    }
    case "add_job": {
      const j = JobSchema.safeParse(ch.job);
      if (!j.success) return no(`That is not a job it can have: ${j.error.issues.slice(0, 2).map((i) => i.message).join("; ")}.`);
      const job = j.data as Job;
      // How it is done is worked out by X0 and held to its checks (think.ts), never handed in.
      delete job.flow;
      const p = job.trigger.kind === "watch" ? placed(b, job.trigger.sources, reach) : null;
      if (p && !p.ok) return p;
      if (p && job.trigger.kind === "watch") job.trigger.sources = p.sources;
      b.jobs.push(job);
      return done(`New job: ${job.name}, ${triggerWords(job)}. ${tellWords(tellOf(b, job))}`);
    }
    case "change_job": {
      const j = jobOf(ch.key);
      if (!j) return noJob(ch.key);
      if (ch.name !== undefined && oneLine(ch.name, 60)) j.name = oneLine(ch.name, 60);
      if (ch.task !== undefined && oneLine(ch.task, 600)) j.task = oneLine(ch.task, 600);
      if (ch.tell !== undefined) {
        if (!(TELLS as readonly string[]).includes(ch.tell)) return no(`tell is one of ${TELLS.join(", ")}.`);
        j.tell = ch.tell as Tell;
      }
      if (ch.trigger !== undefined || ch.schedule !== undefined || ch.sources !== undefined) {
        const t = TriggerSchema.safeParse(ch.trigger ?? nextTrigger(j.trigger, ch));
        if (!t.success) return no(`That time could not be read: ${t.error.issues[0]?.message ?? "say it as every day, some weekdays, or every so many hours"}.`);
        j.trigger = t.data as Trigger;
        if (j.trigger.kind === "watch") {
          const p = placed(b, j.trigger.sources, reach);
          if (!p.ok) return p;
          j.trigger.sources = p.sources;
        }
      }
      return done(`${j.name} is now ${triggerWords(j)}. ${tellWords(tellOf(b, j))}`);
    }
    case "set_job": {
      const j = jobOf(ch.key);
      if (!j) return noJob(ch.key);
      j.on = ch.on;
      return done(ch.on ? `${j.name} is on again: ${triggerWords(j)}.` : `${j.name} is paused. It won't run until you turn it back on.`);
    }
    case "remove_job": {
      const j = jobOf(ch.key);
      if (!j) return noJob(ch.key);
      b.jobs = b.jobs.filter((x) => x !== j);
      return done(`${j.name} is gone.`);
    }
    case "add_rule": {
      const rule = oneLine(ch.rule, 400);
      if (!rule) return no("The rule is empty.");
      if (rule.length > LIMITS.rule) return no(`A rule can be ${LIMITS.rule} characters at most. Say it shorter.`);
      if (principles.length >= LIMITS.rules) return no(`It has ${LIMITS.rules} rules, the most it can have. Remove one first.`);
      principles.push(rule);
      return done(`New rule: ${rule}`);
    }
    case "remove_rule": {
      const want = oneLine(ch.rule, 200).toLowerCase();
      const hit = principles.find((r) => r.toLowerCase() === want) ?? (want.length >= 4 ? principles.find((r) => r.toLowerCase().includes(want)) : undefined);
      if (!hit) return no(principles.length ? `It has no such rule. Its rules: ${principles.join(" | ")}` : "It has no rules.");
      principles = principles.filter((r) => r !== hit);
      return done(`Rule removed: ${hit}`);
    }
    case "add_metric": {
      const m = MetricSchema.safeParse(ch.metric);
      if (!m.success) return no("That is not a number its screen can show.");
      b.metrics.push(m.data);
      return done(`Its screen now shows ${m.data.label}.`);
    }
    case "remove_metric": {
      const m = b.metrics.find((x) => x.label.toLowerCase() === oneLine(ch.label, 60).toLowerCase());
      if (!m) return no("Its screen shows no such number.");
      b.metrics = b.metrics.filter((x) => x !== m);
      return done(`Its screen no longer shows ${m.label}.`);
    }
    case "connect": {
      const p = placed(b, [ch.to], reach);
      if (!p.ok) return p;
      const c = b.connections.find((x) => sourceOf(x) === p.sources[0])!;
      if (c.kind === "app" && ch.may) c.may = ch.may;
      if (c.kind === "site" && ch.may) c.may = ch.may === "change" ? "act" : "read";
      const app = c.kind === "app" ? reach.apps.find((a) => a.id === c.id) : undefined;
      const does = c.kind === "page" ? (wholeSite(c.url) ? "read the site, and finds its pages by itself" : "read the page") : c.may === "read" ? "read there" : "read there, and change things once you say yes";
      return done(`It now works with ${app?.name ?? sourceWords(sourceOf(c))}: it may ${does}.${app && !app.connected ? ` ${app.name} is not connected yet.` : ""}`);
    }
    case "disconnect": {
      const c = named(b, ch.from, reach);
      if (!c) return no(b.connections.length ? `It does not work with ${oneLine(ch.from, 80)}. It works with: ${b.connections.map((x) => sourceWords(sourceOf(x))).join(", ")}.` : "It works with nothing yet.");
      const source = sourceOf(c), lost: string[] = [];
      b.connections = b.connections.filter((x) => x !== c);
      b.jobs = b.jobs.filter((j) => {
        if (j.trigger.kind !== "watch" || !j.trigger.sources.includes(source)) return true;
        j.trigger.sources = j.trigger.sources.filter((s) => s !== source);
        if (!j.trigger.sources.length) lost.push(j.name);
        return j.trigger.sources.length > 0;
      });
      return done(`It no longer works with ${sourceWords(source)}.${lost.length ? ` ${isAre(lost)} looked at nothing else, so ${lost.length > 1 ? "they are" : "it is"} gone too.` : ""}`);
    }
  }
}

const appsOf = (b: Blueprint): string[] => b.connections.flatMap((c) => (c.kind === "app" ? [c.id] : []));

/** A job's trigger with a new time, or new things to look at, the rest as it was. */
function nextTrigger(t: Trigger, ch: { schedule?: unknown; sources?: string[] }): unknown {
  const sources = ch.sources ?? (t.kind === "watch" ? t.sources : []);
  const schedule = ch.schedule ?? (t.kind === "ask" ? { every: "hours", minute: 0, hours: 2 } : t.schedule);
  return sources.length ? { kind: "watch", sources, schedule } : { kind: "schedule", schedule };
}

const bare = (s: string): string => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");

/** One of its connections, by the way it is named: its id, its host, its address, an app's name. */
function named(b: Blueprint, said: string, reach: Reach): Connection | undefined {
  const w = bare(said);
  return b.connections.find((c) => bare(sourceOf(c)) === w || (c.kind === "app" && reach.apps.some((a) => a.id === c.id && a.name.toLowerCase() === w)));
}

/** The address of a well-known site, said by its name ("Flipkart"). Only a whole name: a guess would be somebody else's site. */
function knownSite(said: string): string | null {
  const letters = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, ""), w = letters(said);
  const e = w.length < 2 || said.includes(".") ? undefined : searchSites(said, 1)[0];
  return e && (letters(e.name) === w || letters(e.host.split(".")[0]!) === w) ? e.host : null;
}

/** The things a job looks at, each one of its connections: one it does not have yet is added, when it is an app, a site they are signed in to, or a web page. */
export function placed(b: Blueprint, sources: readonly string[], reach: Reach): { ok: true; sources: string[] } | { ok: false; errors: string[] } {
  const out: string[] = [], errors: string[] = [];
  for (const said of sources) {
    let c = named(b, said, reach);
    if (!c) {
      const w = bare(said), app = reach.apps.find((a) => a.id === w || a.name.toLowerCase() === w), known = knownSite(said);
      const site = reach.sites.find((s) => bare(s) === w || s === known), url = pageUrl(known ?? said);
      const add = app ? { kind: "app", id: app.id, may: "read" } : site ? { kind: "site", site: bare(site), may: "read" } : url ? { kind: "page", url } : null;
      const parsed = add ? ConnectionSchema.safeParse(add) : null;
      if (!parsed?.success) { errors.push(`${oneLine(said, 80)} is not an app or a site X0 knows by that name. Give its address, like mysite.com.`); continue; }
      c = parsed.data;
      b.connections.push(c);
    }
    if (!out.includes(sourceOf(c))) out.push(sourceOf(c));
  }
  return errors.length ? { ok: false, errors } : { ok: true, sources: out };
}
