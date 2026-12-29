/**
 * THE TRIP PLANNER (src/discover/plan.ts), against the real catalogue.
 *
 * Fixtures would prove the arithmetic; the real cards prove the product. Everything here turns on data that is
 * actually in the catalogue — Son Doong's year-long wait, the monarchs being a winter thing, the Snowman Trek
 * being twenty-five days — so a card edited into nonsense fails a test rather than quietly ships a bad plan.
 */
import { describe, expect, it } from "vitest";

const { plan } = await import("../src/discover/plan.js");
const { CURATED } = await import("../src/discover/catalog.js");
const { judge } = await import("../src/discover/bar.js");
const { emptyTaste, fold, told } = await import("../src/discover/taste.js");

/** What the feed may draw on, which is what a plan may draw on. */
const CARDS = CURATED.filter((c) => judge(c, CURATED).ok);

const LONDON = { lat: 51.5072, lon: -0.1276 };
const NOW = new Date("2026-12-10T00:00:00.000Z");
const at = NOW.toISOString();

/** Somebody who has told us, by keeping things, that they will work hard and spend. */
const hardAndRich = () => {
  let t = emptyTaste(at);
  for (const _ of [1, 2, 3, 4, 5]) {
    t = fold(t, { tags: ["adventure", "nature"], weight: 3, at, levels: { effort: 5, budget: 4 } });
  }
  return t;
};

const easyAndCheap = () => {
  let t = emptyTaste(at);
  for (const _ of [1, 2, 3, 4, 5]) {
    t = fold(t, { tags: ["culture", "food"], weight: 3, at, levels: { effort: 1, budget: 1 } });
  }
  return t;
};

const ask = (over: Partial<Parameters<typeof plan>[1]> = {}) => ({
  from: LONDON, leaving: "2027-03-01", days: 14, ...over,
});

describe("asking only about what it cannot know", () => {
  it("asks about both levels when it has watched nobody do anything", () => {
    const out = plan(CARDS, ask(), emptyTaste(at), NOW);
    expect(out.ok).toBe(false);
    if (out.ok || out.reason !== "ask") throw new Error("expected to be asked");
    expect(out.ask).toEqual(["effort", "budget"]);
  });

  it("asks about neither once their keeps have answered, which is the whole point", () => {
    const out = plan(CARDS, ask(), hardAndRich(), NOW);
    expect(out.ok || (out as { reason: string }).reason).not.toBe("ask");
  });

  it("asks about only the one it is short of", () => {
    const half = told(emptyTaste(at), "effort", 3, at);
    const out = plan(CARDS, ask(), half, NOW);
    if (out.ok || out.reason !== "ask") throw new Error("expected to be asked");
    expect(out.ask).toEqual(["budget"]);
  });

  it("stops asking the moment it is told, without writing it down first", () => {
    const out = plan(CARDS, ask({ told: { effort: 4, budget: "premium" } }), emptyTaste(at), NOW);
    expect(out.ok || (out as { reason: string }).reason).not.toBe("ask");
  });
});

describe("the season, which is the thing other planners get wrong", () => {
  it("will not build a trip to the monarchs in June — it says when to come instead", () => {
    // Michoacán is November to March. A planner that serves second best here is the one being dishonest.
    const june = plan(
      CARDS.filter((c) => c.slug === "monarch-michoacan"),
      ask({ leaving: "2027-06-10", days: 10, told: { effort: 3, budget: "moderate" } }),
      undefined, NOW,
    );
    expect(june.ok).toBe(false);
    if (june.ok || june.reason !== "not_now") throw new Error("expected not_now");
    expect(june.later[0]!.card.slug).toBe("monarch-michoacan");
    expect(june.later[0]!.opens).toBe(11);
    expect(june.later[0]!.when).toBe("2027-11");
  });

  it("builds it happily in January", () => {
    const jan = plan(
      CARDS.filter((c) => c.slug === "monarch-michoacan"),
      ask({ leaving: "2027-01-10", days: 10, told: { effort: 3, budget: "moderate" } }),
      undefined, NOW,
    );
    expect(jan.ok).toBe(true);
    if (!jan.ok) return;
    expect(jan.anchors[0]!.card.slug).toBe("monarch-michoacan");
  });

  it("counts a window that opens part-way through the trip", () => {
    // Leaving late October for three weeks reaches November, and the monarchs with it.
    const out = plan(
      CARDS.filter((c) => c.slug === "monarch-michoacan"),
      ask({ leaving: "2027-10-25", days: 21, told: { effort: 3, budget: "moderate" } }),
      undefined, NOW,
    );
    expect(out.ok).toBe(true);
  });
});

describe("the booking clock", () => {
  it("refuses Son Doong for next month, because the waiting list is over a year", () => {
    const soon = plan(
      CARDS.filter((c) => c.slug === "son-doong"),
      ask({ leaving: "2027-01-15", days: 14, told: { effort: 5, budget: "luxury" } }),
      undefined, NOW,
    );
    expect(soon.ok).toBe(false);
  });

  it("allows it with eighteen months' notice, and says the day it must be booked by", () => {
    const ahead = plan(
      CARDS.filter((c) => c.slug === "son-doong"),
      ask({ leaving: "2028-06-01", days: 14, told: { effort: 5, budget: "luxury" } }),
      undefined, NOW,
    );
    expect(ahead.ok).toBe(true);
    if (!ahead.ok) return;
    const a = ahead.anchors[0]!;
    expect(a.card.slug).toBe("son-doong");
    expect(a.bookBy).toBe("2027-04-28"); // 400 days before departure
  });

  it("leaves bookBy null where you can simply turn up", () => {
    const out = plan(
      CARDS.filter((c) => c.slug === "kolmanskop"),
      ask({ leaving: "2027-06-01", days: 7, told: { effort: 2, budget: "budget" } }),
      undefined, NOW,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.anchors[0]!.bookBy).toBeNull();
  });
});

describe("how far is too far, charged in days", () => {
  it("will not put a fortnight's worth of travel into one week", () => {
    const week = plan(CARDS, ask({ days: 7, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
    if (!week.ok) return;
    // whatever it chose, the days it says it needs must fit in the days it was given
    expect(week.days).toBeLessThanOrEqual(7);
  });

  it("never claims to need more days than the trip has, however long the trip", () => {
    for (const days of [5, 10, 21, 40]) {
      const out = plan(CARDS, ask({ days, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
      if (!out.ok) continue;
      expect({ days, needs: out.days <= days }).toEqual({ days, needs: true });
      expect(out.spare).toBe(days - out.days);
    }
  });

  it("refuses the Snowman Trek inside a fortnight, because it is twenty-five days", () => {
    const out = plan(
      CARDS.filter((c) => c.slug === "snowman-trek"),
      ask({ leaving: "2027-09-20", days: 14, told: { effort: 5, budget: "luxury" } }),
      undefined, NOW,
    );
    expect(out.ok).toBe(false);
    if (out.ok || out.reason !== "nothing_fits") throw new Error("expected nothing_fits");
    expect(out.why).toContain("14 days");
  });
});

describe("a trip that makes sense on a map", () => {
  const legs = (anchors: Array<{ travel: number }>) => anchors.slice(1).map((a) => a.travel);

  it("crosses one ocean on a short trip, not three", () => {
    // Charging travel in days is not enough on its own: three one-day sights in Egypt, Spain and Mexico cost
    // only four travel days, so a ten-day trip "affords" three continents. It is still a daft trip.
    for (const taste of [easyAndCheap(), hardAndRich()]) {
      const out = plan(CARDS, ask({ days: 10 }), taste, NOW);
      if (!out.ok) continue;
      for (const leg of legs(out.anchors)) expect({ days: 10, leg }).toEqual({ days: 10, leg: 1 });
    }
  });

  it("allows a second long haul once the trip is long enough to earn it", () => {
    const out = plan(CARDS, ask({ days: 28, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
    if (!out.ok) return;
    for (const leg of legs(out.anchors)) expect(leg).toBeLessThanOrEqual(2);
  });

  it("never puts three of one country in a trip", () => {
    for (const days of [10, 21, 30]) {
      const out = plan(CARDS, ask({ days, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
      if (!out.ok) continue;
      const seen: Record<string, number> = {};
      for (const a of out.anchors) seen[a.card.country] = (seen[a.card.country] ?? 0) + 1;
      expect(Math.max(...Object.values(seen))).toBeLessThanOrEqual(2);
    }
  });
});

describe("why each one is there", () => {
  it("never gives the same reason twice in one plan", () => {
    // Three anchors all "because you keep culture" reads as a system with one thought, not three reasons.
    for (const taste of [easyAndCheap(), hardAndRich()]) {
      for (const days of [10, 21, 30]) {
        const out = plan(CARDS, ask({ days }), taste, NOW);
        if (!out.ok || out.anchors.length < 2) continue;
        const said = out.anchors.map((a) => a.because);
        expect({ days, unique: new Set(said).size }).toEqual({ days, unique: said.length });
      }
    }
  });

  it("does not claim a window is narrow when the place is open all year", () => {
    // Silfra is diveable in every month; it was being sold as "one of the few open then".
    const out = plan(
      CARDS.filter((c) => c.slug === "silfra"),
      ask({ leaving: "2027-02-01", days: 7, told: { effort: 4, budget: "premium" } }),
      undefined, NOW,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.anchors[0]!.because).not.toContain("window");
    expect(out.anchors[0]!.because).not.toContain("few");
  });
});

describe("how hard and how dear", () => {
  it("does not send somebody who keeps easy, cheap places up a glacier", () => {
    const out = plan(CARDS, ask({ days: 21 }), easyAndCheap(), NOW);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    for (const a of out.anchors) {
      expect({ slug: a.card.slug, effort: a.card.effort <= 2 }).toEqual({ slug: a.card.slug, effort: true });
      expect({ slug: a.card.slug, budget: a.card.budget }).not.toEqual({ slug: a.card.slug, budget: "luxury" });
    }
  });

  it("keeps to a country when one is named", () => {
    const out = plan(CARDS, ask({ days: 21, country: "is", told: { effort: 4, budget: "premium" } }), undefined, NOW);
    if (!out.ok) return;
    for (const a of out.anchors) expect(a.card.country).toBe("is");
  });
});

describe("what a plan actually says", () => {
  it("gives a spine of a few anchors, not an itinerary of everything", () => {
    const out = plan(CARDS, ask({ days: 30, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.anchors.length).toBeGreaterThan(0);
    expect(out.anchors.length).toBeLessThanOrEqual(3);
  });

  it("says why each one is there, in the same words the feed would use", () => {
    const out = plan(CARDS, ask({ days: 21, told: { effort: 5, budget: "luxury" } }), hardAndRich(), NOW);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    for (const a of out.anchors) expect(a.because.length).toBeGreaterThan(5);
  });

  it("charges getting there as well as being there", () => {
    const out = plan(
      CARDS.filter((c) => c.slug === "deadvlei"),
      ask({ leaving: "2027-06-01", days: 14, told: { effort: 4, budget: "premium" } }),
      undefined, NOW,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // London to the Namib is a long way: the travel cannot be free
    expect(out.anchors[0]!.travel).toBeGreaterThan(1);
    expect(out.days).toBeGreaterThan(out.anchors[0]!.days);
  });
});
