/**
 * A JOB AS ITS PAGE SENDS IT (screens/bots/jobPage.ts), READ INTO ONE CHANGE (change.ts).
 *
 *   name, task       what it is called and does
 *   when             in their own words ("every 2 hours from 9 to 6", "when I ask"), or one of the ready ones (READY_TIMES)
 *   sources, look    what it keeps an eye on: the ones ticked, and one more typed in ("mysite.com/prices")
 *   tell             each, new or quiet
 *
 * Words about when are read by the model that reads every routine's (routines/service.ts whenOf); the ready ones are known here, so
 * those need no model at all.
 */
import { readSchedule, scheduleWords, type Schedule } from "../../routines/words.js";
import { myTz } from "../../clock/clock.js";
import type { BlueprintChange } from "./change.js";
import { TELLS, type Blueprint, type Job } from "./types.js";
import { scheduleOf } from "./words.js";

export const WHEN_ASKED = "When I ask";

const H = 60;
/** Times to tap, for a job that keeps an eye on something and for one that does not. */
export const READY_TIMES: Readonly<Record<"watch" | "plain", readonly Schedule[]>> = {
  watch: [
    { every: "hours", minute: 0, hours: 1, from: 9 * H, to: 18 * H }, { every: "hours", minute: 0, hours: 2, from: 8 * H, to: 22 * H },
    { every: "hours", minute: 0, mins: 30, days: [1, 2, 3, 4, 5], from: 9 * H, to: 18 * H }, { every: "day", minute: 9 * H, times: [9 * H, 13 * H, 18 * H] },
  ],
  plain: [
    { every: "day", minute: 20 * H }, { every: "weekdays", minute: 9 * H }, { every: "day", minute: 9 * H, times: [9 * H, 20 * H] }, { every: "week", minute: 18 * H, days: [0] },
  ],
};

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const text = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

export interface JobBody { name?: unknown; task?: unknown; when?: unknown; /** Instead of `when`: the schedule itself. */ schedule?: unknown; sources?: unknown; look?: unknown; tell?: unknown }

/** When it runs, in the words its page shows. */
export const whenSaid = (j: Job): string => { const s = scheduleOf(j); return s ? scheduleWords(s) : WHEN_ASKED; };

/**
 * The change the page asks for on a job, or a new job (`cur` null). `read` reads words about when; it throws in words when it can't.
 */
export async function jobChange(b: Blueprint, cur: Job | null, body: JobBody, read: (said: string, task: string) => Promise<Schedule>): Promise<BlueprintChange> {
  const task = text(body.task, 600) || cur?.task || "", name = text(body.name, 60) || cur?.name || nameOf(task);
  const given = body.schedule !== undefined ? readSchedule(body.schedule, Date.now(), myTz()) : null;
  const said = given ? scheduleWords(given) : text(body.when, 200), before = cur ? whenSaid(cur) : "";
  const ticked = Array.isArray(body.sources) ? body.sources.flatMap((x) => { const o = x as { s?: unknown; on?: unknown } | null; return typeof o?.s === "string" && o.on === true ? [o.s] : []; }) : null;
  const look = text(body.look, 500);
  const had = cur?.trigger.kind === "watch" ? cur.trigger.sources : [];
  const sources = [...new Set([...(ticked ?? had), ...(look ? [look] : [])])];
  const ready = [...READY_TIMES.watch, ...READY_TIMES.plain].find((s) => same(scheduleWords(s), said));
  const asked = said ? same(said, WHEN_ASKED) || same(said, "when asked") : cur?.trigger.kind === "ask";
  const schedule = asked ? null : !said || same(said, before) ? (cur && scheduleOf(cur)) || (sources.length ? READY_TIMES.watch[1]! : READY_TIMES.plain[0]!) : given ?? ready ?? await read(said, task);
  const trigger = !schedule ? { kind: "ask" as const } : sources.length ? { kind: "watch" as const, sources, schedule } : { kind: "schedule" as const, schedule };
  const tell = (TELLS as readonly string[]).includes(String(body.tell)) ? String(body.tell) : undefined;
  return cur ? { op: "change_job", key: cur.key, name, task, trigger, ...(tell ? { tell } : {}) }
    : { op: "add_job", job: { key: freeKey(b, name), name, task, trigger, on: true, ...(tell ? { tell } : {}) } as Job };
}

/** A name for a job out of what it does: its first few words, whole. */
function nameOf(task: string): string {
  const words = task.split(" ");
  let out = "";
  for (const w of words) { if (`${out} ${w}`.trim().length > 32) break; out = `${out} ${w}`.trim(); }
  return (out || task.slice(0, 32)).replace(/[,.;:]+$/, "").replace(/^./, (c) => c.toUpperCase());
}

function freeKey(b: Blueprint, name: string): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 24) || "job";
  for (let i = 1; ; i++) { const k = i === 1 ? base : `${base}_${i}`; if (!b.jobs.some((j) => j.key === k)) return k; }
}
