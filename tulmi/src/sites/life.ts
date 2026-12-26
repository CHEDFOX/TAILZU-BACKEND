/**
 * HOW LONG A WATCH LIVES (docs/sites.md "A watch ends by itself"). A thing is being watched only while somebody is really reading its page.
 *
 *   overAt(w)   when this open watch is over: the first moment nothing says any more that it is still being watched
 *
 * TWO CLOCKS, AND THE FIRST TO RUN OUT ENDS IT:
 *
 *   seen   since its page was last read, or since it was asked for where it never was. A page is due every few minutes, so one that nobody has read for this
 *          long is not being watched, whatever its row says: the sign-in is on a phone that does not open it, the site is down, the page says nothing we can
 *          read. It does not matter which, and no fault has to be counted for it.
 *   life   since it was asked for. A dinner is not on its way for two days, and a page that never says it is finished does not make it so.
 *
 * BOTH FIT WHAT IS WATCHED: food and groceries are over the same day; a parcel, a ticket or an application may take weeks, and a phone may lie in a drawer for
 * a weekend.
 *
 * A site's own orders page (ORDERS_LABEL) has no such end. X0 started that one by itself, it is where the next order will show, and nobody is told about it; it ends
 * with the sign-in it is read with (service.ts).
 *
 * Pure. The store ends what is over the next time anybody reads it (store.ts settle), so there is no clock to forget it and nothing to migrate.
 */
import { catalogFor, categoryOf } from "./catalog.js";
import { knownSite, type SiteCategory } from "./known.js";

/** What the watch on a site's own orders page is called: X0 starts that one by itself, nobody asked for it. */
export const ORDERS_LABEL = "Your orders";

const HOUR = 3_600_000, DAY = 24 * HOUR;

export interface Life { seen: number; life: number }
/** Over the same day, or at the latest in tomorrow's slot. */
const TODAY: Life = { seen: 6 * HOUR, life: 2 * DAY };
/** On its way for days, or being decided on for weeks. */
const WEEKS: Life = { seen: 3 * DAY, life: 60 * DAY };
const SAME_DAY: ReadonlySet<SiteCategory> = new Set(["food", "grocery"]);

/** What this site is for, as the catalog or its own home page says. */
export function lifeOf(site: string): Life {
  const known = catalogFor(site);
  const kind = known ? categoryOf(known) : knownSite(site)?.category;
  return kind && SAME_DAY.has(kind) ? TODAY : WEEKS;
}

/** When an open watch is over. Infinity: not by itself. */
export function overAt(w: { site: string; label: string; createdAt?: number; readAt?: number }): number {
  if (w.label === ORDERS_LABEL) return Infinity;
  const seen = Math.max(w.readAt ?? 0, w.createdAt ?? 0);
  // A row that says neither when it was asked for nor when it was read says nothing about its age.
  if (!seen) return Infinity;
  const l = lifeOf(w.site);
  return Math.min(seen + l.seen, (w.createdAt ?? seen) + l.life);
}
