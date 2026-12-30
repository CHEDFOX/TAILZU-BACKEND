/**
 * A BOT'S BLUEPRINT: WHAT A BOT SOMEBODY MADE IS BUILT FROM, SO IT CAN BE ANY KIND OF BOT.
 *
 *   tables       its own data: an inventory, expenses, a reading list — each a few typed fields (records.ts keeps the rows)
 *   connections  the apps and signed-in sites it works in, and what it may do there (read, or change/act — always asking first),
 *                and the public sites and pages it looks at (its owner's own site, a shop's page), which need no sign-in
 *   jobs         what it does by itself: a task, what starts it (a schedule, or keeping an eye on some of its connections at the
 *                times it is given), and when its owner is told; each job is a routine underneath (service.ts syncJobs), so it runs,
 *                logs and pauses the way every routine does
 *   metrics      the numbers its screen leads with: a count, or a sum of a money or number field, optionally of some rows only
 *   flow, study  how each job is done and what X0 took the owner to want, worked out by itself after the bot is made (think.ts, flow.ts)
 *
 * The maker writes it (maker.ts), the checks hold it (check below), the run gives the bot tools for it (tools.ts), and the screen
 * is drawn from it (screens/bots/blueprintPage.ts). Nothing here is free text that reaches a model as instructions except the
 * jobs' tasks and the names, which are the owner's own words about their own bot.
 */
import { z } from "zod";
import { readSchedule, type Schedule } from "../../routines/words.js";
import { publicHost } from "../../sites/gate.js";
import { myTz } from "../../clock/clock.js";
import { FlowSchema } from "./flow.js";

export const FIELD_TYPES = ["text", "number", "money", "date", "choice", "yesno"] as const;

export const BLUEPRINT_LIMITS = { tables: 4, fields: 12, jobs: 10, metrics: 4, connections: 12, options: 12, records: 2000, pages: 6 } as const;

const key = z.string().min(1).max(40).regex(/^[a-z][a-z0-9_]*$/, "a key is lower case letters, digits and _");
const label = z.string().trim().min(1).max(60);

export const FieldSchema = z.object({
  key, label, type: z.enum(FIELD_TYPES),
  options: z.array(z.string().trim().min(1).max(40)).max(BLUEPRINT_LIMITS.options).optional(),
  required: z.boolean().optional(),
}).strict();
export type Field = z.infer<typeof FieldSchema>;

export const TableSchema = z.object({
  key, name: label,
  fields: z.array(FieldSchema).min(1).max(BLUEPRINT_LIMITS.fields),
  /** The field a row is called by on the screen. */
  title: key,
  /** The fields that, taken together, say two rows are the same thing: a job never writes one down twice (tools.ts rows_add). */
  same: z.array(key).min(1).max(4).optional(),
}).strict();
export type Table = z.infer<typeof TableSchema>;

export const ConnectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app"), id: z.string().min(1).max(80), may: z.enum(["read", "change"]) }).strict(),
  z.object({
    kind: z.literal("site"), site: z.string().min(3).max(80), may: z.enum(["read", "act"]),
    /** Pages it was told to look at too (tools.ts site_open). None: the ones its jobs need are found for each (pages.ts). */
    pages: z.array(z.string().max(500)).max(BLUEPRINT_LIMITS.pages).optional(),
  }).strict(),
  z.object({ kind: z.literal("page"), url: z.string().min(4).max(500).transform((v, ctx) => {
    const u = pageUrl(v);
    if (!u) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a page is a public web address" }); return z.NEVER; }
    return u;
  }) }).strict(),
]);
export type Connection = z.infer<typeof ConnectionSchema>;

/** A public web address as it is kept: https, no name or password in it, no place on the page. Null when it is none. */
export function pageUrl(v: unknown): string | null {
  const raw = typeof v === "string" ? v.trim() : "";
  if (!raw || /\s/.test(raw)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || !publicHost(u.hostname)) return null;
    u.protocol = "https:";
    u.hash = "";
    return u.href.length <= 500 ? u.href : null;
  } catch { return null; }
}

/** What a job names a connection by: an app's id, a site's host, a page's address. */
export const sourceOf = (c: Connection): string => (c.kind === "app" ? c.id : c.kind === "site" ? c.site : c.url);

/** A connection as it is said: an app's id, "mysite.com", "mysite.com/prices". */
export const sourceWords = (source: string): string => {
  if (!/^https?:\/\//.test(source)) return source;
  const u = new URL(source);
  return `${u.hostname.replace(/^www\./, "")}${`${u.pathname}${u.search}`.replace(/\/$/, "")}`;
};

const ScheduleSchema = z.unknown().transform((v, ctx) => {
  const s = readSchedule(v, Date.now(), myTz());
  if (!s) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a schedule is every day, weekdays, some weekdays, a day of the month, or every so many hours or minutes" }); return z.NEVER; }
  return s;
});

export const TriggerSchema = z.preprocess(watchOf, z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("schedule"), schedule: ScheduleSchema }).strict(),
  /** Keep an eye on some of its connections: look when the schedule says, and act on what is new. */
  z.object({ kind: z.literal("watch"), sources: z.array(z.string().min(1).max(500)).min(1).max(BLUEPRINT_LIMITS.connections), schedule: ScheduleSchema }).strict(),
  /** Only when asked: a job the person starts from the screen or in its chat. */
  z.object({ kind: z.literal("ask") }).strict(),
]));
export type Trigger = { kind: "schedule"; schedule: Schedule } | { kind: "watch"; sources: string[]; schedule: Schedule } | { kind: "ask" };

/** A watch as it was first kept, and as it is shortest to say: one `source`, every so many `hours` or `minutes`, `from`, `to` and `days` beside them. */
function watchOf(v: unknown): unknown {
  if (!v || typeof v !== "object" || (v as { kind?: unknown }).kind !== "watch") return v;
  const { kind, source, sources, schedule, ...when } = v as Record<string, unknown>;
  const all = [...(Array.isArray(sources) ? sources : []), ...(source !== undefined ? [source] : [])];
  return { kind, sources: [...new Set(all.map((x) => (/^https?:\/\//i.test(String(x)) ? pageUrl(x) ?? x : x)))], schedule: schedule ?? { every: "hours", ...when } };
}

/**
 * WHEN ITS OWNER IS TOLD what a job came to. A yes it needs is always asked for, whatever this says.
 *   each   every time it has run
 *   new    only when there is something new
 *   quiet  never by itself: what it finds waits for the bot's next update, and is on its screen
 */
export const TELLS = ["each", "new", "quiet"] as const;
export type Tell = (typeof TELLS)[number];

export const JobSchema = z.object({
  key, name: label,
  task: z.string().trim().min(3).max(600),
  trigger: TriggerSchema,
  on: z.boolean().default(true),
  tell: z.enum(TELLS).optional(),
  /** The routine that runs it (jobs.ts), once made. */
  routine: z.string().max(80).optional(),
  /** How it is done (flow.ts): worked out by X0, never asked of anybody. One that no longer reads is dropped and worked out again. */
  flow: FlowSchema.optional().catch(undefined),
}).strict();
export type Job = Omit<z.infer<typeof JobSchema>, "trigger"> & { trigger: Trigger };

/** When its owner is told, where nobody said: a check keeps to itself when the bot also has an update to tell it in, else it tells what is new. */
export function tellOf(b: Pick<Blueprint, "jobs">, j: Job): Tell {
  if (j.tell) return j.tell;
  if (j.trigger.kind !== "watch") return "each";
  return b.jobs.some((x) => x.on && x.trigger.kind === "schedule") ? "quiet" : "new";
}

export const MetricSchema = z.object({
  label, table: key, op: z.enum(["count", "sum"]), field: key.optional(),
  where: z.object({ field: key, is: z.union([z.string().max(60), z.number(), z.boolean()]) }).strict().optional(),
}).strict();
export type Metric = z.infer<typeof MetricSchema>;

/**
 * ITS BLIP: which of the Blip characters it is (shared/bots/looks.json avatars), the moment its card plays, and the one it
 * plays while it works. Only the characters and moments that belong to no built-in: the postie's letters, the director's
 * clapperboard and the wanderer's lantern are theirs. Anything else read here becomes Blip juggling, never a refusal.
 */
export const MADE_AVATARS: Record<string, string> = {
  blip: "Blip, the classic", pip: "Pip, small and round", dot: "Dot, in headphones (music, listening, media)", bolt: "Bolt, quick and energetic (alerts, fast jobs)",
  sage: "Sage, in glasses and a beanie (money, accounts, studying, thinking)", scout: "Scout, in a cap with a satchel (errands, shopping, stock, deliveries)",
  dapper: "Dapper, in a top hat and bow tie (business, clients, sales)", nova: "Nova, in shades and a crown (fun, social, events)",
};
export const MADE_MOMENTS: Record<string, string> = {
  juggle: "juggles 0s and 1s (numbers, data, keeping track)", sweat: "works hard (busy jobs)", dance: "dances (fun, music)", celebrate: "celebrates (goals, wins)",
  sleep: "sleeps (quiet watching, night jobs)", highfive: "high fives (people, teams)", "l.hum": "hums to itself", "l.mutter": "mutters to itself (reading, writing)", shrug: "shrugs",
};
export const LookSchema = z.object({ avatar: z.string().max(40).optional(), moment: z.string().max(40).optional(), work: z.string().max(40).optional() })
  .transform((l) => ({
    avatar: l.avatar && l.avatar in MADE_AVATARS ? l.avatar : "blip",
    moment: l.moment && l.moment in MADE_MOMENTS ? l.moment : "juggle",
    work: l.work && l.work in MADE_MOMENTS ? l.work : "sweat",
  }));
export interface Look { avatar: string; moment: string; work: string }

/** What X0 took its owner to want: their own words, what they really want of it, and what was taken for granted instead of asked. */
export const StudySchema = z.object({
  asked: z.string().max(600).default(""),
  understood: z.string().max(300).default(""),
  assumed: z.array(z.string().max(200)).max(6).default([]),
}).strict();
export type Study = z.infer<typeof StudySchema>;

export const BlueprintSchema = z.object({
  v: z.literal(1).default(1),
  tables: z.array(TableSchema).max(BLUEPRINT_LIMITS.tables).default([]),
  connections: z.array(ConnectionSchema).max(BLUEPRINT_LIMITS.connections).default([]),
  jobs: z.array(JobSchema).max(BLUEPRINT_LIMITS.jobs).default([]),
  metrics: z.array(MetricSchema).max(BLUEPRINT_LIMITS.metrics).default([]),
  look: LookSchema.default({}),
  study: StudySchema.optional().catch(undefined),
}).strict();
export interface Blueprint { v: 1; tables: Table[]; connections: Connection[]; jobs: Job[]; metrics: Metric[]; look: Look; study?: Study }

export const EMPTY_BLUEPRINT: Blueprint = { v: 1, tables: [], connections: [], jobs: [], metrics: [], look: { avatar: "blip", moment: "juggle", work: "sweat" } };

/** A blueprint read from anywhere (the database, a model, a request): the schema's, or null. */
export function readBlueprint(v: unknown): Blueprint | null {
  const r = BlueprintSchema.safeParse(v);
  return r.success ? (r.data as Blueprint) : null;
}

/**
 * WHAT HOLDS A BLUEPRINT TOGETHER beyond its shape: every name it points at exists. A title, a metric, a choice field's options,
 * keys that are not repeated. Each problem in words, for the maker to repair (maker.ts) or a person to read.
 */
export function checkBlueprint(b: Blueprint): string[] {
  const out: string[] = [];
  const dup = (xs: string[], what: string) => { const seen = new Set<string>(); for (const x of xs) { if (seen.has(x)) out.push(`two ${what} are called "${x}"`); seen.add(x); } };
  dup(b.tables.map((t) => t.key), "tables");
  dup(b.jobs.map((j) => j.key), "jobs");
  dup(b.connections.map(sourceOf), "connections");
  for (const t of b.tables) {
    dup(t.fields.map((f) => f.key), `fields in ${t.key}`);
    if (!t.fields.some((f) => f.key === t.title)) out.push(`table ${t.key}: its title "${t.title}" is not one of its fields`);
    for (const k of t.same ?? []) if (!t.fields.some((f) => f.key === k)) out.push(`table ${t.key}: same names ${k}, which is not one of its fields`);
    for (const f of t.fields) if (f.type === "choice" && !(f.options?.length)) out.push(`table ${t.key}: ${f.key} is a choice with no options`);
  }
  for (const m of b.metrics) {
    const t = b.tables.find((x) => x.key === m.table);
    if (!t) { out.push(`metric "${m.label}": there is no table ${m.table}`); continue; }
    if (m.op === "sum") {
      const f = t.fields.find((x) => x.key === m.field);
      if (!f || (f.type !== "number" && f.type !== "money")) out.push(`metric "${m.label}": a sum needs a number or money field of ${t.key}`);
    }
    if (m.where && !t.fields.some((x) => x.key === m.where!.field)) out.push(`metric "${m.label}": ${m.where.field} is not a field of ${t.key}`);
  }
  for (const j of b.jobs) {
    if (j.trigger.kind !== "watch") continue;
    const lost = j.trigger.sources.filter((s) => !b.connections.some((c) => sourceOf(c) === s));
    if (lost.length) out.push(`job ${j.key}: it watches ${lost.join(", ")}, which is not one of its connections`);
  }
  return out;
}
