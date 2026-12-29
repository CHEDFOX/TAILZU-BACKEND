/**
 * THE SEARCH ENGINE: A QUESTION IN, RANKED RESULTS OUT, THE CHEAPEST PLACES FIRST.
 *
 *   search(question, { ctx, depth, limit = 8, ask, fetchFn, now, ... })
 *     -> { plan, results (each with score and reasons), via, cached, notes? }
 *
 * The order of things is the point:
 *
 *   1. THE CACHE. The plan is normalised (intent, sorted queries, sources, site,
 *      freshness) and a search with the same plan, asked in the last 6 hours (24
 *      for a package lookup, half an hour for a question about the world), is answered from memory: `cached: true`, no source
 *      asked. A search made with a GitHub token is never WRITTEN to the cache,
 *      which everyone shares: a token can see private repositories.
 *   2. OUR OWN INDEX (index.ts), at most 5 chunks of documentation we already hold.
 *      Not for a question that is not about software (plan.ts isEveryday): it is an
 *      index of coding docs, and its chunks outranked the web's best page on "should
 *      I buy these pants".
 *   3. THE DIRECT SOURCES the plan names (sources/): registries, GitHub, Stack
 *      Overflow, MDN, Hacker News, Wikipedia, in parallel (Promise.allSettled), so
 *      one that is slow or down costs only itself.
 *   4. DISCOVERY, a general web search, only if what is in hand is thin: fewer than
 *      `limit` strong results (rank.ts STRONG_SCORE), or the question is a general
 *      one or a how-to, which the web at large answers best. The engines are tried
 *      in order, the next only when one fails, is blocked, or finds nothing:
 *      SearXNG (WEB_SEARXNG_URL, ours), then DuckDuckGo's HTML page (a free guest,
 *      low volume, one request every two seconds), then Brave (BRAVE_SEARCH_KEY);
 *      Brave before them all with WEB_SEARCH_PAID=first.
 *      `allowDiscovery` is asked before each query's turn, so a caller can hold a
 *      person to a daily number of them. A question about the world starts here at
 *      once, beside Wikipedia, not after it: the engines are what answers it.
 *
 * `unreached` says that the general web was wanted and no engine could be asked (all
 * blocked, busy, failing, or the day's number used up). What came back then is not
 * what the web holds, the caller says so, and it is not cached.
 *
 * Then the results of all of them are merged, deduped and ranked (rank.ts), and
 * the best `limit` returned.
 *
 * `depth` "quick" searches with the plan's first query only; "standard" with all
 * of them (up to three; two per source; two for discovery).
 *
 * WHAT IS NEVER DONE: no query is logged, with or without a person's id (there is
 * no person's id in here at all); a source that fails is a note ("npm:timeout"),
 * not an error; and a search that found nothing is not cached, because it may only
 * have been unlucky.
 */
import { getConfig } from "../../config.js";
import { WebError } from "../error.js";
import { DIRECT, DISCOVERY } from "./sources/index.js";
import { clip } from "./sources/util.js";
import { isEveryday, planByRules, planSearch } from "./plan.js";
import { rankResults, STRONG_SCORE, type Group } from "./rank.js";
import { prepareQuery, searchCacheKey, searchStore, searchTtlMs, tokenize, type IndexHit, type SearchStore } from "./index.js";
import {
  DISCOVERY_SOURCES, SearchSkip,
  type AskFn, type DiscoveryId, type FetchLike, type PlanCtx, type Ranked, type Result, type ResultSource, type SearchEnv, type SearchPlan, type Source, type SourceId, type SourceOpts,
} from "./types.js";

/** Most ranked results kept in the cache (the caller's `limit` cuts further). */
export const CACHE_RESULTS_MAX = 20;
/** Most index chunks a search takes. */
export const INDEX_HITS_MAX = 5;
/** Longest a search keeps trying discovery engines. */
const SEARCH_BUDGET_MS = 30_000;
/** For a caller with a clock of its own (Ask, Talk): the longest one engine is waited for while another could still be asked. */
const ENGINE_SHARE_MS = 4_000;
/** A coding search the web was not reached for is kept only this long: its direct sources are worth something, but it is not the whole answer. */
const UNREACHED_TTL_MS = 10 * 60_000;

export interface SearchOptions {
  ctx?: PlanCtx;
  depth?: "quick" | "standard";
  /** Results returned, 1 to 20. Default 8. */
  limit?: number;
  /** A model for the planner, called only when the rules are under 0.7 sure. */
  ask?: AskFn;
  fetchFn?: FetchLike;
  now?: () => number;
  /** A plan already made (research makes its own), in place of planning the question. */
  plan?: SearchPlan;
  /** The cache and the index. The shared store unless given; null for neither. */
  store?: SearchStore | null;
  /** Keys and addresses. WEB_SEARXNG_URL, BRAVE_SEARCH_KEY and STACKEXCHANGE_KEY from the config unless given. */
  env?: SearchEnv;
  /** Sources in place of the real ones. Tests only. */
  sources?: Partial<Record<ResultSource, Source>>;
  /** Asked before each query's turn at the discovery engines; false skips discovery. For a daily number per person. */
  allowDiscovery?: () => boolean;
  /** Waits. Tests only. */
  sleep?: (ms: number) => Promise<void>;
  /** Past it nothing more is waited for: what has come in is what there is. */
  signal?: AbortSignal;
  /** ENGINE_SHARE_MS, for tests. */
  engineShareMs?: number;
  /** Their country ("IN"), used only for a question about the world. */
  region?: string;
}

export interface SearchOutcome {
  plan: SearchPlan;
  results: Ranked[];
  /** Where the results came from, in the order they were asked: "cache", or "index", the direct sources, then the discovery engine. Only those that found something. */
  via: string[];
  cached: boolean;
  /** The general web was wanted, and no engine could be asked: these results are not what the web holds. */
  unreached?: true;
  /** What went wrong or was stood aside from, as "source:code" ("ddg:blocked", "npm:timeout", "discovery:daily_cap"). Never any query. */
  notes?: string[];
}

/** The keys the sources use, from the config. Empty without one. */
export function searchEnvFromConfig(): SearchEnv {
  try {
    const c = getConfig();
    return {
      ...(c.WEB_SEARXNG_URL ? { searxngUrl: c.WEB_SEARXNG_URL } : {}),
      ...(c.BRAVE_SEARCH_KEY ? { braveKey: c.BRAVE_SEARCH_KEY, ...(c.WEB_SEARCH_PAID === "first" ? { paidFirst: true } : {}) } : {}),
      ...(c.STACKEXCHANGE_KEY ? { stackKey: c.STACKEXCHANGE_KEY } : {}),
    };
  } catch {
    return {};
  }
}

/** The answer, or the code it is given up with once the caller's time is up. What was asked goes on by itself and is dropped (each request has its own limit). */
function until<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((resolve, reject) => {
    const late = () => reject(new WebError("timeout"));
    if (signal.aborted) { p.catch(() => { /* nobody waits for it */ }); late(); return; }
    signal.addEventListener("abort", late, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", late));
  });
}

/** A word without its ending, so "timings" meets "timing" and "searching" meets "search". */
const stem = (w: string): string => (w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, "") : w);

/** The question's meaningful words, stemmed. */
function questionStems(queries: string[]): string[] {
  return [...new Set(queries.flatMap((q) => prepareQuery(q).terms).filter((w) => w.length > 1).map(stem))];
}

/** Does the text share a meaningful word with the question? */
function sharesAWord(stems: string[], text: string): boolean {
  const words = new Set(tokenize(text).map(stem));
  return stems.some((s) => words.has(s));
}

const noteOf = (id: string, err: unknown): string =>
  `${id}:${err instanceof SearchSkip ? err.reason : err instanceof WebError ? err.code : "failed"}`;

const withSite = (q: string, site: string[] | undefined): string =>
  site?.length ? `${q} (${site.map((s) => `site:${s}`).join(" OR ")})` : q;

function indexResult(h: IndexHit): Result {
  return {
    title: h.heading ? `${h.title} — ${h.heading}` : h.title,
    url: h.url, snippet: clip(h.body, 400), source: "index",
    meta: { kind: "doc", heading: h.heading, chunk: h.chunkNo, fetchedAt: h.fetchedAt, indexScore: h.score },
  };
}

export async function search(question: string, opts: SearchOptions = {}): Promise<SearchOutcome> {
  const limit = Math.min(Math.max(Math.floor(Number(opts.limit ?? 8)) || 8, 1), 20);
  const depth = opts.depth ?? "standard";
  const now = opts.now ?? Date.now;
  const started = now();
  const env = opts.env ?? searchEnvFromConfig();
  const store = opts.store === undefined ? searchStore() : opts.store;
  const notes: string[] = [];
  let unreached = false;
  const done = (plan: SearchPlan, results: Ranked[], via: string[], cached: boolean): SearchOutcome =>
    ({ plan, results, via, cached, ...(unreached ? { unreached: true as const } : {}), ...(notes.length ? { notes } : {}) });

  if (!String(question ?? "").trim() && !opts.plan) return done(planByRules(""), [], [], false);
  const plan = opts.plan ?? await planSearch(question, opts.ctx, { ask: opts.ask, signal: opts.signal });
  const queries = depth === "quick" ? plan.queries.slice(0, 1) : plan.queries;

  // 1. the cache
  const everyday = isEveryday(plan);
  const region = everyday && opts.region && /^[A-Z]{2}$/.test(opts.region) ? opts.region : undefined;
  const key = searchCacheKey(plan, queries, region);
  if (store) {
    try {
      const hit = await store.getCache(key, now());
      if (hit && hit.results.length) return done(plan, hit.results.slice(0, limit), ["cache"], true);
    } catch {
      notes.push("cache:unreadable");
    }
  }

  const sopts: SourceOpts = {
    ...(opts.fetchFn ? { fetchFn: opts.fetchFn } : {}), limit: 10, now, intent: plan.intent, freshness: plan.freshness, env, ...(region ? { region } : {}),
    ...(opts.sleep ? { sleep: opts.sleep } : {}),
  };
  const pick = (id: ResultSource): Source | undefined =>
    opts.sources?.[id] ?? (id in DIRECT ? DIRECT[id as SourceId] : id in DISCOVERY ? DISCOVERY[id as DiscoveryId] : undefined);
  const groups: Group[] = [];

  // Discovery (4), as something to start: at once for a question about the world, after the direct sources for the rest.
  const discover = async (): Promise<Group[]> => {
    const out: Group[] = [];
    let reached = false;
    const order = env.braveKey && env.paidFirst ? ["brave" as const, ...DISCOVERY_SOURCES.filter((id) => id !== "brave")] : DISCOVERY_SOURCES;
    const engines = order.filter((id) => (id === "searxng" ? Boolean(env.searxngUrl) : id === "brave" ? Boolean(env.braveKey) : true));
    const dqs = (depth === "quick" ? queries.slice(0, 1) : queries.slice(0, 2)).map((q, i) => (i === 0 ? withSite(q, plan.site) : q));
    for (const q of dqs) {
      if (now() - started > SEARCH_BUDGET_MS || opts.signal?.aborted) { notes.push("discovery:out_of_time"); break; }
      if (opts.allowDiscovery && !opts.allowDiscovery()) { notes.push("discovery:daily_cap"); break; }
      for (const [i, id] of engines.entries()) {
        // The caller has gone: nothing more is started, least of all the one that is paid for.
        if (opts.signal?.aborted) break;
        const engine = pick(id);
        if (!engine) continue;
        const share = opts.signal && i < engines.length - 1 ? AbortSignal.any([opts.signal, AbortSignal.timeout(opts.engineShareMs ?? ENGINE_SHARE_MS)]) : opts.signal;
        try {
          const res = await until(engine.search(q, sopts), share);
          reached = true;
          if (res.length) { out.push({ source: id, results: res }); break; }
          notes.push(`${id}:empty`);
        } catch (err) {
          notes.push(noteOf(id, err));
        }
      }
    }
    unreached = !reached;
    return out;
  };
  const early = everyday ? discover() : null;

  // 2. our own index
  if (store && !everyday) {
    const asks = depth === "quick" ? queries.slice(0, 1) : queries.slice(0, 2);
    const found = await Promise.allSettled(asks.map((q) => store.searchIndex(q, INDEX_HITS_MAX)));
    const best = new Map<string, IndexHit>();
    for (const f of found) {
      if (f.status === "rejected") { notes.push("index:failed"); continue; }
      for (const h of f.value) {
        const k = `${h.url}#${h.chunkNo}`;
        if (!best.has(k) || best.get(k)!.score < h.score) best.set(k, h);
      }
    }
    const hits = [...best.values()].sort((a, b) => b.score - a.score).slice(0, INDEX_HITS_MAX);
    if (hits.length) groups.push({ source: "index", results: hits.map(indexResult) });
  }

  // 3. the direct sources, all at once
  const perSource = depth === "quick" ? 1 : 2;
  const tasks: Array<{ id: SourceId; q: string }> = [];
  for (const id of plan.sources) {
    if (!pick(id)) continue;
    for (const q of queries.slice(0, id === "github" ? 1 : perSource)) tasks.push({ id, q });
  }
  const settled = await Promise.allSettled(tasks.map((t) => until(pick(t.id)!.search(t.q, sopts), opts.signal)));
  const byId = new Map<SourceId, Result[]>();
  settled.forEach((s, i) => {
    const id = tasks[i]!.id;
    if (s.status === "rejected") { notes.push(noteOf(id, s.reason)); return; }
    if (s.value.length) byId.set(id, [...(byId.get(id) ?? []), ...s.value]);
  });
  // A direct source searches its own pages and answers even when none is about the question ("Delhi metro timings" on Stack Overflow):
  // what shares no word with the question is dropped. Not for an error or a package, which are found by their exact text or name, nor
  // from a registry, whose packages are named for what they do ("dayjs" for dates).
  const want = plan.intent === "error_fix" || plan.intent === "package_lookup" ? [] : questionStems(queries);
  for (const id of plan.sources) {
    if (!byId.has(id)) continue;
    const check = want.length && id !== "npm" && id !== "pypi" && id !== "crates";
    const kept = check ? byId.get(id)!.filter((r) => sharesAWord(want, `${r.title} ${r.snippet ?? ""}`)) : byId.get(id)!;
    if (kept.length < byId.get(id)!.length) notes.push(`${id}:off_topic`);
    if (kept.length) groups.push({ source: id, results: kept });
  }

  // 4. discovery, if what we have is thin
  const first = rankResults(plan, groups, now(), CACHE_RESULTS_MAX);
  const strong = first.filter((r) => r.score >= STRONG_SCORE).length;
  if (early) groups.push(...await early);
  else if (plan.intent === "general" || plan.intent === "how_to" || strong < limit) groups.push(...await discover());

  const ranked = rankResults(plan, groups, now(), CACHE_RESULTS_MAX);
  const via = [...new Set(groups.filter((g) => g.results.length).map((g) => g.source))];

  // A search made with a token may have seen private repositories: it goes to nobody else.
  const withToken = Boolean(env.githubToken) && plan.sources.includes("github");
  // Nor is one the web was not reached for kept, or one cut short by its caller's clock: it would stand in for the whole for as long as it is served.
  if (store && ranked.length && !withToken && !opts.signal?.aborted && !(everyday && unreached)) {
    try {
      await store.putCache(key, { plan, results: ranked, expiresAt: now() + (unreached ? Math.min(UNREACHED_TTL_MS, searchTtlMs(plan)) : searchTtlMs(plan)) });
    } catch {
      notes.push("cache:unwritable");
    }
  }
  return done(plan, ranked.slice(0, limit), via, false);
}
