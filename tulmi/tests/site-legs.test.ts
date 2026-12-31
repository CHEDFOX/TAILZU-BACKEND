/** Which sites a bot's site_do is about (bots/siteLegs.ts): all of them signed in to, and the right account, before a button is offered. */
import { describe, expect, it } from "vitest";
import { siteLegs } from "../src/bots/siteLegs.js";

const A = "cccccccc-0000-4000-8000-000000000003", B = "cccccccc-0000-4000-8000-000000000004";
const LOGINS = [{ site: "swiggy.com" }, { site: "amazon.in", accounts: [{ id: "first", who: "Asha", using: true }, { id: A, who: "Rahul", using: false }, { id: B, who: "Rahul Work", using: false }] }];
const is = (w: string, s: string): boolean => s.startsWith(w.toLowerCase());
const legs = (a: Record<string, unknown>) => siteLegs(a, LOGINS, is);

describe("siteLegs", () => {
  it("one site, and one after another", () => {
    expect(legs({ site: "Swiggy", task: "Cancel it" })).toEqual({ legs: [{ site: "swiggy.com", task: "Cancel it" }] });
    expect(legs({ site: "swiggy", task: "Look", then: [{ site: "amazon", task: "Order it" }] })).toEqual({ legs: [{ site: "swiggy.com", task: "Look" }, { site: "amazon.in", task: "Order it" }] });
  });
  it("one they are not signed in to anywhere in it stops all of it, before anything starts", () => {
    expect(legs({ site: "swiggy", task: "Look", then: [{ site: "zepto", task: "Order it" }] })).toEqual({ say: expect.stringContaining("not signed in to zepto") });
    for (const bad of [{}, { site: "" }, { site: 7 }, { site: "swiggy", then: [null] }]) expect(legs(bad)).toHaveProperty("say");
  });
  it("an account they named is that one; two it could be are asked about; the one in use needs no naming", () => {
    expect(legs({ site: "amazon", task: "Reorder", account: "work" })).toEqual({ legs: [{ site: "amazon.in", task: "Reorder", account: B }] });
    expect(legs({ site: "amazon", task: "Reorder", account: "rahul" })).toEqual({ say: "Ask which account on amazon.in: Asha, Rahul, Rahul Work." });
    expect(legs({ site: "amazon", task: "Reorder", account: "Asha" })).toEqual({ legs: [{ site: "amazon.in", task: "Reorder" }] });
    expect(legs({ site: "swiggy", task: "Look", account: "whoever" })).toEqual({ legs: [{ site: "swiggy.com", task: "Look" }] });
  });
  it("at most three after the first", () => {
    const got = legs({ site: "swiggy", task: "a", then: Array.from({ length: 9 }, () => ({ site: "swiggy", task: "b" })) });
    expect("legs" in got && got.legs).toHaveLength(4);
  });
});
