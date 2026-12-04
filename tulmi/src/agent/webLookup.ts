/**
 * ASK LOOKS SOMETHING UP: the planner's SEARCH line (run.ts), run on the server in the middle of a step.
 *
 * A quick search with the search engine everyone shares (web/search/engine.ts: the cache, our index, the direct sources, then a
 * general web search only when that is thin), and the best few results as short lines: title, address, snippet. The planner is
 * asked again with them, and answers, or acts on them (OPEN a page, a shortcut it learned). Each general web search counts
 * against the person's day (WEB_SEARCH_DAILY, the code bot's counter); used up, the free sources still answer.
 *
 * Everything that came from the web is wrapped as untrusted data (asUntrusted). Nothing here logs the query or the person.
 */
import { search, searchEnvFromConfig, type SearchOptions } from "../web/search/engine.js";
import { asUntrusted } from "../web/reader.js";
import { takeWebSearch } from "../code/webTools.js";

/** Results the planner is shown. */
const RESULTS_MAX = 5;
/** A snippet's length: enough for a shortcut or a menu path, not a page. */
const SNIPPET_MAX = 300;
/** A search slower than this is given up: the person is waiting. */
const TIMEOUT_MS = 8_000;
/** The words of one SEARCH. */
export const QUERY_MAX = 200;

export type WebLookup = (query: string) => Promise<string>;

/** The planner's search for one person: its results as text for the next call, or a fixed line saying there are none. */
export function webLookupFor(userId: string, o: { searchFn?: typeof search; opts?: SearchOptions; now?: () => number } = {}): WebLookup {
  const run = o.searchFn ?? search;
  return async (query: string) => {
    const q = query.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);
    if (!q) return "Nothing was searched: the search had no words.";
    const now = o.now ?? Date.now;
    try {
      const out = await run(q, {
        depth: "quick", limit: RESULTS_MAX, env: searchEnvFromConfig(), signal: AbortSignal.timeout(TIMEOUT_MS),
        allowDiscovery: () => takeWebSearch(userId, now()), ...(o.opts ?? {}),
      });
      if (!out.results.length) return `The web search for "${q}" found nothing.`;
      const body = out.results.slice(0, RESULTS_MAX).map((r, i) => {
        const snippet = String(r.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, SNIPPET_MAX);
        return `${i + 1}. ${String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 160)} — ${r.url}${snippet ? `\n   ${snippet}` : ""}`;
      }).join("\n");
      return [`The web search for "${q}" found:`, asUntrusted({ url: "search://results", finalUrl: "search://results", text: body, fetchedAt: now() })].join("\n");
    } catch {
      return `The web search for "${q}" could not be made just now.`;
    }
  };
}
