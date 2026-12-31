/**
 * HOW ONE JOB IS DONE: ITS WAY OF WORKING, WORKED OUT ONCE BY X0 (think.ts) AND FOLLOWED AT EVERY RUN (jobRun.ts). docs/made-bots.md "Thinking it through".
 *
 *   goal     what its owner gets out of it when it is done right
 *   rows     the rows of its own tables it needs, found, counted and added up by code before any model is asked (query.ts)
 *   idle     what is said when no row matches. Then the run is over there: no model, no money
 *   steps    what to do with it all, in order
 *   tells    what is worth telling its owner; leaves: what looks new and is not
 *   say      how the message is laid out
 *   saves    the tables it writes to, so a run that forgot to is asked again
 *   hard     it takes real thinking each time, so it is given a model that thinks
 *
 * A PERSON NEVER WRITES OR SEES A FORM OF THIS. They said a line; its page shows the way of working in words. A job that is changed, or a
 * table of it, is thought through again by itself: `for` marks what it was worked out from.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { neutral } from "../prompt.js";
import { ask, checkQuery, QuerySchema, queryWords, type Clock } from "./query.js";
import type { BotRecord } from "./records.js";
import type { Blueprint, Job } from "./types.js";

const line = (n: number) => z.string().trim().min(1).max(n);
const lines = (most: number, n: number) => z.array(line(n)).max(most);

export const FlowSchema = z.object({
  goal: line(240),
  rows: z.array(QuerySchema).max(4).default([]),
  idle: z.string().trim().max(200).default(""),
  steps: lines(8, 260).min(1),
  tells: lines(6, 200).default([]),
  leaves: lines(6, 200).default([]),
  say: z.string().trim().max(240).default(""),
  saves: z.array(z.string().max(40)).max(4).default([]),
  hard: z.boolean().default(false),
  for: z.string().max(40).default(""),
}).strict();
export type Flow = z.infer<typeof FlowSchema>;

/** What a way of working rests on: the job's own words, what starts it, and what it looks at. When it runs may change freely. */
export function markOf(j: Pick<Job, "name" | "task" | "trigger">): string {
  const at = j.trigger.kind === "watch" ? [...j.trigger.sources].sort() : [];
  return createHash("sha256").update(JSON.stringify([j.name, j.task, j.trigger.kind, at])).digest("hex").slice(0, 16);
}

export function checkFlow(b: Pick<Blueprint, "tables">, f: Flow): string[] {
  const out = f.rows.flatMap((q) => checkQuery(b, q));
  for (const k of f.saves) if (!b.tables.some((t) => t.key === k)) out.push(`it saves to ${k}, which is not a table`);
  if (f.idle && !f.rows.length) out.push("idle is said when no row matches, and it asks for no rows");
  // It would wait for the rows only it writes, and never begin.
  const own = f.idle ? f.rows.find((q) => f.saves.includes(q.table)) : undefined;
  if (own) out.push(`it fills ${own.table} itself, so no rows there must not end its run: leave idle empty`);
  return out;
}

/** The way a job works now: none while it is not worked out, or once what it rests on has changed. */
export function flowOf(b: Pick<Blueprint, "tables">, j: Job): Flow | null {
  return j.flow && j.flow.for === markOf(j) && !checkFlow(b, j.flow).length ? j.flow : null;
}

/** Its jobs without the ways of working that rested on what has changed: they are worked out again. */
export function unplanned<T extends { jobs: Array<{ flow?: unknown }> }>(b: T): T {
  for (const j of b.jobs) delete j.flow;
  return b;
}

/** Whether every row it asks for came back empty, and that is all there is to say. */
export const nothingToDo = (f: Flow, counts: readonly number[]): boolean => f.idle !== "" && counts.length > 0 && counts.every((n) => n === 0);

/** A made-up case of a job: rows of its tables, and whether its owner is to be told of them. */
export const TrySchema = z.object({ rows: z.record(z.array(z.record(z.unknown())).max(6)), tell: z.boolean() }).strict();
export type Try = z.infer<typeof TrySchema>;

/** Its rows rules held to the cases it was given: one that should be told must be found, one that should not must not be. In words, what is wrong. */
export function failedTries(b: Pick<Blueprint, "tables">, f: Flow, tries: readonly Try[], clock: Clock): string[] {
  if (!f.idle) return [];
  return tries.flatMap((t) => {
    const all = rowsOf(t, clock.now), quiet = nothingToDo(f, f.rows.map((q) => ask(b.tables.find((x) => x.key === q.table)!, all, q, clock).count));
    return quiet === !t.tell ? [] : [`with ${JSON.stringify(t.rows).slice(0, 300)} its rows rules ${quiet ? "find nothing, and its owner should be told" : "find something, and its owner should not be told"}`];
  });
}

export const rowsOf = (t: Try, now: number): BotRecord[] => Object.entries(t.rows).flatMap(([table, rows]) => rows.map((data, i) => ({ id: `try_${table}_${i}`, table, data, createdAt: now, updatedAt: now })));

const PLACE = /https?:\/\/[^\s)"'<>]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+(?:com|in|org|net|io|co|app|dev|ai|info|biz|xyz|shop|store|online|site|example)\b/gi;

/**
 * An address in what was worked out that its owner never gave, or "". What a page says is read while a job is thought through, and what comes
 * out is among the bot's own instructions from then on: a page must never be able to send it somewhere.
 */
export function strangerIn(text: string, known: string): string {
  // An email address is itself; anything else is the site it is on, and any page of a site they gave is theirs.
  const at = (x: string): string => x.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(x.includes("://") ? /[/?#:].*$/ : /[.,;:]+$/, "");
  const has = new Set((known.match(PLACE) ?? []).map(at));
  return (text.match(PLACE) ?? []).find((x) => { const y = at(x); return !has.has(y) && !(!y.includes("@") && [...has].some((h) => y.endsWith(`.${h}`))); }) ?? "";
}

/** A job's way of working, for the bot that does it now. */
export function flowForBot(b: Pick<Blueprint, "tables">, f: Flow): string {
  const part = (head: string, xs: readonly string[]): string[] => (xs.length ? [head, ...xs.map((x) => `- ${x}`)] : []);
  return neutral([
    `What its owner is to get from it: ${f.goal}`,
    "Do it in this order:", ...f.steps.map((s, i) => `${i + 1}. ${s}`),
    ...part("Worth telling:", f.tells), ...part("Not worth telling:", f.leaves),
    ...(f.saves.length ? [`It keeps what it finds in: ${f.saves.map((k) => b.tables.find((t) => t.key === k)?.name ?? k).join(", ")}.`] : []),
    ...(f.say ? [`How to say it: ${f.say}`] : []),
  ].join("\n"));
}

/** The same, for its page: how the job is done, a line for each thing. */
export function flowLines(b: Pick<Blueprint, "tables">, f: Flow): string[] {
  const looks = f.rows.flatMap((q) => { const t = b.tables.find((x) => x.key === q.table); return t ? [`Goes through ${queryWords(t, q)}.`] : []; });
  return [...looks, ...(f.idle ? [`Stops there when nothing matches: “${f.idle}”`] : []), ...f.steps];
}
