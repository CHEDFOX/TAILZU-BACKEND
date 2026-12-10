/**
 * A PLAN, TURNED INTO A JOURNEY SOMEBODY CAN BE WALKED THROUGH.
 *
 *   journey(deps).of(plan, home, o) -> Journey
 *
 * plan.ts chooses the anchors; route.ts knows the shape; corridor.ts finds what is on the way; experiences.ts
 * knows what people who went say and what the place is like that month. This is the one thing that runs them in
 * the right order and hands back something a screen can be built from.
 *
 * WHY IT IS CACHED BY PLACE AND NOT BY PERSON. Done properly this is dozens of page fetches and several model
 * calls — too slow to wait for and too expensive to ship once more than a handful of people use it. But two
 * people going from London to the Namib in June want the same research: what is on that road and what June is
 * like there are facts about the world, not about them. So everything is keyed by WHERE AND WHEN. The first
 * person pays for it; everybody after gets it at once, and the route library builds itself exactly as the card
 * catalogue does.
 *
 * It is the personalisation that stays per-person — which anchors, in what order, for whose effort and budget —
 * and none of that is cached, so two people on the same corridor still get different trips.
 *
 * NOTHING HERE FAILS THE WHOLE JOURNEY. A corridor that finds nothing is a leg with no stops; threads that will
 * not load are a stay with no voices. A plan with no research on it is still the plan, and the screen says which
 * parts are thin rather than inventing filler to cover them.
 */
import type { Point } from "./experiences.js";
import type { Anchor, Plan } from "./plan.js";
import { journeyOf, type Conditions, type Journey, type Waypoint } from "./route.js";
import type { DiscoverStore } from "./store.js";
import type { LatLon } from "./types.js";

/** How long a corridor's findings stay good. A road that was quiet three years ago has a coach park on it now. */
export const LEG_STALE_DAYS = 120;
/** And what people said about a month. Shorter: this is the half that is about right now. */
export const FELT_STALE_DAYS = 75;
/** Corridors are rounded to this many degrees before they become a key, so near-identical routes share one answer. */
const KEY_DEGREES = 2;

export interface JourneyDeps {
  store: Pick<DiscoverStore, "route" | "saveRoute">;
  /** corridor.ts, already bound to a search and a reader. */
  stops(from: { name: string; where: string; at: LatLon }, to: { name: string; where: string; at: LatLon }, o: { userId?: string; avoid?: readonly LatLon[] }): Promise<Waypoint[]>;
  /** experiences.ts: what people who went that month said, and what the month was like. */
  felt(place: string, o: { userId?: string; month?: number }): Promise<{ points: Point[]; conditions: string | null } | null>;
}

const round = (n: number): number => Math.round(n / KEY_DEGREES) * KEY_DEGREES;
const near = (p: LatLon): string => `${round(p.lat)},${round(p.lon)}`;
const legKey = (a: LatLon, b: LatLon, month: number): string => `leg:${near(a)}>${near(b)}:${month}`;
const feltKey = (slug: string, month: number): string => `felt:${slug}:${month}`;

export interface JourneyAsk {
  /** Where they start and end, named as a person would say it. */
  home: { name: string; where: string; at: LatLon };
  /** The month they travel in, 1-12, which is what the research is about. */
  month: number;
  /** Days the trip was asked for, so `spare` means something. */
  days: number;
  userId?: string;
}

export function journey(deps: JourneyDeps) {
  /** Cached by where and when, and a miss is simply the slow path. A cache that throws takes nothing down. */
  async function cached<T>(key: string, staleDays: number, make: () => Promise<T>): Promise<T> {
    const had = await deps.store.route<T>(key, staleDays).catch(() => null);
    if (had !== null && had !== undefined) return had;
    const made = await make();
    await deps.store.saveRoute(key, made).catch(() => {});
    return made;
  }

  return {
    async of(plan: Extract<Plan, { ok: true }>, ask: JourneyAsk): Promise<Journey> {
      const anchors = plan.anchors;
      const places = anchors.map((a) => a.card.at);

      // Every leg and every stay, at once: they do not depend on each other, and done one by one this is minutes.
      const legs = await Promise.all(
        anchors.map(async (anchor, i) => {
          const from = i === 0
            ? ask.home
            : { name: anchors[i - 1]!.card.title, where: anchors[i - 1]!.card.where, at: anchors[i - 1]!.card.at };
          const to = { name: anchor.card.title, where: anchor.card.where, at: anchor.card.at };
          const stops = await cached<Waypoint[]>(
            legKey(from.at, to.at, ask.month),
            LEG_STALE_DAYS,
            () => deps.stops(from, to, { ...(ask.userId ? { userId: ask.userId } : {}), avoid: places }).catch(() => []),
          ).catch(() => []);
          return [anchor.card.slug, stops] as const;
        }),
      );

      const stays = await Promise.all(
        anchors.map(async (anchor) => {
          const got = await cached<{ points: Point[]; conditions: string | null }>(
            feltKey(anchor.card.slug, ask.month),
            FELT_STALE_DAYS,
            async () =>
              (await deps
                .felt(`${anchor.card.title} — ${anchor.card.where}`, { ...(ask.userId ? { userId: ask.userId } : {}), month: ask.month })
                .catch(() => null)) ?? { points: [], conditions: null },
          ).catch(() => ({ points: [], conditions: null }));
          return [anchor.card.slug, got] as const;
        }),
      );

      const stops: Record<string, Waypoint[]> = {};
      for (const [slug, found] of legs) stops[slug] = found;

      const conditions: Record<string, Conditions | null> = {};
      const voices: Record<string, Point[]> = {};
      for (const [slug, got] of stays) {
        voices[slug] = got.points;
        conditions[slug] = got.conditions
          ? {
              note: got.conditions,
              // The accounts behind it are the points themselves: they came off the same threads, and a note
              // with nothing to point at is the kind of confident weather claim this is meant to replace.
              from: got.points.slice(0, 3).map((p) => ({ text: p.said, host: p.host, url: p.url, at: p.at })),
            }
          : null;
      }

      return journeyOf({ home: { name: ask.home.name, at: ask.home.at }, anchors: anchors as readonly Anchor[], stops, conditions, voices, days: ask.days });
    },
  };
}
