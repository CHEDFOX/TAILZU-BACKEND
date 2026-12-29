/**
 * THE COUNTING: WHAT THEY DO, WHERE THEIR ENERGY GOES AND WHAT THEY USE, BY RULES (docs/portrait.md §2).
 *
 *   countDays(input)          what was done as numbers, one row a day
 *   addDays(kept, days, from) the days counted now put with everything counted before, the old ones added up by month
 *   linesFrom(counted)        what all those numbers say, each only when there is enough of it to be a habit
 *   busiest(counted, ...)     the stretch of hours most goes on in, for the planner (botsBots/plan.ts)
 *
 * WHAT IS COUNTED IS A LIST OF WHAT MAY BE (WORK), never a list of what may not: a kind of work nobody has thought about yet stays out. So
 * nothing done in an app they connected (Google's or any other), no mail, no payment, no order, no meeting off a calendar and no health
 * day can come in, and no amount of money is ever here. Keylessbord gives its meter alone: when, how many words, spoken or typed.
 *
 * ALL OF IT, SINCE THEY JOINED. The first count reads everything there is. After it the last thirty days are counted again each day, so a day is
 * never added twice, and what is older stands as numbers. Everything counts, and newer counts for more: half as much for every six months of
 * age, so an old habit fades as a new one takes its place and is never simply forgotten.
 * Pure: the records, the clock and the time zone are handed in.
 */
import { dayOf } from "../calendar/words.js";
import { DAY_MS, DAYS_KEPT, type Counted, type DayCount, type MonthCount, type Part, type PortraitLine } from "./types.js";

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
  const from = i.since ?? 0;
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

// ===================================================================== all of it together

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const load = (d: DayCount): number => sum(d.h);
const noon = (d: string): number => Date.parse(`${d}T12:00:00Z`);
const weekend = (d: string): boolean => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w === 0 || w === 6; };
const dayBefore = (d: string, n: number): string => new Date(noon(d) - n * DAY_MS).toISOString().slice(0, 10); // clock: a day's own name, moved by whole days

/**
 * `days`, counted now, put with what is kept: a day from `from` on is as it was counted now, and one before it as it was kept. "" counts all of it
 * anew. Those more than DAYS_KEPT before `today` go into their month.
 */
export function addDays(kept: Counted, days: readonly DayCount[], from: string, today: string): Counted {
  const all = [...(from ? kept.days.filter((d) => d.d < from) : []), ...days.filter((d) => d.d >= from)].sort((a, b) => a.d.localeCompare(b.d));
  const cut = dayBefore(today, DAYS_KEPT);
  const months = new Map((from ? kept.months : []).map((m) => [m.d, structuredClone(m)]));
  for (const d of all) {
    if (d.d >= cut) break;
    if (!load(d)) continue;
    const id = d.d.slice(0, 7), m: MonthCount = months.get(id) ?? { ...empty(id), f: d.d, t: d.d, n: 0, e: 0 };
    for (const [k, n] of Object.entries(d.k)) inc(m.k, k, n);
    for (const [k, n] of Object.entries(d.b)) inc(m.b, k, n);
    d.h.forEach((n, h) => { m.h[h]! += n; });
    m.w += d.w; m.v += d.v; m.n += 1;
    if (weekend(d.d)) m.e += load(d);
    if (d.d < m.f) m.f = d.d;
    if (d.d > m.t) m.t = d.d;
    months.set(id, m);
  }
  return { days: all.filter((d) => d.d >= cut), months: [...months.values()].sort((a, b) => a.d.localeCompare(b.d)) };
}

// ===================================================================== what the numbers say

/** A habit needs this many days with something in them, and this much in all. */
const DAYS_MIN = 5, MOVES_MIN = 20;
const WINDOW = 3;
/** Half as much for every one of these. */
const HALF_LIFE = 182 * DAY_MS;

/** A day or a month with something in it, and how much it counts now. */
type Span = MonthCount & { at: number; by: number };
function spansOf(c: Counted): Span[] {
  const all: MonthCount[] = [...c.months, ...c.days.filter((d) => load(d) > 0).map((d) => ({ ...d, f: d.d, t: d.d, n: 1, e: weekend(d.d) ? load(d) : 0 }))];
  const last = Math.max(...all.map((x) => noon(x.t)));
  return all.map((x) => { const at = (noon(x.f) + noon(x.t)) / 2; return { ...x, at, by: 0.5 ** ((last - at) / HALF_LIFE) }; });
}

/** One name's share: what it weighs now, and how many there have been. */
type Share = [name: string, weighs: number, n: number];
const total = (spans: readonly Span[], f: (d: DayCount) => Record<string, number>): Share[] => {
  const m = new Map<string, { w: number; n: number }>();
  for (const s of spans) for (const [k, n] of Object.entries(f(s))) { const x = m.get(k) ?? { w: 0, n: 0 }; m.set(k, { w: x.w + n * s.by, n: x.n + n }); }
  return [...m].map(([k, x]): Share => [k, x.w, x.n]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
const weight = (l: readonly Share[]): number => sum(l.map(([, w]) => w));
const many = (l: readonly Share[]): number => sum(l.map(([, , n]) => n));

export const hourSaid = (h: number): string => { const x = ((h % 24) + 24) % 24; return `${x % 12 === 0 ? 12 : x % 12} ${x < 12 ? "am" : "pm"}`; };
const listed = (xs: readonly string[]): string => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The `width` hours in a row most goes on in, of those between `from` and `to`; null when no stretch stands out, or there is too little. */
export function busiest(c: Counted, o: { width?: number; from?: number; to?: number } = {}): { from: number; to: number } | null {
  const width = o.width ?? WINDOW, from = o.from ?? 0, to = o.to ?? 24, whole = from === 0 && to === 24;
  const h = new Array<number>(24).fill(0);
  let active = 0, moves = 0;
  for (const s of spansOf(c)) {
    const got = sum(s.h.slice(from, to));
    if (got) active += s.n;
    moves += got;
    for (let i = from; i < to; i += 1) h[i]! += (s.h[i] ?? 0) * s.by;
  }
  const all = sum(h);
  if (active < DAYS_MIN || moves < MOVES_MIN) return null;
  let best = { at: from, n: -1 };
  for (let s = from; s < (whole ? 24 : to - width + 1); s += 1) {
    let n = 0;
    for (let i = 0; i < width; i += 1) n += h[(s + i) % 24]!;
    if (n > best.n) best = { at: s, n };
  }
  // Half as much again as an even day would have put there.
  return best.n / all >= Math.min(0.9, 1.5 * (width / (to - from))) ? { from: best.at, to: (best.at + width) % 24 } : null;
}

const effortOf = (spans: readonly Span[]): Share[] => total(spans, (d) => Object.fromEntries(Object.entries(d.k).map(([g, n]) => [g, n * (EFFORT[g] ?? 1)])));

/** `nameOf`: a bot's name by its slug; one that has none any more is not said. */
export function linesFrom(c: Counted, o: { nameOf?: (slug: string) => string | null } = {}): PortraitLine[] {
  const spans = spansOf(c), active = sum(spans.map((s) => s.n));
  const out: PortraitLine[] = [];
  if (active < DAYS_MIN) return out;
  const first = Math.min(...spans.map((s) => noon(s.f))), last = Math.max(...spans.map((s) => noon(s.t)));
  const put = (id: string, part: Part, text: string, n: number) => out.push({ id, part, text, mark: "seen", from: "counts", at: [], n, first, last });

  const work = total(spans, (d) => d.k).filter(([g]) => Object.hasOwn(SAID, g));
  const made = many(work);
  if (made >= 8) {
    const most = work.filter(([, w, n]) => n >= 2 && w >= weight(work) * 0.12).slice(0, 3);
    put("doing.most", "doing", `Mostly does ${listed(most.map(([g]) => SAID[g as Group]))} with X0`, made);
  }

  const peak = busiest(c);
  if (peak) put("energy.peak", "energy", `Most active from ${hourSaid(peak.from)} to ${hourSaid(peak.to)}`, sum(spans.map(load)));
  // Two weeks at least, or a start on a Monday would read as a habit.
  if (active >= 8 && last - first >= 13 * DAY_MS) {
    const share = 1 - sum(spans.map((s) => s.e * s.by)) / sum(spans.map((s) => load(s) * s.by));
    if (share >= 0.9) put("energy.days", "energy", "Active on weekdays, hardly at weekends", active);
    else if (share <= 0.45) put("energy.days", "energy", "Most active at weekends", active);
  }
  const effort = effortOf(spans);
  if (made >= 8 && effort[0] && effort[0][1] / weight(effort) >= 0.45) put("energy.where", "energy", `Most of the effort goes into ${SAID[effort[0][0] as Group]}`, made);
  // Lately, against everything before: the last month of a longer history, ten days of a short one; only when each side has enough to have a favourite.
  const cut = last - (last - first >= 60 * DAY_MS ? 29 : 9) * DAY_MS;
  const top = (l: readonly Span[]) => { const e = effortOf(l); return e[0] && many(total(l, (d) => d.k)) >= 5 && e[0][1] / weight(e) >= 0.5 ? e[0][0] : null; };
  const now = top(spans.filter((s) => s.at > cut)), was = top(spans.filter((s) => s.at <= cut));
  if (now && was && now !== was) put("energy.shift", "energy", `Lately more on ${SAID[now as Group]}, less on ${SAID[was as Group]}`, made);

  const bots = total(spans, (d) => d.b), turns = many(bots);
  if (turns >= 15) {
    const names = bots.filter(([, w, n]) => n >= 3 && w >= weight(bots) * 0.15).slice(0, 3).map(([s]) => o.nameOf?.(s) ?? null).filter((x): x is string => !!x);
    if (names.length) put("interacting.bots", "interacting", `Talks to ${listed(names)} the most`, turns);
  }

  const words = sum(spans.map((d) => d.w)), wrote = sum(spans.filter((d) => d.w > 0).map((s) => s.n));
  const spoken = sum(spans.map((d) => d.v * d.by)) / (sum(spans.map((d) => d.w * d.by)) || 1);
  if (words >= 1000 && wrote >= DAYS_MIN) {
    if (spoken >= 0.75) put("saying.voice", "saying", "Speaks what they write far more than they type it", words);
    else if (spoken <= 0.25) put("saying.voice", "saying", "Types far more than they speak", words);
  }
  return out;
}
