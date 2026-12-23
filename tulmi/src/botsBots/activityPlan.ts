/**
 * ACTIVITIES: WHAT IS COMING (the tab is experience/bots/screens/bots/activities.ts; what the work came to is activityWork.ts).
 *
 *   planFrom(input)  ->  PlanItem[]      every planned thing: what is late first, then by day and time, then what has no day
 *
 * WHAT COUNTS AS COMING. Whatever is set to happen, or is theirs to do, and is not over:
 *
 *   todo       a to-do, a bill or a wait on Nudj's list (calendar), open
 *   event      what is on the calendar in the next two weeks, until it ends
 *   meeting    a call the bot will join (meet)
 *   mail       a reply the mail bot will send at a time
 *   trip       the trip being planned, until its last day
 *   routine    a bot doing something on a schedule (src/routines)
 *   code       Xode's standing work on a project (code/schedule)
 *
 * EACH HAS A PAGE OF ITS OWN (`open`), and what can be done about it is there: move it, pay it, pause it, take it out. Only a to-do is ticked on the row.
 *
 * What is being done now, and what a bot is waiting on them for, is not coming: it is here (activityWork.ts, activityBoard.ts).
 *
 * LATE is only what is theirs and has a day that has gone: a to-do, a bill. Put off with Later, it is not late until it comes back. A WAIT is never late
 * here: its day is when Nudj will ask after it, and it is someone else's to do. A CALL THE BOT WILL JOIN, OR IS IN, AND ITS ENTRY ON THE CALENDAR ARE ONE
 * ROW, the call's. A REPEATING EVENT IS ONE ROW: a daily stand-up is not fourteen things coming.
 *
 * WORDS are phrases, as in activityWork.ts: how it stands on the left (`line`), when on the right (`when`), and the same fact never on both.
 *
 * Pure: the clock, the time zone and every record are handed in (botsBots/activityRead.ts reads them).
 */
import { SCREENS } from "../experience/bots/ids.js";
import { v, w, type Line, type Phrase } from "../experience/say.js";
import type { FeedOpen } from "../shell/feed.js";
import { DAY, dayKey, daySaid, MIN, timeSaid } from "./activityWhen.js";
import { CALL_LATE_MS, named, owedKey, trim, type ActivityBot } from "./activityWork.js";

export type PlanKind = "todo" | "event" | "meeting" | "mail" | "trip" | "routine" | "code";

/** How it stands: set to happen, late, or held by the person. */
export type PlanState = "on" | "late" | "paused";

export interface PlanItem {
  /** "<kind>:<ref>": stable, so a list can be compared and a row's controls opened by it. */
  id: string;
  kind: PlanKind;
  /** The item's own id, as its routes take it. */
  ref: string;
  /** The person's own words, or the thing's own name; in English where the name is ours. */
  title: string;
  /** The name is our words ("A meeting"): said in the person's language. */
  head?: Phrase;
  /** When, as a person says it: "Today 5 pm", "Friday". None for what has no day, and for what is held. */
  when?: Phrase;
  /** What there is to know besides: where, who it is paid to, what it repeats on. */
  line: Line;
  /** For the order: the next time it happens, or null (no day). */
  at: number | null;
  /** Its day ("2026-12-25"), or null. */
  day: string | null;
  bot: ActivityBot;
  state: PlanState;
  /** A to-do: which one it is, so its tick is the right one (a bill's sets up next month's, a wait's is Sorted). */
  task?: "todo" | "due" | "wait";
  /** How many times its reminder was put off; and that it is put off now, until `at`. */
  snoozes?: number;
  off?: true;
  /** It comes round again. */
  repeats?: true;
  /** A to-do that is someone else's: only they change it. */
  fixed?: boolean;
  /** Given to them in a space: they can say they can't. */
  given?: true;
  /** A bill's own way to be paid (a upi:// link or the biller's page), when there is a safe one. */
  pay?: string;
  /** What for and to whom (activityWork.ts owedKey): a payment asked for or made in Talk is this one. */
  owed?: string;
  /** Where its own page is. */
  open?: FeedOpen;
  /** What it is about, as other records name it (widgets/items.ts: "pt:<taskId>", "pe:<eventRef>"). */
  about?: string;
  /** News about it, said on its row (activityBoard.ts): X0 called and nobody answered, Dad can't do it. */
  news?: Phrase;
}

// ------------------------------------------------------------------ what is handed in

export interface PlanRoutine {
  id: string; bot: { slug: string } | string | null; task: string; when: string; status: string;
  next: { at?: number; words: string } | null;
}
/** Xode's standing work on a project (`pausedWhy`: it stopped by itself, and why). */
export interface PlanCodeSchedule { id: string; projectId: string; task: string; when: string; status: string; nextAt: number | null; lastJobId: string | null; pausedWhy?: string; lastAt?: number | null; lastStatus?: string | null; lastText?: string; /** Its project's name, for somebody with several. */ project?: string }
export interface PlanTodo {
  id: string; title: string; kind?: string; due: string | null; at: number | null; done: boolean; fixed: boolean;
  /** Who set it, or where it came from. */
  from?: string | null; spaceId?: string;
  who?: string; payee?: string; payLink?: string; noteId?: string;
  /** How many times it was put off, and when it comes back. */
  snoozes?: number; remindAt?: number;
  /** Somebody else has it: they are the one who is asked when its time comes. */
  held?: string;
}
export interface PlanEvent {
  id: string; seriesId: string; title: string; start: number; end?: number; allDay: boolean; day: string; repeat: unknown; fixed: boolean; where?: string; spaceName?: string;
}
/** A call the bot will join, or is at now (`at`: when it began). */
export interface PlanMeeting { id: string; title: string; status: string; joinAt: number | null; startedAt?: number | null }
export interface PlanMail { id: number; companyId?: string; subject: string | null; summary: string | null; status: string; sendAt: number | null; createdAt: number }
/** The trip being planned: its first and last days when they could be read ("2026-12-26"), and how much is packed. */
export interface PlanTrip { id: string; place: string; from: string | null; to: string | null; nights: number; packed: number; of: number }

export interface PlanInput {
  now: number;
  /** The person's offset from UTC, in minutes (IST is 330). */
  tz: number;
  routines: readonly PlanRoutine[];
  codeSchedules: readonly PlanCodeSchedule[];
  /** The open to-dos (calendar openTasks): late, due soon, no day. */
  todos: readonly PlanTodo[];
  /** The calendar's next two weeks. */
  events: readonly PlanEvent[];
  meetings: readonly PlanMeeting[];
  mail: readonly PlanMail[];
  trips?: readonly PlanTrip[];
  look: (slug: string) => { name: string; color: string };
}

// ------------------------------------------------------------------ what is coming

/** A bot's slug from a routine's `bot`, which is an object, a slug or nothing. */
const slugOf = (b: PlanRoutine["bot"]): string => (typeof b === "string" ? b : b?.slug) || "tailzu";

const RANK: Record<PlanState, number> = { late: 0, on: 1, paused: 2 };
/** The same call on the calendar and on the meeting bot's list: its name is the same, and it starts within this of the other. */
const SAME_CALL_MS = 15 * MIN;
/** The bot is at the call, or on its way in: it has a row of its own under what is being done now. */
const LIVE_CALL: ReadonlySet<string> = new Set(["joining", "waiting", "in_call"]);

/** What a to-do is, beside its name: who a bill is paid to, who is waited on, who gave it. */
function todoLine(t: PlanTodo): Line {
  if (t.kind === "due") return [w("To pay"), ...(t.payee ? [v(trim(t.payee, 30))] : [])];
  if (t.kind === "wait") return [t.who ? w("Waiting on {who}", { who: trim(t.who, 30) }) : w("Waiting")];
  if (t.held) return [w("{who} has it", { who: trim(t.held, 30) })];
  if (t.spaceId && t.from && t.from !== "You") return [w("From {who}", { who: trim(t.from, 30) })];
  return [w(t.noteId ? "From a meeting" : "To-do")];
}

/** "Every Friday at 5 pm" as "Every Friday": the hour is said beside it, with the day it comes next. */
const schedule = (words: string): string => named(trim(words, 60).replace(/ at \d{1,2}(?::\d{2})? ?(?:am|pm)$/i, ""));

/** Everything planned, soonest first: what is late leads, what has no day follows, what the person paused is last. */
export function planFrom(input: PlanInput): PlanItem[] {
  const { now, tz } = input;
  const bot = (slug: string): ActivityBot => ({ slug, ...input.look(slug) });
  const out: PlanItem[] = [];
  const today = dayKey(now, tz);
  const midnight = (key: string): number => Date.parse(`${key}T00:00:00Z`) - tz * MIN;
  const nameOr = (s: unknown, ours: string): { title: string; head?: Phrase } => (named(s) ? { title: named(s) } : { title: ours, head: w(ours) });

  for (const t of input.todos) {
    if (t.done || !named(t.title)) continue;
    const kind = t.kind === "due" || t.kind === "wait" ? t.kind : "todo";
    // Put off with Later: it stands at the time it comes back, and is not late before that.
    const off = !!t.snoozes && t.remindAt !== undefined && t.remindAt > now && kind !== "wait";
    // A time said, else the day it is due, else none: a to-do with no day still waits on them, at the end.
    const timed = off ? t.remindAt! : t.at;
    const day = timed != null ? dayKey(timed, tz) : t.due;
    const late = !off && kind !== "wait" && !t.held && (t.at != null ? t.at < now : t.due != null && t.due < today);
    const line = todoLine(t);
    // Somebody else's to do, and its day has gone (Nudj has asked after it): it stands with what has no day, never at the top for ever, and says no day either.
    const over = (kind === "wait" || !!t.held) && !!day && day < today;
    out.push({
      id: `todo:${t.id}`, kind: "todo", ref: t.id, title: named(t.title), ...(over ? {} : timed != null ? { when: timeSaid(timed, now, tz) } : day ? { when: daySaid(day, now, tz) } : {}),
      line: off ? [w("Put off"), ...(kind === "todo" ? [] : line)] : line, at: over ? null : timed ?? (day ? midnight(day) : null), day: over ? null : day, bot: bot("plan"), state: late ? "late" : "on", task: kind,
      about: `pt:${t.id}`, ...(t.snoozes ? { snoozes: t.snoozes } : {}), ...(off ? { off: true as const } : {}), ...(t.fixed ? { fixed: true } : {}), ...(t.fixed && t.spaceId ? { given: true as const } : {}),
      ...(kind === "due" && t.payLink ? { pay: t.payLink } : {}), ...(kind === "due" && t.payee ? { owed: owedKey(t.title, t.payee) } : {}), open: { screenId: SCREENS.planItem, params: { kind: "task", id: t.id } },
    });
  }

  // Half an hour past its time with no word that it began, it is not coming any more (activityWork.ts says what became of it).
  const calls = input.meetings.filter((m) => m.status === "scheduled" && !(m.joinAt != null && now - m.joinAt > CALL_LATE_MS));
  for (const m of calls) {
    out.push({
      id: `meeting:${m.id}`, kind: "meeting", ref: m.id, ...nameOr(m.title, "A meeting"), when: m.joinAt != null ? timeSaid(m.joinAt, now, tz) : w("When it starts"),
      line: [w("X0 takes notes")], at: m.joinAt, day: m.joinAt != null ? dayKey(m.joinAt, tz) : null, bot: bot("mail"), state: "on",
      open: { screenId: SCREENS.meetMeeting, params: { m: m.id } },
    });
  }

  const has = [...calls, ...input.meetings.filter((m) => LIVE_CALL.has(m.status))].map((m) => ({ name: named(m.title).toLowerCase(), at: m.joinAt ?? m.startedAt ?? null }));
  const seen = new Set<string>();
  for (const e of [...input.events].sort((a, b) => a.start - b.start)) {
    const ends = Math.max(e.end ?? e.start, e.allDay ? e.start + DAY : e.start);
    const name = named(e.title);
    if (ends <= now || !name) continue;
    if (has.some((m) => m.at !== null && Math.abs(m.at - e.start) <= SAME_CALL_MS && m.name === name.toLowerCase())) continue;
    const series = e.seriesId || e.id;
    if (seen.has(series)) continue;
    seen.add(series);
    const repeats = typeof e.repeat === "string" ? e.repeat !== "none" && e.repeat !== "" : !!e.repeat;
    const place = trim(e.where, 40) || trim(e.spaceName, 40);
    out.push({
      id: `event:${e.id}`, kind: "event", ref: e.id, title: name, when: !e.allDay && e.start <= now ? w("Now") : e.allDay ? daySaid(e.day, now, tz) : timeSaid(e.start, now, tz),
      line: [...(place ? [v(place)] : []), ...(repeats ? [w("Repeats")] : []), ...(place || repeats ? [] : [w(e.allDay ? "All day" : "Calendar")])], at: e.start, day: e.day, bot: bot("plan"), state: "on",
      about: `pe:${e.id.replace("@", ".")}`, ...(repeats ? { repeats: true as const } : {}),
      open: { screenId: SCREENS.planItem, params: { kind: "event", id: e.id } },
    });
  }

  for (const r of input.mail) {
    if (r.status !== "scheduled" || r.sendAt == null) continue;
    const b = r.companyId ?? "";
    out.push({
      id: `mail:${b}:${r.id}`, kind: "mail", ref: String(r.id), ...nameOr(r.subject || r.summary, "A reply"), when: timeSaid(r.sendAt, now, tz), line: [w("Sends by itself")],
      at: r.sendAt, day: dayKey(r.sendAt, tz), bot: bot("mail"), state: "on", ...(b ? { open: { screenId: SCREENS.mailReply, params: { b, run: String(r.id) } } } : {}),
    });
  }

  for (const t of input.trips ?? []) {
    if (!named(t.place) || !t.from || (t.to ?? t.from) < today) continue;
    out.push({
      id: `trip:${t.id}`, kind: "trip", ref: t.id, title: named(t.place), when: t.from <= today ? w("Now") : daySaid(t.from, now, tz),
      line: [
        ...(t.nights ? [w(t.nights === 1 ? "{n} night" : "{n} nights", { n: t.nights })] : []), ...(t.of ? [w("{n} of {of} packed", { n: t.packed, of: t.of })] : []),
        ...(t.nights || t.of ? [] : [w("Trip")]),
      ],
      at: midnight(t.from), day: t.from, bot: bot("travel"), state: "on", open: { screenId: SCREENS.travel },
    });
  }

  const round = (kind: "routine" | "code", id: string, task: string, words: string, on: boolean, next: number | null, who: ActivityBot, open: FeedOpen, project = ""): void => {
    const at = on && next != null && Number.isFinite(next) ? next : null;
    out.push({
      id: `${kind}:${id}`, kind, ref: id, title: named(task), ...(at != null ? { when: timeSaid(at, now, tz) } : {}),
      line: [...(on ? [] : [w("Paused")]), ...(schedule(words) ? [w(schedule(words))] : []), ...(project ? [v(trim(project, 30))] : [])],
      at, day: at != null ? dayKey(at, tz) : null, bot: who, state: on ? "on" : "paused", repeats: true, open,
    });
  };
  for (const r of input.routines) round("routine", r.id, r.task, r.when, r.status === "on", r.next?.at ?? null, bot(slugOf(r.bot)), { screenId: SCREENS.routine, params: { id: r.id } });
  // Nowhere in Code is there a page for it: activityPage.ts has one.
  for (const s of input.codeSchedules) round("code", s.id, s.task, s.when, s.status === "on", s.nextAt, bot("code"), { screenId: SCREENS.activityOne, params: { id: `code:${s.id}` } }, s.project);
  // Late first, the newest of them on top (last week's is more use than last month's); then by time, no time last; held ones at the end.
  return out.sort((a, b) => RANK[a.state] - RANK[b.state]
    || (a.state === "late" ? (b.at ?? 0) - (a.at ?? 0) : (a.at ?? Infinity) - (b.at ?? Infinity) || 0)
    || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
