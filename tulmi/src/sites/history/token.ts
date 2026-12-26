/**
 * THE ORDERS TALK OFFERED, KEPT ON THE TURN (botsBots/chat.ts TurnDid.order), so the card is still there when the thread is
 * drawn again, and still says what it said.
 *
 *   orderToken(options)   the options as the turn keeps them: JSON, capped
 *   orderDid(plan)        what Talk's planner found, as its turn keeps it: the options, a site being read first, or a thing being looked into
 *   readOrderToken(raw)   the options read back, checked again: a kept row is data too, and a card opens a real site
 *
 * Every address is checked on the way back out: https, on a site this server allows, and the site the option names. An
 * option that fails any of it is dropped, so a row that was tampered with can at most lose its card.
 */
import { siteAllowed } from "../gate.js";
import { safeImage } from "./pictures.js";
import { SHUTS, type OrderItem, type OrderOption } from "./types.js";
import type { TurnDid } from "../../botsBots/chat.js";

export const ORDER_TOKEN_MAX = 3000;
/** The words an order was planned from: an order and one short reply to it. */
export const ORDER_ASK_MAX = 400;
const OPTIONS_KEPT = 3, ITEMS_KEPT = 8;

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function orderToken(options: readonly OrderOption[]): string {
  const kept = options.slice(0, OPTIONS_KEPT).map((o) => ({
    site: o.site, place: o.place.slice(0, 80), items: o.items.slice(0, ITEMS_KEPT), why: o.why.slice(0, 200), url: o.url,
    ...(o.area ? { area: o.area.slice(0, 60) } : {}), ...(o.total ? { total: o.total } : {}), ...(o.search ? { search: true } : {}),
    ...(o.fresh ? { fresh: true } : {}),
    ...(o.fresh || o.best ? { said: (o.said ?? "").slice(0, 240), host: (o.host ?? "").slice(0, 60) } : {}),
    ...(o.price ? { price: o.price } : {}), ...(o.rating ? { rating: o.rating } : {}), ...(o.ratings ? { ratings: o.ratings } : {}),
    ...(o.best ? { best: true } : {}), ...(o.caveat ? { caveat: o.caveat.slice(0, 160) } : {}), ...(o.looked ? { looked: o.looked.slice(0, 80) } : {}),
    ...(o.closed ? { closed: o.closed } : {}), ...(o.image ? { image: o.image } : {}), ...(o.credit ? { credit: o.credit.slice(0, 120) } : {}),
  }));
  // Fewer options rather than a cut in the middle of one, which would be no JSON at all.
  for (let n = kept.length; n > 0; n--) {
    const s = JSON.stringify({ v: 1, options: kept.slice(0, n) });
    if (s.length <= ORDER_TOKEN_MAX) return s;
  }
  return "";
}

/** `ask`: the words it was planned from, when they are not simply what the person said: a bot opened the card, or a reply was read onto an order. */
export function orderDid(p: { options: readonly OrderOption[]; wait?: { site: string; words: string }; research?: string; ask?: string }): Pick<TurnDid, "order" | "orderWait" | "research" | "orderAsk"> {
  const ask = p.ask ? { orderAsk: p.ask.replace(/\s+/g, " ").trim().slice(0, ORDER_ASK_MAX) } : {};
  if (p.research) return { research: p.research, ...ask };
  if (p.wait) return { orderWait: `${p.wait.site}|${p.wait.words.replace(/[|\n]+/g, " ").slice(0, 300)}`, ...ask };
  return { order: orderToken(p.options), ...ask };
}

/** A site's host and the address are one site: the address is on it or one of its subdomains. */
function onSite(url: string, site: string): boolean {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    return u.protocol === "https:" && (h === site || h.endsWith(`.${site}`));
  } catch { return false; }
}

export function readOrderToken(raw: unknown, max = OPTIONS_KEPT, maxChars = ORDER_TOKEN_MAX): OrderOption[] {
  if (typeof raw !== "string" || !raw || raw.length > maxChars) return [];
  let j: { options?: unknown };
  try { j = JSON.parse(raw) as { options?: unknown }; } catch { return []; }
  if (!Array.isArray(j?.options)) return [];
  const out: OrderOption[] = [];
  for (const x of j.options.slice(0, max)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const site = clip(o.site, 120).toLowerCase(), place = clip(o.place, 80), why = clip(o.why, 200), url = clip(o.url, 600);
    if (!site || !place || !siteAllowed(site) || !onSite(url, site)) continue;
    const items: OrderItem[] = (Array.isArray(o.items) ? o.items : []).slice(0, ITEMS_KEPT).flatMap((it) => {
      const i = (it ?? {}) as Record<string, unknown>;
      const name = clip(i.name, 80);
      const qty = typeof i.qty === "number" && i.qty > 0 ? Math.min(20, Math.round(i.qty)) : 1;
      return name ? [{ name, qty }] : [];
    });
    const search = o.search === true;
    if (!search && !items.length) continue;
    const total = typeof o.total === "number" && o.total > 0 && o.total < 10_000_000 ? o.total : undefined;
    const area = clip(o.area, 60);
    // Somewhere new: the reviewer's words and where they were written travel with it, and are only ever drawn as text.
    const best = o.best === true;
    const said = o.fresh === true || best ? clip(o.said, 240) : "", host = o.fresh === true || best ? clip(o.host, 60).replace(/[^a-z0-9.-]/gi, "") : "";
    const price = typeof o.price === "number" && o.price > 0 && o.price < 10_000_000 ? o.price : undefined;
    const rating = typeof o.rating === "number" && o.rating > 0 && o.rating <= 5 ? o.rating : undefined;
    const ratings = typeof o.ratings === "number" && Number.isInteger(o.ratings) && o.ratings > 0 && o.ratings < 100_000_000 ? o.ratings : undefined;
    const caveat = clip(o.caveat, 160), looked = clip(o.looked, 80), shut = SHUTS.find((s) => s === o.closed);
    // A picture is shown only from the site's own image servers or Commons (pictures.ts), checked again here.
    const image = safeImage(o.image, site), credit = image ? clip(o.credit, 120) : "";
    out.push({
      site, place, items, why, url, ...(area ? { area } : {}), ...(total ? { total } : {}), ...(search ? { search: true as const } : {}),
      ...(o.fresh === true ? { fresh: true as const } : {}),
      ...(said ? { said } : {}), ...(host ? { host } : {}),
      ...(price ? { price } : {}), ...(rating ? { rating } : {}), ...(ratings ? { ratings } : {}),
      ...(best ? { best: true as const } : {}), ...(caveat ? { caveat } : {}), ...(looked ? { looked } : {}),
      ...(shut ? { closed: shut } : {}), ...(image ? { image } : {}), ...(credit ? { credit } : {}),
    });
  }
  return out;
}
