/**
 * TIME, FOR SHOPPING AND FOR WHAT A SITE SAYS ABOUT SOMEBODY (src/sites/research/time.ts; history/portrait.ts activityOf;
 * history/taste/features.ts seasonOf). By rules, on their own clock.
 */
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";

const T = await import("../src/sites/research/time.js");
const { whenOf, briefFor } = await import("../src/sites/research/brief.js");
const { shortlist, ruleWhy } = await import("../src/sites/research/rank.js");
const { judgeUser } = await import("../src/sites/research/reviews.js");
const { candidatesFrom } = await import("../src/sites/research/candidates.js");
const { portraitOf, portraitLines } = await import("../src/sites/history/portrait.js");
const { seasonOf } = await import("../src/sites/history/taste/features.js");
const { planOrder } = await import("../src/sites/history/plan.js");
const { readOrderAsk } = await import("../src/sites/history/ask.js");
import type { Brief, Candidate } from "../src/sites/research/types.js";
import type { SiteOrder } from "../src/sites/history/types.js";

const IST = 330;
// Sunday 20 December 2026, 3 pm, on their clock.
const NOW = Date.UTC(2026, 11, 20, 15, 0) - IST * 60_000;
const WHEN = whenOf(NOW, IST);
const shop = (x: Partial<Brief> = {}): Brief => ({ site: "amazon.in", kind: "shopping", want: "phone charger", likes: [], musts: [], when: WHEN, ...x });

describe("by when they need it", () => {
  it("reads today, tomorrow, a weekday, a date, the weekend, a few days, on their calendar", () => {
    expect(WHEN).toMatchObject({ date: "2026-12-20", day: 0 });
    expect(T.needByFrom("a charger today", WHEN)).toMatchObject({ days: 0 });
    expect(T.needByFrom("need it urgently", WHEN)).toMatchObject({ days: 0 });
    expect(T.needByFrom("by tomorrow please", WHEN)).toMatchObject({ days: 1 });
    expect(T.needByFrom("before friday", WHEN)).toMatchObject({ days: 5 });
    expect(T.needByFrom("by 24th dec", WHEN)).toMatchObject({ days: 4 });
    expect(T.needByFrom("by 2 jan", WHEN)).toMatchObject({ days: 13 });
    expect(T.needByFrom("within 3 days", WHEN)).toMatchObject({ days: 3 });
    expect(T.needByFrom("for the weekend", whenOf(Date.UTC(2026, 11, 16, 12) - IST * 60_000, IST))).toMatchObject({ days: 3 });
    expect(T.needByFrom("a phone charger", WHEN)).toBeUndefined();
  });

  it("is not part of the thing: \"a phone charger by tomorrow\" is a phone charger, needed tomorrow", () => {
    const words = "order a phone charger by tomorrow";
    const b = briefFor({ site: "amazon.in", ask: readOrderAsk(words)!, words, orders: [], when: WHEN });
    expect(b.want).toBe("phone charger");
    expect(b.by).toMatchObject({ days: 1 });
  });
});

describe("when a thing arrives, from what the page wrote", () => {
  it("reads minutes, today, tomorrow, a weekday, a date, a number of days; nothing else", () => {
    expect(T.arrivalDays("Delivery in 10 minutes", WHEN)).toBe(0);
    expect(T.arrivalDays("Get it Today 9 PM", WHEN)).toBe(0);
    expect(T.arrivalDays("Get it by Tomorrow", WHEN)).toBe(1);
    expect(T.arrivalDays("FREE delivery Wed, 23 Dec", WHEN)).toBe(3);
    expect(T.arrivalDays("Delivery by Dec 28", WHEN)).toBe(8);
    expect(T.arrivalDays("Arrives in 4-6 days", WHEN)).toBe(4);
    expect(T.arrivalDays("Get it by Thursday", WHEN)).toBe(4);
    expect(T.arrivalDays("Bestseller", WHEN)).toBeUndefined();
    expect(T.arrivalDays(undefined, WHEN)).toBeUndefined();
  });

  it("is held to the page: copied words not on it are dropped", () => {
    const page = { text: "Ambrane 65W Charger ₹1,299 4.4 Get it by Tomorrow. Portronics Charger ₹999", links: [], images: [] };
    const got = candidatesFrom({ candidates: [
      { name: "Ambrane 65W Charger", arrives: "Get it by Tomorrow" },
      { name: "Portronics Charger", arrives: "Get it by Tomorrow 6 AM" },
    ] }, page, "amazon.in");
    expect(got[0]!.arrives).toBe("Get it by Tomorrow");
    expect(got[1]!.arrives).toBeUndefined();
  });
});

describe("shopping, ranked for when they need it", () => {
  const c: Candidate[] = [
    { name: "Charger", by: "Slow Co", rating: 4.5, ratings: 5000, arrives: "FREE delivery Sat, 26 Dec" },
    { name: "Charger", by: "Quick Co", rating: 4.3, ratings: 5000, arrives: "Get it by Tomorrow" },
  ];
  it("needed tomorrow: what cannot come by then drops behind, however rated", () => {
    expect(shortlist(shop({ by: { days: 1, said: "tomorrow" } }), c, 2)[0]!.by).toBe("Quick Co");
  });
  it("needed whenever: the better rated still leads, and the reason says when it comes", () => {
    expect(shortlist(shop(), c, 2)[0]!.by).toBe("Slow Co");
    expect(ruleWhy(shop(), c[1]!, "Amazon")).toContain("It can come tomorrow.");
  });
  it("quick commerce's minutes are today", () => {
    expect(ruleWhy(shop({ site: "blinkit.com" }), { name: "Milk", mins: 10 }, "Blinkit")).toContain("It can come today.");
  });
  it("the judge is told the date, by when it is needed, what is coming up, and when each arrives", () => {
    const u = judgeUser(shop({ by: { days: 5, said: "before friday" } }), c, [], "Amazon");
    expect(u).toContain("- When: Sunday 20 December, 3:00 pm, buying now");
    expect(u).toContain("- Needed by: by Friday (in 5 days)");
    expect(u).toContain("- Coming up: Christmas (25 Dec, in 5 days)");
    expect(u).toContain("arrives: ");
  });
  it("names only fixed-date days, within two weeks", () => {
    expect(T.upcoming(WHEN)).toEqual(["Christmas (25 Dec, in 5 days)", "New Year (1 Jan, in 12 days)"]);
    expect(T.upcoming(whenOf(Date.UTC(2026, 5, 10, 12), IST))).toEqual([]);
  });
});

const order = (local: string, place: string, item: string, total = 300, site = "swiggy.com"): SiteOrder =>
  ({ key: `${local}|${place}|${item}`, site, place, items: [{ name: item, qty: 1 }], total, local, seenAt: 0 });

describe("what they have been doing on a site, period by period", () => {
  const orders = [
    order("2026-12-19T23:40", "Meghana Foods", "Chicken Biryani", 420), order("2026-12-18T23:10", "Meghana Foods", "Chicken Biryani", 420),
    order("2026-12-14T23:55", "Pizza Hut", "Margherita", 350), order("2026-12-13T22:50", "Meghana Foods", "Raita", 80),
    order("2026-12-06T13:10", "Truffles", "Burger", 300), order("2026-11-28T20:30", "Truffles", "Burger", 300),
    order("2026-11-15T20:10", "Empire", "Ghee Rice", 250), order("2026-11-08T21:00", "Empire", "Kebab", 260), order("2026-10-25T20:00", "Empire", "Kebab", 260),
  ];
  const p = portraitOf("swiggy.com", orders, NOW, undefined, IST);

  it("the last week, then each month newest first: how many, how much, what mostly, when, against the month before", () => {
    expect(p.activity!.periods.map((x) => x.label)).toEqual(["Last 7 days", "This month", "November", "October"]);
    expect(p.activity!.periods[0]).toEqual({ label: "Last 7 days", orders: 3, spend: 1190, mostly: ["Chicken Biryani ×2", "Margherita"], when: "mostly late at night" });
    expect(p.activity!.periods[1]).toMatchObject({ orders: 5, change: "up from 3 in November" });
    expect(p.activity!.periods[2]).toMatchObject({ when: "mostly dinner, on weekends" });
  });

  it("what has changed lately, in plain sentences", () => {
    expect(p.activity!.lately).toEqual([
      "You've been ordering more lately: 6 in the last 30 days, up from 3.",
      "You've spent ₹1,870 in the last 30 days, against ₹770 the month before.",
      "Lately it's mostly late at night, where before it was dinner.",
      "New lately: Meghana Foods, 3 times already.",
    ]);
  });

  it("a quiet spell is said as one; a shop's times are said as a shop's", () => {
    const quiet = portraitOf("swiggy.com", [order("2026-10-02T20:00", "Empire", "Kebab")], NOW, undefined, IST);
    expect(quiet.activity!.lately).toEqual(["Nothing here since 2 Oct 2026, 11 weeks ago."]);
    const shopOrders = ["2026-12-19T23:10", "2026-12-17T23:30", "2026-12-15T23:45"].map((l, i) => order(l, "Amazon", `Thing ${i}`, 500, "amazon.in"));
    expect(portraitOf("amazon.in", shopOrders, NOW, undefined, IST).activity!.periods[0]!.when).toBe("mostly late at night");
  });

  it("the bot is told the newest periods and what has changed", () => {
    const lines = portraitLines(p);
    expect(lines).toContain("Last 7 days: 3 orders, ₹1,190, mostly Chicken Biryani ×2, Margherita, mostly late at night.");
    expect(lines).toContain("You've been ordering more lately: 6 in the last 30 days, up from 3.");
  });
});

describe("what this time of year brings round", () => {
  const nowLocal = "2026-12-20T15:00";
  const shopOrder = (local: string, item: string) => order(local, "Brand", item, 900, "amazon.in");

  it("what they bought around now last year and not since; not what they buy all year", () => {
    const got = seasonOf([
      shopOrder("2025-12-12T20:00", "Woollen Gloves"),
      shopOrder("2025-12-18T20:00", "Detergent"), shopOrder("2026-06-01T20:00", "Detergent"),
      shopOrder("2025-06-10T20:00", "Raincoat"),
    ], nowLocal);
    expect(got.map((x) => x.name)).toEqual(["Woollen Gloves"]);
  });

  it("is offered, once, with what is due, labelled for the time of year", () => {
    const histories = [{ site: "amazon.in", orders: [shopOrder("2025-12-12T20:00", "Woollen Gloves"), shopOrder("2026-11-01T20:00", "Phone Case")] }];
    const options = planOrder(histories as never, { usual: false, last: false, want: [] }, NOW, IST);
    const seasonal = options.find((x) => x.why === "You bought this around this time last year");
    expect(seasonal?.items[0]!.name).toBe("Woollen Gloves");
  });
});

describe("the site's page shows it", () => {
  it("\"Your activity on Swiggy\": what has changed lately, then each period", async () => {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
    const { walk } = await import("../src/experience/bots/lint.js");
    const orders = [
      order("2026-12-19T23:40", "Meghana Foods", "Chicken Biryani", 420), order("2026-12-18T23:10", "Meghana Foods", "Chicken Biryani", 420),
      order("2026-11-15T20:10", "Empire", "Ghee Rice", 250),
    ];
    const portrait = portraitOf("swiggy.com", orders, NOW, undefined, IST);
    const calls: Array<{ method: string; path: string }> = [];
    const s = await buildBotsScreen({
      screenId: "bots.site.portrait", client: "phone", params: { site: "swiggy.com" }, tzOffsetMinutes: IST, user: { id: "u1", name: "A" },
      can: new Set(["BotsKit", "SiteView"]), desk: { pages: false, notes: false },
    } as never, fakeDeps({ api: { [`GET /v1/botsapp/bots/sites/portrait/swiggy.com?tz=${IST}`]: { portrait } }, calls }));
    const words = walk(s.root!).filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? ""));
    expect(calls.some((c) => c.path === `/v1/botsapp/bots/sites/portrait/swiggy.com?tz=${IST}`)).toBe(true);
    expect(words).toEqual(expect.arrayContaining(["Your activity on Swiggy", "Last 7 days", "This month", "November", "2 orders · ₹840", "Mostly Chicken Biryani ×2 · mostly late at night", "Up from 1 in November"]));
  });
});
