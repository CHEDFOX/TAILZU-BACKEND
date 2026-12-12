/**
 * THE JOURNEY, NOT THE POINT.
 *
 *   offLine(from, to, p)        how far p sits off the straight line, in km
 *   journeyOf(plan, from, ...)  anchors and legs interleaved, in the order somebody travels them
 *
 * A destination is a point; the experience is the whole way there. plan.ts picks the anchors — the things worth
 * the journey — and leaves between them a number of travel days and nothing else. This is what goes in that gap:
 * the legs made real, with the places on them that people who drove it actually talk about.
 *
 * A STOP HAS TO EARN ITS PLACE, exactly as a card does. The catalogue has a bar (bar.ts: a moment worth the
 * journey, or somewhere few have heard of) and it is the only reason the feed is worth opening. Waypoints need
 * their own or "off the beaten track" quietly becomes "whatever the search returned", which is the same thing as
 * generic with extra steps. Three rules, and corridor.ts enforces them:
 *
 *   SOMEBODY WENT   a stop carries a verbatim quote from a person describing their own visit, verified against
 *                   the page it was taken from. No account, no stop. This is what keeps a list of towns from
 *                   being passed off as local knowledge.
 *   IT IS ON THE WAY  within DETOUR_MAX of the line between the two anchors. A wonderful place four hundred
 *                   kilometres off the route is a different trip, and saying otherwise wastes somebody's week.
 *   IT IS NOT THE POINT  never an anchor, and never two stops in the same spot.
 *
 * Pure. The finding is corridor.ts, the assembling is here, and keeping the two apart is what makes the shape of
 * a journey testable without a search engine.
 */
import { distanceKm } from "../places/index.js";
import type { Anchor } from "./plan.js";
import type { Point } from "./experiences.js";
import type { LatLon } from "./types.js";

/** Words somebody wrote about a place, and where they wrote them. */
export interface Said {
  text: string;
  host: string;
  url: string;
  /** YYYY-MM-DD, or null when the source does not say. Shown either way. */
  at: string | null;
}

/** A place on the way that people who went talk about. */
export interface Waypoint {
  /** What it is called, as the geocoder settled it. */
  name: string;
  /** "Namib-Naukluft, Namibia". */
  where: string;
  at: LatLon;
  /** Why it is worth stopping, in our words. */
  note: string;
  /** Kilometres off the straight line between the two anchors. */
  off: number;
  /** The account that got it in. There is always one. */
  said: Said;
}

/** Getting from one place to the next, and what is on the way. */
export interface Leg {
  from: { name: string; at: LatLon };
  to: { name: string; at: LatLon };
  km: number;
  /** Days of the trip this leg costs (plan.ts charges the same ones). */
  days: number;
  stops: Waypoint[];
}

/** What a place is like on the dates somebody is actually going, which is not what it is like in general. */
export interface Conditions {
  /** In our words, from what people wrote about that month. */
  note: string;
  /** The accounts behind it. */
  from: Said[];
}

/** One screen of the walkthrough: either moving, or being somewhere. */
export type Step =
  | { kind: "leg"; leg: Leg }
  | { kind: "stay"; anchor: Anchor; conditions: Conditions | null; voices: Point[] };

export interface Journey {
  steps: Step[];
  /** Days the whole thing takes, legs included. */
  days: number;
  /** Days left over. A journey that fills every hour is a bad journey. */
  spare: number;
  /** Stops found along the way, all legs together. The headline number: it is what makes a trip not generic. */
  found: number;
}

/** How far off the direct line a place may sit and still be "on the way". */
export const DETOUR_MAX = 120;
/** Stops per leg. More than this and the leg stops being a leg. */
export const STOPS_PER_LEG = 4;

const RAD = Math.PI / 180;

/**
 * Kilometres from `p` to the nearest point of the segment from→to.
 *
 * Flat-earth on an equirectangular projection around the segment's own latitude: over the few hundred kilometres
 * this is ever asked about, the error is well under the DETOUR_MAX it feeds, and a great-circle cross-track
 * would be precision nobody can use. Beyond either end it measures to that end, so a place "on the line" but
 * five hundred kilometres past the destination is correctly a long way off it.
 */
export function offLine(from: LatLon, to: LatLon, p: LatLon): number {
  const mid = ((from.lat + to.lat) / 2) * RAD;
  const x = (q: LatLon) => q.lon * Math.cos(mid);
  const ax = x(from), ay = from.lat, bx = x(to), by = to.lat, px = x(p), py = p.lat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distanceKm(from, p);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const near = { lat: ay + t * dy, lon: (ax + t * dx) / Math.cos(mid) };
  return distanceKm(near, p);
}

/** Only what is really on the way, nearest the line first, and never two in the same spot. */
export function onTheWay(from: LatLon, to: LatLon, stops: readonly Waypoint[], max = DETOUR_MAX): Waypoint[] {
  const near = stops
    .map((s) => ({ ...s, off: Math.round(offLine(from, to, s.at)) }))
    .filter((s) => s.off <= max)
    .sort((a, b) => a.off - b.off);

  const kept: Waypoint[] = [];
  for (const s of near) {
    if (kept.some((k) => distanceKm(k.at, s.at) < 15)) continue;
    kept.push(s);
    if (kept.length >= STOPS_PER_LEG) break;
  }
  return kept;
}

export interface JourneyParts {
  /** Where they start and end. */
  home: { name: string; at: LatLon };
  anchors: readonly Anchor[];
  /** Stops for the leg INTO anchor i, keyed by its slug. */
  stops: Readonly<Record<string, Waypoint[]>>;
  conditions: Readonly<Record<string, Conditions | null>>;
  voices: Readonly<Record<string, Point[]>>;
  /** The days the trip was asked for, so `spare` means something. */
  days: number;
}

/**
 * The plan, laid out as somebody travels it: a leg, a stay, a leg, a stay, and the leg home. The last leg has no
 * stops — the way back is not an experience anybody is buying, and pretending otherwise pads the thing out.
 */
export function journeyOf(p: JourneyParts): Journey {
  const steps: Step[] = [];
  let at = p.home;
  let spent = 0;
  let found = 0;

  for (const anchor of p.anchors) {
    const to = { name: anchor.card.title, at: anchor.card.at };
    const stops = p.stops[anchor.card.slug] ?? [];
    steps.push({
      kind: "leg",
      leg: { from: at, to, km: Math.round(distanceKm(at.at, to.at)), days: anchor.travel, stops },
    });
    steps.push({
      kind: "stay",
      anchor,
      conditions: p.conditions[anchor.card.slug] ?? null,
      voices: p.voices[anchor.card.slug] ?? [],
    });
    spent += anchor.travel + anchor.days;
    found += stops.length;
    at = to;
  }

  if (p.anchors.length) {
    const back = Math.max(1, Math.round(distanceKm(at.at, p.home.at) / 6000) + 1);
    steps.push({ kind: "leg", leg: { from: at, to: p.home, km: Math.round(distanceKm(at.at, p.home.at)), days: back, stops: [] } });
    spent += back;
  }

  return { steps, days: spent, spare: Math.max(0, p.days - spent), found };
}
