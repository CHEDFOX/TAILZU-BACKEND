/**
 * WHAT A RUN ON A SITE KNOWS BEFORE IT STARTS, AND WHO HEARS HOW IT WENT (service.ts ActDeps; put together in server.ts).
 *
 *   actKnown(d)      their latest orders there, where it delivers, what is in the cart, and the site's own pages: so "cancel my last
 *                    order" is known by name and date, and starts on the orders page rather than with a search for it. And what worked
 *                    there before (ways.ts)
 *   actFinished(d)   the job it was for goes on with it (src/errands), else the thread it was asked in gets a line; and the site's "Done for you" a row
 */
import { catalogFor } from "../catalog.js";
import { PLACE_NAMES, placesFrom, type Place } from "../map.js";
import { orderLine } from "../history/portrait.js";
import type { SiteOrder } from "../history/types.js";
import type { TurnBy } from "../../botsBots/chat.js";
import { botTopic } from "../../live/topics.js";
import type { ActDeps, ActKnown } from "./service.js";

export function actKnown(d: {
  logins: (userId: string) => Promise<Array<{ site: string; places?: Place[] }>>;
  dossiers: (userId: string) => Promise<Array<{ site: string; deliversTo?: string; cart?: Array<{ name: string }> }>>;
  orders: (userId: string, site: string) => Promise<Array<{ orders: SiteOrder[] }>>;
  ways?: (userId: string, site: string) => Promise<string[]>;
}): NonNullable<ActDeps["known"]> {
  return async (userId, site): Promise<ActKnown> => {
    const [logins, dossiers, orders, ways] = await Promise.all([
      d.logins(userId).catch(() => []), d.dossiers(userId).catch(() => []), d.orders(userId, site).catch(() => []), d.ways?.(userId, site).catch(() => []) ?? [],
    ]);
    const about = dossiers.find((x) => x.site === site);
    return {
      name: catalogFor(site)?.name ?? site,
      facts: [
        ...(about?.deliversTo ? [`Delivers to: ${about.deliversTo}`] : []),
        ...(about?.cart?.length ? [`In the cart when last read: ${about.cart.slice(0, 5).map((c) => c.name).join("; ")}`] : []),
        ...orders.flatMap((h) => h.orders).slice(0, 8).map((o) => `Order: ${orderLine(o, true)}`),
      ].map((x) => x.slice(0, 260)),
      places: placesFrom(logins.find((l) => l.site === site)?.places, site).map((p) => `${PLACE_NAMES[p.kind]}: ${p.url}`),
      ways,
    };
  };
}

export function actFinished(d: {
  chat: () => { note(userId: string, slug: string, text: string, o: { quiet: boolean; extra?: { by?: TurnBy } }): Promise<void> } | null | undefined;
  /** A job that waited for it, told: true, and the job says it in its own time, so the thread is not told twice. */
  job?: (userId: string, task: string) => Promise<boolean>;
  /** Who speaks in Talk's own thread. */
  by: TurnBy;
  publish: (userId: string, topics: string[]) => void;
  noteDone: (userId: string, site: string, c: { ref: string; title: string; line?: string }) => Promise<void>;
}): NonNullable<ActDeps["finished"]> {
  return async (t, how, line) => {
    const name = catalogFor(t.site)?.name ?? t.site;
    const job = await d.job?.(t.userId, t.id).catch(() => false) ?? false;
    // Quiet: they are watching it happen. The line is there when they go back, and their next words have their subject.
    if (t.bot && !job) await d.chat()?.note(t.userId, t.bot.slug, `${name}: ${line}`, { quiet: true, ...(t.bot.slug === "talk" ? { extra: { by: d.by } } : {}) }).catch(() => undefined);
    if (how === "done") await d.noteDone(t.userId, t.site, { ref: t.id, title: line.slice(0, 120), line: t.task.slice(0, 160) }).catch(() => undefined);
    if (t.bot) d.publish(t.userId, [botTopic(t.bot.slug)]);
  };
}
