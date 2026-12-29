/**
 * THE COUNTING: WHAT THEY DO, WHERE THEIR ENERGY GOES AND WHAT THEY USE, BY RULES (docs/portrait.md §2).
 *
 *   countDays(input)        the last thirty days as numbers, one row a day
 *   linesFromDays(days)     what those numbers say, each only when there is enough of it to be a habit
 *   busiest(days, ...)      the stretch of hours most goes on in, for the planner (botsBots/plan.ts)
 *
 * WHAT IS COUNTED IS A LIST OF WHAT MAY BE (WORK), never a list of what may not: a kind of work nobody has thought about yet stays out. So
 * nothing done in an app they connected (Google's or any other), no mail, no payment, no order, no meeting off a calendar and no health
 * day can come in, and no amount of money is ever here. Keylessbord gives its meter alone: when, how many words, spoken or typed.
 *
 * Counted again from the start each day, so a day is never added twice and what was deleted at its source is gone from here too.
 * Pure: the records, the clock and the time zone are handed in.
 */
import { dayOf } from "../calendar/words.js";
import { DAY_MS, DAYS_KEPT, type DayCount, type Part, type PortraitLine } from "./types.js";

/** Each kind of work that counts (botsBots/activityWork.ts WorkKind), the group it is in, and about how much of a person's effort one is. */
const WORK: Readonly<Record<string, { group: Group; effort: number }>> = {
  job: { group: "code", effort: 5 },
  film: { group: "made", effort: 5 }, scene: { group: "made", effort: 4 }, picture: { group: "made", effort: 2 }, subs: { group: "made", effort: 3 }, dub: { group: "made", effort: 3 },
  page: { group: "pages", effort: 4 },
  bot: { group: "bots", effort: 4 },
  note: { group: "notes", effort: 3 }, room: { group: "notes", effort: 3 },
  todo: { group: "todos", effort: 1 },
  computer: { group: "handed", effort: 2 }, errand: { group: "handed", effort: 2 }, did: { group: "handed", effort: 1 }, found: { group: "looked", effort: 1 },
};
type Group = "code" | "made" | "pages" | "bots" | "notes" | "todos" | "handed" | "looked";
const SAID: Readonly<Record<Group, string>> = {
  code: "code", made: "pictures and video", pages: "pages", bots: "making bots", notes: "notes and recordings", todos: "to-dos",
  handed: "jobs handed to X0", looked: "looking things up",
};
const EFFORT: Readonly<Record<string, number>> = Object.fromEntries(Object.values(WORK).map((w) => [w.group, Math.max(...Object.values(WORK).filter((x) => x.group === w.group).map((x) => x.effort))]));

export interface CountedWork { kind: string; group: string; state: string; at: number; title?: string }
export interface CountInput {
  work: readonly CountedWork[];
  /** Their own messages to their bots: which bot and when. */
  turns: ReadonlyArray<{ bot: string; at: number }>;
  /** Keylessbord's meter. */
  meter: ReadonlyArray<{ at: number; words: number; voice: boolean }>;
  now: number;
  tz: number;
  /** Nothing before this. */
  since?: number;
}

/** Whether a piece of work counts: a kind on the list, over and done, and no bill ("pay" is a paid due). */
export const counts = (w: Pick<CountedWork, "kind" | "group" | "state">): boolean => Object.hasOwn(WORK, w.kind) && w.state === "done" && w.group !== "pay";

const empty = (d: string): DayCount => ({ d, k: {}, b: {}, h: new Array<number>(24).fill(0), w: 0, v: 0 });
const inc = (m: Record<string, number>, k: string, n = 1): void => { m[k] = (m[k] ?? 0) + n; };

export function countDays(i: CountInput): DayCount[] {
  const from = Math.max(i.since ?? 0, i.now - DAYS_KEPT * DAY_MS);
  const by = new Map<string, DayCount>();
  const at = (t: number): { day: DayCount; hour: number } | null => {
    if (!(t >= from && t <= i.now)) return null;
    const d = dayOf(t, i.tz);
    if (!by.has(d)) by.set(d, empty(d));
    return { day: by.get(d)!, hour: new Date(t + i.tz * 60_000).getUTCHours() };
  };
  for (const w of i.work) {
    if (!counts(w)) continue;
    const x = at(w.at);
    if (x) { inc(x.day.k, WORK[w.kind]!.group); x.day.h[x.hour]! += 2; }
  }
  for (const t of i.turns) {
    const x = at(t.at);
    if (x) { inc(x.day.b, t.bot); x.day.h[x.hour]! += 1; }
  }
  for (const m of i.meter) {
    const x = at(m.at);
    if (!x) continue;
    x.day.w += m.words;
    if (m.voice) x.day.v += m.words;
    x.day.h[x.hour]! += 1;
  }
  return [...by.values()].sort((a, b) => a.d.localeCompare(b.d));
}

// ===================================================================== what the numbers say

/** A habit needs this many days with something in them, and this much in all. */
const DAYS_MIN = 5, MOVES_MIN = 20;
const WINDOW = 3;

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const total = (days: readonly DayCount[], f: (d: DayCount) => Record<string, number>): Array<[string, number]> => {
  const m: Record<string, number> = {};
  for (const d of days) for (const [k, n] of Object.entries(f(d))) inc(m, k, n);
  return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
export const hourSaid = (h: number): string => { const x = ((h % 24) + 24) % 24; return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? "am" : "pm"}`; };
const listed = (xs: readonly string[]): string => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The `width` hours in a row most goes on in, of those between `from` and `to`; null when no stretch stands out, or there is too little. */
export function busiest(days: readonly DayCount[], o: { width?: number; from?: number; to?: number } = {}): { from: number; to: number } | null {
  const width = o.width ?? WINDOW, from = o.from ?? 0, to = o.to ?? 24, whole = from === 0 && to === 24;
  const h = new Array<number>(24).fill(0);
  let active = 0;
  for (const d of days) { const got = sum(d.h.slice(from, to)); if (got) active += 1; for (let i = from; i < to; i += 1) h[i]! += d.h[i] ?? 0; }
  const all = sum(h);
  if (active < DAYS_MIN || all < MOVES_MIN) return null;
  let best = { at: from, n: -1 };
  for (let s = from; s < (whole ? 24 : to - width + 1); s += 1) {
    let n = 0;
    for (let i = 0; i < width; i += 1) n += h[(s + i) % 24]!;
    if (n > best.n) best = { at: s, n };
  }
  // Half as much again as an even day would have put there.
  return best.n / all >= Math.min(0.9, 1.5 * (width / (to - from))) ? { from: best.at, to: (best.at + width) % 24 } : null;
}

const effortOf = (days: readonly DayCount[]): Array<[string, number]> => total(days, (d) => Object.fromEntries(Object.entries(d.k).map(([g, n]) => [g, n * (EFFORT[g] ?? 1)])));

/** `nameOf`: a bot's name by its slug; one that has none any more is not said. */
export function linesFromDays(days: readonly DayCount[], o: { nameOf?: (slug: string) => string | null } = {}): PortraitLine[] {
  const active = days.filter((d) => sum(d.h) > 0);
  const out: PortraitLine[] = [];
  if (active.length < DAYS_MIN) return out;
  const noon = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const first = noon(active[0]!.d), last = noon(active[active.length - 1]!.d);
  const put = (id: string, part: Part, text: string, n: number) => out.push({ id, part, text, mark: "seen", from: "counts", at: [], n, first, last });

  const work = total(active, (d) => d.k).filter(([g]) => Object.hasOwn(SAID, g));
  const made = sum(work.map(([, n]) => n));
  if (made >= 8) {
    const most = work.filter(([, n]) => n >= Math.max(2, made * 0.12)).slice(0, 3);
    put("doing.most", "doing", `Mostly does ${listed(most.map(([g]) => SAID[g as Group]))} with X0`, made);
  }

  const peak = busiest(active);
  if (peak) put("energy.peak", "energy", `Most active from ${hourSaid(peak.from)} to ${hourSaid(peak.to)}`, sum(active.map((d) => sum(d.h))));
  const weekday = active.filter((d) => { const w = new Date(`${d.d}T00:00:00Z`).getUTCDay(); return w !== 0 && w !== 6; });
  const load = (l: readonly DayCount[]) => sum(l.map((d) => sum(d.h)));
  // Two weeks at least, or a start on a Monday would read as a habit.
  if (active.length >= 8 && last - first >= 13 * DAY_MS) {
    const share = load(weekday) / load(active);
    if (share >= 0.9) put("energy.days", "energy", "Active on weekdays, hardly at weekends", active.length);
    else if (share <= 0.45) put("energy.days", "energy", "Most active at weekends", active.length);
  }
  const effort = effortOf(active), all = sum(effort.map(([, n]) => n));
  if (made >= 8 && effort[0] && effort[0][1] / all >= 0.45) put("energy.where", "energy", `Most of the effort goes into ${SAID[effort[0][0] as Group]}`, made);
  // Lately, against before: only when each side has enough to have a favourite.
  const cut = last - 9 * DAY_MS;
  const late = active.filter((d) => noon(d.d) > cut), before = active.filter((d) => noon(d.d) <= cut);
  const top = (l: readonly DayCount[]) => { const e = effortOf(l); return e[0] && sum(total(l, (d) => d.k).map(([, n]) => n)) >= 5 && e[0][1] / sum(e.map(([, n]) => n)) >= 0.5 ? e[0][0] : null; };
  const now = top(late), was = top(before);
  if (now && was && now !== was) put("energy.shift", "energy", `Lately more on ${SAID[now as Group]}, less on ${SAID[was as Group]}`, made);

  const bots = total(active, (d) => d.b), turns = sum(bots.map(([, n]) => n));
  if (turns >= 15) {
    const names = bots.filter(([, n]) => n >= Math.max(3, turns * 0.15)).slice(0, 3).map(([s]) => o.nameOf?.(s) ?? null).filter((x): x is string => !!x);
    if (names.length) put("interacting.bots", "interacting", `Talks to ${listed(names)} the most`, turns);
  }

  const words = sum(active.map((d) => d.w)), spoken = sum(active.map((d) => d.v)), wrote = active.filter((d) => d.w > 0).length;
  if (words >= 1000 && wrote >= DAYS_MIN) {
    if (spoken / words >= 0.75) put("saying.voice", "saying", "Speaks what they write far more than they type it", words);
    else if (spoken / words <= 0.25) put("saying.voice", "saying", "Types far more than they speak", words);
  }
  return out;
}
