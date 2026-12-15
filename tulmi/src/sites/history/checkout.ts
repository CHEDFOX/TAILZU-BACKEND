/**
 * TAKING A FILLED CART THROUGH THE SITE'S CHECKOUT, ON THE PHONE, WHILE THEY WATCH (docs/site-portrait.md; the SiteView,
 * docs/sites.md).
 *
 *   checkoutShape(o)   the `shape` the phone evaluates every two seconds and on every page load, for as long as the order
 *                      is open: one look at the page, and at most one small thing done (one press or one scroll)
 *   capFor(quote, max) the most an order may total for the last press: the quote, a fifth more, and ₹120 for fees
 *
 * WHERE IT SITS. The cart is filled first, by the order's own step (phone.ts orderStep, run as `findLogin`), which keeps
 * what it added under sessionStorage "x0-order-<id>". This reads that and nothing else of it, and keeps its own place under
 * "x0-co-<id>", so a reload or a slow page carries on where it was and nothing is pressed twice. The two-second rhythm of
 * the phone is the pace: each look does one thing and waits for the next look to see what it did.
 *
 * WHAT IT DOES. At the cart it presses the site's checkout button; at the address step, the button that delivers to the
 * address already saved; at the payment page it either stops (pay online: the person chooses and pays) or, for Cash on
 * Delivery, chooses Cash on Delivery and then, only when every one of these holds on that very look, presses the site's own
 * "Place order" once: Cash on Delivery reads as chosen (its own radio or ARIA state, or the page's summary line says so; a
 * page that shows no such state is never taken on trust), nothing prepaid does, the page's total is found and is within the
 * cap the person confirmed, and placing was allowed at all (SITE_COD_PLACE, gate.ts mayPlaceCod). Anything else stops it,
 * and a stop leaves them on the site's own page with the order as far as it got.
 *
 * WHAT IT WILL NEVER DO. Type anything, choose a prepaid way to pay, press a button whose words say pay on a page that
 * speaks of paying ("Pay now", "Pay ₹…", "Place order & pay", "Proceed to pay"), press anything after the last press, or press it twice: the moment of the press is
 * saved, and read back, before the press itself.
 *
 * THE ONE SIGNAL BACK. The SiteView fires onComplete when the shape has said `signIn: true` and then twice `signIn: false`.
 * So this says true from the last press (or, paying online, from the payment page) and false once the page is the site's
 * order confirmation. Saying true also stops the phone running the cart filler, so it is never said before the cart is full.
 *
 * WHAT THEY SEE. A small banner at the foot of the page, drawn again on every look (a new page wipes it), saying in plain
 * words what is happening, and when it stops, why and what is left for them.
 */

export type PayChoice = "cod" | "online";

export interface CheckoutStep {
  /** The order's id, the same as orderStep's: the cart filler's state is sessionStorage["x0-order-" + id]. */
  id: string;
  pay: PayChoice;
  /** How many items the cart filler was given: the checkout starts only when it added them all. */
  items: number;
  /** Rupees: the most the order may total for the last press. */
  cap?: number;
  /** Whether the last "Place order" may be pressed at all (the switch on, and a cap known). */
  place: boolean;
}

/** What delivery, packing and the site's fees may add to a quote before the total is no longer what was agreed. */
const CAP_SHARE = 0.2;
const CAP_FEES = 120;

/**
 * THE CAP FOR THE LAST PRESS: the quote, a fifth more, and ₹120, in whole rupees, never above `max`. No quote, or a quote that
 * is itself above `max`, is no cap: that order is never placed for them.
 */
export function capFor(quote: number | undefined, max: number): number | undefined {
  if (quote === undefined || !Number.isFinite(quote) || quote <= 0 || !Number.isFinite(max) || max <= 0 || quote > max) return undefined;
  return Math.min(Math.ceil(quote * (1 + CAP_SHARE) + CAP_FEES), Math.floor(max));
}

/** The longest an order's id is kept in the script: the script's length is bounded whatever it is given. */
const ID_MAX = 64;

/**
 * The page script. Written as one plain expression with the order's settings put in as JSON, so nothing the order carries is
 * ever read as code. Labels are matched on lower-case words with "&" read as "and".
 */
const SCRIPT = String.raw`(function () {
var C = __CFG__;
function out(s) { return { url: location.href, title: document.title, signIn: s === true, loginLink: false }; }
try { return out(run()); } catch (e) { return out(false); }
function run() {
  var B = document.body; if (!B) return false;
  var st; try { st = JSON.parse(sessionStorage.getItem(C.k) || "{}") || {}; } catch (e) { st = {}; }
  var url = location.origin + location.pathname + location.search;
  var raw = String(B.innerText || ""), PT = nm(raw), SH = null, FB;
  var KR = [["cod", /^(cash on delivery|pay on delivery|cod\b|cash upi on delivery|cash or upi on delivery|pay by cash)/], ["upi", /^(upi|bhim|google pay|gpay|phonepe)\b/],
    ["card", /^(credit|debit|cards?\b|add (a )?(new )?(credit |debit )?card)/], ["nb", /^net ?banking/], ["wallet", /^(wallets?|paytm|mobikwik|amazon pay)\b/], ["emi", /^emi\b/], ["later", /^pay ?later/]];
  var r = false;
  try { r = step(); } catch (e) { r = false; }
  try { banner(); } catch (e) {}
  return r;

  function save() { try { var s = JSON.stringify(st); sessionStorage.setItem(C.k, s); return sessionStorage.getItem(C.k) === s; } catch (e) { return false; } }
  function nm(s) { return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9₹]+/g, " ").trim(); }
  function vis(el) {
    try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch (e) {}
    var s = getComputedStyle(el); if (!s || s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    var b = el.getBoundingClientRect(); return b.width > 1 && b.height > 1;
  }
  function lab(el) { return String(el.innerText || (el.tagName === "INPUT" && /^(submit|button)$/i.test(el.type) ? el.value : "") || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(); }
  function inner(l) { return l.filter(function (a) { return !l.some(function (b) { return b !== a && a.contains(b); }); }); }
  function on(el) { return !el.disabled && el.getAttribute("aria-disabled") !== "true"; }
  function A(q, root) { return Array.prototype.slice.call((root || B).querySelectorAll(q)); }
  function btns(test, max) {
    return inner(A("button, a, [role=button], input[type=submit], input[type=button]").filter(function (b) {
      var l = lab(b); return l && l.length <= max && vis(b) && test(nm(l));
    }));
  }
  function click(el) { try { el.scrollIntoView({ block: "center" }); } catch (e) {} el.click(); }
  function pressOnce(key, el) {
    st.pr = st.pr || {};
    if (st.pr[key]) return false;
    st.pr[key] = 1; st.presses = (st.presses || 0) + 1; st.idle = 0;
    if (!save()) return false;
    click(el); return true;
  }
  function stop(why) { st.stop = why; save(); return false; }
  // A page with nothing on it this knows how to press: said after fifteen looks at it, not at the end of five minutes.
  function idle() {
    if (st.iu !== url) { st.iu = url; st.idle = 0; }
    st.idle = (st.idle || 0) + 1; save();
    return st.idle > 15 ? stop("lost") : false;
  }
  function up(el, d, f) { for (var n = el, i = 0; n && n !== B && i <= d; n = n.parentElement, i++) { var v = f(n); if (v) return v; } return null; }

  // THE STEPS, in this order, each page answered by the first that fits.
  function step() {
    if (st.stop) return false;
    if (st.placed || st.handed) {
      if (st.done) return false;
      if (confirmed()) { st.done = 1; save(); return false; }
      if (st.placed) { st.pn = (st.pn || 0) + 1; if (st.pn > 15) st.late = 1; save(); }
      return true;
    }
    var f; try { f = JSON.parse(sessionStorage.getItem(C.o) || "{}") || {}; } catch (e) { f = {}; }
    if (!f.cart) { st.ph = "fill"; return false; }
    if ((f.missed || []).length || (f.added || []).length < C.items) return stop("partial");
    if (!st.c0) { st.c0 = Date.now(); st.ph = "go"; save(); return false; }
    if (Date.now() - st.c0 < 2500) return false;
    st.n = (st.n || 0) + 1; st.presses = st.presses || 0; save();
    if (st.n > 150) return stop("timeout");
    if (st.presses > 10) return stop("lost");
    if (needsYou()) return stop("needsyou");
    var k = kinds(), fin = finalBtn();
    var h1 = document.querySelector("h1");
    var isCart = /cart|basket|\bbag\b/.test(nm(location.pathname + " " + document.title + " " + (h1 ? h1.innerText : "")));
    if (k.n >= 2 || payHead() || (fin && (st.cod || (payText() && !isCart)))) return pay(k, fin);
    if (/select a delivery address|choose a delivery address|deliver to this address|deliver here|(select|choose) (a |delivery |your )?address/.test(PT)) return address();
    return cart(isCart);
  }

  // A PAGE ONLY THE PERSON CAN GET PAST: a captcha, a code or password box, or an address to type with none saved.
  function needsYou() {
    if (A("iframe[src*=captcha i], iframe[title*=captcha i], .g-recaptcha, [id*=captcha i], [class*=captcha i], input[type=password], input[autocomplete=one-time-code]").filter(vis).length) return true;
    var empty = 0, ins = A("input, textarea");
    for (var i = 0; i < ins.length; i++) {
      var x = ins[i], ty = String(x.type || "text").toLowerCase();
      if (!/^(text|tel|number|email|search|textarea)$/.test(ty) || !vis(x) || !on(x) || x.readOnly) continue;
      var id = nm([x.name, x.id, x.placeholder, x.getAttribute("aria-label"), x.getAttribute("autocomplete"), x.labels && x.labels[0] ? x.labels[0].innerText : ""].join(" "));
      if (/\botp\b|one time|verification code|passcode/.test(id)) return true;
      if (!x.value && /address|pin ?code|postal|zip|flat|house|street|locality|landmark|city|mobile|phone/.test(id)) empty++;
    }
    return empty >= 2 && !/deliver(ing)? to\b|deliver here|use this address|saved address/.test(PT);
  }

  // THE WAYS TO PAY the page offers, each a short label of its own on something that can be chosen.
  function shorts() {
    if (SH) return SH;
    SH = A("*").filter(function (e) { var t = e.textContent; return t && t.length <= 160 && !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && vis(e); })
      .map(function (e) { return { e: e, t: nm(lab(e)) }; }).filter(function (x) { return x.t && x.t.length <= 60; });
    return SH;
  }
  function kindOf(t) { for (var i = 0; i < KR.length; i++) if (KR[i][1].test(t)) return KR[i][0]; return ""; }
  function choiceish(e) { return !!up(e, 3, function (n) { return n.matches("label, li, button, [role=radio], [role=option], [role=tab], [role=button]") || n.querySelector("input[type=radio], input[type=checkbox]"); }); }
  function kinds() {
    var seen = {}, n = 0, els = [], cod = [];
    shorts().forEach(function (x) {
      var kd = kindOf(x.t); if (!kd) return;
      if (kd === "cod") cod.push(x.e);
      if (!choiceish(x.e)) return;
      if (kd !== "cod") els.push(x.e);
      if (!seen[kd]) { seen[kd] = 1; n++; }
    });
    cod = inner(cod); els = inner(els);
    cod.sort(function (a, b) { return (choiceish(b) ? 1 : 0) - (choiceish(a) ? 1 : 0); });
    return { n: n, els: els, cod: cod[0] || null };
  }
  function payHead() {
    return A("h1, h2, h3, h4, h5, h6, legend, [role=heading]").some(function (h) { var l = lab(h); return l.length <= 60 && vis(h) && /\bpayment\b|how would you like to pay|choose a way to pay|\bpay with\b/.test(nm(l)); });
  }
  function payText() { return /payment method|paying with|pay using|ending in|cash on delivery|\bupi\b/.test(PT) || raw.indexOf("•••") >= 0; }
  function finalBtn() {
    if (FB !== undefined) return FB;
    FB = btns(function (t) { return /^(place (your )?order|confirm (your )?order|order now|complete (your )?order)/.test(t) && !/\bpay|\bupi\b|\bcard\b/.test(t); }, 40)[0] || null;
    return FB;
  }
  function confirmed() {
    return /order placed|order confirmed|order has been placed|order is confirmed|thank you for your order|thanks for your order|your order was placed|order successful|order received|payment successful/.test(PT) && !finalBtn();
  }

  // A CHOICE AND ITS STATE: what to press for it, its own radio, whether it reads as chosen, whether it is refused.
  function radioOf(c) { return up(c, 3, function (n) { if (n.matches("input[type=radio], input[type=checkbox]")) return n; var r = n.querySelectorAll("input[type=radio], input[type=checkbox]"); return r.length === 1 ? r[0] : null; }); }
  function pick(c) {
    return up(c, 3, function (n) {
      if (n.matches("input[type=radio], input[type=checkbox], label, button, [role=radio], [role=option], [role=tab], [role=button]")) return n;
      var r = n.querySelectorAll("input[type=radio], input[type=checkbox]"); return r.length === 1 ? (vis(r[0]) ? r[0] : n) : null;
    }) || c;
  }
  function chosen(c) {
    var r = radioOf(c); if (r && r.checked) return true;
    return !!up(c, 3, function (n) { return n.getAttribute("aria-checked") === "true" || n.getAttribute("aria-selected") === "true"; });
  }
  function off(c) {
    var r = radioOf(c);
    if ((r && !on(r)) || !on(c) || !on(pick(c))) return true;
    return !!up(c, 3, function (n) {
      if (n.getAttribute("aria-disabled") === "true") return true;
      var t = nm(n.innerText); return t.length <= 200 && /not available|unavailable|not eligible|not applicable|cannot be used|isn t available|not serviceable/.test(t);
    });
  }
  function summaryCod() { return raw.split("\n").some(function (l) { return /^(payment method|paying with|pay using|payment mode) ?(is )?(cash on delivery|pay on delivery|cod|cash)\b/.test(nm(l)); }); }

  // THE PAYMENT PAGE: handed to them, or Cash on Delivery chosen and, with everything in order, the last press.
  function pay(k, fin) {
    if (C.pay !== "cod") { st.handed = 1; save(); return true; }
    st.ph = "cod";
    var c = k.cod;
    if (!c) {
      st.looks = (st.looks || 0) + 1; save();
      if (st.looks > 6) return stop("nocod");
      window.scrollBy(0, Math.round(innerHeight * 0.8)); return false;
    }
    if (off(c)) return stop("nocod");
    var p = pick(c);
    if (!st.cod) {
      st.cod = 1; st.tries = 1;
      if (chosen(c)) { save(); return false; }
      st.presses++; if (!save()) return false;
      click(p); return false;
    }
    var ok = chosen(c) || summaryCod();
    var other = k.els.some(chosen);
    if (other || !ok) {
      st.wait = (st.wait || 0) + 1; save();
      if (st.wait < 2) return false;
      if (st.tries < 2) { st.tries++; st.wait = 0; st.presses++; if (!save()) return false; click(p); return false; }
      return stop("unsure");
    }
    st.wait = 0;
    var m = btns(function (t) { return t === "use this payment method" || (!fin && t === "continue"); }, 30)[0];
    if (m && pressOnce("m" + url + "|" + nm(lab(m)), m)) return false;
    if (!fin || !on(fin)) { save(); return false; }
    var tot = total();
    if (tot) st.total = tot;
    if (C.place && C.cap > 0) {
      if (!tot) return stop("nototal");
      if (tot > C.cap) return stop("over");
    } else {
      if (tot && C.cap > 0 && tot > C.cap) return stop("over");
      return stop("ready");
    }
    st.placed = Date.now(); st.presses++;
    if (!save()) { delete st.placed; return stop("lost"); }
    click(fin); return true;
  }

  // THE ORDER'S TOTAL as the page says it: the amount after the strongest label, the largest if it says more than one.
  function total() {
    var L = raw.split("\n").map(function (l) { return l.replace(/\s+/g, " ").trim().toLowerCase(); }).filter(Boolean);
    var LB = ["order total", "grand total", "total payable", "amount payable", "total amount", "to pay", "you pay", "bill total", "total"];
    var M = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/, ALONE = /^(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)$/;
    for (var j = 0; j < LB.length; j++) {
      var best = 0;
      for (var i = 0; i < L.length; i++) {
        var l = L[i].replace(/^[^a-z]+/, "");
        if (l.indexOf(LB[j]) !== 0) continue;
        var rest = l.slice(LB[j].length);
        if (/^[a-z]/.test(rest)) continue;
        if (LB[j] === "total" && /item|sub|saving|discount|mrp|save|qty|quantity|weight/.test(rest.split(/₹|rs|inr/)[0])) continue;
        var m = rest.match(M) || (L[i + 1] || "").match(ALONE);
        if (m) { var v = parseFloat(m[1].replace(/,/g, "")); if (v > best) best = v; }
      }
      if (best > 0) return best;
    }
    return 0;
  }

  // THE ADDRESS STEP: the saved address, delivered to. Never a new one, never an edit.
  function address() {
    st.ph = "addr";
    var L = ["deliver to this address", "deliver here", "use this address", "save and deliver here", "continue", "proceed"];
    if (st.pr && st.pr["a" + url]) return idle();
    for (var i = 0; i < L.length; i++) {
      var b = btns(function (t) { return t === L[i]; }, 30).filter(on)[0];
      if (b) { pressOnce("a" + url, b); return false; }
    }
    return idle();
  }

  // THE CART: its checkout button, each once on each page. "Place order" only on a cart that says nothing of paying, and for Cash on Delivery only within the cap.
  function cart(isCart) {
    st.ph = "go";
    // Last, the way to the cart from a menu or a product page: the cart filler presses it, but an order done in stretches
    // (work.ts) can open that page again after the filler is done, and then the checkout takes itself there.
    var L = ["proceed to checkout", "proceed to buy", "checkout", "check out", "continue to checkout", "proceed", "continue", "proceed to pay", "view cart", "go to cart"];
    function exact(w) { return btns(function (t) { return t.replace(/ \(?\d+ items?\)?$/, "") === w; }, 40).filter(on)[0]; }
    for (var i = 0; i < L.length; i++) {
      if (L[i] === "proceed to pay" && payText()) continue;
      var b = exact(L[i]);
      if (b && pressOnce("c" + url + "|" + L[i], b)) return false;
    }
    // A cart whose way in is called "Place order". Paying online it can cost nothing, for the paying is still theirs. For
    // Cash on Delivery it is held to the cap like the last press, in case this shop's cart button is the last press.
    if (isCart && !payText() && !st.cod) {
      var po = exact("place order");
      if (po) {
        var t0 = C.pay === "cod" ? total() : 0;
        if (C.pay === "cod" && !(C.cap > 0 && t0 > 0 && t0 <= C.cap)) return stop("ready");
        if (pressOnce("cpo", po)) return false;
      }
    }
    return idle();
  }

  function money(x) { return "₹" + Number(x).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
  function banner() {
    var W = {
      partial: "I couldn't add everything, so I've stopped at the cart. Add the rest here.",
      timeout: "This is taking too long, so I've stopped. Finish it here.",
      lost: "I couldn't find my way through checkout, so I've stopped. Finish it here.",
      needsyou: "This needs you. Finish it here — I've stopped.",
      nocod: "Cash on Delivery isn't offered here. Pick a way to pay to finish — I've stopped.",
      unsure: "I couldn't be sure Cash on Delivery is chosen, so I've stopped. Check it and press Place order.",
      nototal: "I couldn't read the total, so I've stopped. Check it and press Place order.",
      ready: "Everything is chosen. Check it and press Place order.",
      fill: "Filling your cart…", go: "Opening checkout…", addr: "Choosing the address…", cod: "Choosing Cash on Delivery…"
    };
    var t = st.stop === "over" ? "The total is " + money(st.total) + ", more than the " + money(C.cap) + " we agreed. I've stopped; it's yours to decide."
      : st.stop ? W[st.stop] || W.lost
      : st.done ? "Order placed."
      : st.late ? "I pressed Place order. If the site asks for anything more, finish it here."
      : st.placed ? "Total " + money(st.total) + " is within " + money(C.cap) + ". Placing your order…"
      : st.handed ? "Choose how to pay and finish here."
      : W[st.ph] || W.fill;
    var d = document.getElementById("x0-co-banner");
    if (!d) {
      d = document.createElement("div"); d.id = "x0-co-banner";
      d.setAttribute("style", "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);max-width:calc(100% - 32px);box-sizing:border-box;padding:10px 16px;border-radius:20px;background:rgba(17,17,17,.92);color:#fff;font:500 14px/1.35 -apple-system,system-ui,sans-serif;text-align:center;z-index:2147483647;pointer-events:none;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,.3)");
      document.documentElement.appendChild(d);
    }
    if (d.textContent !== t) d.textContent = t;
  }
}
})()`;

/**
 * The shape for an order with a payment choice. The settings go in as JSON; `place` is only ever true with a positive cap,
 * and the id is clipped, so the script stays the same size whatever it is given.
 */
export function checkoutShape(o: CheckoutStep): string {
  const id = String(o.id).slice(0, ID_MAX);
  const cap = typeof o.cap === "number" && Number.isFinite(o.cap) && o.cap > 0 ? Math.floor(o.cap) : 0;
  const cfg = {
    k: `x0-co-${id}`,
    o: `x0-order-${id}`,
    pay: o.pay === "cod" ? "cod" : "online",
    items: Math.max(0, Math.min(100, Math.floor(Number(o.items) || 0))),
    cap,
    place: o.place === true && cap > 0,
  };
  return SCRIPT.replace("__CFG__", () => JSON.stringify(cfg));
}
