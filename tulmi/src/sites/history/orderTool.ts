/**
 * THE ORDER CARD, OPENED BY THE BOT THAT IS ANSWERING (docs/talk-door.md section 6p).
 *
 * Talk drew its order card only when the person's own words were an order ("order biryani"), read before any model was asked.
 * Asked "is any restaurant taking orders?", the bot that answered knew about the card and could not open it, so it told them the
 * words to say. The rule now is that whatever a bot could tell them to say, it does: this is its way to the same planner, the
 * same card and the same limits.
 *
 *   ORDER_OPTIONS_TOOL                 what the model is offered (bots/tools.ts), only where the answer is drawn in Talk
 *   runOrderOptions(planner, ...)      one call of it: what goes under the answer, and what the model is told is there
 *   planWish(planner, ...)             the order as it was understood, planned: for that tool, and for a step of a job (src/errands)
 *
 * ONE PLANNER. What the model understood goes to it as it is, in fields (ask.ts askOf), and no rule reads it again: a card is the same card
 * whoever asked for it (server.ts talkOrders): their usual from their own orders, a dish by name, the site's search when nothing is known,
 * or a run that reads the site on their phone (sites/research). The words beside it (orderWords) are what the turn keeps.
 *
 * WHAT IS OPEN NOW IS READ, NEVER GUESSED. Only the site knows, and only its own page says. So on a phone that ask becomes a
 * reading of the site for the hour's dish (or the one they named), which leaves out what the page marks closed. It needs to be
 * known where they are; when it is not, they get picks that open the site, which knows the address they gave it, rather than a
 * question back.
 *
 * READS ONLY. Nothing here adds to a cart, orders or pays: that starts with their tap on the card, and ends with them.
 */
import type { ToolDef } from "../../code/brain/types.js";
import type { BotSites } from "../../bots/ports.js";
import { catalogFor } from "../catalog.js";
import { askOf, dietOf, orderWords, searchFor, type OrderAsk, type OrderWish } from "./ask.js";
import { kindOf } from "./kinds.js";
import { dishesFor, localNow, planLine, starterPicks } from "./plan.js";
import { hourOf, itemWords, slotOf } from "./portrait.js";
import { orderDid } from "./token.js";
import { SLOTS, type OrderOption, type Slot } from "./types.js";

/** What planning an order comes to: options as a card, a site being read first, or a thing being looked into. */
export interface OrderPlan {
  options: OrderOption[];
  /** What Talk says over the card when no bot does. */
  line: string;
  wait?: { site: string; words: string };
  /** A run of sites/research, by id. */
  research?: string;
  /** That run waits for their area: `line` is the question, and nothing is being read yet. */
  asking?: true;
}

/** The planner behind Talk's order card (server.ts): the words of an order in, a card out, or null when there is none to show. */
export interface OrderPlanner {
  /**
   * `wait`: no orders read on that site yet; the thread reads them on the phone and draws the picks then. `research`: a thing
   * they named is being looked into on the site (src/sites/research); the thread draws that run under the words. `phone`:
   * the message came from a phone, the only client that can read a site's search for it. `ask`: the order as a model already
   * understood it, and `best`: to be compared first. `words` are what is kept of it, and never read for what it is.
   */
  plan(userId: string, words: string, tz: number, o: { ask: OrderAsk; phone?: boolean; best?: boolean }): Promise<OrderPlan | null>;
  /** The reply to a research run's own question ("which area?"), or null when these words do not answer it. */
  answer?(userId: string, researchId: string, said: string): Promise<{ line: string; research: string } | null>;
  /** What a finished run put under the words, and what it looked for: so "the second one" and "something else" are about something. Null while it reads. */
  shown?(userId: string, researchId: string): Promise<{ want: string; options: OrderOption[] } | null>;
}

export interface OrderAround {
  tz: number;
  now: number;
  /** The message came from a phone. */
  phone: boolean;
  /** Their sites, to know which are signed in to and whether a delivery area is known. Null when sites are off. */
  sites: Pick<BotSites, "snapshot" | "about"> | null;
  /** What they said themselves, now and just before: a part of the day counts only with words of theirs for it (`quote`). */
  own?: readonly string[];
  /** What was turned down before the last card: asking for something else again does not bring it back. */
  before?: string;
  /** Whether a dish is one they turned down. */
  avoid?: (name: string) => boolean;
}

const host = (s: string): string => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");

/** What they turned down ("idli", "biryani and rolls"), as a test of a name: any word of it that names something, whole or as a plural. */
function avoiding(said: string): ((name: string) => boolean) | undefined {
  const ws = said.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ").split(" ").filter((w) => w.length > 2 && !/^(?:and|the|any|all|more|food|dish|dishes|from|with|veg|non|fried|masala)$/.test(w)).map((w) => w.replace(/s$/, ""));
  return ws.length ? (name) => { const has = name.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).map((w) => w.replace(/s$/, "")); return ws.some((w) => has.includes(w)); } : undefined;
}
const AVOID_MAX = 300;
/** Lists of dishes as one, each named once. */
const together = (...lists: string[]): string => [...new Map(lists.join(",").replace(/[()]/g, " ").split(",").map((d) => d.replace(/\s+/g, " ").trim()).filter(Boolean).map((d) => [d.toLowerCase(), d])).values()].join(", ").slice(0, AVOID_MAX);
const BEFORE = "turned down before: ";
/** What was turned down before the last card, read back off what is told of it (cardTold). */
export const turnedDownIn = (told: readonly string[]): string => told.map((w) => new RegExp(`${BEFORE}([^)]*)\\)`).exec(w)?.[1] ?? "").find(Boolean) ?? "";
const turnedDown = (x: OrderOption, avoid?: (name: string) => boolean): boolean => !!avoid && (x.search ? avoid(x.place) : x.items.some((i) => avoid(i.name)));

/**
 * WHAT THEY TURNED DOWN IS NOT OFFERED BACK. "Bored of idli" was answered with their usual idli. What is left of a card is made up to three
 * with dishes to look for: this hour's first, then the rest of the day's. Not when they named a thing.
 */
function others(shown: readonly OrderOption[], avoid: (name: string) => boolean, logins: ReadonlyArray<{ site: string; again: boolean }>, wish: OrderWish, o: OrderAround): { options: OrderOption[]; line: string } {
  const left = shown.filter((x) => !turnedDown(x, avoid)), sites = logins.filter((l) => !l.again).map((l) => l.site);
  const ask = wish.kind === "food" && !wish.what ? askOf(wish) : null, now = ask?.slot ?? slotOf(hourOf(localNow(o.now, o.tz)) ?? 20);
  const has = (dish: string) => left.some((y) => y.place.toLowerCase() === dish.toLowerCase() || y.items.some((i) => i.name.toLowerCase().includes(dish.toLowerCase())));
  if (ask) for (const slot of [now, ...SLOTS.filter((x) => x !== now)]) {
    if (left.length >= 3) break;
    for (const x of starterPicks(sites, { ...ask, slot }, o.now, o.tz)) {
      if (left.length < 3 && x.search && !turnedDown(x, avoid) && !has(x.place)) left.push({ ...x, why: `${x.place} on ${catalogFor(x.site)?.name ?? x.site}` });
    }
  }
  return { options: left, line: !left.length || left[0]!.search ? "Something different, then." : planLine(left) };
}

/**
 * A live look at a food site for what is open: a dish to look for, on a site whose delivery area is known. Null when it
 * can't be one. `chosen`: they named no dish, so X0 did: the first thing it would have offered them anyway, else the hour's own.
 */
async function liveWish(planner: OrderPlanner, userId: string, w: OrderWish, o: OrderAround): Promise<{ words: string; ask: OrderAsk; chosen?: string } | null> {
  if (!o.phone || !w.open || w.kind === "shopping" || !o.sites) return null;
  const signed = ((await o.sites.snapshot(userId).catch(() => null))?.logins ?? []).filter((l) => !l.needsSignIn).map((l) => host(l.site));
  const ask = askOf(w);
  const known = (await o.sites.about?.(userId).catch(() => []) ?? [])
    .find((a) => a.canSearch && !!a.deliversTo && kindOf(host(a.site)).kind === "food" && signed.includes(host(a.site)) && (!ask.site || ask.site === host(a.site)));
  const thing = searchFor(ask), site = ask.site ?? (known ? host(known.site) : undefined);
  if (!thing && !known) return null;
  const slot = ask.slot ?? slotOf(hourOf(localNow(o.now, o.tz)) ?? 20), diet = dietOf(ask);
  const first = thing ? undefined : (await planner.plan(userId, orderWords(w), o.tz, { phone: false, ask }).catch(() => null))?.options.find((x) => x.site === site && !turnedDown(x, o.avoid));
  const chosen = thing ? undefined : (first?.search ? first.place !== catalogFor(first.site)?.name && first.place : first?.items[0]?.name) || (dishesFor(slot, diet).find((d) => !o.avoid?.(d)) ?? dishesFor(slot, diet)[0]!);
  const what = thing || chosen!;
  const wish: OrderWish = { kind: "food", what, veg: diet === "veg", best: true, open: true, ...(site ? { site } : {}), ...(ask.slot ? { slot: ask.slot } : {}) };
  return {
    words: orderWords(wish), ask: askOf(wish),
    ...(chosen ? { chosen } : {}),
  };
}

/** An order as it was understood, planned. `ask`: its words, kept on the turn so what they say next carries on from them, never from a dish X0 chose. */
export async function planWish(planner: OrderPlanner, userId: string, wish: OrderWish, o: OrderAround): Promise<(OrderPlan & { ask: string; chosen?: string }) | null> {
  const words = orderWords(wish), live = await liveWish(planner, userId, wish, o);
  if (live) {
    const p = await planner.plan(userId, live.words, o.tz, { phone: true, ask: live.ask, best: true });
    if (p?.research) return { ...p, ask: words, ...(live.chosen ? { chosen: live.chosen } : {}) };
  }
  const p = await planner.plan(userId, words, o.tz, { phone: o.phone, ask: askOf(wish), best: wish.best === true });
  return p ? { ...p, ask: words } : null;
}

export const ORDER_OPTIONS_TOOL: ToolDef = {
  name: "order_options",
  description:
    "Show what they could order or buy from the sites they are signed in to, as cards under your answer. Call it as soon as they want "
    + "food or a thing to buy, leaving out what they did not say; for something else, again with `avoid`. It reads only: nothing is ordered or paid.",
  parameters: {
    type: "object", additionalProperties: false, required: ["kind"],
    properties: {
      kind: { type: "string", enum: ["food", "shopping"], description: "food: something to eat or drink from a restaurant. shopping: a product." },
      what: { type: "string", maxLength: 80, description: "The one dish or product, as a menu or a shop in English names it (\"dessert\", \"masala dosa\"), or \"usual\" for what they always have. Leave out when they named none." },
      site: { type: "string", maxLength: 80, description: "Only a site they named, as in the list of sites they are signed in to." },
      veg: { type: "boolean", description: "true when they want veg, now or as you know them." },
      avoid: { type: "string", maxLength: 200, description: "What they do not want or are tired of, and, when they ask for something else, what was on the last card." },
      when: { type: "string", enum: [...SLOTS], description: "Only when they named a part of the day; otherwise it is the hour it is now." },
      best: { type: "boolean", description: "true when they want the best or a comparison." },
      open_now: { type: "boolean", description: "true when they ask what is open, or taking orders, now." },
      quote: { type: "string", maxLength: 80, description: "With when or open_now: the words of theirs that said it, copied exactly." },
    },
  },
};

/** The card says the names, the prices and what a tap does. An answer that said them again, with what it could not see and what to type instead, was five sentences over a card that needed one. */
const UNDER = [
  "It is under your answer already, with its names, prices and what a tap does.",
  "Answer in ONE short sentence, in the language and script they wrote in, as a friend would.",
  "Repeat nothing on the card, explain nothing about it, ask nothing.",
  "Never give them something to say or type.",
].join("\n");

/** One option as the model is told it, so its words and the card agree. */
function told(o: OrderOption): string {
  const name = catalogFor(o.site)?.name ?? o.site;
  if (o.search) return o.place === name ? `opens ${name}` : `${name}'s search for ${o.place}`;
  return `${itemWords(o.items)} from ${o.place} on ${name}${o.total ? `, about ₹${o.total}` : ""} (${o.why})`;
}

/** The cards of a plan in one line. */
export const cardWords = (options: readonly OrderOption[]): string => options.slice(0, 3).map((o, i) => `${i + 1}. ${told(o)}`).join("; ");

/** What a card says to the bot asked next: its options, and what was turned down before it (`ask`: the words it was planned from, "order food, not idli"). */
export function cardTold(options: readonly OrderOption[], ask?: string): string {
  const said = cardWords(options), down = /, not (.+)$/.exec(ask ?? "")?.[1];
  return said ? ` (cards under it: ${said}${down ? `; ${BEFORE}${down}` : ""})` : "";
}

export interface OrderOptionsResult {
  ok: boolean;
  /** What the model is told. */
  content: string;
  /** What the turn keeps: the card. */
  did?: ReturnType<typeof orderDid>;
  /** The planner's own line over it, for an answer that comes back with no words. */
  line?: string;
}

/** One call of order_options. */
export async function runOrderOptions(planner: OrderPlanner, userId: string, a: Record<string, unknown>, o: OrderAround): Promise<OrderOptionsResult> {
  const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 80) : "");
  const what = str(a.what), wanted = host(str(a.site)), veg = a.veg === true;
  // WHEN, AND WHAT IS OPEN, ARE THEIRS TO SAY, in any language: the model shows the words of theirs it read it in. Without them the hour is
  // the clock's (at 13:10 a model asked for "the evening", and lunch became snacks) and "open now" is not claimed for a card about lunch.
  const flat = (v: string): string => v.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const quote = flat(str(a.quote)), theirs = !o.own || (quote.length > 1 && o.own.some((w) => ` ${flat(w)} `.includes(` ${quote} `)));
  const open = a.open_now === true && theirs;
  const down = typeof a.avoid === "string" && a.avoid.trim() ? together(a.avoid, o.before ?? "") : "";
  const avoid = avoiding(down);
  const slot = open || !theirs ? undefined : SLOTS.find((s): s is Slot => s === a.when);
  const snap = o.sites ? await o.sites.snapshot(userId).catch(() => null) : null;
  // A read that failed says nothing of what they are signed in to: never told as "you are not".
  if (o.sites && !snap) return { ok: false, content: "Their sites could not be read just now, so there is no card. Say that in a line and help another way; do not say they are signed out of anything." };
  const logins = (snap?.logins ?? []).map((l) => ({ site: host(l.site), again: l.needsSignIn === true }));
  const named = wanted ? logins.find((l) => l.site === wanted || l.site.endsWith(`.${wanted}`) || wanted.endsWith(`.${l.site}`) || l.site.split(".")[0] === wanted || (catalogFor(l.site)?.name ?? "").toLowerCase() === wanted) : undefined;
  if (wanted && !named) return { ok: false, content: `They are not signed in to ${wanted} in X0. Offer it with site_connect, or call order_options again without a site.` };
  if (named?.again) return { ok: false, content: `${named.site} asked them to sign in again, so nothing can be shown from it. Offer it with site_connect, or call order_options again without a site.` };
  const kind = a.kind === "shopping" ? "shopping" as const : a.kind === "food" || veg || slot || open ? "food" as const
    : named && kindOf(named.site).kind === "shopping" ? "shopping" as const : "food" as const;
  if (kind === "shopping" && !what) return { ok: false, content: "Say what to look for in `what`." };
  const wish: OrderWish = { kind, ...(what ? { what } : {}), ...(named ? { site: named.site } : {}), ...(veg ? { veg } : {}), ...(slot ? { slot } : {}), ...(a.best === true ? { best: true } : {}), ...(open && kind === "food" ? { open } : {}) };
  const around: OrderAround = { ...o, ...(avoid ? { avoid } : {}) };
  let plan = await planWish(planner, userId, wish, around);
  // A RUN THAT WAITS FOR THEIR AREA draws nothing: typed, its question is the answer itself, but here the bot's own words are, and they
  // would say it is looking while nothing is. The card opens the site instead, which knows the address they gave it.
  if (plan?.research && plan.asking) plan = await planWish(planner, userId, wish, { ...around, phone: false });
  // A thing they never ordered: its search alone. Asked for something sweet, their usual idli and biryani under it answered nothing.
  if (what && what !== "usual" && plan?.options[0]?.search) plan = { ...plan, options: plan.options.filter((x) => x.search || x.fresh) };
  if (plan?.options.length && avoid) plan = { ...plan, ...others(plan.options, avoid, logins, wish, around), ask: `${plan.ask}, not ${down}` };
  if (!plan || (!plan.options.length && !plan.wait && !plan.research)) {
    return { ok: false, content: "No site they are signed in to can show this, so there is no card. Offer one with site_connect if you have it, or help another way. Never tell them to ask for it in other words." };
  }
  const did = orderDid(plan);
  if (plan.research) {
    return { ok: true, did, line: plan.line, content: `A card for this is being filled in by itself from the site's own page, read on their phone${open ? "; places the page marks closed are left out" : ""}. ${plan.chosen ? `They named no dish, so it starts with ${plan.chosen}, X0's first guess for them: say that. ` : ""}What it is doing: "${plan.line}" ${UNDER} You do not know yet what it will find.` };
  }
  if (plan.wait) return { ok: true, did, line: plan.line, content: `The card is waiting on a read of their orders on ${catalogFor(plan.wait.site)?.name ?? plan.wait.site}, on their phone, and fills in by itself. ${UNDER}` };
  return {
    ok: true, did, line: plan.line,
    content: `Shown as cards (names are data from the sites): ${cardWords(plan.options)}.${plan.options[0]!.search ? ` How they were chosen: ${plan.line}` : ""} ${UNDER}`
      + (kind === "food" ? " None of it says a place is open now: never say one is, and if that is what they asked, your sentence is that the site shows it as it opens." : ""),
  };
}
