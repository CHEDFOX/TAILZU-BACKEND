/**
 * AN ORDER DONE FOR THEM, UNSEEN (src/sites/history/work.ts; the order screen, screens/sites/order.ts).
 *
 * The phone's unseen SiteView gives up 25 seconds after it opens, so an order is done in stretches: each opens the site where
 * the last stopped, puts back what the scripts had kept, works, and reports. This plays the phone in a real Chromium against a
 * restaurant made of fixture pages, a fresh tab (and so a fresh sessionStorage) for every stretch, and the server's side with
 * the same functions the routes use. Every button reports its presses, so what was pressed, and how often, is counted.
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";

const W = await import("../src/sites/history/work.js");
const { orderStep } = await import("../src/sites/history/phone.js");
const { checkoutShape } = await import("../src/sites/history/checkout.js");
type OrderRun = import("../src/sites/history/work.js").OrderRun;

function playwright(): { chromium: { launch(o?: unknown): Promise<any> } } | null {
  try { return createRequire(import.meta.url)("playwright"); } catch { return null; }
}

const SITE = "www.biryanifixture.in";
const ORIGIN = `https://${SITE}`;

describe("a stretch's report, on the server", () => {
  const run = (): OrderRun => new W.OrderRuns().start("u", { id: "r1", site: "swiggy.com", pay: "cod", url: "https://www.swiggy.com/r/1", items: ["A", "B"] });
  const said = (x: Record<string, unknown>) => W.cleanWork({ url: "https://www.swiggy.com/cart", out: "", phase: "go", placed: false, total: 0, added: ["A"], missed: [], order: "{}", co: "{}", ...x }, "swiggy.com")!;

  it("is held to the site: an address off it, or not https, is no report", () => {
    expect(W.cleanWork({ url: "https://evil.example/cart" }, "swiggy.com")).toBeUndefined();
    expect(W.cleanWork({ url: "http://www.swiggy.com/cart" }, "swiggy.com")).toBeUndefined();
    expect(W.cleanWork({ url: "https://swiggy.com.evil.net/" }, "swiggy.com")).toBeUndefined();
    expect(W.cleanWork("nonsense", "swiggy.com")).toBeUndefined();
  });

  it("each outcome is a state, and anything it cannot read keeps it running", () => {
    expect(W.afterStretch(run(), said({ out: "placed", placed: true, total: 458 })).state).toBe("placed");
    expect(W.afterStretch(run(), said({ out: "pay" })).state).toBe("pay");
    expect(W.afterStretch(run(), said({ out: "signin" })).state).toBe("signin");
    expect(W.afterStretch(run(), said({ out: "ready", phase: "go" }))).toMatchObject({ state: "ready", why: "ready" });
    // Lost its way: tried again, a fresh look at the same page, and only then stuck.
    const lost = W.afterStretch(run(), said({ out: "lost", co: JSON.stringify({ stop: "lost", idle: 16, n: 40, ph: "go" }) }));
    expect(lost).toMatchObject({ state: "running", tries: 1 });
    expect(JSON.parse(lost.seed.co)).toEqual({ ph: "go" });
    let r = lost;
    for (let i = 0; i < W.MOST_TRIES; i++) r = W.afterStretch(r, said({ out: "lost" }));
    expect(r).toMatchObject({ state: "stuck", why: "lost" });
    expect(W.afterStretch(run(), said({ out: "partial", missed: ["B"] }))).toMatchObject({ state: "missing", missed: ["B"] });
    expect(W.afterStretch(run(), said({ out: "partial", added: [], missed: ["A", "B"] }))).toMatchObject({ state: "stuck", why: "partial" });
    expect(W.afterStretch(run(), said({ out: "whatever" })).state).toBe("running");
  });

  it("never runs for ever", () => {
    let r = run();
    for (let i = 0; i < W.MOST_STRETCHES; i++) r = W.afterStretch(r, said({}));
    expect(r).toMatchObject({ state: "stuck", why: "timeout" });
  });

  it("a stretch that came back with nothing is tried again, a few times, then stuck", () => {
    let r = W.afterFailure(run());
    expect(r).toMatchObject({ state: "running", tries: 1 });
    expect(r.noPlace).toBeUndefined();
    for (let i = 0; i < W.MOST_TRIES; i++) r = W.afterFailure(r);
    expect(r).toMatchObject({ state: "stuck", why: "error" });
  });

  it("Place order is pressed only in a stretch that starts at the payment, and never again once such a stretch failed", () => {
    // At the payment with everything chosen: the next stretch may place, once.
    const armed = W.afterStretch(run(), said({ out: "ready", phase: "cod", co: JSON.stringify({ stop: "ready", cod: 1, ph: "cod" }) }));
    expect(armed).toMatchObject({ state: "running", armed: true });
    expect(JSON.parse(armed.seed.co).stop).toBeUndefined();
    // Still not placed after that (placing is off): it is theirs.
    expect(W.afterStretch(armed, said({ out: "ready", phase: "cod" }))).toMatchObject({ state: "ready", why: "ready" });
    // The armed stretch died: a press may have been made, so tried again it never presses.
    const after = W.afterFailure(armed);
    expect(after).toMatchObject({ state: "running", noPlace: true });
    expect(W.afterStretch(after, said({ out: "ready", phase: "cod" }))).toMatchObject({ state: "ready", why: "ready" });
    // Place order heard of, then a failure: never tried again.
    expect(W.afterFailure({ ...armed, placed: true })).toMatchObject({ state: "late" });
  });

  it("the next stretch keeps what was added and the last press, and forgets which buttons were pressed on which page", () => {
    const r = W.afterStretch(run(), said({
      order: JSON.stringify({ added: ["A"], missed: [], went: 1, cart: 1 }),
      co: JSON.stringify({ pr: { "c/cart|checkout": 1 }, presses: 3, idle: 2, iu: "x", c0: 5, placed: 99, cod: 1, total: 458 }),
    }));
    expect(JSON.parse(r.seed.order)).toEqual({ added: ["A"], missed: [], cart: 1 });
    // Not how long it has stood on one page: a dead end is still found out, across stretches.
    expect(JSON.parse(r.seed.co)).toEqual({ idle: 2, iu: "x", placed: 99, cod: 1, total: 458 });
  });

  it("ordering the rest takes what is missing off, and goes on from the cart", () => {
    const missing = W.afterStretch(run(), said({ out: "partial", missed: ["B"], order: JSON.stringify({ added: ["A"], missed: ["B"], cart: 1 }), co: JSON.stringify({ stop: "partial", ph: "fill" }) }));
    const on = W.withoutMissing(missing);
    expect(on).toMatchObject({ state: "running", items: ["A"], missed: [] });
    expect(JSON.parse(on.seed.co).stop).toBeUndefined();
    expect(JSON.parse(on.seed.order).missed).toEqual([]);
  });

  it("every stretch fits in what a phone takes for one script, with long names and the most kept state", () => {
    const long = Array.from({ length: 12 }, (_, i) => `Chicken Dum Biryani Boneless Family Pack Serves Four ${i}`);
    const seed = { order: JSON.stringify({ added: long, missed: [] }).padEnd(5_000, " "), co: JSON.stringify({ placed: 1, total: 1 }).padEnd(5_000, " ") };
    const fill = W.workRead({ id: "0123456789abcdef", items: long, seed, step: orderStep({ id: "0123456789abcdef", place: "Behrouz Biryani - Biryani Specialist Since 1990", items: long, mode: "menu" }) });
    const pay = W.workRead({ id: "0123456789abcdef", items: long, seed, checkout: checkoutShape({ id: "0123456789abcdef", pay: "cod", items: 12, cap: 3000, place: true }) });
    expect(fill.length).toBeLessThan(W.PHONE_SCRIPT_MAX);
    expect(pay.length).toBeLessThan(W.PHONE_SCRIPT_MAX);
    // And each is still a script.
    expect(() => new Function(`return ${fill}`)).not.toThrow();
    expect(() => new Function(`return ${pay}`)).not.toThrow();
  });

  it("starting the same order again finds the one in flight", () => {
    const runs = new W.OrderRuns();
    const a = runs.start("u", { id: "r1", site: "swiggy.com", pay: "cod", url: "https://www.swiggy.com/r/1", items: ["A"] });
    runs.put("u", { ...a, state: "ready" });
    expect(runs.start("u", { id: "r1", site: "swiggy.com", pay: "cod", url: "https://www.swiggy.com/r/1", items: ["A"] }).state).toBe("ready");
    expect(runs.get("v", "r1")).toBeUndefined();
  });
});

/** The restaurant's pages. The cart is the account's, so it is drawn from what was added, in whichever tab. */
function pages(s: { menu: string[]; added: string[]; signIn?: boolean }): Record<string, string> {
  const head = (t: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title>
<script>function hit(x){ if (window.x0hit) window.x0hit(x); } function go(p){ setTimeout(function(){ location.href = p; }, 60); }</script></head><body>`;
  const dishes = s.menu.map((d) => `<div class="dish"><h4>${d}</h4><p>₹229</p><button onclick="hit('add:${d}')">Add</button></div>`).join("");
  return {
    "/restaurant": s.signIn
      ? `${head("Sign in | Biryani")}<h1>Sign in</h1><input type="email" name="email"><input type="password" name="pw"><button>Sign in</button></body></html>`
      : `${head("Behrouz Biryani | Biryani")}<h1>Behrouz Biryani</h1>${dishes}<button onclick="hit('viewcart'); go('/cart')">View Cart</button></body></html>`,
    "/cart": `${head("Cart | Biryani")}<h1>Cart</h1>${s.added.map((a) => `<p>${a} x 1</p>`).join("")}
<button onclick="hit('checkout'); go('/address')">Proceed to Checkout</button></body></html>`,
    "/address": `${head("Checkout | Biryani")}<h2>Select a delivery address</h2><label><input type="radio" name="a" checked> Home, Koramangala</label>
<button onclick="hit('deliver'); go('/payment')">Deliver to this address</button></body></html>`,
    "/payment": `${head("Payment | Biryani")}<h2>Select a payment method</h2>
<label><input type="radio" name="pay" value="upi" onclick="hit('upi')"> UPI</label>
<label><input type="radio" name="pay" value="cod" onclick="hit('cod')"> Cash on Delivery</label>
<div>Order Total: ₹458.00</div>
<script>function place(){ var m = document.querySelector('input[name=pay]:checked'); hit('place:' + (m ? m.value : 'none')); go('/done'); }</script>
<button onclick="place()">Place Order</button></body></html>`,
    "/done": `${head("Order placed | Biryani")}<h1>Thank you for your order!</h1><p>Your order has been placed. Pay on delivery.</p></body></html>`,
  };
}

describe.skipIf(!playwright())("an order done unseen, in stretches, the way the phone runs it", () => {
  let browser: any;
  beforeAll(async () => { browser = await playwright()!.chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  /** The whole order: stretch after stretch, each in a fresh tab, until it is no longer running. */
  async function order(o: { items: string[]; menu: string[]; pay?: "cod" | "online"; place?: boolean; signIn?: boolean; afterMissing?: boolean; noLoad?: (n: number) => boolean; die?: (n: number, run: OrderRun) => boolean }) {
    const hits: string[] = [];
    const added = () => hits.filter((h) => h.startsWith("add:")).map((h) => h.slice(4));
    const runs = new W.OrderRuns();
    let run = runs.start("u", { id: "o1", site: "biryanifixture.in", pay: o.pay ?? "cod", url: `${ORIGIN}/restaurant`, items: o.items });
    let stretches = 0, failures = 0;
    while (run.state === "running" && stretches < 20) {
      stretches++;
      // A page that never loaded: nothing ran, and nothing is heard.
      if (o.noLoad?.(stretches)) { failures++; run = W.afterFailure(run); continue; }
      const got = await stretch(run, o, hits, added);
      // A tab that died after its work: whatever it did, its report never reaches the server.
      if (!got || o.die?.(stretches, run)) { failures++; run = W.afterFailure(run); continue; }
      const w = W.cleanWork(got, "biryanifixture.in");
      run = w ? W.afterStretch(run, w) : W.afterFailure(run);
      if (run.state === "missing" && o.afterMissing) run = W.withoutMissing(run);
    }
    return { run, hits, stretches, failures };
  }

  async function stretch(run: OrderRun, o: { menu: string[]; pay?: "cod" | "online"; place?: boolean; signIn?: boolean }, hits: string[], added: () => string[]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await ctx.newPage();
      await page.exposeFunction("x0hit", (x: string) => { hits.push(x); });
      await page.route(`${ORIGIN}/**`, (route: any) => {
        const html = pages({ menu: o.menu, added: added(), signIn: o.signIn });
        const path = new URL(route.request().url()).pathname;
        return route.fulfill({ status: html[path] ? 200 : 404, contentType: "text/html; charset=utf-8", body: html[path] ?? "<h1>Not found</h1>" });
      });
      await page.goto(run.url);
      // As the order screen does: the cart filler while the cart is filled, the checkout after, never both.
      const script = W.workRead({
        id: run.id, budgetMs: 5_000, seed: run.seed, items: run.items,
        ...(run.phase === "fill"
          ? { step: orderStep({ id: run.id, place: "Behrouz Biryani", items: run.items, mode: "menu" }) }
          : { checkout: checkoutShape({ id: run.id, pay: run.pay, items: run.items.length, cap: 700, place: (o.place ?? true) && !!run.armed && !run.noPlace }) }),
      });
      expect(script.length).toBeLessThan(W.PHONE_SCRIPT_MAX);
      const end = Date.now() + 24_000;
      await page.waitForTimeout(800);
      while (Date.now() < end) {
        let got: any;
        try { got = await page.evaluate(script); } catch { await page.waitForLoadState("load").catch(() => undefined); await page.waitForTimeout(400); continue; }
        if (got && !got.wait) return got;
        await page.waitForTimeout(700);
      }
      return undefined;
    } finally { await ctx.close(); }
  }

  it("a site that keeps failing is tried again, then said to be in trouble, with nothing ordered", async () => {
    const r = await order({ items: ["Chicken Dum Biryani"], menu: ["Chicken Dum Biryani"], noLoad: () => true });
    expect(r.failures).toBe(W.MOST_TRIES + 1);
    expect(r.run).toMatchObject({ state: "stuck", why: "error" });
    expect(r.hits).toEqual([]);
  }, 60_000);

  it("cash on delivery: every dish added once, through checkout, placed once, and it says so; nobody touched the site", async () => {
    const r = await order({ items: ["Chicken Dum Biryani", "Gulab Jamun"], menu: ["Chicken Dum Biryani", "Gulab Jamun", "Raita"] });
    expect(r.run.state).toBe("placed");
    expect(r.hits.filter((h) => h.startsWith("add:")).sort()).toEqual(["add:Chicken Dum Biryani", "add:Gulab Jamun"]);
    expect(r.hits.filter((h) => h.startsWith("place"))).toEqual(["place:cod"]);
    expect(r.hits).not.toContain("upi");
    expect(r.run.total).toBe(458);
    expect(r.stretches).toBeGreaterThan(1);
    expect(r.failures).toBe(0);
  }, 180_000);

  it("a page that would not load is tried again, and the order still goes through: every dish once, placed once", async () => {
    const r = await order({ items: ["Chicken Dum Biryani", "Gulab Jamun"], menu: ["Chicken Dum Biryani", "Gulab Jamun"], noLoad: (n) => n === 2 });
    expect(r.failures).toBe(1);
    expect(r.run.state).toBe("placed");
    expect(r.hits.filter((h) => h.startsWith("add:")).sort()).toEqual(["add:Chicken Dum Biryani", "add:Gulab Jamun"]);
    expect(r.hits.filter((h) => h.startsWith("place"))).toEqual(["place:cod"]);
  }, 240_000);

  it("the stretch that pressed Place order dies before saying so: never pressed again, and the order is not placed twice", async () => {
    const r = await order({ items: ["Chicken Dum Biryani"], menu: ["Chicken Dum Biryani"], die: (_n, run) => !!run.armed && !run.noPlace });
    expect(r.hits.filter((h) => h.startsWith("place"))).toEqual(["place:cod"]);
    expect(r.run.noPlace).toBe(true);
    expect(["ready", "stuck", "late"]).toContain(r.run.state);
  }, 240_000);

  it("placing switched off: everything chosen, and the last press left to them", async () => {
    const r = await order({ items: ["Chicken Dum Biryani"], menu: ["Chicken Dum Biryani"], place: false });
    expect(r.run).toMatchObject({ state: "ready", why: "ready" });
    expect(r.hits.filter((h) => h.startsWith("place"))).toEqual([]);
    expect(r.hits.filter((h) => h.startsWith("add:"))).toEqual(["add:Chicken Dum Biryani"]);
  }, 180_000);

  it("paying online: it goes as far as the payment and hands it to them", async () => {
    const r = await order({ items: ["Chicken Dum Biryani"], menu: ["Chicken Dum Biryani"], pay: "online" });
    expect(r.run.state).toBe("pay");
    expect(r.hits.filter((h) => h.startsWith("place") || h === "cod" || h === "upi")).toEqual([]);
  }, 180_000);

  it("a dish that is not on the menu: asked once, then the rest is ordered and placed", async () => {
    const r = await order({ items: ["Chicken Dum Biryani", "Gulab Jamun"], menu: ["Chicken Dum Biryani", "Raita"], afterMissing: true });
    expect(r.run.state).toBe("placed");
    expect(r.hits.filter((h) => h.startsWith("add:"))).toEqual(["add:Chicken Dum Biryani"]);
    expect(r.hits.filter((h) => h.startsWith("place"))).toEqual(["place:cod"]);
  }, 180_000);

  it("signed out: it says so instead of working on a sign-in page", async () => {
    const r = await order({ items: ["Chicken Dum Biryani"], menu: ["Chicken Dum Biryani"], signIn: true });
    expect(r.run.state).toBe("signin");
    expect(r.hits).toEqual([]);
  }, 120_000);
});
