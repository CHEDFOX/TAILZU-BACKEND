/**
 * BRAVE SEARCH: THE PAID ONE.
 *
 *   api.search.brave.com/res/v1/web/search?q=      header X-Subscription-Token
 *
 * Used only when BRAVE_SEARCH_KEY is set, and only after the free discovery
 * sources have failed or found nothing (engine.ts), or before them all when
 * WEB_SEARCH_PAID is "first". The key goes in the header
 * and nowhere else; it is never in an address, so it can be in no log.
 */
import { addCostUsd } from "../../../usage/cost.js";
import { getJson } from "../http.js";
import { SearchSkip, type Result, type Source, type SourceOpts } from "../types.js";
import { clip, compact, kindOfUrl, stripTags } from "./util.js";

interface BraveAnswer {
  web?: { results?: Array<{ title?: string; url?: string; description?: string; page_age?: string; age?: string }> };
}

/** What one search costs, at its list price ($5 a thousand). */
const USD_A_SEARCH = 0.005;

/** The countries Brave takes; it refuses a search that names any other. */
const COUNTRIES = new Set("AR AU AT BE BR CA CL DK FI FR DE HK IN ID IT JP KR MY MX NL NZ NO PL PT PH SA ZA ES SE CH TW TR GB US".split(" "));

export const brave: Source = {
  id: "brave",
  async search(q: string, o: SourceOpts = {}): Promise<Result[]> {
    const key = o.env?.braveKey;
    if (!key) throw new SearchSkip("not_configured");
    const text = q.trim();
    if (!text) return [];
    const count = Math.min(Math.max(o.limit ?? 10, 1), 20);
    const fresh = o.freshness === "month" ? "&freshness=pm" : o.freshness === "year" ? "&freshness=py" : "";
    const country = o.region && COUNTRIES.has(o.region) ? `&country=${o.region}` : "";
    const { data } = await getJson<BraveAnswer>(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(text)}&count=${count}&text_decorations=false${fresh}${country}`,
      { fetchFn: o.fetchFn, headers: { "X-Subscription-Token": key } },
    );
    addCostUsd(USD_A_SEARCH); // on the plan of the person whose request this is
    return (data.web?.results ?? []).flatMap((r): Result[] => {
      if (!r.url || !r.title || !/^https?:\/\//i.test(r.url)) return [];
      const published = r.page_age ? Date.parse(r.page_age) : NaN;
      return [{
        title: stripTags(r.title), url: r.url, snippet: clip(stripTags(r.description ?? ""), 300), source: "brave",
        ...(Number.isFinite(published) ? { published } : {}),
        meta: compact({ kind: kindOfUrl(r.url) }),
      }];
    });
  },
};
