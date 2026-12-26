/**
 * ACTIVITIES: THE BOARD (the tab is experience/bots/screens/bots/activities.ts; the rows come from activityWork.ts and activityPlan.ts).
 *
 *   boardOf(work, plan, { now, tz, cleared })  ->  { needs, doing, coming, earlier }     every row there is, each in one place
 *   comingFirst(coming, now, tz)               ->  the same, in the order they earn a place on the tab
 *   foldDays(rows, tz)                         ->  a day's small things together, as the tab draws them
 *   tabOf(board, { now, tz })                  ->  what the tab is given of it: the first rows of each part, and how many there are
 *   doneToday(work, now, tz)                   ->  how much was finished today (the daily push says the same number)
 *
 * FOUR PLACES, AND A THING IS IN THE FIRST THAT IS TRUE OF IT:
 *
 *   needs     a bot, or somebody, has stopped until they answer; or it is theirs to do and its day is up. What runs out first is first
 *   doing     being done this minute, or held by something that is not them (a computer that is off, today's limit)
 *   coming    planned: by day, then what comes round again, then what has no day
 *   earlier   what it came to, the latest first
 *
 * ONE THING, ONE ROW. A missed call about a bill that is still to be paid is said on the bill ("X0 called 5:02 pm"), and is no row of its own. So is
 * "Dad can't do it" about a to-do that is still open. What somebody is asked about in `needs` is not also in `coming`.
 *
 * SMALL THINGS ARE ONE ROW A DAY (foldDays): to-dos ticked from two; pictures, changes in one app, what Talk found and what Ask did from three. A bill paid, something somebody else
 * did, and anything that did not finish are never folded away: those are what people come to check.
 *
 * WHAT IS ONLY WORTH A GLANCE TAKES NO PLACE FROM WHAT WAS DONE (`quiet`: a day's plain answers, a page nobody reads any more). It is not counted as a thing finished, and it is
 * given only the places the rest leaves (roomFor), on the tab and on the whole list.
 *
 * NOTHING NAGS FOR EVER. What runs out has an end of its own (activityWork.ts). What does not (a film waiting for a go, a routine that stopped, a to-do whose day
 * has gone) is asked for a week. After that a film is a row in `earlier`, with the same words and the same page; a to-do is on the whole list, under Late.
 *
 * BUT WHAT STANDS STILL UNTIL IT IS ANSWERED IS HERE UNTIL IT IS (WAITS): somebody's mail, somebody asking for a share of the plan, and a job of Xode's, which can only
 * be answered or stopped. The mark on the tab counts the last two for as long (experience/bots/live.ts), and a mark with nothing here to answer for it would be a
 * riddle. After a week they stand last, so an old one is never in the way of today's.
 *
 * Pure.
 */
import { v, w, type Phrase } from "../experience/say.js";
import type { PlanItem } from "./activityPlan.js";
import { clock, DAY, dayKey, startOfDay } from "./activityWhen.js";
import { PAID_MS, type WorkItem } from "./activityWork.js";

/** A row of the board: one piece of work, or a few small ones together. */
export interface WorkRow extends WorkItem {
  /** What it holds, the latest first. */
  parts?: WorkItem[];
  /** Theirs to do (`due`, `late`): the bill or the to-dos themselves, for their controls. */
  plan?: PlanItem[];
}

export interface Board {
  needs: WorkRow[];
  doing: WorkItem[];
  coming: PlanItem[];
  earlier: WorkItem[];
  /** The to-dos that are late, every one, where the one row they stand in cannot show them all (HELD_MAX): the whole list has them (allComing). */
  late: PlanItem[];
}

export interface BoardOptions {
  now: number;
  tz: number;
  /** Rows the person cleared (you/settings.ts privacy.cleared). What still needs an answer is never hidden by it. */
  cleared?: ReadonlySet<string>;
}

/** How long something with no end of its own is asked for, and how long something held is still "doing". */
export const ASKED_MS = 7 * DAY;
/** How far back `earlier` goes, and its most rows: what is older is on its own bot's page. */
export const EARLIER_DAYS = 30;
export const EARLIER_MAX = 60;
/** The most `coming` holds. */
export const COMING_MAX = 60;
/** The most a folded row unfolds to; and how many of them it shows before the rest are behind a link. */
const PARTS_MAX = 20;
export const HELD_MAX = 8;
/** What was over long ago keeps at least this many places on the whole list, and never takes all of them from what is really coming. */
const LATE_MIN = 20;

// ===================================================================== what needs them

/** What is asked for has an end within a day: the sooner the end, the sooner it is said. The rest follow, each by what is lost by waiting. */
const AFTER: Partial<Record<WorkItem["kind"], number>> = { ask: 0, share: 0, due: 1, job: 2, film: 3, capture: 4, errand: 4, late: 5, routine: 6, mail: 7 };
/** Nothing ends these but an answer. */
const WAITS: ReadonlySet<WorkItem["kind"]> = new Set(["mail", "job", "share"]);

function needsOrder(a: WorkItem, b: WorkItem, now: number): number {
  const soon = (x: WorkItem): number => (x.until !== undefined && x.until - now <= DAY ? x.until : Infinity);
  const byEnd = soon(a) - soon(b);
  if (Number.isFinite(byEnd) && byEnd) return byEnd;
  if (soon(a) !== soon(b)) return soon(a) < soon(b) ? -1 : 1;
  const old = (x: WorkItem): number => (WAITS.has(x.kind) && now - x.at >= ASKED_MS ? 1 : 0);
  return old(a) - old(b) || (AFTER[a.kind] ?? 6) - (AFTER[b.kind] ?? 6) || b.at - a.at || a.id.localeCompare(b.id);
}

/** Names in a row's second line, as many as a line could ever show. */
const names = (list: readonly { title: string }[]): string => list.slice(0, 6).map((x) => x.title).join(", ").slice(0, 160);

/** A bill whose day is up, a row each: what somebody comes to check, and each has its own way to be paid. */
function dueRow(p: PlanItem, now: number, tz: number): WorkRow {
  const late = p.state === "late";
  return {
    id: p.id, kind: "due", ref: p.ref, group: "pay", bot: p.bot, title: p.title, at: p.at ?? 0, state: "needs", plan: [p],
    line: [w(late ? "Late" : "Last day today"), ...(p.news ? [p.news] : p.line.slice(1))], ...(late && p.when ? { when: p.when } : {}), ...(late ? {} : { until: startOfDay(now, tz) + DAY }),
    ...(p.open ? { open: p.open } : {}), ...(p.about ? { about: p.about } : {}),
  };
}

/** The to-dos whose day has gone: one is itself, more are one row that opens to them. Ten of them are not ten things that need an answer now. */
function lateRow(list: readonly PlanItem[]): WorkRow | null {
  const [p] = list;
  if (!p) return null;
  const base = { kind: "late" as const, group: "plan" as const, bot: p.bot, at: p.at ?? 0, state: "needs" as const };
  if (list.length > 1) {
    const n = list.length;
    return { ...base, id: "late", ref: "late", title: `${n} to-dos are late`, head: w("{n} to-dos are late", { n }), line: [v(names(list))], plan: list.slice(0, PARTS_MAX) };
  }
  return {
    ...base, id: p.id, ref: p.ref, title: p.title, line: [w("Late"), ...(p.news ? [p.news] : p.given ? p.line : [])], ...(p.when ? { when: p.when } : {}), plan: [p],
    ...(p.open ? { open: p.open } : {}), ...(p.about ? { about: p.about } : {}),
  };
}

// ===================================================================== a day's small things, one row

/** What folds, and from how many: the fold's key inside its day, and its words. */
function foldOf(x: WorkItem): { key: string; from: number; words: string } | null {
  if (x.state !== "done" || x.part) return null;
  if (x.kind === "todo" && x.group === "plan") return { key: "todo", from: 2, words: "{n} to-dos done" };
  if (x.kind === "picture") return { key: "picture", from: 3, words: "{n} pictures made" };
  if (x.kind === "task" && x.app) return { key: `task:${x.app}`, from: 3, words: "{n} changes made" };
  if (x.kind === "found") return { key: "found", from: 3, words: "{n} things from Talk" };
  if (x.kind === "did") return { key: "did", from: 3, words: "{n} things done on your computer" };
  return null;
}

/** The rows, the small ones of a day together where there are enough of them. In: the latest first. Out: the same. */
export function foldDays(rows: readonly WorkItem[], tz: number): WorkRow[] {
  const together = new Map<string, WorkItem[]>();
  for (const x of rows) {
    const f = foldOf(x);
    if (f) { const k = `${dayKey(x.at, tz)}:${f.key}`; together.set(k, [...(together.get(k) ?? []), x]); }
  }
  const drawn = new Set<string>();
  const out: WorkRow[] = [];
  for (const x of rows) {
    const f = foldOf(x);
    const k = f ? `${dayKey(x.at, tz)}:${f.key}` : "";
    const parts = f ? together.get(k)! : [];
    if (!f || parts.length < f.from) { out.push(x); continue; }
    if (drawn.has(k)) continue;
    drawn.add(k);
    const n = parts.length;
    // Standing where its newest is, and named by its day, so it is the same row all day however many more are added.
    out.push({
      id: `fold:${k.replace(/[^A-Za-z0-9_.:-]+/g, "-")}`, kind: x.kind, ref: k, group: x.group, bot: x.bot, title: f.words.replace("{n}", String(n)), head: w(f.words, { n }), at: x.at,
      state: "done", line: [v(x.kind === "task" ? x.app! : names(parts))], parts: parts.slice(0, PARTS_MAX), ...(x.app ? { app: x.app } : {}),
    });
  }
  return out;
}

/** The first `most` of a list, the latest first: what was done, and of the quiet ones as many as there is room left for beside it. */
export function roomFor<T extends WorkItem>(rows: readonly T[], most: number): T[] {
  let left = most - rows.filter((x) => !x.quiet).length;
  if (left >= 0) return rows.filter((x) => !x.quiet || left-- > 0).slice(0, most);
  return rows.filter((x) => !x.quiet).slice(0, most);
}

// ===================================================================== the board

/** What is said on the thing's own row when a missed call or somebody's "can't" was about it. */
const newsOf = (x: WorkItem, now: number, tz: number): Phrase => (x.kind === "call" && dayKey(x.at, tz) === dayKey(now, tz) ? w("X0 called {time}", { time: clock(x.at, tz) }) : x.line[0]!);

/** Theirs to do, and its day is up: a row under Needs you. */
const pressing = (p: PlanItem, now: number, today: string): boolean =>
  p.kind === "todo" && (p.state === "late" ? now - (p.at ?? 0) < ASKED_MS + DAY : p.task === "due" && p.day === today && !p.off);

/** As many as one page can hold (more is over the byte limit), what is really coming first, and of what is late the newest. */
function fit(late: readonly PlanItem[], rest: readonly PlanItem[]): PlanItem[] {
  return [...late.slice(-Math.max(LATE_MIN, COMING_MAX - rest.length)), ...rest].slice(0, COMING_MAX);
}

/** The whole list behind "See all": what is coming, and the late ones their row had no room for. */
export const allComing = (b: Board): PlanItem[] => (b.late.length ? fit([...b.coming.filter((p) => p.state === "late"), ...b.late], b.coming.filter((p) => p.state !== "late")) : b.coming);

export function boardOf(all: readonly WorkItem[], days: readonly PlanItem[], o: BoardOptions): Board {
  const { now, tz } = o;
  const today = dayKey(now, tz);
  // ONE PAYMENT, ONE ROW. Paid by asking Talk, a bill of the plan is under Earlier as "You paid" and is not asked for again. (It stays in the plan until it is ticked there.)
  const paid = (p: PlanItem): boolean => !!p.owed && p.at !== null && all.some((x) => x.kind === "pay" && x.state === "done" && x.owed === p.owed && x.at >= p.at! - PAID_MS);
  // Asked for in Talk and not paid yet, on the day it is due: Talk's link is the bill's own Pay.
  const links = new Map<string, WorkItem>();
  for (const x of all) if (x.kind === "pay" && x.state === "needs" && x.owed && x.open?.params?.upi) links.set(x.owed, x);
  const onBill = new Set<string>();
  const cards = new Map(all.filter((x) => x.kind === "ask" && x.act && x.about).map((x) => [x.about!, x]));
  const onCard = new Map<string, WorkItem>();
  const plan = days.filter((p) => !paid(p)).map((p): PlanItem => {
    const x = p.owed ? links.get(p.owed) : undefined;
    if (!x) return p;
    const card = p.about ? cards.get(p.about) : undefined;
    // Nudj is asking about this very bill: its card is the row, so the way to pay goes on the card. A bill with no row of its own takes no link: the link keeps its own.
    if (card?.act) onCard.set(card.id, { ...card, act: { ...card.act, buttons: [{ id: "pay", label: "Pay", primary: true, open: { screen: x.open!.screenId, params: x.open!.params } }, ...card.act.buttons.map((b) => ({ ...b, primary: false }))] } } as WorkItem);
    else if (!pressing(p, now, today)) return p;
    onBill.add(x.id);
    return { ...p, pay: p.pay ?? String(x.open!.params!.upi) };
  });
  const work = all.filter((x) => !onBill.has(x.id)).map((x) => onCard.get(x.id) ?? x);
  const asked = (x: WorkItem): boolean => x.state === "needs" && (x.until !== undefined ? x.until > now : WAITS.has(x.kind) || now - x.at < ASKED_MS);
  const going = (x: WorkItem): boolean => x.state === "working" || (x.state === "held" && now - x.at < ASKED_MS);

  const answers = work.filter(asked);
  const doing = work.filter((x) => !asked(x) && going(x));

  // News about something that is still on the list belongs on that thing's row; about something asked just above, or already ticked, it says nothing new.
  const said = new Set([...answers.map((x) => x.id), ...answers.map((x) => x.about)].filter((x): x is string => !!x));
  const listed = new Set(plan.map((p) => p.about).filter((x): x is string => !!x));
  const ticked = new Set(work.flatMap((x) => (x.kind === "todo" ? [`pt:${x.ref}`] : x.kind === "pay" && x.state === "done" && x.about ? [x.about] : [])));
  const theirs = new Set(work.filter((x) => x.kind === "follow" && x.state === "done").map((x) => x.about));
  const news = new Map<string, WorkItem>();
  const told = (x: WorkItem): boolean => {
    if (!x.about || (x.kind !== "call" && !(x.kind === "follow" && x.state === "failed"))) return false;
    // A call names one day of a series ("pe:<id>.<day>:<day>"); the plan's row for it is the event.
    const about = x.about.startsWith("pe:") ? x.about.split(":").slice(0, 2).join(":") : x.about;
    if (listed.has(about) && !said.has(about)) { if (!news.has(about)) news.set(about, x); return true; }
    return said.has(about) || ticked.has(about) || theirs.has(about);
  };
  const since = now - EARLIER_DAYS * DAY;
  const earlier = work.filter((x) => !asked(x) && !going(x) && x.at >= since && !told(x) && !o.cleared?.has(x.id));

  // Theirs to do, and the day is up: with what is waiting for them, for as long as anything is asked.
  const open = plan.filter((p) => !said.has(p.id) && !(p.about && said.has(p.about)))
    .map((p): PlanItem => { const n = p.about ? news.get(p.about) : undefined; return n ? { ...p, news: newsOf(n, now, tz) } : p; });
  const up = open.filter((p) => pressing(p, now, today));
  const bills = up.filter((p) => p.task === "due").map((p) => dueRow(p, now, tz));
  const behind = up.filter((p) => p.task !== "due");
  const late = lateRow(behind);
  const rest = open.filter((p) => !pressing(p, now, today));

  const needs = [...answers, ...bills, ...(late ? [late] : [])].sort((a, b) => needsOrder(a, b, now));
  return { needs, doing, coming: fit(rest.filter((p) => p.state === "late"), rest.filter((p) => p.state !== "late")), earlier: roomFor(earlier, EARLIER_MAX), late: behind.length > HELD_MAX ? behind : [] };
}

/**
 * What the tab has room for, in the order it earns its place: what happens once, and what comes round today or tomorrow; then the rest of what comes round;
 * then what is over a week late, and what the person paused. A weekly routine never pushes Friday's dentist off the tab.
 */
export function comingFirst(coming: readonly PlanItem[], now: number, tz: number): PlanItem[] {
  const tomorrow = dayKey(now + DAY, tz);
  const place = (p: PlanItem): number => (p.state === "late" ? 2 : p.state === "paused" ? 3 : !p.repeats || (p.day !== null && p.day <= tomorrow) ? 0 : 1);
  return coming.map((p, n) => ({ p, n })).sort((a, b) => place(a.p) - place(b.p) || a.n - b.n).map((x) => x.p);
}

/** What was finished today, counted as things (never as rows): the daily push says it, and it is the number of what is under Earlier (`cleared`: what they took off it). */
export function doneToday(work: readonly WorkItem[], now: number, tz: number, cleared?: ReadonlySet<string>): number {
  const today = dayKey(now, tz);
  return work.filter((x) => x.state === "done" && !x.quiet && dayKey(x.at, tz) === today && !cleared?.has(x.id)).length;
}

// ===================================================================== what the tab is given

/** The most rows of each part the tab is given. It shows the first few of `needs` and `doing`, and the rest of them in place. */
export const TAB = { needs: 20, doing: 20, coming: 5, earlier: 8 } as const;

export interface Tab {
  needs: WorkRow[];
  doing: WorkItem[];
  /** What earned a place on the tab, in the order it earned it (comingFirst): the screen takes as many as it has room for. */
  coming: PlanItem[];
  /** The latest, a day's small things together. */
  earlier: WorkRow[];
  /** How many there are of each, whole. */
  counts: { needs: number; doing: number; coming: number; earlier: number };
}

export const tabOf = (b: Board, o: { now: number; tz: number }): Tab => ({
  needs: b.needs.slice(0, TAB.needs),
  doing: b.doing.slice(0, TAB.doing),
  // Over a week late is on the whole list, under Late; it is asked about there and not again here.
  coming: comingFirst(b.coming.filter((p) => p.state !== "late"), o.now, o.tz).slice(0, TAB.coming),
  // What they said no to or stopped is no news to them.
  earlier: roomFor(foldDays(b.earlier.filter((x) => x.state !== "stopped"), o.tz), TAB.earlier),
  counts: { needs: b.needs.length, doing: b.doing.length, coming: b.coming.length, earlier: b.earlier.length },
});
