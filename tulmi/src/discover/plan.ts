/**
 * A TRIP, FROM WHERE THEY ARE TO SOMETHING WORTH THE JOURNEY.
 *
 *   plan(cards, ask, taste, now) -> Plan
 *
 * A SPINE, NOT AN ITINERARY. The product's whole claim is sixty-odd things each worth the journey. A plan's job
 * is to pick the one, two or three of them that are genuinely possible for this person on these dates, and be
 * straight about the rest. The moment it starts inventing hour-by-hour days it becomes fiction, and every other
 * travel app already makes that.
 *
 * IT ASKS ABOUT WHAT IT CANNOT KNOW, AND ONLY THAT. Where somebody wants to go and what they like is in their
 * profile, learned from what they tapped. How long they have and when they leave is theirs to say. How hard and
 * how dear they want it sits in between: the profile learns it from what they keep (taste.ts Scale), so this
 * asks only when it genuinely has not learned it yet, and says so rather than assuming a middle. Guessing a
 * budget is how somebody is quietly sent somewhere they cannot afford.
 *
 * FOUR GATES, AND THE FIRST ONE IS THE PRODUCT.
 *
 *   SEASON   Sixty of the sixty-two cards are seasonal. A planner that ignores that cheerfully builds you a trip
 *            to see the monarchs in June. So when nothing they would love is open on their dates, this does NOT
 *            quietly serve second best: it answers "not now — that one is August, and here is what these dates
 *            are genuinely good for". An honest redirect is worth more than a plan you cannot take, and no other
 *            travel product will tell you to come back later.
 *
 *   CLOCK    Son Doong is a year-plus waiting list; the Weddell Sea sails a handful of times a season. Putting
 *            those in a plan for next month is a lie however well it is worded, so `leadDays` is a hard refusal
 *            and the plan carries the date each one must be booked by.
 *
 *   REACH    Sixty-odd places across forty-four countries, so most pairs are absurd in one trip. Travel between
 *            anchors is charged in DAYS against the trip's own length, which makes the planner refuse nonsense
 *            on its own rather than needing a rule about which continents go together.
 *
 *   FIT      Effort and budget, within a tolerance. Someone who keeps spa terraces is not sent up a glacier.
 *
 * Pure: no model, no network, no clock of its own. Everything it needs is an argument, which is what makes the
 * judgement in here testable without stubbing anything.
 */
import { distanceKm } from "../places/index.js";
import { budgetLevel, inSeason, monthsOf, type Budget } from "./taxonomy.js";
import { because, match, readingOf, weKnow, type Taste, type Level } from "./taste.js";
import type { Card, LatLon } from "./types.js";

/**
 * A DAY OF TRAVELLING IS NOT A DISTANCE. Nine thousand kilometres is one flight and one day; so is two thousand.
 * What costs a second day is the far side of the world, where there is a connection and a time zone to sleep off.
 * Charging this per kilometre — the obvious thing — makes every intercontinental trip impossible on paper and
 * quietly limits the whole catalogue to Europe.
 */
const KM_PER_EXTRA_DAY = 6000;
/** Nobody gets anywhere in less than this, even next door. */
const MIN_TRAVEL_DAYS = 1;
/** How much a plan prefers the nearer of two places it wants about equally. A nudge, on top of the rule below. */
const NEARNESS = 0.03;
/**
 * ONE LONG HAUL PER TRIP, unless the trip is long enough to earn a second.
 *
 * Charging travel in days is not enough on its own: three one-day sights in Egypt, Spain and Mexico cost only
 * four travel days, so a ten-day trip "affords" three continents. It is still a daft trip. Getting somewhere far
 * is what a holiday is for; crossing an ocean again in the middle of it is not, so after the first anchor a leg
 * may cost more than a day only on a trip of LONG_TRIP days or more.
 */
const LONG_TRIP = 21;
/** At most this many anchors from one country, so a "trip" is not three sides of the same island. */
const PER_COUNTRY = 2;
/** How far past their own level a card may sit and still be offered. One step, so a plan can stretch them a little. */
const TOLERANCE = 1;
/** More than this and it stops being a spine and starts being a coach tour. */
const ANCHORS_MAX = 3;
/** How far ahead we will look for the next time a window opens. */
const LOOK_AHEAD_MONTHS = 14;

const MS_DAY = 86_400_000;

export interface TripAsk {
  /** Where they are starting from. */
  from: LatLon;
  /** The day they leave, YYYY-MM-DD. */
  leaving: string;
  /** How many days they have, door to door. */
  days: number;
  /** A country they named, lower-case alpha-2. Without one, anywhere. */
  country?: string;
  /** Answers to the things we had to ask. Each one stops us asking again. */
  told?: { effort?: number; budget?: Budget };
}

export interface Anchor {
  card: Card;
  /** Days of the trip this one takes, on the ground. */
  days: number;
  /** Days of the trip spent getting to it from the last place (or from home, for the first). */
  travel: number;
  /** The day it has to be arranged by, when a clock is running. Null when you can turn up. */
  bookBy: string | null;
  /** Why this one, in a few words. */
  because: string;
}

/** A card they would want that is shut on these dates, and when it opens. */
export interface Later {
  card: Card;
  /** The first month it is at its best again, 1-12. */
  opens: number;
  /** YYYY-MM of that month. */
  when: string;
}

export type Plan =
  /** A spine. `spare` is the days left over, which is information: a plan that fills every hour is a bad plan. */
  | { ok: true; anchors: Anchor[]; days: number; spare: number }
  /** We do not know enough to be useful, and would rather ask than assume. */
  | { ok: false; reason: "ask"; ask: Level[] }
  /** Nothing they would want is open on these dates. The honest answer, with when to come back. */
  | { ok: false; reason: "not_now"; later: Later[] }
  /** Open, affordable, and still nothing fits — usually the trip is too short. */
  | { ok: false; reason: "nothing_fits"; why: string }
  /**
   * We could not work out where they are starting from. plan() never returns this — it is handed a point — but
   * Discover.trip does, because the server is only ever sent the NAME of an area and has to settle it itself
   * (tests/health-never.test.ts: no route takes a coordinate).
   */
  | { ok: false; reason: "unknown_home"; why: string };

const dayMs = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`);
const addDays = (iso: string, days: number): string => new Date(dayMs(iso) + days * MS_DAY).toISOString().slice(0, 10);
const monthOf = (iso: string): number => Number(iso.slice(5, 7));

/** Every month the trip touches, so a window that opens halfway through it still counts. */
function monthsTouched(leaving: string, days: number): number[] {
  const out = new Set<number>();
  for (let d = 0; d <= days; d += 1) out.add(monthOf(addDays(leaving, d)));
  return [...out];
}

const travelDays = (a: LatLon, b: LatLon): number =>
  MIN_TRAVEL_DAYS + Math.floor(distanceKm(a, b) / KM_PER_EXTRA_DAY);

/** The first month on or after `from` when this card is at its best again. */
function opensAt(card: Card, from: string): { opens: number; when: string } | null {
  for (let i = 0; i < LOOK_AHEAD_MONTHS; i += 1) {
    const d = new Date(dayMs(from));
    d.setUTCMonth(d.getUTCMonth() + i, 1);
    const month = d.getUTCMonth() + 1;
    if (inSeason(card.season, month)) return { opens: month, when: d.toISOString().slice(0, 7) };
  }
  return null;
}

/** How much this person would want this one. Their profile where we have it, our own editorial where we do not. */
function want(card: Card, taste: Taste | undefined): number {
  if (!taste) return card.wow * 0.7 + card.rarity * 0.3;
  const m = match(taste, card.tags);
  return m.score * m.sure + card.wow * 0.3;
}

/** What this person would want, in order, however impossible it is. Used for the plan and for the redirect. */
const wanted = (cards: readonly Card[], taste: Taste | undefined): Card[] =>
  [...cards].sort((a, b) => want(b, taste) - want(a, taste) || b.wow - a.wow);

/**
 * Why this one is in the plan. The profile's own words first, so a plan and the feed never explain the same card
 * differently — but never the SAME words twice in one plan, because three anchors all "because you keep culture"
 * reads as a system with one thought rather than three reasons.
 *
 * The fallbacks have to be TRUE of this card: "one of the few open then" was being said about Silfra, which is
 * open all year. A reason nobody can check is still a thing we said.
 */
function becauseOf(card: Card, taste: Taste | undefined, used: Set<string>): string {
  const months = monthsOf(card.season).length;
  const lead = card.detail.leadDays ?? 0;
  const tries = [
    taste ? because(taste, card.tags)?.replace(/^because /, "") ?? null : null,
    card.rarity >= 0.85 ? "almost nobody has heard of it" : null,
    months <= 4 ? "its window is only open for a few weeks" : null,
    lead >= 180 ? "the booking clock on it is already running" : null,
    card.wow >= 0.95 ? "it is one of the few we would cross the world for" : null,
    card.wow >= 0.88 ? "we rate it among the best we have written" : null,
  ].filter((w): w is string => Boolean(w));

  // Never the used one again, even when it is the only good reason: a plan that gives the same reason twice
  // reads as a system with one thought, and the blander line is at least a different fact.
  const fresh = tries.find((w) => !used.has(w)) ?? "it fits the time you have";
  used.add(fresh);
  return fresh;
}

export function plan(cards: readonly Card[], ask: TripAsk, taste?: Taste, now: Date = new Date()): Plan {
  const today = now.toISOString().slice(0, 10);
  const until = Math.max(0, Math.round((dayMs(ask.leaving) - dayMs(today)) / MS_DAY));

  // ---- what we do not know, and will not guess -------------------------------------------------
  const asking: Level[] = [];
  for (const level of ["effort", "budget"] as const) {
    if (ask.told?.[level] !== undefined) continue;
    if (!taste || !weKnow(taste, level)) asking.push(level);
  }
  if (asking.length) return { ok: false, reason: "ask", ask: asking };

  const effort = ask.told?.effort ?? readingOf(taste!, "effort").of;
  const budget = ask.told?.budget !== undefined ? budgetLevel(ask.told.budget) : readingOf(taste!, "budget").of;

  // ---- who is even in the running --------------------------------------------------------------
  const here = ask.country ? cards.filter((c) => c.country === ask.country) : cards;
  const affordable = here.filter((c) => c.effort <= effort + TOLERANCE && budgetLevel(c.budget) <= budget + TOLERANCE);
  if (affordable.length === 0) {
    return { ok: false, reason: "nothing_fits", why: "Nothing we have written is that easy or that cheap." };
  }

  const months = monthsTouched(ask.leaving, ask.days);
  const open = affordable.filter((c) => months.some((m) => inSeason(c.season, m)));

  // A SHUT WINDOW AND A TRIP TOO SHORT ARE DIFFERENT ANSWERS, and only the first one has a date attached. Telling
  // somebody "come back in November" when the real problem is that they have a week is the kind of wrong answer
  // that sounds helpful, so the season is asked about on its own, first.
  if (open.length === 0) {
    const later = wanted(affordable, taste)
      .map((card) => {
        const o = opensAt(card, ask.leaving);
        return o ? { card, ...o } : null;
      })
      .filter((l): l is Later => l !== null)
      .slice(0, 5);
    if (later.length) return { ok: false, reason: "not_now", later };
    return { ok: false, reason: "nothing_fits", why: "Nothing we have written is open on those dates." };
  }

  // The clock and the trip's own length: a card that cannot be booked in time is not a plan, it is a wish.
  const tooLate = open.filter((c) => (c.detail.leadDays ?? 0) > until);
  const bookable = open.filter((c) => (c.detail.leadDays ?? 0) <= until && (c.detail.days ?? 1) <= ask.days);

  if (bookable.length === 0) {
    const why = tooLate.length === open.length
      ? `Everything open on those dates had to be arranged further ahead than ${until} days.`
      : `Nothing open on those dates fits into ${ask.days} days.`;
    return { ok: false, reason: "nothing_fits", why };
  }

  // ---- the spine -------------------------------------------------------------------------------
  // Greedy, and the budget it spends is DAYS: each anchor costs the days it takes plus the days of getting to it
  // from wherever the last one left you. That is what stops two continents ending up in one week without a rule
  // about continents.
  const left = [...bookable];
  const said = new Set<string>();
  const anchors: Anchor[] = [];
  let at = ask.from;
  let spent = 0;

  while (anchors.length < ANCHORS_MAX) {
    // Re-ranked each time round, so that having chosen Namibia the plan leans toward what is near Namibia. A
    // nudge rather than a rule: a place somebody plainly wants still wins over a place that is merely close.
    const best = left
      .map((card) => ({ card, by: want(card, taste) - NEARNESS * travelDays(at, card.at) }))
      .sort((a, b) => b.by - a.by)
      .map(({ card }) => card)
      .find((card) => {
        const stay = card.detail.days ?? 1;
        const leg = travelDays(at, card.at);
        if (anchors.filter((a) => a.card.country === card.country).length >= PER_COUNTRY) return false;
        // The first anchor may be anywhere: that is the journey. After it, no second ocean on a short trip.
        if (anchors.length > 0 && leg > (ask.days >= LONG_TRIP ? 2 : 1)) return false;
        return spent + leg + stay + travelDays(card.at, ask.from) <= ask.days;
      });
    if (!best) break;

    const stay = best.detail.days ?? 1;
    const travel = travelDays(at, best.at);
    const lead = best.detail.leadDays;
    anchors.push({
      card: best,
      days: stay,
      travel,
      bookBy: lead ? addDays(ask.leaving, -lead) : null,
      because: becauseOf(best, taste, said),
    });
    spent += travel + stay;
    at = best.at;
    left.splice(left.indexOf(best), 1);
  }

  if (anchors.length === 0) {
    return { ok: false, reason: "nothing_fits", why: `Nothing open on those dates fits into ${ask.days} days.` };
  }

  const total = spent + travelDays(at, ask.from);
  return { ok: true, anchors, days: total, spare: Math.max(0, ask.days - total) };
}
