/**
 * WHAT IS KEPT OF A SITE, AND OF A PERSON ON IT (migration 0130, docs/sites.md "Knowing the site").
 *
 *   known() / saveKnown(k)            what a site is for and where its search is: for everybody (site_known)
 *   get / save / forget(ownerId, ...) the dossier of one person on one site (site_dossiers)
 *
 * Supabase with the service key when the server has one, else memory (a restart forgets it, as the other stores here).
 * A kept row is data too: whatever is read back is cleaned to the shape and the caps it was written under, so a row that
 * was edited by hand, or written by an older version, cannot put a long string or a stray key on a screen.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import { cleanSearchUrl, cleanSignIn, isCategory, type KnownSite } from "../known.js";
import { DOSSIER_PAGES, type Dossier, type PageMark, type PayWay, type SavedItem, type SiteAddress, type SiteFacts } from "./types.js";

const ADDRESSES_MAX = 6, SAVED_MAX = 30, CART_MAX = 20, NEAR_MAX = 80;
const WAYS: readonly PayWay[] = ["cod", "upi", "card", "netbanking", "wallet", "emi", "giftcard"];
const OUTCOMES: ReadonlyArray<NonNullable<PageMark["outcome"]>> = ["learned", "same", "empty", "signed_out", "failed"];
const KNOWN_MAX = 5000;

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const ms = (s: unknown): number | undefined => { const t = typeof s === "string" && s ? new Date(s).getTime() : NaN; return Number.isFinite(t) ? t : undefined; };
const rows = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

function itemsFrom(v: unknown, max: number): SavedItem[] {
  return rows(v).slice(0, max).flatMap((o) => {
    const name = text(o.name, 100);
    const price = typeof o.price === "number" && Number.isFinite(o.price) && o.price > 0 && o.price < 10_000_000 ? o.price : undefined;
    return name ? [{ name, ...(price ? { price } : {}) }] : [];
  });
}

function addressesFrom(v: unknown): SiteAddress[] {
  const out: SiteAddress[] = [];
  for (const o of rows(v).slice(0, ADDRESSES_MAX)) {
    const area = text(o.area, 60), city = text(o.city, 60), label = text(o.label, 24), pin = text(o.pin, 6);
    if (!area && !city) continue;
    out.push({
      ...(/^[\p{L} ]+$/u.test(label) ? { label } : {}), ...(area ? { area } : {}), ...(city ? { city } : {}),
      ...(/^\d{5,6}$/.test(pin) ? { pin } : {}), ...(o.default === true && !out.some((x) => x.default) ? { default: true as const } : {}),
    });
  }
  return out;
}

/** Kept facts, read back: only what is still the shape of one. */
export function factsFrom(v: unknown): SiteFacts {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const addresses = addressesFrom(o.addresses), saved = itemsFrom(o.saved, SAVED_MAX), cart = itemsFrom(o.cart, CART_MAX);
  const pays = WAYS.filter((w) => Array.isArray(o.pays) && o.pays.includes(w));
  const near = text(o.near, NEAR_MAX).replace(/[^\p{L}\p{N} ,-]/gu, "");
  return {
    ...(addresses.length ? { addresses } : {}), ...(pays.length ? { pays } : {}),
    ...(saved.length ? { saved } : {}), ...(cart.length ? { cart } : {}), ...(near ? { near } : {}),
  };
}

/** Kept marks, read back. */
export function marksFrom(v: unknown): Dossier["marks"] {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Dossier["marks"] = {};
  for (const page of DOSSIER_PAGES) {
    const m = (o[page] && typeof o[page] === "object" ? o[page] : {}) as Record<string, unknown>;
    const readAt = typeof m.readAt === "number" && Number.isFinite(m.readAt) && m.readAt > 0 ? m.readAt : undefined;
    const hash = text(m.hash, 64);
    const outcome = OUTCOMES.find((x) => x === m.outcome);
    if (readAt || hash || outcome) out[page] = { ...(readAt ? { readAt } : {}), ...(hash ? { hash } : {}), ...(outcome ? { outcome } : {}) };
  }
  return out;
}

export class DossierStore {
  private readonly knownRows = new Map<string, KnownSite>();
  private readonly dossiers = new Map<string, Dossier>();

  constructor(private readonly db: SupabaseClient | null = supabase()) {}

  private key = (ownerId: string, site: string) => `${ownerId}\u0000${site}`;

  /** What is known of every site. */
  async known(): Promise<KnownSite[]> {
    if (!this.db) return [...this.knownRows.values()].map((k) => ({ ...k }));
    const db = this.db;
    // `sign_in` came with 0155: until a database has it, the rest is still known.
    const all = await db.from("site_known").select("site, category, search_url, sign_in").limit(KNOWN_MAX) as { data: Array<Record<string, unknown>> | null; error: unknown };
    const data = all.error ? (await db.from("site_known").select("site, category, search_url").limit(KNOWN_MAX)).data as Array<Record<string, unknown>> | null : all.data;
    return (data ?? []).flatMap((r) => {
      const site = text((r as { site: unknown }).site, 253).toLowerCase();
      const category = isCategory(r.category) ? r.category : undefined;
      const searchUrl = cleanSearchUrl(site, r.search_url), signIn = cleanSignIn(site, r.sign_in);
      return site && (category || searchUrl || signIn) ? [{ site, ...(category ? { category } : {}), ...(searchUrl ? { searchUrl } : {}), ...(signIn ? { signIn } : {}) }] : [];
    });
  }

  async saveKnown(k: KnownSite): Promise<void> {
    if (!this.db) { this.knownRows.set(k.site, { ...k }); return; }
    const row = { site: k.site, category: k.category ?? null, search_url: k.searchUrl ?? null, updated_at: new Date().toISOString() };
    const { error } = await this.db.from("site_known").upsert({ ...row, ...(k.signIn ? { sign_in: k.signIn } : {}) }, { onConflict: "site" });
    if (error && k.signIn) await this.db.from("site_known").upsert(row, { onConflict: "site" });
  }

  /** Their dossier for a site: an empty one when nothing is kept. */
  async get(ownerId: string, site: string): Promise<Dossier> {
    if (!this.db) {
      const d = this.dossiers.get(this.key(ownerId, site));
      return d ? { site, facts: factsFrom(d.facts), marks: marksFrom(d.marks), ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}) } : { site, facts: {}, marks: {} };
    }
    const { data } = await this.db.from("site_dossiers").select("facts, marks, updated_at").eq("owner_id", ownerId).eq("site", site).maybeSingle();
    const updatedAt = ms(data?.updated_at);
    return { site, facts: factsFrom(data?.facts), marks: marksFrom(data?.marks), ...(updatedAt ? { updatedAt } : {}) };
  }

  async save(ownerId: string, site: string, d: Dossier): Promise<void> {
    const at = d.updatedAt ?? Date.now();
    if (!this.db) { this.dossiers.set(this.key(ownerId, site), { site, facts: factsFrom(d.facts), marks: marksFrom(d.marks), updatedAt: at }); return; }
    await this.db.from("site_dossiers").upsert({
      owner_id: ownerId, site, facts: factsFrom(d.facts), marks: marksFrom(d.marks), updated_at: new Date(at).toISOString(),
    }, { onConflict: "owner_id,site" });
  }

  async forget(ownerId: string, site: string): Promise<void> {
    if (!this.db) { this.dossiers.delete(this.key(ownerId, site)); return; }
    await this.db.from("site_dossiers").delete().eq("owner_id", ownerId).eq("site", site);
  }
}

let shared: DossierStore | null = null;
export const dossierStore = (): DossierStore => (shared ??= new DossierStore());
