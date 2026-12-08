/**
 * THE MAP OF A SITE (docs/sites.md "The map of a site"; src/sites/map.ts).
 *
 *   a link is a place only by the site's own words and path, on the site's own host, https only
 *   the phone gathers, the server decides: the block it writes is taken off the words and judged again
 *   the map is kept with the login, grows page by page, and a bot is told it in the least room
 */
import { describe, expect, it } from "vitest";
import { MAP_PLACES, mergePlaces, namesSite, NAV_END, NAV_START, placeOf, placesFrom, placesOf, placesTold, splitNav } from "../src/sites/map.js";
import { findOrdersPage } from "../src/sites/ordersPage.js";
import { historyRead } from "../src/sites/history/phone.js";
import { lookLines } from "../src/bots/look.js";

const SITE = "shop.example";
const L = (label: string, path: string, host = SITE) => ({ label, href: `https://${host}${path}` });
const HOME = [L("Cart", "/cart"), L("Wishlist", "/wishlist"), L("My Account", "/account"), L("Help Centre", "/help"), L("Terms of use", "/terms"), L("Men's shirts and trousers for the whole season, shop now", "/men"), L("Offers", "/offers"), L("Sell on Shop", "/sell")];
const ACCOUNT = [L("Your Orders", "/account/orders"), L("Saved Addresses", "/account/addresses"), L("Saved Cards", "/account/payments"), L("Returns & Refunds", "/returns"), L("Track Order", "/track-order"), L("Notifications", "/account/notifications"), L("Subscriptions", "/account/subscriptions")];

describe("which place a link opens", () => {
  it("reads the site's own words and path", () => {
    expect(placeOf("Cart", "https://shop.example/cart", SITE)).toMatchObject({ kind: "cart", sure: 2 });
    expect(placeOf("Saved Addresses", "https://www.shop.example/account/addresses?x=1", SITE)).toMatchObject({ kind: "addresses", url: "https://www.shop.example/account/addresses?x=1" });
    expect(placeOf("Returns & Refunds", "https://shop.example/r", SITE)?.kind).toBe("returns");
    expect(placeOf("Contact us", "https://shop.example/c", SITE)?.kind).toBe("help");
  });

  it("never a link off the site, over http, the small print, a line of prose, or a link with no words", () => {
    expect(placeOf("Cart", "https://evil.example/cart", SITE)).toBeNull();
    expect(placeOf("Cart", "https://shop.example.evil.net/cart", SITE)).toBeNull();
    expect(placeOf("Cart", "http://shop.example/cart", SITE)).toBeNull();
    expect(placeOf("Privacy policy", "https://shop.example/privacy", SITE)).toBeNull();
    expect(placeOf("Help with our terms", "https://shop.example/terms", SITE)).toBeNull();
    expect(placeOf("Add three shirts to your cart today and save on the lot", "https://shop.example/cart", SITE)).toBeNull();
    expect(placeOf("", "https://shop.example/cart", SITE)).toBeNull();
    expect(placeOf("OnePlus phones", "https://shop.example/oneplus", SITE)).toBeNull();
  });

  it("gives one place a kind, the surest and then the shortest, with their orders by the orders rules", () => {
    const got = placesOf([...HOME, ...ACCOUNT, L("Cart (2)", "/checkout/cart/view")], SITE);
    expect(got.map((p) => p.kind)).toEqual(["orders", "account", "cart", "saved", "addresses", "payments", "returns", "track", "offers", "membership", "settings", "help"]);
    expect(got.find((p) => p.kind === "cart")!.url).toBe("https://shop.example/cart");
    expect(got.find((p) => p.kind === "orders")!.url).toBe("https://shop.example/account/orders");
  });
});

describe("the map grows and is read back with care", () => {
  it("a page adds what it shows, and a place found again takes the newer address", () => {
    const first = placesOf(HOME, SITE);
    const both = mergePlaces(first, placesOf([...ACCOUNT, L("Help", "/support/new")], SITE));
    expect(both.length).toBeGreaterThan(first.length);
    expect(both.find((p) => p.kind === "help")!.url).toBe("https://shop.example/support/new");
    expect(both.find((p) => p.kind === "cart")!.url).toBe("https://shop.example/cart");
  });

  it("a kept map is only what is still the shape of one, on the site", () => {
    expect(placesFrom([{ kind: "cart", label: "Cart", url: "https://shop.example/cart" }, { kind: "cart", url: "https://evil.example/cart" }, { kind: "nonsense", url: "https://shop.example/x" }, "x", null], SITE))
      .toEqual([{ kind: "cart", label: "Cart", url: "https://shop.example/cart" }]);
    expect(placesFrom("x", SITE)).toEqual([]);
  });

  it("the server's two looks give their links for the map, and the account page is opened even when home had the orders link", async () => {
    const opened: string[] = [];
    const visit = async (o: { url: string }) => {
      opened.push(o.url);
      const links = o.url.endsWith("/account") ? ACCOUNT : [...HOME, L("Your Orders", "/account/orders")];
      return { finalUrl: o.url, title: "", text: "", state: { cookies: [] }, elements: links.map((l, i) => ({ id: `e${i}`, role: "link", label: l.label, href: l.href })) };
    };
    const r = await findOrdersPage(visit as never, { cookies: [] } as never, SITE);
    expect(opened).toEqual(["https://shop.example/", "https://shop.example/account"]);
    expect(r.url).toBe("https://shop.example/account/orders");
    expect(placesOf(r.links, SITE).map((p) => p.kind)).toContain("addresses");
  });
});

describe("what the phone's read carries", () => {
  it("the block is taken off the words, and each line is judged again here", () => {
    const text = `${NAV_START}\nCart\thttps://shop.example/cart\nCart\thttps://evil.example/cart\nFree money\thttps://shop.example/win\nSaved Addresses\thttps://shop.example/account/addresses\n${NAV_END}\nYour orders\nOrder 1 ₹450`;
    const got = splitNav(text, SITE);
    expect(got.text).toBe("Your orders\nOrder 1 ₹450");
    expect(got.places.map((p) => p.kind)).toEqual(["cart", "addresses"]);
    expect(splitNav("no block here", SITE)).toEqual({ text: "no block here", places: [] });
  });

  it("the phone runs the server's own lists, gathers on every page of a read, and writes the block above the words", () => {
    expect(() => new Function(`return (${MAP_PLACES});`)()).not.toThrow();
    const script = historyRead(SITE, { wait: true, hop: true });
    expect(() => new Function(`return ${script.replace(/^\(function/, "(function")};`)).not.toThrow();
    expect(script).toContain("x0-nav");
    expect(script).toContain(JSON.stringify(NAV_START));
    expect(script.indexOf("sessionStorage.setItem(\"x0-nav\"")).toBeLessThan(script.indexOf("location.href = go"));
  });
});

describe("what a bot is told", () => {
  const cart = [{ kind: "cart", label: "Bag", url: "https://myntra.com/checkout/cart" }, { kind: "returns", label: "Returns", url: "https://myntra.com/returns" }];
  const many = [{ site: "myntra.com", places: cart }, { site: "swiggy.com", name: "Swiggy", places: [{ kind: "help", label: "Help", url: "https://swiggy.com/support" }] }, { site: "ajio.com", places: [{ kind: "cart", label: "Bag", url: "https://ajio.com/cart" }] }, { site: "nothing.example" }];

  it("a site the words name gets its addresses; the rest only the names of what is known", () => {
    const told = placesTold(many, "how do I return my shoes on Myntra?");
    expect(told).toEqual([
      "myntra.com (myntra.com): their cart https://myntra.com/checkout/cart; returns, refunds and cancellations https://myntra.com/returns",
      "Swiggy (swiggy.com): known pages: help",
      "ajio.com (ajio.com): known pages: cart",
    ]);
  });

  it("with one or two sites there is room for all of it, and a site with no map is not named", () => {
    expect(placesTold(many.slice(0, 2), "hello").every((l) => l.includes("https://"))).toBe(true);
    expect(placesTold([{ site: "nothing.example" }], "hello")).toEqual([]);
  });

  it("a site is named by its own name as a word, never by a piece of another word", () => {
    expect(namesSite("open my ajio bag", "ajio.com")).toBe(true);
    expect(namesSite("is swiggy.com down", "swiggy.com")).toBe(true);
    expect(namesSite("a majiora thing", "ajio.com")).toBe(false);
    expect(namesSite("order on Big Basket", "bigbasket.com", "Big Basket")).toBe(true);
  });

  it("the where-to-look line names the tool that holds the pages", () => {
    expect(lookLines({ tools: ["site_places", "site_orders"], has: {} }).join("\n")).toContain("where each page is on sites they are signed in to: site_orders, site_places");
  });
});
