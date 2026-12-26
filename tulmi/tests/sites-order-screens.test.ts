/**
 * THE ORDER CARDS AND THE ORDER SCREEN, WITH A CHOICE OF HOW TO PAY (screens/sites/orderCard.ts, order.ts; docs/site-portrait.md).
 *
 * The things worth holding here: the best pick says where it came from and what it costs, the payment choice is offered only
 * where it can be carried out, cash on delivery asks before anything is pressed and says which button it is (place it, or get it
 * ready), the checkout script gets the same count of items the cart filler does, and a client that cannot draw a site gets the
 * screens as they were.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { resetConfigForTests } = await import("../src/config.js");
const { bestCard, orderCard, freshCard, othersCard, orderCardsOf, orderAction, ratingLine } = await import("../src/experience/bots/screens/sites/orderCard.js");
const { orderId } = await import("../src/experience/bots/screens/sites/order.js");
const { orderToken, readOrderToken } = await import("../src/sites/history/token.js");
const { checkoutShape, capFor } = await import("../src/sites/history/checkout.js");
const { orderStep } = await import("../src/sites/history/phone.js");
const { READ_PAGE } = await import("../src/sites/phone.js");
import type { OrderOption } from "../src/sites/history/types.js";
import type { Node } from "../../shared/types/sdui.js";

const IST = 330;
const U = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY = Buffer.alloc(32, 9).toString("base64");
const API = "/v1/botsapp/bots/sites";
const PHONE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "LiveWords", "VoiceLive", "DoubleTap", "KitExtras", "ActionParams", "AskStream", "BotCall", "PersonBot", "PushButton", "SiteView", "SiteViewWait"];

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

const BEST: OrderOption = {
  site: "amazon.in", place: "Ambrane", items: [{ name: "Ambrane 65W GaN Charger", qty: 1 }], price: 1299, rating: 4.4, ratings: 9120,
  why: "Charges a phone and a laptop from one plug.", said: "Runs my phone and my laptop at once and it never gets hot.", host: "reddit.com",
  caveat: "The cable is a little short", looked: "Compared 12 on Amazon · read 5 reviews", url: "https://www.amazon.in/dp/B0X", best: true,
};
const ALT: OrderOption = { site: "amazon.in", place: "Mi", items: [{ name: "Mi 33W Charger", qty: 1 }], price: 899, rating: 4.2, ratings: 15340, why: "Cheaper.", url: "https://www.amazon.in/dp/B0Y" };
const FOOD: OrderOption = { site: "swiggy.com", place: "Behrouz Biryani", items: [{ name: "Chicken Dum Biryani", qty: 1 }, { name: "Gulab Jamun", qty: 2 }], total: 458, why: "Your usual", url: "https://www.swiggy.com/restaurants/behrouz" };

const texts = (n: Node | Node[]): string[] => (Array.isArray(n) ? n : [n]).flatMap((x) => walk(x).filter((y) => y.type === "Text").map((y) => String(y.props?.content ?? "")));
const ctxOf = (client: "phone" | "desktop" = "phone", can = PHONE) => ({ client, can: new Set(can), user: { id: U, name: "Rahul" } }) as never;
const GREY_PLACE = "Cash on delivery: I place the order for you. Pay online: I take you to the payment and you pay.";
const GREY_HOLD = "Cash on delivery: I get it ready and you press Place order. Pay online: I take you to the payment and you pay.";

describe("the best pick", () => {
  it("shows the pick, what it costs, how it was rated, what a buyer said and what was looked at", () => {
    const t = texts(bestCard(BEST, { ctx: ctxOf() }));
    expect(t).toEqual(expect.arrayContaining([
      "BEST PICK", "Ambrane 65W GaN Charger", "₹1,299", "4.4 · 9,120 ratings", BEST.why, "“Runs my phone and my laptop at once and it never gets hot.”",
      "someone who bought it, on reddit.com", "Worth knowing: “The cable is a little short”", "Compared 12 on Amazon · read 5 reviews",
    ]));
    expect(lintTree(bestCard(BEST, { ctx: ctxOf() }))).toEqual([]);
  });

  it("has no rating line, caveat or looked-at line it was not given, and no price that is not a number", () => {
    const t = texts(bestCard({ ...BEST, rating: undefined, ratings: undefined, caveat: undefined, looked: undefined, price: "free" as never }, { ctx: ctxOf() }));
    expect(t.join("|")).not.toMatch(/ratings|Worth knowing|Compared|₹/);
  });

  it("is the lead of the cards, the others under it as rows that carry price and rating", () => {
    const cards = orderCardsOf(ctxOf(), [BEST, ALT]);
    expect(cards).toHaveLength(2);
    const t = texts(cards);
    expect(t).toContain("BEST PICK");
    expect(t).toContain("Also worth a look");
    expect(t).toContain("₹899 · 4.2 · 15,340 ratings");
    for (const c of cards) expect(lintTree(c)).toEqual([]);
  });

  it("cannot be made to say anything from a hostile row: the token it travels in drops what fails", () => {
    const read = readOrderToken(JSON.stringify({ v: 1, options: [{ ...BEST, price: "₹1", rating: 99, ratings: -4, caveat: "c".repeat(5000), looked: "l".repeat(5000), url: "javascript:alert(1)" }] }));
    expect(read).toEqual([]);
    const ok = readOrderToken(JSON.stringify({ v: 1, options: [{ ...BEST, price: "₹1", rating: 99, ratings: -4, caveat: "c".repeat(5000), looked: "l".repeat(5000) }] }), 6, 24_000)[0]!;
    expect(ok).not.toHaveProperty("price");
    expect(ok).not.toHaveProperty("rating");
    expect(ok.caveat!.length).toBe(160);
    expect(ok.looked!.length).toBe(80);
  });

  it("says a rating in words, and nothing for none", () => {
    expect(ratingLine({ rating: 4.4, ratings: 9120 })).toBe("4.4 · 9,120 ratings");
    expect(ratingLine({ rating: 5, ratings: 1 })).toBe("5.0 · 1 rating");
    expect(ratingLine({ ratings: 12 })).toBe("12 ratings");
    expect(ratingLine({ rating: Number.NaN })).toBe("");
    expect(ratingLine({})).toBe("");
  });
});

describe("a pick the site marks closed", () => {
  it("says so where it would say best pick, on the card, in the list, and after it was kept", async () => {
    const { orderToken, readOrderToken } = await import("../src/sites/history/token.js");
    const shut = readOrderToken(orderToken([{ ...FOOD, closed: "closed" }]))[0]!;
    expect(shut.closed).toBe("closed");
    const t = texts(bestCard(shut, { ctx: ctxOf() }));
    expect(t).toContain("CLOSED NOW");
    expect(t).not.toContain("BEST PICK");
    expect(t).toContain("Swiggy shows it as closed right now.");
    expect(texts(othersCard([shut])).join(" ")).toContain("closed now");
    expect(texts(bestCard({ ...BEST, closed: "sold out" }, { ctx: ctxOf() }))).toContain("SOLD OUT");
    // A dish that is sold out is not a closed place, and is not called one.
    expect(texts(bestCard({ ...FOOD, closed: "sold out" }, { ctx: ctxOf() }))).toContain("Swiggy shows it as sold out right now.");
    expect(readOrderToken(orderToken([FOOD]))[0]!.closed).toBeUndefined();
    expect(readOrderToken(JSON.stringify({ v: 1, options: [{ ...FOOD, closed: "anything" }] }))[0]!.closed).toBeUndefined();
  });
});

describe("how to pay, on a card", () => {
  const buttons = (n: Node): string[] => texts(n).filter((x) => ["Cash on delivery", "Pay online", "Order this", "Buy this", "Try this"].includes(x));

  it("is two buttons on a phone that draws a site, for a site with a cart", () => {
    for (const c of [orderCard(FOOD, { ctx: ctxOf() }), bestCard(BEST, { ctx: ctxOf() }), freshCard({ ...FOOD, fresh: true, said: "good", host: "x.com" }, { ctx: ctxOf() })]) {
      expect(buttons(c)).toEqual(["Cash on delivery", "Pay online"]);
      expect(lintTree(c)).toEqual([]);
    }
  });

  it("goes to the order screen with the choice in its params", () => {
    expect(orderAction(FOOD, "cod")).toMatchObject({ kind: "navigate", params: { o: orderToken([FOOD]), pay: "cod" } });
    expect(orderAction(FOOD, "online")).toMatchObject({ params: { pay: "online" } });
    expect(orderAction(FOOD)).not.toHaveProperty("params.pay");
  });

  it("says in one grey line what each does, by whether an order may be placed for them", () => {
    expect(texts(orderCard(FOOD, { ctx: ctxOf() }))).toContain(GREY_HOLD);
    vi.stubEnv("SITE_COD_PLACE", "true");
    resetConfigForTests();
    expect(texts(orderCard(FOOD, { ctx: ctxOf() }))).toContain(GREY_PLACE);
    expect(texts(orderCard(FOOD, { ctx: ctxOf() }))).not.toContain(GREY_HOLD);
  });

  it("keeps the single button it always had anywhere else", () => {
    const window = ctxOf("desktop", ["BotsKit"]);
    expect(buttons(orderCard(FOOD, { ctx: window }))).toEqual(["Order this"]);
    expect(buttons(orderCard(FOOD, { ctx: ctxOf("phone", ["BotsKit"]) }))).toEqual(["Order this"]);
    expect(buttons(orderCard(FOOD))).toEqual(["Order this"]);
    expect(buttons(bestCard(BEST, { ctx: window }))).toEqual(["Buy this"]);
    expect(texts(orderCard(FOOD, { ctx: window }))).toContain("I fill the cart on Swiggy while you watch. You check it and pay there.");
  });

  it("is never offered for a search, which has nothing to pay for", () => {
    const search: OrderOption = { ...FOOD, search: true, items: [] };
    expect(buttons(orderCard(search, { ctx: ctxOf() }))).toEqual([]);
    expect(texts(othersCard([ALT, search]))).toContain("₹899 · 4.2 · 15,340 ratings");
  });
});

async function order(params: Record<string, string>, o: { client?: "phone" | "desktop"; can?: string[]; dossier?: unknown; calls?: Array<{ method: string; path: string; body?: unknown }> } = {}) {
  const s = await buildBotsScreen({
    screenId: "bots.site.order", client: o.client ?? "phone", params, tzOffsetMinutes: IST, user: { id: U, name: "Rahul" },
    can: new Set(o.can ?? PHONE), desk: { pages: o.client === "desktop", notes: false },
  }, fakeDeps({ api: { [`POST ${API}/did`]: { ok: true }, ...(o.dossier ? { [`GET ${API}/dossier/${(o.dossier as { dossier: { site: string } }).dossier.site}`]: o.dossier } : {}) }, ...(o.calls ? { calls: o.calls } : {}) }));
  expect(lintTree(s.root!)).toEqual([]);
  return { s, nodes: walk(s.root!), texts: texts(s.root!) };
}
const DOSSIER = (site: string, places: unknown[] = []) => ({ dossier: { site, name: site, category: "shopping", kind: "shopping", signedIn: true, canSearch: true, deliversTo: "Home · Koramangala, Bengaluru", places }, readers: [] });
const view = (nodes: Node[]) => nodes.find((n) => n.type === "SiteView");

describe("the order screen, paying on delivery", () => {
  const token = orderToken([BEST]);
  const params = { o: token, pay: "cod" };

  it("asks first: the item, the way to pay, where it goes, the most it may come to, and the button that places it", async () => {
    vi.stubEnv("SITE_COD_PLACE", "true");
    resetConfigForTests();
    const r = await order(params, { dossier: DOSSIER("amazon.in") });
    expect(r.texts).toEqual(expect.arrayContaining(["Ambrane 65W GaN Charger", "Cash on delivery", "Delivers to Home · Koramangala, Bengaluru", `Only if the total is ₹${capFor(1299, 3000)!.toLocaleString("en-IN")} or less`, "Place this order"]));
    expect(r.texts).not.toContain("Get it ready");
    expect(r.s.state).toMatchObject({ started: false });
  });

  it("without the switch it says 'Get it ready', and the grey line that says what that means", async () => {
    const r = await order(params, { dossier: DOSSIER("amazon.in") });
    expect(r.texts).toContain("Get it ready");
    expect(r.texts).toContain("I'll choose cash on delivery and stop. You press Place order.");
    expect(r.texts).not.toContain("Place this order");
  });

  it("without a cap it can never place, whatever the switch says, and has no cap line", async () => {
    vi.stubEnv("SITE_COD_PLACE", "true");
    resetConfigForTests();
    const noQuote = orderToken([{ ...BEST, price: undefined }]);
    const r = await order({ o: noQuote, pay: "cod" });
    expect(r.texts).toContain("Get it ready");
    expect(r.texts.join("|")).not.toMatch(/Only if the total/);
    expect(r.texts).toContain("To the address chosen on Amazon");
  });

  it("hands the page the checkout, with the items the cart filler is given and the cap that was shown", async () => {
    vi.stubEnv("SITE_COD_PLACE", "true");
    resetConfigForTests();
    const r = await order(params);
    const v = view(r.nodes)!;
    const id = orderId(token);
    const cap = capFor(1299, 3000);
    expect(v.props!.scripts).toEqual({
      shape: checkoutShape({ id, pay: "cod", items: 1, cap: cap!, place: true }),
      findLogin: orderStep({ id, place: "Ambrane", items: ["Ambrane 65W GaN Charger"], mode: "product" }),
      read: READ_PAGE,
    });
    expect(v.props).toMatchObject({ mode: "signin", url: BEST.url, site: "amazon.in", hosts: ["amazon.in"] });
    expect(r.nodes.find((n) => n.visibleIf && JSON.stringify(n.visibleIf).includes("started") && walk(n).some((x) => x.type === "SiteView"))?.visibleIf).toEqual({ truthy: "started" });
  });

  it("gives a product site's script one item whatever the option holds, because that is all it adds", async () => {
    const two = orderToken([{ ...BEST, items: [{ name: "Charger", qty: 1 }, { name: "Cable", qty: 1 }] }]);
    const v = view((await order({ o: two, pay: "cod" })).nodes)!;
    expect(v.props!.scripts).toMatchObject({ shape: checkoutShape({ id: orderId(two), pay: "cod", items: 1, cap: capFor(1299, 3000)!, place: false }) });
  });

  it("gives a menu site's script every dish, and its cap from what it came to last time", async () => {
    const t = orderToken([FOOD]);
    const v = view((await order({ o: t, pay: "cod" })).nodes)!;
    expect(v.props!.scripts).toMatchObject({
      shape: checkoutShape({ id: orderId(t), pay: "cod", items: 2, cap: capFor(458, 3000)!, place: false }),
      findLogin: orderStep({ id: orderId(t), place: "Behrouz Biryani", items: ["Chicken Dum Biryani", "Gulab Jamun"], mode: "menu" }),
    });
  });

  it("notes the order when the page says it is through, with what was ordered in a few words", async () => {
    const r = await order(params);
    const done = view(r.nodes)!.on!.onComplete as { method: string; path: string; body: Record<string, unknown> };
    expect(done).toMatchObject({ method: "POST", path: `${API}/placed` });
    expect(done.body).toEqual({ site: "amazon.in", ref: orderId(token), title: "Ambrane 65W GaN Charger", line: "Amazon", pay: "cod" });
  });
});

describe("the order screen, paying online", () => {
  const token = orderToken([{ ...FOOD, image: undefined }]);

  it("goes straight on, with no confirm, and stops where the person pays", async () => {
    const r = await order({ o: token, pay: "online" });
    expect(r.s.state).toMatchObject({ started: true });
    expect(r.texts).not.toContain("Place this order");
    expect(r.texts).not.toContain("Get it ready");
    const v = view(r.nodes)!;
    expect(v.props!.scripts).toMatchObject({ shape: checkoutShape({ id: orderId(token), pay: "online", items: 2, place: false }) });
    expect((v.on!.onComplete as { body: Record<string, unknown> }).body).toMatchObject({ site: "swiggy.com", title: "Behrouz Biryani", line: "Chicken Dum Biryani and 2 × Gulab Jamun", pay: "online" });
  });

  it("offers the site in their browser, at the cart where the map has one, else at the site's home", async () => {
    const open = (r: { nodes: Node[] }) => r.nodes.filter((n) => n.on?.onPress && (n.on.onPress as { kind?: string }).kind === "openUrl").map((n) => n.on!.onPress);
    const withCart = await order({ o: token, pay: "online" }, { dossier: DOSSIER("swiggy.com", [{ kind: "cart", label: "Cart", url: "https://www.swiggy.com/checkout" }]) });
    expect(withCart.texts).toContain("Open Swiggy in your browser");
    expect(open(withCart)).toEqual([{ kind: "openUrl", url: "https://www.swiggy.com/checkout", external: true }]);
    const without = await order({ o: token, pay: "online" }, { dossier: DOSSIER("swiggy.com") });
    expect(open(without)).toEqual([{ kind: "openUrl", url: "https://swiggy.com/", external: true }]);
    const hostile = await order({ o: token, pay: "online" }, { dossier: DOSSIER("swiggy.com", [{ kind: "cart", label: "Cart", url: "javascript:alert(1)" }]) });
    expect(open(hostile)).toEqual([{ kind: "openUrl", url: "https://swiggy.com/", external: true }]);
  });
});

describe("the order screen, anywhere it cannot be done", () => {
  const token = orderToken([BEST]);

  it("is today's page on a window, with the site opened at the right place", async () => {
    for (const pay of ["cod", "online", undefined]) {
      const r = await order({ o: token, ...(pay ? { pay } : {}) }, { client: "desktop", can: ["BotsKit"] });
      expect(view(r.nodes)).toBeUndefined();
      expect(r.texts).toContain("Open Amazon");
      expect(r.texts).not.toContain("Place this order");
    }
  });

  it("is today's page on a phone that cannot draw a site", async () => {
    const r = await order({ o: token, pay: "cod" }, { can: ["BotsKit"] });
    expect(view(r.nodes)).toBeUndefined();
    expect(r.texts).toContain("Open Amazon");
  });

  it("ignores a choice for a search, which has nothing in it to pay for", async () => {
    const t = orderToken([{ ...FOOD, search: true, items: [] }]);
    const r = await order({ o: t, pay: "cod" });
    expect(r.texts).not.toContain("Place this order");
    expect(view(r.nodes)!.props!.scripts).toMatchObject({ shape: expect.stringContaining("signIn: false") });
  });

  it("ignores a choice that is not one, and an order that does not read back", async () => {
    const r = await order({ o: token, pay: "bitcoin" });
    expect(r.texts).not.toContain("Place this order");
    const bad = await order({ o: "{}", pay: "cod" });
    expect(bad.texts).toContain("Couldn't open that order");
  });

  it("asks nothing of the site for what is not a choice of payment, as before", async () => {
    const calls: Array<{ method: string; path: string }> = [];
    await order({ o: token }, { calls });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([`POST ${API}/did`]);
  });
});
