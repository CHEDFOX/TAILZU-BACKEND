/**
 * THE SITES A MADE BOT WAS GIVEN, AND NO OTHERS: everything the person's sites say (bots/ports.ts BotSites), held to the ones its blueprint
 * names. Its tools read through this, so a bot that watches one shop can't be asked, by its owner's words or a page's, about another.
 * Null when it was given none, or there are no signed-in sites here.
 */
import type { BotSites } from "../ports.js";

const same = (a: string, b: string): boolean => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

export function theseSites(all: BotSites | null, mine: readonly string[]): BotSites | null {
  if (!all || !mine.length) return null;
  const has = (site: string): boolean => mine.some((m) => same(m, site));
  const { orders, readNow, about, open } = all;
  return {
    logins: async (u) => (await all.logins(u)).filter((l) => has(l.site)),
    snapshot: async (u) => {
      const s = await all.snapshot(u);
      return { logins: s.logins.filter((l) => has(l.site)), watches: s.watches.filter((w) => has(w.site)) };
    },
    watch: () => Promise.reject(new Error("A made bot looks at its sites with its own jobs.")),
    ...(orders ? { orders: async (u, o) => (o.site && !has(o.site) ? [] : (await orders.call(all, u, o)).filter((x) => has(x.site))) } : {}),
    ...(readNow ? { readNow: async (u, site) => (has(site) ? readNow.call(all, u, site) : "signed_out" as const) } : {}),
    ...(about ? { about: async (u) => (await about.call(all, u)).filter((x) => has(x.site)) } : {}),
    ...(open ? { open: async (u, site, url) => (has(site) ? open.call(all, u, site, url) : { kind: "signed_out" as const }) } : {}),
  };
}
