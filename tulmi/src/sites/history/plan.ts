/**
 * WHAT TO ORDER FOR THEM, AND WHY (docs/site-portrait.md).
 *
 *   planOrder(histories, ask, now, tz)   up to three orders, the best first, each with one line on why it was picked
 *   startUrl(site, place, link)          where an order starts on the site: the restaurant's own page, else its search
 *
 * BY RULES, NOT A MODEL, and for the same reason the portrait is: "order my usual" has one right answer and it should be
 * the same answer every time it is asked. What it weighs, all of it counted from their own orders:
 *
 *   what they said     an item or a place they named ("biryani", "from Truffles") picks from the orders that match it
 *   "the usual"        the order they come back to most; "same as last time", the newest one
 *   the time           what they order at this part of the day, on this day of the week
 *   how often, how lately
 *
 * When they name something they have never ordered there, the honest answer is the site's own search for it, said as that.
 * "Veg" on its own names nothing: it keeps to what they order that is veg, and with none of that, to veg picks for the hour.
 * When they have no history at all there is no plan: Talk answers in words, as it did before.
 */
import { myTz } from "../../clock/clock.js";
import { catalogFor } from "../catalog.js";
import { searchUrlOf } from "../known.js";
import { kindOf } from "./kinds.js";
import { rebuysOf } from "./taste/features.js";
import { dietOf, MEAT, searchFor, thingWords, type OrderAsk } from "./ask.js";
import { comboKey, dayOf, itemWords, DAY_NAMES, hourOf, SLOT_WORDS, slotOf } from "./portrait.js";
import type { OrderItem, OrderOption, SiteOrder, Slot } from "./types.js";
import type { Discovery } from "./taste/discover.js";

/** The most options a plan offers: one to tap, and two in case tonight is different. */
export const OPTIONS_MAX = 3;

export interface SiteHistory {
  site: string;
  orders: readonly SiteOrder[];
  /** How they choose, from their taste profile: decides whether the usual or something new comes first. */
  chooser?: "creature of habit" | "explorer" | "balanced";
  /** New places found for their taste (taste/discover.ts). */
  picks?: readonly Discovery[];
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Where an order starts on a site: the place's or product's own page if it is known, else the site's search, else the
 * site. What the search looks for is the kind's (history/kinds.ts searchBy): a restaurant has a menu; a product is a page.
 */
export function startFor(site: string, place: string, items: readonly OrderItem[], link?: string): string {
  return startUrl(site, kindOf(site).searchBy === "item" && items[0] ? items[0].name : place, link);
}

export function startUrl(site: string, place: string, link?: string): string {
  if (link) {
    try {
      const u = new URL(link);
      if (u.protocol === "https:" && (u.hostname === site || u.hostname.endsWith(`.${site}`))) return u.href;
    } catch { /* a link that is not an address is no link */ }
  }
  const search = searchUrlOf(site);
  return search ? search.replace("{q}", encodeURIComponent(place)) : `https://www.${site}/`;
}

/** Their wall clock now, in the same form an order's time is kept in. */
export function localNow(now: number, tz: number): string {
  return new Date(now + tz * 60_000).toISOString().slice(0, 16);
}

/** "today", "yesterday", "3 days ago", "2 weeks ago": how long since a local time, on their own calendar. */
export function agoWords(local: string, nowLocal: string): string {
  const day = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  const days = Math.round((day(nowLocal) - day(local)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

interface Combo {
  site: string;
  place: string;
  area?: string;
  items: OrderItem[];
  link?: string;
  orders: SiteOrder[];
}

function combosOf(h: SiteHistory): Combo[] {
  const by = new Map<string, Combo>();
  for (const o of h.orders) {
    if (o.cancelled) continue;
    const k = comboKey(o);
    const had = by.get(k);
    if (had) { had.orders.push(o); if (!had.link && o.link) had.link = o.link; continue; }
    by.set(k, {
      site: h.site, place: o.place, items: o.items, orders: [o],
      ...(o.area ? { area: o.area } : {}), ...(o.link ? { link: o.link } : {}),
    });
  }
  return [...by.values()];
}

/** Whether a combo keeps to what they said of veg or not, by its dishes' names. */
function suits(c: Combo, diet: "veg" | "nonveg" | undefined): boolean {
  if (!diet || kindOf(c.site).kind !== "food") return true;
  const meat = c.items.some((i) => MEAT.test(i.name));
  return diet === "veg" ? !meat : meat;
}

/** How many of the words they said this combo answers: its place and its dishes. */
function matches(c: Combo, want: readonly string[]): number {
  if (!want.length) return 0;
  const hay = ` ${norm(`${c.place} ${c.items.map((i) => i.name).join(" ")}`)} `;
  return want.filter((w) => hay.includes(` ${w}`)).length;
}

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

interface Scored { c: Combo; score: number; why: string }

function score(c: Combo, ask: OrderAsk, slot: Slot, day: number, nowLocal: string, newestKey: string | undefined): Scored {
  const n = c.orders.length;
  const inSlot = c.orders.filter((o) => { const h = hourOf(o.local); return h !== undefined && slotOf(h) === slot; }).length;
  const onDay = c.orders.filter((o) => dayOf(o.local) === day).length;
  const newest = c.orders[0]!;
  const isLast = !!newestKey && newest.key === newestKey;
  const fresh = newest.local ? agoWords(newest.local, nowLocal) : "";
  const recent = !!newest.local && /^(today|yesterday|\d+ days ago)$/.test(fresh);
  const hit = matches(c, thingWords(ask));

  let s = Math.log2(1 + n) * 3 + (inSlot / n) * 4 + (onDay >= 2 ? 1.5 : 0) + (recent ? 1 : 0) + hit * 10;
  if (ask.usual) s += n * 2;
  if (ask.last && isLast) s += 50;

  // The one line, from the strongest thing that is true of it: what X0 concluded, not the counting behind it.
  let why: string;
  if (ask.last && isLast) why = "Same as your last order";
  else if (n >= 3 && onDay >= 2 && onDay / n >= 0.5) why = `Your usual ${DAY_NAMES[day]} ${SLOT_WORDS[slot]}`;
  else if (n >= 2 && inSlot / n >= 0.5) why = `Your usual ${SLOT_WORDS[slot]}`;
  else if (n >= 2) why = "One of your regulars";
  else why = "Something you've liked before";
  return { c, score: s, why };
}

/** The picture an order is drawn with: its first item's own photo, else its place's, from any time it was ordered. */
export function pictureOf(orders: readonly SiteOrder[]): string | undefined {
  for (const o of orders) { const i = o.items.find((x) => x.image)?.image; if (i) return i; }
  return orders.find((o) => o.image)?.image;
}

function optionOf(x: Scored): OrderOption {
  const total = median(x.c.orders.map((o) => o.total).filter((t): t is number => !!t));
  const image = pictureOf(x.c.orders);
  return {
    site: x.c.site, place: x.c.place, items: x.c.items.map(({ name, qty }) => ({ name, qty })), why: x.why,
    url: startFor(x.c.site, x.c.place, x.c.items, x.c.link),
    ...(x.c.area ? { area: x.c.area } : {}), ...(total ? { total } : {}), ...(image ? { image } : {}),
  };
}

/**
 * THE SITES AN ASK IS FOR. A site they named; else the kind the words are for (a dish to a food site, a product to a shop);
 * else, for "my usual" and no more, the kind of site they order from most. Only sites with an order that went through.
 */
export function sitesFor(histories: readonly SiteHistory[], ask: OrderAsk): SiteHistory[] {
  const live = histories.filter((h) => h.orders.some((o) => !o.cancelled));
  if (ask.site) return live.filter((h) => h.site === ask.site);
  if (ask.kind) return live.filter((h) => kindOf(h.site).kind === ask.kind);
  const most = [...live].sort((a, b) => b.orders.filter((o) => !o.cancelled).length - a.orders.filter((o) => !o.cancelled).length)[0];
  return most ? live.filter((h) => kindOf(h.site).kind === kindOf(most.site).kind) : [];
}

/** Whether the words name something they have never ordered: then the web is worth a live look (service.ts discoverFor). */
export function wantsNew(histories: readonly SiteHistory[], ask: OrderAsk): boolean {
  const want = thingWords(ask);
  if (!want.length) return false;
  return !sitesFor(histories, ask).flatMap(combosOf).some((c) => suits(c, dietOf(ask)) && matches(c, want) > 0);
}

/** A place found on the web for them, as an order: the item, at that place, starting at the site's search for the place. */
function discoveryOption(site: string, d: Discovery): OrderOption {
  return {
    site, place: d.place, items: [{ name: d.item, qty: 1 }], why: d.why, url: startFor(site, d.place, [{ name: d.item, qty: 1 }]),
    fresh: true, said: d.said, host: d.host,
    ...(d.image ? { image: d.image } : {}), ...(d.credit ? { credit: d.credit } : {}),
  };
}

/** The new place that suits this ask best: one for the item they named, else the nearest hunch first. */
function bestDiscovery(picks: readonly Discovery[], ask: OrderAsk, tried: ReadonlySet<string>): Discovery | undefined {
  const veg = dietOf(ask) === "veg", want = thingWords(ask);
  const fresh = picks.filter((d) => !tried.has(norm(d.place)) && !(veg && MEAT.test(d.item)));
  if (want.length) {
    const hit = fresh.find((d) => want.some((w) => ` ${norm(`${d.item} ${d.place} ${d.category} ${d.asked ?? ""}`)} `.includes(` ${w}`)));
    if (hit) return hit;
    return undefined;
  }
  return fresh.find((d) => d.reach === "near") ?? fresh[0];
}

/**
 * THE ORDERS TO OFFER, best first, up to three, at different places.
 *
 * WHAT GOES FIRST IS A JUDGEMENT ABOUT THE PERSON, and it is the one the taste profile exists to make (taste/features.ts
 * chooserOf). Someone who comes back to what they trust is shown their usual first and one new thing beside it, because a
 * stranger's favourite pushed at them reads as not being listened to. Someone who rarely repeats is shown the new place
 * first: their usual is the thing they are least likely to want. Asked for "the usual" or "the same as last time", that is
 * what comes first, whoever they are; asked for an item they have never ordered, a place found for it on the web comes first,
 * with what a reviewer said, and the site's search if nothing was found.
 *
 * Empty when there is nothing to go on: no history on any site that can take an order.
 */
export function planOrder(histories: readonly SiteHistory[], ask: OrderAsk, now: number, tz: number, live: readonly Discovery[] = []): OrderOption[] {
  const usable = sitesFor(histories, ask);
  if (!usable.length) return [];
  const nowLocal = localNow(now, tz);
  const slot = ask.slot ?? slotOf(hourOf(nowLocal) ?? 20);
  const day = dayOf(nowLocal) ?? 5;
  const newest = usable.flatMap((h) => h.orders.filter((o) => !o.cancelled))
    .sort((a, b) => (b.local ?? "").localeCompare(a.local ?? "") || b.seenAt - a.seenAt)[0];

  const want = thingWords(ask), diet = dietOf(ask);
  const every = usable.flatMap(combosOf).map((c) => score(c, ask, slot, day, nowLocal, newest?.key));
  const all = every.filter((x) => suits(x.c, diet));
  const named = want.length ? all.filter((x) => matches(x.c, want) > 0) : all;
  const tried = new Set(every.map((x) => norm(x.c.place)));
  const home = usable.find((h) => searchUrlOf(h.site))?.site ?? usable[0]!.site;
  const picks = [...live, ...usable.flatMap((h) => h.picks ?? [])];
  const found = bestDiscovery(picks, ask, tried);
  const chooser = usable.find((h) => h.chooser)?.chooser ?? "balanced";

  const known: OrderOption[] = [];
  const places = new Set<string>();
  for (const x of (named.length ? named : all).sort((a, b) => b.score - a.score)) {
    const p = norm(x.c.place);
    if (places.has(p)) continue;
    places.add(p);
    known.push(optionOf(x));
  }

  // What runs out and is due again (taste/features.ts rebuysOf), on sites where things run out. Named by what they asked
  // for, or all of them when they asked for nothing in particular.
  const due = usable.filter((h) => kindOf(h.site).rebuy).flatMap((h) => rebuysOf(h.orders, nowLocal).filter((r) => r.due).map((r) => ({ h, r })))
    .filter(({ r }) => !want.length || want.some((w) => ` ${norm(`${r.name} ${r.place}`)} `.includes(` ${w}`)))
    .map(({ h, r }): OrderOption => ({
      site: h.site, place: r.place, items: [{ name: r.name, qty: 1 }], why: "About time for more",
      url: startFor(h.site, r.place, [{ name: r.name, qty: 1 }], r.link), ...(r.total ? { total: r.total } : {}),
      ...(r.image ? { image: r.image } : {}),
    }));

  const out: OrderOption[] = [];
  const add = (o: OrderOption | undefined) => { if (o && out.length < OPTIONS_MAX && !out.some((x) => norm(x.place) === norm(o.place))) out.push(o); };
  const discovery = found ? discoveryOption(ask.site ?? home, found) : undefined;

  // Running out comes before everything: the thing they will need anyway.
  due.forEach(add);
  if (want.length && !named.length) {
    // Something they have never had here: what the web found for it, else the site's own search, then what they usually have.
    add(discovery);
    if (!discovery) {
      const site = ask.site && searchUrlOf(ask.site) ? ask.site : usable.find((h) => searchUrlOf(h.site))?.site;
      const words = searchFor(ask);
      if (site) add({ site, place: words, items: [], search: true, url: startUrl(site, words), why: `You haven't ordered ${words} on ${catalogFor(site)?.name ?? site} before. I'll open its search.` });
    }
    known.forEach(add);
  } else if (!all.length) {
    // "Veg", and nothing they order there is (or the other way round): picks for the hour that are, said as a guess.
    add(discovery);
    const site = (ask.site && searchUrlOf(ask.site) ? ask.site : undefined) ?? usable.find((h) => searchUrlOf(h.site))?.site;
    if (site) hourPicks(site, slot, diet, false).forEach(add);
  } else if (ask.usual || ask.last || want.length || chooser !== "explorer") {
    // What they asked for, or what they trust: first. One new thing beside it, never more than one.
    add(known[0]);
    add(discovery);
    known.slice(1).forEach(add);
  } else {
    // An explorer, asked for nothing in particular: the new place leads.
    add(discovery);
    known.forEach(add);
  }
  return out;
}

/**
 * WHAT IS READY FOR THEM ON ONE SITE, with nothing asked: the page's "Ready for you". The same planner Talk answers with,
 * asked for nothing in particular — so the usual, what is due again and one new thing, in the order this person takes
 * them — and then the other new finds after it, up to four in all.
 */
export function readyFor(h: SiteHistory, now: number, tz = myTz()): OrderOption[] {
  const out = planOrder([h], { usual: false, last: false, want: [] }, now, tz);
  for (const d of h.picks ?? []) {
    if (out.length >= 4) break;
    if (!out.some((o) => norm(o.place) === norm(d.place))) out.push(discoveryOption(h.site, d));
  }
  return out;
}

/**
 * AN ORDER WITH NO ORDERS TO GO ON: they are signed in to a site, but none of its orders have been read yet. Still a card to
 * tap rather than a refusal — the site they named, else the first they are signed in to of the kind asked for, else any
 * with a search — opened at its search for what they named, or at its front page with a question when they named nothing.
 * The cart and the paying stay theirs, on the site, as for every order card.
 */
export function planFromLogins(logins: readonly string[], ask: OrderAsk): OrderOption[] {
  const hosts = logins.map((l) => l.toLowerCase().replace(/^www\./, ""));
  const usable = hosts.filter((h) => searchUrlOf(h));
  const site = (ask.site && usable.includes(ask.site) ? ask.site : undefined)
    ?? usable.find((h) => !ask.kind || kindOf(h).kind === ask.kind)
    ?? (ask.kind ? undefined : usable[0]);
  if (!site) return [];
  const name = catalogFor(site)?.name ?? site;
  const words = searchFor(ask);
  if (words) return [{ site, place: words, items: [], search: true, url: startUrl(site, words), why: `Here's ${words} on ${name}. Pick one there; the cart and paying are yours.` }];
  return [{ site, place: name, items: [], search: true, url: `https://www.${site}/`, why: `${name} is ready. What would you like? Name a dish and I'll open it there, or tap to look around.` }];
}

/**
 * PICKS BEFORE ANYTHING IS KNOWN OF THEM: an order asked for with no orders read (none yet, or the read found none). Never a
 * question back: three things that suit the hour, each opening the site's search for it, the first as the card. What they
 * said narrows it: "veg" (or vegetarian, vegan, jain) keeps to vegetarian dishes, "non veg" to the others; a dish they named
 * is the search itself, with what narrows it (planFromLogins). Said plainly as a first guess, because it is one.
 */
const STARTERS: Record<Slot, { veg: string[]; any: string[] }> = {
  breakfast: { veg: ["Masala dosa", "Idli vada", "Poha"], any: ["Masala dosa", "Egg bhurji pav", "Idli vada"] },
  lunch: { veg: ["Veg thali", "Paneer butter masala", "Veg biryani"], any: ["Chicken biryani", "Veg thali", "Butter chicken"] },
  evening: { veg: ["Samosa chaat", "Pav bhaji", "Veg momos"], any: ["Chicken roll", "Pav bhaji", "Momos"] },
  dinner: { veg: ["Paneer butter masala", "Veg biryani", "Dal makhani"], any: ["Chicken biryani", "Paneer butter masala", "Butter chicken"] },
  late: { veg: ["Veg fried rice", "Margherita pizza", "Veg sandwich"], any: ["Chicken fried rice", "Pizza", "Burger"] },
};

/** A dish for that hour, and one that keeps to veg or not when they said: what a live look at a site starts from (orderTool.ts). */
export function dishesFor(slot: Slot, diet?: "veg" | "nonveg"): string[] {
  if (diet === "veg") return STARTERS[slot].veg;
  const meat = STARTERS[slot].any.filter((d) => MEAT.test(d));
  return diet === "nonveg" && meat.length ? meat : STARTERS[slot].any;
}

/** Those dishes, each opening the site's search for it. `unknown`: none of their orders there are known yet. */
function hourPicks(site: string, slot: Slot, diet: "veg" | "nonveg" | undefined, unknown: boolean): OrderOption[] {
  const name = catalogFor(site)?.name ?? site;
  const meal = slot === "late" ? "a late bite" : slot === "evening" ? "a snack" : slot;
  const kept = diet === "veg" ? ", all veg" : "";
  const first = unknown
    ? `I don't know your orders on ${name} yet, so here's a first guess for ${meal}${kept}. Tap one; it gets better as I learn what you order.`
    : `I haven't seen you order ${diet === "nonveg" ? "non veg" : "veg"} on ${name}, so here's a first guess for ${meal}${kept}. Tap one to open its search.`;
  return dishesFor(slot, diet).map((dish, i): OrderOption => ({
    site, place: dish, items: [], search: true, url: startUrl(site, dish), why: i === 0 ? first : `${dish} on ${name}`,
  }));
}

export function starterPicks(logins: readonly string[], ask: OrderAsk, now: number, tz: number): OrderOption[] {
  if (thingWords(ask).length || (ask.kind && ask.kind !== "food")) return planFromLogins(logins, ask);
  const hosts = logins.map((l) => l.toLowerCase().replace(/^www\./, ""));
  const site = (ask.site && hosts.includes(ask.site) ? ask.site : undefined) ?? hosts.find((h) => searchUrlOf(h) && kindOf(h).kind === "food");
  if (!site) return planFromLogins(logins, ask);
  return hourPicks(site, ask.slot ?? slotOf(hourOf(localNow(now, tz)) ?? 20), dietOf(ask), true);
}

/** The line Talk says over the card: the first option, said the way a person would. */
export function planLine(options: readonly OrderOption[]): string {
  const first = options[0];
  if (!first) return "";
  if (first.search) return first.why;
  const at = kindOf(first.site).kind === "food" ? "at" : "from";
  if (first.why === "About time for more") return `About time for more ${itemWords(first.items)}. It's ready to reorder.`;
  if (first.fresh) return `Something new I think you'll love: ${itemWords(first.items)} ${at} ${first.place}. ${first.why}`;
  const newOne = options.find((o) => o.fresh);
  if (newOne) return `Ready when you are: ${itemWords(first.items)} from ${first.place}. And something new I think you'd like, below.`;
  const others = options.length - 1;
  return `Ready when you are: ${itemWords(first.items)} from ${first.place}.${others ? ` ${others === 1 ? "One other idea" : `${others === 2 ? "Two" : others} other ideas`} below.` : ""}`;
}
