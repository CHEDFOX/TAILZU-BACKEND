/**
 * RESEARCHING AN ORDER BEFORE RECOMMENDING IT (docs/site-research.md).
 *
 *   start(userId, ask, words, tz)   a run for "order a phone charger": picks the site, builds the brief; null when this is
 *                                   not a thing to research (their usual, nothing named) or no signed-in site can search it
 *   get(userId, id)                 what a screen is told; in "reading" it holds the address the phone should open
 *   pageRead(userId, id, page)      the search page, read on the phone: the results copied out of it, held to it
 *   review(userId, id)              three shortlisted by rules, reviews read on the open web, one ranking for this person
 *   answer(userId, id, said)        the reply to "which area?", for a food order that knew no area
 *   forget(userId, site)            their runs for that site, gone
 *
 * THE STEPS, AND WHO TAKES EACH.
 *   reading     the phone opens the site's search for their words, unseen, and posts what it read (pageRead)
 *   reviewing   the server shortlists and reads reviews (review), at most REVIEW_MS, and always finishes
 *   done        `options`, the first one the best, each with its reason, a buyer's quoted words and a drawback worth knowing
 * A run that is still reading or reviewing five minutes after it began is failed the next time anything looks at it: a phone
 * that went away never leaves a card waiting for ever.
 *
 * IT ALWAYS ENDS WITH AN ANSWER. The web being down, a search finding nothing, a model that is out of budget: each ends in
 * the same three options ranked by rules, with a line made only of facts in hand (rank.ts). What cannot happen is a quote
 * nobody wrote: those are checked on the pages (reviews.ts) and dropped when they fail.
 *
 * Every id is checked to be this person's, and another person's reads as not found. Nothing here presses or types: the
 * phone only reads, and the order itself starts with a tap on a card (screens/sites/order.ts).
 */
import { randomUUID } from "node:crypto";
import { catalogFor } from "../catalog.js";
import { mayUseCloudBrowser, siteAllowed } from "../gate.js";
import { looksSignedOut } from "../read.js";
import { SiteError } from "../service.js";
import type { VisitedPage } from "../../web/browser/types.js";
import { noPlaceIn, type OrderAsk } from "../history/ask.js";
import { kindOf } from "../history/kinds.js";
import { startFor, type SiteHistory } from "../history/plan.js";
import type { Taste } from "../history/taste/profile.js";
import type { OrderOption } from "../history/types.js";
import { briefFor } from "./brief.js";
import { readCandidates, type CandidatesDeps } from "./candidates.js";
import { shortlist, ruleWhy } from "./rank.js";
import { judge, type Ranked, type ReviewsDeps } from "./reviews.js";
import { researchStore, type ResearchStore } from "./store.js";
import type { Research, ResearchView } from "./types.js";

/** The whole of a review, from shortlist to ranking. Past it, the run finishes by rules with what it has. */
export const REVIEW_MS = 25_000;
/** A run still reading or reviewing this long after it began has been abandoned. */
export const STALE_MS = 5 * 60_000;

export interface ResearchDeps {
  store?: ResearchStore;
  now?: () => number;
  /** SiteHistories.histories. */
  histories(userId: string): Promise<SiteHistory[]>;
  /** The history store's insight for that site. */
  taste(userId: string, site: string): Promise<Taste | undefined>;
  logins(userId: string): Promise<Array<{ site: string; onPhone?: boolean; needsSignIn?: boolean }>>;
  /** SiteDossiers.near. */
  near(userId: string, site: string): Promise<string | undefined>;
  saveNear(userId: string, site: string, near: string): Promise<void>;
  candidates?: CandidatesDeps;
  reviews?: ReviewsDeps;
  /** The site's search address with "{q}" in it. The catalog's when not given. */
  searchUrl?: (site: string) => string | undefined;
  /** Instead of REVIEW_MS: a test that must not wait twenty-five seconds. */
  reviewMs?: number;
}

const onSite = (url: string, site: string): boolean => {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === site || h.endsWith(`.${site}`);
  } catch { return false; }
};

export class SiteResearch {
  private readonly store: ResearchStore;
  private readonly now: () => number;
  private readonly searchUrl: (site: string) => string | undefined;
  /** Runs in flight, by id: a second call while one is running waits for the same one. */
  private readonly reviewing = new Map<string, Promise<ResearchView>>();
  private readonly reading = new Map<string, Promise<ResearchView>>();

  constructor(private readonly d: ResearchDeps) {
    this.store = d.store ?? researchStore();
    this.now = d.now ?? Date.now;
    this.searchUrl = d.searchUrl ?? ((site) => catalogFor(site)?.search);
  }

  private on(userId: string): void {
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
  }

  /** Their run, or null: another person's, a site no longer allowed, and one that does not exist read the same. */
  private async mine(userId: string, id: string): Promise<Research | null> {
    const r = await this.store.get(id);
    if (!r || r.ownerId !== userId || !siteAllowed(r.site)) return null;
    if ((r.state === "reading" || r.state === "reviewing") && this.now() - r.at >= STALE_MS) {
      r.state = "failed";
      await this.store.save(r);
    }
    return r;
  }

  private async must(userId: string, id: string): Promise<Research> {
    this.on(userId);
    const r = await this.mine(userId, id);
    if (!r) throw new SiteError("not_found", "I can't find that.", 404);
    return r;
  }

  private view(r: Research): ResearchView {
    const search = r.state === "reading" ? this.searchUrl(r.site) : undefined;
    return {
      id: r.id, site: r.site, state: r.state, want: r.brief.want, options: r.options ?? [],
      ...(r.need ? { need: r.need } : {}), ...(r.looked ? { looked: r.looked } : {}),
      ...(search ? { reader: { site: r.site, url: search.replace("{q}", () => encodeURIComponent(r.brief.want)) } } : {}),
    };
  }

  /** Where this ask is looked for: the site they named if they are signed in there, else the one they order from most. */
  private async siteFor(userId: string, ask: OrderAsk, histories: readonly SiteHistory[]): Promise<string | undefined> {
    const signed = (await this.d.logins(userId)).filter((l) => !l.needsSignIn && siteAllowed(l.site) && !!this.searchUrl(l.site));
    if (ask.site) return signed.find((l) => l.site === ask.site)?.site;
    const kinds = signed.filter((l) => (ask.kind ? kindOf(l.site).kind === ask.kind : ["food", "shopping"].includes(kindOf(l.site).kind)));
    const went = (site: string): number => histories.find((h) => h.site === site)?.orders.filter((o) => !o.cancelled).length ?? 0;
    return [...kinds].sort((a, b) => went(b.site) - went(a.site))[0]?.site;
  }

  async start(userId: string, ask: OrderAsk, words: string, tz: number): Promise<Research | null> {
    if (!mayUseCloudBrowser(userId) || ask.usual || ask.last) return null;
    const histories = await this.d.histories(userId).catch(() => [] as SiteHistory[]);
    const site = await this.siteFor(userId, ask, histories);
    if (!site) return null;
    const [taste, near] = await Promise.all([
      this.d.taste(userId, site).catch(() => undefined), this.d.near(userId, site).catch(() => undefined),
    ]);
    const brief = briefFor({
      site, ask, words, orders: histories.find((h) => h.site === site)?.orders ?? [],
      ...(taste ? { taste } : {}), ...(near ? { near } : {}),
    });
    if (!brief.want) return null;
    const asking = brief.kind === "food" && !near;
    const r: Research = {
      id: randomUUID(), ownerId: userId, site, words: words.slice(0, 300), tz, state: asking ? "asking" : "reading",
      ...(asking ? { need: "location" as const } : {}), brief, at: this.now(),
    };
    await this.store.save(r);
    return r;
  }

  async get(userId: string, id: string): Promise<ResearchView | null> {
    this.on(userId);
    const r = await this.mine(userId, id);
    return r ? this.view(r) : null;
  }

  pageRead(userId: string, id: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">): Promise<ResearchView> {
    const had = this.reading.get(id);
    if (had) return had;
    const run = this.read(userId, id, page).finally(() => this.reading.delete(id));
    this.reading.set(id, run);
    return run;
  }

  private async read(userId: string, id: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">): Promise<ResearchView> {
    const r = await this.must(userId, id);
    if (r.state !== "reading") return this.view(r);
    if (!onSite(page.finalUrl, r.site)) throw new SiteError("wrong_site", "That is not the page I asked for.", 400);
    const candidates = looksSignedOut(page as VisitedPage)
      ? []
      : await readCandidates(userId, r.brief, { text: page.text }, this.d.candidates);
    if (candidates.length) { r.candidates = candidates; r.state = "reviewing"; } else { r.state = "failed"; r.doneAt = this.now(); }
    await this.store.save(r);
    return this.view(r);
  }

  review(userId: string, id: string): Promise<ResearchView> {
    const had = this.reviewing.get(id);
    if (had) return had;
    const run = this.finish(userId, id).finally(() => this.reviewing.delete(id));
    this.reviewing.set(id, run);
    return run;
  }

  private async finish(userId: string, id: string): Promise<ResearchView> {
    const r = await this.must(userId, id);
    if (r.state !== "reviewing") return this.view(r);
    const found = r.candidates ?? [];
    const picks = shortlist(r.brief, found, 3);
    const siteName = catalogFor(r.site)?.name ?? r.site;
    const rules = (): { ranked: Ranked[]; pagesRead: number } =>
      ({ ranked: picks.map((c) => ({ c, why: ruleWhy(r.brief, c, siteName) })), pagesRead: 0 });
    let result = rules();
    const reviews = this.d.reviews;
    if (reviews && picks.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), this.d.reviewMs ?? REVIEW_MS); });
        const got = await Promise.race([judge(userId, r.brief, picks, reviews), late]);
        if (got) result = got;
      } catch { /* a failed review is a ranking by rules */ } finally { clearTimeout(timer); }
    }
    const looked = `Compared ${found.length} on ${siteName}${result.pagesRead ? ` · read ${result.pagesRead} review${result.pagesRead === 1 ? "" : "s"}` : ""}`;
    r.options = result.ranked.map((x, i) => this.optionOf(r, x, i === 0, looked, siteName));
    r.looked = looked;
    r.state = "done";
    r.doneAt = this.now();
    await this.store.save(r);
    return this.view(r);
  }

  private optionOf(r: Research, x: Ranked, best: boolean, looked: string, siteName: string): OrderOption {
    const c = x.c;
    const food = r.brief.kind === "food";
    const place = (food ? (c.by ?? c.name) : (c.by ?? catalogFor(r.site)?.name ?? r.site)).slice(0, 80) || siteName;
    const items = [{ name: c.name.slice(0, 80), qty: 1 }];
    return {
      site: r.site, place, items, why: x.why, url: c.url ?? startFor(r.site, place, items), looked,
      ...(c.price ? { total: c.price, price: c.price } : {}),
      ...(c.rating ? { rating: c.rating } : {}), ...(c.ratings ? { ratings: c.ratings } : {}),
      ...(x.said && x.host ? { said: x.said, host: x.host } : {}),
      ...(x.caveat ? { caveat: x.caveat } : {}), ...(c.closed ? { closed: c.closed } : {}),
      ...(c.image ? { image: c.image } : {}),
      ...(best ? { best: true as const } : {}),
    };
  }

  async answer(userId: string, id: string, said: string): Promise<ResearchView | null> {
    const r = await this.must(userId, id);
    if (r.state !== "asking" || r.need !== "location") return null;
    const near = said.replace(/[^\p{L}\p{N} ,-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
    if ((near.match(/\p{L}/gu) ?? []).length < 3) return null;
    // "Anything veg", "you choose", "leave it", "cancel" name no area; kept as theirs, one would be where every later order goes.
    if (noPlaceIn(near)) return null;
    await this.d.saveNear(userId, r.site, near);
    r.brief = { ...r.brief, near };
    r.state = "reading";
    delete r.need;
    await this.store.save(r);
    return this.view(r);
  }

  async forget(userId: string, site: string): Promise<void> {
    this.on(userId);
    await this.store.forget(userId, site);
  }
}
