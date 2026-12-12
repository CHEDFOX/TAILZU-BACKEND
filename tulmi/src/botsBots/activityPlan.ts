/**
 * ACTIVITIES, BRIEF: WHAT IS COMING, AND WHAT HAPPENED, DAY BY DAY (the second tab; screens/bots/activities.ts).
 *
 *   planFrom(input)  ->  PlanItem[]      every scheduled thing and every task given out in the app, soonest first
 *   daysFrom(input)  ->  ActivityDay[]   what happened, a day at a time, each conversation one thread with its steps
 *
 * Both are pure: everything they need is handed in (the route reads it, routes/bots/botsActivities.ts), the clock and the
 * person's time zone included, so the rules are tested on their own.
 *
 * WHAT COUNTS AS COMING. Whatever will happen without the person doing anything more, or is waiting on them:
 *
 *   routine    a bot doing something on a schedule (src/routines)               Pause / Turn on, Run now, Change, Delete
 *   code       Xode's standing work on a project (code/schedule)                 Pause / Turn on, Run now, Delete
 *   todo       a to-do, a bill or a wait on Nudj's list (calendar), open         Done, Later, Change, Delete
 *   event      what is on the calendar in the next two weeks                     Change, Delete
 *   meeting    a call the meeting bot will join (meet)                           Call it off
 *   mail       a reply the mail bot will send at a time, or one waiting on them  Stop (a timed one), Open
 *   job        a Xode job running or waiting on them (the feed)                  Stop
 *   approval   a connected app's change waiting for a yes (the feed)             Open
 *
 * The controls are the screen's (it knows the routes); an item says only what it is, so a control is never offered for
 * something it cannot change (someone else's event is `fixed`; a paused routine has no next run).
 *
 * A REPEATING EVENT IS ONE ROW. A daily stand-up is not fourteen things coming: its next time, and that it repeats.
 */
import type { FeedOpen, FeedRow } from "../shell/feed.js";
import type { ActivityBot, ActivityState } from "./activities.js";
import type { ChatTurn } from "./chat.js";
import type { Session } from "./sessions.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type PlanKind = "routine" | "code" | "todo" | "event" | "meeting" | "mail" | "job" | "approval";

/** How it stands: waiting on them, being done now, set to happen, put off, held, or past its time. */
export type PlanState = "needs" | "working" | "on" | "paused" | "overdue";

export interface PlanItem {
  /** "<kind>:<ref>": stable, so a list can be compared and a row's controls opened by it. */
  id: string;
  kind: PlanKind;
  /** The item's own id, as its routes take it. */
  ref: string;
  title: string;
  /** When, as a person says it: "Today at 5 pm", "Overdue · Mon 7 Dec", "No day set". */
  when: string;
  /** Its second line: what it repeats on ("Every Friday at 5 pm"), whose it waits on, where it is. */
  sub?: string;
  /** For the order: the next time it happens, or null (no day). */
  at: number | null;
  bot: ActivityBot;
  state: PlanState;
  /** Someone else's: it is seen here, and only they change it. */
  fixed?: boolean;
  /** Where its own page is. */
  open?: FeedOpen;
  /** A mail reply's business (its routes are under it). */
  business?: string;
}

// ------------------------------------------------------------------ what the route hands in

export interface PlanRoutine {
  id: string; bot: { slug: string } | string | null; task: string; when: string; status: string;
  next: { at?: number; words: string } | null;
}
export interface PlanCodeSchedule { id: string; projectId: string; task: string; when: string; status: string; nextAt: number | null; lastJobId: string | null }
export interface PlanTodo {
  id: string; title: string; kind?: string; due: string | null; at: number | null; done: boolean; fixed: boolean;
  who?: string; payee?: string;
}
export interface PlanEvent { id: string; seriesId: string; title: string; start: number; allDay: boolean; day: string; repeat: unknown; fixed: boolean; where?: string }
export interface PlanMeeting { id: string; title: string; status: string; joinAt: number | null }
export interface PlanMail { id: number; companyId?: string; subject: string | null; summary: string | null; status: string; sendAt: number | null; createdAt: number }

export interface PlanInput {
  now: number;
  /** The person's offset from UTC, in minutes (IST is 330). */
  tz: number;
  routines: readonly PlanRoutine[];
  codeSchedules: readonly PlanCodeSchedule[];
  /** The open to-dos (calendar openTasks): overdue, due soon, no day. */
  todos: readonly PlanTodo[];
  /** The calendar's next two weeks. */
  events: readonly PlanEvent[];
  meetings: readonly PlanMeeting[];
  mail: readonly PlanMail[];
  /** The feed (shell/feed.ts), for the jobs running and the changes waiting for a yes. */
  rows: readonly FeedRow[];
  look: (slug: string) => { name: string; color: string };
}

// ------------------------------------------------------------------ words for a time

/** The day key ("2026-12-12") of a moment, in the person's time. */
export const dayKey = (ms: number, tz: number): string => new Date(ms + tz * MIN).toISOString().slice(0, 10);

const shift = (key: string, days: number): string => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** "Today", "Tomorrow", "Yesterday", or "Wed 9 Dec". */
export function dayWords(key: string, now: number, tz: number): string {
  const today = dayKey(now, tz);
  if (key === today) return "Today";
  if (key === shift(today, 1)) return "Tomorrow";
  if (key === shift(today, -1)) return "Yesterday";
  const d = new Date(`${key}T00:00:00Z`);
  return `${WEEKDAY[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
}

/** "5 pm", "9:30 am". */
export function clock(ms: number, tz: number): string {
  const d = new Date(ms + tz * MIN);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** "Today at 5 pm", "Fri 18 Dec at 9:30 am". */
export const whenWords = (ms: number, now: number, tz: number): string => `${dayWords(dayKey(ms, tz), now, tz)} at ${clock(ms, tz)}`;

const trim = (s: unknown, n: number): string => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** A bot's slug from a routine's `bot`, which is an object, a slug or nothing. */
const slugOf = (b: PlanRoutine["bot"]): string => (typeof b === "string" ? b : b?.slug) || "tailzu";

// ------------------------------------------------------------------ what is coming

/** How a state orders: what waits on them first, then what is running, then what is set, then what is held. */
const STATE_RANK: Record<PlanState, number> = { needs: 0, overdue: 0, working: 1, on: 2, paused: 3 };

/** Every scheduled thing and every task given out, soonest first: what needs them and what is overdue lead. */
export function planFrom(input: PlanInput): PlanItem[] {
  const { now, tz } = input;
  const bot = (slug: string): ActivityBot => ({ slug, ...input.look(slug) });
  const out: PlanItem[] = [];
  const today = dayKey(now, tz);

  for (const r of input.routines) {
    const paused = r.status !== "on";
    const at = !paused && Number.isFinite(r.next?.at) ? Number(r.next!.at) : null;
    out.push({
      id: `routine:${r.id}`, kind: "routine", ref: r.id, title: trim(r.task, 90),
      when: paused ? "Paused" : at != null ? whenWords(at, now, tz) : trim(r.next?.words, 40) || trim(r.when, 40),
      sub: trim(r.when, 60), at, bot: bot(slugOf(r.bot)), state: paused ? "paused" : "on",
    });
  }

  for (const s of input.codeSchedules) {
    const paused = s.status !== "on";
    const at = !paused && s.nextAt != null ? s.nextAt : null;
    out.push({
      id: `code:${s.id}`, kind: "code", ref: s.id, title: trim(s.task, 90),
      when: paused ? "Paused" : at != null ? whenWords(at, now, tz) : trim(s.when, 40),
      sub: trim(s.when.charAt(0).toUpperCase() + s.when.slice(1), 60), at, bot: bot("code"), state: paused ? "paused" : "on",
      ...(s.lastJobId ? { open: { screenId: "bots.code.job", params: { id: s.lastJobId } } } : {}),
    });
  }

  for (const t of input.todos) {
    if (t.done) continue;
    // A time said, else the day it is due, else none: a to-do with no day still waits on them, at the end.
    const at = t.at ?? (t.due ? Date.parse(`${t.due}T00:00:00Z`) - tz * MIN : null);
    const overdue = t.at != null ? t.at < now : t.due != null && t.due < today;
    const when = t.at != null ? whenWords(t.at, now, tz) : t.due ? dayWords(t.due, now, tz) : "No day set";
    const what = t.kind === "due" ? (t.payee ? `Pay ${trim(t.payee, 30)}` : "A bill") : t.kind === "wait" ? (t.who ? `Waiting on ${trim(t.who, 30)}` : "Waiting") : "";
    out.push({
      id: `todo:${t.id}`, kind: "todo", ref: t.id, title: trim(t.title, 90),
      when: overdue ? `Overdue · ${when}` : when, ...(what ? { sub: what } : {}),
      at, bot: bot("plan"), state: overdue ? "overdue" : "on", ...(t.fixed ? { fixed: true } : {}),
      open: { screenId: "bots.plan.item", params: { kind: "task", id: t.id } },
    });
  }

  // One row a series: its next time, and that it repeats.
  const seen = new Set<string>();
  for (const e of [...input.events].sort((a, b) => a.start - b.start)) {
    if (e.start + (e.allDay ? DAY : 0) < now) continue;
    const series = e.seriesId || e.id;
    if (seen.has(series)) continue;
    seen.add(series);
    const repeats = typeof e.repeat === "string" ? e.repeat !== "none" && e.repeat !== "" : !!e.repeat;
    out.push({
      id: `event:${e.id}`, kind: "event", ref: e.id, title: trim(e.title, 90),
      when: e.allDay ? dayWords(e.day, now, tz) : whenWords(e.start, now, tz),
      ...(repeats ? { sub: "Repeats" } : e.where ? { sub: trim(e.where, 40) } : {}),
      at: e.start, bot: bot("plan"), state: "on", ...(e.fixed ? { fixed: true } : {}),
      open: { screenId: "bots.plan.item", params: { kind: "event", id: e.id } },
    });
  }

  for (const m of input.meetings) {
    if (m.status !== "scheduled") continue;
    out.push({
      id: `meeting:${m.id}`, kind: "meeting", ref: m.id, title: trim(m.title, 90) || "A meeting",
      when: m.joinAt != null ? whenWords(m.joinAt, now, tz) : "When it starts", sub: "Joins and takes notes",
      at: m.joinAt, bot: bot("meet"), state: "on", open: { screenId: "bots.meet.meeting", params: { m: m.id } },
    });
  }

  for (const r of input.mail) {
    const timed = r.status === "scheduled" && r.sendAt != null;
    if (!timed && r.status !== "needs_person" && r.status !== "drafted") continue;
    const b = r.companyId ?? "";
    out.push({
      id: `mail:${b}:${r.id}`, kind: "mail", ref: String(r.id), business: b, title: trim(r.subject || r.summary, 90) || "A reply",
      when: timed ? `Sends ${whenWords(r.sendAt!, now, tz).replace(/^Today at /, "today at ")}` : r.status === "drafted" ? "A draft waits for you" : "Needs you to answer",
      at: timed ? r.sendAt : r.createdAt, bot: bot("mail"), state: timed ? "on" : "needs",
      ...(b ? { open: { screenId: "bots.mail.reply", params: { b, run: String(r.id) } } } : {}),
    });
  }

  // From the feed: the work bots are doing for them now, and the changes waiting on their yes.
  for (const r of input.rows) {
    if (r.mark !== "working" && r.mark !== "needs") continue;
    if (r.type !== "job" && r.type !== "task") continue;
    const ref = r.id.slice(r.id.indexOf(":") + 1);
    out.push({
      id: `${r.type === "job" ? "job" : "approval"}:${ref}`, kind: r.type === "job" ? "job" : "approval", ref, title: trim(r.title, 90),
      when: r.mark === "needs" ? "Waiting on you" : r.stage ? `${r.stage.name} · ${r.stage.at} of ${r.stage.of}` : "Working on it",
      at: r.at, bot: bot(r.bot), state: r.mark === "needs" ? "needs" : "working", ...(r.open ? { open: r.open } : {}),
    });
  }

  // Waiting on them and overdue first, then running, then the rest by time (no time last), held ones at the end.
  return out.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]
    || (a.at ?? Infinity) - (b.at ?? Infinity)
    || a.title.localeCompare(b.title));
}

// ------------------------------------------------------------------ what happened, day by day

/** One moment of a thread: what was asked, or what a bot did. */
export interface ActivityStep {
  text: string;
  at: number;
  /** Who: "you", or a bot's slug. */
  by: string;
  state?: ActivityState;
  open?: FeedOpen;
}

/** One conversation (or one piece of work from outside Talk), as a thread. */
export interface ActivityThread {
  id: string;
  title: string;
  /** What it came to, in one line. */
  line: string;
  bots: ActivityBot[];
  state: ActivityState;
  /** When it last moved. */
  at: number;
  /** Its moments, oldest first (the last few). */
  steps: ActivityStep[];
  /** The whole conversation, or the work's own page. */
  open?: FeedOpen;
}

export interface ActivityDay {
  key: string;
  /** "Today", "Yesterday", "Wed 9 Dec". */
  label: string;
  threads: ActivityThread[];
}

export interface DaysInput {
  now: number;
  tz: number;
  sessions: readonly Session[];
  turns: ReadonlyMap<string, readonly ChatTurn[]>;
  rows: readonly FeedRow[];
  look: (slug: string) => { name: string; color: string };
}

/** The most moments a thread keeps: the last ones. A longer conversation is read on its own page. */
export const STEPS_MAX = 6;

/** The feed's kinds that are activities of their own when no conversation speaks for them. */
const OWN_ROWS = new Set<FeedRow["type"]>(["job", "task", "payment", "call", "follow", "words"]);

const RANK: Record<ActivityState, number> = { needs: 0, working: 1, failed: 2, done: 3 };
const stateOfRow = (m: FeedRow["mark"]): ActivityState =>
  m === "needs" ? "needs" : m === "working" || m === "waiting" ? "working" : m === "failed" ? "failed" : "done";

/** What one answer set going, as steps: each thing it did, in the bot's words, by rule (never a model's). */
function didSteps(t: ChatTurn, rows: ReadonlyMap<string, FeedRow>, name: string): ActivityStep[] {
  const d = t.did;
  if (!d) return [];
  const by = t.by?.slug ?? "tailzu";
  const out: ActivityStep[] = [];
  if (d.job) {
    const r = rows.get(`job:${d.job}`);
    out.push({
      text: `${name} ${r ? `· ${trim(r.sub || r.title, 60)}` : "started on it"}`, at: t.at, by,
      state: r ? stateOfRow(r.mark) : "working", open: { screenId: "bots.code.job", params: { id: d.job } },
    });
  }
  if (d.upi) out.push({ text: "A payment to press", at: t.at, by, state: "needs", open: { screenId: "bots.approve", params: { upi: d.upi } } });
  if (d.needs) out.push({ text: d.needs === 1 ? "1 thing needs your yes" : `${d.needs} things need your yes`, at: t.at, by, state: "needs" });
  if (d.finds) out.push({ text: `${name} found what you asked for`, at: t.at, by, state: "done" });
  if (d.routine) out.push({ text: "Saved as a routine", at: t.at, by, state: "done", open: { screenId: "bots.routines" } });
  return out;
}

/** What happened, a day at a time, newest first: each of Talk's conversations one thread, and work from elsewhere its own. */
export function daysFrom(input: DaysInput): ActivityDay[] {
  const { now, tz } = input;
  const byId = new Map<string, FeedRow>();
  for (const r of input.rows) byId.set(r.id, r);
  const bot = (slug: string): ActivityBot => ({ slug, ...input.look(slug) });
  const threads: ActivityThread[] = [];
  const taken = new Set<string>();

  for (const s of input.sessions) {
    const turns = input.turns.get(s.id) ?? [];
    if (!turns.length) continue;
    const slugs: string[] = [];
    const steps: ActivityStep[] = [];
    const did: string[] = [];
    let asked = 0;
    let state: ActivityState = "done";
    for (const t of turns) {
      if (t.role === "me") {
        asked++;
        const said = trim(t.text, 70);
        if (said) steps.push({ text: `You: ${said}`, at: t.at, by: "you" });
        continue;
      }
      const slug = t.by?.slug ?? "tailzu";
      if (!slugs.includes(slug)) slugs.push(slug);
      if (t.did?.job) taken.add(`job:${t.did.job}`);
      const done = didSteps(t, byId, input.look(slug).name);
      for (const st of done) {
        steps.push(st);
        did.push(st.text);
        if (st.state && RANK[st.state] < RANK[state]) state = st.state;
      }
    }
    // The line: the latest things it did; a conversation that did nothing says how much was asked.
    const line = did.length ? did.slice(-2).reverse().join(" · ") : asked === 1 ? "1 question" : `${asked} questions`;
    threads.push({
      id: `s:${s.id}`, title: trim(s.title, 80) || "A conversation", line,
      bots: (slugs.length ? slugs : ["tailzu"]).slice(0, 4).map(bot), state,
      at: s.touchedAt || turns[turns.length - 1]!.at,
      steps: steps.slice(-STEPS_MAX),
      open: { screenId: "bots.session", params: { s: s.id } },
    });
  }

  for (const r of input.rows) {
    if (!OWN_ROWS.has(r.type) || taken.has(r.id)) continue;
    threads.push({
      id: `r:${r.id}`, title: trim(r.title, 80), line: trim(r.sub, 70), bots: [bot(r.bot)], state: stateOfRow(r.mark), at: r.at,
      steps: [], ...(r.open ? { open: r.open } : {}),
    });
  }

  const days = new Map<string, ActivityThread[]>();
  for (const t of threads.sort((a, b) => b.at - a.at)) {
    const k = dayKey(t.at, tz);
    days.set(k, [...(days.get(k) ?? []), t]);
  }
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, list]) => ({ key, label: dayWords(key, now, tz), threads: list }));
}
