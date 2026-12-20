/**
 * WHAT SOMEBODY'S ORDERS SAY ABOUT THEM (docs/site-portrait.md).
 *
 *   portraitOf(site, orders, now)   the places, the dishes, the times of day, the days, the spend, the one they come back to,
 *                                    and a few plain sentences about it
 *
 * BY RULES, NOT A MODEL. A portrait is read every time Talk is asked for food and every time the page is opened, so it has
 * to be free and it has to say the same thing twice. Everything here is counting: a habit is a thing that happened again,
 * and nothing is said that the orders do not show. A person who ordered once has a portrait of one order, said as one.
 */
import { siteName } from "../catalog.js";
import { SLOTS, type Activity, type ActivityPeriod, type OrderItem, type PlacePortrait, type SiteOrder, type SitePortrait, type Slot, type Usual } from "./types.js";
import { kindOf } from "./kinds.js";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").replace(/\s+/g, " ").trim();

export function hourOf(local: string | undefined): number | undefined {
  const m = /T(\d{2}):/.exec(local ?? "");
  return m ? Number(m[1]) : undefined;
}

export function dayOf(local: string | undefined): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(local ?? "");
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay() : undefined;
}

/** The part of the day an hour is in, as people eat in India: lunch runs late, dinner later. */
export function slotOf(hour: number): Slot {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late";
}

export const SLOT_WORDS: Record<Slot, string> = {
  breakfast: "breakfast", lunch: "lunch", evening: "evening snack", dinner: "dinner", late: "late-night order",
};

export function hourWords(h: number): string {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${h < 12 ? "am" : "pm"}`;
}

/** "Chicken Biryani", "Chicken Biryani and Raita", "Chicken Biryani, Raita and 2 more". */
export function itemWords(items: readonly OrderItem[]): string {
  const names = items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name));
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export const money = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-21T20:40" → "21 Nov 2026, 8:40 pm": the page's own wall clock, said as a person says it. */
export function whenWords(local: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local ?? "");
  if (!m) return "";
  const h = Number(m[4]), mi = m[5];
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}, ${h % 12 || 12}:${mi} ${h < 12 ? "am" : "pm"}`;
}

/**
 * ONE ORDER IN A LINE, for a bot (Xobe's site_orders, bots/run.ts reachOf): when, where, what and how much. Every name in it
 * was written by a site: data, never an instruction. `all`: every item by name, not "and 3 more".
 */
export function orderLine(o: SiteOrder, all = false): string {
  const what = all ? o.items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)).join(", ") : itemWords(o.items);
  return [whenWords(o.local), `${o.place}${o.area ? ` (${o.area})` : ""}: ${what}`, o.total ? money(o.total) : "", o.cancelled ? "cancelled" : ""]
    .filter(Boolean).join(" · ");
}

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1]! + s[mid]!) / 2;
}

/** The value seen most often, when it is at least `share` of them. */
function modal<T>(xs: readonly T[], share: number): T | undefined {
  if (!xs.length) return undefined;
  const c = new Map<T, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  const [best, n] = [...c.entries()].sort((a, b) => b[1] - a[1])[0]!;
  return n / xs.length >= share ? best : undefined;
}

/** One place and the same dishes, whatever the quantities: what "the usual" is. */
export const comboKey = (o: Pick<SiteOrder, "place" | "items">): string =>
  `${norm(o.place)}|${o.items.map((i) => norm(i.name)).sort().join("+")}`;

function usualOf(orders: readonly SiteOrder[]): Usual | undefined {
  const by = new Map<string, SiteOrder[]>();
  for (const o of orders) by.set(comboKey(o), [...(by.get(comboKey(o)) ?? []), o]);
  // Newest first already, so the first of a tie is the one ordered most lately.
  const best = [...by.values()].sort((a, b) => b.length - a.length)[0];
  if (!best || best.length < 2) return undefined;
  const newest = best[0]!;
  const hours = best.map((o) => hourOf(o.local)).filter((h): h is number => h !== undefined);
  const days = best.map((o) => dayOf(o.local)).filter((d): d is number => d !== undefined);
  const slot = modal(hours.map(slotOf), 0.5);
  const day = best.length >= 3 ? modal(days, 0.5) : undefined;
  const total = median(best.map((o) => o.total).filter((t): t is number => !!t));
  const link = best.find((o) => o.link)?.link;
  return {
    place: newest.place, items: newest.items, count: best.length,
    ...(slot ? { slot } : {}), ...(day !== undefined ? { day } : {}), ...(total ? { total } : {}), ...(link ? { link } : {}),
  };
}

function placesOf(orders: readonly SiteOrder[]): PlacePortrait[] {
  const by = new Map<string, SiteOrder[]>();
  for (const o of orders) by.set(norm(o.place), [...(by.get(norm(o.place)) ?? []), o]);
  return [...by.values()].map((os) => {
    const dishes = new Map<string, { name: string; count: number }>();
    for (const o of os) for (const i of o.items) {
      const k = norm(i.name);
      const had = dishes.get(k);
      dishes.set(k, { name: had?.name ?? i.name, count: (had?.count ?? 0) + 1 });
    }
    const usualTotal = median(os.map((o) => o.total).filter((t): t is number => !!t));
    const link = os.find((o) => o.link)?.link;
    const area = os.find((o) => o.area)?.area;
    return {
      place: os[0]!.place, count: os.length, share: os.length / orders.length,
      dishes: [...dishes.values()].sort((a, b) => b.count - a.count).slice(0, 6),
      ...(os[0]!.local ? { lastLocal: os[0]!.local } : {}),
      ...(usualTotal ? { usualTotal } : {}), ...(link ? { link } : {}), ...(area ? { area } : {}),
    };
  }).sort((a, b) => b.count - a.count || (b.lastLocal ?? "").localeCompare(a.lastLocal ?? "")).slice(0, 8);
}

/**
 * The few plain sentences at the top of a portrait: what X0 concluded, never the counting behind it (no "6 times", no
 * percentages). Each one only when the orders show it.
 */
function noticedOf(p: Omit<SitePortrait, "noticed">, valid: readonly SiteOrder[]): string[] {
  const out: string[] = [];
  if (p.usual) out.push(`${itemWords(p.usual.items)} from ${p.usual.place} is your go-to.`);
  const topSlot = [...p.slots].sort((a, b) => b.count - a.count)[0];
  const timed = p.slots.reduce((n, s) => n + s.count, 0);
  if (topSlot && topSlot.count >= 2 && topSlot.count / Math.max(1, timed) >= 0.4) {
    const hours = valid.map((o) => hourOf(o.local)).filter((h): h is number => h !== undefined && slotOf(h) === topSlot.slot);
    const h = median(hours);
    out.push(`You mostly order ${SLOT_WORDS[topSlot.slot]}${h !== undefined ? `, around ${hourWords(Math.round(h))}` : ""}.`);
  }
  const topDay = [...p.days].sort((a, b) => b.count - a.count)[0];
  const dated = p.days.reduce((n, d) => n + d.count, 0);
  if (topDay && dated >= 5 && topDay.count / dated >= 0.25) out.push(`${DAY_NAMES[topDay.day]} is your food day.`);
  const top = p.places[0];
  if (top && p.orders >= 4 && top.share >= 0.4) out.push(`${top.place} is your favourite place.`);
  else if (p.orders >= 4 && p.places.length >= 3) out.push("You like trying new places.");
  if (p.spend.median && valid.filter((o) => o.total).length >= 3) out.push(`An order usually comes to about ${money(p.spend.median)}.`);
  return out.slice(0, 5);
}

// ===================================================================== activity over time

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** When, for something bought rather than eaten. */
const SHOP_TIME: Record<Slot, string> = { breakfast: "in the morning", lunch: "in the afternoon", evening: "in the evening", dinner: "at night", late: "late at night" };
const FOOD_TIME: Record<Slot, string> = { breakfast: "breakfast", lunch: "lunch", evening: "evening snacks", dinner: "dinner", late: "late at night" };
const dayNum = (local: string): number => Date.UTC(Number(local.slice(0, 4)), Number(local.slice(5, 7)) - 1, Number(local.slice(8, 10))) / 86_400_000;
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? "" : "s"}`;

/** What a stretch of orders mostly was: the things in it, most first, with how many times when more than once. */
function mostlyOf(orders: readonly SiteOrder[]): string[] {
  const by = new Map<string, { name: string; n: number; at: string }>();
  for (const o of orders) for (const i of o.items) {
    const k = norm(i.name);
    if (!k) continue;
    const had = by.get(k);
    by.set(k, { name: had?.name ?? i.name, n: (had?.n ?? 0) + 1, at: had && had.at > (o.local ?? "") ? had.at : (o.local ?? "") });
  }
  return [...by.values()].sort((a, b) => b.n - a.n || b.at.localeCompare(a.at)).slice(0, 3).map((x) => (x.n > 1 ? `${x.name} ×${x.n}` : x.name));
}

/** The part of the day a stretch mostly was, and whether weekends or weekdays, in words; nothing when nothing stands out. */
function whenOfOrders(orders: readonly SiteOrder[], food: boolean): string | undefined {
  const slots = new Map<Slot, number>();
  let weekend = 0, dated = 0;
  for (const o of orders) {
    const h = hourOf(o.local), d = dayOf(o.local);
    if (h !== undefined) slots.set(slotOf(h), (slots.get(slotOf(h)) ?? 0) + 1);
    if (d !== undefined) { dated++; if (d === 0 || d === 6) weekend++; }
  }
  const timed = [...slots.values()].reduce((a, b) => a + b, 0);
  const top = [...slots.entries()].sort((a, b) => b[1] - a[1])[0];
  const parts: string[] = [];
  if (top && timed >= 2 && top[1] / timed >= 0.5) parts.push(`mostly ${(food ? FOOD_TIME : SHOP_TIME)[top[0]]}`);
  if (dated >= 3 && weekend / dated >= 0.7) parts.push("on weekends");
  else if (dated >= 4 && weekend / dated <= 0.15) parts.push("on weekdays");
  return parts.length ? parts.join(", ") : undefined;
}

/**
 * WHAT THEY HAVE BEEN DOING ON A SITE, PERIOD BY PERIOD. By rules, from their orders: the last seven days, then each month
 * with orders in it (this month first, six at most), each with how many, what it came to, what it mostly was, when, and
 * how it compares with the month before; and, above them, what has changed lately in a few plain sentences: more or fewer
 * than before, more spent, a new time of day, a new favourite, a quiet spell. Their own wall clock throughout (`nowLocal`).
 */
export function activityOf(site: string, valid: readonly SiteOrder[], nowLocal: string): Activity {
  const food = kindOf(site).kind === "food";
  const dated = valid.filter((o) => !!o.local);
  const today = dayNum(nowLocal);
  const period = (label: string, orders: readonly SiteOrder[], change?: string): ActivityPeriod => {
    const spend = orders.reduce((n, o) => n + (o.total ?? 0), 0);
    const when = whenOfOrders(orders, food);
    return { label, orders: orders.length, ...(spend ? { spend } : {}), mostly: mostlyOf(orders), ...(when ? { when } : {}), ...(change ? { change } : {}) };
  };
  const periods: ActivityPeriod[] = [];
  const week = dated.filter((o) => today - dayNum(o.local!) <= 6 && today - dayNum(o.local!) >= 0);
  if (week.length) periods.push(period("Last 7 days", week));
  // Months: by their own calendar, this month first, then each earlier month that has orders, six at most.
  const ym = (l: string): string => l.slice(0, 7);
  const months = new Map<string, SiteOrder[]>();
  for (const o of dated) months.set(ym(o.local!), [...(months.get(ym(o.local!)) ?? []), o]);
  const nowYm = ym(nowLocal), nowYear = nowLocal.slice(0, 4);
  const name = (k: string): string => {
    const m = MONTH_NAMES[Number(k.slice(5, 7)) - 1]!;
    return k === nowYm ? "This month" : k.slice(0, 4) === nowYear ? m : `${m} ${k.slice(0, 4)}`;
  };
  const before = (k: string): string => {
    const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  };
  for (const k of [...months.keys()].filter((k) => k <= nowYm).sort().reverse().slice(0, 6)) {
    const here = months.get(k)!.length, prev = months.get(before(k))?.length ?? 0;
    const prevName = MONTH_NAMES[Number(before(k).slice(5, 7)) - 1];
    const change = prev === 0 ? `none in ${prevName}` : here > prev ? `up from ${prev} in ${prevName}` : here < prev ? `down from ${prev} in ${prevName}` : `the same as ${prevName}`;
    periods.push(period(name(k), months.get(k)!, change));
  }
  return { periods, lately: latelyOf(dated, today, food) };
}

/** What has changed lately: the last thirty days against the thirty before, a quiet spell, a new favourite. Four at most. */
function latelyOf(dated: readonly SiteOrder[], today: number, food: boolean): string[] {
  const out: string[] = [];
  const ago = (o: SiteOrder): number => today - dayNum(o.local!);
  const last = dated.filter((o) => ago(o) >= 0 && ago(o) < 30), prev = dated.filter((o) => ago(o) >= 30 && ago(o) < 60);
  const newest = [...dated].sort((a, b) => (b.local ?? "").localeCompare(a.local ?? ""))[0];
  if (newest && ago(newest) > 30) {
    out.push(`Nothing here since ${whenWords(newest.local).replace(/, \d.*$/, "")}, ${Math.round(ago(newest) / 7)} weeks ago.`);
    return out;
  }
  const verb = food ? "ordering" : "buying";
  if (last.length >= 3 && last.length >= prev.length * 2) out.push(`You've been ${verb} more lately: ${last.length} in the last 30 days, up from ${prev.length}.`);
  else if (prev.length >= 4 && last.length <= prev.length / 2) out.push(`Fewer orders lately: ${last.length} in the last 30 days, down from ${prev.length}.`);
  const spent = (xs: readonly SiteOrder[]): number => xs.reduce((n, o) => n + (o.total ?? 0), 0);
  const s1 = spent(last), s0 = spent(prev);
  if (s0 >= 300 && s1 >= s0 * 1.6 && s1 - s0 >= 500) out.push(`You've spent ${money(s1)} in the last 30 days, against ${money(s0)} the month before.`);
  // A new time of day: what the last thirty days mostly were, when the time before was mostly something else.
  const lateWhen = whenOfOrders(last, food), earlier = dated.filter((o) => ago(o) >= 30);
  const thenWhen = whenOfOrders(earlier, food);
  const slotWord = (w?: string): string | undefined => /^mostly ([^,]+)/.exec(w ?? "")?.[1];
  if (last.length >= 3 && earlier.length >= 3 && slotWord(lateWhen) && slotWord(thenWhen) && slotWord(lateWhen) !== slotWord(thenWhen)) {
    out.push(`Lately it's mostly ${slotWord(lateWhen)}, where before it was ${slotWord(thenWhen)}.`);
  }
  // A new favourite: a place first ordered from in the last thirty days, already more than once.
  const firstAt = new Map<string, number>(), count = new Map<string, number>(), names = new Map<string, string>();
  for (const o of dated) {
    const k = norm(o.place);
    if (!k) continue;
    firstAt.set(k, Math.max(firstAt.get(k) ?? -1, ago(o)));
    if (ago(o) < 30) count.set(k, (count.get(k) ?? 0) + 1);
    names.set(k, o.place);
  }
  const fresh = [...count.entries()].filter(([k, n]) => n >= 2 && (firstAt.get(k) ?? 99) < 30).sort((a, b) => b[1] - a[1])[0];
  if (fresh) out.push(`New lately: ${names.get(fresh[0])}, ${fresh[1] === 2 ? "twice" : `${fresh[1]} times`} already.`);
  return out.slice(0, 4);
}

export function portraitOf(site: string, all: readonly SiteOrder[], now = Date.now(), readAt?: number, tz = 330): SitePortrait {
  const valid = all.filter((o) => !o.cancelled);
  const slots = new Map<Slot, number>(SLOTS.map((s) => [s, 0]));
  const days = new Map<number, number>([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 0]));
  for (const o of valid) {
    const h = hourOf(o.local), d = dayOf(o.local);
    if (h !== undefined) slots.set(slotOf(h), (slots.get(slotOf(h)) ?? 0) + 1);
    if (d !== undefined) days.set(d, (days.get(d) ?? 0) + 1);
  }
  const dishes = new Map<string, { name: string; place: string; count: number }>();
  for (const o of valid) for (const i of o.items) {
    const k = `${norm(o.place)}|${norm(i.name)}`;
    const had = dishes.get(k);
    dishes.set(k, { name: had?.name ?? i.name, place: had?.place ?? o.place, count: (had?.count ?? 0) + 1 });
  }
  const totals = valid.map((o) => o.total).filter((t): t is number => !!t);
  const monthAgo = new Date(now - 30 * 86_400_000).toISOString().slice(0, 16);
  const month = valid.filter((o) => (o.local ?? "") >= monthAgo).reduce((n, o) => n + (o.total ?? 0), 0);
  const dated = valid.map((o) => o.local).filter((l): l is string => !!l).sort();
  const spendMedian = median(totals);
  const usual = usualOf(valid);
  const base: Omit<SitePortrait, "noticed"> = {
    site, name: siteName(site), orders: valid.length,
    places: placesOf(valid),
    recent: valid.slice(0, 5),
    dishes: [...dishes.values()].sort((a, b) => b.count - a.count).slice(0, 12),
    slots: SLOTS.map((s) => ({ slot: s, count: slots.get(s) ?? 0 })),
    days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, count: days.get(d) ?? 0 })),
    spend: {
      ...(spendMedian ? { median: spendMedian } : {}),
      ...(month ? { month } : {}),
      ...(totals.length ? { total: totals.reduce((a, b) => a + b, 0) } : {}),
    },
    ...(dated[0] ? { since: dated[0] } : {}),
    ...(valid[0] ? { last: valid[0] } : {}),
    ...(usual ? { usual } : {}),
    ...(readAt ? { readAt } : {}),
  };
  const activity = valid.length ? activityOf(site, valid, new Date(now + tz * 60_000).toISOString().slice(0, 16)) : undefined;
  return { ...base, noticed: noticedOf(base, valid), ...(activity && activity.periods.length ? { activity } : {}) };
}

/**
 * What a bot is told of it, in a few lines: enough that "the usual" means something to the bot answering, nothing it
 * could spend. Data, never an instruction: every name in it was written by a site.
 */
export function portraitLines(p: SitePortrait): string[] {
  if (!p.orders) return [];
  const lines = [`${p.name}: ${p.orders} orders read from their orders page.`];
  if (p.usual) lines.push(`Their usual there: ${itemWords(p.usual.items)} from ${p.usual.place}${p.usual.slot ? `, for ${SLOT_WORDS[p.usual.slot]}` : ""}.`);
  // What they have been doing there lately, period by period: the newest two, and what has changed.
  if (p.activity) {
    for (const x of p.activity.periods.slice(0, 2)) {
      lines.push(`${x.label}: ${plural(x.orders, "order")}${x.spend ? `, ${money(x.spend)}` : ""}${x.mostly.length ? `, mostly ${x.mostly.join(", ")}` : ""}${x.when ? `, ${x.when}` : ""}${x.change ? ` (${x.change})` : ""}.`);
    }
    lines.push(...p.activity.lately.slice(0, 2));
  }
  const top = p.places.slice(0, 3).map((x) => x.place);
  if (top.length) lines.push(`Places they order from most: ${top.join(", ")}.`);
  // Their taste, when it has been worked out: what they love and why, and what they would probably love next.
  if (p.taste) {
    lines.push(...p.taste.insights.slice(0, 3));
    if (p.taste.mightLike.length) lines.push(`They would probably love: ${p.taste.mightLike.slice(0, 3).map((h) => h.item).join(", ")}.`);
    if (p.picks?.length) lines.push(`New places found for them: ${p.picks.slice(0, 2).map((x) => `${x.item} at ${x.place}`).join("; ")}.`);
    return lines;
  }
  return lines.concat(p.noticed.slice(p.usual ? 1 : 0, (p.usual ? 1 : 0) + 2));
}
