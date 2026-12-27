/**
 * ASK LOOKS SOMETHING UP: the planner's SEARCH line (run.ts), run on the server in the middle of a step.
 *
 * A quick search with the search engine everyone shares (web/search/engine.ts: the cache, our index, the direct sources, then a
 * general web search only when that is thin), and the best few results as short lines: title, address, date, snippet. Then THE PAGES
 * BEHIND THE BEST OF THEM ARE READ (web/reader.ts), side by side and for a few seconds at most, and the parts of each that are about
 * what was asked go with its line: a result's two sentences say that there are reviews, and the page says what they complain of. The
 * planner is asked again with it all, and answers, or acts on it (OPEN a page, a shortcut it learned). Each general web search counts
 * against the person's day (WEB_SEARCH_DAILY, the code bot's counter); used up, the free sources still answer.
 *
 * A search that could not be made (the engine turned us away, or did not answer) is said to be that, never "found nothing": an answer
 * built on "there are no reviews" was built on a refusal.
 *
 * Everything that came from the web is wrapped as untrusted data (asUntrusted). Nothing here logs the query or the person.
 */
import { search, searchEnvFromConfig, type SearchOptions } from "../web/search/engine.js";
import { asUntrusted, readPage } from "../web/reader.js";
import { significantWords } from "../web/search/sources/util.js";
import { takeWebSearch } from "../code/webTools.js";

/** Results the planner is shown. */
const RESULTS_MAX = 5;
/** A snippet's length: enough for a shortcut or a menu path, not a page. */
const SNIPPET_MAX = 300;
/** A search slower than this is given up: the person is waiting. */
const TIMEOUT_MS = 8_000;
/** The words of one SEARCH. */
export const QUERY_MAX = 200;
/** Pages opened behind the best results, how many of them are waited for, and for how long. */
export const PAGES_MAX = 3;
const PAGES_ENOUGH = 2;
const READ_MS = 4_000;
/** What is kept of one page. */
export const PART_MAX = 900;

/** `region`: their country, when it is known ("IN"): what a thing costs, and where it is sold, are answers of a place. */
export type WebLookup = (query: string, region?: string) => Promise<string>;
export type PageRead = (url: string) => Promise<string>;

/** Said beside results that did come, when the general web could not be asked for them. */
const UNREACHED = "The general web could not be reached just now: these are only from reference sites, and may be about something else.";

const one = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
/** A word, as both the search and the page are split: with its marks, or a Hindi word is its consonants alone. */
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const TELLS_CHARS = 2_000;
const stem = (w: string): string => (w.length > 4 ? w.replace(/(?:ing|ies|ed|es|s)$/, "") : w);
/** What an answer is made of: a price, a score, a size, a date, a word of praise or complaint. Its digits are counted: a page of nothing but digits
 *  would otherwise be read again from each of them. */
const TELLS = /(?:[₹$€£]|\brs\.?|\binr\b|\busd\b)\s?\d|(?<!\d)\d{1,9}(?:\.\d{1,4})?\s?(?:%|\/\s?(?:5|10)\b|stars?\b|out of (?:5|10)\b|reviews?\b|ratings?\b)|\b(?:rated|rating|reviews?|buyers?|customers?|complain\w*|refund|return|exchange|warranty|fabric|material|cotton|polyester|size|fit|price|costs?|pros|cons|verdict|worth|quality|side effects?|dose|deadline|fee|opens?|closes?)\b/i;

/**
 * The parts of a page that are about the search: its paragraphs scored by the search's own words, a little by carrying something an
 * answer is made of (TELLS), the best of them in the page's order, within `max`. "" when no part shares a word with it.
 */
export function tellingParts(text: string, query: string, max = PART_MAX): string {
  const want = [...new Set(significantWords(query, 16).flatMap((w) => w.match(WORD) ?? []).map(stem))];
  if (!want.length) return "";
  const seen = new Set<string>();
  const parts = text.split(/\n+/).map(one).filter((p) => {
    // A menu's words and a cookie notice are no answer; the same line twice is one.
    if (p.length < 40 || seen.has(p)) return false;
    seen.add(p);
    return !/\b(?:cookies?|javascript|sign (?:in|up)|log ?in|subscribe|newsletter|all rights reserved)\b/i.test(p) || p.length > 240;
  });
  const scored = parts.map((p, at) => {
    const words = new Set((p.toLowerCase().match(WORD) ?? []).map(stem));
    const hits = want.filter((w) => words.has(w)).length;
    return { p, at, s: hits ? hits / want.length + (TELLS.test(p.slice(0, TELLS_CHARS)) ? 0.35 : 0) : 0 };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.at - b.at);
  const kept: Array<{ p: string; at: number }> = [];
  let room = max;
  for (const x of scored) {
    if (room < 60) break;
    const p = x.p.length > Math.min(room, 420) ? `${x.p.slice(0, Math.min(room, 420) - 1).trimEnd()}…` : x.p;
    kept.push({ p, at: x.at });
    room -= p.length + 3;
  }
  return kept.sort((a, b) => a.at - b.at).map((x) => x.p).join(" … ");
}

/** The pages, read side by side: what each says of the search, as soon as enough of them have answered or the time is up. */
async function readThem(urls: string[], query: string, read: PageRead, ms: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!urls.length) return out;
  await new Promise<void>((resolve) => {
    let left = urls.length;
    const timer = setTimeout(resolve, ms);
    const over = () => { left -= 1; if (left <= 0 || out.size >= PAGES_ENOUGH) { clearTimeout(timer); resolve(); } };
    for (const url of urls) {
      read(url).then((text) => { const t = tellingParts(text, query); if (t) out.set(url, t); }).catch(() => { /* a page that will not open is one not read */ }).finally(over);
    }
  });
  // What comes in after the time is up is not half-added.
  return new Map(out);
}

const readOne: PageRead = async (url) => (await readPage(url, { maxChars: 60_000 })).text;

/** The planner's search for one person: its results as text for the next call, or a fixed line saying there are none. */
export function webLookupFor(userId: string, o: { searchFn?: typeof search; opts?: SearchOptions; now?: () => number; read?: PageRead | null; readMs?: number } = {}): WebLookup {
  const run = o.searchFn ?? search;
  // A stand-in search has made-up addresses: its pages are read only by a stand-in reader.
  const read = o.read === undefined ? (o.searchFn ? null : readOne) : o.read;
  return async (query: string, region?: string) => {
    const q = one(query).slice(0, QUERY_MAX);
    if (!q) return "Nothing was searched: the search had no words.";
    const now = o.now ?? Date.now;
    try {
      const out = await run(q, {
        depth: "quick", limit: RESULTS_MAX, env: searchEnvFromConfig(), signal: AbortSignal.timeout(TIMEOUT_MS),
        allowDiscovery: () => takeWebSearch(userId, now()), ...(region ? { region } : {}), ...(o.opts ?? {}),
      });
      if (!out.results.length) {
        return out.unreached ? `The web search for "${q}" could not be made just now.` : `The web search for "${q}" found nothing.`;
      }
      const top = out.results.slice(0, RESULTS_MAX);
      const pages = read ? await readThem(top.filter((r) => /^https:\/\//.test(r.url) && r.meta?.kind !== "package").slice(0, PAGES_MAX).map((r) => r.url), q, read, o.readMs ?? READ_MS) : new Map<string, string>();
      const body = top.map((r, i) => {
        const snippet = one(r.snippet).slice(0, SNIPPET_MAX);
        const when = typeof r.published === "number" && r.published > 0 ? ` (${new Date(r.published).toISOString().slice(0, 10)})` : "";
        const said = pages.get(r.url);
        return `${i + 1}. ${one(r.title).slice(0, 160)} — ${r.url}${when}${snippet ? `\n   ${snippet}` : ""}${said ? `\n   The page says: ${said}` : ""}`;
      }).join("\n");
      return [`The web search for "${q}" found:`, ...(out.unreached ? [UNREACHED] : []), asUntrusted({ url: "search://results", finalUrl: "search://results", text: body, fetchedAt: now() })].join("\n");
    } catch {
      return `The web search for "${q}" could not be made just now.`;
    }
  };
}
