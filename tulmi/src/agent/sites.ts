/**
 * ASK AND THE SITES THEY ARE SIGNED IN TO (the App-environment, docs/sites.md), and an order done from the screen.
 *
 * Talk knew their sites and Ask did not. Told "I want you to order food for me", Ask found one tool with "order" in it (Amazon's
 * search), said that Swiggy was not connected to a person who had connected it, handed the order to Talk, whose card opens only in Talk,
 * and then told them to look at a card that was on no screen of theirs. So Ask is given the two things Talk had:
 *
 *   <sites>   their sites, on every step on a computer
 *   ORDER     a line the planner writes when they want something to eat or to buy, with what it understood in parts (AskWish), the same
 *             parts a bot in Talk gives order_options (sites/history/orderTool.ts). It ends the answer, as SEARCH does; what can be
 *             ordered comes back as <order>, each with its address, and the planner goes on from it (run.ts lookOrder)
 *
 * THE MODEL DECIDES, NOT THE WORDS. Whether they want an order at all, what "show me" or "the veg one" is about, whether they told it to
 * order or are only hungry, which site, and which dish when they named none: all of it is the planner's, which has the whole talk in
 * front of it. Nothing here reads what they said. What stays fixed is what a model must not settle: which pages the desktop opens by itself
 * (openLinkFor), and paying, which is theirs and always asks (risk.ts MONEY).
 *
 * DONE HERE, IN THEIR BROWSER. On a computer an order has no card: what reaches them is what Ask says and what it opens. So it names the
 * pick, opens the site at it, works the page to the cart and stops where it is paid for.
 *
 * WHAT AN INSTALLED APP WILL OPEN. The desktop opens a site as a step only when they named it, so that nothing read off a page can send
 * them somewhere. A newer one also opens the big food and shopping sites by itself (capability "SiteLinks"); to any other a site they did
 * not name goes as a web search for it, which every version opens, and the site is pressed there (openLinkFor).
 *
 * Reads only: nothing here orders, adds to a cart or signs in.
 */
import type { AgentStepRequest } from "../../../shared/types/api.js";
import { askOf, orderWords } from "../sites/history/ask.js";
import { kindOf } from "../sites/history/kinds.js";
import type { OrderPlanner } from "../sites/history/orderTool.js";
import { startUrl } from "../sites/history/plan.js";
import { itemWords } from "../sites/history/portrait.js";
import type { OrderOption } from "../sites/history/types.js";
import { SITE_CATALOG, catalogFor, suggestedSites } from "../sites/catalog.js";
import { fenced } from "./prompt.js";

/** One site they are signed in to through X0 Bot. */
export interface AskSite { host: string; name: string; kind: string; /** It asked them to sign in again. */ again?: true }

/** What an ORDER line says: the planner's own reading of what they want. */
export interface AskWish {
  kind: "food" | "shopping";
  /** The dish or product they named, or "usual". */
  what?: string;
  /** They named none: what the planner would pick for them, the best first. */
  ideas?: string[];
  /** A site they named, by name or address. */
  site?: string;
  veg?: boolean;
}

export interface AskOrder {
  /** What was looked for, in words. */
  words: string;
  /** At most three, the best first. */
  picks: OrderOption[];
  /** With nothing to pick from: where such a thing is ordered in their country. */
  places: Array<{ name: string; url: string }>;
  /** A site they named that is on no list here. */
  unknown?: string;
}

export interface SitesDoor {
  /** Their sites; null when they could not be read, which is never told as "none". */
  list(): Promise<AskSite[] | null>;
  /** What they could order for this. */
  order(wish: AskWish): Promise<AskOrder>;
}

export interface SitesDoorDeps {
  userId: string;
  /** The run these are read for: read once a run, not at each of its steps. */
  run: string;
  /** Their logins (sites/service.ts), or null while the feature is off. */
  logins(): Promise<ReadonlyArray<{ site: string; needsSignIn?: boolean }>> | null;
  /** The planner behind Talk's order card, or null while it is off. */
  planner(): Pick<OrderPlanner, "plan"> | null;
  tz: number;
  country?: string;
  now?: () => number;
  /** How long their own orders may take to be read before the planner's ideas are given alone. */
  waitMs?: number;
}

const PICKS_MAX = 3;
const SITES_SHOWN = 20;
const WAIT_MS = 5_000;
const KEEP_MS = 10 * 60_000;
const KEEP_MAX = 500;

const host = (s: string): string => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
const one = (s: string, max: number): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const nameOf = (site: string): string => catalogFor(site)?.name ?? site;

/** What a run has read already: minutes, in memory, never written down. A read that failed is not kept. */
const kept = new Map<string, { value: unknown; until: number }>();
async function once<T>(key: string, now: number, read: () => Promise<T>): Promise<T> {
  const had = kept.get(key);
  if (had && had.until > now) return had.value as T;
  const value = await read();
  while (kept.size >= KEEP_MAX) kept.delete(kept.keys().next().value!);
  kept.set(key, { value, until: now + KEEP_MS });
  return value;
}

export function sitesDoor(d: SitesDoorDeps): SitesDoor {
  const now = d.now ?? Date.now;
  const cc = d.country?.toUpperCase();
  const logins = async (): Promise<Array<{ site: string; again: boolean }> | null> => {
    const read = d.logins();
    if (!read) return [];
    try { return await once(`${d.run}|sites`, now(), async () => (await read).map((l) => ({ site: host(l.site), again: l.needsSignIn === true }))); } catch { return null; }
  };
  /** The site the planner means by a name: one of theirs first, then their country's, then any the directory has. */
  const siteOf = (name: string, signed: readonly string[]): string | undefined => {
    const n = host(name), says = (h: string, label?: string) => h === n || h.split(".")[0] === n.replace(/\s+/g, "") || (label ?? nameOf(h)).toLowerCase() === n;
    const known = SITE_CATALOG.filter((e) => says(e.host, e.name));
    return signed.find((h) => says(h)) ?? (known.find((e) => !!cc && e.regions?.includes(cc)) ?? known[0])?.host;
  };
  const suits = (kind: AskWish["kind"]) => (h: string): boolean => kindOf(h).kind === kind;
  const places = (kind: AskWish["kind"]): string[] => suggestedSites(cc, 200)
    .filter((e) => (kind === "shopping" ? /^(?:Shopping|Grocery)$/ : /^Food$/).test(e.category) && !!cc && !!e.regions?.includes(cc)).slice(0, 3).map((e) => e.host);

  return {
    async list() {
      const all = await logins();
      return all && all.slice(0, SITES_SHOWN).map((l) => ({ host: l.site, name: nameOf(l.site), kind: kindOf(l.site).kind, ...(l.again ? { again: true as const } : {}) }));
    },
    order: (wish) => once(`${d.run}|order|${JSON.stringify(wish)}`, now(), async () => {
      const signed = ((await logins()) ?? []).filter((l) => !l.again).map((l) => l.site);
      const site = wish.site ? siteOf(wish.site, signed) : undefined;
      const order = { kind: wish.kind, ...(wish.what ? { what: wish.what } : {}), ...(site ? { site } : {}), ...(wish.veg ? { veg: true } : {}) };
      const words = orderWords(order);
      const said = words || one((wish.ideas ?? []).join(", "), 120);
      if (wish.site && !site) return { words: said, picks: [], places: [], unknown: one(wish.site, 60) };
      // What they have ordered before, and a site's own search for what they named: the planner behind Talk's card. A shop they named and are
      // not signed in to is still the one they named, never another site's picks. As a computer: only a phone can read a site's own search.
      const planner = words && signed.length && (!site || signed.includes(site)) ? d.planner() : null;
      let timer: NodeJS.Timeout | undefined;
      const planned = planner && await Promise.race([
        planner.plan(d.userId, words, d.tz, { phone: false, ask: askOf(order), best: false }).catch(() => null),
        new Promise<null>((late) => { timer = setTimeout(() => late(null), d.waitMs ?? WAIT_MS); timer.unref?.(); }),
      ]);
      clearTimeout(timer);
      // Nothing named: that planner falls back on a dish of its own for the hour. The model that knows them picks better, so only what is really theirs is kept.
      const picks = (planned?.options ?? []).filter((o) => !!wish.what || !o.search);
      const where = site ? [site] : [...signed.filter(suits(wish.kind)), ...places(wish.kind)];
      const looked = wish.what && wish.what.toLowerCase() !== "usual" ? (picks.length ? [] : [wish.what]) : wish.ideas ?? [];
      const at = where[0];
      if (at) for (const what of looked) if (!picks.some((o) => o.place.toLowerCase() === what.toLowerCase())) picks.push({ site: at, place: one(what, 80), items: [], search: true, url: startUrl(at, what), why: "" });
      return { words: said, picks: picks.slice(0, PICKS_MAX), places: picks.length ? [] : [...new Set(where)].slice(0, 3).map((h) => ({ name: nameOf(h), url: `https://www.${h}/` })) };
    }),
  };
}

// ---- as the planner reads and writes it ---------------------------------------------------------------------------------

/** ORDER's arguments, as the planner wrote them; null when they are no order. A plain name in their place is what is wanted. */
export function readWish(arg: string): AskWish | null {
  const raw = arg.trim().replace(/^```(?:json)?|```$/g, "").trim();
  if (!raw || raw.length > 600) return null;
  let a: Record<string, unknown> = { what: raw };
  if (raw.startsWith("{")) {
    try { a = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  }
  const str = (v: unknown): string => (typeof v === "string" ? one(v, 80) : "");
  const what = str(a.what), site = str(a.site), ideas = (Array.isArray(a.ideas) ? a.ideas : []).map(str).filter(Boolean).slice(0, PICKS_MAX);
  return { kind: a.kind === "shopping" ? "shopping" : "food", ...(what ? { what } : {}), ...(ideas.length ? { ideas } : {}), ...(site ? { site } : {}), ...(a.veg === true ? { veg: true } : {}) };
}

/** The sites every installed app opens at their search, whoever named them (desktop run/openLink.js OPEN_LINKS). */
const ALWAYS_OPENS = /^https:\/\/www\.(?:amazon\.in\/s\?|flipkart\.com\/search\?)/;

/** What a newer one opens besides, with no site named: the desktop's own list, kept the same (run/openLink.js ORDER_PAGES, run/apps.js SITES). */
const SITE_LINKS = new RegExp("^https://(?:(?:www\\.)?(?:swiggy\\.com/(?:search/?\\?|restaurants/)|amazon\\.in/(?:[^/?#]+/)?dp/|flipkart\\.com/[^/?#]+/p/)"
  + "|www\\.(?:(?:swiggy|zomato|blinkit|zeptonow|bigbasket|myntra|ubereats|doordash|amazon|flipkart)\\.(?:com|in)|dominos\\.co\\.in|(?:deliveroo|just-eat)\\.co\\.uk)/$)");
/** The address this device opens for a pick: the site's own, or a web search that has the site in it (see the head). `said`: everything they said. */
export function openLinkFor(url: string, name: string, what: string, req: Pick<AgentStepRequest, "capabilities">, said: string): { url: string; via?: true } {
  // Named as the desktop hears it: the first part of its address, as a word of theirs ("swiggy"; "uber eats" is not "ubereats").
  const theirs = ` ${said.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, " ")} `.includes(` ${host(url).split(".")[0]} `);
  if (theirs || ALWAYS_OPENS.test(url) || (req.capabilities?.includes("SiteLinks") === true && url.length <= 300 && SITE_LINKS.test(url))) return { url };
  return { url: `https://www.google.com/search?q=${encodeURIComponent(one(`${name} ${what === name ? "" : what}`, 80))}`, via: true };
}

/** One pick in words: what, from where, about how much, and why it is one. */
function pickLine(o: OrderOption, req: Pick<AgentStepRequest, "capabilities">, said: string): string {
  const name = nameOf(o.site), search = !!o.search || !o.items.length;
  const link = openLinkFor(o.url, name, o.place, req, said);
  const what = !search ? `${itemWords(o.items)} from ${o.place}${o.area ? `, ${o.area}` : ""} on ${name}${o.total ? `, about ₹${o.total}` : ""}${o.why ? ` (${one(o.why, 90)})` : ""}`
    : o.place === name ? `${name}'s front page` : `${o.place}: look for it on ${name}`;
  return `${fenced(one(what, 260))} — OPEN ${link.url}${link.via ? ` (a web search: press the ${fenced(name)} result in it)` : ""}`;
}

/** <sites>, "" when there are none to tell of. */
export function sitesBlock(sites: readonly AskSite[] | null): string {
  const label = (s: AskSite): string => `${fenced(one(s.name, 40))}${s.kind === "other" ? "" : ` (${s.kind})`}`;
  const on = (sites ?? []).filter((s) => !s.again), off = (sites ?? []).filter((s) => s.again);
  const lines = [...(on.length ? [`Signed in: ${on.map(label).join(", ")}.`] : []), ...(off.length ? [`Has to be signed in to again, in X0 Bot: ${off.map(label).join(", ")}.`] : [])];
  return lines.length ? `<sites>\n${lines.join("\n")}\n</sites>` : "";
}

/** What an ORDER line brought back, with how to go on from it. Names and places a site wrote are data. */
export function orderBlock(order: AskOrder, req: Pick<AgentStepRequest, "capabilities">, said: string): string {
  const lines = order.unknown ? [`X0 Bot has no address for ${fenced(order.unknown)}: find it on the web, or OPEN its site if you know it.`]
    : order.picks.length ? order.picks.map((p, i) => `${i + 1}. ${pickLine(p, req, said)}`)
      : order.places.length ? order.places.map((p) => `${fenced(p.name)} — OPEN ${openLinkFor(p.url, p.name, p.name, req, said).url}`) : ["Nothing was found for it."];
  return `<order>\nLooked for: ${fenced(one(order.words, 200))}\n${lines.join("\n")}\n</order>\n${ORDER_FOUND_NOTE}`;
}

/** X0 Bot's own line on <sites>. */
export const SITES_NOTE = [
  "<sites> is X0 Bot's own list of the sites they signed in to through X0 Bot, and it is true now: never say one on it is not connected or cannot be used.",
  "You use a site in their browser here: OPEN it and work the page. Where it wants them to sign in on this computer too, HANDOVER login, then go on.",
  "One that is not on the list you can OPEN all the same.",
].join(" ");

/** What teaches ORDER, on a computer. */
export const ORDER_NOTE = [
  "ORDER {\"kind\":\"food\" or \"shopping\",\"what\":\"\",\"ideas\":[],\"site\":\"\",\"veg\":true} finds what they could order or buy, and where: it ends your answer, and you go on from <order>.",
  "Write it whenever they want something to eat or to buy, however they put it, and when what they say now is about such an ask earlier in the talk.",
  "It only looks: nothing is ordered. Leave out what does not apply.",
  "what: the dish or product they named, as a menu or a shop in English names it, or \"usual\" for what they always have.",
  "ideas: when they named none, up to three you would pick for them, by the hour and what you know of them.",
  "site: only one they named. veg: true when they want veg, now or as you know them.",
  "An order is yours, start to finish: never hand it to a bot, send them to X0 Bot, Talk or their phone, or tell them what to say.",
  "Only what you SAY and what you OPEN reaches them: never say that options, a list or a card are shown, ready or waiting anywhere.",
].join(" ");

/** Said with what ORDER found. */
export const ORDER_FOUND_NOTE = [
  "Go on from <order>, by what they asked of you.",
  "Told to order: SAY in one line the one that suits them best, from where and for how much, and OPEN it at once, without asking which; they can say another.",
  "Then work the site: choose the place and the dish, add it to the cart, and go as far as paying, which is theirs: HANDOVER payment.",
  "Only hungry, or asking: SAY the two or three that suit them best, and end with one offer that names the best and its site.",
  "Asking to see it: OPEN it, the site is where it can be seen.",
  "Give a price only from <order> or the screen, and say a place is open or delivers only when the screen says so.",
].join(" ");
