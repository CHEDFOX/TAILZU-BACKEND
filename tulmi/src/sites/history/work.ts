/**
 * AN ORDER DONE FOR THEM, UNSEEN (docs/site-portrait.md §3c; the order screen, screens/sites/order.ts).
 *
 *   workRead(o)          the read script: the cart filler and the checkout, run in a SiteView nobody sees, in short stretches
 *   cleanWork(raw)       what one stretch came back with, held to its shape; anything else is nothing
 *   OrderRuns            where each order is between stretches, kept on this server for a few hours
 *
 * WHY. The order used to be the site's own page on the screen with X0 pressing through it while the person watched, and
 * stopping on the site whenever anything was unclear: the person ended up working the site themselves (15 Dec 2026). Now
 * the site is never shown while X0 works. The screen shows what is done and what is next, and the person is asked for
 * something only when nobody else can do it: signing in again, paying online, or a dish the restaurant no longer has.
 *
 * HOW, WITH NO NEW APP. A phone's unseen SiteView ("read" mode) runs the server's script after every page load and again two
 * seconds after the script says "not yet" (SiteViewWait), and gives up 25 seconds after it opens. A whole order takes
 * longer than that, so it is done in stretches: each opens the site where the last one stopped, puts back what the scripts
 * had kept (their sessionStorage: what was added, what was pressed), lets them work for a few seconds, and reports. The
 * server keeps the report (OrderRuns), and the screen draws the next stretch from it.
 *
 * NOTHING TWICE. The scripts already never press the same thing twice within a tab, and the last press is saved before it is
 * made. A stretch reports at once after the last press, so it is never lost with a tab. A stretch that fails without
 * reporting may have pressed something the server never heard of, so the run stops there and the person is shown the site
 * as it is: it is never retried blind.
 */
import { createHash } from "node:crypto";
import { kindOf } from "./kinds.js";
import type { OrderOption } from "./types.js";

/**
 * The order's id: what was pressed is kept under it on the phone, and its run under it here, so opening the same order twice
 * in a day never adds the dishes twice. A new day is a new order.
 */
export function orderId(token: string, now = Date.now()): string {
  return createHash("sha256").update(`${token}|${new Date(now).toISOString().slice(0, 10)}`).digest("hex").slice(0, 16);
}

/** How many items the cart filler is given for this option: a product site adds only the first (history/phone.ts). */
export function givenItems(o: OrderOption): string[] {
  const kind = kindOf(o.site);
  if (o.search || !kind.cart) return [];
  const names = o.items.map((i) => i.name);
  return kind.cart === "product" ? names.slice(0, 1) : names;
}

/** How long a stretch works before it reports, from its first look: well inside the phone's 25 seconds with a slow page. */
export const STRETCH_MS = 8_000;
/** The most stretches one order is given: past this it is stuck, and shown to them as it is. */
export const MOST_STRETCHES = 16;
/** How many times an order is tried again when a stretch fails or loses its way, before it is said, kindly, that it could not. */
export const MOST_TRIES = 2;
/** How long a run is kept with nobody looking: an order is a matter of minutes. */
const KEPT_MS = 3 * 60 * 60_000;
/** The most runs held at once, oldest dropped first. */
const MOST_RUNS = 2_000;

export interface WorkScripts {
  /** The order's id (screens/sites/order.ts orderId): the scripts keep their state under it. */
  id: string;
  /** The items being ordered, as the cart filler was given them. */
  items?: string[];
  /** Filling the cart: the cart filler (phone.ts orderStep). */
  step?: string;
  /** At checkout: the checkout (checkout.ts checkoutShape). One or the other, never both. */
  checkout?: string;
  /** What the last stretch left in the scripts' keeping, put back before anything runs. */
  seed?: { order?: string; co?: string };
  /** How long it works before it reports (STRETCH_MS; a test's own). */
  budgetMs?: number;
}

/** The most a phone takes for one script (the app's siteViewCore MAX_SCRIPT): a longer one draws nothing at all. */
export const PHONE_SCRIPT_MAX = 20_000;

/**
 * A SCRIPT MADE SMALLER, NOT DIFFERENT: lines that are only a comment go, and so does the indent before every line. Nothing
 * inside a line is touched, so no string or pattern can be cut; no script here has a string that runs over a line.
 */
export const compact = (js: string): string =>
  js.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//")).join("\n");

/** The most of the kept state carried into a stretch, each: what fits beside the checkout under PHONE_SCRIPT_MAX. */
export const SEED_MAX = 1_200;

/**
 * THE READ SCRIPT FOR ONE STRETCH. A stretch is one of two kinds, never both, for the phone takes no script over 20,000
 * characters: filling the cart (`step`, the cart filler) or taking it through checkout (`checkout`). Each look puts the kept
 * state back the first time in this tab, looks for a sign-in (twice in a row is one), runs its script, and either says
 * "not yet" or reports. Filling, it reports once the cart is full (or what is left cannot be found); at checkout, on an
 * outcome, a few seconds after the last press, or when the stretch is up.
 */
export function workRead(o: WorkScripts): string {
  const id = String(o.id).slice(0, 64);
  const cfg = {
    o: `x0-order-${id}`, k: `x0-co-${id}`, r: `x0-run-${id}`,
    seed: { o: (o.seed?.order ?? "").slice(0, SEED_MAX), k: (o.seed?.co ?? "").slice(0, SEED_MAX) },
    co: !!o.checkout, items: (o.items ?? []).slice(0, 20).map((x) => x.slice(0, 120)),
    budget: Math.max(1_000, Math.min(STRETCH_MS, o.budgetMs ?? STRETCH_MS)),
  };
  return compact(`(function () {
  var S = ${JSON.stringify(cfg)};
  function get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function json(k) { try { return JSON.parse(get(k) || "{}") || {}; } catch (e) { return {}; } }
  function seen(q) { return Array.prototype.some.call(document.querySelectorAll(q), function (i) { var r = i.getBoundingClientRect(); return r.width > 1 && r.height > 1; }); }
  var m = json(S.r);
  if (!m.t0) {
    // A new tab: what the last stretch kept goes back first, where nothing newer is.
    if (S.seed.o && get(S.o) === null) put(S.o, S.seed.o);
    if (S.seed.k && get(S.k) === null) put(S.k, S.seed.k);
    m = { t0: Date.now(), si: 0, placed: !!json(S.k).placed };
  }
  var st0 = json(S.k);
  // A sign-in: a password box, or a page that says it is one and has a box for an email or a phone number. Not at the
  // address or the payment, where a code asked for is the checkout's own "this needs you".
  var signIn = false;
  try {
    var says = /(^|\\b)(sign in|log in|login|sign-in|log-in)(\\b|$)/i.test(document.title + " " + ((document.querySelector("h1") || {}).innerText || ""));
    signIn = seen("input[type=password]") || (says && seen("input[type=email], input[type=tel], input[autocomplete=username]"));
  } catch (e) {}
  m.si = signIn && !st0.placed && !st0.handed && st0.ph !== "addr" && st0.ph !== "cod" ? (m.si || 0) + 1 : 0;
  if (m.si < 2) {
    if (S.co) { try { (${o.checkout ?? "null"}); } catch (e) {} }
    else { try { (${o.step ?? "null"}); } catch (e) {} }
  }
  var f = json(S.o), st = json(S.k), out = "";
  if (m.si >= 2) out = "signin";
  else if (S.co) out = st.done ? "placed" : st.late ? "late" : st.stop ? String(st.stop) : st.handed ? "pay" : "";
  else {
    var added = f.added || [], missed = f.missed || [];
    var left = S.items.filter(function (n) { return added.indexOf(n) < 0 && missed.indexOf(n) < 0; });
    if (!left.length && missed.length) out = "partial";
  }
  // Two waits that outlast the stretch's time, so nothing pressed is lost with the tab: the site given a few seconds to say
  // an order is placed after the last press, and to open the cart after the filler pressed its way there.
  if (st.placed && !m.placed && !m.pAt) m.pAt = Date.now();
  if (!S.co && f.cart && !m.cAt) m.cAt = Date.now();
  // Each dish added is reported a moment after, so a tab that dies never takes an unheard-of dish with it: a stretch tried
  // again adds only what the server has not heard was added.
  var nAdded = (f.added || []).length;
  if (!S.co && m.n0 === undefined) m.n0 = nAdded;
  if (!S.co && nAdded > m.n0 && !m.aAt) m.aAt = Date.now();
  put(S.r, JSON.stringify(m));
  var holding = (m.pAt && Date.now() - m.pAt < 4000) || (m.cAt && Date.now() - m.cAt < 2500) || (m.aAt && Date.now() - m.aAt < 1200);
  var over = !!(m.pAt || m.cAt || m.aAt) || Date.now() - m.t0 >= S.budget;
  if (!out && (holding || !over)) return { wait: true };
  return {
    url: location.href, out: out, phase: String(st.ph || (f.cart ? "go" : "fill")), placed: !!st.placed,
    total: Number(st.total) || 0, added: f.added || [], missed: f.missed || [],
    order: get(S.o) || "", co: get(S.k) || ""
  };
})()`);
}

/** Where an order stands, as the screen draws it. */
export type RunState =
  | "running"   // X0 is working on it, unseen
  | "placed"    // the site said the order is placed
  | "late"      // Place order was pressed and the site has not said so yet
  | "pay"       // at the site's payment: theirs to pay
  | "ready"     // everything chosen; the last press is theirs (placing is off, or a check did not hold)
  | "missing"   // some of it could not be found: order the rest, or stop
  | "signin"    // the site asked them to sign in again
  | "stuck"     // X0 could not get through; the site is theirs to finish
  | "stopped";  // they stopped it

/** Why it is "ready" or "stuck", for the line that says so (the checkout's own stop words, checkout.ts). */
export type RunWhy = "partial" | "timeout" | "lost" | "needsyou" | "nocod" | "unsure" | "nototal" | "ready" | "over" | "none" | "error";

export interface OrderRun {
  id: string;
  site: string;
  pay: "cod" | "online";
  state: RunState;
  why?: RunWhy;
  /** Where the next stretch opens, and where the site is shown to them when it is theirs. */
  url: string;
  /** Where the order starts (the restaurant or product), for starting again after a sign-in. */
  start: string;
  /** The checkout's stage: fill, go, addr, cod. */
  phase: string;
  placed: boolean;
  total?: number;
  added: string[];
  missed: string[];
  /** The items still asked for: the option's, or fewer once they said to order without what is missing. */
  items: string[];
  seed: { order: string; co: string };
  stretches: number;
  /** How many times it has been tried again (MOST_TRIES). */
  tries?: number;
  /**
   * Never press Place order from here on: a stretch failed while it was at the payment, so a press may have been made that
   * was never heard of. Tried again, it gets everything ready and leaves that one press to them.
   */
  noPlace?: boolean;
  /**
   * Place order may be pressed in the next stretch. Only ever after a stretch has reported from the payment page with
   * everything chosen, so the one stretch that can press it starts there, and the server knows it was its turn.
   */
  armed?: boolean;
  at: number;
}

export interface WorkResult {
  url: string; out: string; phase: string; placed: boolean; total: number; added: string[]; missed: string[]; order: string; co: string;
}

const PHASES = ["fill", "go", "addr", "cod"];
const STOPS: readonly RunWhy[] = ["partial", "timeout", "lost", "needsyou", "nocod", "unsure", "nototal", "ready", "over"];
const words = (v: unknown, n: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean).slice(0, n) : [];

/** One stretch's report, held to its shape: an https address on the site, short lists, the kept state as text. */
export function cleanWork(raw: unknown, site: string): WorkResult | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let url = "";
  try {
    const u = new URL(String(r.url ?? ""));
    const h = u.hostname.toLowerCase();
    if (u.protocol === "https:" && !u.username && !u.password && (h === site || h.endsWith(`.${site}`))) url = u.href.slice(0, 2_000);
  } catch { url = ""; }
  if (!url) return undefined;
  const out = typeof r.out === "string" ? r.out.slice(0, 20) : "";
  return {
    url, out, phase: PHASES.includes(String(r.phase)) ? String(r.phase) : "fill", placed: r.placed === true,
    total: typeof r.total === "number" && Number.isFinite(r.total) && r.total > 0 ? Math.round(r.total) : 0,
    added: words(r.added, 40), missed: words(r.missed, 40),
    order: typeof r.order === "string" ? r.order.slice(0, 8_000) : "", co: typeof r.co === "string" ? r.co.slice(0, 8_000) : "",
  };
}

const parsed = (s: string): Record<string, unknown> => {
  try { const v = JSON.parse(s || "{}") as unknown; return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}; } catch { return {}; }
};

/**
 * WHAT THE NEXT STRETCH STARTS WITH. Everything the scripts kept, but the marks of which buttons were pressed on which page:
 * the next stretch opens that page afresh, and a way through it (Checkout, Deliver here, Cash on Delivery) may need pressing
 * again. The last press is never one of those: it is kept as the moment it was made (`placed`), and that stays. Nor is what
 * was added to the cart, which stays too.
 */
export function resumeSeed(order: string, co: string): { order: string; co: string } {
  const c = parsed(co);
  for (const k of ["pr", "presses", "c0"]) delete c[k];
  const o = parsed(order);
  delete o.went;
  return { order: Object.keys(o).length ? JSON.stringify(o) : "", co: Object.keys(c).length ? JSON.stringify(c) : "" };
}

/** What a stretch's report makes of the run. */
export function afterStretch(run: OrderRun, w: WorkResult, now = Date.now()): OrderRun {
  const next: OrderRun = {
    ...run, url: w.url, phase: w.phase, placed: run.placed || w.placed, added: w.added, missed: w.missed,
    seed: resumeSeed(w.order, w.co), stretches: run.stretches + 1, at: now, ...(w.total ? { total: w.total } : {}),
  };
  if (w.out === "placed") return { ...next, state: "placed", why: undefined };
  if (w.out === "late") return { ...next, state: "late" };
  if (w.out === "pay") return { ...next, state: "pay" };
  if (w.out === "signin") return { ...next, state: "signin" };
  if (w.out === "cart") return { ...next, state: "ready", why: "none" };
  if (w.out === "partial") {
    // Something could not be found. With some of it in the cart, they choose: the rest, or nothing. With none, it is theirs.
    return w.added.length ? { ...next, state: "missing", why: "partial" } : { ...next, state: "stuck", why: "partial" };
  }
  const why = STOPS.find((s) => s === w.out);
  // AT THE PAYMENT, EVERYTHING CHOSEN, and not yet allowed to place: the next stretch is, once, from right there.
  if (why === "ready" && w.phase === "cod" && !next.armed && !next.noPlace) {
    const co = parsed(next.seed.co);
    delete co.stop;
    return { ...next, state: "running", why: undefined, armed: true, seed: { ...next.seed, co: JSON.stringify(co) } };
  }
  // Lost its way (a page it did not know, a slow one): tried again from where it was, a fresh look at the page.
  if ((why === "timeout" || why === "lost") && !next.placed) return tryAgain(next, why, now);
  if (why) return { ...next, state: why === "timeout" || why === "lost" ? "stuck" : "ready", why };
  if (next.stretches >= MOST_STRETCHES) return { ...next, state: "stuck", why: "timeout" };
  return { ...next, state: "running" };
}

/**
 * ORDER WITHOUT WHAT IS MISSING: the items become what is in the cart, and the checkout's stop is taken off so it goes on
 * from the cart. What it pressed stays, so nothing is pressed twice.
 */
export function withoutMissing(run: OrderRun, now = Date.now()): OrderRun {
  const co = parsed(run.seed.co);
  delete co.stop;
  delete co.idle;
  const order = parsed(run.seed.order);
  order.missed = [];
  return { ...run, state: "running", why: undefined, items: run.added.slice(), missed: [], seed: { order: JSON.stringify(order), co: JSON.stringify(co) }, at: now };
}

/**
 * ONE MORE GO, OR AN HONEST END. Tried again from where it was, with what it had been stuck on taken off: its stop, how long
 * it had stood on a page, how many looks it had taken. Past MOST_TRIES, it is stuck, and the screen says so kindly.
 */
function tryAgain(run: OrderRun, why: RunWhy, now: number, o: { noPlace?: boolean } = {}): OrderRun {
  const tries = (run.tries ?? 0) + 1;
  if (tries > MOST_TRIES) return { ...run, state: "stuck", why, at: now };
  const co = parsed(run.seed.co);
  for (const k of ["stop", "idle", "iu", "n", "pr", "presses", "c0"]) delete co[k];
  const order = parsed(run.seed.order);
  delete order.went;
  return {
    ...run, state: "running", why: undefined, tries, at: now, ...(o.noPlace || run.noPlace ? { noPlace: true } : {}),
    seed: { order: Object.keys(order).length ? JSON.stringify(order) : "", co: Object.keys(co).length ? JSON.stringify(co) : "" },
  };
}

/**
 * A STRETCH THAT FAILED WITHOUT REPORTING (the phone gave up on the page, or it would not load). It is tried again from what
 * the server last heard, and that is safe because of what the stretches report and when:
 *   - a dish is reported a moment after it is added, so one added and not heard of is all a dead tab can take, and the cap
 *     on the total still stands before anything is placed;
 *   - Place order is only ever pressed by a stretch that started on the payment page with the server's leave (`armed`); if
 *     that stretch fails, a press may have been made and not heard of, so from then on it is never pressed: tried again,
 *     it gets everything ready and leaves that press to them (`noPlace`);
 *   - once Place order was heard of, nothing is tried again: it is "late", and they check it on the site.
 */
export function afterFailure(run: OrderRun, now = Date.now()): OrderRun {
  if (run.placed) return { ...run, state: "late", at: now };
  return tryAgain(run, "error", now, { noPlace: !!run.armed });
}

/** EVERY ORDER IN FLIGHT, by person and order: on this server, for a few hours. A restart forgets them; an order is minutes. */
export class OrderRuns {
  private runs = new Map<string, OrderRun>();
  private key = (userId: string, id: string): string => `${userId}\u0000${id}`;

  get(userId: string, id: string, now = Date.now()): OrderRun | undefined {
    const r = this.runs.get(this.key(userId, id));
    if (r && now - r.at > KEPT_MS) { this.runs.delete(this.key(userId, id)); return undefined; }
    return r;
  }

  put(userId: string, run: OrderRun): OrderRun {
    const k = this.key(userId, run.id);
    this.runs.delete(k);
    this.runs.set(k, run);
    while (this.runs.size > MOST_RUNS) {
      const first = this.runs.keys().next().value;
      if (first === undefined) break;
      this.runs.delete(first);
    }
    return run;
  }

  /** The run for this order, started where it starts if there is none (or the last one is long over). */
  start(userId: string, o: { id: string; site: string; pay: "cod" | "online"; url: string; items: string[] }, now = Date.now()): OrderRun {
    const had = this.get(userId, o.id, now);
    if (had) return had;
    return this.put(userId, {
      id: o.id, site: o.site, pay: o.pay, state: "running", url: o.url, start: o.url, phase: "fill", placed: false, added: [], missed: [],
      items: o.items, seed: { order: "", co: "" }, stretches: 0, at: now,
    });
  }

  clear(): void { this.runs.clear(); }
}
