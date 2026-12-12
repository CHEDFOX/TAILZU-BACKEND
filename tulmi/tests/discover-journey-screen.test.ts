/**
 * THE WALKTHROUGH (experience/bots/screens/journey.ts), built pure from a ctx and data.
 *
 * Three of the four things it can show are NOT a trip — we would rather ask than guess, nothing is open then,
 * the clock has gone — and each has to read as an answer somebody can act on rather than as an empty page.
 */
import { describe, expect, it } from "vitest";

const { journeyPage } = await import("../src/experience/bots/screens/journey.js");
const { ctxFor } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");

type TripView = import("../src/experience/bots/screens/journey.js").TripView;

const card = (over: Record<string, unknown> = {}) => ({
  slug: "deadvlei", title: "Sunrise on trees dead nine hundred years", where: "Namib-Naukluft, Namibia",
  hook: "Black skeletons on white clay.", tags: ["desert"], budget: "premium", effort: 3,
  photos: [{ url: "/photos/deadvlei.jpg", tile: "/photos/tile/deadvlei.jpg", alt: "dead trees", credit: "Illustration · x" }],
  origin: "ours" as const, ...over,
});

const stop = (over: Record<string, unknown> = {}) => ({
  name: "Solitaire", where: "Khomas, Namibia", note: "Apple pie in the middle of nowhere; everyone stops", off: 12,
  said: { text: "We stopped at Solitaire for the apple pie and it was genuinely the best of the trip.", host: "reddit.com", url: "https://reddit.com/x", at: "2026-08-02" },
  ...over,
});

const trip = (over: Partial<Extract<TripView, { ok: true }>> = {}): TripView => ({
  ok: true, days: 9, spare: 5, found: 1,
  steps: [
    { kind: "leg", from: "home", to: "Deadvlei", km: 8700, days: 2, stops: [stop()] },
    { kind: "stay", card: card(), days: 2, because: "you keep empty places", bookBy: null,
      conditions: { note: "June mornings are near freezing on the pan and the light goes hard by nine.", from: [] },
      voices: [{ note: "Go in on the first gate opening", kind: "timing", said: "we were on the pan by 6", host: "reddit.com", url: "https://reddit.com/y", at: "2026-07-01" }] },
    { kind: "leg", from: "Deadvlei", to: "home", km: 8700, days: 2, stops: [] },
  ],
  ...over,
});

const at = (v: TripView | undefined) => JSON.stringify(journeyPage(ctxFor(SCREENS.travelTrip, "phone"), v));

describe("walking somebody through a trip", () => {
  it("runs in the order they travel it: road, place, road", () => {
    const out = at(trip());
    expect(out.indexOf("HOME → DEADVLEI")).toBeLessThan(out.indexOf("Sunrise on trees"));
    expect(out.indexOf("Sunrise on trees")).toBeLessThan(out.indexOf("DEADVLEI → HOME"));
  });

  it("gives a stop the words of whoever stopped there, and where they wrote them", () => {
    const out = at(trip());
    expect(out).toContain("Solitaire");
    expect(out).toContain("best of the trip");
    expect(out).toContain("reddit.com · 2026-08-02");
    expect(out).toContain("12 km off");
  });

  it("says a leg is empty rather than inventing something to fill it", () => {
    // The legs with four stops are only worth reading because the empty ones say they are empty.
    expect(at(trip())).toContain("it is a travel day");
  });

  it("says what the month is like there, not what the place is like in general", () => {
    const out = at(trip());
    expect(out).toContain("WHAT IT IS LIKE THEN");
    expect(out).toContain("near freezing on the pan");
  });

  it("leads with what makes it not generic", () => {
    expect(at(trip())).toContain("1 stop on the way that people make a point of recommending");
    expect(at(trip({ found: 0 }))).not.toContain("make a point of recommending");
  });

  it("carries the booking clock where one is running", () => {
    const soon = trip();
    (soon as Extract<TripView, { ok: true }>).steps[1] = { ...(soon as Extract<TripView, { ok: true }>).steps[1]!, bookBy: "2027-04-28" } as never;
    expect(at(soon)).toContain("book by 2027-04-28");
  });
});

describe("the three answers that are not a trip", () => {
  it("asks, in words a person can answer, and says why it is asking", () => {
    const out = at({ ok: false, reason: "ask", ask: ["effort", "budget"] });
    expect(out).toContain("rather ask than guess");
    expect(out).toContain("have to train for");
    expect(out).toContain("what are you spending");
    expect(out).not.toContain("effort"); // a field name is not a question
  });

  it("says when to come instead, with the month in words", () => {
    const out = at({ ok: false, reason: "not_now", later: [{ when: "2027-11", opens: 11, card: card({ title: "The morning the butterflies lift" }) }] });
    expect(out).toContain("Not on those dates");
    expect(out).toContain("November");
    expect(out).toContain("The morning the butterflies lift");
  });

  it("says plainly when nothing fits, rather than showing an empty trip", () => {
    expect(at({ ok: false, reason: "nothing_fits", why: "Nothing open on those dates fits into 5 days." }))
      .toContain("fits into 5 days");
  });

  it("survives being given nothing at all", () => {
    expect(at(undefined)).toContain("could not put a trip together");
  });
});
