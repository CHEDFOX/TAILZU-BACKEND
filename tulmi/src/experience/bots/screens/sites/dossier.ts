/**
 * WHAT X0 KNOWS OF A SITE, THE RENDERER'S HALF (src/sites/dossier, docs/site-portrait.md): the loads, what came back held to
 * the shape the screens draw, the unseen reads of the pages that are due, and the "On {Site}" card.
 *
 *   loadDossiers / loadDossier / loadTrace   the three reads (GET /dossiers, /dossier/:site, /trace)
 *   cleanDossier, cleanReaders               what came back, capped and typed; a wrong shape is dropped
 *   traceReaders(ctx, readers, o)            one unseen SiteView for each page of a site that is due a read
 *   onCard(view, learning)                   "On Swiggy": the facts, and only the facts
 *
 * EVERYTHING HERE WAS WRITTEN BY A SITE (the names of saved things, the places a menu links to), so it is cleaned as every
 * payload is (data.ts): strings capped, addresses https and on the site, numbers finite.
 *
 * FACTS ONLY. The card says where it delivers, how a person can pay, what they saved and have in the cart, what is mapped and
 * when it was last looked at. A fact not known has no row. Nothing about their taste is ever drawn here.
 */
import { SITE_VIEW_WAIT } from "../../../../../../shared/types/sdui.js";
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { catalogFor } from "../../../../sites/catalog.js";
import { CATEGORY_TITLES } from "../../../../sites/dossier/category.js";
import { dossierRead } from "../../../../sites/dossier/phone.js";
import { DOSSIER_PAGES, type DossierPage, type DossierView, type PayWay, type SavedItem, type TraceReader } from "../../../../sites/dossier/types.js";
import { SITE_CATEGORIES, type SiteCategory } from "../../../../sites/known.js";
import { SITE_KINDS } from "../../../../sites/history/kinds.js";
import { FIND_LOGIN, PAGE_SHAPE } from "../../../../sites/phone.js";
import { type BotsCtx, C, canSiteView, card, col, meta, row, siteView, text } from "../../kit.js";
import type { BotsDeps } from "../../live.js";
import { refresh } from "../bots/parts.js";
import { SITES_API, sitesOn } from "../../sites.js";

export const DOSSIERS_PATH = `${SITES_API}/dossiers`;
export const TRACE_PATH = `${SITES_API}/trace`;
export const dossierPath = (site: string): string => `${SITES_API}/dossier/${encodeURIComponent(site)}`;
export const traceReadPath = (site: string, page: DossierPage): string => `${SITES_API}/dossier/${encodeURIComponent(site)}/read/${page}`;

/** The most unseen SiteViews one screen draws, whoever they are for. */
export const UNSEEN_MOST = 2;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const price = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 10_000_000 ? v : undefined);

/** An address on the site (or one of its subdomains), https, and nothing else: the screen opens it. */
export function onSiteUrl(v: unknown, site: string): string | undefined {
  const s = str(v, 600);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    const h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    return h === site || h.endsWith(`.${site}`) ? u.href : undefined;
  } catch { return undefined; }
}

const PAYS: readonly PayWay[] = ["cod", "upi", "card", "netbanking", "wallet", "emi", "giftcard"];

function savedOf(v: unknown, max: number): SavedItem[] {
  return arr(v, max).flatMap((x) => {
    const i = rec(x);
    const name = str(i.name, 80);
    return name ? [{ name, ...(price(i.price) ? { price: price(i.price) } : {}) }] : [];
  });
}

/** One site as the screens draw it, or undefined when what came back is not one. */
export function cleanDossier(raw: unknown): DossierView | undefined {
  const r = rec(raw);
  const site = str(r.site, 120).toLowerCase();
  if (!site) return undefined;
  const category = SITE_CATEGORIES.includes(r.category as SiteCategory) ? r.category as SiteCategory : "unknown";
  const kind = SITE_KINDS.find((k) => k === r.kind) ?? "other";
  const pays = arr(r.pays, 7).filter((p): p is PayWay => PAYS.includes(p as PayWay));
  const saved = savedOf(r.saved, 30), cart = savedOf(r.cart, 20);
  const places = arr(r.places, 12).flatMap((x) => {
    const p = rec(x);
    const url = onSiteUrl(p.url, site), kindOfPlace = str(p.kind, 20).toLowerCase().replace(/[^a-z]/g, ""), label = str(p.label, 60);
    return url && kindOfPlace ? [{ kind: kindOfPlace, label: label || kindOfPlace, url }] : [];
  });
  const readAt = typeof r.readAt === "number" && Number.isFinite(r.readAt) && r.readAt > 0 ? r.readAt : undefined;
  return {
    site, name: str(r.name, 60) || catalogFor(site)?.name || site, category, kind,
    signedIn: r.signedIn === true, ...(r.needsSignIn === true ? { needsSignIn: true } : {}),
    ...(str(r.near, 80) ? { near: str(r.near, 80) } : {}), ...(str(r.deliversTo, 120) ? { deliversTo: str(r.deliversTo, 120) } : {}),
    ...(pays.length ? { pays: [...new Set(pays)] } : {}), ...(saved.length ? { saved } : {}), ...(cart.length ? { cart } : {}),
    ...(places.length ? { places } : {}), canSearch: r.canSearch === true, ...(readAt ? { readAt } : {}),
  };
}

/** The pages due a read: a known page, at an address on the site. */
export function cleanReaders(raw: unknown): TraceReader[] {
  return arr(raw, 8).flatMap((x) => {
    const r = rec(x);
    const site = str(r.site, 120).toLowerCase(), url = onSiteUrl(r.url, site);
    const page = DOSSIER_PAGES.find((p) => p === r.page);
    return site && url && page ? [{ site, page, url }] : [];
  });
}

export interface DossierGroup { category: string; title: string; sites: DossierView[] }
export interface DossiersView { groups: DossierGroup[]; readers: TraceReader[] }
export interface DossierSite { dossier?: DossierView; readers: TraceReader[] }

/** The sites grouped as the server grouped them; a group's heading is ours when the server's is not a known title. */
export function cleanGroups(raw: unknown): DossierGroup[] {
  return arr(raw, 14).flatMap((x) => {
    const g = rec(x);
    const sites = arr(g.sites, 30).map(cleanDossier).filter((d): d is DossierView => !!d);
    if (!sites.length) return [];
    const category = str(g.category, 20).toLowerCase();
    const known = CATEGORY_TITLES[category as SiteCategory | "unknown"];
    return [{ category, title: str(g.title, 40) || known || "Other", sites }];
  });
}

export async function loadDossiers(deps: Pick<BotsDeps, "api">, userId?: string | null): Promise<DossiersView | undefined> {
  if (!sitesOn(userId)) return undefined;
  return deps.api<unknown>("GET", DOSSIERS_PATH).then((raw) => {
    const groups = cleanGroups(rec(raw).groups);
    return groups.length ? { groups, readers: cleanReaders(rec(raw).readers) } : undefined;
  }).catch(() => undefined);
}

export async function loadDossier(deps: Pick<BotsDeps, "api">, userId: string | null | undefined, site: string): Promise<DossierSite | undefined> {
  if (!sitesOn(userId) || !site) return undefined;
  return deps.api<unknown>("GET", dossierPath(site)).then((raw) => {
    const dossier = cleanDossier(rec(raw).dossier);
    return { ...(dossier ? { dossier } : {}), readers: cleanReaders(rec(raw).readers) };
  }).catch(() => undefined);
}

/** The pages of any site this phone should read now: nothing when sites are off or the read cannot be made. */
export async function loadTrace(deps: Pick<BotsDeps, "api">, userId?: string | null): Promise<TraceReader[]> {
  if (!sitesOn(userId)) return [];
  return deps.api<unknown>("GET", TRACE_PATH).then((raw) => cleanReaders(rec(raw).readers)).catch(() => []);
}

/**
 * THE UNSEEN READS: one SiteView for each page due, at most `room` of them (the screen's two, less what is already drawn).
 * What a page said goes to the server, which keeps the facts. `quiet`: the screen is not read again when one lands (Talk's
 * thread, where a reload could take what is being typed); otherwise it is, and the next pages due are read.
 */
export function traceReaders(ctx: BotsCtx, readers: readonly TraceReader[], o: { room?: number; quiet?: boolean } = {}): Node[] {
  if (!canSiteView(ctx)) return [];
  const wait = ctx.can.has(SITE_VIEW_WAIT);
  return readers.slice(0, Math.max(0, o.room ?? UNSEEN_MOST)).map((r) => siteView({
    mode: "read", url: r.url, site: r.site, hosts: [r.site],
    scripts: { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: dossierRead(r.site, r.page, { wait }) },
  }, { ctx, onResult: { kind: "callEndpoint", method: "POST", path: traceReadPath(r.site, r.page), body: "$event", ...(o.quiet ? {} : { onSuccess: refresh }) } as ActionRef }));
}

const PAY_WORDS: Readonly<Record<PayWay, string>> = {
  cod: "Cash on delivery", upi: "UPI", card: "card", netbanking: "net banking", wallet: "wallet", emi: "EMI", giftcard: "gift card",
};

/** "Cash on delivery, UPI, card". */
export const payWords = (pays: readonly PayWay[]): string => pays.map((p) => PAY_WORDS[p]).join(", ");

/** "Checked today", "Checked yesterday", "Checked 3 days ago", then the date. */
export function checkedWords(at: number, now: number): string {
  const days = Math.floor(now / 86_400_000) - Math.floor(at / 86_400_000);
  if (days <= 0) return "Checked today";
  if (days === 1) return "Checked yesterday";
  if (days < 7) return `Checked ${days} days ago`;
  return `Checked ${new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`;
}

/** What is mapped, in the words a person says it: "orders, cart and help". */
const MAPPED: ReadonlyArray<[string, string]> = [["orders", "orders"], ["cart", "cart"], ["addresses", "addresses"], ["returns", "returns"], ["help", "help"]];

function mappedWords(places: DossierView["places"]): string | undefined {
  const have = MAPPED.filter(([kind]) => places?.some((p) => p.kind === kind)).map(([, w]) => w);
  if (!have.length) return undefined;
  const list = have.length === 1 ? have[0]! : `${have.slice(0, -1).join(", ")} and ${have[have.length - 1]}`;
  return `I know where your ${list} ${have.length === 1 ? "is" : "are"}`;
}

/** "3 saved: A, B, C" / "In your cart: …": the first three names, each held to one line's worth. */
function listWords(items: readonly SavedItem[]): string {
  return items.slice(0, 3).map((i) => (i.name.length > 40 ? `${i.name.slice(0, 39)}…` : i.name)).join(", ");
}

function fact(label: string, value: string): Node {
  return row([
    text(label, { size: 13, color: C.meta, lineHeight: 18, style: { width: 96, flexShrink: 0 } }),
    text(value, { size: 14, lineHeight: 19, lines: 3, style: { flexShrink: 1 } }),
  ], { gap: 10, alignItems: "flex-start" });
}

/**
 * "ON {SITE}": what is known of it for them. Nothing known yet and pages still to be read: one grey line. Nothing known and
 * nothing to read: no card at all.
 */
export function onCard(d: DossierView | undefined, learning: boolean, now = Date.now()): Node[] {
  const name = d?.name ?? "";
  const rows: Node[] = [];
  if (d?.deliversTo) rows.push(fact("Delivers to", d.deliversTo));
  if (d?.pays?.length) rows.push(fact("Ways to pay", payWords(d.pays)));
  if (d?.saved?.length) rows.push(fact("Saved", `${d.saved.length} · ${listWords(d.saved)}`));
  if (d?.cart?.length) rows.push(fact("In your cart", listWords(d.cart)));
  const mapped = mappedWords(d?.places);
  if (mapped) rows.push(fact("Mapped", mapped));
  const checked = d?.readAt ? checkedWords(d.readAt, now) : "";
  if (!rows.length) return learning && d ? [card([text(`On ${name}`, { size: 17, weight: 600, lineHeight: 22 }), meta("Learning this site…", { size: 13 })], { gap: 8 })] : [];
  return [card([
    text(`On ${name}`, { size: 17, weight: 600, lineHeight: 22 }),
    col(rows, { gap: 10 }),
    ...(checked ? [meta(checked, { size: 12 })] : []),
  ], { gap: 12 })];
}
