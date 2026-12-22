/**
 * A BOT'S BLUEPRINT: WHAT A BOT SOMEBODY MADE IS BUILT FROM, SO IT CAN BE ANY KIND OF BOT.
 *
 *   tables       its own data: an inventory, expenses, a reading list — each a few typed fields (records.ts keeps the rows)
 *   connections  the apps and signed-in sites it works in, and what it may do there (read, or change/act — always asking first)
 *   jobs         what it does by itself: a task, and what starts it (a schedule, or keeping an eye on an app or site every few
 *                hours); each job is a routine underneath (jobs.ts), so it runs, logs and pauses the way every routine does
 *   metrics      the numbers its screen leads with: a count, or a sum of a money or number field, optionally of some rows only
 *   flows        HOW IT DOES ITS REAL WORK: a workflow of a few stages in order, each one specialist's part (gather, work out,
 *                make, check, tell), with what it hands to the next and the points the finished work must meet. The built-in
 *                bots have workflows written for them by hand (Xode's plan, work and review; Kutt's crew); a made bot's is
 *                written for it when it is made, and one engine runs any of them (bots/flowRun.ts, docs/bots.md section 12)
 *
 * The maker writes it (maker.ts), the checks hold it (check below), the run gives the bot tools for it (tools.ts), and the screen
 * is drawn from it (screens/bots/blueprintPage.ts). Nothing here is free text that reaches a model as instructions except the
 * jobs' tasks and the names, which are the owner's own words about their own bot.
 */
import { z } from "zod";
import { cleanSchedule, type Schedule } from "../../routines/words.js";

export const FIELD_TYPES = ["text", "number", "money", "date", "choice", "yesno"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const BLUEPRINT_LIMITS = { tables: 4, fields: 12, jobs: 6, metrics: 4, connections: 8, options: 12, records: 2000, flows: 3, stages: 5, done: 4 } as const;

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
}).strict();
export type Table = z.infer<typeof TableSchema>;

export const ConnectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app"), id: z.string().min(1).max(80), may: z.enum(["read", "change"]) }).strict(),
  z.object({ kind: z.literal("site"), site: z.string().min(3).max(80), may: z.enum(["read", "act"]) }).strict(),
]);
export type Connection = z.infer<typeof ConnectionSchema>;

const ScheduleSchema = z.unknown().transform((v, ctx) => {
  const s = cleanSchedule(v);
  if (!s) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a schedule is every day, weekdays, some weekdays, a day of the month, or every few hours" }); return z.NEVER; }
  return s;
});

export const TriggerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("schedule"), schedule: ScheduleSchema }).strict(),
  /** Keep an eye on an app or a site: look every `hours` and act on what is new. */
  z.object({ kind: z.literal("watch"), source: z.string().min(1).max(80), hours: z.number().int().min(1).max(12) }).strict(),
  /** Only when asked: a job the person starts from the screen or in its chat. */
  z.object({ kind: z.literal("ask") }).strict(),
]);
export type Trigger = { kind: "schedule"; schedule: Schedule } | { kind: "watch"; source: string; hours: number } | { kind: "ask" };

/**
 * ONE STAGE OF A WORKFLOW: one specialist's part of the work. `does` is what is done in it and with what; `hands` is what it
 * leaves for the stage after it (the last stage's is the answer the person gets).
 */
export const StageSchema = z.object({
  key, name: label,
  does: z.string().trim().min(3).max(300),
  hands: z.string().trim().max(160).default(""),
}).strict();
export type Stage = z.infer<typeof StageSchema>;

/**
 * A WORKFLOW: the way this bot does one kind of real work. `for` says which asks or jobs it is the way to do; the stages run in
 * order, each handed what the ones before it found; `done` is what must be true of the finished work, each a point that can be
 * checked (bots/check.ts). At least two stages: one stage is no workflow, it is an answer.
 */
export const FlowSchema = z.object({
  key, name: label,
  for: z.string().trim().min(3).max(200),
  stages: z.array(StageSchema).min(2).max(BLUEPRINT_LIMITS.stages),
  done: z.array(z.string().trim().min(3).max(200)).max(BLUEPRINT_LIMITS.done).default([]),
}).strict();
export type Flow = z.infer<typeof FlowSchema>;

export const JobSchema = z.object({
  key, name: label,
  task: z.string().trim().min(3).max(600),
  trigger: TriggerSchema,
  on: z.boolean().default(true),
  /** The workflow this job is done by (a flow's key). Absent: the job is one run from its task, as before. */
  flow: key.optional(),
  /** The routine that runs it (jobs.ts), once made. */
  routine: z.string().max(80).optional(),
}).strict();
export type Job = Omit<z.infer<typeof JobSchema>, "trigger"> & { trigger: Trigger };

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

export const BlueprintSchema = z.object({
  v: z.literal(1).default(1),
  tables: z.array(TableSchema).max(BLUEPRINT_LIMITS.tables).default([]),
  connections: z.array(ConnectionSchema).max(BLUEPRINT_LIMITS.connections).default([]),
  jobs: z.array(JobSchema).max(BLUEPRINT_LIMITS.jobs).default([]),
  metrics: z.array(MetricSchema).max(BLUEPRINT_LIMITS.metrics).default([]),
  /** Its workflows. None for a bot that only talks, and on every blueprint from before they existed. */
  flows: z.array(FlowSchema).max(BLUEPRINT_LIMITS.flows).default([]),
  look: LookSchema.default({}),
}).strict();
export interface Blueprint { v: 1; tables: Table[]; connections: Connection[]; jobs: Job[]; metrics: Metric[]; flows: Flow[]; look: Look }

export const EMPTY_BLUEPRINT: Blueprint = { v: 1, tables: [], connections: [], jobs: [], metrics: [], flows: [], look: { avatar: "blip", moment: "juggle", work: "sweat" } };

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
  dup((b.flows ?? []).map((f) => f.key), "workflows");
  for (const f of b.flows ?? []) dup(f.stages.map((x) => x.key), `stages in ${f.key}`);
  for (const j of b.jobs) if (j.flow && !(b.flows ?? []).some((f) => f.key === j.flow)) out.push(`job ${j.key}: there is no workflow ${j.flow}`);
  for (const t of b.tables) {
    dup(t.fields.map((f) => f.key), `fields in ${t.key}`);
    if (!t.fields.some((f) => f.key === t.title)) out.push(`table ${t.key}: its title "${t.title}" is not one of its fields`);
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
    if (j.trigger.kind === "watch" && !b.connections.some((c) => (c.kind === "app" ? c.id : c.site) === (j.trigger as { source: string }).source)) {
      out.push(`job ${j.key}: it watches ${j.trigger.source}, which is not one of its connections`);
    }
  }
  return out;
}
