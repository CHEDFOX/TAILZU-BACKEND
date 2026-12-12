/**
 * WHEN A SITE CHANGES ITS PAGES, AND KEEPING UP (docs/sites.md "When a site changes").
 *
 *   shapeOf(page)                       a page's shape: its controls' words, each hashed, and its path's pattern; never its content
 *   ChangeWatch.note(read)              one read of one page of a site, as it went; says whether the page has moved for that person
 *   ChangeWatch.paused(site, page)      a page found broken for everybody is not read again until it is probed
 *   ChangeWatch.watches()               every site page and how it stands (steady, changed, broken), for operators
 *
 * Sites redesign. A link to "Your addresses" moves, an orders page gets a new layout, a menu becomes a drawer. X0 reads those
 * pages for people (the dossier, their orders), so it has to know when one changed and keep up rather than quietly reading
 * nothing for months. Every read already comes back to the server with the page's address, title and controls, so this
 * needs nothing new from the phone.
 *
 * THREE THINGS SAY A PAGE CHANGED, pooled across everybody who reads that site:
 *   drift    the page's controls no longer look like the site's usual ones (less than half of them are there)
 *   moved    the address kept for that page now lands on the front page, or on a "not found"
 *   failed   the reader got nothing usable off a page it used to read
 *
 * WHAT IS DONE ABOUT IT:
 *   - moved, for one person: that page's address is taken off their map at once and their home page is read again soon,
 *     so the site's own link to the page's new address is found (sites/map.ts). Nothing waits on anybody else.
 *   - changed (three reads that drift or moved, from two people, or from the only person who reads it): logged. The reader
 *     reads words with a model, not fixed rules, so a new layout is usually read as well as the old: once two reads of the
 *     new shape agree and still yield, the new shape becomes the usual one ("kept up") and the page is steady again.
 *   - broken (changed, and three of the last five reads got nothing): logged as a warning, and that page of that site is
 *     not read for anybody for PROBE_MS, so nobody's model budget is spent on a page that yields nothing. Then one read
 *     probes it; a read that yields makes it steady again. What was read before is kept and still shown meanwhile.
 *
 * NOTHING HERE IS ABOUT A PERSON. A shape is a set of eight-letter hashes of short control labels ("track order", "add
 * address"), never a page's words, items, prices or names; who read a page is a hash of their id, kept only to count
 * distinct readers. It is kept once per site and page, like site_known, and used for everybody.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import type { VisitedPage } from "../web/browser/types.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const WATCHED_PAGES = ["home", "addresses", "payments", "saved", "cart", "orders"] as const;
export type WatchedPage = (typeof WATCHED_PAGES)[number];
export type PageHealth = "steady" | "changed" | "broken";

/** The fewest landmarks a page needs before its shape says anything: a sign-in drawer or an error page says too little. */
export const SHAPE_MIN = 8;
export const SHAPE_MAX = 160;
/** A read drifts when less than this share of the usual landmarks is on it. */
export const DRIFT_BELOW = 0.5;
/** Reads remembered per site page, and for how long. */
export const WINDOW = 12;
export const WINDOW_MS = 14 * DAY;
/** Reads that drift or moved before a page is called changed. */
export const CHANGED_AT = 3;
/** Reads that got nothing, of the last five once changed, before a page is called broken. */
export const BROKEN_AT = 3;
/** How long a broken page rests before one read probes it. */
export const PROBE_MS = 12 * HOUR;
/** How old the usual shape may grow before a steady read is let to refresh it. */
export const REBASE_MS = 30 * DAY;

/** The controls whose words are a page's furniture. Plain words and pictures are content. */
const ROLES = new Set(["button", "link", "field", "tab", "menuitem", "combo", "check", "radio"]);
const GONE = /\b(?:404|not found|page (?:does not|doesn't|cannot be|can't be) (?:exist|found)|no longer (?:exists|available)|something went wrong)\b/i;

const h8 = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 8);

/** A control's words as a landmark: lower case, numbers as "#", at most four words and 30 letters. Anything longer is content. */
export function landmark(label: string | undefined): string | undefined {
  const s = String(label ?? "").toLowerCase().replace(/\d+/g, "#").replace(/[^\p{L}#& ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (s.length < 2 || s.length > 30 || s.split(" ").length > 4 || !/\p{L}/u.test(s)) return undefined;
  return s;
}

/** An address's path as a pattern: ids and long names as ":", so /orders/4071 and /orders/5512 are one page. "" for no address. */
export function pathPattern(url: string | undefined): string {
  let p: string;
  try { p = new URL(String(url ?? "")).pathname.toLowerCase(); } catch { return ""; }
  p = p.replace(/\/+$/, "");
  if (!p) return "/";
  return p.split("/").map((seg) => ((/\d/.test(seg) && seg.length > 3) || seg.length > 24 ? ":" : seg)).join("/");
}

/** THE PAGE'S SHAPE: the hashes of its controls' words and of its path's pattern, sorted. Never what is on it. */
export function shapeOf(page: Pick<VisitedPage, "finalUrl" | "elements">): string[] {
  const out = new Set<string>([h8(`path ${pathPattern(page.finalUrl)}`)]);
  for (const e of page.elements ?? []) {
    if (out.size >= SHAPE_MAX) break;
    if (!ROLES.has(e.role)) continue;
    const l = landmark(e.label);
    if (l) out.add(h8(l));
  }
  return [...out].sort();
}

const both = (a: readonly string[], b: readonly string[]): string[] => { const s = new Set(b); return a.filter((x) => s.has(x)); };
/** How much of the usual shape a read still has, 0 to 1. */
export const coverage = (usual: readonly string[], shape: readonly string[]): number => (usual.length ? both(usual, shape).length / usual.length : 1);

/** Whether a read of a kept address ended somewhere else: the front page, or a page that says it is not there. */
export function landedElsewhere(asked: string | undefined, read: Pick<VisitedPage, "finalUrl" | "title">): boolean {
  const want = pathPattern(asked);
  if (!want || want === "/") return false;
  const got = pathPattern(read.finalUrl);
  return got === "/" || (got !== want && GONE.test(read.title ?? ""));
}

export interface PageRead { at: number; who: string; drift?: true; moved?: true; failed?: true; ok?: true }

/** One page of one site, as it stands. Kept in site_changes. */
export interface PageWatch {
  site: string;
  page: WatchedPage;
  state: PageHealth;
  /** When it last changed state. */
  since?: number;
  /** The usual shape: what two reads agreed on, so one person's items fall away and the site's furniture stays. */
  usual?: string[];
  usualAt?: number;
  /** A shape waiting for a second read to agree with it: the first of the usual one, or of the new one after a change. */
  seed?: string[];
  reads: PageRead[];
}

/** One read, as a service saw it. `outcome` is the service's own: learned, same, empty, failed, signed_out, early. */
export interface ReadNote {
  userId: string;
  site: string;
  page: WatchedPage;
  /** The address the read was sent to (the map's, or the orders page kept), when there was one. */
  asked?: string;
  read: Pick<VisitedPage, "finalUrl" | "title" | "elements">;
  outcome: string;
}

export interface ChangeVerdict {
  /** The address kept for this page no longer leads to it, for this person: take it off their map. */
  moved: boolean;
  state: PageHealth;
}

/** Where watches are kept: Supabase with the service key, else memory (a restart forgets, as the other stores here). */
export class ChangeStore {
  private readonly rows = new Map<string, PageWatch>();
  constructor(private readonly db: SupabaseClient | null = supabase()) {}

  async all(): Promise<PageWatch[]> {
    if (!this.db) return [...this.rows.values()].map((w) => structuredClone(w));
    const { data } = await this.db.from("site_changes").select("site, page, state, since, usual, usual_at, seed, reads").limit(20_000);
    return (data ?? []).flatMap((r) => { const w = watchFrom(r); return w ? [w] : []; });
  }

  async save(w: PageWatch): Promise<void> {
    if (!this.db) { this.rows.set(`${w.site} ${w.page}`, structuredClone(w)); return; }
    await this.db.from("site_changes").upsert({
      site: w.site, page: w.page, state: w.state,
      since: w.since ? new Date(w.since).toISOString() : null,
      usual: w.usual ?? null, usual_at: w.usualAt ? new Date(w.usualAt).toISOString() : null,
      seed: w.seed ?? null, reads: w.reads, updated_at: new Date().toISOString(),
    });
  }
}

const hashes = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[0-9a-f]{8}$/.test(x)).slice(0, SHAPE_MAX) : undefined);
const ms = (v: unknown): number | undefined => { const t = typeof v === "string" ? Date.parse(v) : typeof v === "number" ? v : NaN; return Number.isFinite(t) ? t : undefined; };

/** A kept row, read back: only what is still the shape of one. */
export function watchFrom(r: unknown): PageWatch | null {
  const o = (r ?? {}) as Record<string, unknown>;
  const page = WATCHED_PAGES.find((p) => p === o.page);
  const site = typeof o.site === "string" ? o.site.trim().toLowerCase().slice(0, 253) : "";
  if (!page || !site) return null;
  const state: PageHealth = o.state === "changed" || o.state === "broken" ? o.state : "steady";
  const reads = (Array.isArray(o.reads) ? o.reads : []).flatMap((x): PageRead[] => {
    const e = (x ?? {}) as Record<string, unknown>;
    const at = ms(e.at);
    if (!at || typeof e.who !== "string") return [];
    return [{ at, who: e.who.slice(0, 8), ...(e.drift ? { drift: true } : {}), ...(e.moved ? { moved: true } : {}), ...(e.failed ? { failed: true } : {}), ...(e.ok ? { ok: true } : {}) } as PageRead];
  }).slice(-WINDOW);
  const usual = hashes(o.usual), seed = hashes(o.seed), since = ms(o.since), usualAt = ms(o.usual_at ?? o.usualAt);
  return { site, page, state, reads, ...(since ? { since } : {}), ...(usual?.length ? { usual } : {}), ...(usualAt ? { usualAt } : {}), ...(seed?.length ? { seed } : {}) };
}

export type ChangeLog = (level: "info" | "warn", fields: Record<string, unknown>, msg: string) => void;

export interface ChangeDeps {
  store?: ChangeStore;
  now?: () => number;
  /** Where a change is said, for whoever runs the server. Absent: a warning is printed, and the rest is quiet. */
  log?: ChangeLog;
}

/**
 * THE WATCH OVER EVERY SITE'S PAGES. One per server, shared by the dossier and the orders reader (server.ts), loaded at start.
 * Reads are from memory; each noted read is written through.
 */
export class ChangeWatch {
  private readonly store: ChangeStore;
  private readonly now: () => number;
  private readonly log: ChangeLog;
  private readonly by = new Map<string, PageWatch>();

  constructor(d: ChangeDeps = {}) {
    this.store = d.store ?? new ChangeStore(null);
    this.now = d.now ?? Date.now;
    this.log = d.log ?? ((level, fields, msg) => { if (level === "warn") console.warn(`[sites] ${msg}`, fields); });
  }

  /** What was kept, into memory. Never throws: a server with no table yet starts watching from nothing. */
  async load(): Promise<void> {
    try { for (const w of await this.store.all()) this.by.set(`${w.site} ${w.page}`, w); } catch { /* starts empty */ }
  }

  watch(site: string, page: WatchedPage): PageWatch | undefined {
    const w = this.by.get(`${site} ${page}`);
    return w ? structuredClone(w) : undefined;
  }

  /** Every page that is not steady, the latest first: what an operator looks at. */
  watches(): PageWatch[] {
    return [...this.by.values()].filter((w) => w.state !== "steady").sort((a, b) => (b.since ?? 0) - (a.since ?? 0)).map((w) => structuredClone(w));
  }

  /** A page found broken is left alone for everybody until PROBE_MS has passed; then one read may probe it. */
  paused(site: string, page: WatchedPage): boolean {
    const w = this.by.get(`${site} ${page}`);
    return !!w && w.state === "broken" && this.now() - (w.since ?? 0) < PROBE_MS;
  }

  async note(n: ReadNote): Promise<ChangeVerdict> {
    const key = `${n.site} ${n.page}`;
    const w: PageWatch = this.by.get(key) ?? { site: n.site, page: n.page, state: "steady", reads: [] };
    // A sign-in, or a read asked too early, says nothing about the page.
    if (n.outcome === "signed_out" || n.outcome === "early") return { moved: false, state: w.state };
    const now = this.now();
    const shape = shapeOf(n.read);
    const enough = shape.length > SHAPE_MIN;
    const moved = landedElsewhere(n.asked, n.read);
    const failed = n.outcome === "failed";
    const ok = !failed && !moved;
    const drift = enough && (w.usual?.length ?? 0) >= SHAPE_MIN && coverage(w.usual!, shape) < DRIFT_BELOW;
    w.reads = [...w.reads, { at: now, who: h8(n.userId), ...(drift ? { drift: true } : {}), ...(moved ? { moved: true } : {}), ...(failed ? { failed: true } : {}), ...(ok ? { ok: true } : {}) } as PageRead]
      .filter((r) => now - r.at < WINDOW_MS).slice(-WINDOW);

    const was = w.state;
    if (w.state === "steady") {
      // The usual shape: what two good reads agree on. Refreshed now and then from good reads that do not drift.
      if (ok && enough && !drift) this.agree(w, shape, now, !w.usual?.length || now - (w.usualAt ?? 0) > REBASE_MS);
      const votes = w.reads.filter((r) => r.drift || r.moved);
      const readers = new Set(w.reads.map((r) => r.who)).size;
      if (votes.length >= CHANGED_AT && (new Set(votes.map((r) => r.who)).size >= 2 || readers === 1)) {
        w.state = "changed"; w.since = now; delete w.seed;
      }
    } else {
      const after = w.reads.filter((r) => r.at >= (w.since ?? 0));
      const last5 = after.slice(-5);
      if (ok && enough && drift && this.agree(w, shape, now, true)) {
        // Two reads of the new layout agree and still yield: that is the site now, and the reader kept up with it.
        this.settle(w, now, "kept up with it");
      } else if (ok && w.state === "broken") {
        // The probe yielded: it reads again, whatever its shape.
        this.settle(w, now, "reads again");
        if (enough) { w.usual = shape; w.usualAt = now; }
      } else if (w.state === "changed" && after.length >= 3 && after.slice(-3).every((r) => r.ok && !r.drift)) {
        // Three good reads in the usual shape: a passing thing (a sale banner, an outage page), not a redesign.
        this.settle(w, now, "was a passing change");
      } else if (last5.filter((r) => r.failed || r.moved).length >= BROKEN_AT || (w.state === "broken" && !ok)) {
        w.state = "broken"; w.since = now;
      }
    }
    if (w.state !== was) {
      const fields = { site: w.site, page: w.page, state: w.state, reads: w.reads.length };
      if (w.state === "changed") this.log("info", fields, `${w.site}: its ${w.page} page changed`);
      if (w.state === "broken") this.log("warn", fields, `${w.site}: its ${w.page} page changed and reads nothing; resting it for ${PROBE_MS / HOUR}h before one read probes it`);
    }
    this.by.set(key, w);
    await this.store.save(w).catch(() => undefined);
    return { moved, state: w.state };
  }

  /** A shape agreeing with the seed becomes the usual one (true); otherwise it is the seed, waiting for the next read. */
  private agree(w: PageWatch, shape: string[], now: number, take: boolean): boolean {
    if (!take) return false;
    const met = w.seed ? both(w.seed, shape) : [];
    if (met.length >= SHAPE_MIN) { w.usual = met; w.usualAt = now; delete w.seed; return true; }
    w.seed = shape;
    return false;
  }

  private settle(w: PageWatch, now: number, how: string): void {
    w.state = "steady"; w.since = now; w.reads = []; delete w.seed;
    this.log("info", { site: w.site, page: w.page }, `${w.site}: its ${w.page} page ${how}`);
  }
}
