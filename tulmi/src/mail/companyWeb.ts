/**
 * WHAT THE WEB SAYS OF A BUSINESS, for the mail bot's first read of it (docs/mail.md section 3: the brief).
 *
 * The mail worker reads the business's own website. This looks past it: two quick searches with the search engine everyone
 * shares (web/search/engine.ts), by the business's name and its domain, and the few results that are plainly about it and not on
 * its own site, each as a title, an address and a snippet. They go to the worker with the request for a draft, where the model
 * is told what they are: other people's words, for understanding what the business is and how it is seen, never a source of
 * its facts.
 *
 * Each general web search counts against the person's day (WEB_SEARCH_DAILY, the code bot's counter); used up, the free sources
 * still answer. Nothing here throws: a search that fails or is slow is no results, and the draft is made from the website alone.
 * Nothing is logged of the business or the queries.
 */
import { search, searchEnvFromConfig, type SearchOptions } from "../web/search/engine.js";
import { takeWebSearch } from "../code/webTools.js";

export interface WebFind { title: string; url: string; snippet: string }
export type CompanyWeb = (userId: string, business: { name: string; domain: string }) => Promise<WebFind[]>;

/** Results passed on, and how long each is. */
export const FINDS_MAX = 8;
const TITLE_MAX = 140, SNIPPET_MAX = 320;
/** A search slower than this is given up: the person is waiting on the set-up. */
const TIMEOUT_MS = 8_000;

const bare = (host: string): string => host.toLowerCase().replace(/^www\./, "");
/** Words that say nothing of which business it is. */
const PLAIN = new Set(["the", "and", "co", "company", "inc", "ltd", "llc", "pvt", "private", "limited", "group", "studio", "shop", "store", "services", "solutions", "india", "global"]);

/** The searches for a business: by its name with its domain, and by its name as a company. */
export function companyQueries(b: { name: string; domain: string }): string[] {
  const name = b.name.replace(/\s+/g, " ").trim().slice(0, 80);
  const domain = bare(b.domain);
  return [...new Set([`${name} ${domain}`.trim(), name ? `"${name}" company` : ""].filter(Boolean))];
}

/**
 * Plainly about this business: it names the domain, or the domain's own word however it is spaced ("Leaf and Co" is
 * leafandco), or every telling word of the name. Another business of the very same name cannot be told apart by words alone:
 * the worker's model is told to leave out a result that is about someone else.
 */
export function aboutThis(text: string, b: { name: string; domain: string }): boolean {
  const t = text.toLowerCase();
  const domain = bare(b.domain), label = domain.split(".")[0] ?? "";
  if (t.includes(domain) || (label.length >= 5 && t.replace(/[^a-z0-9]/g, "").includes(label))) return true;
  const words = b.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !PLAIN.has(w));
  return words.length >= 2 && words.every((w) => t.includes(w));
}

export function companyWebFor(o: { searchFn?: typeof search; opts?: SearchOptions; now?: () => number } = {}): CompanyWeb {
  const run = o.searchFn ?? search;
  return async (userId, business) => {
    const now = o.now ?? Date.now;
    const own = bare(business.domain);
    const found = await Promise.all(companyQueries(business).map(async (q) => {
      try {
        const out = await run(q, {
          depth: "quick", limit: 6, env: searchEnvFromConfig(), signal: AbortSignal.timeout(TIMEOUT_MS),
          allowDiscovery: () => takeWebSearch(userId, now()), ...(o.opts ?? {}),
        });
        return out.results;
      } catch {
        return [];
      }
    }));
    const seen = new Set<string>();
    const finds: WebFind[] = [];
    for (const r of found.flat()) {
      let u: URL;
      try { u = new URL(String(r.url)); } catch { continue; }
      if (!/^https?:$/.test(u.protocol)) continue;
      // Its own site is the worker's to read, whole.
      const host = bare(u.host);
      if (host === own || host.endsWith(`.${own}`)) continue;
      const key = `${host}${u.pathname.replace(/\/+$/, "")}`;
      if (seen.has(key)) continue;
      const title = String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
      const snippet = String(r.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, SNIPPET_MAX);
      if (!snippet || !aboutThis(`${title} ${snippet} ${u.host}${u.pathname}`, business)) continue;
      seen.add(key);
      finds.push({ title, url: `${u.origin}${u.pathname}`, snippet });
      if (finds.length >= FINDS_MAX) break;
    }
    return finds;
  };
}

let shared: CompanyWeb | null = null;
/** The server's own. */
export function companyWeb(): CompanyWeb {
  return (shared ??= companyWebFor());
}
