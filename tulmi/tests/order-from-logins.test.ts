import { describe, expect, it } from "vitest";
import { readOrderAsk } from "../src/sites/history/ask.js";
import { planFromLogins, planLine } from "../src/sites/history/plan.js";

describe("an order with nothing named, and no orders read yet (plan.ts planFromLogins)", () => {
  it("hears an order that names nothing", () => {
    for (const m of ["i want you to order something for me", "order something for me", "can you order for me", "kuch order karo"]) expect(readOrderAsk(m), m).not.toBeNull();
    for (const m of ["order these names alphabetically", "where is my order", "can you order a cab"]) expect(readOrderAsk(m), m).toBeNull();
  });

  it("opens the site they are signed in to, and asks what they would like", () => {
    const opts = planFromLogins(["swiggy.com"], readOrderAsk("order something for me")!);
    expect(opts).toHaveLength(1);
    expect(opts[0]!.url).toBe("https://www.swiggy.com/");
    expect(opts[0]!.search).toBe(true);
    expect(planLine(opts)).toContain("What would you like?");
  });

  it("opens the site's search for a dish they named", () => {
    const opts = planFromLogins(["swiggy.com"], readOrderAsk("order biryani for me")!);
    expect(opts[0]!.url).toBe("https://www.swiggy.com/search?query=biryani");
    expect(planLine(opts)).toContain("biryani on Swiggy");
  });

  it("takes a site of the kind asked for, and nothing when there is none", () => {
    expect(planFromLogins(["amazon.in", "swiggy.com"], readOrderAsk("order food for me")!)[0]!.site).toBe("swiggy.com");
    expect(planFromLogins([], readOrderAsk("order food for me")!)).toEqual([]);
  });
});

describe("picks before anything is known of them (plan.ts starterPicks)", async () => {
  const { starterPicks } = await import("../src/sites/history/plan.js");
  const NIGHT = Date.UTC(2026, 10, 30, 14, 30); // 8 pm IST
  it("gives three for the hour, never a question; veg keeps them veg", () => {
    const any = starterPicks(["swiggy.com"], readOrderAsk("what should I eat")!, NIGHT, 330);
    expect(any).toHaveLength(3);
    expect(any[0]!.url).toContain("swiggy.com/search?query=");
    expect(planLine(any)).toContain("first guess for dinner");
    const veg = starterPicks(["swiggy.com"], readOrderAsk("order something veg for me")!, NIGHT, 330);
    expect(veg.map((o) => o.place)).toEqual(["Paneer butter masala", "Veg biryani", "Dal makhani"]);
    expect(planLine(veg)).toContain("all veg");
  });
  it("a dish they named is still the search for it", () => {
    expect(starterPicks(["swiggy.com"], readOrderAsk("order biryani for me")!, NIGHT, 330)[0]!.place).toBe("biryani");
  });
});
