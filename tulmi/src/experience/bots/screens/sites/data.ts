/**
 * A PORTRAIT OF A SITE'S ORDERS — THE RENDERER'S HALF: the loads, the paths, and what came back held to the shape the
 * screens draw (src/sites/history, docs/site-portrait.md). With sites off nothing is read and nothing is drawn.
 *
 * Everything in a portrait was written by a site (the places, the dishes) or counted from that, so it is cleaned here as
 * any payload is: capped, typed, and anything the wrong shape dropped.
 */
import { readOrderToken } from "../../../../sites/history/token.js";
import { safeImage } from "../../../../sites/history/pictures.js";
import { SLOTS, type DidView, type OrderItem, type PickView, type SitePortrait, type Slot, type TasteView } from "../../../../sites/history/types.js";
import type { BotsDeps } from "../../live.js";
import { SITES_API, sitesOn } from "../../sites.js";

export const PORTRAITS_PATH = `${SITES_API}/portraits`;
export const portraitPath = (site: string): string => `${SITES_API}/portrait/${encodeURIComponent(site)}`;
export const historyReadPath = (site: string): string => `${SITES_API}/history/${encodeURIComponent(site)}/read`;
export const forgetHistoryPath = (site: string): string => `${SITES_API}/history/${encodeURIComponent(site)}`;
export const READERS_PATH = `${SITES_API}/readers`;

/** An orders page this phone should read now, by an unseen SiteView; `hop`: the site's home, where the read finds the site's own orders link first. */
export interface Reader { site: string; url: string; hop?: true }

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const local = (v: unknown): string | undefined => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(v, 16)) ? str(v, 16) : undefined);
const https = (v: unknown): string | undefined => (/^https:\/\//.test(str(v, 600)) ? str(v, 600) : undefined);
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});

function itemsOf(v: unknown): OrderItem[] {
  return arr(v, 12).flatMap((x) => {
    const i = rec(x);
    const name = str(i.name, 80);
    return name ? [{ name, qty: Math.max(1, Math.min(20, Math.round(num(i.qty) ?? 1))) }] : [];
  });
}

const reach = (v: unknown): "near" | "stretch" => (v === "stretch" ? "stretch" : "near");
const CHOOSERS = ["creature of habit", "explorer", "balanced"] as const;

/** Their taste, as the screens draw it: sentences and names, every one capped. */
function tasteOf(v: unknown): TasteView | undefined {
  const t = rec(v);
  const insights = arr(t.insights, 5).map((x) => str(x, 180)).filter(Boolean);
  const mightLike = arr(t.mightLike, 5).flatMap((x) => {
    const h = rec(x); const item = str(h.item, 60), why = str(h.why, 220);
    return item && why ? [{ item, why, category: str(h.category, 40), reach: reach(h.reach) }] : [];
  });
  if (!insights.length && !mightLike.length) return undefined;
  return {
    insights, mightLike,
    palate: arr(t.palate, 5).map((x) => str(x, 60)).filter(Boolean),
    motives: arr(t.motives, 4).map((x) => str(x, 60)).filter(Boolean),
    moods: arr(t.moods, 4).flatMap((x) => { const m = rec(x); const moment = str(m.moment, 40), wants = str(m.wants, 140); return moment && wants ? [{ moment, wants }] : []; }),
    chooser: (CHOOSERS as readonly string[]).includes(String(t.chooser)) ? t.chooser as TasteView["chooser"] : "balanced",
  };
}

function picksOf(v: unknown): PickView[] {
  return arr(v, 4).flatMap((x) => {
    const p = rec(x);
    const place = str(p.place, 80), item = str(p.item, 60), why = str(p.why, 200), said = str(p.said, 240);
    return place && item && why && said ? [{ place, item, why, said, category: str(p.category, 40), host: str(p.host, 60).replace(/[^a-z0-9.-]/gi, ""), reach: reach(p.reach) }] : [];
  });
}

/** What was done for them: three kinds, each a line of words and a time. */
function didOf(v: unknown, site: string): DidView[] {
  return arr(v, 8).flatMap((x) => {
    const d = rec(x);
    const image = safeImage(d.image, site);
    const kind = d.kind === "found" || d.kind === "arrived" ? d.kind : d.kind === "cart" ? "cart" : null;
    const title = str(d.title, 120);
    return kind && title ? [{ kind, title, at: num(d.at) ?? 0, ...(str(d.line, 160) ? { line: str(d.line, 160) } : {}), ...(image ? { image } : {}) }] : [];
  });
}

const slotOf = (v: unknown): Slot | undefined => (SLOTS as readonly string[]).includes(String(v)) ? v as Slot : undefined;

/** A portrait as the screens draw it, or undefined when what came back is not one. */
/** What they have been doing on a site, as it came back: periods held to their shape, every word capped. */
function activityOfRaw(v: unknown): SitePortrait["activity"] | undefined {
  const a = rec(v);
  const periods = arr(a.periods, 7).flatMap((x) => {
    const p = rec(x);
    const label = str(p.label, 40), orders = Math.round(num(p.orders) ?? 0);
    if (!label || orders <= 0) return [];
    const when = str(p.when, 80), change = str(p.change, 60);
    return [{
      label, orders, ...(num(p.spend) ? { spend: num(p.spend) } : {}), mostly: arr(p.mostly, 3).map((m) => str(m, 90)).filter(Boolean),
      ...(when ? { when } : {}), ...(change ? { change } : {}),
    }];
  });
  return periods.length ? { periods, lately: arr(a.lately, 4).map((l) => str(l, 160)).filter(Boolean) } : undefined;
}

export function cleanPortrait(raw: unknown): SitePortrait | undefined {
  const r = rec(raw);
  const site = str(r.site, 120).toLowerCase();
  if (!site) return undefined;
  const last = rec(r.last);
  const usual = rec(r.usual);
  const spend = rec(r.spend);
  const lastItems = itemsOf(last.items), usualItems = itemsOf(usual.items);
  const recent = arr(r.recent, 5).flatMap((x) => {
    const o = rec(x);
    const place = str(o.place, 80), items = itemsOf(o.items);
    if (!place || !items.length) return [];
    return [{
      key: str(o.key, 80), site, place, items, seenAt: num(o.seenAt) ?? 0,
      ...(num(o.total) ? { total: num(o.total) } : {}), ...(local(o.local) ? { local: local(o.local) } : {}),
    }];
  });
  return {
    site, name: str(r.name, 60) || site, orders: Math.round(num(r.orders) ?? 0),
    places: arr(r.places, 8).flatMap((x) => {
      const p = rec(x);
      const place = str(p.place, 80);
      if (!place) return [];
      return [{
        place, count: Math.round(num(p.count) ?? 0), share: Math.min(1, num(p.share) ?? 0),
        dishes: arr(p.dishes, 6).flatMap((d) => { const o = rec(d); const name = str(o.name, 80); return name ? [{ name, count: Math.round(num(o.count) ?? 0) }] : []; }),
        ...(str(p.area, 60) ? { area: str(p.area, 60) } : {}), ...(https(p.link) ? { link: https(p.link) } : {}),
        ...(local(p.lastLocal) ? { lastLocal: local(p.lastLocal) } : {}), ...(num(p.usualTotal) ? { usualTotal: num(p.usualTotal) } : {}),
      }];
    }),
    dishes: arr(r.dishes, 12).flatMap((x) => {
      const d = rec(x);
      const name = str(d.name, 80);
      return name ? [{ name, place: str(d.place, 80), count: Math.round(num(d.count) ?? 0) }] : [];
    }),
    slots: SLOTS.map((s) => ({ slot: s, count: Math.round(num(rec(arr(r.slots, 5).find((x) => rec(x).slot === s)).count) ?? 0) })),
    days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, count: Math.round(num(rec(arr(r.days, 7).find((x) => rec(x).day === d)).count) ?? 0) })),
    spend: {
      ...(num(spend.median) ? { median: num(spend.median) } : {}),
      ...(num(spend.month) ? { month: num(spend.month) } : {}),
      ...(num(spend.total) ? { total: num(spend.total) } : {}),
    },
    noticed: arr(r.noticed, 5).map((x) => str(x, 160)).filter(Boolean),
    recent,
    // What is ready goes through the same checks as Talk's card (token.ts): every address on the site, every field capped.
    ...(Array.isArray(r.ready) && r.ready.length ? { ready: readOrderToken(JSON.stringify({ v: 1, options: r.ready.slice(0, 4) }), 4, 12_000) } : {}),
    ...(didOf(r.did, site).length ? { did: didOf(r.did, site) } : {}),
    ...(activityOfRaw(r.activity) ? { activity: activityOfRaw(r.activity)! } : {}),
    ...(tasteOf(r.taste) ? { taste: tasteOf(r.taste) } : {}),
    ...(picksOf(r.picks).length ? { picks: picksOf(r.picks) } : {}),
    ...(local(r.since) ? { since: local(r.since) } : {}),
    ...(num(r.readAt) ? { readAt: num(r.readAt) } : {}),
    ...(str(last.place, 80) && lastItems.length ? {
      last: {
        key: str(last.key, 80), site, place: str(last.place, 80), items: lastItems, seenAt: num(last.seenAt) ?? 0,
        ...(num(last.total) ? { total: num(last.total) } : {}), ...(local(last.local) ? { local: local(last.local) } : {}),
        ...(https(last.link) ? { link: https(last.link) } : {}),
      },
    } : {}),
    ...(str(usual.place, 80) && usualItems.length ? {
      usual: {
        place: str(usual.place, 80), items: usualItems, count: Math.round(num(usual.count) ?? 0),
        ...(slotOf(usual.slot) ? { slot: slotOf(usual.slot) } : {}),
        ...(num(usual.day) !== undefined && num(usual.day)! <= 6 ? { day: Math.round(num(usual.day)!) } : {}),
        ...(num(usual.total) ? { total: num(usual.total) } : {}), ...(https(usual.link) ? { link: https(usual.link) } : {}),
      },
    } : {}),
  };
}

function readersOf(v: unknown): Reader[] {
  return arr(v, 4).flatMap((x) => {
    const r = rec(x);
    const site = str(r.site, 120).toLowerCase(), url = https(r.url);
    return site && url ? [{ site, url, ...(r.hop === true ? { hop: true as const } : {}) }] : [];
  });
}

/** How the last read of a site's orders page went (0122): learned, same, signed_out, failed. */
export interface LastRead { site: string; outcome: string; at: number; orders: number }
export interface PortraitsView { portraits: SitePortrait[]; readers: Reader[]; reads?: LastRead[] }
export interface PortraitView { portrait?: SitePortrait; reader?: Reader }

export async function loadPortraits(deps: Pick<BotsDeps, "api">, userId?: string | null): Promise<PortraitsView | undefined> {
  if (!sitesOn(userId)) return undefined;
  return deps.api<unknown>("GET", PORTRAITS_PATH).then((raw) => {
    const r = rec(raw);
    return {
      portraits: arr(r.portraits, 8).map(cleanPortrait).filter((p): p is SitePortrait => !!p && p.orders > 0),
      readers: readersOf(r.readers),
      reads: arr(r.reads, 12).map((x) => rec(x)).filter((x) => typeof x.site === "string" && typeof x.outcome === "string")
        .map((x) => ({ site: str(x.site, 80), outcome: str(x.outcome, 20), at: num(x.at) ?? 0, orders: num(x.orders) ?? 0 })),
    };
  }).catch(() => undefined);
}

/** Only the orders pages this phone should read now: no portraits worked out (Xobe's thread, which reads them unseen). */
export async function loadReaders(deps: Pick<BotsDeps, "api">, userId?: string | null): Promise<Reader[]> {
  if (!sitesOn(userId)) return [];
  return deps.api<unknown>("GET", READERS_PATH).then((raw) => readersOf(rec(raw).readers)).catch(() => []);
}

export async function loadPortrait(deps: Pick<BotsDeps, "api">, userId: string | null | undefined, site: string, tz?: number): Promise<PortraitView | undefined> {
  if (!sitesOn(userId) || !site) return undefined;
  return deps.api<unknown>("GET", `${portraitPath(site)}${tz !== undefined ? `?tz=${Math.round(tz)}` : ""}`).then((raw) => {
    const r = rec(raw);
    const portrait = cleanPortrait(r.portrait);
    const reader = readersOf([r.reader])[0];
    return { ...(portrait ? { portrait } : {}), ...(reader ? { reader } : {}) };
  }).catch(() => undefined);
}
